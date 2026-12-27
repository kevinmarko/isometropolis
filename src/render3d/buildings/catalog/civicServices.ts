/**
 * 35 schools, hospitals, fire & police stations. Registered via this file's CIVIC_SERVICES_CATALOG array.
 *
 * Imported helpers from civicStyleCatalog.ts are used ONLY inside builder functions (that module imports this file while
 * this file imports it). Palette values are copied locally with rgb('#..'). Random salt band: 3750-3799.
 */
import { rgb, shade, type RGB } from '../../geoKit.ts';
import {
  mkC,
  hospitalEmergencyYard,
  policePatrolYard,
  schoolCourtYard,
  roofPenthouse,
  roofSkylight,
  roofChimney,
  roofVentilator,
  redCrossBadge,
  rooftopHelipad,
  baySconces,
  securityBollards,
  planterBox,
  bikeRack,
  frontSteps,
  type CCtx,
  type CivicStyleEntry,
} from '../civicStyleCatalog.ts';
import { archFace } from '../heroKit.ts';
import { ringBand, signBoard } from '../civicKit.ts';
import {
  FLOOR_H,
  MARGIN,
  P,
  beacon,
  bench,
  clockFace,
  detail,
  domeOnDrum,
  flagPole,
  groundPlaza,
  hvac,
  lampPost,
  lawn,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  type Lot,
} from '../kit.ts';
import { bed, crateStack, doorTrim, drums, kitBlock, roofBits, winTrim } from './civicTrim.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';

// ============================================================================
// FILE-LOCAL HELPERS (small, shared by many different buildings)
// ============================================================================

const GLASS = rgb('#5d8197');
const GLASS_DEEP = rgb('#4d7288');
const GLOW = rgb('#ffd98a');
const DOOR = rgb('#5a4636');
const IRON = rgb('#4f5862');
const CHALK_W = rgb('#ece8da');
const AMBU_RED = rgb('#d23834');
/** Pale stone for sills, lintels and door surrounds. */
const FRAME = rgb('#e2dac6');

/** Full-lot paved ground; returns the deck top Y that buildings stand on. */
function site(c: CCtx, col: RGB, curb: RGB): number {
  const { f, hu, hv, wc } = c;
  return groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(col), curb: wc(curb), h: 0.008 });
}

/** Vertical glass pane on any wall plane (normal nu,nv), day-tinted, steady office-band glow when powered. */
function glassPane(c: CCtx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, base: RGB, tint: RGB, e: number, off = 0.004): void {
  const gl = dayGlassTint(base, tint, c.on, 0.14);
  c.f.face(c.g, cu, cv, nu, nv, t0, t1, y0, y1, gl, c.on ? e : 0, off);
  winTrim(c.f, cu, cv, nu, nv, t0, t1, y0, y1, off, c.wc(FRAME), { ext: 0.005 });
}

/** `n` separate glass panes along a +v wall between u0 and u1. */
function paneRow(c: CCtx, u0: number, u1: number, vWall: number, y0: number, y1: number, n: number, base: RGB, tint: RGB, e: number, off = 0.004): void {
  const cell = (u1 - u0) / n;
  for (let i = 0; i < n; i++) {
    const a = u0 + i * cell + cell * 0.12;
    const b = u0 + (i + 1) * cell - cell * 0.12;
    glassPane(c, (a + b) / 2, vWall, 0, 1, -(b - a) / 2, (b - a) / 2, y0, y1, base, tint, e, off);
  }
}

/** Plain recessed-looking door panel on a +v wall. */
function frontDoor(c: CCtx, u: number, vWall: number, y0: number, w: number, h: number, col: RGB): void {
  c.f.face(c.s, u, vWall, 0, 1, -w / 2, w / 2, y0, y0 + h, c.wc(col), 0, 0.005);
  doorTrim(c.f, u, vWall, 0, 1, w / 2, y0, y0 + h, 0.005, { trim: c.wc(FRAME), leaf: c.wc(col) });
}

/** Round-headed door on a +v wall. */
function archDoor(c: CCtx, u: number, vWall: number, y0: number, hw: number, y1: number, col: RGB, glow = false): void {
  if (glow && c.on) archFace(c.f, c.e, u, vWall, 0, 1, 0, hw, y0, y1, GLOW, 2.7, 0.005);
  else archFace(c.f, c.s, u, vWall, 0, 1, 0, hw, y0, y1, c.wc(col), 0, 0.005);
  detail(c.f, () => archFace(c.f, c.s, u, vWall, 0, 1, 0, hw + 0.01, y0, y1 + 0.01, c.wc(FRAME), 0, 0.0025));
  doorTrim(c.f, u, vWall, 0, 1, hw, y0, y1, 0.005, { trim: c.wc(FRAME), jambs: false });
}

/** Steady lantern (glows when powered, dull glass otherwise). */
function lantern(c: CCtx, u: number, v: number, y: number, size = 0.016): void {
  const { f, s, e, on } = c;
  if (on) f.box(e, u, y, v, size, size * 1.3, size, GLOW, { e: 2.75 });
  else f.box(s, u, y, v, size, size * 1.3, size, c.wc(rgb('#8b8478')));
}

/** Steady illuminated sign strip standing 0.006 proud of a +v wall. */
function signStrip(c: CCtx, u0: number, u1: number, vWall: number, y: number, h: number, col: RGB): void {
  const { f, s, e, on } = c;
  if (on) f.rbox(e, u0, vWall + 0.002, u1, vWall + 0.008, y, h, col, { e: 2.78 });
  else f.rbox(s, u0, vWall + 0.002, u1, vWall + 0.008, y, h, c.wc(shade(col, 0.62)));
}

/** Free-standing classical colonnade + entablature in front of a +v wall. Returns the top Y of the entablature. */
function colonnade(c: CCtx, u0: number, u1: number, vWall: number, depth: number, y: number, colH: number, n: number, col: RGB): number {
  const { f, s } = c;
  const r = Math.max(0.008, Math.min(0.02, ((u1 - u0) / n) * 0.2));
  const vOut = vWall + depth;
  f.rbox(s, u0 - 0.016, vWall + 0.004, u1 + 0.016, vOut + 0.012, y, 0.016, shade(col, 0.9));
  for (let i = 0; i < n; i++) {
    const cu = u0 + ((i + 0.5) / n) * (u1 - u0);
    f.cyl(s, cu, y + 0.016, vOut - r, r, colH, col, 8);
    f.box(s, cu, y + 0.016 + colH - 0.008, vOut - r, r * 2.6, 0.01, r * 2.6, shade(col, 1.05));
  }
  const ey = y + 0.016 + colH;
  f.rbox(s, u0 - 0.01, vWall + 0.004, u1 + 0.01, vOut + 0.012, ey, 0.034, shade(col, 1.02));
  return ey + 0.034;
}

/** Triangular pediment on top of a colonnade (ridge along v). */
function pediment(c: CCtx, u0: number, u1: number, vWall: number, depth: number, y: number, h: number, col: RGB, roofCol: RGB): number {
  const { f, s } = c;
  const um = (u0 + u1) / 2;
  const vOut = vWall + depth;
  f.gable(s, um, y, vWall + depth / 2 + 0.004, u1 - u0 + 0.02, depth + 0.015, h, roofCol, false, 0.006);
  f.tri(s, [u0 - 0.006, y, vOut + 0.017], [u1 + 0.006, y, vOut + 0.017], [um, y + h, vOut + 0.017], shade(col, 0.96));
  return y + h;
}

/** Roof prism sloping from `hFront` (at v1) to `hBack` (at v0); closed on all four sides. */
function slopedRoof(c: CCtx, u0: number, v0: number, u1: number, v1: number, y: number, hFront: number, hBack: number, col: RGB, sideCol: RGB, fascia?: RGB): void {
  const { f, s } = c;
  const yf = y + hFront;
  const yb = y + hBack;
  f.quad(s, [u0, yf, v1], [u1, yf, v1], [u1, yb, v0], [u0, yb, v0], col);
  f.quad(s, [u0, y, v1], [u1, y, v1], [u1, yf, v1], [u0, yf, v1], fascia ?? sideCol);
  f.quad(s, [u1, y, v0], [u0, y, v0], [u0, yb, v0], [u1, yb, v0], sideCol);
  f.quad(s, [u1, y, v1], [u1, y, v0], [u1, yb, v0], [u1, yf, v1], sideCol);
  f.quad(s, [u0, y, v0], [u0, y, v1], [u0, yf, v1], [u0, yb, v0], sideCol);
}

/** Four-sided pyramid cap. */
function spire(c: CCtx, u: number, y: number, v: number, r: number, h: number, col: RGB, seg = 4): void {
  c.f.cyl(c.s, u, y, v, r, h, col, seg, 0);
}

/** Row of slim iron pickets along a +v line (near-only detail). */
function picketFence(c: CCtx, u0: number, u1: number, v: number, y: number, h: number, col: RGB, gap0 = 0, gap1 = 0): void {
  const { f, m } = c;
  detail(f, () => {
    const segs: Array<[number, number]> = gap1 > gap0 ? [[u0, gap0], [gap1, u1]] : [[u0, u1]];
    for (const [a, b] of segs) {
      if (b - a < 0.04) continue;
      f.rbox(m, a, v - 0.003, b, v + 0.003, y + h * 0.78, 0.006, col);
      f.rbox(m, a, v - 0.003, b, v + 0.003, y + 0.006, 0.006, col);
      const n = Math.max(3, Math.round((b - a) / 0.036));
      for (let i = 0; i <= n; i++) f.box(m, a + ((b - a) * i) / n, y, v, 0.004, h, 0.004, col);
    }
  });
}

/** Articulated 5th-facade flat roof: perimeter parapet + recessed dark membrane (zero coplanar overlap). */
function roofCap(c: CCtx, u0: number, v0: number, u1: number, v1: number, roofY: number, parCol: RGB, memHex = '#77716a', parH = 0.018, parTh = 0.014): void {
  parapet(c.f, u0, v0, u1, v1, roofY, parH, parTh, parCol);
  const iu0 = u0 + parTh + 0.003, iu1 = u1 - parTh - 0.003, iv0 = v0 + parTh + 0.003, iv1 = v1 - parTh - 0.003;
  if (iu1 > iu0 + 0.02 && iv1 > iv0 + 0.02) {
    c.f.flat(c.s, iu0, iv0, iu1, iv1, roofY + 0.0032, c.wc(rgb(memHex)));
    roofBits(c.f, iu0, iv0, iu1, iv1, roofY + 0.0032, c.wc(rgb('#b9bcbd')));
  }
}

/** Seed helper in this file's salt band. */
function rnd(lot: Lot, k: number): number {
  return lot.r(3750 + (k % 50));
}

// ============================================================================
// SCHOOLS
// ============================================================================

/** One-room timber schoolhouse with a bell cupola (New England / prairie one-room school vernacular). */
function buildSchoolTimberHouse(lot: Lot): void {
  const c = mkC(lot, 211);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#b9a77f'), rgb('#8a7352'));
  const bw = Math.min(0.62, (hu - MARGIN) * 1.4);
  const bd = Math.min(0.5, (hv - MARGIN) * 1.1);
  const vB = -hv + 0.1;
  const vF = vB + bd;
  const wall = wc(rgb('#ece7d6')), trim = wc(rgb('#fbf8ee')), shingle = wc(rgb('#8d5e45'));
  const topY = kitBlock(c, f, -bw / 2, vB, bw / 2, vF, py, 1, {
    wall, trim, roof: shingle, bayW: 0.11, winH: FLOOR_H * 0.78, wFrac: 0.5, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false,
  }, seed);
  const rh = 0.15;
  pitchedRoof(f, -bw / 2, vB, bw / 2, vF, topY, rh, shingle, { kind: 'gable', ridgeU: false, overhang: 0.022, trim, gableWall: wall });
  const yRidge = topY + rh + 0.014;
  // belfry on the ridge, front-weighted (non-detail: it is the crown)
  const cv = vF - 0.07;
  f.box(s, 0, yRidge - 0.012, cv, 0.074, 0.052, 0.074, trim);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(s, sx * 0.028, yRidge + 0.04, cv + sz * 0.028, 0.01, 0.05, 0.01, trim);
  f.box(m, 0, yRidge + 0.052, cv, 0.026, 0.026, 0.026, P.gold);
  if (on) f.box(c.e, 0, yRidge + 0.046, cv + 0.002, 0.02, 0.016, 0.02, GLOW, { e: 2.7 });
  f.box(s, 0, yRidge + 0.09, cv, 0.09, 0.008, 0.09, trim);
  spire(c, 0, yRidge + 0.098, cv, 0.066, 0.075, shingle, 4);
  f.cyl(m, 0, yRidge + 0.172, cv, 0.003, 0.03, P.steelDark, 4);
  roofChimney(c, 0, vB + 0.07, topY + 0.1, 0.03, 0.06, wc(rgb('#a4473a')), trim);
  // gabled porch with posts, door and steps
  const pw = 0.13;
  f.rbox(s, -pw / 2, vF + 0.004, pw / 2, vF + 0.074, py, 0.012, wc(rgb('#8a7a64')));
  for (const sx of [-1, 1]) f.box(s, sx * (pw / 2 - 0.008), py + 0.012, vF + 0.066, 0.012, 0.085, 0.012, trim);
  f.gable(s, 0, py + 0.097, vF + 0.04, pw + 0.02, 0.09, 0.05, shingle, false, 0.008);
  frontDoor(c, 0, vF, py + 0.012, 0.05, 0.07, DOOR);
  lantern(c, pw / 2 + 0.028, vF + 0.006, py + 0.07, 0.014);
  // privies and woodshed at the rear corners
  const ox = Math.min(hu - 0.11, 0.38);
  for (const sx of [-1, 1]) {
    f.box(s, sx * ox, py, -hv + 0.08, 0.05, 0.07, 0.056, wc(rgb('#8f7a5a')), { top: wc(rgb('#5d4a38')) });
  }
  f.box(s, 0, py, -hv + 0.05, 0.12, 0.05, 0.04, wc(rgb('#7a5f43')), { top: wc(rgb('#5d4a38')) });
  schoolCourtYard(c, -hu + 0.08, vF + 0.1, hu - 0.08, hv - 0.06, py, rgb('#9a8b66'));
  // yard props: swing frame, picnic table, plank fence with a gate gap, vegetable beds behind the house
  detail(f, () => {
    const sw0 = -hu + 0.2, sv = vF + 0.25;
    for (const sx of [-1, 1]) f.box(m, sw0 + sx * 0.07, py + 0.006, sv, 0.008, 0.07, 0.008, P.steel);
    f.rbox(m, sw0 - 0.075, sv - 0.003, sw0 + 0.075, sv + 0.003, py + 0.076, 0.006, P.steel);
    for (const sx of [-0.03, 0.03]) {
      f.box(m, sw0 + sx, py + 0.04, sv, 0.002, 0.036, 0.002, P.steelDark);
      f.box(s, sw0 + sx, py + 0.034, sv, 0.016, 0.006, 0.01, wc(rgb('#8a5a3c')));
    }
    const tu = hu - 0.24, tv = vF + 0.26;
    f.rbox(s, tu - 0.05, tv - 0.022, tu + 0.05, tv + 0.022, py + 0.024, 0.006, wc(rgb('#8a5a3c')));
    for (const sz of [-1, 1]) f.rbox(s, tu - 0.05, tv + sz * 0.034 - 0.008, tu + 0.05, tv + sz * 0.034 + 0.008, py + 0.014, 0.005, wc(rgb('#8a5a3c')));
    for (const sx of [-1, 1]) f.box(s, tu + sx * 0.04, py + 0.006, tv, 0.006, 0.02, 0.07, wc(rgb('#6a4a30')));
    for (let i = 0; i < 3; i++) f.rbox(s, bw / 2 + 0.04 + i * 0.04, vB + 0.06, bw / 2 + 0.065 + i * 0.04, vB + 0.2, py + 0.004, 0.012, wc(rgb('#5a8a3c')), { top: wc(rgb('#6b9a45')) });
  });
  if (!boarded) {
    picketFence(c, -hu + 0.03, hu - 0.03, hv - 0.026, py, 0.04, wc(rgb('#f1ece0')), -0.06, 0.06);
    flagPole(f, -bw / 2 - 0.07, vF + 0.07, py, 0.2, lot.civCol);
    bench(f, bw / 2 + 0.08, vF + 0.04, true, py);
    f.tree(hu - 0.1, vB + 0.06, 0.8, rnd(lot, 1), false, py);
    f.tree(-hu + 0.12, vB + 0.1, 0.8, rnd(lot, 2), false, py);
  }
}

/** Victorian board school: long brick range, split "BOYS" and "GIRLS" entrance pavilions and a central fleche. */
function buildSchoolBoardSchool(lot: Lot): void {
  const c = mkC(lot, 223);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, shade(P.paving, 0.92), P.limestone[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = v0 + (hv - MARGIN) * 2 * 0.5;
  const brick = wc(rgb('#a8483a')), stone = wc(rgb('#e6d9bb')), slate = wc(rgb('#5a6674'));
  const topY = kitBlock(c, f, u0, v0, u1, vF, py, 2, {
    wall: brick, trim: stone, roof: slate, bayW: 0.1, winH: FLOOR_H * 0.78, wFrac: 0.56, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, entrance: false,
  }, seed);
  ringBand(f, u0, v0, u1, vF, py + FLOOR_H - 0.008, 0.016, 0.008, stone);
  pitchedRoof(f, u0, v0, u1, vF, topY, 0.12, slate, { kind: 'gable', overhang: 0.014, trim: stone, gableWall: brick, lit: activeLit, seed });
  // entrance pavilions at each end, each with its own arched door and carved name plaque
  const pw = Math.min(0.17, (u1 - u0) * 0.2);
  const pavs: Array<[number, string]> = [[u0 + pw / 2 + 0.01, 'boys'], [u1 - pw / 2 - 0.01, 'girls']];
  for (const [pu, who] of pavs) {
    const top = kitBlock(c, f, pu - pw / 2, vF + 0.002, pu + pw / 2, vF + 0.066, py, 2, {
      wall: brick, trim: stone, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, bands: false,
      blind: [1, 3, 2], entrance: false,
    }, seed + (who === 'boys' ? 3 : 9));
    pitchedRoof(f, pu - pw / 2 - 0.004, vF, pu + pw / 2 + 0.004, vF + 0.068, top, 0.11, slate, { kind: 'gable', ridgeU: false, overhang: 0.008, trim: stone, gableWall: stone });
    archDoor(c, pu, vF + 0.066, py + 0.02, 0.026, py + FLOOR_H * 0.9, DOOR);
    signBoard(f, pu, vF + 0.066, 0, 1, -pw * 0.4, pw * 0.4, py + FLOOR_H * 1.12, py + FLOOR_H * 1.34, stone, brick, who === 'boys' ? 4 : 5, 0.006);
    frontSteps(c, pu - pw * 0.28, pu + pw * 0.28, vF + 0.066, 0.03, py, stone);
  }
  // central ventilating fleche
  const my = topY + 0.12 + 0.014;
  f.box(s, 0, my - 0.012, (v0 + vF) / 2, 0.06, 0.062, 0.06, stone);
  f.cyl(s, 0, my + 0.05, (v0 + vF) / 2, 0.034, 0.05, wc(rgb('#6a7f78')), 8, 0.018);
  f.cyl(s, 0, my + 0.1, (v0 + vF) / 2, 0.02, 0.07, slate, 8, 0);
  f.cyl(m, 0, my + 0.17, (v0 + vF) / 2, 0.003, 0.03, P.gold, 4, 0.001);
  roofChimney(c, u0 + 0.1, (v0 + vF) / 2, topY + 0.07, 0.03, 0.1, brick, stone);
  roofChimney(c, u1 - 0.1, (v0 + vF) / 2, topY + 0.07, 0.03, 0.1, brick, stone);
  // divided yards: a brick screen wall down the middle, a court on each side, iron railings to the street
  const yV0 = vF + 0.108;
  if (hv - 0.07 > yV0 + 0.1) {
    f.rbox(s, -0.008, yV0, 0.008, hv - 0.06, py, 0.04, brick, { top: stone });
    schoolCourtYard(c, u0 + 0.02, yV0, -0.03, hv - 0.07, py, rgb('#4f7f63'));
    schoolCourtYard(c, 0.03, yV0, u1 - 0.02, hv - 0.07, py, rgb('#7a6a8f'));
  }
  picketFence(c, u0, u1, hv - 0.036, py, 0.05, IRON, -0.05, 0.05);
  if (!boarded) {
    lampPost(f, -0.09, hv - 0.048, py, 0.088, on);
    lampPost(f, 0.09, hv - 0.048, py, 0.088, on);
  }
}

/** Beaux-Arts high school: rusticated limestone, end pavilions under mansards, a tetrastyle-plus portico and a copper dome. */
function buildSchoolBeauxArtsHigh(lot: Lot): void {
  const c = mkC(lot, 227);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, P.paving, P.limestone[1]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = v0 + (hv - MARGIN) * 2 * 0.5;
  const stone = wc(rgb('#e0d3b6')), trim = wc(rgb('#f4eedf')), copper = wc(rgb('#6aa592')), grey = wc(rgb('#7b8794'));
  const pw = Math.min(0.2, (u1 - u0) * 0.22);
  const gap = 0.012;
  const blk = (a: number, b: number, depthExtra: number, blind: number[], sd: number): number =>
    kitBlock(c, f, a, v0, b, vF + depthExtra, py, 3, {
      wall: stone, trim, roof: grey, bayW: 0.1, winH: FLOOR_H * 0.72, wFrac: 0.58, lit: activeLit, boarded,
      parapet: false, clutter: false, bands: false, entrance: false, blind,
    }, seed + sd);
  const cTop = blk(u0 + pw + gap, u1 - pw - gap, 0, [1, 3], 1);
  const lTop = blk(u0, u0 + pw, 0.036, [1], 5);
  const rTop = blk(u1 - pw, u1, 0.036, [3], 9);
  mansard(f, u0, v0, u0 + pw, vF + 0.036, lTop, 0.07, copper, activeLit, seed);
  mansard(f, u1 - pw, v0, u1, vF + 0.036, rTop, 0.07, copper, activeLit, seed + 2);
  // balustraded roof of the central range and the rotunda dome
  roofCap(c, u0 + pw + gap, v0, u1 - pw - gap, vF, cTop, trim, '#7a756c', 0.022, 0.014);
  f.rbox(s, u0 + pw + gap, vF - 0.014, u1 - pw - gap, vF, cTop + 0.004, 0.026, trim);
  const dr = Math.min(0.12, (u1 - u0) * 0.13);
  domeOnDrum(f, 0, (v0 + vF) / 2 - 0.01, cTop, dr, 0.05, trim, copper, true, activeLit);
  // central colonnade and pediment
  const cw = Math.min(0.3, (u1 - u0) * 0.34);
  const top = colonnade(c, -cw / 2, cw / 2, vF, 0.06, py, FLOOR_H * 2.05, 6, trim);
  pediment(c, -cw / 2, cw / 2, vF, 0.06, top, 0.05, trim, copper);
  archDoor(c, 0, vF, py + 0.012, 0.03, py + FLOOR_H * 0.92, DOOR, true);
  lantern(c, -cw / 2 - 0.04, vF + 0.012, py + 0.08);
  lantern(c, cw / 2 + 0.04, vF + 0.012, py + 0.08);
  // forecourt: formal lawn quarters, fountain-free path, playing court at the street edge
  const yV0 = vF + 0.12;
  if (hv - 0.07 > yV0 + 0.1) {
    lawn(f, u0 + 0.02, yV0, -0.05, hv - 0.075, wc(P.lawn), py);
    schoolCourtYard(c, 0.05, yV0, u1 - 0.02, hv - 0.07, py, rgb('#3f709c'));
  }
  if (!boarded) {
    flagPole(f, -hu + 0.07, hv - 0.06, py, 0.2, lot.civCol);
    lampPost(f, hu - 0.07, vF + 0.06, py, 0.09, on);
    bikeRack(c, u0 + 0.08, vF + 0.05, py);
  }
}

/** Streamline Moderne school: white stucco, speed-line bands, rounded stair tower with glass-block slot and a chrome pylon. */
function buildSchoolStreamline(lot: Lot): void {
  const c = mkC(lot, 229);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#cfcabe'), rgb('#9fa6a8'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = v0 + (hv - MARGIN) * 2 * 0.46;
  const white = wc(rgb('#f1eee6')), teal = wc(rgb('#3f8190')), roofC = wc(rgb('#b8b2a4'));
  const topY = kitBlock(c, f, u0, v0, u1, vF, py, 2, {
    wall: white, trim: wc(rgb('#d6dcdc')), roof: roofC, bayW: 0.15, winH: FLOOR_H * 0.55, wFrac: 0.84, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  ringBand(f, u0, v0, u1, vF, py + FLOOR_H - 0.006, 0.012, 0.01, teal);
  ringBand(f, u0, v0, u1, vF, topY - 0.03, 0.012, 0.01, teal);
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, vF + 0.01, topY, 0.02, white, { top: wc(rgb('#8f9aa0')) });
  roofCap(c, u0 - 0.01, v0 - 0.01, u1 + 0.01, vF + 0.01, topY + 0.02, white, '#7a8389', 0.016, 0.014);
  // rounded stair tower on the street corner
  const tr = 0.085, tu = u0 + tr + 0.01, tv = vF - tr + 0.03;
  const th = FLOOR_H * 3.05;
  f.cyl(s, tu, py, tv, tr, th, white, 14, tr);
  f.cyl(s, tu, py + th, tv, tr * 1.08, 0.018, teal, 14, tr * 1.08);
  for (const dy of [0.12, 0.2]) f.cyl(s, tu, py + dy, tv, tr * 1.03, 0.012, teal, 14, tr * 1.03);
  glassPane(c, tu, tv + tr, 0, 1, -0.022, 0.022, py + 0.03, py + th - 0.03, GLASS, COOL_LIT, 0.18, 0.007);
  // chrome pylon fin above the tower (the crown)
  f.box(m, tu, py + th + 0.018, tv, 0.016, 0.1, 0.05, P.steel);
  f.box(s, tu, py + th + 0.118, tv, 0.01, 0.03, 0.03, teal);
  // curved entrance canopy on slim chrome posts
  const eu = Math.min(0.16, (u1 - u0) * 0.2);
  f.rbox(s, eu - 0.11, vF + 0.004, eu + 0.11, vF + 0.085, py + 0.1, 0.014, teal, { top: white });
  for (const sx of [-1, 1]) f.cyl(m, eu + sx * 0.085, py, vF + 0.075, 0.006, 0.1, P.steel, 6);
  paneRow(c, eu - 0.05, eu + 0.05, vF, py + 0.015, py + 0.09, 2, GLASS, COOL_LIT, 0.18, 0.009);
  signStrip(c, eu - 0.07, eu + 0.07, vF, py + 0.11, 0.02, rgb('#cfe9ff'));
  roofPenthouse(c, 0.18, (v0 + vF) / 2, topY + 0.0232, 0.12, 0.09, 0.05, white, teal);
  detail(f, () => {
    for (const rr of [0.014, 0.034]) f.rbox(m, u0 + 0.03, vF - 0.004 + 0.02, u1 - 0.03, vF + 0.002 + 0.02, topY + 0.024 + rr, 0.004, P.steel);
    hvac(f, -0.14, (v0 + vF) / 2, topY + 0.0232, 0.07, 0.05, 0.03);
  });
  schoolCourtYard(c, u0 + 0.12, vF + 0.1, u1 - 0.04, hv - 0.06, py, rgb('#3d7f88'));
  if (!boarded) {
    flagPole(f, u1 - 0.05, vF + 0.07, py, 0.18, lot.civCol);
    bench(f, u0 + 0.1, vF + 0.062, true, py); // clear of the stair tower's window frame
    lampPost(f, hu - 0.07, hv - 0.05, py, 0.09, on);
  }
}

/** Open-air school: three timber pavilions with fold-back glazing and butterfly roofs, linked by a covered walk. */
function buildSchoolOpenAir(lot: Lot): void {
  const c = mkC(lot, 233);
  const { f, s, m, hu, hv, boarded, on, wc } = c;
  const py = site(c, rgb('#c3bfa9'), rgb('#98a07f'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  lawn(f, u0, v0, u1, hv - 0.06, wc(rgb('#7fae58')), py);
  const gy = py + 0.008;
  const pw = Math.min(0.29, ((u1 - u0) - 0.05) / 3);
  const concrete = wc(rgb('#cfc9bb')), timber = wc(rgb('#b0804f')), roofC = wc(rgb('#6d8a64'));
  const walkV = v0 + 0.46;
  for (let i = 0; i < 3; i++) {
    const cu = u0 + 0.025 + pw / 2 + i * ((u1 - u0 - 0.05 - pw) / 2);
    const vb = v0 + 0.02 + (i === 1 ? 0.1 : 0);
    const vf = vb + 0.29;
    f.rbox(s, cu - pw / 2, vb, cu + pw / 2, vf, gy, 0.012, concrete);
    f.rbox(s, cu - pw / 2, vb, cu + pw / 2, vb + 0.014, gy + 0.012, 0.09, concrete);
    f.rbox(s, cu - pw / 2, vb, cu - pw / 2 + 0.014, vf, gy + 0.012, 0.09, concrete);
    f.rbox(s, cu + pw / 2 - 0.014, vb, cu + pw / 2, vf, gy + 0.012, 0.09, concrete);
    // fold-back glazing on the open (+v) side
    const n = Math.max(2, Math.round(pw / 0.09));
    paneRow(c, cu - pw / 2 + 0.02, cu + pw / 2 - 0.02, vf, gy + 0.02, gy + 0.098, n, GLASS, WARM_LIT, 0.2, 0.004);
    for (let k = 0; k <= n; k++) {
      const mu = cu - pw / 2 + 0.02 + ((pw - 0.04) * k) / n;
      f.box(m, mu, gy + 0.012, vf + 0.003, 0.006, 0.09, 0.006, P.steel);
    }
    // butterfly roof: two planes falling to a central gutter, deep overhang to the open side
    const vm = (vb + vf) / 2;
    slopedRoof(c, cu - pw / 2 - 0.012, vb - 0.01, cu + pw / 2 + 0.012, vm, gy + 0.102, 0.012, 0.05, roofC, timber);
    slopedRoof(c, cu - pw / 2 - 0.012, vm + 0.004, cu + pw / 2 + 0.012, vf + 0.05, gy + 0.102, 0.05, 0.012, shade(roofC, 1.08), timber);
    if (on) f.box(c.e, cu, gy + 0.1, vf + 0.02, 0.05, 0.004, 0.012, GLOW, { e: 2.7 });
    // beds of lessons on the lawn in front
    f.rbox(s, cu - 0.05, vf + 0.058, cu + 0.05, vf + 0.088, gy, 0.01, timber);
  }
  // linking covered walk with slim timber posts
  f.rbox(s, u0 + 0.05, walkV + 0.12, u1 - 0.05, walkV + 0.17, gy, 0.006, concrete);
  detail(f, () => {
    const n = Math.max(4, Math.round((u1 - u0) / 0.2));
    for (let k = 0; k <= n; k++) {
      const pu = u0 + 0.07 + ((u1 - u0 - 0.14) * k) / n;
      f.box(s, pu, gy + 0.006, walkV + 0.17, 0.01, 0.07, 0.01, timber);
    }
  });
  f.rbox(s, u0 + 0.04, walkV + 0.115, u1 - 0.04, walkV + 0.18, gy + 0.076, 0.01, roofC, { top: shade(roofC, 1.12) });
  schoolCourtYard(c, u0 + 0.1, walkV + 0.24, u1 - 0.1, hv - 0.08, py + 0.008, rgb('#9c9a78'));
  if (!boarded) {
    f.tree(u0 + 0.12, hv - 0.2, 0.8, rnd(lot, 3), false, gy);
    f.tree(u1 - 0.05, v0 + 0.4, 0.7, rnd(lot, 4), false, gy);
    bikeRack(c, 0, walkV + 0.2, gy);
  }
}

/** Brutalist comprehensive: board-marked concrete slab on pilotis, ribbon windows under deep hoods, stair tower and sports hall. */
function buildSchoolBrutalist(lot: Lot): void {
  const c = mkC(lot, 239);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#b9b5aa'), rgb('#8d8a82'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = v0 + (hv - MARGIN) * 2 * 0.48;
  const conc = wc(rgb('#a39e94')), concLt = wc(rgb('#bdb8ac')), hood = wc(rgb('#8d8981'));
  // glazed undercroft on pilotis
  const uc = py + 0.1;
  f.rbox(g, u0 + 0.05, v0 + 0.05, u1 - 0.05, vF - 0.05, py, 0.1, dayGlassTint(GLASS_DEEP, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
  const nP = Math.max(4, Math.round((u1 - u0) / 0.18));
  for (let i = 0; i <= nP; i++) {
    const pu = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / nP;
    f.rbox(s, pu - 0.018, vF - 0.045, pu + 0.018, vF - 0.01, py, 0.1, conc);
  }
  // cantilevered classroom slab, two storeys of ribbon window behind deep hoods
  const topY = kitBlock(c, f, u0 - 0.0, v0, u1, vF + 0.03, uc, 2, {
    wall: conc, trim: hood, roof: concLt, bayW: 0.2, winH: FLOOR_H * 0.4, wFrac: 0.92, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  for (const k of [0, 1]) {
    f.rbox(s, u0 - 0.012, vF + 0.026, u1 + 0.012, vF + 0.07, uc + 0.036 + k * FLOOR_H, 0.014, hood, { top: concLt });
  }
  f.rbox(s, u0, v0, u1, vF + 0.03, topY, 0.026, conc, { top: concLt });
  roofCap(c, u0, v0, u1, vF + 0.03, topY + 0.026, concLt, '#7a7770', 0.018, 0.014);
  // service / stair tower with slit windows
  const tw = 0.13;
  f.rbox(s, u1 - tw - 0.02, v0 + 0.03, u1 - 0.02, v0 + 0.03 + tw, topY + 0.026, 0.12, conc, { top: concLt });
  for (const dy of [0.03, 0.07, 0.1]) f.face(g, u1 - tw / 2 - 0.02, v0 + 0.03 + tw, 0, 1, -0.012, 0.012, topY + 0.026 + dy, topY + 0.026 + dy + 0.02, dayGlassTint(GLASS_DEEP, COOL_LIT, on, 0.14), on ? 0.17 : 0, 0.004);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(m, -hu * 0.4 + i * 0.07, topY + 0.0292, (v0 + vF) / 2, 0.05, 0.026, 0.05, P.hvac);
  });
  // sports hall: monolithic box with sawtooth roof lights, rear corner
  const sh0 = u0 + 0.02;
  const sh1 = u0 + Math.min(0.36, (u1 - u0) * 0.42);
  f.rbox(s, sh0, vF + 0.12, sh1, hv - 0.15, py, 0.15, conc, { top: concLt });
  for (let k = 0; k < 3; k++) {
    const a = vF + 0.14 + k * ((hv - 0.15 - vF - 0.14) / 3);
    f.rbox(g, sh0 + 0.02, a, sh1 - 0.02, a + 0.016, py + 0.15, 0.03, dayGlassTint(GLASS, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
  }
  schoolCourtYard(c, sh1 + 0.06, vF + 0.12, u1 - 0.04, hv - 0.06, py, rgb('#6c7f8f'));
  frontSteps(c, 0.0, 0.2, vF - 0.012, 0.05, py, concLt);
  if (!boarded) {
    bench(f, -0.1, vF + 0.075, true, py);
    lampPost(f, u1 - 0.05, vF + 0.1, py, 0.09, on);
  }
  // slit windows on the sports hall, planting and a climbing frame in the yard
  detail(f, () => {
    for (let i = 0; i < 4; i++) glassPane(c, sh0, vF + 0.16 + i * ((hv - 0.15 - vF - 0.2) / 3), -1, 0, -0.011, 0.011, py + 0.045, py + 0.12, GLASS_DEEP, COOL_LIT, 0.17, 0.004);
    bed(f, u1 - 0.22, hv - 0.052, u1 - 0.02, hv - 0.025, py, concLt, wc(rgb('#5f9a4a')));
    bed(f, -0.14, hv - 0.052, 0.12, hv - 0.025, py, concLt, wc(rgb('#5f9a4a')));
    drums(f, sh1 + 0.035, py, vF + 0.14, 2, wc(rgb('#3f6a8c')), false);
  });
}

/** Glass campus school: three glazed teaching pavilions with sedum roofs round a skylit atrium street and a solar canopy. */
function buildSchoolGlassCampus(lot: Lot): void {
  const c = mkC(lot, 241);
  const { f, s, g, m, hu, hv, boarded, on, wc } = c;
  const py = site(c, rgb('#d3d2cb'), rgb('#9aa59f'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const glassCol = dayGlassTint(GLASS, COOL_LIT, on, 0.14);
  const white = wc(rgb('#f0f1ee')), timber = wc(rgb('#c69a68')), sedum = wc(rgb('#79a853'));
  const bw = Math.min(0.3, (u1 - u0) * 0.3);
  const vF = v0 + (hv - MARGIN) * 2 * 0.5;
  const wings: Array<[number, number, number]> = [[u0, u0 + bw, 3], [-bw / 2, bw / 2, 2], [u1 - bw, u1, 3]];
  for (const [a, b, fl] of wings) {
    const h = fl * FLOOR_H;
    f.rbox(g, a, v0, b, vF, py, h, glassCol, { e: on ? 0.17 : 0 });
    for (let k = 1; k < fl; k++) ringBand(f, a, v0, b, vF, py + k * FLOOR_H - 0.01, 0.012, 0.006, white);
    detail(f, () => {
      const nm = Math.max(3, Math.round((b - a) / 0.07));
      for (let i = 0; i <= nm; i++) {
        const mu = a + ((b - a) * i) / nm;
        f.box(m, mu, py, vF + 0.003, 0.005, h, 0.005, P.steel);
      }
      for (let i = 0; i < 4; i++) f.box(s, a + 0.03 + i * (b - a - 0.06) / 3, py, v0 - 0.004, 0.012, h, 0.01, timber);
    });
    // green roof framed by a bright parapet
    f.rbox(s, a - 0.01, v0 - 0.01, b + 0.01, vF + 0.01, py + h, 0.012, white);
    parapet(f, a - 0.01, v0 - 0.01, b + 0.01, vF + 0.01, py + h + 0.012, 0.022, 0.012, white);
    f.flat(s, a + 0.004, v0 + 0.004, b - 0.004, vF - 0.004, py + h + 0.0145, sedum);
  }
  // skylit atrium street between the wings (low barrel vault in glass)
  const au0 = u0 + bw + 0.012, au1 = u1 - bw - 0.012;
  if (au1 > au0 + 0.1) {
    f.barrelV(g, au0, au1, v0 + 0.03, vF - 0.02, py + 0.02, 0.06, glassCol, 8, on ? 0.17 : 0);
  }
  // timber entrance canopy + steady sign
  f.rbox(s, -0.15, vF + 0.002, 0.15, vF + 0.07, py + 0.11, 0.014, timber, { top: white });
  signStrip(c, -0.1, 0.1, vF, py + 0.128, 0.016, rgb('#d8efe0'));
  // solar canopy over the front court
  const cy = py + 0.1;
  const cV0 = vF + 0.1, cV1 = Math.min(hv - 0.1, vF + 0.26);
  if (cV1 > cV0 + 0.05) {
    slopedRoof(c, u0 + 0.06, cV0, u1 - 0.06, cV1, cy, 0.022, 0.006, wc(rgb('#43607f')), P.steel);
    detail(f, () => {
      for (const sx of [u0 + 0.08, 0, u1 - 0.08]) for (const sv of [cV0 + 0.01, cV1 - 0.01]) f.box(m, sx, py, sv, 0.008, 0.1, 0.008, P.steel);
    });
  }
  schoolCourtYard(c, u0 + 0.06, Math.min(hv - 0.2, vF + 0.28), u1 - 0.06, hv - 0.05, py, rgb('#5f9a6e'));
  if (!boarded) {
    bikeRack(c, -0.18, vF + 0.09, py);
    bikeRack(c, 0.18, vF + 0.09, py);
    f.tree(u0 + 0.06, hv - 0.12, 0.9, rnd(lot, 5), false, py);
  }
}

/** Montessori courtyard school: single-storey pastel U with inward-sloping roofs round a garden court with a pergola. */
function buildSchoolMontessori(lot: Lot): void {
  const c = mkC(lot, 251);
  const { f, s, hu, hv, activeLit, boarded, wc, seed } = c;
  const py = site(c, rgb('#d9cfae'), rgb('#a8b58a'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.12;
  const wing = Math.min(0.2, (u1 - u0) * 0.24);
  const cols = [wc(rgb('#e8c98a')), wc(rgb('#a9c7a0')), wc(rgb('#e7aa94'))];
  const trim = wc(rgb('#fbf6ea')), roofC = wc(rgb('#7da38f'));
  const back = kitBlock(c, f, u0, v0, u1, v0 + wing, py, 1, {
    wall: cols[0], trim, roof: roofC, bayW: 0.11, wFrac: 0.6, lit: activeLit, boarded, parapet: false, clutter: false, bands: false,
    cornice: false, entrance: false, blind: [], office: false,
  }, seed);
  const sideV0 = v0 + wing + 0.02;
  const left = kitBlock(c, f, u0, sideV0, u0 + wing, vF, py, 1, {
    wall: cols[1], trim, roof: roofC, bayW: 0.11, wFrac: 0.6, lit: activeLit, boarded, parapet: false, clutter: false, bands: false,
    cornice: false, entrance: false, blind: [2],
  }, seed + 3);
  const right = kitBlock(c, f, u1 - wing, sideV0, u1, vF, py, 1, {
    wall: cols[2], trim, roof: roofC, bayW: 0.11, wFrac: 0.6, lit: activeLit, boarded, parapet: false, clutter: false, bands: false,
    cornice: false, entrance: false, blind: [2],
  }, seed + 7);
  // roofs fall toward the courtyard
  slopedRoof(c, u0 - 0.01, v0 - 0.01, u1 + 0.01, v0 + wing + 0.01, back, 0.025, 0.07, roofC, trim);
  pitchedRoof(f, u0, sideV0, u0 + wing, vF, left, 0.07, roofC, { kind: 'hip', overhang: 0.012, trim });
  pitchedRoof(f, u1 - wing, sideV0, u1, vF, right, 0.07, roofC, { kind: 'hip', overhang: 0.012, trim });
  // garden court: raised beds, sand pit, pergola and a tree
  const cu0 = u0 + wing + 0.03, cu1 = u1 - wing - 0.03, cv0 = v0 + wing + 0.04, cv1 = vF - 0.02;
  if (cu1 > cu0 + 0.1 && cv1 > cv0 + 0.1) {
    lawn(f, cu0, cv0, cu1, cv1, wc(P.lawn), py);
    f.rbox(s, cu0 + 0.02, cv1 - 0.08, cu0 + 0.1, cv1 - 0.02, py + 0.008, 0.014, wc(rgb('#e2cd92')));
    for (const bu of [cu1 - 0.12, cu1 - 0.05]) f.rbox(s, bu - 0.03, cv0 + 0.03, bu + 0.03, cv0 + 0.09, py + 0.008, 0.02, wc(rgb('#8a6a4a')), { top: wc(rgb('#5b9a45')) });
    const pu = (cu0 + cu1) / 2;
    detail(f, () => {
      for (const sx of [-1, 1]) for (const sv of [0, 1]) f.box(s, pu + sx * 0.08, py + 0.008, (cv0 + cv1) / 2 + sv * 0.07, 0.008, 0.07, 0.008, trim);
      for (const sv of [0, 1]) f.rbox(s, pu - 0.09, (cv0 + cv1) / 2 + sv * 0.07 - 0.005, pu + 0.09, (cv0 + cv1) / 2 + sv * 0.07 + 0.005, py + 0.078, 0.008, trim);
    });
    f.tree(pu, cv0 + 0.1, 0.9, rnd(lot, 6), false, py + 0.008);
  }
  // door on each wing, painted to match, and a low gate across the open front
  frontDoor(c, u0 + wing / 2, vF, py + 0.012, 0.04, 0.06, rgb('#c9553f'));
  frontDoor(c, u1 - wing / 2, vF, py + 0.012, 0.04, 0.06, rgb('#3f7fa8'));
  schoolCourtYard(c, u0 + 0.06, vF + 0.07, u1 - 0.06, hv - 0.05, py, rgb('#b9a37a'));
  picketFence(c, cu0, cu1, vF - 0.012, py, 0.04, wc(rgb('#e7d9b8')), -0.03, 0.03);
  if (!boarded) {
    lantern(c, 0, vF - 0.02, py + 0.04);
  }
}

/** Sports college: brick teaching block, barrel-vaulted gymnasium, floodlit pitch with goals and a running track. */
function buildSchoolSportsCollege(lot: Lot): void {
  const c = mkC(lot, 257);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#c8c2b3'), rgb('#8f9a82'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = v0 + (hv - MARGIN) * 2 * 0.38;
  const brick = wc(rgb('#b0583f')), stone = wc(rgb('#eadfc6')), roofC = wc(rgb('#8f958f'));
  const split = u0 + (u1 - u0) * 0.52;
  const topY = kitBlock(c, f, u0, v0, split, vF, py, 3, {
    wall: brick, trim: stone, roof: roofC, bayW: 0.1, winH: FLOOR_H * 0.66, wFrac: 0.6, lit: activeLit, boarded, parapet: true,
    clutter: false, entrance: false,
  }, seed);
  // gym hall: taller steel-vault volume with clerestory glass and bold name board
  const gu0 = split + 0.014;
  f.rbox(s, gu0, v0, u1, vF, py, 0.17, wc(rgb('#d7d3c6')), { top: wc(rgb('#d7d3c6')) });
  f.barrelU(s, gu0, u1, v0, vF, py + 0.17, 0.1, wc(rgb('#9fb4c4')), 10, 0, wc(rgb('#c6c3b6')));
  f.rbox(c.g, gu0 + 0.03, vF + 0.003, u1 - 0.03, vF + 0.007, py + 0.1, 0.05, dayGlassTint(GLASS, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
  signStrip(c, gu0 + 0.05, u1 - 0.05, vF, py + 0.16, 0.026, rgb('#ffe6a8'));
  frontDoor(c, (u0 + split) / 2, vF, py + 0.012, 0.06, 0.075, rgb('#2f5d8a'));
  f.rbox(s, (u0 + split) / 2 - 0.05, vF + 0.002, (u0 + split) / 2 + 0.05, vF + 0.05, py + 0.095, 0.012, stone);
  f.flat(s, u0 + 0.024, v0 + 0.024, split - 0.024, vF - 0.024, topY + 0.0032, wc(rgb('#77716a')));
  roofPenthouse(c, u0 + 0.12, (v0 + vF) / 2, topY + 0.0032, 0.09, 0.07, 0.04, brick, stone);
  detail(f, () => hvac(f, split - 0.09, (v0 + vF) / 2, topY + 0.0032, 0.06, 0.05, 0.03));
  // playing field: grass pitch, white lines, goals, running track and floodlight masts
  const fv0 = vF + 0.1, fv1 = hv - 0.06;
  if (fv1 > fv0 + 0.12) {
    const fx1 = u0 + (u1 - u0) * 0.62;
    f.rbox(s, u0 + 0.02, fv0, fx1, fv1, py, 0.006, wc(rgb('#c0714f')));
    const pu0 = u0 + 0.06, pu1 = fx1 - 0.04, pv0 = fv0 + 0.025, pv1 = fv1 - 0.025;
    schoolCourtYard(c, fx1 + 0.04, fv0, u1 - 0.02, fv1, py, rgb('#4a6f9a'));
    f.rbox(s, pu0, pv0, pu1, pv1, py + 0.006, 0.004, wc(rgb('#5f9f46')));
    const ly = py + 0.0125;
    const lw = 0.005;
    f.flat(s, pu0 + 0.01, pv0 + 0.01, pu1 - 0.01, pv0 + 0.01 + lw, ly, CHALK_W);
    f.flat(s, pu0 + 0.01, pv1 - 0.01 - lw, pu1 - 0.01, pv1 - 0.01, ly, CHALK_W);
    f.flat(s, pu0 + 0.01, pv0 + 0.016, pu0 + 0.01 + lw, pv1 - 0.016, ly, CHALK_W);
    f.flat(s, pu1 - 0.01 - lw, pv0 + 0.016, pu1 - 0.01, pv1 - 0.016, ly, CHALK_W);
    f.flat(s, (pu0 + pu1) / 2 - 0.0025, pv0 + 0.016, (pu0 + pu1) / 2 + 0.0025, pv1 - 0.016, ly, CHALK_W);
    detail(f, () => {
      for (const gu of [pu0 + 0.014, pu1 - 0.014]) {
        f.box(m, gu, py + 0.01, (pv0 + pv1) / 2 - 0.02, 0.004, 0.03, 0.004, P.white);
        f.box(m, gu, py + 0.01, (pv0 + pv1) / 2 + 0.02, 0.004, 0.03, 0.004, P.white);
        f.box(m, gu, py + 0.04, (pv0 + pv1) / 2, 0.004, 0.004, 0.044, P.white);
      }
    });
    for (const [mu, mv] of [[u0 + 0.03, fv0 + 0.02], [fx1 - 0.01, fv0 + 0.02], [u0 + 0.03, fv1 - 0.02], [fx1 - 0.01, fv1 - 0.02]] as Array<[number, number]>) {
      f.cyl(m, mu, py + 0.006, mv, 0.004, 0.13, P.steelDark, 5);
      if (on) f.box(c.e, mu, py + 0.134, mv, 0.026, 0.01, 0.014, rgb('#fff3c4'), { e: 2.8 });
      else f.box(s, mu, py + 0.134, mv, 0.026, 0.01, 0.014, rgb('#9a9a8f'));
    }
  }
  if (!boarded) {
    flagPole(f, split - 0.01, vF + 0.07, py, 0.2, lot.civCol);
    bikeRack(c, u0 + 0.08, vF + 0.04, py);
  }
}

// ============================================================================
// HOSPITALS
// ============================================================================

/** Octagonal disc on any wall plane (round windows, emblems). */
function disc(c: CCtx, cu: number, cv: number, nu: number, nv: number, tc: number, y: number, r: number, col: RGB, e = 0, off = 0.004): void {
  const { f } = c;
  const tu = nv, tv = -nu;
  const bu = cu + nu * off + tu * tc, bv = cv + nv * off + tv * tc;
  const bat = e > 0 ? c.g : c.s;
  for (let i = 0; i < 8; i++) {
    const a0 = (i / 8) * Math.PI * 2, a1 = ((i + 1) / 8) * Math.PI * 2;
    f.tri(bat, [bu, y, bv], [bu + tu * Math.cos(a0) * r, y + Math.sin(a0) * r, bv + tv * Math.cos(a0) * r], [bu + tu * Math.cos(a1) * r, y + Math.sin(a1) * r, bv + tv * Math.cos(a1) * r], col, e);
  }
}

/** Medieval hospice: four stone ranges round a herb garth, gatehouse with bellcote, corner turrets and a cloister walk. */
function buildHospitalHospice(lot: Lot): void {
  const c = mkC(lot, 263);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#b9ae92'), rgb('#8b8068'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.14;
  const t = 0.12;
  const stone = wc(rgb('#e0d2ac')), trim = wc(rgb('#f4edd6')), tile = wc(rgb('#8c3a2c')), verdigris = wc(rgb('#4f8c78'));
  const st = (blind: number[], _fl = 1) => ({
    wall: stone, trim, roof: tile, bayW: 0.1 * k, winH: FLOOR_H * 0.7, wFrac: 0.36, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind,
  });
  const lTop = kitBlock(c, f, u0, v0, u0 + t, vF, py, 1, st([]), seed);
  const rTop = kitBlock(c, f, u1 - t, v0, u1, vF, py, 1, st([]), seed + 3);
  const hallTop = kitBlock(c, f, u0 + t, v0, u1 - t, v0 + t, py, 2, { ...st([1, 3], 2), winH: FLOOR_H * 0.78 }, seed + 5);
  const gw = 0.07;
  const flTop = kitBlock(c, f, u0 + t, vF - t, -gw, vF, py, 1, st([1, 2, 3]), seed + 7);
  const frTop = kitBlock(c, f, gw, vF - t, u1 - t, vF, py, 1, st([1, 2, 3]), seed + 11);
  pitchedRoof(f, u0, v0, u0 + t, vF, lTop, 0.085, tile, { kind: 'gable', ridgeU: false, overhang: 0.008, trim, gableWall: stone });
  pitchedRoof(f, u1 - t, v0, u1, vF, rTop, 0.085, tile, { kind: 'gable', ridgeU: false, overhang: 0.008, trim, gableWall: stone });
  const hr = pitchedRoof(f, u0 + t, v0, u1 - t, v0 + t, hallTop, 0.1, tile, { kind: 'gable', overhang: 0.008, trim, gableWall: stone });
  pitchedRoof(f, u0 + t, vF - t, -gw, vF, flTop, 0.07, tile, { kind: 'gable', overhang: 0.008, trim, gableWall: stone });
  pitchedRoof(f, gw, vF - t, u1 - t, vF, frTop, 0.07, tile, { kind: 'gable', overhang: 0.008, trim, gableWall: stone });
  // gatehouse bridging the passage, with a steep front gable and a bellcote
  const gTop = kitBlock(c, f, -gw, vF - t, gw, vF, py + 0.1, 1, st([1, 3]), seed + 13);
  const gr = pitchedRoof(f, -gw, vF - t, gw, vF, gTop, 0.09, tile, { kind: 'gable', ridgeU: false, overhang: 0.008, trim, gableWall: stone });
  // hospitaller bell tower over the gate (the crown): open belfry, verdigris cap, gilt cross
  f.box(s, 0, gr - 0.004, vF - t / 2, 0.06, 0.07, 0.06, stone);
  for (const sx of [-1, 1]) f.box(s, sx * 0.02, gr + 0.066, vF - t / 2, 0.012, 0.06, 0.05, trim);
  spire(c, 0, gr + 0.126, vF - t / 2, 0.052, 0.12, verdigris, 4);
  f.box(m, 0, gr + 0.244, vF - t / 2, 0.004, 0.036, 0.004, P.gold);
  f.box(m, 0, gr + 0.262, vF - t / 2, 0.022, 0.004, 0.004, P.gold);
  archDoor(c, 0, vF, py + 0.012, 0.045, py + 0.1, rgb('#2d2a26'));
  // chapel bellcote on the infirmary hall ridge
  f.box(s, 0, hr - 0.004, v0 + t / 2, 0.05, 0.05, 0.026, trim);
  archFace(f, on ? c.e : s, 0, v0 + t / 2 + 0.013, 0, 1, 0, 0.012, hr, hr + 0.04, on ? GLOW : wc(DOOR), on ? 2.7 : 0, 0.003);
  spire(c, 0, hr + 0.046, v0 + t / 2, 0.04, 0.05, tile, 4);
  // corner turrets
  for (const [tu, tv] of [[u0 + 0.012, v0 + 0.012], [u1 - 0.012, v0 + 0.012], [u0 + 0.012, vF - 0.012], [u1 - 0.012, vF - 0.012]] as Array<[number, number]>) {
    f.cyl(s, tu, py, tv, 0.04, 0.17, stone, 8, 0.04);
    f.cyl(s, tu, py + 0.17, tv, 0.047, 0.012, trim, 8, 0.047);
    f.cyl(s, tu, py + 0.182, tv, 0.046, 0.065, verdigris, 8, 0);
    f.cyl(m, tu, py + 0.246, tv, 0.003, 0.025, P.gold, 4, 0.001);
  }
  // garth: lawn, herb beds, well house and a cloister walk
  const g0 = u0 + t, g1 = u1 - t, gv0 = v0 + t, gv1 = vF - t;
  lawn(f, g0 + 0.04, gv0 + 0.03, g1 - 0.04, gv1 - 0.03, wc(P.lawn), py);
  const cx = 0, cz = (gv0 + gv1) / 2;
  f.cyl(s, cx, py + 0.008, cz, 0.032, 0.026, stone, 6, 0.03);
  f.cyl(s, cx, py + 0.034, cz, 0.036, 0.008, tile, 6, 0.036);
  spire(c, cx, py + 0.042, cz, 0.036, 0.03, tile, 6);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    f.rbox(s, cx + sx * 0.1 - 0.035, cz + sz * 0.06 - 0.022, cx + sx * 0.1 + 0.035, cz + sz * 0.06 + 0.022, py + 0.008, 0.012, wc(rgb('#7a5a3c')), { top: wc(rgb('#5b9a45')) });
  }
  f.rbox(s, g0, gv0, g0 + 0.03, gv1, py + 0.07, 0.008, tile);
  f.rbox(s, g1 - 0.03, gv0, g1, gv1, py + 0.07, 0.008, tile);
  detail(f, () => {
    const n = Math.max(3, Math.round((gv1 - gv0) / 0.07));
    for (let i = 0; i <= n; i++) {
      const pv = gv0 + ((gv1 - gv0) * i) / n;
      f.box(s, g0 + 0.026, py, pv, 0.008, 0.07, 0.008, trim);
      f.box(s, g1 - 0.026, py, pv, 0.008, 0.07, 0.008, trim);
    }
  });
  lantern(c, -gw - 0.02, vF + 0.012, py + 0.07);
  lantern(c, gw + 0.02, vF + 0.012, py + 0.07);
  hospitalYard(c, vF + 0.065, hv - 0.035, py);
  if (!boarded) f.tree(u1 - 0.1, hv - 0.14, 0.8, rnd(lot, 7), false, py);
}

/** Nightingale pavilion hospital: three parallel ward blocks with ridge ventilators and sanitary towers, joined by a clock-tower corridor. */
function buildHospitalNightingale(lot: Lot): void {
  const c = mkC(lot, 269);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, shade(P.paving, 0.95), rgb('#9a8e78'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.14;
  const brick = wc(rgb('#b2634a')), stone = wc(rgb('#eadfc6')), slate = wc(rgb('#5f6b7a'));
  const gap = 0.07;
  const pw = Math.max(0.12, (u1 - u0 - 2 * gap) / 3);
  const vP = vF - 0.13;
  const base = {
    wall: brick, trim: stone, roof: slate, bayW: 0.085 * k, winH: FLOOR_H * 0.84, wFrac: 0.58, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false,
  };
  for (let i = 0; i < 3; i++) {
    const a = u0 + i * (pw + gap), b = a + pw;
    const cu = (a + b) / 2;
    const top = kitBlock(c, f, a, v0 + 0.04, b, vP, py, 2, { ...base, blind: [2] }, seed + i * 5);
    const rt = pitchedRoof(f, a, v0 + 0.04, b, vP, top, 0.085, slate, { kind: 'gable', ridgeU: false, overhang: 0.008, trim: stone, gableWall: brick });
    const nv = 3;
    for (let q = 0; q < nv; q++) roofVentilator(c, cu, v0 + 0.04 + ((vP - v0 - 0.04) * (q + 1)) / (nv + 1), rt - 0.004, wc(stone), wc(P.copper));
    // sanitary tower at the far end, taller than the ridge
    const tw = Math.min(0.06, pw * 0.5);
    const tt = kitBlock(c, f, cu - tw / 2, v0, cu + tw / 2, v0 + 0.07, py, 4, { ...base, bayW: 0.06, winH: FLOOR_H * 0.5, blind: [2] }, seed + 40 + i);
    f.rbox(s, cu - tw / 2 - 0.008, v0 - 0.0, cu + tw / 2 + 0.008, v0 + 0.078, tt, 0.014, stone, { top: shade(stone, 1.05) });
    // garden strip between wards
    if (i < 2) {
      lawn(f, b + 0.01, v0 + 0.06, b + gap - 0.01, vP, wc(P.lawn), py);
      if (!boarded) bench(f, b + gap / 2, vP - 0.05, false, py + 0.008);
    }
  }
  // connecting corridor along the front, with a clock tower over the centre
  const cTop = kitBlock(c, f, u0, vP + 0.016, u1, vF, py, 1, {
    ...base, wFrac: 0.7, winH: FLOOR_H * 0.6, blind: [],
  }, seed + 60);
  f.rbox(s, u0, vP + 0.016, u1, vF, cTop, 0.012, slate, { top: wc(rgb('#8a8f94')) });
  const tu = 0.075;
  const clTop = kitBlock(c, f, -tu, vP + 0.026, tu, vF - 0.01, cTop + 0.012, 2, { ...base, blind: [], bayW: 0.1, winH: FLOOR_H * 0.6 }, seed + 61);
  pitchedRoof(f, -tu, vP + 0.026, tu, vF - 0.01, clTop, 0.1, slate, { kind: 'hip', overhang: 0.01, trim: stone });
  clockFace(f, 0, vF - 0.0, 0, 1, clTop - 0.05, 0.026, on);
  archDoor(c, 0, vF, py + 0.012, 0.03, py + FLOOR_H * 0.92, DOOR, true);
  redCrossBadge(c, tu * 0.0 + 0.16, vF, py + FLOOR_H * 0.8, 0.05);
  hospitalYard(c, vF + 0.065, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.07, vF + 0.05, py, 0.09, on);
    lampPost(f, hu - 0.07, vF + 0.05, py, 0.09, on);
  }
}

/** Beaux-Arts domed hospital: central rotunda, arcaded galleries and pedimented end pavilions. */
function buildHospitalBeauxDome(lot: Lot): void {
  const c = mkC(lot, 271);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, P.paving, P.limestone[1]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.15;
  const stone = wc(rgb('#e3d8bf')), trim = wc(rgb('#f6f1e4')), copper = wc(rgb('#6aa592')), grey = wc(rgb('#8d949b'));
  const cw = 0.3, pw = 0.17;
  const base = {
    wall: stone, trim, roof: grey, bayW: 0.1 * k, winH: FLOOR_H * 0.74, wFrac: 0.56, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, entrance: false,
  };
  const cTop = kitBlock(c, f, -cw / 2, v0, cw / 2, vF, py, 3, { ...base, blind: [1, 3] }, seed);
  const gA = cw / 2, gB = u1 - pw;
  for (const sx of [-1, 1]) {
    const a = sx < 0 ? -gB : gA, b = sx < 0 ? -gA : gB;
    const gTop = kitBlock(c, f, a, v0 + 0.05, b, vF - 0.03, py, 1, { ...base, blind: sx < 0 ? [1, 3] : [1, 3] }, seed + 3 + sx);
    roofCap(c, a, v0 + 0.05, b, vF - 0.03, gTop, trim, '#7a756c', 0.016, 0.012);
    f.rbox(s, a, vF - 0.03 - 0.014, b, vF - 0.03, gTop + 0.004, 0.024, trim);
    const pa = sx < 0 ? u0 : u1 - pw, pb = sx < 0 ? u0 + pw : u1;
    const pTop = kitBlock(c, f, pa, v0, pb, vF + 0.03, py, 2, { ...base, blind: sx < 0 ? [1] : [3] }, seed + 9 + sx);
    pitchedRoof(f, pa, v0, pb, vF + 0.03, pTop, 0.09, copper, { kind: 'hip', overhang: 0.01, trim });
    const pc = (pa + pb) / 2;
    const top = colonnade(c, pc - 0.06, pc + 0.06, vF + 0.03, 0.03, py, FLOOR_H * 1.2, 3, trim);
    pediment(c, pc - 0.06, pc + 0.06, vF + 0.03, 0.03, top, 0.03, trim, copper);
  }
  roofCap(c, -cw / 2, v0, cw / 2, vF, cTop, trim, '#7a756c', 0.022, 0.014);
  f.rbox(s, -cw / 2 - 0.01, vF - 0.012, cw / 2 + 0.01, vF, cTop + 0.004, 0.028, trim);
  const dr = 0.095;
  domeOnDrum(f, 0, (v0 + vF) / 2 - 0.02, cTop, dr, 0.055, trim, copper, true, activeLit);
  const ctop = colonnade(c, -cw * 0.4, cw * 0.4, vF, 0.055, py, FLOOR_H * 2.0, 4, trim);
  pediment(c, -cw * 0.4, cw * 0.4, vF, 0.055, ctop, 0.045, trim, copper);
  archDoor(c, 0, vF, py + 0.012, 0.03, py + FLOOR_H * 0.9, DOOR, true);
  redCrossBadge(c, 0, vF + 0.058, py + FLOOR_H * 2.0 + 0.04, 0.05);
  detail(f, () => {
    for (const sx of [-1, 1]) f.box(m, sx * (cw / 2 + 0.04), py, vF + 0.1, 0.008, 0.07, 0.008, P.steelDark);
  });
  hospitalYard(c, vF + 0.1, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -cw / 2 - 0.02, vF + 0.08, py, 0.09, on);
    lampPost(f, cw / 2 + 0.02, vF + 0.08, py, 0.09, on);
  }
}

/** Art Deco setback tower hospital: four stepped tiers with piers, a gilded crown and a lit red-cross sign. */
function buildHospitalDecoTower(lot: Lot): void {
  const c = mkC(lot, 277);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#cbc3b1'), rgb('#8e8672'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.15;
  const buff = wc(rgb('#dccfae')), terra = wc(rgb('#a8664a')), roofC = wc(rgb('#aaa597'));
  const tier = (a: number, b: number, va: number, vb: number, y: number, floors: number, sd: number): number =>
    kitBlock(c, f, a, va, b, vb, y, floors, {
      wall: buff, trim: terra, roof: roofC, bayW: 0.1 * k, winH: FLOOR_H * 0.7, wFrac: 0.42, lit: activeLit, boarded, piers: true,
      parapet: false, clutter: false, bands: false, entrance: false, office: false,
    }, seed + sd);
  const w = u1 - u0;
  const t1 = tier(u0, u1, v0, vF, py, 3, 0);
  const t2 = tier(u0 + w * 0.13, u1 - w * 0.13, v0 + 0.02, vF - 0.07, t1, 2, 3);
  const t3 = tier(u0 + w * 0.26, u1 - w * 0.26, v0 + 0.04, vF - 0.14, t2, 2, 6);
  const t4 = tier(u0 + w * 0.36, u1 - w * 0.36, v0 + 0.06, vF - 0.2, t3, 2, 9);
  // terrace edging on the lower setbacks
  f.rbox(s, u0, vF - 0.012, u1, vF, t1 + 0.002, 0.018, buff);
  // crown: stepped gilded cap with a tall blade finial (the silhouette crown, never detail)
  const cu = 0, cv = (v0 + vF - 0.2 + 0.06) / 2;
  const hw = (w * 0.28) / 2;
  f.rbox(s, cu - hw - 0.01, cv - 0.07, cu + hw + 0.01, cv + 0.07, t4, 0.02, terra);
  f.rbox(s, cu - hw * 0.7, cv - 0.05, cu + hw * 0.7, cv + 0.05, t4 + 0.02, 0.03, buff);
  f.rbox(s, cu - hw * 0.4, cv - 0.03, cu + hw * 0.4, cv + 0.03, t4 + 0.05, 0.03, wc(P.gold));
  f.box(c.m, cu, t4 + 0.08, cv, 0.014, 0.17, 0.014, P.gold);
  if (on) beacon(f, cu, cv, t4 + 0.25, 0.03);
  // lit red-cross sign band on the second tier and an ER canopy
  const lu = 0;
  f.rbox(s, lu - 0.17, vF + 0.002, lu + 0.17, vF + 0.07, py + 0.1, 0.018, terra, { top: buff });
  signStrip(c, -0.12, 0.12, vF, py + FLOOR_H * 1.38, 0.02, rgb('#ffe2dc'));
  redCrossBadge(c, 0, vF, py + FLOOR_H * 2.1, 0.07);
  archDoor(c, 0, vF, py + 0.012, 0.035, py + 0.092, DOOR, true);
  hospitalYard(c, vF + 0.08, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
    securityBollards(c, -0.16, 0.16, vF + 0.072, py, 4, P.steel);
  }
}

/** Modernist sanatorium: white concrete slab with stacked sun balconies, rounded stair drum, dining wing, pines and a tall chimney. */
function buildHospitalModernSan(lot: Lot): void {
  const c = mkC(lot, 281);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#cfd0c6'), rgb('#9aa58b'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.17;
  const white = wc(rgb('#f2ecda')), mustard = wc(rgb('#dcb957')), roofC = wc(rgb('#b8b3a4'));
  const slabV0 = vF - 0.22;
  const top = kitBlock(c, f, u0 + 0.06, slabV0, u1 - 0.1, vF, py, 3, {
    wall: white, trim: mustard, roof: roofC, bayW: 0.16 * k, winH: FLOOR_H * 0.5, wFrac: 0.88, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false, blind: [1],
  }, seed);
  f.rbox(s, u0 + 0.05, slabV0 - 0.01, u1 - 0.09, vF + 0.01, top, 0.02, white, { top: wc(rgb('#cfd2cc')) });
  roofCap(c, u0 + 0.05, slabV0 - 0.01, u1 - 0.09, vF + 0.01, top + 0.02, white, '#7a7c76', 0.016, 0.012);
  // balcony slabs and rails on each floor
  for (let fl = 1; fl <= 3; fl++) {
    const by = py + fl * FLOOR_H - 0.012;
    f.rbox(s, u0 + 0.06, vF + 0.002, u1 - 0.1, vF + 0.055, by, 0.012, mustard, { top: white });
    detail(f, () => {
      f.rbox(g, u0 + 0.06, vF + 0.052, u1 - 0.1, vF + 0.056, by + 0.012, 0.03, dayGlassTint(GLASS, COOL_LIT, on, 0.14));
      const n = Math.max(4, Math.round((u1 - u0) / 0.1));
      for (let i = 0; i <= n; i++) f.box(m, u0 + 0.06 + ((u1 - u0 - 0.16) * i) / n, by + 0.012, vF + 0.0585, 0.004, 0.034, 0.004, P.steel);
    });
  }
  // dining wing at the rear-left, low with roof skylights, and a roof sun-deck pergola
  const dTop = kitBlock(c, f, u0 + 0.06, v0, u0 + 0.28, slabV0 - 0.016, py, 1, {
    wall: white, trim: mustard, roof: roofC, bayW: 0.12 * k, wFrac: 0.7, lit: activeLit, boarded, parapet: false, clutter: false, bands: false,
    cornice: false, entrance: false, blind: [0],
  }, seed + 5);
  roofSkylight(c, u0 + 0.17, (v0 + slabV0) / 2, dTop + 0.0012, 0.1, 0.07, 0.03, white, GLASS, COOL_LIT, 0.17);
  // curved stair drum with glass slot at the right end
  const tr = 0.075, tu = u1 - 0.1 + tr - 0.03, tv = vF - 0.08;
  f.cyl(s, tu, py, tv, tr, FLOOR_H * 3.3, white, 14, tr);
  f.cyl(s, tu, py + FLOOR_H * 3.3, tv, tr * 1.06, 0.014, mustard, 14, tr * 1.06);
  glassPane(c, tu, tv + tr, 0, 1, -0.02, 0.02, py + 0.03, py + FLOOR_H * 3.3 - 0.03, GLASS, COOL_LIT, 0.18, 0.007);
  // tall slim chimney (crown)
  f.cyl(s, u0 + 0.12, py, v0 + 0.04, 0.02, 0.42, wc(rgb('#d8cfc0')), 8, 0.016);
  f.cyl(s, u0 + 0.12, py + 0.42, v0 + 0.04, 0.019, 0.014, mustard, 8, 0.019);
  // second ward wing at the rear, stepped back from the first; between them the heliotherapy garden and sun terrace
  const wTop = kitBlock(c, f, u0 + 0.36, v0 + 0.02, u1 - 0.06, v0 + 0.2, py, 2, {
    wall: white, trim: mustard, roof: roofC, bayW: 0.13 * k, winH: FLOOR_H * 0.5, wFrac: 0.86, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false, blind: [2],
  }, seed + 9);
  f.rbox(s, u0 + 0.35, v0 + 0.0, u1 - 0.05, v0 + 0.21, wTop, 0.016, white, { top: wc(rgb('#cfd2cc')) });
  roofCap(c, u0 + 0.35, v0 + 0.0, u1 - 0.05, v0 + 0.21, wTop + 0.016, white, '#7a7c76', 0.014, 0.012);
  const gdU0 = u0 + 0.34, gdU1 = u1 - 0.04, gdV0 = v0 + 0.25, gdV1 = slabV0 - 0.05;
  lawn(f, gdU0, gdV0, gdU1, gdV1, wc(P.lawn), py);
  f.rbox(s, gdU0 + 0.03, gdV0 + 0.04, gdU1 - 0.03, gdV0 + 0.1, py + 0.006, 0.004, wc(rgb('#d9cfae')));
  detail(f, () => {
    const nL = Math.max(3, Math.round((gdU1 - gdU0 - 0.1) / 0.08));
    for (let i = 0; i < nL; i++) {
      const lu = gdU0 + 0.06 + ((gdU1 - gdU0 - 0.14) * i) / Math.max(1, nL - 1);
      f.rbox(s, lu, gdV0 + 0.052, lu + 0.04, gdV0 + 0.078, py + 0.012, 0.008, white);
      f.rbox(s, lu, gdV0 + 0.052, lu + 0.04, gdV0 + 0.062, py + 0.02, 0.01, mustard);
    }
  });
  hospitalYard(c, vF + 0.085, hv - 0.035, py);
  redCrossBadge(c, -0.12, vF + 0.058, py + FLOOR_H * 1.5, 0.05);
  if (!boarded) {
    f.tree((gdU0 + gdU1) / 2 - 0.08, gdV1 - 0.04, 1.0, rnd(lot, 8), true, py);
    f.tree(gdU1 - 0.04, gdV1 - 0.06, 1.1, rnd(lot, 9), true, py);
    f.tree(u0 + 0.05, vF - 0.1, 1.0, rnd(lot, 10), true, py);
    lampPost(f, hu - 0.07, hv - 0.05, py, 0.09, on);
  }
}

/** Brutalist teaching hospital: board-marked concrete podium, two ward towers joined by a glazed skybridge, service core and ER canopy. */
function buildHospitalBrutalist(lot: Lot): void {
  const c = mkC(lot, 283);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#b6b2a6'), rgb('#86837a'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.15;
  const conc = wc(rgb('#a29d92')), lt = wc(rgb('#bfbaae')), dk = wc(rgb('#8a857b'));
  const pTop = kitBlock(c, f, u0, v0, u1, vF, py, 2, {
    wall: conc, trim: dk, roof: lt, bayW: 0.18 * k, winH: FLOOR_H * 0.4, wFrac: 0.9, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, vF + 0.008, pTop, 0.02, conc, { top: lt });
  const ry = pTop + 0.02;
  roofCap(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, vF + 0.008, ry, lt, '#747068', 0.016, 0.014);
  const tw = (u1 - u0) * 0.3;
  const towerStyle = {
    wall: conc, trim: dk, roof: lt, bayW: 0.14 * k, winH: FLOOR_H * 0.42, wFrac: 0.88, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, office: true,
  };
  const aTop = kitBlock(c, f, u0 + 0.02, v0 + 0.04, u0 + 0.02 + tw, vF - 0.12, ry + 0.0032, 4, towerStyle, seed + 3);
  const bTop = kitBlock(c, f, u1 - 0.02 - tw, v0 + 0.04, u1 - 0.02, vF - 0.12, ry + 0.0032, 5, { ...towerStyle, bayW: 0.16 * k }, seed + 6);
  for (const [a, b, top] of [[u0 + 0.02, u0 + 0.02 + tw, aTop], [u1 - 0.02 - tw, u1 - 0.02, bTop]] as Array<[number, number, number]>) {
    f.rbox(s, a - 0.012, v0 + 0.03, b + 0.012, vF - 0.108, top, 0.022, conc, { top: lt });
    roofCap(c, a - 0.012, v0 + 0.03, b + 0.012, vF - 0.108, top + 0.022, lt, '#747068', 0.016, 0.012);
    detail(f, () => {
      const n = Math.max(3, Math.round((b - a) / 0.07));
      for (let i = 0; i <= n; i++) f.box(s, a + ((b - a) * i) / n, ry + 0.0032, vF - 0.118, 0.016, top - ry - 0.0032 + 0.004, 0.022, dk);
    });
  }
  // skybridge between the towers (glazed tube with concrete cheeks)
  const sy = ry + FLOOR_H * 2;
  const bu0 = u0 + 0.02 + tw, bu1 = u1 - 0.02 - tw;
  if (bu1 > bu0 + 0.03) {
    f.rbox(g, bu0, v0 + 0.14, bu1, v0 + 0.14 + 0.08, sy, 0.06, dayGlassTint(GLASS_DEEP, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
    f.rbox(s, bu0, v0 + 0.13, bu1, v0 + 0.14 + 0.09, sy + 0.06, 0.012, conc, { top: lt });
    f.rbox(s, bu0, v0 + 0.13, bu1, v0 + 0.14 + 0.09, sy - 0.012, 0.012, dk, { top: dk });
  }
  // service core and plant
  f.rbox(s, -0.05, v0 + 0.05, 0.05, v0 + 0.15, ry + 0.0032, 0.2, dk, { top: lt });
  detail(f, () => {
    hvac(f, 0.0, (vF + v0) / 2, ry + 0.0032, 0.08, 0.06, 0.04);
    f.cyl(m, -0.15, ry + 0.0032, vF - 0.2, 0.012, 0.09, P.steelDark, 6);
  });
  // heavy ER canopy and red cross
  f.rbox(s, -0.2, vF + 0.002, 0.2, vF + 0.09, py + 0.1, 0.03, lt, { top: lt });
  detail(f, () => {
    for (const sx of [-1, 1]) f.rbox(s, sx * 0.19 - 0.012, vF + 0.07, sx * 0.19 + 0.012, vF + 0.09, py, 0.1, conc);
  });
  signStrip(c, -0.13, 0.13, vF, py + 0.14, 0.018, rgb('#ffe2dc'));
  redCrossBadge(c, 0, vF, py + 0.19, 0.06);
  hospitalYard(c, vF + 0.1, hv - 0.035, py);
  if (!boarded) lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
}

/** Glass-atrium hospital: two clinical wings, a barrel-vaulted glass atrium between them and a helipad on a steel deck. */
function buildHospitalAtrium(lot: Lot): void {
  const c = mkC(lot, 293);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#d5d6d1'), rgb('#9aa6a6'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.15;
  const white = wc(rgb('#eef0ee')), silver = wc(rgb('#9aa5aa')), roofC = wc(rgb('#8f9a9e'));
  const ww = (u1 - u0) * 0.3;
  const style = {
    wall: white, trim: silver, roof: roofC, bayW: 0.12 * k, winH: FLOOR_H * 0.62, wFrac: 0.7, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false, office: true,
  };
  const lTop = kitBlock(c, f, u0, v0, u0 + ww, vF, py, 4, { ...style, blind: [1] }, seed);
  const rTop = kitBlock(c, f, u1 - ww, v0, u1, vF - 0.05, py, 3, { ...style, blind: [3] }, seed + 4);
  recessedWing(c, u0, v0, u0 + ww, vF, lTop, white);
  recessedWing(c, u1 - ww, v0, u1, vF - 0.05, rTop, white);
  // atrium: barrel-vaulted glass roof, glazed front with mullions
  const au0 = u0 + ww, au1 = u1 - ww;
  const gh = FLOOR_H * 3;
  const glassCol = dayGlassTint(GLASS, COOL_LIT, on, 0.14);
  f.barrelV(g, au0, au1, v0 + 0.02, vF, py + gh, 0.08, glassCol, 10, on ? 0.17 : 0);
  f.rbox(g, au0, vF - 0.012, au1, vF - 0.004, py, gh, glassCol, { e: on ? 0.17 : 0 });
  f.rbox(g, au0, v0 + 0.02, au1, v0 + 0.03, py, gh, glassCol, { e: on ? 0.17 : 0 });
  detail(f, () => {
    const n = Math.max(4, Math.round((au1 - au0) / 0.06));
    for (let i = 0; i <= n; i++) f.box(m, au0 + ((au1 - au0) * i) / n, py, vF - 0.0, 0.005, gh, 0.005, P.steel);
  });
  // helipad on a steel deck raised over the right wing
  const hpR = Math.min(0.1, ww * 0.34);
  const deckY = rTop + 0.06;
  const hu2 = u1 - ww / 2, hv2 = (v0 + vF - 0.05) / 2;
  f.rbox(s, hu2 - hpR - 0.016, hv2 - hpR - 0.016, hu2 + hpR + 0.016, hv2 + hpR + 0.016, deckY, 0.012, white, { top: wc(rgb('#9aa0a4')) });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(m, hu2 + sx * (hpR + 0.004), rTop + 0.003, hv2 + sz * (hpR + 0.004), 0.008, deckY - (rTop + 0.003), 0.008, P.steel);
  rooftopHelipad(c, hu2, hv2, deckY + 0.012, hpR);
  if (on) beacon(f, hu2 + hpR, hv2 - hpR, deckY + 0.012, 0.03);
  // ER canopy and forecourt
  f.rbox(s, -0.16, vF + 0.002, 0.16, vF + 0.08, py + 0.1, 0.016, white, { top: silver });
  signStrip(c, -0.1, 0.1, vF - 0.004, py + 0.12, 0.016, rgb('#ffe2dc'));
  redCrossBadge(c, ww * 0.0 + 0.2, vF - 0.0, py + 0.16, 0.05);
  hospitalYard(c, vF + 0.1, hv - 0.035, py);
  if (!boarded) {
    planterBox(c, -0.25, vF + 0.04, py, 0.04, 0.034, white);
    planterBox(c, 0.25, vF + 0.04, py, 0.04, 0.034, white);
    lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
  }
}

/** Recessed dark roof membrane inside a bright parapet. */
function recessedWing(c: CCtx, u0: number, v0: number, u1: number, v1: number, y: number, parCol: RGB): void {
  parapet(c.f, u0, v0, u1, v1, y, 0.018, 0.016, parCol);
  c.f.flat(c.s, u0 + 0.019, v0 + 0.019, u1 - 0.019, v1 - 0.019, y + 0.0032, c.wc(rgb('#7d8790')));
}

/** Children's hospital: stacked toy-block volumes in primary colours, round windows, a balloon dome and a playground. */
function buildHospitalChildrens(lot: Lot): void {
  const c = mkC(lot, 307);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#d9d4c0'), rgb('#9cb88a'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.17;
  const cols = ['#e8574a', '#f2b13b', '#4aa0d8', '#58b368', '#8d6cc0'].map((h) => wc(rgb(h)));
  const white = wc(rgb('#fbf8f0')), roofC = wc(rgb('#c9c5b8'));
  const w = u1 - u0;
  const blk = (a: number, b: number, va: number, vb: number, fl: number, col: RGB, sd: number): number =>
    kitBlock(c, f, a, va, b, vb, py, fl, {
      wall: col, trim: white, roof: roofC, bayW: 0.1 * k, winH: FLOOR_H * 0.6, wFrac: 0.55, lit: activeLit, boarded, parapet: false,
      clutter: false, bands: false, cornice: false, entrance: false, blind: [],
    }, seed + sd);
  const a = blk(u0, u0 + w * 0.36, v0 + 0.1, vF, 2, cols[0], 0);
  const b = blk(u0 + w * 0.36 + 0.014, u0 + w * 0.7, v0, vF - 0.06, 3, cols[1], 3);
  const cTop = blk(u0 + w * 0.7 + 0.014, u1, v0 + 0.14, vF - 0.02, 1, cols[2], 6);
  for (const [x0, x1, va, vb, top, col] of [
    [u0, u0 + w * 0.36, v0 + 0.1, vF, a, cols[3]],
    [u0 + w * 0.36 + 0.014, u0 + w * 0.7, v0, vF - 0.06, b, cols[4]],
    [u0 + w * 0.7 + 0.014, u1, v0 + 0.14, vF - 0.02, cTop, cols[0]],
  ] as Array<[number, number, number, number, number, RGB]>) {
    f.rbox(s, x0 - 0.008, va - 0.008, x1 + 0.008, vb + 0.008, top, 0.02, col, { top: white });
  }
  // roof play gardens: turf and a ring of beds on the two-storey block, a sand-and-slide playground on the low block
  {
    const g0 = u0, g1 = u0 + w * 0.36, gva = v0 + 0.1, gvb = vF, gy = a + 0.02;
    f.flat(s, g0 + 0.035, gva + 0.035, g1 - 0.035, gvb - 0.035, gy + 0.003, wc(rgb('#79b85a')));
    f.flat(s, g0 + 0.07, gva + 0.07, g1 - 0.07, gvb - 0.07, gy + 0.0055, wc(rgb('#8fcb6a')));
    detail(f, () => {
      for (let i = 0; i < 3; i++) {
        const gu = g0 + 0.08 + i * ((g1 - g0 - 0.16) / 2);
        f.cyl(s, gu, gy, (gva + gvb) / 2, 0.022, 0.03, cols[(i + 1) % 5], 7, 0.016);
        f.cyl(s, gu, gy + 0.03, (gva + gvb) / 2, 0.016, 0.014, wc(rgb('#5aa04a')), 7, 0.006);
      }
      f.rbox(s, g0 + 0.04, gva + 0.04, g1 - 0.04, gva + 0.05, gy, 0.014, white);
    });
    const p0 = u0 + w * 0.7 + 0.014, p1 = u1, pva = v0 + 0.14, pvb = vF - 0.02, py2 = cTop + 0.02;
    f.flat(s, p0 + 0.03, pva + 0.03, p1 - 0.03, pvb - 0.03, py2 + 0.003, wc(rgb('#e8d49a')));
    detail(f, () => {
      const pm = (pva + pvb) / 2, pu = (p0 + p1) / 2;
      f.rbox(s, pu - 0.07, pm - 0.015, pu - 0.01, pm + 0.015, py2 + 0.006, 0.026, cols[0]);
      f.quad(s, [pu + 0.015, py2 + 0.006, pm - 0.015], [pu + 0.065, py2 + 0.006, pm - 0.015], [pu + 0.065, py2 + 0.006, pm + 0.015], [pu + 0.015, py2 + 0.006, pm + 0.015], cols[1]);
      for (const sx of [-1, 1]) f.box(m, pu + 0.04 + sx * 0.03, py2 + 0.006, pm, 0.006, 0.05, 0.006, cols[2]);
    });
  }
  // round porthole windows on the front of the red and yellow blocks
  for (let i = 0; i < 3; i++) {
    disc(c, 0, vF + 0.0, 0, 1, u0 + w * 0.06 + i * 0.1 + 0.02, py + FLOOR_H * 0.9, 0.024, dayGlassTint(GLASS, WARM_LIT, on, 0.14), on ? 0.3 : 0, 0.007);
  }
  // balloon dome on the yellow block, and a flag mast
  const bu = u0 + w * 0.53, bv = v0 + 0.14;
  const by = b + 0.02;
  f.cyl(m, bu, by, bv, 0.004, 0.05, P.steel, 4);
  f.ellipsoid(s, bu, by + 0.1, bv, 0.05, 0.062, 0.05, cols[3], 10, 6);
  f.cyl(s, bu, by + 0.158, bv, 0.012, 0.016, cols[0], 6, 0.004);
  // entrance: wide rainbow canopy with glowing sign
  f.rbox(s, -0.16, vF + 0.002, 0.04, vF + 0.07, py + 0.1, 0.014, cols[2], { top: white });
  signStrip(c, -0.12, 0.0, vF, py + 0.12, 0.016, rgb('#fff1c9'));
  frontDoor(c, -0.06, vF, py + 0.012, 0.06, 0.08, rgb('#4aa0d8'));
  redCrossBadge(c, u1 - 0.06, vF - 0.02 + 0.02, py + FLOOR_H * 0.6, 0.04);
  // playground: slide, swing frame and sandpit on the street side
  const px = u1 - 0.18;
  detail(f, () => {
    f.rbox(s, px - 0.07, vF + 0.12, px + 0.07, vF + 0.2, py + 0.002, 0.008, wc(rgb('#e2cd92')));
    for (const sx of [-1, 1]) f.box(m, px + sx * 0.05, py + 0.01, vF + 0.16, 0.006, 0.06, 0.006, cols[0]);
    f.rbox(m, px - 0.05, vF + 0.158, px + 0.05, vF + 0.162, py + 0.07, 0.006, cols[0]);
    f.rbox(s, px - 0.02, vF + 0.13, px + 0.02, vF + 0.15, py + 0.014, 0.004, cols[1]);
  });
  hospitalYard(c, vF + 0.07, hv - 0.035, py);
  if (!boarded) {
    f.tree(u0 + 0.05, hv - 0.14, 0.8, rnd(lot, 11), false, py);
    lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
  }
}

/** Field hospital: olive and white container modules, inflatable ward tents, triage canopy, generators and masts. */
function buildHospitalField(lot: Lot): void {
  const c = mkC(lot, 311);
  const { f, s, m, hu, hv, boarded, on, wc } = c;
  const py = site(c, rgb('#b9ad8a'), rgb('#8c8466'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const vF = hv - MARGIN - 0.16;
  const olive = wc(rgb('#7f8a5a')), white = wc(rgb('#f0eee6')), canvas = wc(rgb('#e7e1cc'));
  // two rows of container modules
  const mw = 0.2, md = 0.075, mh = 0.075;
  const cols = Math.max(2, Math.min(5, Math.floor((u1 - u0) / (mw + 0.03))));
  const startU = -((cols - 1) * (mw + 0.03)) / 2;
  const rows = [v0 + 0.07, v0 + 0.07 + md + 0.1];
  rows.forEach((rv, r) => {
    for (let i = 0; i < cols; i++) {
      const cu = startU + i * (mw + 0.03);
      const col = (i + r) % 2 === 0 ? white : olive;
      f.box(s, cu, py, rv, mw, mh, md, col, { top: shade(col, 1.06) });
      f.rbox(s, cu - mw / 2 + 0.002, rv + md / 2 + 0.001, cu + mw / 2 - 0.002, rv + md / 2 + 0.004, py + 0.002, 0.003, shade(col, 0.82));
      glassPane(c, cu - 0.03, rv + md / 2, 0, 1, -0.022, 0.022, py + 0.03, py + 0.058, GLASS, COOL_LIT, 0.2, 0.007);
      frontDoor(c, cu + 0.05, rv + md / 2, py + 0.002, 0.022, 0.05, rgb('#4f5862'));
      detail(f, () => {
        f.box(c.m, cu, py + mh, rv, 0.05, 0.012, 0.04, P.hvac);
      });
    }
    // covered link between modules
    if (r === 0) f.rbox(s, startU - mw / 2, rv + md / 2 + 0.006, startU + (cols - 1) * (mw + 0.03) + mw / 2, rv + md / 2 + 0.05, py, 0.004, canvas);
  });
  // inflatable ward tents (half-cylinders) between the rows and beside them
  const tv0 = rows[1] + md / 2 + 0.04, tv1 = tv0 + 0.24;
  const tl = Math.min(0.26, (u1 - u0 - 0.34) / 2 - 0.03);
  for (let i = 0; i < 2; i++) {
    const tu = u0 + 0.02 + i * (tl + 0.03);
    f.barrelU(s, tu, tu + tl, tv0, tv1 - 0.02, py, 0.09, canvas, 8, 0, white);
    f.rbox(s, tu + tl / 2 - 0.012, tv0 - 0.001, tu + tl / 2 + 0.012, tv0 + 0.002, py, 0.04, wc(rgb('#4f5862')));
    f.rbox(s, tu + 0.02, tv0 - 0.001, tu + tl - 0.02, tv0 + 0.0, py + 0.07, 0.004, AMBU_RED);
  }
  // ground helipad for casualty evacuation
  rooftopHelipad(c, u0 + 0.2 + tl * 0.0, vF - 0.1, py, 0.085);
  // triage canopy and ambulance lane
  const cu0 = u1 - 0.27, cu1 = u1 - 0.04;
  if (cu1 > cu0 + 0.1) {
    f.gable(s, (cu0 + cu1) / 2, py + 0.06, tv0 + 0.1, cu1 - cu0, 0.16, 0.045, white, true, 0.01);
    detail(f, () => {
      for (const su of [cu0 + 0.02, cu1 - 0.02]) for (const sv of [tv0 + 0.03, tv0 + 0.17]) f.box(m, su, py, sv, 0.006, 0.06, 0.006, P.steel);
    });
    f.rbox(s, cu0 + 0.01, tv0 + 0.095, cu1 - 0.01, tv0 + 0.105, py + 0.0, 0.004, AMBU_RED);
  }
  // generator, water tank, floodlight masts with steady lamps, perimeter chain fence
  f.box(s, u0 + 0.06, py, vF - 0.02, 0.07, 0.045, 0.04, olive, { top: wc(rgb('#6a7448')) });
  f.cyl(s, u0 + 0.5, py, vF - 0.02, 0.026, 0.05, wc(rgb('#8aa3b8')), 8, 0.026);
  for (const [mu, mv] of [[u0 + 0.03, v0 + 0.03], [u1 - 0.03, v0 + 0.03], [u1 - 0.03, vF - 0.02]] as Array<[number, number]>) {
    f.cyl(m, mu, py, mv, 0.004, 0.14, P.steelDark, 5);
    if (on) f.box(c.e, mu, py + 0.14, mv, 0.026, 0.01, 0.016, rgb('#fff3c4'), { e: 2.8 });
    else f.box(s, mu, py + 0.14, mv, 0.026, 0.01, 0.016, rgb('#9a9a8f'));
  }
  picketFence(c, u0 + 0.02, u1 - 0.02, vF + 0.01, py, 0.03, wc(rgb('#c9ccc8')));
  hospitalYard(c, vF + 0.04, hv - 0.035, py);
  redCrossBadge(c, u0 + 0.3, rows[0] + md / 2, py + 0.04, 0.034);
  if (!boarded) lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
}

// ============================================================================
// FIRE STATIONS
// ============================================================================

/** Dark apparatus-bay door (optionally round-headed), 0.005 proud of a +v wall. */
function bayDoor(c: CCtx, u: number, vWall: number, y0: number, hw: number, h: number, col: RGB, arch: boolean, lights = true): void {
  if (arch) archFace(c.f, c.s, u, vWall, 0, 1, 0, hw, y0, y0 + h, c.wc(col), 0, 0.005);
  else c.f.face(c.s, u, vWall, 0, 1, -hw, hw, y0, y0 + h, c.wc(col), 0, 0.005);
  if (lights) bayLights(c, u, vWall, y0, hw, h, arch, 0.008);
  detail(c.f, () => {
    // roller-shutter slats below the door lights
    for (const t of [0.14, 0.28, 0.42]) c.f.face(c.s, u, vWall, 0, 1, -hw * 0.94, hw * 0.94, y0 + h * t, y0 + h * t + 0.004, c.wc(shade(col, 0.68)), 0, 0.0075);
  });
  doorTrim(c.f, u, vWall, 0, 1, hw, y0, y0 + h, 0.005, { trim: c.wc(FRAME), step: false, jambs: !arch });
}

const BAY_LIT = rgb('#ffe3a6');

/**
 * Lit apparatus-bay cue: three warm door-lights across the upper part of a roller door (steady accent band, e 2.6),
 * so the engine bays read as manned and ready at night. Zero emissive when the lot is dark.
 */
function bayLights(c: CCtx, u: number, vWall: number, y0: number, hw: number, h: number, arch: boolean, off: number): void {
  if (!c.on) return;
  const half = hw * (arch ? 0.5 : 0.78);
  const gap = half * 0.2;
  const w = (half * 2 - gap * 2) / 3;
  const ya = y0 + h * (arch ? 0.4 : 0.56), yb = y0 + h * (arch ? 0.62 : 0.82);
  for (let i = 0; i < 3; i++) {
    const t0 = -half + i * (w + gap);
    c.f.face(c.e, u, vWall, 0, 1, t0, t0 + w, ya, yb, BAY_LIT, 2.7, off);
  }
}

/** Steady lit pylon on a post: a red (emergency) or blue (police) sign box that reads from any camera rotation. */
function pylonSign(c: CCtx, u: number, v: number, y: number, hex: string, cross: boolean): void {
  const { f, s, m, e, on, wc } = c;
  f.box(m, u, y, v, 0.008, 0.13, 0.008, P.steelDark);
  const sy = y + 0.13;
  if (on) {
    f.box(e, u, sy, v, 0.08, 0.1, 0.02, rgb(hex), { e: 2.78 });
    if (cross) {
      const white = rgb('#fff4f0');
      for (const sd of [-1, 1]) {
        f.face(e, u, v, 0, sd, -0.03, 0.03, sy + 0.041, sy + 0.059, white, 2.78, 0.014);
        f.face(e, u, v, 0, sd, -0.009, 0.009, sy + 0.059, sy + 0.083, white, 2.78, 0.014);
        f.face(e, u, v, 0, sd, -0.009, 0.009, sy + 0.017, sy + 0.041, white, 2.78, 0.014);
      }
    }
  } else {
    f.box(s, u, sy, v, 0.08, 0.1, 0.02, wc(shade(rgb(hex), 0.55)));
  }
}

/** Hospital emergency lane plus a lit red ER pylon at its left end so the ambulance entrance reads at night. */
function hospitalYard(c: CCtx, laneV0: number, laneV1: number, baseY: number): void {
  hospitalEmergencyYard(c, laneV0, laneV1, baseY);
  if (c.boarded || laneV1 - laneV0 < 0.05) return;
  pylonSign(c, -c.hu + 0.12, (laneV0 + laneV1) / 2, baseY + 0.003, '#ff4a3c', true);
}

/** Police patrol yard plus a lit blue station pylon beside the first bay so the entrance reads at night. */
function policeYard(c: CCtx, vFront: number, plazaY: number): void {
  policePatrolYard(c, vFront, plazaY);
  if (c.boarded || c.hv - 0.035 <= vFront + 0.06) return;
  pylonSign(c, -c.hu + 0.075, vFront + 0.06, plazaY + 0.003, '#6aa8ff', false);
}

const FB = 0.008;

const FIRE_RED_L = rgb('#c2362a');
const ROAD_YEL_L = rgb('#d8ac2e');
const BEACON_L = rgb('#ff6a4a');

/**
 * Local copy of the shared fire apron with the apparatus built clear of coplanar faces (the shared engine's cab
 * plate sat exactly flush with the body front). Keeps the apron, yellow keep-clear dashes, bay guide lines, engines
 * and hydrant. `engines` parks that many appliances (one per bay, from the first).
 */
function fireYard(c: CCtx, bays: readonly number[], bayHW: number, vFront: number, engines = 1): void {
  const { f, s, m, hu, hv, boarded, on, wc } = c;
  const aU = Math.max(-hu + 0.04, bays[0] - bayHW - 0.02);
  const bU = Math.min(hu - 0.04, bays[bays.length - 1] + bayHW + 0.02);
  const yA = 0.010;
  if (!(hv - 0.028 > vFront + 0.025)) return;
  f.flat(s, aU, vFront + 0.018, bU, hv - 0.026, yA, wc(rgb('#c8c4ba')));
  if (on) {
    // light spilling from the open bays onto the apron (steady accent band, flat, clear of the guide lines)
    for (const b of bays) f.flat(c.e, b - bayHW * 0.9, vFront + 0.02, b + bayHW * 0.9, vFront + 0.034, yA + 0.0035, BAY_LIT, 2.7);
  }
  const nDash = Math.max(4, Math.round((bU - aU) / 0.07));
  const step = (bU - aU) / nDash;
  for (let i = 0; i < nDash; i += 2) f.flat(s, aU + i * step, hv - 0.046, aU + (i + 1) * step, hv - 0.029, yA + 0.002, ROAD_YEL_L);
  if (boarded) return;
  detail(f, () => {
    for (const gu of bays) for (const side of [-1, 1]) {
      const lu = gu + side * (bayHW + 0.004);
      f.flat(s, lu - 0.003, vFront + 0.022, lu + 0.003, hv - 0.052, yA + 0.002, ROAD_YEL_L);
    }
    const ev = Math.min(hv - 0.082, vFront + 0.076);
    for (let k = 0; k < Math.min(engines, bays.length); k++) {
      const eu = bays[k];
      f.box(s, eu, yA + 0.003, ev, 0.044, 0.038, 0.088, FIRE_RED_L);
      f.box(m, eu, yA + 0.041, ev - 0.008, 0.02, 0.008, 0.068, P.steel);
      f.box(s, eu, yA + 0.028, ev + 0.032, 0.040, 0.014, 0.016, wc(P.white));
      f.box(c.g, eu, yA + 0.025, ev + 0.045, 0.030, 0.011, 0.004, dayGlassTint(GLASS, COOL_LIT, on, 0.14));
      if (on && k === 0) f.box(c.e, eu, yA + 0.041, ev + 0.026, 0.026, 0.007, 0.008, BEACON_L, { e: 2.8 });
    }
  });
  const hydU = bU + 0.028 <= hu - 0.04 ? bU + 0.024 : Math.max(-hu + 0.045, aU - 0.024);
  detail(f, () => {
    f.cyl(s, hydU, 0.010, hv - 0.046, 0.009, 0.026, FIRE_RED_L, 6);
    f.cyl(m, hydU, 0.036, hv - 0.046, 0.011, 0.006, P.steel, 6, 0.004);
  });
}

/** Timber hose house: two-bay board-and-batten engine barn, open hose-drying tower and bell, fenced yard with woodpile and trough. */
function buildFireTimberHose(lot: Lot): void {
  const c = mkC(lot, 313);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a29275')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const wall = wc(rgb('#a5503a')), trim = wc(rgb('#f1e8d0')), shingle = wc(rgb('#98826a')), post = wc(rgb('#7b5a3a'));
  const bu0 = u0 + 0.02, bu1 = u1 - 0.16;
  const bv0 = v0 + 0.04;
  const top = kitBlock(c, f, bu0, bv0, bu1, vF, FB, 1, {
    wall, trim, roof: shingle, bayW: 0.12 * k, wFrac: 0.4, winH: 0.05, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [0],
  }, seed);
  pitchedRoof(f, bu0, bv0, bu1, vF, top, 0.15, shingle, { kind: 'gable', ridgeU: false, overhang: 0.02, trim, gableWall: wall });
  const bays = [bu0 + (bu1 - bu0) * 0.27, bu0 + (bu1 - bu0) * 0.73];
  const bayHW = Math.min(0.075, (bu1 - bu0) * 0.13);
  for (const bc of bays) {
    bayDoor(c, bc, vF, FB + 0.004, bayHW, 0.1, rgb('#3b3a3d'), false);
    f.rbox(s, bc - bayHW - 0.01, vF + 0.004, bc + bayHW + 0.01, vF + 0.009, FB + 0.104, 0.012, trim);
  }
  signStrip(c, (bays[0] + bays[1]) / 2 - 0.06, (bays[0] + bays[1]) / 2 + 0.06, vF, FB + 0.126, 0.016, rgb('#ffe2a8'));
  // open timber tower: four battered posts, cross braces, louvred belfry, pyramid cap
  const tu = u1 - 0.07, tv = vF - 0.12, tp = 0.032, th = 0.4;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(s, tu + sx * tp, FB, tv + sz * tp, 0.014, th, 0.014, post);
  for (const y of [0.12, 0.24]) {
    f.rbox(s, tu - tp - 0.01, tv - tp - 0.01, tu + tp + 0.01, tv + tp + 0.01, FB + y, 0.008, wc(rgb('#8b6a47')));
  }
  detail(f, () => {
    for (const y of [0.0, 0.12]) {
      f.rbox(s, tu - tp, tv + tp + 0.012, tu + tp, tv + tp + 0.017, FB + y + 0.02, 0.012, post);
    }
    // hung hose lengths in the open tower
    for (const sx of [-0.012, 0.012]) f.box(s, tu + sx, FB + 0.06, tv, 0.008, 0.3, 0.008, wc(rgb('#c9b27a')));
  });
  f.rbox(s, tu - 0.045, tv - 0.045, tu + 0.045, tv + 0.045, FB + th, 0.05, trim);
  if (on) f.rbox(c.e, tu - 0.02, tv + 0.0, tu + 0.02, tv + 0.052, FB + th + 0.012, 0.026, GLOW, { e: 2.7 });
  else f.rbox(s, tu - 0.02, tv + 0.0, tu + 0.02, tv + 0.052, FB + th + 0.012, 0.026, wc(rgb('#3b3a3d')));
  spire(c, tu, FB + th + 0.05, tv, 0.07, 0.07, shingle, 4);
  f.cyl(m, tu, FB + th + 0.12, tv, 0.003, 0.04, P.steelDark, 4, 0.001);
  fireYard(c, bays, bayHW, vF, 2);
  // woodpile and water trough behind the barn
  detail(f, () => {
    for (let r = 0; r < 3; r++) for (let i = 0; i < 5; i++) f.box(s, bu1 - 0.12 + i * 0.022, FB + r * 0.014, v0 + 0.012, 0.02, 0.014, 0.02, shade(wc(rgb('#8c6a44')), 0.86 + r * 0.07));
    f.rbox(s, bu0 + 0.1, v0 + 0.012, bu0 + 0.2, v0 + 0.038, FB, 0.014, wc(rgb('#6d5a42')), { top: wc(rgb('#5b8cae')) });
  });
  if (!boarded) {
    picketFence(c, u0 + 0.01, u1 - 0.01, -hv + 0.026, FB, 0.04, wc(rgb('#e6dcc2')));
    lampPost(f, u0 + 0.03, hv - 0.05, FB, 0.085, on);
    f.tree(u0 + 0.06, v0 + 0.12, 0.9, rnd(lot, 12), false, FB);
    f.tree(u1 - 0.04, v0 + 0.06, 0.8, rnd(lot, 13), true, FB);
  }
}

/** Italianate cream-brick engine house: bracketed wide eaves, cupola, and a tall louvred hose tower. */
function buildFireItalianate(lot: Lot): void {
  const c = mkC(lot, 317);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const brick = wc(rgb('#d8c48e')), trim = wc(rgb('#f3ecd6')), roofC = wc(rgb('#7b6a5c')), red = wc(rgb('#b8352b'));
  const twW = 0.15;
  const hallU1 = u1 - twW;
  const top = kitBlock(c, f, u0, v0, hallU1, vF, FB, 2, {
    wall: brick, trim, roof: roofC, bayW: 0.13, winH: FLOOR_H * 0.7, wFrac: 0.5, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, entrance: false, blind: [1],
  }, seed);
  const rt = pitchedRoof(f, u0, v0, hallU1, vF, top, 0.06, roofC, { kind: 'hip', overhang: 0.03, trim: red });
  // bracket row under the eaves
  detail(f, () => {
    const n = Math.max(5, Math.round((hallU1 - u0) / 0.06));
    for (let i = 0; i <= n; i++) f.box(s, u0 + ((hallU1 - u0) * i) / n, top - 0.03, vF + 0.012, 0.012, 0.03, 0.016, red);
  });
  // cupola
  const cu = (u0 + hallU1) / 2, cv = (v0 + vF) / 2;
  f.box(s, cu, rt - 0.012, cv, 0.07, 0.048, 0.07, trim);
  paneRow(c, cu - 0.026, cu + 0.026, cv + 0.035, rt + 0.004, rt + 0.034, 2, GLASS, WARM_LIT, 0.2, 0.004);
  spire(c, cu, rt + 0.036, cv, 0.06, 0.05, red, 4);
  // hose tower with open arcaded belfry
  const tu = u1 - twW / 2, tv0 = v0 + 0.2, tv1 = vF;
  const tTop = kitBlock(c, f, u1 - twW, tv0, u1, tv1, FB, 5, {
    wall: brick, trim, roof: roofC, bayW: 0.15, winH: FLOOR_H * 0.5, wFrac: 0.3, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [3],
  }, seed + 5);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(s, tu + sx * 0.052, tTop, (tv0 + tv1) / 2 + sz * 0.052, 0.014, 0.07, 0.014, trim);
  f.rbox(s, u1 - twW - 0.006, tv0 - 0.006, u1 + 0.006, tv1 + 0.006, tTop + 0.07, 0.012, trim);
  spire(c, tu, tTop + 0.082, (tv0 + tv1) / 2, 0.11, 0.1, red, 4);
  f.cyl(m, tu, tTop + 0.18, (tv0 + tv1) / 2, 0.003, 0.04, P.gold, 4, 0.001);
  if (on) f.box(c.e, tu, tTop + 0.025, (tv0 + tv1) / 2, 0.03, 0.03, 0.03, GLOW, { e: 2.7 });
  const bays = [u0 + (hallU1 - u0) * 0.27, u0 + (hallU1 - u0) * 0.73];
  const bayHW = Math.min(0.085, (hallU1 - u0) * 0.19);
  for (const b of bays) {
    bayDoor(c, b, vF, FB + 0.004, bayHW, 0.11, rgb('#7a2f26'), true);
    archFace(f, s, b, vF, 0, 1, 0, bayHW + 0.012, FB + 0.002, FB + 0.126, trim, 0, 0.003);
  }
  fireYard(c, bays, bayHW, vF);
  if (!boarded) {
    baySconces(c, bays, bayHW, vF, FB + 0.14);
    flagPole(f, u0 + 0.03, vF + 0.03, FB, 0.18, lot.civCol);
  }
}

/** Spanish Revival firehouse: white stucco, red barrel-tile roof, shaped mission parapet, arched bays and a tile-capped campanile. */
function buildFireSpanish(lot: Lot): void {
  const c = mkC(lot, 331);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8a98c')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const stucco = wc(rgb('#f1e6cf')), tile = wc(rgb('#bf6a47')), iron = wc(rgb('#3c3a3a')), trim = wc(rgb('#d9c7a4'));
  const tw = 0.13;
  const hallU1 = u1 - tw;
  const top = kitBlock(c, f, u0, v0, hallU1, vF, FB, 2, {
    wall: stucco, trim, roof: tile, bayW: 0.14, winH: FLOOR_H * 0.62, wFrac: 0.4, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [1],
  }, seed);
  pitchedRoof(f, u0, v0, hallU1, vF, top, 0.08, tile, { kind: 'gable', ridgeU: false, overhang: 0.02, trim, gableWall: stucco });
  // shaped mission parapet over the centre bays
  const mc = (u0 + hallU1) / 2, mw = (hallU1 - u0) * 0.36;
  for (let k = 0; k < 4; k++) {
    const w = mw * (1 - k * 0.22);
    f.rbox(s, mc - w / 2, vF - 0.02, mc + w / 2, vF + 0.004, top + k * 0.026, 0.026, stucco, { top: trim });
  }
  f.cyl(s, mc, top + 0.104, vF - 0.008, 0.012, 0.03, trim, 8, 0.004);
  // barrel-tile courses on both slopes (alternating clay tones) so the roof reads as tile, not a lid
  detail(f, () => {
    const eo = 0.02, hh = 0.08, th0 = Math.min(0.014, hh * 0.4);
    const ya = top + th0, yb = top + hh + th0;
    const uA = u0 - eo, uM = (u0 + hallU1) / 2, uB = hallU1 + eo;
    const evA = v0 - eo, evB = vF + eo;
    const n = 6;
    for (let i = 0; i < n; i += 1) {
      const t0 = i / n + 0.02, t1 = (i + 1) / n - 0.02;
      const col = i % 2 === 0 ? shade(tile, 1.16) : shade(tile, 0.8);
      const yy0 = ya + (yb - ya) * t0 + 0.004, yy1 = ya + (yb - ya) * t1 + 0.004;
      f.quad(s, [uA + (uM - uA) * t0, yy0, evA], [uA + (uM - uA) * t0, yy0, evB], [uA + (uM - uA) * t1, yy1, evB], [uA + (uM - uA) * t1, yy1, evA], col);
      f.quad(s, [uB - (uB - uM) * t0, yy0, evB], [uB - (uB - uM) * t0, yy0, evA], [uB - (uB - uM) * t1, yy1, evA], [uB - (uB - uM) * t1, yy1, evB], col);
    }
  });
  const bays = [mc - mw * 0.24, mc + mw * 0.24];
  const bayHW = Math.min(0.075, mw * 0.2);
  for (const b of bays) {
    bayDoor(c, b, vF, FB + 0.004, bayHW, 0.108, rgb('#6e3b2c'), true);
    archFace(f, s, b, vF, 0, 1, 0, bayHW + 0.012, FB + 0.002, FB + 0.124, trim, 0, 0.003);
  }
  // campanile with arcaded belfry, tile pyramid
  const tu = u1 - tw / 2, tv = vF - 0.07;
  const tTop = kitBlock(c, f, u1 - tw, tv - 0.065, u1, tv + 0.065, FB, 4, {
    wall: stucco, trim, roof: tile, bayW: 0.1, winH: FLOOR_H * 0.45, wFrac: 0.3, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [3],
  }, seed + 7);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(s, tu + sx * 0.048, tTop, tv + sz * 0.048, 0.016, 0.06, 0.016, stucco);
  if (on) f.box(c.e, tu, tTop + 0.012, tv, 0.03, 0.03, 0.03, GLOW, { e: 2.7 });
  f.rbox(s, u1 - tw - 0.006, tv - 0.071, u1 + 0.006, tv + 0.071, tTop + 0.06, 0.012, trim);
  spire(c, tu, tTop + 0.072, tv, 0.1, 0.08, tile, 4);
  // wrought-iron balcony above the bays
  detail(f, () => {
    f.rbox(c.m, mc - mw / 2, vF + 0.002, mc + mw / 2, vF + 0.03, FB + 0.15, 0.006, iron);
    const n = Math.max(4, Math.round(mw / 0.04));
    for (let i = 0; i <= n; i++) f.box(c.m, mc - mw / 2 + (mw * i) / n, FB + 0.15, vF + 0.028, 0.004, 0.028, 0.004, iron);
  });
  fireYard(c, bays, bayHW, vF);
  if (!boarded) {
    baySconces(c, bays, bayHW, vF, FB + 0.14);
    f.tree(u0 + 0.04, v0 + 0.1, 0.9, rnd(lot, 13), false, FB);
    // two palms flank the apron
    for (const pu of [u0 + 0.03, hallU1 - 0.02]) {
      f.cyl(s, pu, FB, hv - 0.075, 0.007, 0.15, wc(rgb('#8a6d4b')), 5, 0.005);
      f.cyl(s, pu, FB + 0.14, hv - 0.075, 0.05, 0.016, wc(rgb('#4f8a45')), 7, 0.004);
    }
  }
}

/** Art Moderne station: rounded white corner, speed-line bands, glazed bays and a lit vertical blade tower. */
function buildFireModerne(lot: Lot): void {
  const c = mkC(lot, 337);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8b8f94')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const white = wc(rgb('#f4f1ea')), red = wc(rgb('#c2362a')), steel = wc(rgb('#aab4ba'));
  const hallU1 = u1 - 0.14;
  const top = kitBlock(c, f, u0, v0, hallU1, vF, FB, 2, {
    wall: white, trim: steel, roof: wc(rgb('#aaa597')), bayW: 0.16, winH: FLOOR_H * 0.5, wFrac: 0.8, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false, blind: [1],
  }, seed);
  f.rbox(s, u0 - 0.008, v0 - 0.008, hallU1, vF + 0.008, top, 0.016, white, { top: wc(rgb('#565e66')) });
  // stepped streamline roof: a set-back watch room with a ribbon of glazing and red speed-line cap, plus plant
  const pu0 = u0 + 0.14, pu1 = hallU1 - 0.2, pv0 = v0 + 0.12, pv1 = vF - 0.12, pyb = top + 0.016;
  roofCap(c, u0 - 0.008, v0 - 0.008, hallU1, vF + 0.008, pyb, white, '#5e666e', 0.014, 0.012);
  f.rbox(s, pu0, pv0, pu1, pv1, pyb + 0.0032, FLOOR_H * 0.85, white, { top: red });
  paneRow(c, pu0 + 0.02, pu1 - 0.02, pv1, pyb + 0.029, pyb + 0.073, 4, GLASS, WARM_LIT, 0.2, 0.004);
  detail(f, () => {
    hvac(f, hallU1 - 0.1, v0 + 0.13, pyb + 0.0032, 0.08, 0.06, 0.034);
    hvac(f, u0 + 0.1, v0 + 0.24, pyb + 0.0032, 0.06, 0.05, 0.03);
  });
  ringBand(f, u0, v0, hallU1, vF, FB + 0.17, 0.014, 0.008, red);
  ringBand(f, u0, v0, hallU1, vF, FB + 0.2, 0.006, 0.008, red);
  // rounded corner on the left
  f.cyl(s, u0 + 0.05, FB, vF - 0.05, 0.075, FLOOR_H * 2 + 0.01, white, 12, 0.075);
  f.cyl(s, u0 + 0.05, FB + FLOOR_H * 2 + 0.01, vF - 0.05, 0.08, 0.014, red, 12, 0.08);
  // blade tower with a lit vertical sign
  const bu = u1 - 0.07, bv = vF - 0.1;
  const tLow = FLOOR_H * 3.0, tUp = FLOOR_H * 0.8, tTop = FB + tLow + tUp;
  f.rbox(s, bu - 0.05, bv - 0.07, bu + 0.05, bv + 0.07, FB, tLow, white, { top: steel });
  f.rbox(s, bu - 0.036, bv - 0.052, bu + 0.036, bv + 0.052, FB + tLow, tUp, white, { top: steel });
  f.rbox(s, bu - 0.04, bv - 0.056, bu + 0.04, bv + 0.056, FB + tLow + tUp - 0.01, 0.012, red);
  f.rbox(s, bu - 0.035, bv + 0.07, bu + 0.035, bv + 0.076, FB + 0.08, FLOOR_H * 2.0, wc(rgb('#33404c')));
  if (on) f.rbox(c.e, bu - 0.014, bv + 0.076, bu + 0.014, bv + 0.082, FB + 0.1, FLOOR_H * 1.7, rgb('#ffd7c9'), { e: 2.78 });
  else f.rbox(s, bu - 0.014, bv + 0.076, bu + 0.014, bv + 0.082, FB + 0.1, FLOOR_H * 1.7, wc(rgb('#a88878')));
  f.box(m, bu, tTop + 0.002, bv, 0.012, 0.09, 0.012, P.steel);
  if (on) beacon(f, bu, bv, tTop + 0.092, 0.02);
  const bays = [u0 + (hallU1 - u0) * 0.4, u0 + (hallU1 - u0) * 0.76];
  const bayHW = Math.min(0.08, (hallU1 - u0) * 0.15);
  for (const b of bays) {
    f.rbox(m, b - bayHW - 0.006, vF + 0.002, b + bayHW + 0.006, vF + 0.009, FB, 0.13, wc(rgb('#6a737b')));
    glassPane(c, b, vF + 0.0, 0, 1, -bayHW, bayHW, FB + 0.004, FB + 0.124, GLASS_DEEP, WARM_LIT, 0.2, 0.011);
    bayLights(c, b, vF, FB + 0.004, bayHW, 0.12, false, 0.02);
    detail(f, () => {
      for (const dy of [0.04, 0.08]) f.rbox(m, b - bayHW, vF + 0.012, b + bayHW, vF + 0.016, FB + dy, 0.004, P.steel);
    });
  }
  fireYard(c, bays, bayHW, vF);
  if (!boarded) {
    baySconces(c, bays, bayHW, vF, FB + 0.15);
    lampPost(f, u0 + 0.03, hv - 0.05, FB, 0.085, on);
  }
}

/** Googie station: butterfly roof, glazed bays, canted steel posts and a neon starburst pylon. */
function buildFireGoogie(lot: Lot): void {
  const c = mkC(lot, 347);
  const { f, s, m, hu, hv, boarded, on, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7a7f85')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const roofC = wc(rgb('#5f9aa2')), red = wc(rgb('#c2362a')), cream = wc(rgb('#f8f1de')), teal = wc(rgb('#3f9a9a'));
  const hallU1 = u1 - 0.12;
  const v1 = vF - 0.05;
  // block walls: back, flank, and a cream service core
  f.rbox(s, u0, v0, hallU1, v0 + 0.014, FB, 0.13, cream);
  f.rbox(s, u0, v0, u0 + 0.014, v1, FB, 0.13, cream);
  f.rbox(s, hallU1 - 0.014, v0, hallU1, v1, FB, 0.13, cream);
  f.rbox(s, u0 + 0.014, v0 + 0.014, hallU1 - 0.014, v1, FB, 0.004, wc(rgb('#9aa0a4')));
  // glazed front wall with steel mullions
  const bays = [u0 + (hallU1 - u0) * 0.3, u0 + (hallU1 - u0) * 0.7];
  const bayHW = Math.min(0.085, (hallU1 - u0) * 0.17);
  const gl = dayGlassTint(GLASS, WARM_LIT, on, 0.14);
  f.rbox(c.g, u0 + 0.014, v1 - 0.01, hallU1 - 0.014, v1 - 0.002, FB + 0.004, 0.12, gl, { e: on ? 0.2 : 0 });
  detail(f, () => {
    const n = Math.max(4, Math.round((hallU1 - u0) / 0.07));
    for (let i = 0; i <= n; i++) f.box(m, u0 + ((hallU1 - u0) * i) / n, FB, v1, 0.006, 0.13, 0.006, P.steel);
  });
  // butterfly roof, slopes falling to a central valley, with a boomerang canopy over the street side
  const rv = (v0 + v1) / 2;
  slopedRoof(c, u0 - 0.03, v0 - 0.0, hallU1 + 0.03, rv, FB + 0.13, 0.02, 0.09, roofC, red);
  slopedRoof(c, u0 - 0.03, rv + 0.004, hallU1 + 0.03, v1 + 0.08, FB + 0.13, 0.08, 0.02, shade(roofC, 1.1), red);
  // canted posts under the canopy lip
  for (const px of [u0 + 0.02, (u0 + hallU1) / 2, hallU1 - 0.02]) f.cyl(m, px, FB, v1 + 0.07, 0.006, 0.19, P.steel, 6, 0.004);
  // pylon sign: tall pole with a kite-shaped neon starburst
  const pu = u1 - 0.05, pv = vF - 0.02, py0 = FB + 0.3;
  f.cyl(m, pu, FB, pv, 0.007, 0.36, P.steel, 6);
  const neon = rgb('#ff8a5c');
  const star = (dv: number): void => {
    const e = on ? 2.75 : 0;
    const bat = on ? c.e : s;
    const col = on ? neon : wc(rgb('#a05a3a'));
    f.quad(bat, [pu - 0.07, py0 + 0.05, pv + dv], [pu, py0 - 0.03, pv + dv], [pu + 0.07, py0 + 0.05, pv + dv], [pu, py0 + 0.13, pv + dv], col, e);
    f.quad(bat, [pu, py0 + 0.13, pv - dv], [pu + 0.07, py0 + 0.05, pv - dv], [pu, py0 - 0.03, pv - dv], [pu - 0.07, py0 + 0.05, pv - dv], col, e);
  };
  star(0.002);
  f.rbox(s, pu - 0.01, pv - 0.004, pu + 0.01, pv + 0.004, py0 + 0.04, 0.02, teal);
  for (const b of bays) {
    bayDoor(c, b, v1, FB + 0.01, bayHW, 0.1, rgb('#c9d3da'), false, false);
    paneRow(c, b - bayHW + 0.012, b + bayHW - 0.012, v1, FB + 0.056, FB + 0.098, 3, GLASS, WARM_LIT, 0.2, 0.009);
    bayLights(c, b, v1, FB + 0.01, bayHW, 0.1, false, 0.0125);
  }
  fireYard(c, bays, bayHW, vF);
  if (!boarded) baySconces(c, bays, bayHW, vF, FB + 0.15);
  // side windows on the service core, hose drums and a planted corner
  detail(f, () => {
    for (const t of [0.22, 0.5, 0.78]) glassPane(c, u0, v0 + (v1 - v0) * t, -1, 0, -0.022, 0.022, FB + 0.04, FB + 0.095, GLASS, WARM_LIT, 0.2, 0.004);
    for (const t of [0.3, 0.7]) glassPane(c, u0 + (hallU1 - u0) * t, v0, 0, -1, -0.028, 0.028, FB + 0.04, FB + 0.095, GLASS, WARM_LIT, 0.2, 0.004);
    drums(f, u1 - 0.075, FB, v0 + 0.02, 4, red, false);
    crateStack(f, u1 - 0.09, FB, v0 + 0.16, 3, wc(rgb('#8a7a5a')));
    bed(f, u1 - 0.085, v0 + 0.22, u1 - 0.035, v1 - 0.04, FB, cream, wc(rgb('#5f9a4a')));
  });
}

/** Brutalist station: cast concrete upper volume cantilevered over recessed bays and a slotted hose tower. */
function buildFireBrutalist(lot: Lot): void {
  const c = mkC(lot, 353);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8a85')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const conc = wc(rgb('#8c887f')), lt = wc(rgb('#a29e94')), dk = wc(rgb('#6d6a63')), red = wc(rgb('#c2362a'));
  const hallU1 = u1 - 0.15;
  const gy = FB + 0.14;
  // recessed ground floor with four stub piers
  const recess = 0.05;
  f.rbox(s, u0 + 0.02, v0 + 0.02, hallU1 - 0.02, vF - recess, FB, 0.14, dk);
  const bays = [u0 + (hallU1 - u0) * 0.3, u0 + (hallU1 - u0) * 0.7];
  const bayHW = Math.min(0.08, (hallU1 - u0) * 0.15);
  for (const b of bays) bayDoor(c, b, vF - recess, FB + 0.004, bayHW, 0.12, rgb('#c2362a'), false);
  for (const px of [u0 + 0.03, (bays[0] + bays[1]) / 2, hallU1 - 0.03]) f.rbox(s, px - 0.022, vF - recess, px + 0.022, vF - 0.004, FB, 0.14, conc, { top: lt });
  // cantilevered upper block
  const top = kitBlock(c, f, u0, v0, hallU1, vF + 0.03, gy, 2, {
    wall: conc, trim: dk, roof: lt, bayW: 0.18, winH: FLOOR_H * 0.34, wFrac: 0.82, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  f.rbox(s, u0, v0, hallU1, vF + 0.03, top, 0.026, conc, { top: lt });
  roofCap(c, u0, v0, hallU1, vF + 0.03, top + 0.026, lt, '#6d6a63', 0.016, 0.012);
  roofPenthouse(c, -0.05, v0 + 0.1, top + 0.0292, 0.12, 0.08, 0.05, dk, lt);
  // deep vertical sunshade ribs over the cantilever, and a plant deck on the roof
  const nR = Math.max(5, Math.round((hallU1 - u0) / 0.085));
  for (let i = 0; i <= nR; i++) {
    f.box(s, u0 + 0.012 + ((hallU1 - u0 - 0.024) * i) / nR, gy + 0.004, vF + 0.054, 0.014, top - gy - 0.012, 0.048, dk, { top: lt });
  }
  detail(f, () => {
    hvac(f, 0.12, v0 + 0.14, top + 0.0292, 0.1, 0.07, 0.04);
    hvac(f, 0.2, vF - 0.08, top + 0.0292, 0.07, 0.05, 0.03);
  });
  // hose tower: heavy slab with vertical slots and a red cap stripe
  const th = FLOOR_H * 4.2;
  f.rbox(s, hallU1 + 0.01, v0 + 0.1, u1, v0 + 0.1 + 0.17, FB, th, conc, { top: lt });
  for (const sx of [0.3, 0.7]) {
    f.face(c.g, hallU1 + 0.01 + (u1 - hallU1 - 0.01) * sx, v0 + 0.27, 0, 1, -0.008, 0.008, FB + 0.06, FB + th - 0.06, dayGlassTint(GLASS_DEEP, COOL_LIT, on, 0.14), on ? 0.17 : 0, 0.004);
  }
  f.rbox(s, hallU1 + 0.004, v0 + 0.094, u1 + 0.006, v0 + 0.276, FB + th - 0.036, 0.026, red);
  if (on) beacon(f, (hallU1 + u1) / 2, v0 + 0.185, FB + th, 0.03);
  else f.cyl(m, (hallU1 + u1) / 2, FB + th, v0 + 0.185, 0.004, 0.03, P.steelDark, 4);
  fireYard(c, bays, bayHW, vF + 0.03);
  if (!boarded) {
    lampPost(f, u0 + 0.03, hv - 0.05, FB, 0.085, on);
    baySconces(c, bays, bayHW, vF - recess, FB + 0.126);
  }
}

/** Green-roof station: low cedar-and-zinc hall under a turf roof framed in white, glazed bays, PV array, glass drill tower and rain garden. */
function buildFireGreen(lot: Lot): void {
  const c = mkC(lot, 359);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9a9d98')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.12;
  const cedar = wc(rgb('#c08a56')), zinc = wc(rgb('#8d9ea0')), white = wc(rgb('#f2f2ec')), turf = wc(rgb('#6fa24a'));
  const hallU1 = u1 - 0.12;
  const top = kitBlock(c, f, u0, v0, hallU1, vF, FB, 2, {
    wall: zinc, trim: cedar, roof: wc(rgb('#b8b2a4')), bayW: 0.16, winH: FLOOR_H * 0.55, wFrac: 0.7, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false, blind: [1], office: true,
  }, seed);
  f.rbox(s, u0 - 0.008, v0 - 0.008, hallU1 + 0.008, vF + 0.008, top, 0.01, white);
  parapet(f, u0 - 0.008, v0 - 0.008, hallU1 + 0.008, vF + 0.008, top + 0.01, 0.026, 0.014, white);
  f.flat(s, u0 + 0.008, v0 + 0.008, hallU1 - 0.008, vF - 0.008, top + 0.0125, turf);
  // PV array and skylights on the turf
  detail(f, () => {
    for (let i = 0; i < 3; i++) {
      const pu = u0 + 0.08 + i * ((hallU1 - u0 - 0.16) / 2);
      f.box(m, pu, top + 0.0125, v0 + 0.1, 0.12, 0.006, 0.07, P.steel);
      f.box(g, pu, top + 0.0185, v0 + 0.1, 0.11, 0.004, 0.06, wc(rgb('#43607f')));
    }
  });
  roofSkylight(c, 0.0, vF - 0.1, top + 0.0125, 0.12, 0.06, 0.03, white, GLASS, COOL_LIT, 0.17);
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.08, (hallU1 - u0) * 0.15);
  for (const b of bays) {
    f.rbox(s, b - bayHW - 0.008, vF + 0.002, b + bayHW + 0.008, vF + 0.009, FB, 0.13, cedar);
    glassPane(c, b, vF, 0, 1, -bayHW, bayHW, FB + 0.004, FB + 0.124, GLASS, WARM_LIT, 0.2, 0.012);
    bayLights(c, b, vF, FB + 0.004, bayHW, 0.12, false, 0.016);
  }
  detail(f, () => {
    const n = Math.max(6, Math.round((hallU1 - u0) / 0.045));
    for (let i = 0; i <= n; i++) f.box(s, u0 + ((hallU1 - u0) * i) / n, FB + 0.14, vF + 0.012, 0.01, 0.06, 0.02, cedar);
  });
  // glass drill tower
  const tu = u1 - 0.06;
  f.rbox(g, tu - 0.055, v0 + 0.1, tu + 0.055, v0 + 0.21, FB, FLOOR_H * 3.5, dayGlassTint(GLASS, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) f.box(m, tu + sx * 0.055, FB, v0 + 0.155 + sz * 0.055, 0.008, FLOOR_H * 3.5, 0.008, P.steel);
  f.rbox(s, tu - 0.065, v0 + 0.09, tu + 0.065, v0 + 0.22, FB + FLOOR_H * 3.5, 0.012, white);
  if (on) beacon(f, tu, v0 + 0.155, FB + FLOOR_H * 3.5 + 0.012, 0.03);
  // rain garden
  f.rbox(s, hallU1 + 0.04, vF + 0.0, u1 - 0.0, vF + 0.07, FB, 0.004, wc(rgb('#5f8f6a')));
  fireYard(c, bays, bayHW, vF);
  if (!boarded) {
    baySconces(c, bays, bayHW, vF, FB + 0.15);
    bikeRack(c, u0 + 0.06, vF + 0.0 + 0.03, FB);
  }
}

/** Airport crash station: long four-door hangar with a glazed watch tower, wind sock and a foam tender. */
function buildFireAirport(lot: Lot): void {
  const c = mkC(lot, 367);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f7378')));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const white = wc(rgb('#eeece6')), yellow = wc(rgb('#e8c13a')), red = wc(rgb('#c2362a')), grey = wc(rgb('#8a9096'));
  const hallV0 = v0 + 0.1;
  const top = kitBlock(c, f, u0, hallV0, u1, vF, FB, 1, {
    wall: white, trim: grey, roof: wc(rgb('#a9a79f')), bayW: 0.2, winH: FLOOR_H * 0.3, wFrac: 0.6, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false,
  }, seed);
  f.rbox(s, u0 - 0.006, hallV0 - 0.006, u1 + 0.006, vF + 0.006, top, 0.02, white, { top: wc(rgb('#8b939b')) });
  parapet(f, u0 - 0.006, hallV0 - 0.006, u1 + 0.006, vF + 0.006, top + 0.02, 0.016, 0.014, wc(rgb('#d8d6cf')));
  detail(f, () => {
    hvac(f, u0 + 0.18, hallV0 + 0.1, top + 0.02, 0.1, 0.07, 0.04);
    hvac(f, u0 + 0.46, hallV0 + 0.14, top + 0.02, 0.08, 0.06, 0.035);
    f.box(c.m, u0 + 0.7, top + 0.02, hallV0 + 0.1, 0.03, 0.05, 0.03, P.steelDark);
    f.rbox(s, u0 + 0.5, hallV0 + 0.22, u0 + 0.64, hallV0 + 0.27, top + 0.02, 0.03, grey, { top: wc(rgb('#cfe0ea')) });
  });
  // painted apron: hold line, taxi centre line and a perimeter edge on the rear tarmac
  for (let i = 0; i < 9; i++) {
    const du = u0 + 0.02 + i * ((u1 - u0 - 0.1) / 8);
    f.flat(s, du, v0 + 0.03, du + 0.05, v0 + 0.042, FB + 0.003, yellow);
  }
  f.flat(s, u0 + 0.02, v0 + 0.0, u1 - 0.02, v0 + 0.012, FB + 0.003, wc(rgb('#d8d6cf')));
  ringBand(f, u0, hallV0, u1, vF, FB + 0.05, 0.012, 0.009, yellow);
  f.rbox(s, u0 - 0.004, vF + 0.008, u1 + 0.004, vF + 0.014, top + 0.003, 0.014, red);
  // four wide roller doors
  const nB = 4;
  const span = u1 - u0 - 0.1;
  const bays: number[] = [];
  const bayHW = Math.min(0.1, span / nB / 2 - 0.012);
  for (let i = 0; i < nB; i++) bays.push(u0 + 0.05 + span * ((i + 0.5) / nB));
  for (const b of bays) {
    bayDoor(c, b, vF, FB + 0.004, bayHW, 0.11, rgb('#c2362a'), false, false);
    paneRow(c, b - bayHW + 0.012, b + bayHW - 0.012, vF, FB + 0.086, FB + 0.108, 3, GLASS, WARM_LIT, 0.2, 0.009);
    bayLights(c, b, vF, FB + 0.004, bayHW, 0.11, false, 0.0125);
    detail(f, () => {
      for (const dy of [0.04, 0.065]) f.rbox(s, b - bayHW, vF + 0.007, b + bayHW, vF + 0.01, FB + dy, 0.004, white);
    });
  }
  // watch tower with glazed cab (the crown)
  const tu = u1 - 0.06, tv = hallV0 + 0.05;
  f.rbox(s, tu - 0.04, tv - 0.04, tu + 0.04, tv + 0.04, FB, 0.3, white, { top: grey });
  f.rbox(s, tu - 0.044, tv + 0.04, tu + 0.044, tv + 0.046, FB + 0.07, 0.02, red);
  f.rbox(g, tu - 0.06, tv - 0.06, tu + 0.06, tv + 0.06, FB + 0.3, 0.07, dayGlassTint(GLASS, COOL_LIT, on, 0.14), { e: on ? 0.17 : 0 });
  f.rbox(s, tu - 0.072, tv - 0.072, tu + 0.072, tv + 0.072, FB + 0.37, 0.012, white, { top: grey });
  f.cyl(m, tu, FB + 0.382, tv, 0.003, 0.07, P.steel, 4);
  f.rbox(m, tu - 0.026, FB + 0.405, tv - 0.002, tu + 0.026, FB + 0.41, 0.004, P.steel);
  if (on) beacon(f, tu, tv, FB + 0.452, 0.02);
  // wind sock on a mast
  const wu = u0 + 0.04;
  f.cyl(m, wu, FB, hallV0 + 0.04, 0.004, 0.2, P.steel, 5);
  f.quad(s, [wu, FB + 0.2, hallV0 + 0.04], [wu + 0.07, FB + 0.19, hallV0 + 0.04], [wu + 0.07, FB + 0.17, hallV0 + 0.04], [wu, FB + 0.18, hallV0 + 0.04], rgb('#e8772e'));
  f.quad(s, [wu, FB + 0.18, hallV0 + 0.04], [wu + 0.07, FB + 0.17, hallV0 + 0.04], [wu + 0.07, FB + 0.19, hallV0 + 0.04], [wu, FB + 0.2, hallV0 + 0.04], rgb('#f0e6cc'));
  fireYard(c, bays, bayHW, vF);
  detail(f, () => {
    if (!boarded) {
      for (const eu of [bays[2], bays[3]]) {
        const ev = vF + 0.075;
        f.box(s, eu, FB + 0.012, ev, 0.06, 0.04, 0.1, yellow);
        f.box(m, eu, FB + 0.052, ev, 0.02, 0.012, 0.06, P.steel);
        f.cyl(s, eu, FB + 0.052, ev - 0.02, 0.016, 0.02, white, 8);
      }
    }
  });
  if (!boarded) baySconces(c, bays, bayHW, vF, FB + 0.15);
}

// ============================================================================
// POLICE STATIONS
// ============================================================================


/** Iron-barred dark window slot on a +v wall. */
function barredWindow(c: CCtx, u: number, vWall: number, y0: number, w: number, h: number): void {
  const { f, s, m, wc } = c;
  f.face(s, u, vWall, 0, 1, -w / 2, w / 2, y0, y0 + h, wc(rgb('#2f3a46')), 0, 0.009);
  detail(f, () => {
    for (let i = 0; i <= 2; i++) f.box(m, u - w / 2 + (w * i) / 2, y0, vWall + 0.012, 0.004, h, 0.004, P.steel);
  });
  winTrim(f, u, vWall, 0, 1, -w / 2, w / 2, y0, y0 + h, 0.009, wc(FRAME), { bars: 0, ext: 0.006 });
}

/** Steady blue police lamp on a bracket (glows when powered). */
function blueLamp(c: CCtx, u: number, v: number, y: number): void {
  const { f, s, e, on, wc } = c;
  f.box(c.m, u, y - 0.02, v - 0.012, 0.006, 0.006, 0.024, P.steelDark);
  if (on) f.box(e, u, y, v, 0.026, 0.034, 0.026, rgb('#7fb0ff'), { e: 2.8 });
  else f.box(s, u, y, v, 0.026, 0.034, 0.026, wc(rgb('#4d6a99')));
}

/** Eighteenth-century stone watch-house: squat hipped block, barred windows and a roof lantern. */
function buildPoliceWatchHouse(lot: Lot): void {
  const c = mkC(lot, 373);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#b3aa94'), rgb('#857c68'));
  const bw = Math.min(0.66, (hu - MARGIN) * 1.5);
  const vF = hv - MARGIN - 0.14, vB = vF - Math.min(0.52, (hv - MARGIN) * 1.2);
  const stone = wc(rgb('#b9ab8d')), trim = wc(rgb('#e3d8bc')), tile = wc(rgb('#a65a40'));
  const wu0 = -hu + MARGIN, wu1 = hu - MARGIN, wv0 = -hv + MARGIN;
  const top = kitBlock(c, f, -bw / 2, vB, bw / 2, vF, py, 2, {
    wall: stone, trim, roof: tile, bayW: 0.14, winH: FLOOR_H * 0.55, wFrac: 0.34, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false,
  }, seed);
  const rt = pitchedRoof(f, -bw / 2, vB, bw / 2, vF, top, 0.1, tile, { kind: 'hip', overhang: 0.02, trim });
  // roof lantern with steady lamp
  const lv = (vB + vF) / 2;
  f.box(s, 0, rt - 0.004, lv, 0.07, 0.05, 0.07, trim);
  if (on) f.box(c.e, 0, rt + 0.004, lv, 0.05, 0.034, 0.05, GLOW, { e: 2.75 });
  else f.box(s, 0, rt + 0.004, lv, 0.05, 0.034, 0.05, wc(rgb('#8b8478')));
  f.box(s, 0, rt + 0.046, lv, 0.086, 0.01, 0.086, tile);
  spire(c, 0, rt + 0.056, lv, 0.06, 0.05, tile, 4);
  f.cyl(m, 0, rt + 0.1, lv, 0.003, 0.03, P.gold, 4, 0.001);
  // door with stone surround, barred cell windows, bracket lamp and a signal post
  archDoor(c, 0, vF, py + 0.012, 0.03, py + FLOOR_H * 0.9, DOOR, true);
  archFace(f, s, 0, vF, 0, 1, 0, 0.042, py + 0.01, py + FLOOR_H * 0.98, trim, 0, 0.003);
  for (const sx of [-1, 1]) barredWindow(c, sx * bw * 0.32, vF, py + 0.04, 0.034, 0.05);
  blueLamp(c, 0.065, vF + 0.014, py + 0.12);
  // corner watch tower, three floors, hipped cap and a signal lamp (the crown)
  const tu0 = -bw / 2 - 0.035, tu1 = -bw / 2 + 0.12, tv0 = vF - 0.1, tv1 = vF + 0.05;
  const tTop = kitBlock(c, f, tu0, tv0, tu1, tv1, py, 3, {
    wall: stone, trim, roof: tile, bayW: 0.075, winH: FLOOR_H * 0.5, wFrac: 0.4, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [1],
  }, seed + 9);
  const tr = pitchedRoof(f, tu0, tv0, tu1, tv1, tTop, 0.1, tile, { kind: 'hip', overhang: 0.014, trim });
  if (on) f.box(c.e, (tu0 + tu1) / 2, tr - 0.004, (tv0 + tv1) / 2, 0.03, 0.036, 0.03, GLOW, { e: 2.75 });
  else f.box(s, (tu0 + tu1) / 2, tr - 0.004, (tv0 + tv1) / 2, 0.03, 0.036, 0.03, wc(rgb('#8b8478')));
  f.cyl(m, (tu0 + tu1) / 2, tr + 0.032, (tv0 + tv1) / 2, 0.003, 0.05, P.steelDark, 4, 0.001);
  // walled rear yard for the cells and the watch's horses
  const wy = vB - 0.02;
  if (wy - wv0 > 0.1) {
    f.rbox(s, wu0, wv0, wu1, wv0 + 0.018, py, 0.05, wc(rgb('#a39a86')), { top: trim });
    f.rbox(s, wu0, wv0 + 0.018, wu0 + 0.018, wy, py, 0.05, wc(rgb('#a39a86')), { top: trim });
    f.rbox(s, wu1 - 0.018, wv0 + 0.018, wu1, wy, py, 0.05, wc(rgb('#a39a86')), { top: trim });
    f.rbox(s, wu0 + 0.1, wv0 + 0.03, wu0 + 0.3, wv0 + 0.07, py + 0.004, 0.016, wc(rgb('#7b6a4e')));
  }
  f.rbox(s, -0.06, vF + 0.004, 0.06, vF + 0.04, py, 0.012, trim);
  policeYard(c, vF + 0.045, py);
  if (!boarded) {
    bench(f, bw / 2 + 0.06, vF + 0.025, false, py);
    lampPost(f, bw / 2 + 0.1, vF + 0.05, py, 0.09, on);
    f.tree(wu1 - 0.08, wv0 + 0.1, 0.8, rnd(lot, 14), false, py);
  }
}

/** Gendarmerie: ochre two-storey ranges round a gravel parade court, mansard roofs, arched carriage gate and tricolour flag. */
function buildPoliceGendarmerie(lot: Lot): void {
  const c = mkC(lot, 379);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#c1b79f'), rgb('#8d836d'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const t = 0.12;
  const ochre = wc(rgb('#dcc08b')), trim = wc(rgb('#f4ead2')), zinc = wc(rgb('#6f7f8e'));
  const st = (blind: number[]) => ({
    wall: ochre, trim, roof: zinc, bayW: 0.1 * k, winH: FLOOR_H * 0.72, wFrac: 0.46, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind,
  });
  const gw = 0.08;
  const lT = kitBlock(c, f, u0, v0, u0 + t, vF, py, 2, st([]), seed);
  const rT = kitBlock(c, f, u1 - t, v0, u1, vF, py, 2, st([]), seed + 2);
  const bT = kitBlock(c, f, u0 + t, v0, u1 - t, v0 + t, py, 2, st([1, 3]), seed + 4);
  const fl = kitBlock(c, f, u0 + t, vF - t, -gw, vF, py, 2, st([1, 3]), seed + 6);
  const fr = kitBlock(c, f, gw, vF - t, u1 - t, vF, py, 2, st([1, 3]), seed + 8);
  mansard(f, u0, v0, u0 + t, vF, lT, 0.06, zinc, activeLit, seed);
  mansard(f, u1 - t, v0, u1, vF, rT, 0.06, zinc, activeLit, seed + 1);
  mansard(f, u0 + t, v0, u1 - t, v0 + t, bT, 0.06, zinc, activeLit, seed + 3);
  mansard(f, u0 + t, vF - t, -gw, vF, fl, 0.06, zinc, activeLit, seed + 5);
  mansard(f, gw, vF - t, u1 - t, vF, fr, 0.06, zinc, activeLit, seed + 7);
  // gate block over the carriage arch, with a pediment clock and a national flag
  const gT = kitBlock(c, f, -gw, vF - t, gw, vF, py + 0.11, 2, st([0, 1, 3]), seed + 9);
  const gm = mansard(f, -gw, vF - t, gw, vF, gT, 0.07, zinc, activeLit, seed + 10);
  clockFace(f, 0, vF, 0, 1, py + 0.11 + FLOOR_H * 1.1, 0.026, on);
  f.rbox(s, -gw - 0.006, vF + 0.002, gw + 0.006, vF + 0.012, py + 0.1, 0.014, trim);
  detail(f, () => {
    for (const sx of [-1, 1]) f.rbox(s, sx * (gw - 0.006) - 0.008, vF + 0.002, sx * (gw - 0.006) + 0.008, vF + 0.012, py + 0.012, 0.09, trim);
  });
  f.cyl(c.m, 0, gm - 0.004, vF - 0.06, 0.004, 0.14, P.white, 6);
  f.quad(s, [0, gm + 0.12, vF - 0.06], [0.07, gm + 0.12, vF - 0.06], [0.07, gm + 0.08, vF - 0.06], [0, gm + 0.08, vF - 0.06], wc(rgb('#3a5fa8')));
  f.quad(s, [0, gm + 0.08, vF - 0.06], [0.07, gm + 0.08, vF - 0.06], [0.07, gm + 0.12, vF - 0.06], [0, gm + 0.12, vF - 0.06], wc(rgb('#c2362a')));
  // gravel parade court with a mounting block and a lamp
  const g0 = u0 + t, g1 = u1 - t, gv0 = v0 + t, gv1 = vF - t;
  f.flat(s, g0, gv0, g1, gv1, py + 0.004, wc(rgb('#cdbf9d')));
  f.rbox(s, -0.03, (gv0 + gv1) / 2 - 0.02, 0.03, (gv0 + gv1) / 2 + 0.02, py + 0.005, 0.014, trim);
  lampPost(f, 0, (gv0 + gv1) / 2 + 0.1, py + 0.004, 0.1, on);
  blueLamp(c, gw + 0.03, vF + 0.014, py + 0.105);
  policeYard(c, vF + 0.02, py);
  if (!boarded) lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
}

/** Victorian police station: red brick with a bay window, a bracketed blue lamp, a gabled front and a barred cell wing. */
function buildPoliceVictorian(lot: Lot): void {
  const c = mkC(lot, 383);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, shade(P.paving, 0.9), P.limestone[2]);
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const brick = wc(rgb('#9f4535')), stone = wc(rgb('#e6d9bb')), slate = wc(rgb('#808b99'));
  const mu1 = u1 - 0.2;
  const top = kitBlock(c, f, u0, v0 + 0.1, mu1, vF, py, 2, {
    wall: brick, trim: stone, roof: slate, bayW: 0.11 * k, winH: FLOOR_H * 0.72, wFrac: 0.5, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, entrance: false, blind: [1],
  }, seed);
  ringBand(f, u0, v0 + 0.1, mu1, vF, py + FLOOR_H - 0.008, 0.016, 0.008, stone);
  pitchedRoof(f, u0, v0 + 0.1, mu1, vF, top, 0.07, slate, { kind: 'gable', overhang: 0.014, trim: stone, gableWall: brick, lit: activeLit, seed, dormers: 2 });
  // corner clock tower (the crown): brick shaft, stone belt courses, lit clock stage and a slate pyramid
  const tw0 = u0 - 0.015, tw1 = u0 + 0.13, tv0 = vF - 0.12, tv1 = vF + 0.045;
  const tTop = kitBlock(c, f, tw0, tv0, tw1, tv1, py, 4, {
    wall: brick, trim: stone, roof: slate, bayW: 0.075, winH: FLOOR_H * 0.5, wFrac: 0.4, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [1, 2],
  }, seed + 9);
  const tr = pitchedRoof(f, tw0, tv0, tw1, tv1, tTop, 0.12, slate, { kind: 'hip', overhang: 0.012, trim: stone });
  if (on) f.rbox(c.e, (tw0 + tw1) / 2 - 0.022, tv1 + 0.002, (tw0 + tw1) / 2 + 0.022, tv1 + 0.006, tTop - 0.05, 0.036, GLOW, { e: 2.75 });
  else f.rbox(s, (tw0 + tw1) / 2 - 0.022, tv1 + 0.002, (tw0 + tw1) / 2 + 0.022, tv1 + 0.006, tTop - 0.05, 0.036, wc(rgb('#d8cfb4')));
  f.cyl(c.m, (tw0 + tw1) / 2, tr - 0.004, (tv0 + tv1) / 2, 0.004, 0.05, P.gold, 4, 0.001);
  // cell wing, lower and plainer, with barred slots
  const cw = kitBlock(c, f, mu1, v0 + 0.1, u1, vF - 0.1, py, 1, {
    wall: brick, trim: stone, roof: slate, bayW: 0.12, wFrac: 0.2, lit: 0, boarded, parapet: false, clutter: false, bands: false, cornice: false,
    entrance: false, blind: [3],
  }, seed + 3);
  f.rbox(s, mu1, v0 + 0.1, u1, vF - 0.1, cw, 0.012, slate, { top: wc(rgb('#7f8791')) });
  // projecting bay window with stone surround and a gable cross-wing over the entrance
  const bu = -0.12;
  f.rbox(s, bu - 0.06, vF + 0.002, bu + 0.06, vF + 0.04, py, 0.12, brick, { top: stone });
  paneRow(c, bu - 0.05, bu + 0.05, vF + 0.04, py + 0.03, py + 0.1, 3, GLASS, WARM_LIT, 0.22, 0.004);
  const eu = 0.1;
  const eTop = kitBlock(c, f, eu - 0.07, vF + 0.002, eu + 0.07, vF + 0.06, py, 2, {
    wall: brick, trim: stone, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, bands: false, entrance: false, blind: [1, 3, 2],
  }, seed + 5);
  pitchedRoof(f, eu - 0.074, vF, eu + 0.074, vF + 0.062, eTop, 0.09, slate, { kind: 'gable', ridgeU: false, overhang: 0.008, trim: stone, gableWall: stone });
  archDoor(c, eu, vF + 0.06, py + 0.02, 0.03, py + FLOOR_H * 0.9, DOOR, true);
  signBoard(f, eu, vF + 0.06, 0, 1, -0.05, 0.05, py + FLOOR_H * 1.15, py + FLOOR_H * 1.35, stone, brick, 6, 0.005);
  frontSteps(c, eu - 0.04, eu + 0.04, vF + 0.06, 0.03, py, stone);
  blueLamp(c, eu + 0.1, vF + 0.07, py + 0.12);
  blueLamp(c, eu - 0.1, vF + 0.07, py + 0.12);
  // the blue lamp on its iron post, outside the station door
  c.f.cyl(c.m, eu + 0.2, py, vF + 0.1, 0.006, 0.17, P.steelDark, 5, 0.004);
  blueLamp(c, eu + 0.2, vF + 0.1, py + 0.17);
  roofChimney(c, u0 + 0.22, (v0 + vF) / 2, top + 0.04, 0.03, 0.1, brick, stone);
  roofChimney(c, mu1 - 0.1, (v0 + vF) / 2, top + 0.04, 0.03, 0.1, brick, stone);
  policeYard(c, vF + 0.07, py);
  if (!boarded) lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
}

/** Streamline Moderne headquarters: black granite base, white upper floors with round-cornered ribbon windows, stepped tower and a blue emblem. */
function buildPoliceStreamline(lot: Lot): void {
  const c = mkC(lot, 389);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#c8c6bd'), rgb('#8b9298'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const white = wc(rgb('#f1efe8')), granite = wc(rgb('#4f5862')), blue = wc(rgb('#35629a')), roofC = wc(rgb('#a8a49a'));
  f.rbox(s, u0, v0, u1, vF, py, 0.05, granite, { top: granite });
  const top = kitBlock(c, f, u0, v0, u1, vF, py + 0.05, 3, {
    wall: white, trim: wc(rgb('#cfd6da')), roof: roofC, bayW: 0.16 * k, winH: FLOOR_H * 0.5, wFrac: 0.86, lit: activeLit, boarded,
    parapet: false, clutter: false, bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  for (const fl of [1, 2]) ringBand(f, u0, v0, u1, vF, py + 0.05 + fl * FLOOR_H - 0.006, 0.012, 0.008, blue);
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, vF + 0.008, top, 0.016, white, { top: wc(rgb('#8f9aa0')) });
  roofCap(c, u0 - 0.008, v0 - 0.008, u1 + 0.008, vF + 0.008, top + 0.016, white, '#7a8389', 0.014, 0.012);
  // rounded front corners
  for (const sx of [-1, 1]) {
    f.cyl(s, sx * (hu - MARGIN - 0.05), py + 0.05, vF - 0.05, 0.062, FLOOR_H * 3 + 0.03, white, 12, 0.062);
    f.cyl(s, sx * (hu - MARGIN - 0.05), py + 0.05 + FLOOR_H * 3 + 0.03, vF - 0.05, 0.068, 0.014, blue, 12, 0.068);
  }
  // stepped central tower with emblem disc
  const tw = Math.min(0.2, (u1 - u0) * 0.26);
  const t2 = kitBlock(c, f, -tw, v0 + 0.08, tw, vF - 0.1, top + 0.0192, 2, {
    wall: white, trim: blue, roof: roofC, bayW: 0.14 * k, winH: FLOOR_H * 0.5, wFrac: 0.8, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, office: true,
  }, seed + 3);
  f.rbox(s, -tw - 0.008, v0 + 0.072, tw + 0.008, vF - 0.092, t2, 0.016, blue, { top: white });
  roofCap(c, -tw - 0.008, v0 + 0.072, tw + 0.008, vF - 0.092, t2 + 0.016, white, '#7a8389', 0.012, 0.01);
  f.cyl(m, 0, t2 + 0.0192, (v0 + vF) / 2, 0.005, 0.2, P.steel, 6);
  if (on) beacon(f, 0, (v0 + vF) / 2, t2 + 0.2192, 0.02);
  disc(c, 0, vF - 0.1, 0, 1, 0, top + 0.016 + FLOOR_H, 0.04, on ? rgb('#cfe3ff') : blue, on ? 2.7 : 0, 0.006);
  // entry: black granite surround with glass doors and steady name band
  f.rbox(s, -0.1, vF + 0.002, 0.1, vF + 0.05, py + 0.0, 0.1, granite, { top: wc(rgb('#6a7480')) });
  paneRow(c, -0.07, 0.07, vF + 0.05, py + 0.012, py + 0.085, 2, GLASS, COOL_LIT, 0.2, 0.004);
  signStrip(c, -0.12, 0.12, vF, py + 0.12, 0.022, rgb('#cfe3ff'));
  blueLamp(c, 0.13, vF + 0.014, py + 0.08);
  blueLamp(c, -0.13, vF + 0.014, py + 0.08);
  policeYard(c, vF + 0.055, py);
  if (!boarded) {
    flagPole(f, u1 - 0.05, vF + 0.07, py, 0.2, lot.civCol);
    securityBollards(c, -0.18, 0.18, vF + 0.06, py, 4, P.steel);
  }
}

/** Mounted-police station: brick station house with a stable range of half-doors, hay-loft hoist, paddock and rail fence. */
function buildPoliceMounted(lot: Lot): void {
  const c = mkC(lot, 397);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#bdb393'), rgb('#8a7f62'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const brick = wc(rgb('#a8553f')), stone = wc(rgb('#eadfc6')), slate = wc(rgb('#8792a3')), timber = wc(rgb('#7a5a3c'));
  const split = u0 + (u1 - u0) * 0.4;
  const top = kitBlock(c, f, u0, v0 + 0.28, split, vF, py, 2, {
    wall: brick, trim: stone, roof: slate, bayW: 0.1 * k, winH: FLOOR_H * 0.7, wFrac: 0.5, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, entrance: false, blind: [1],
  }, seed);
  pitchedRoof(f, u0, v0 + 0.28, split, vF, top, 0.1, slate, { kind: 'hip', overhang: 0.014, trim: stone });
  // stable range: low block, long gabled roof, hay-loft door with hoist beam
  const sTop = kitBlock(c, f, split, v0 + 0.28, u1, vF, py, 1, {
    wall: brick, trim: stone, roof: slate, bayW: 0.1 * k, wFrac: 0.2, lit: 0, boarded, parapet: false, clutter: false, bands: false, cornice: false,
    entrance: false, blind: [3, 0],
  }, seed + 3);
  const sr = pitchedRoof(f, split, v0 + 0.28, u1, vF, sTop, 0.09, slate, { kind: 'gable', overhang: 0.012, trim: stone, gableWall: brick });
  const nS = 4;
  const sw = (u1 - split) / nS;
  for (let i = 0; i < nS; i++) {
    const su = split + sw * (i + 0.5);
    f.face(s, su, vF, 0, 1, -sw * 0.32, sw * 0.32, py + 0.012, py + 0.1, timber, 0, 0.005);
    f.face(s, su, vF, 0, 1, -sw * 0.32, sw * 0.32, py + 0.062, py + 0.066, stone, 0, 0.008);
    detail(f, () => f.box(s, su, py + 0.06, vF + 0.018, 0.026, 0.034, 0.03, wc(rgb('#7b4f32'))));
  }
  detail(f, () => {
    f.box(s, (split + u1) / 2, sr - 0.03, vF + 0.03, 0.01, 0.01, 0.07, timber);
  });
  archDoor(c, (split + u1) / 2, vF, py + 0.14, 0.02, py + 0.19, timber);
  // station door, lamp, paddock behind with rail fence and two horses
  archDoor(c, (u0 + split) / 2, vF, py + 0.02, 0.03, py + FLOOR_H * 0.9, DOOR, true);
  blueLamp(c, split - 0.04, vF + 0.014, py + 0.12);
  const pv1 = v0 + 0.24;
  f.rbox(s, u0 + 0.04, v0 + 0.02, u1 - 0.04, pv1, py, 0.006, wc(rgb('#a79a73')));
  detail(f, () => {
    const n = Math.max(6, Math.round((u1 - u0) / 0.08));
    for (let i = 0; i <= n; i++) f.box(s, u0 + 0.04 + ((u1 - u0 - 0.08) * i) / n, py + 0.006, pv1, 0.008, 0.04, 0.008, timber);
    f.rbox(s, u0 + 0.04, pv1 - 0.003, u1 - 0.04, pv1 + 0.003, py + 0.036, 0.006, timber);
    f.rbox(s, u0 + 0.04, pv1 - 0.003, u1 - 0.04, pv1 + 0.003, py + 0.02, 0.006, timber);
    if (!boarded) {
      for (const [hx, col] of [[-0.14, rgb('#7a4a2c')], [0.12, rgb('#3d3a38')]] as Array<[number, RGB]>) {
        const hz = v0 + 0.12;
        f.box(m, hx, py + 0.024, hz, 0.07, 0.034, 0.026, col);
        f.box(m, hx + 0.04, py + 0.04, hz, 0.022, 0.03, 0.018, col);
        for (const lx of [-0.026, 0.026]) for (const lz of [-0.008, 0.008]) f.box(m, hx + lx, py + 0.006, hz + lz, 0.006, 0.02, 0.006, col);
      }
    }
  });
  policeYard(c, vF + 0.02, py);
  if (!boarded) lampPost(f, u0 + 0.03, hv - 0.05, py, 0.09, on);
}

/** Fortress-style headquarters: rusticated brownstone keep with machicolated corner towers and a portcullis gate. */
function buildPoliceFortress(lot: Lot): void {
  const c = mkC(lot, 401);
  const { f, s, m, hu, hv, activeLit, boarded, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#b2aa98'), rgb('#7d7666'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.15;
  const stone = wc(rgb('#c49a72')), lt = wc(rgb('#e3cba8')), roofC = wc(rgb('#b8b2a0'));
  const bu0 = u0 + 0.04, bu1 = u1 - 0.04;
  const top = kitBlock(c, f, bu0, v0 + 0.04, bu1, vF, py, 3, {
    wall: stone, trim: lt, roof: roofC, bayW: 0.14 * k, winH: FLOOR_H * 0.6, wFrac: 0.36, lit: activeLit, boarded, parapet: false,
    clutter: false, bands: false, cornice: false, entrance: false,
  }, seed);
  ringBand(f, bu0, v0 + 0.04, bu1, vF, py + FLOOR_H * 1.0 - 0.006, 0.014, 0.01, lt);
  ringBand(f, bu0, v0 + 0.04, bu1, vF, top - 0.04, 0.02, 0.014, lt);
  // crenellated parapet ring
  const merlon = (u: number, v: number, w: number, d: number): void => {
    f.box(s, u, top, v, w, 0.03, d, lt, { top: shade(lt, 1.08) });
  };
  const nU = Math.max(6, Math.round((bu1 - bu0) / 0.07));
  for (let i = 0; i <= nU; i += 2) {
    const mu = bu0 + 0.02 + ((bu1 - bu0 - 0.04) * i) / nU;
    merlon(mu, vF - 0.01, 0.03, 0.02);
    merlon(mu, v0 + 0.05, 0.03, 0.02);
  }
  const nV = Math.max(4, Math.round((vF - v0) / 0.07));
  for (let i = 0; i <= nV; i += 2) {
    const mv = v0 + 0.05 + ((vF - v0 - 0.06) * i) / nV;
    merlon(bu0 + 0.01, mv, 0.02, 0.03);
    merlon(bu1 - 0.01, mv, 0.02, 0.03);
  }
  // round corner towers, taller, with machicolation rings and conical caps
  for (const [tu, tv] of [[bu0, v0 + 0.04], [bu1, v0 + 0.04], [bu0, vF], [bu1, vF]] as Array<[number, number]>) {
    f.cyl(s, tu, py, tv, 0.06, FLOOR_H * 3 + 0.05, stone, 10, 0.06);
    f.cyl(s, tu, py + FLOOR_H * 3 + 0.05, tv, 0.07, 0.02, lt, 10, 0.07);
    f.cyl(s, tu, py + FLOOR_H * 3 + 0.07, tv, 0.062, 0.05, wc(rgb('#5f6b7a')), 10, 0);
    f.cyl(m, tu, py + FLOOR_H * 3 + 0.12, tv, 0.003, 0.03, P.gold, 4, 0.001);
  }
  // gate: deep arch with portcullis grille, flanking lamps
  archDoor(c, 0, vF, py + 0.012, 0.045, py + FLOOR_H * 1.1, rgb('#2d2a28'), true);
  detail(f, () => {
    for (let i = -2; i <= 2; i++) f.box(m, i * 0.018, py + 0.014, vF + 0.012, 0.004, FLOOR_H * 0.95, 0.004, P.steelDark);
    for (const dy of [0.04, 0.075]) f.rbox(m, -0.042, vF + 0.01, 0.042, vF + 0.014, py + dy, 0.004, P.steelDark);
  });
  blueLamp(c, 0.075, vF + 0.014, py + 0.12);
  blueLamp(c, -0.075, vF + 0.014, py + 0.12);
  // roof: helipad on the keep, plant room and air handlers
  const rmid = (v0 + 0.04 + vF) / 2;
  rooftopHelipad(c, -0.12, rmid, top, 0.11);
  roofPenthouse(c, 0.24, rmid + 0.02, top + 0.0012, 0.14, 0.1, 0.05, lt, stone);
  detail(f, () => hvac(f, 0.22, rmid - 0.12, top + 0.0012, 0.07, 0.05, 0.03));
  policeYard(c, vF + 0.06, py);
  if (!boarded) flagPole(f, 0.34, v0 + 0.1, top + 0.03, 0.13, lot.civCol);
}

/** Harbour police pier station: quayside station house, timber pier and moored patrol launches on the water behind. */
function buildPoliceHarbour(lot: Lot): void {
  const c = mkC(lot, 409);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = site(c, rgb('#b9b3a2'), rgb('#7d8790'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const white = wc(rgb('#eef0ec')), navy = wc(rgb('#2f4d73')), timber = wc(rgb('#9b7650')), roofC = wc(rgb('#5f88ab'));
  const vS = v0 + 0.3;
  // water basin behind, edged by a timber quay
  f.flat(s, u0, v0, u1, vS - 0.05, py + 0.003, wc(rgb('#2f86b4')));
  f.flat(s, u0 + 0.04, v0 + 0.06, u1 - 0.04, vS - 0.1, py + 0.0055, wc(rgb('#4aa3cc')));
  f.rbox(s, u0, vS - 0.05, u1, vS, py, 0.012, timber, { top: wc(rgb('#b08a60')) });
  detail(f, () => {
    const n = Math.max(6, Math.round((u1 - u0) / 0.09));
    for (let i = 0; i <= n; i++) f.box(s, u0 + ((u1 - u0) * i) / n, py, vS - 0.05, 0.012, 0.03, 0.012, wc(rgb('#5d4733')));
  });
  // pier jutting into the water with two launches
  const pu = u1 - 0.18;
  f.rbox(s, pu - 0.045, v0 + 0.02, pu + 0.045, vS - 0.05, py + 0.006, 0.014, timber, { top: wc(rgb('#c09a6c')) });
  // pier dock lamps (steady) along both pier edges and the quay
  for (const [lu, lv] of [[pu - 0.04, v0 + 0.05], [pu + 0.04, v0 + 0.05], [pu - 0.04, v0 + 0.15], [pu + 0.04, v0 + 0.15]] as Array<[number, number]>) {
    f.cyl(m, lu, py + 0.02, lv, 0.004, 0.07, P.steelDark, 5);
    if (on) f.box(c.e, lu, py + 0.09, lv, 0.016, 0.014, 0.016, GLOW, { e: 2.75 });
    else f.box(s, lu, py + 0.09, lv, 0.016, 0.014, 0.016, wc(rgb('#8b8478')));
  }
  const boat = (bu: number, bv: number, col: RGB): void => {
    f.box(m, bu, py + 0.006, bv, 0.07, 0.026, 0.17, col);
    f.box(s, bu, py + 0.032, bv + 0.012, 0.046, 0.03, 0.08, white);
    f.box(c.g, bu, py + 0.04, bv + 0.054, 0.04, 0.014, 0.004, GLASS_DEEP);
    f.box(m, bu, py + 0.062, bv + 0.012, 0.004, 0.05, 0.004, P.steel);
    if (on) f.box(c.e, bu, py + 0.112, bv + 0.012, 0.016, 0.012, 0.016, rgb('#6aa8ff'), { e: 2.75 });
    else f.box(s, bu, py + 0.112, bv + 0.012, 0.016, 0.012, 0.016, wc(rgb('#6a85ad')));
  };
  if (!boarded) {
    boat(pu - 0.12, v0 + 0.13, navy);
    boat(pu + 0.12, v0 + 0.11, wc(rgb('#e4e6e0')));
    boat(pu - 0.28, v0 + 0.17, wc(rgb('#c2362a')));
  }
  // station house: white boarded upper floor over a brick plinth, hip roof, signal mast
  const top = kitBlock(c, f, u0 + 0.02, vS + 0.012, u1 - 0.2, vF, py, 2, {
    wall: white, trim: navy, roof: roofC, bayW: 0.12, winH: FLOOR_H * 0.7, wFrac: 0.5, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, blind: [2],
  }, seed);
  const rt = pitchedRoof(f, u0 + 0.02, vS + 0.012, u1 - 0.2, vF, top, 0.06, roofC, { kind: 'hip', overhang: 0.012, trim: navy, dormers: 2, lit: activeLit, seed });
  const mu = (u0 + u1 - 0.2) / 2;
  f.cyl(m, mu, rt - 0.004, (vS + vF) / 2, 0.005, 0.2, P.steel, 6);
  f.rbox(m, mu - 0.03, (vS + vF) / 2 - 0.002, mu + 0.03, (vS + vF) / 2 + 0.002, rt + 0.13, 0.004, P.steel);
  if (on) beacon(f, mu, (vS + vF) / 2, rt + 0.2, 0.02);
  // boathouse bay on the right (open to the quay) and entry
  f.rbox(s, u1 - 0.2, vS + 0.012, u1 - 0.02, vF, py, 0.14, navy, { top: wc(rgb('#8f9aa0')) });
  roofCap(c, u1 - 0.2, vS + 0.012, u1 - 0.02, vF, py + 0.14, white, '#7a8389', 0.014, 0.01);
  f.face(s, (u1 - 0.2 + u1 - 0.02) / 2, vF, 0, 1, -0.06, 0.06, py + 0.01, py + 0.11, wc(rgb('#d9dcd6')), 0, 0.004);
  archDoor(c, (u0 + 0.02 + u1 - 0.2) / 2, vF, py + 0.02, 0.03, py + FLOOR_H * 0.9, DOOR, true);
  signStrip(c, mu - 0.1, mu + 0.1, vF, py + FLOOR_H * 1.1, 0.02, rgb('#cfe3ff'));
  blueLamp(c, mu + 0.12, vF + 0.014, py + 0.1);
  policeYard(c, vF + 0.02, py);
  if (!boarded) lampPost(f, u0 + 0.05, vS + 0.04, py, 0.09, on);
}

/** Brutalist precinct: raw concrete bunker with cantilevered upper floor, slit windows, comms mast and a raised entry. */
function buildPoliceBrutalist(lot: Lot): void {
  const c = mkC(lot, 419);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const k = hu * 2;
  const py = site(c, rgb('#b2aea3'), rgb('#85827a'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const conc = wc(rgb('#8a857b')), lt = wc(rgb('#a7a297')), dk = wc(rgb('#66635c'));
  f.rbox(s, u0 + 0.04, v0 + 0.04, u1 - 0.04, vF - 0.06, py, 0.1, conc, { top: lt });
  const top = kitBlock(c, f, u0, v0, u1, vF + 0.02, py + 0.1, 2, {
    wall: conc, trim: dk, roof: lt, bayW: 0.3 * k, winH: FLOOR_H * 0.22, wFrac: 0.7, lit: activeLit, boarded, parapet: false, clutter: false,
    bands: false, cornice: false, entrance: false, office: true,
  }, seed);
  f.rbox(s, u0 - 0.006, v0 - 0.006, u1 + 0.006, vF + 0.026, top, 0.03, conc, { top: wc(rgb('#8d8a82')) });
  roofCap(c, u0 - 0.006, v0 - 0.006, u1 + 0.006, vF + 0.026, top + 0.03, lt, '#6d6a63', 0.018, 0.014);
  // roof plant: air handlers, a cooling stack and a service hatch
  detail(f, () => {
    hvac(f, -0.22, v0 + 0.2, top + 0.0332, 0.12, 0.08, 0.045);
    hvac(f, 0.1, v0 + 0.2, top + 0.0332, 0.1, 0.07, 0.04);
    hvac(f, 0.22, (v0 + vF) / 2 + 0.05, top + 0.0332, 0.08, 0.06, 0.035);
    f.cyl(m, -0.3, top + 0.0332, (v0 + vF) / 2 + 0.1, 0.03, 0.06, P.steelDark, 8, 0.026);
  });
  // deep vertical fins and slit windows on the cantilever
  detail(f, () => {
    const n = Math.max(5, Math.round((u1 - u0) / 0.1));
    for (let i = 0; i <= n; i++) f.box(s, u0 + 0.02 + ((u1 - u0 - 0.04) * i) / n, py + 0.1, vF + 0.032, 0.014, FLOOR_H * 2, 0.026, dk);
  });
  // raised entry bridge with heavy rail wall
  f.rbox(s, -0.09, vF - 0.06, 0.09, vF + 0.07, py + 0.01, 0.04, lt, { top: lt });
  f.rbox(s, -0.1, vF + 0.07, 0.1, vF + 0.082, py + 0.0, 0.05, conc);
  paneRow(c, -0.05, 0.05, vF - 0.06, py + 0.05, py + 0.095, 2, GLASS_DEEP, COOL_LIT, 0.18, 0.004);
  signStrip(c, -0.1, 0.1, vF + 0.082, py + 0.03, 0.016, rgb('#cfe3ff'));
  // comms mast and dishes on the roof (the crown)
  f.rbox(s, u1 - 0.14, v0 + 0.06, u1 - 0.04, v0 + 0.16, top + 0.0332, 0.08, dk, { top: lt });
  f.cyl(m, u1 - 0.09, top + 0.1132, v0 + 0.11, 0.008, 0.3, P.steelDark, 6, 0.004);
  f.cyl(s, u1 - 0.09, top + 0.3032, v0 + 0.11 + 0.03, 0.03, 0.01, wc(rgb('#d8dad4')), 10, 0.012);
  if (on) beacon(f, u1 - 0.09, v0 + 0.11, top + 0.4132, 0.02);
  roofSkylight(c, -0.12, (v0 + vF) / 2, top + 0.0332, 0.14, 0.08, 0.03, dk, GLASS_DEEP, COOL_LIT, 0.17);
  // fortified portal: two blank concrete piers and a heavy lintel over the entry, with anti-ram bollards beside it
  for (const sx of [-1, 1]) f.rbox(s, sx * 0.18 - 0.022, vF + 0.05, sx * 0.18 + 0.022, vF + 0.11, py, 0.14, dk, { top: lt });
  f.rbox(s, -0.2, vF + 0.05, 0.2, vF + 0.11, py + 0.14, 0.032, conc, { top: lt });
  blueLamp(c, 0.12, vF + 0.09, py + 0.08);
  blueLamp(c, -0.12, vF + 0.09, py + 0.08);
  policeYard(c, vF + 0.09, py);
  securityBollards(c, 0.26, 0.42, vF + 0.1, py, 4, wc(rgb('#d8dad4')));
  securityBollards(c, -0.42, -0.26, vF + 0.1, py, 4, wc(rgb('#d8dad4')));
  if (!boarded) {
    planterBox(c, -0.32, vF + 0.04, py, 0.05, 0.036, lt);
    planterBox(c, 0.32, vF + 0.04, py, 0.05, 0.036, lt);
  }
}

/** Glass community police hub: open glazed corner pavilion, timber-slat upper volume, green roof and a public plaza. */
function buildPoliceHub(lot: Lot): void {
  const c = mkC(lot, 421);
  const { f, s, g, m, hu, hv, boarded, on, wc } = c;
  const py = site(c, rgb('#d4d3cb'), rgb('#9ab0a0'));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, vF = hv - MARGIN - 0.14;
  const white = wc(rgb('#f1f2ee')), timber = wc(rgb('#c4955f')), solar = wc(rgb('#3d5a80')), solarLt = wc(rgb('#6389b8')), sky = wc(rgb('#6aa6d6'));
  const glassCol = dayGlassTint(GLASS, COOL_LIT, on, 0.14);
  const gu1 = u1 - 0.22;
  // glazed ground floor with slim mullions and a central pivot door
  f.rbox(g, u0, v0 + 0.06, gu1, vF, py, FLOOR_H - 0.003, glassCol, { e: on ? 0.2 : 0 });
  for (const px of [u0 + 0.02, (u0 + gu1) / 2, gu1 - 0.02]) f.rbox(s, px - 0.01, vF - 0.02, px + 0.01, vF + 0.005, py, FLOOR_H + 0.002, white);
  detail(f, () => {
    const n = Math.max(5, Math.round((gu1 - u0) / 0.08));
    for (let i = 0; i <= n; i++) f.box(m, u0 + ((gu1 - u0) * i) / n, py, vF + 0.003, 0.005, FLOOR_H, 0.005, P.steel);
  });
  // upper volume wrapped in timber slats, cantilevered over the plaza
  const uy = py + FLOOR_H;
  f.rbox(s, u0 - 0.01, v0 + 0.06, gu1 + 0.04, vF + 0.07, uy, 0.016, white, { top: white });
  f.rbox(s, u0, v0 + 0.07, gu1 + 0.03, vF + 0.06, uy + 0.016, FLOOR_H * 1.4, timber, { top: timber });
  detail(f, () => {
    const n = Math.max(8, Math.round((gu1 - u0) / 0.035));
    for (let i = 0; i <= n; i++) f.box(s, u0 + 0.01 + ((gu1 - u0 + 0.01) * i) / n, uy + 0.016, vF + 0.064, 0.012, FLOOR_H * 1.4, 0.008, shade(timber, 0.8));
  });
  paneRow(c, u0 + 0.05, gu1 - 0.02, vF + 0.06, uy + 0.05, uy + 0.115, 6, GLASS, COOL_LIT, 0.21, 0.012);
  // green roof inside a bright parapet
  const ry = uy + 0.016 + FLOOR_H * 1.4;
  parapet(f, u0 - 0.005, v0 + 0.065, gu1 + 0.035, vF + 0.065, ry, 0.022, 0.012, white);
  f.flat(s, u0 + 0.008, v0 + 0.077, gu1 + 0.023, vF + 0.053, ry + 0.0125, solar);
  detail(f, () => {
    const nP = Math.max(4, Math.round((gu1 - u0) / 0.07));
    for (let i = 0; i < nP; i++) {
      const pa = u0 + 0.02 + ((gu1 - u0 - 0.02) * i) / nP;
      f.flat(s, pa, v0 + 0.09, pa + ((gu1 - u0 - 0.02) / nP) - 0.006, vF + 0.04, ry + 0.0145, solarLt);
    }
  });
  // sky-blue sign and a bike-patrol rack, plaza benches and trees on the right
  signStrip(c, -0.12, 0.12, vF + 0.07, ry - 0.04, 0.02, sky);
  blueLamp(c, gu1 + 0.1, vF + 0.0, py + 0.1);
  policeYard(c, vF + 0.075, py);
  if (!boarded) {
    bikeRack(c, u0 + 0.12, vF + 0.1, py);
    bench(f, gu1 + 0.12, vF - 0.04, false, py);
    f.tree(u1 - 0.08, v0 + 0.14, 1.0, rnd(lot, 14), false, py);
    f.tree(u1 - 0.08, vF - 0.1, 0.9, rnd(lot, 15), false, py);
  }
}

export const CIVIC_SERVICES_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'school_timber_schoolhouse', label: 'One-Room Timber Schoolhouse', style: 'Timber Vernacular', fn: buildSchoolTimberHouse, structure: 'school', minEra: 1, maxEra: 3 },
  { id: 'school_victorian_board', label: 'Victorian Board School', style: 'Victorian Board School', fn: buildSchoolBoardSchool, structure: 'school', minEra: 2 },
  { id: 'school_beaux_arts_high', label: 'Beaux-Arts High School', style: 'Beaux-Arts', fn: buildSchoolBeauxArtsHigh, structure: 'school', minEra: 3 },
  { id: 'school_streamline_moderne', label: 'Streamline Moderne School', style: 'Streamline Moderne', fn: buildSchoolStreamline, structure: 'school', minEra: 3 },
  { id: 'school_open_air_pavilions', label: 'Open-Air Pavilion School', style: 'Interwar Open-Air', fn: buildSchoolOpenAir, structure: 'school', minEra: 3 },
  { id: 'school_brutalist_comprehensive', label: 'Brutalist Comprehensive School', style: 'Brutalism', fn: buildSchoolBrutalist, structure: 'school', minEra: 4 },
  { id: 'school_glass_campus', label: 'Glass Campus School', style: 'Contemporary Campus', fn: buildSchoolGlassCampus, structure: 'school', minEra: 5 },
  { id: 'school_montessori_courtyard', label: 'Montessori Courtyard School', style: 'Child-Scale Modern', fn: buildSchoolMontessori, structure: 'school', minEra: 2 },
  { id: 'school_sports_college', label: 'Sports College with Gymnasium', style: 'Municipal Collegiate', fn: buildSchoolSportsCollege, structure: 'school', minEra: 3 },
  { id: 'hospital_medieval_hospice', label: 'Medieval Hospice Cloister', style: 'Medieval Monastic', fn: buildHospitalHospice, structure: 'hospital', minEra: 1, maxEra: 3 },
  { id: 'hospital_nightingale_wards', label: 'Nightingale Pavilion Hospital', style: 'Victorian Pavilion Plan', fn: buildHospitalNightingale, structure: 'hospital', minEra: 2 },
  { id: 'hospital_beaux_arts_dome', label: 'Beaux-Arts Domed Hospital', style: 'Beaux-Arts', fn: buildHospitalBeauxDome, structure: 'hospital', minEra: 2 },
  { id: 'hospital_deco_setback_tower', label: 'Art Deco Setback Tower Hospital', style: 'Art Deco', fn: buildHospitalDecoTower, structure: 'hospital', minEra: 3 },
  { id: 'hospital_modernist_sanatorium', label: 'Modernist Balcony Sanatorium', style: 'International Style', fn: buildHospitalModernSan, structure: 'hospital', minEra: 3 },
  { id: 'hospital_childrens_colour', label: "Children's Hospital in Primary Colours", style: 'Playful Modern', fn: buildHospitalChildrens, structure: 'hospital', minEra: 3 },
  { id: 'hospital_brutalist_teaching', label: 'Brutalist Teaching Hospital', style: 'Brutalism', fn: buildHospitalBrutalist, structure: 'hospital', minEra: 4 },
  { id: 'hospital_field_modular', label: 'Modular Field Hospital', style: 'Disaster Relief Modular', fn: buildHospitalField, structure: 'hospital', minEra: 4 },
  { id: 'hospital_glass_atrium_helipad', label: 'Glass Atrium Hospital with Helipad', style: 'Contemporary Glass', fn: buildHospitalAtrium, structure: 'hospital', minEra: 5 },
  { id: 'fire_timber_hose_house', label: 'Timber Hose House with Tower', style: 'Timber Vernacular', fn: buildFireTimberHose, structure: 'fire_station', minEra: 1, maxEra: 3 },
  { id: 'fire_italianate_engine_house', label: 'Italianate Cream-Brick Engine House', style: 'Italianate', fn: buildFireItalianate, structure: 'fire_station', minEra: 2 },
  { id: 'fire_spanish_revival', label: 'Spanish Revival Firehouse', style: 'Spanish Revival', fn: buildFireSpanish, structure: 'fire_station', minEra: 3 },
  { id: 'fire_art_moderne', label: 'Art Moderne Fire Station', style: 'Art Moderne', fn: buildFireModerne, structure: 'fire_station', minEra: 3 },
  { id: 'fire_googie_butterfly', label: 'Googie Butterfly-Roof Station', style: 'Googie', fn: buildFireGoogie, structure: 'fire_station', minEra: 4 },
  { id: 'fire_brutalist_station', label: 'Brutalist Cantilever Fire Station', style: 'Brutalism', fn: buildFireBrutalist, structure: 'fire_station', minEra: 4 },
  { id: 'fire_green_roof_station', label: 'Green-Roof Fire Station', style: 'Sustainable Civic', fn: buildFireGreen, structure: 'fire_station', minEra: 5 },
  { id: 'fire_airport_crash', label: 'Airport Crash and Rescue Station', style: 'Airfield Utilitarian', fn: buildFireAirport, structure: 'fire_station', minEra: 5 },
  { id: 'police_watch_house', label: 'Lantern Watch-House', style: 'Georgian Vernacular', fn: buildPoliceWatchHouse, structure: 'police_station', minEra: 1, maxEra: 3 },
  { id: 'police_gendarmerie_court', label: 'Gendarmerie Courtyard Barracks', style: 'French Second Empire', fn: buildPoliceGendarmerie, structure: 'police_station', minEra: 2 },
  { id: 'police_victorian_blue_lamp', label: 'Victorian Blue-Lamp Station', style: 'Victorian Brick', fn: buildPoliceVictorian, structure: 'police_station', minEra: 2 },
  { id: 'police_mounted_stable', label: 'Mounted Police Stable Station', style: 'Brick Stable Vernacular', fn: buildPoliceMounted, structure: 'police_station', minEra: 2 },
  { id: 'police_streamline_hq', label: 'Streamline Moderne Police HQ', style: 'Streamline Moderne', fn: buildPoliceStreamline, structure: 'police_station', minEra: 3 },
  { id: 'police_fortress_hq', label: 'Fortress-Style Police Headquarters', style: 'Romanesque Armory', fn: buildPoliceFortress, structure: 'police_station', minEra: 3 },
  { id: 'police_harbour_pier', label: 'Harbour Police Pier Station', style: 'Waterfront Maritime', fn: buildPoliceHarbour, structure: 'police_station', minEra: 3 },
  { id: 'police_brutalist_precinct', label: 'Brutalist Precinct Bunker', style: 'Brutalism', fn: buildPoliceBrutalist, structure: 'police_station', minEra: 4 },
  { id: 'police_glass_community_hub', label: 'Glass Community Police Hub', style: 'Contemporary Community', fn: buildPoliceHub, structure: 'police_station', minEra: 5 },
];
