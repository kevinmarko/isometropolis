/**
 * AD5 round 7: more workshop and factory designs, and warehouses for the early eras. Lives in its own file so
 * industrial.ts keeps its base builders and industrialVariants.ts its round-5 designs. The registry asks
 * pickWorkshopVariant() only for lots its own districtVariant() leaves on the base design.
 *
 *  workshop  → potter's yard (era 1–3): cottage, beehive kiln with a fire mouth, wheel shelter, drying shelves
 *            → dyer's yard (era 1–3): dye house, row of dye vats, boiling copper, cloth on drying racks
 *            → railway-arch workshop (era 3–5): brick viaduct whose arches are infilled as workshops
 *            → machine shop (era 4–5): portal-frame shed with roller doors, car lift and pole sign
 *            → fabricator pod (era 5): domed drum pods linked by a tube, drone pad with a lit ring
 *  factory   → tannery (era 1–2): tanning pits, open drying shed with hides, bark stack and edge-runner mill
 *            → kiln works (era 1–2): communal throwing house and a row of tall bottle kilns
 *            → fullery (era 2): Roman fullonica, rinse basins, treading stalls under a portico, cloth lines
 *            → Art Deco factory (era 4): white office front, faience bands, lit entrance pylon, shed behind
 *            → astral foundry (era 5): marble halls with gold conduits, a dark obelisk, halo ring and an orb
 *            → green arcology factory (era 5, not old town): stepped planted terraces, louvres, wind turbines
 *  warehouse → staddle storehouse (era 1–2): boarded stores raised on mushroom stones, thatched hip roofs
 *            → horreum (era 2): Roman granary-warehouse round a courtyard on a podium, pedimented gate
 *
 * Merged vertex-coloured geometry only; fine props go through detail(); nothing is emissive when lot.lit is 0 or
 * the lot is abandoned / damaged; lights that must stay on (kiln fires, lanterns, signs) use e >= 0.9.
 * Every lot.r() salt in this file is in 421–429.
 */
import type { StructureType } from '../../types.ts';
import type { GeoBatch } from '../geoKit.ts';
import type { VisualDistrict } from './districtStyle.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  SIDE_N,
  WIN_DAY,
  awning,
  car,
  cargoCrates,
  cornice,
  detail,
  fence,
  hash01,
  mix,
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
import {
  propGasRack,
  propPallet,
  propSkip,
  propStock,
  propVent,
  wallDoor,
  wallDownpipe,
  wallPipe,
  wallRef,
  wallVent,
  wallWindow,
  wallWindows,
  yardBed,
  yardDress,
  yardPaint,
  yardShrub,
} from './industrial.ts';
import { archFace } from './heroKit.ts';
import { stratifiedPick } from './spatialVariety.ts';
import { latticeXY } from './designSeed.ts';

type LotBuilder = (lot: Lot) => void;

interface Ctx {
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
  /** Extra deterministic rolls for one lot, all derived from salt 429. */
  rr: (k: number) => number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const base = Math.floor(lot.r(429) * 1e6);
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 37,
    rr: (n: number): number => hash01(base, n, 429),
  };
}

/** A light that must stay on at night (e = 1). Only on powered lots and never inside detail(), so it reads far away. */
function glow(f: Frame, u: number, y: number, v: number, su: number, sy: number, sv: number, col: RGB, lit: number): void {
  if (lit > 0) f.box(f.b.e, u, y, v, su, sy, sv, col, { e: 1 });
}

/** Lantern on a post: the post is near-only, the lamp is not (it is the lot's must-stay-on light). */
function lantern(f: Frame, u: number, v: number, y: number, h: number, lit: number): void {
  detail(f, () => f.box(f.b.m, u, y, v, 0.008, h, 0.008, P.timber));
  if (lit > 0) f.box(f.b.e, u, y + h, v, 0.018, 0.022, 0.018, rgb('#ffd98a'), { e: 1 });
  else f.box(f.b.s, u, y + h, v, 0.018, 0.022, 0.018, rgb('#5a524a'));
}

const EARTH = rgb('#b39a76');
const FIRE = rgb('#ff9a3c');
const WATTLE = ['#d9c7a4', '#cfb894', '#e0d0b0'].map(rgb);
const CLAY: RGB[] = ['#b5643f', '#a95a3a', '#c07650', '#9e5638'].map(rgb);

/** Small panes on one face (no lit floors logic): warm glow at e 0.6 when powered. */
function smallWindows(f: Frame, cu: number, cv: number, side: number, ts: number[], y: number, w: number, h: number, lit: number, seed: number): void {
  const [nu, nv] = SIDE_N[side];
  ts.forEach((t, i) => {
    const on = lit > 0 && hash01(seed, i, 421) < 0.6;
    f.face(on ? f.b.e : f.b.s, cu, cv, nu, nv, t - w / 2, t + w / 2, y, y + h, on ? rgb('#ffd890') : WIN_DAY, on ? 0.6 : 0, 0.004);
  });
}

/** Cheap smoke / steam: n low-poly puffs drifting up and downwind (the industrial plume is 144 verts a puff). */
function puff(f: Frame, u: number, y: number, v: number, r: number, tint: RGB, n = 1): void {
  for (let i = 0; i < n; i++) {
    const rr = r * (1 + i * 0.4);
    f.ellipsoid(f.b.s, u + i * r * 1.1, y + rr * 0.8 + i * r * 1.6, v + i * r * 0.5, rr, rr * 0.78, rr, shade(tint, 1 - i * 0.06), 6, 3);
  }
}

/** Two back-to-back vertical quads (a hanging cloth or hide seen from either side), facing ±v. */
function sheet(f: Frame, u: number, v: number, w: number, y0: number, y1: number, col: RGB): void {
  f.face(f.b.s, u, v + 0.0012, 0, 1, -w / 2, w / 2, y0, y1, col);
  f.face(f.b.s, u, v - 0.0012, 0, -1, -w / 2, w / 2, y0, y1, shade(col, 0.9));
}

/* ------------------------------------------------------------------------------------------ */
/* Potter's yard (workshop, era 1–3)                                                           */
/* ------------------------------------------------------------------------------------------ */
/**
 * Potter's yard: a low cottage workshop with a lean-to wheel shelter, a round beehive kiln on a stone ring with
 * a glowing fire mouth and a smoke vent, shelves of drying pots and big storage jars by the gate.
 */
export function buildPottersYard(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 79);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? EARTH : rgb('#b9a07c')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;

  // cottage workshop at the back left
  // the cottage grows with the lot (wider on wide lots, deeper on deep ones) so big yards do not look empty
  const u0 = -hu + 0.07, u1 = u0 + Math.min(0.7, hu * 0.9), v0 = -hv + 0.08, v1 = v0 + 0.28 + (hv - 0.5) * 0.45;
  const wall = wc(tintCol(lot, era <= 1 ? pick(WATTLE, rr(1)) : P.stucco[1], 426, 0.8));
  const H = FLOOR_H * 0.95;
  f.rbox(s, u0, v0, u1, v1, y0, H, wall);
  f.face(s, (u0 + u1) / 2, v1, 0, 1, -0.03, 0.03, y0, y0 + 0.08, wc(P.door), 0, 0.004);
  smallWindows(f, (u0 + u1) / 2, v1, 0, [-(u1 - u0) / 2 + 0.06, (u1 - u0) / 2 - 0.06], y0 + 0.035, 0.04, 0.035, lit, seed);
  const roofCol = wc(era <= 1 ? P.thatch : P.terracotta);
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, era <= 1 ? 0.11 : 0.09, roofCol, { kind: era <= 1 ? 'hip' : 'gable', ridgeU: true, overhang: 0.026, gableWall: wall });

  // lean-to wheel shelter on the front of the cottage (sloped roof, both faces drawn)
  const lu0 = u0 + 0.03, lu1 = u1 - 0.03, lv1 = v1 + 0.13, yHi = y0 + H * 0.85, yLo = y0 + 0.075;
  const shelter = shade(roofCol, 0.92);
  f.quad(s, [lu0, yHi, v1], [lu0, yLo, lv1], [lu1, yLo, lv1], [lu1, yHi, v1], shelter);
  f.quad(s, [lu0, yHi - 0.004, v1], [lu1, yHi - 0.004, v1], [lu1, yLo - 0.004, lv1], [lu0, yLo - 0.004, lv1], shade(shelter, 0.7));
  const wu = (lu0 + lu1) / 2, wv = v1 + 0.07;
  f.cyl(m, wu, y0, wv, 0.02, 0.022, wc(P.wood), 6);
  detail(f, () => {
    for (const pu of [lu0 + 0.008, lu1 - 0.008]) f.box(m, pu, y0, lv1 - 0.006, 0.008, yLo - y0 - 0.004, 0.008, P.timber);
    f.cyl(s, wu, y0 + 0.022, wv, 0.011, 0.014, pick(CLAY, rr(2)), 5, 0.008);
  });

  // beehive kiln at the back right: stone ring, clay dome, vent, fire mouth facing the yard
  const R = Math.min(0.13, (hu - u1 - 0.1) / 2 + 0.02);
  const ku = (u1 + hu) / 2 + 0.01, kv = -hv + 0.1 + R;
  const clay = wc(tintCol(lot, pick(CLAY, rr(3)), 426));
  const stone = wc(P.limestone[3]);
  f.cyl(s, ku, y0, kv, R + 0.012, 0.02, stone, 8);
  f.dome(s, ku, y0 + 0.02, kv, R, clay, 8, 3, 1.15);
  f.cyl(s, ku, y0 + 0.02 + R * 1.15 - 0.012, kv, 0.022, 0.03, shade(clay, 0.75), 6);
  f.box(s, ku, y0 + 0.02, kv + R - 0.012, 0.05, 0.048, 0.04, shade(stone, 0.8));
  glow(f, ku, y0 + 0.026, kv + R + 0.01, 0.028, 0.026, 0.006, FIRE, lit);
  if (!boarded) puff(f, ku, y0 + 0.05 + R * 1.15, kv, 0.03, rgb('#cfcac2'), 2);
  // firewood stack beside the kiln
  f.box(s, ku - R - 0.045, y0, kv + 0.01, 0.05, 0.045, 0.11, wc(P.wood), { top: wc(P.woodLight) });

  // drying shelves of green pots (near-only) and big storage jars by the gate
  const su = Math.max(u1 + 0.1, 0.12), sv = hv - 0.2;
  f.box(s, su, y0 + 0.028, sv, 0.2, 0.006, 0.03, wc(P.woodLight));
  detail(f, () => {
    for (const du of [-0.09, 0.09]) f.box(m, su + du, y0, sv, 0.006, 0.028, 0.026, P.timber);
    for (let i = 0; i < 3; i++) f.cyl(s, su - 0.05 + i * 0.05, y0 + 0.034, sv, 0.011, 0.02, shade(clay, 1.12), 5, 0.008);
  });
  if (!boarded) {
    for (let i = 0; i < 3; i++) {
      const ju = -hu + 0.1 + i * 0.05, jv = hv - 0.09 - (i % 2) * 0.03;
      f.ellipsoid(s, ju, y0 + 0.026, jv, 0.02, 0.026, 0.02, shade(clay, 0.92 + i * 0.05), 6, 3);
    }
  }
  // clay pit
  pad(f, u0 + 0.02, v1 + 0.16, u0 + 0.13, v1 + 0.24, wc(rgb('#8f6a4c')), y0, 0.004);
}

/* ------------------------------------------------------------------------------------------ */
/* Dyer's yard (workshop, era 1–3)                                                             */
/* ------------------------------------------------------------------------------------------ */
const DYES: RGB[] = ['#3c4f7c', '#a63c30', '#c9a43a', '#4f6b3a', '#6e3d5c'].map(rgb);
const CLOTH: RGB[] = ['#3c4f7c', '#b8463a', '#d8b54a', '#5f7d48', '#7a4868', '#e8dcc4'].map(rgb);

/**
 * Dyer's yard: a long dye house with wide doors along the back, a row of wooden dye vats in indigo, madder, weld
 * and green, a copper boiling on a fired hearth, and racks of freshly dyed cloth hung out to dry.
 */
export function buildDyersYard(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 83);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? EARTH : rgb('#a9987c')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.07, v1 = v0 + 0.22 + (hv - 0.5) * 0.45;
  const wall = wc(tintCol(lot, era <= 1 ? pick(WATTLE, rr(1)) : era === 2 ? P.stucco[2] : P.limestone[1], 426, 0.8));
  const timber = wc(P.timber);
  const H = FLOOR_H * 1.15;
  f.rbox(s, u0, v0, u1, v1, y0, H, wall);
  // timber-framed corner posts and a rail at mid height (proud of the wall, clear of rbox top at y0 + H)
  for (const pu of [u0 + 0.01, u1 - 0.01]) f.box(s, pu, y0, v1 + 0.005, 0.016, H - 0.002, 0.006, timber);
  f.face(s, 0, v1, 0, 1, u0 + 0.02, u1 - 0.02, y0 + H * 0.62, y0 + H * 0.62 + 0.008, timber, 0, 0.003);
  const doors = Math.max(2, Math.round((u1 - u0) / 0.3));
  const dw = (u1 - u0) / doors;
  for (let i = 0; i < doors; i++) {
    const cu = u0 + (i + 0.5) * dw;
    f.face(s, cu, v1, 0, 1, -0.04, 0.04, y0, y0 + 0.062, rgb('#2e2824'), 0, 0.005);
  }
  smallWindows(f, (u0 + u1) / 2, v0, 2, [-(u1 - u0) / 4, (u1 - u0) / 4], y0 + 0.04, 0.04, 0.03, lit, seed);
  const roofCol = wc(era <= 1 ? P.thatch : era === 2 ? P.terracotta : pick([P.terracottaDark, P.slate], rr(2)));
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, 0.095, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.024, gableWall: wall, trim: timber });

  // dye vats along the front of the dye house: wooden tubs whose caps are the dye liquor
  const vv = v1 + 0.1;
  const nV = Math.max(3, Math.min(4, Math.floor((u1 - u0 - 0.2) / 0.11)));
  const off = Math.floor(rr(3) * DYES.length);
  for (let i = 0; i < nV; i++) {
    const cu = u0 + 0.06 + (i * (u1 - u0 - 0.26)) / Math.max(1, nV - 1);
    f.cyl(s, cu, y0, vv, 0.038, 0.036, wc(P.wood), 7, 0.038, DYES[(off + i) % DYES.length]);
  }
  // boiling copper on a fired hearth at the end of the vat row (the fire stays lit at night)
  const hu0 = u1 - 0.09, hvv = vv;
  f.box(s, hu0, y0, hvv, 0.08, 0.03, 0.07, wc(P.limestone[3]), { top: shade(P.limestone[3], 0.8) });
  f.cyl(m, hu0, y0 + 0.03, hvv, 0.03, 0.03, wc(P.copper), 6, 0.032, DYES[(off + 1) % DYES.length]);
  glow(f, hu0, y0 + 0.006, hvv + 0.037, 0.04, 0.018, 0.006, FIRE, lit);
  if (!boarded) puff(f, hu0, y0 + 0.07, hvv, 0.022, rgb('#e6e3dc'));

  // drying racks with cloth (cloth is core: it is the look of the yard; posts are near-only)
  const racks = 2;
  const rackLen = Math.min(0.62, 2 * hu - 0.26);
  for (let k = 0; k < racks; k++) {
    const rv = vv + 0.11 + k * ((hv - 0.08 - (vv + 0.11)) / Math.max(1, racks - 1));
    const rc = -0.02 + (k % 2) * 0.04;
    f.box(s, rc, y0 + 0.125, rv, rackLen, 0.006, 0.006, timber);
    detail(f, () => {
      for (const du of [-rackLen / 2 + 0.004, rackLen / 2 - 0.004]) f.box(m, rc + du, y0, rv, 0.007, 0.125, 0.007, P.timber);
    });
    if (boarded) continue;
    const n = Math.max(3, Math.floor(rackLen / 0.07));
    for (let i = 0; i < n; i++) {
      const cu = rc - rackLen / 2 + 0.04 + (i * (rackLen - 0.08)) / Math.max(1, n - 1);
      const len = 0.06 + rr(10 + k * 8 + i) * 0.03;
      sheet(f, cu, rv, 0.046, y0 + 0.125 - len, y0 + 0.124, wc(pick(CLOTH, rr(40 + k * 8 + i))));
    }
  }
  if (!boarded) cargoCrates(f, -hu + 0.1, hv - 0.06, y0, seed, { count: 2, scale: 0.6, barrels: true });
}

/* ------------------------------------------------------------------------------------------ */
/* Railway-arch workshop (workshop, era 3–5)                                                   */
/* ------------------------------------------------------------------------------------------ */
const ARCH_BRICK: RGB[] = ['#8e4a36', '#9c5238', '#7d4434', '#a86446'].map(rgb);
const INFILL: RGB[] = ['#2f5d45', '#7a2a2a', '#273a5c', '#c99a2e', '#2f7d7d', '#26282b'].map(rgb);

/**
 * Railway-arch workshops: a brick viaduct crosses the back of the lot and each arch is infilled with a painted
 * timber front (door, fanlight and side windows) for a small trade. Pilasters carry lanterns that stay lit, a
 * stone string course marks the deck, and rails run along the top between parapets.
 */
export function buildArchWorkshop(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 87);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 3 ? rgb('#a6987f') : rgb('#646a72')), 0, 0.008);
  // the open forecourt: marked bays by day and one planted bed along the street
  for (let i = 0; i < 3; i++) yardPaint(f, -0.02 + i * 0.13, hv - 0.24, -0.006 + i * 0.13, hv - 0.11, 0.008, wc(rgb('#e8e2cf')));
  yardBed(lot, -hu + 0.05, hv - 0.11, -hu + 0.21, hv - 0.04, 0.008, 2, 931);
  const y0 = 0.008;
  // on deep lots the viaduct moves toward the middle and its arches open onto a back yard too
  const vc = -0.26 + (hv - 0.5) * 0.25;
  const u0 = -hu + 0.025, u1 = hu - 0.025, v0 = vc - 0.15, v1 = vc + 0.15;
  const twoSided = v0 + hv > 0.45;
  const brick = wc(tintCol(lot, pick(ARCH_BRICK, rr(1)), 426, 0.9));
  const stone = wc(P.limestone[2]);
  const H = 0.27;
  f.rbox(s, u0, v0, u1, v1, y0, H, brick, { top: wc(rgb('#8a857c')) });
  // parapets, string course, rails on the deck
  f.rbox(s, u0, v0, u1, v0 + 0.014, y0 + H, 0.034, shade(brick, 0.92));
  f.rbox(s, u0, v1 - 0.014, u1, v1, y0 + H, 0.034, shade(brick, 0.92));
  f.rbox(s, u0, v1, u1, v1 + 0.018, y0 + H * 0.86, 0.016, stone);
  detail(f, () => {
    for (const dv of [-0.022, 0.022]) f.box(m, 0, y0 + H, (v0 + v1) / 2 + dv, u1 - u0, 0.005, 0.005, P.steel);
    f.rbox(s, u0, v0 - 0.003, u1, v0 + 0.017, y0 + H + 0.034, 0.006, stone);
    f.rbox(s, u0, v1 - 0.017, u1, v1 + 0.003, y0 + H + 0.034, 0.006, stone);
  });

  const n = Math.max(2, Math.round((u1 - u0) / 0.45));
  const bw = (u1 - u0) / n;
  const hw = bw / 2 - 0.03;
  const yA = y0 + H * 0.8;
  const glass = WIN_DAY;
  // one infilled arch front: voussoir ring, painted infill, door, fanlight, side windows (sg = +1 front, -1 back)
  const arch = (i: number, sg: number): void => {
    const tc = sg * (u0 + (i + 0.5) * bw);
    const cv = sg > 0 ? v1 : v0;
    archFace(f, s, 0, cv, 0, sg, tc, hw, y0, yA, shade(brick, 0.72), 0, 0.003, 6);
    const infill = boarded ? wc(rgb('#5a5048')) : wc(pick(INFILL, rr(2 + i + (sg < 0 ? n : 0))));
    archFace(f, s, 0, cv, 0, sg, tc, hw - 0.012, y0, yA - 0.012, infill, 0, 0.006, 6);
    f.face(s, 0, cv, 0, sg, tc - 0.035, tc + 0.035, y0, y0 + 0.09, boarded ? wc(P.timber) : wc(shade(P.steel, 1.1)), 0, 0.009);
    const fanOn = lit > 0 && hash01(seed + (sg < 0 ? 7 : 0), i, 422) < 0.7;
    archFace(f, fanOn ? f.b.e : s, 0, cv, 0, sg, tc, hw * 0.6, y0 + 0.11, yA - 0.028, fanOn ? rgb('#ffd890') : glass, fanOn ? 0.6 : 0, 0.009, 5);
    for (const k of sg > 0 ? [-1, 1] : []) {
      const t = tc + k * (hw * 0.72);
      f.face(fanOn ? f.b.e : s, 0, cv, 0, sg, t - 0.016, t + 0.016, y0 + 0.035, y0 + 0.08, fanOn ? rgb('#ffd890') : glass, fanOn ? 0.6 : 0, 0.009);
    }
  };
  for (let i = 0; i < n; i++) {
    const tc = u0 + (i + 0.5) * bw;
    arch(i, 1);
    // the back of the viaduct: infilled too on deep lots, else blind arches only
    if (twoSided) arch(i, -1);
    else archFace(f, s, 0, v0, 0, -1, -tc, hw, y0, yA, shade(brick, 0.7), 0, 0.003, 5);
    // yard props in front of every other arch (and behind the others on deep lots)
    if (!boarded && i % 2 === 0) {
      if (era >= 4 && rr(10 + i) < 0.5) car(f, tc, v1 + 0.12, false, wc(pick(P.cars, rr(20 + i))), y0);
      else cargoCrates(f, tc + 0.05, v1 + 0.08, y0, seed + i, { count: 2, scale: 0.6, barrels: era <= 3 });
    } else if (!boarded && twoSided) cargoCrates(f, tc - 0.05, v0 - 0.08, y0, seed + i, { count: 2, scale: 0.65 });
  }
  // pilasters between the arches, each with a lantern under the string course
  for (let i = 1; i < n; i++) {
    const pu = u0 + i * bw;
    f.box(s, pu, y0, v1 + 0.008, 0.03, H * 0.84, 0.016, shade(brick, 1.06));
    glow(f, pu, y0 + 0.15, v1 + 0.02, 0.014, 0.02, 0.008, rgb('#ffe3a3'), lit);
  }
  // workbench and a sign board over the first arch (near-only)
  detail(f, () => {
    f.box(s, u0 + bw / 2, y0 + 0.03, hv - 0.08, 0.1, 0.008, 0.035, P.woodLight);
    f.face(s, 0, v1, 0, 1, u0 + bw * 0.5 - 0.06, u0 + bw * 0.5 + 0.06, yA + 0.002, yA + 0.014, P.white, 0, 0.012);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Machine shop / garage (workshop, era 4–5)                                                   */
/* ------------------------------------------------------------------------------------------ */
const SHOP_CLAD: RGB[] = ['#c9b23a', '#2f5f9c', '#b8442f', '#e0ddd5', '#3d8a52', '#8d969c'].map(rgb);

/**
 * Machine shop: a portal-frame shed with its gable end to the street, two roller doors under a name band, a
 * side office with a window strip, a car raised on a two-post lift in the forecourt, a tyre stack and a pole
 * sign whose panel stays lit at night.
 */
export function buildMachineShop(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 91);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#626870')), 0, 0.008);
  yardPaint(f, -hu + 0.08, hv - 0.21, hu - 0.24, hv - 0.195, 0.008, wc(rgb('#e8bf35')));
  for (let i = 0; i < 3; i++) yardPaint(f, -0.05 + i * 0.1, hv - 0.17, -0.036 + i * 0.1, hv - 0.04, 0.008, wc(rgb('#e8e2cf')));
  yardBed(lot, -hu + 0.05, -hv + 0.3, -hu + 0.11, hv - 0.2, 0.008, 1, 932);
  const y0 = 0.008;
  const u0 = -hu + 0.06, u1 = hu - 0.2, v0 = -hv + 0.07, v1 = hv - 0.24;
  const clad = wc(pick(SHOP_CLAD, rr(1)));
  const accent = pick(SHOP_CLAD, rr(2));
  const H = FLOOR_H * 1.45;
  f.rbox(s, u0, v0, u1, v1, y0, H, clad);
  f.face(s, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2, (u1 - u0) / 2, y0, y0 + 0.022, wc(P.concrete[3]), 0, 0.003);
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, 0.05, wc(P.steelDark), { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: clad, trim: shade(clad, 0.8) });
  // roller doors and a name band on the gable end
  const doors = Math.max(1, Math.min(3, Math.floor((u1 - u0) / 0.2)));
  const dw = (u1 - u0) / doors;
  for (let i = 0; i < doors; i++) {
    const cu = u0 + (i + 0.5) * dw;
    f.face(s, cu, v1, 0, 1, -dw * 0.38, dw * 0.38, y0, y0 + 0.11, boarded ? wc(P.steelDark) : wc(shade(P.steel, 1.15)), 0, 0.005);
    detail(f, () => {
      for (const yy of [0.025, 0.05, 0.075]) f.face(s, cu, v1, 0, 1, -dw * 0.38, dw * 0.38, y0 + yy, y0 + yy + 0.003, P.steel, 0, 0.007);
    });
  }
  f.face(s, (u0 + u1) / 2, v1, 0, 1, -(u1 - u0) / 2 + 0.02, (u1 - u0) / 2 - 0.02, y0 + 0.122, y0 + 0.142, wc(accent), 0, 0.005);
  detail(f, () => {
    // flanks and back: high windows, a side door, downpipes, an air line and ridge vents; offcuts out the back
    const trim = wc(P.concrete[0]), iron = wc(P.steelDark);
    for (const d of [2, 3]) {
      const wall = wallRef(u0, v0, u1, v1, d);
      wallWindows(f, wall, 3, y0 + H * 0.66, 0.05, 0.038, trim, 0.03);
      for (const t of [-wall.w / 2 + 0.012, wall.w / 2 - 0.012]) wallDownpipe(f, wall, t, y0, y0 + H, iron);
    }
    const west = wallRef(u0, v0, u1, v1, 3), back = wallRef(u0, v0, u1, v1, 2);
    wallDoor(f, west, west.w * 0.22, y0, 0.082, wc(accent), trim, iron);
    wallPipe(f, west, -west.w * 0.34, west.w * 0.06, y0 + 0.07, wc(P.copperDark));
    wallDoor(f, back, -back.w * 0.24, y0, 0.082, wc(P.door), trim);
    wallVent(f, back, back.w * 0.2, y0 + 0.04, 0.05, 0.036, trim);
    for (const k of [0.3, 0.7]) propVent(f, (u0 + u1) / 2, v0 + (v1 - v0) * k, y0 + H + 0.047, wc(P.steel));
    if (!boarded) {
      propStock(f, u1 - 0.1, -hv + 0.044, y0, 0.16, wc(P.steel));
      propSkip(f, u0 + 0.09, -hv + 0.044, y0, wc(accent), wc(P.hvac));
      propGasRack(f, hu - 0.12, v1 - 0.26, y0, wc(P.red), wc(P.hvac));
      propPallet(f, hu - 0.1, v1 - 0.33, y0, wc(P.woodLight), 2);
    }
  });
  // office on the +u side: flat-roofed, glazed strip
  const ou0 = u1, ou1 = hu - 0.06, ov0 = v1 - 0.22, ov1 = v1;
  const oH = FLOOR_H * 1.0;
  f.rbox(s, ou0, ov0, ou1, ov1, y0, oH, wc(P.modern[1]), { top: wc(P.flatRoof[0]) });
  parapet(f, ou0, ov0, ou1, ov1, y0 + oH, 0.012, 0.008, wc(P.modern[2]));
  windowRows(f, ou0, ov0, ou1, ov1, 0, [y0 + 0.03], seed, { bays: 2, wFrac: 0.8, winH: 0.05, lit, office: true, noFloors: true });
  windowRows(f, ou0, ov0, ou1, ov1, 1, [y0 + 0.03], seed + 1, { bays: 3, wFrac: 0.8, winH: 0.05, lit, office: true, noFloors: true });

  // forecourt: two-post lift with a car, tyre stack, pole sign
  const lu = (u0 + u1) / 2 - 0.05, lv = hv - 0.12;
  for (const du of [-0.045, 0.045]) f.box(m, lu + du, y0, lv, 0.012, 0.09, 0.012, wc(accent));
  if (!boarded) {
    car(f, lu, lv, true, wc(pick(P.cars, rr(3))), y0 + 0.056);
    detail(f, () => {
      for (let k = 0; k < 4; k++) f.cyl(m, u0 + 0.05, y0 + k * 0.012, hv - 0.07, 0.017, 0.011, rgb('#222326'), 8);
    });
  }
  const pu = hu - 0.08, pv = hv - 0.06;
  f.box(m, pu, y0, pv, 0.01, 0.15, 0.01, P.steelDark);
  const signCol = mix(accent, P.white, 0.35);
  if (lit > 0) f.box(f.b.e, pu, y0 + 0.15, pv, 0.08, 0.04, 0.012, signCol, { e: 0.95 });
  else f.box(s, pu, y0 + 0.15, pv, 0.08, 0.04, 0.012, wc(shade(accent, 0.85)));
}

/* ------------------------------------------------------------------------------------------ */
/* Fabricator pod (workshop, era 5)                                                            */
/* ------------------------------------------------------------------------------------------ */
const POD_GLASS = rgb('#9aa8a2');

/**
 * Astral-age fabricator: two marble drum pods with gold cornices and low glazed domes, linked by a tube, ringed
 * by planting, and a drone landing pad on a mast whose ring lights stay on at night.
 */
export function buildFabricatorPod(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 97);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8ba865')), 0, 0.008);
  // pale stone walks across the lawn to the pods and the drone mast
  yardPaint(f, -hu + 0.06, hv - 0.13, hu - 0.06, hv - 0.05, 0.008, wc(P.marble[1]));
  const y0 = 0.008;
  const marble = wc(pick(P.marble, rr(1)));
  const gold = wc(P.gold);
  const R = Math.min(0.2, hu * 0.42, hv * 0.4);
  const pu = -hu * 0.18, pv = -hv * 0.15;
  const R2 = R * 0.6, pu2 = pu + R + R2 + 0.06, pv2 = pv + 0.06;
  const dome = boarded ? rgb('#3a4046') : POD_GLASS;
  for (const [cu, cv, rad, h] of [[pu, pv, R, 0.09], [pu2, pv2, R2, 0.07]] as [number, number, number, number][]) {
    f.cyl(s, cu, y0, cv, rad + 0.05, 0.012, wc(pick(P.greenRoof, rr(2))), 12);
    f.cyl(s, cu, y0, cv, rad + 0.018, 0.022, wc(P.limestone[0]), 12);
    f.cyl(s, cu, y0 + 0.022, cv, rad, h, marble, 12);
    const on = lit > 0;
    f.cyl(on ? f.b.e : f.b.g, cu, y0 + 0.022 + h * 0.35, cv, rad + 0.003, h * 0.35, on ? rgb('#ffe7b0') : POD_GLASS, 12, rad + 0.003, undefined, on ? 0.55 : 0);
    f.cyl(s, cu, y0 + 0.022 + h, cv, rad + 0.008, 0.01, gold, 12);
    f.dome(f.b.g, cu, y0 + 0.032 + h, cv, rad * 0.9, dome, 12, 3, 0.55);
    detail(f, () => f.cyl(s, cu, y0 + 0.032 + h + rad * 0.48, cv, 0.014, 0.02, gold, 6));
  }
  // link tube between the pods
  f.hcylU(s, pu + R * 0.9, pu2 - R2 * 0.9, pv + 0.035, y0 + 0.06, 0.022, marble, 8, false);

  // drone pad on a mast at the front corner; its ring lights stay lit
  const du = hu - 0.12, dv = hv - 0.12;
  f.cyl(m, du, y0, dv, 0.012, 0.2, wc(P.steel), 6);
  f.cyl(s, du, y0 + 0.2, dv, 0.07, 0.008, marble, 12);
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2;
    glow(f, du + Math.cos(a) * 0.058, y0 + 0.208, dv + Math.sin(a) * 0.058, 0.012, 0.004, 0.012, rgb('#fff1c9'), lit);
  }
  if (!boarded) {
    detail(f, () => {
      f.box(m, du, y0 + 0.208, dv, 0.03, 0.01, 0.03, P.steelDark);
      for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.cyl(m, du + a * 0.022, y0 + 0.221, dv + b * 0.022, 0.012, 0.002, P.steel, 6);
    });
    // cargo pods on the forecourt
    for (let i = 0; i < 2; i++) f.box(s, -hu + 0.12 + i * 0.07, y0, hv - 0.08, 0.05, 0.035, 0.05, wc(i ? gold : P.modern[0]), { top: shade(marble, 0.95) });
    cargoCrates(f, pu2, hv - 0.1, y0, seed, { count: 2, scale: 0.55 });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Tannery (factory, era 1–2)                                                                  */
/* ------------------------------------------------------------------------------------------ */
const LIQUOR: RGB[] = ['#d9d4c4', '#6a4a2e', '#8a6a3a', '#6a6a3e', '#7a5232'].map(rgb);
const HIDE: RGB[] = ['#b08a5a', '#9a7048', '#c9a476', '#8a5e3a'].map(rgb);

/**
 * Tannery: a walled yard with a grid of tanning pits (lime, bark liquor), the currier's house, an open-sided
 * drying shed with hides hanging under the roof, a bark stack beside an edge-runner bark mill, and a fire
 * basket at the gate.
 */
export function buildTannery(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 101);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? EARTH : rgb('#ab9272')), 0, 0.008);
  const y0 = 0.008;
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, era <= 1 ? 0.045 : 0.05, wc(era <= 1 ? P.wood : P.limestone[3]), 0.16, y0);

  // currier's house, back left
  const u0 = -hu + 0.07, u1 = u0 + Math.min(0.3, hu * 0.6), v0 = -hv + 0.07, v1 = v0 + 0.24;
  const wall = wc(tintCol(lot, era <= 1 ? pick(WATTLE, rr(1)) : P.stucco[0], 426, 0.8));
  const H = FLOOR_H * (era <= 1 ? 1.0 : 1.5);
  f.rbox(s, u0, v0, u1, v1, y0, H, wall);
  f.face(s, (u0 + u1) / 2, v1, 0, 1, -0.026, 0.026, y0, y0 + 0.075, wc(P.door), 0, 0.004);
  smallWindows(f, u1, (v0 + v1) / 2, 1, [-0.05, 0.05], y0 + H - 0.055, 0.035, 0.03, lit, seed);
  const roofCol = wc(era <= 1 ? P.thatch : P.terracotta);
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, 0.1, roofCol, { kind: era <= 1 ? 'hip' : 'gable', ridgeU: false, overhang: 0.024, gableWall: wall });

  // open-sided drying shed, back right: posts carry a gable roof, hides hang underneath
  const su0 = u1 + 0.06, su1 = hu - 0.07, sv0 = v0, sv1 = v0 + 0.26, sy = y0 + 0.12;
  const shedRoof = wc(era <= 1 ? shade(P.thatch, 0.92) : P.terracottaDark);
  for (const pu of [su0 + 0.008, su1 - 0.008]) for (const pv of [sv0 + 0.008, sv1 - 0.008]) f.box(m, pu, y0, pv, 0.012, sy - y0, 0.012, wc(P.timber));
  pitchedRoof(f, su0, sv0, su1, sv1, sy, 0.08, shedRoof, { kind: 'gable', ridgeU: true, overhang: 0.02, gableWall: shade(shedRoof, 0.7), ridgeCap: false });
  if (!boarded) {
    const nH = Math.max(2, Math.floor((su1 - su0 - 0.04) / 0.06));
    for (let i = 0; i < nH; i++) {
      const cu = su0 + 0.035 + (i * (su1 - su0 - 0.07)) / Math.max(1, nH - 1);
      for (const hvv of [sv0 + 0.08, sv1 - 0.08]) f.box(s, cu, sy - 0.075, hvv + (i % 2) * 0.01, 0.04, 0.065, 0.003, wc(pick(HIDE, rr(10 + i))));
    }
  }

  // tanning pits: stone kerbs whose tops are the liquor (lime white through bark brown)
  const pitV0 = v1 + 0.09, pitV1 = hv - 0.16;
  const cols = Math.max(3, Math.min(8, Math.floor((2 * hu - 0.2) / 0.11)));
  const rows = Math.max(1, Math.min(4, Math.floor((pitV1 - pitV0) / 0.1) + 1));
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const pu = -hu + 0.12 + (j * (2 * hu - 0.24)) / Math.max(1, cols - 1);
      const pv = rows === 1 ? pitV0 : pitV0 + (i * (pitV1 - pitV0)) / (rows - 1);
      f.box(s, pu, y0, pv, 0.075, 0.012, 0.075, wc(P.limestone[3]), { top: pick(LIQUOR, rr(20 + i * 8 + j)) });
    }
  }
  // bark stack and edge-runner mill at the front corner
  const bu = hu - 0.14, bv = hv - 0.08;
  f.prismU(s, bu - 0.06, bu + 0.06, bv - 0.035, bv + 0.035, y0, 0.05, wc(rgb('#6e4a30')));
  f.hcylV(s, -0.02 - 0.012, -0.02 + 0.012, -hu + 0.14, y0 + 0.03, 0.03, wc(P.limestone[2]), 8);
  detail(f, () => f.box(m, -hu + 0.14, y0, -0.02, 0.008, 0.07, 0.008, P.timber));
  // fire basket by the gate
  const gu = 0.11, gv = hv - 0.08;
  f.cyl(m, gu, y0, gv, 0.012, 0.05, P.steelDark, 5);
  f.cyl(m, gu, y0 + 0.05, gv, 0.02, 0.022, P.steelDark, 6, 0.026);
  glow(f, gu, y0 + 0.072, gv, 0.026, 0.02, 0.026, FIRE, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Kiln works (factory, era 1–2)                                                               */
/* ------------------------------------------------------------------------------------------ */
/**
 * Communal kiln works: a long throwing house across the back of the lot and a row of tall bottle kilns (round
 * firing chamber, conical hovel, flue neck) each with a glowing fire mouth, a clay heap, a fuel stack and rows of
 * finished jars.
 */
export function buildKilnWorks(lot: Lot): void {
  const { f, s, boarded, lit, wc, seed, rr } = ctx(lot, 103);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? EARTH : rgb('#bb9b74')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;
  const clay = wc(tintCol(lot, pick(CLAY, rr(1)), 426));
  const wall = wc(era <= 1 ? pick(WATTLE, rr(2)) : P.stucco[4]);

  // throwing house across the back
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.06, v1 = v0 + 0.2 + (hv - 0.5) * 0.4;
  const H = FLOOR_H * 1.15;
  f.rbox(s, u0, v0, u1, v1, y0, H, wall);
  const nw = Math.max(3, Math.round((u1 - u0) / 0.16));
  smallWindows(f, 0, v1, 0, Array.from({ length: nw }, (_, i) => u0 + (i + 0.5) * ((u1 - u0) / nw)), y0 + 0.035, 0.035, 0.035, lit, seed);
  const roofCol = wc(era <= 1 ? P.thatch : P.terracotta);
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, 0.09, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.024, gableWall: wall });

  // bottle kilns in a row across the middle of the lot
  const nk = hu >= 0.75 ? 3 : 2;
  const Rk = Math.min(0.085, (2 * hu - 0.2) / (nk * 2) - 0.03);
  const kv = Math.max(v1 + 0.08 + Rk, (v1 + hv - 0.2) / 2);
  const stone = wc(P.limestone[3]);
  for (let k = 0; k < nk; k++) {
    const ku = -hu + 0.1 + Rk + (k * (2 * hu - 0.2 - 2 * Rk)) / Math.max(1, nk - 1);
    const hb = 0.085 + rr(3 + k) * 0.03, hc = 0.12 + rr(6 + k) * 0.04;
    f.cyl(s, ku, y0, kv, Rk + 0.01, 0.024, stone, 10);
    f.cyl(s, ku, y0 + 0.024, kv, Rk, hb, clay, 10);
    f.cyl(s, ku, y0 + 0.024 + hb, kv, Rk, hc, shade(clay, 0.92), 10, 0.03);
    f.cyl(s, ku, y0 + 0.024 + hb + hc, kv, 0.03, 0.045, shade(clay, 0.78), 8, 0.026);
    f.box(s, ku, y0 + 0.024, kv + Rk - 0.01, 0.05, 0.05, 0.03, shade(stone, 0.78));
    glow(f, ku, y0 + 0.03, kv + Rk + 0.006, 0.028, 0.028, 0.006, FIRE, lit);
    if (!boarded && k === nk - 1) puff(f, ku, y0 + 0.024 + hb + hc + 0.05, kv, 0.032, rgb('#c9c5bd'), 3);
  }

  // front yard: clay heap, fuel stack, finished jars, drying boards (near-only)
  f.dome(s, -hu + 0.14, y0, hv - 0.1, 0.07, wc(rgb('#8f6a4c')), 8, 2, 0.6);
  f.box(s, hu - 0.13, y0, hv - 0.1, 0.12, 0.05, 0.06, wc(P.wood), { top: wc(P.woodLight) });
  if (!boarded) {
    for (let i = 0; i < 4; i++) {
      const ju = -0.12 + i * 0.06, jv = hv - 0.08 - (i % 2) * 0.035;
      f.ellipsoid(s, ju, y0 + 0.024, jv, 0.019, 0.024, 0.019, shade(clay, 0.9 + (i % 3) * 0.06), 8, 4);
    }
    detail(f, () => {
      for (let i = 0; i < 2; i++) {
        const bv = hv - 0.18;
        const bu = -0.12 + i * 0.2;
        f.box(s, bu, y0 + 0.02, bv, 0.12, 0.005, 0.03, P.woodLight);
        for (let j = 0; j < 4; j++) f.cyl(s, bu - 0.045 + j * 0.03, y0 + 0.025, bv, 0.009, 0.016, shade(clay, 1.15), 6, 0.006);
      }
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Fullery (factory, era 2)                                                                    */
/* ------------------------------------------------------------------------------------------ */
const FULL_CLOTH: RGB[] = ['#efe6d2', '#e8dcc0', '#c9a43a', '#9a3a34', '#6e3d5c'].map(rgb);

/**
 * Roman fullery (fullonica): a two-storey stuccoed range with a red dado along the back, a side range whose
 * portico shelters a row of treading stalls, three stepped rinse basins in the open court, cloth drying on lines,
 * and a low street wall with a gate lantern.
 */
export function buildFullery(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 107);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bca88a')), 0, 0.008);
  yardDress(lot, true);
  const y0 = 0.008;
  const stucco = wc(tintCol(lot, pick(P.stucco, rr(1)), 426, 0.8));
  const ochre = wc(rgb('#9a3f2c'));
  const roof = wc(P.terracotta);
  const stone = wc(P.limestone[2]);

  // back range, two storeys
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = v0 + 0.2;
  const H = FLOOR_H * 1.8;
  f.rbox(s, u0, v0, u1, v1, y0, H, stucco);
  f.face(s, 0, v1, 0, 1, u0, u1, y0, y0 + 0.035, ochre, 0, 0.003);
  windowRows(f, u0, v0, u1, v1, 0, [y0 + FLOOR_H + 0.03], seed, { bays: Math.max(3, Math.round((u1 - u0) / 0.13)), wFrac: 0.35, winH: 0.04, lit, noFloors: true });
  const nd = Math.max(2, Math.round((u1 - u0) / 0.3));
  for (let i = 0; i < nd; i++) {
    const cu = u0 + (i + 0.5) * ((u1 - u0) / nd);
    archFace(f, s, 0, v1, 0, 1, cu, 0.03, y0, y0 + 0.085, rgb('#2e2824'), 0, 0.006, 5);
  }
  pitchedRoof(f, u0, v0, u1, v1, y0 + H, 0.07, roof, { kind: 'gable', ridgeU: true, overhang: 0.02, gableWall: stucco });

  // side range along -u with a portico of columns over the treading stalls
  const su0 = u0, su1 = u0 + 0.13, sv0 = v1 + 0.004, sv1 = hv - 0.14;
  const sH = FLOOR_H * 1.0;
  if (sv1 - sv0 > 0.12) {
    f.rbox(s, su0, sv0, su1, sv1, y0, sH, stucco);
    pitchedRoof(f, su0, sv0, su1, sv1, y0 + sH, 0.05, roof, { kind: 'gable', ridgeU: false, overhang: 0.016, gableWall: stucco });
    // portico: columns along the court side under a lean-to roof
    const pu1 = su1 + 0.08;
    const nC = Math.max(2, Math.round((sv1 - sv0) / 0.1));
    for (let i = 0; i <= nC; i++) {
      const cv = sv0 + 0.012 + (i * (sv1 - sv0 - 0.024)) / nC;
      f.cyl(m, pu1 - 0.01, y0, cv, 0.009, sH * 0.78, P.limestone[0], 6);
    }
    const yH = y0 + sH * 0.95, yL = y0 + sH * 0.78;
    f.quad(s, [su1, yH, sv0], [su1, yH, sv1], [pu1, yL, sv1], [pu1, yL, sv0], shade(roof, 0.94));
    f.quad(s, [su1, yH - 0.004, sv0], [pu1, yL - 0.004, sv0], [pu1, yL - 0.004, sv1], [su1, yH - 0.004, sv1], shade(roof, 0.65));
    // treading stalls: small round tubs under the portico
    const nS = Math.max(2, Math.floor((sv1 - sv0) / 0.08));
    for (let i = 0; i < nS; i++) {
      const cv = sv0 + 0.04 + (i * (sv1 - sv0 - 0.08)) / Math.max(1, nS - 1);
      f.cyl(s, su1 + 0.035, y0, cv, 0.022, 0.022, stone, 8, 0.022, rgb('#cfc9b8'));
    }
  }

  // rinse basins stepping down across the court
  const bu0 = su1 + 0.12, bu1 = u1 - 0.02;
  const nb = 3;
  const bwid = (bu1 - bu0 - 0.04) / nb;
  const bv = v1 + 0.11;
  for (let i = 0; i < nb; i++) {
    const cu = bu0 + bwid / 2 + i * (bwid + 0.02);
    f.box(s, cu, y0, bv, bwid, 0.034 - i * 0.008, 0.1, stone, { top: wc(rgb('#8fb2b6')) });
  }
  // cloth on lines across the court (core: the colour of the yard)
  const lv = bv + 0.13;
  if (lv < hv - 0.1) {
    const lu0 = bu0, lu1 = u1 - 0.02;
    f.box(s, (lu0 + lu1) / 2, y0 + 0.12, lv, lu1 - lu0, 0.004, 0.004, wc(P.wood));
    detail(f, () => {
      for (const pu of [lu0 + 0.004, lu1 - 0.004]) f.box(m, pu, y0, lv, 0.007, 0.124, 0.007, P.timber);
    });
    if (!boarded) {
      const n = Math.max(3, Math.floor((lu1 - lu0) / 0.075));
      for (let i = 0; i < n; i++) {
        const cu = lu0 + 0.04 + (i * (lu1 - lu0 - 0.08)) / Math.max(1, n - 1);
        f.box(s, cu, y0 + 0.05, lv, 0.05, 0.07, 0.003, wc(pick(FULL_CLOTH, rr(10 + i))));
      }
    }
  }
  // low street wall with a gate, lantern on the gate pier
  const wv = hv - 0.05, gate = 0.14;
  f.rbox(s, -hu + 0.04, wv - 0.012, -gate / 2, wv, y0, 0.05, stucco, { top: roof });
  f.rbox(s, gate / 2, wv - 0.012, hu - 0.04, wv, y0, 0.05, stucco, { top: roof });
  glow(f, gate / 2 + 0.012, y0 + 0.05, wv - 0.006, 0.016, 0.022, 0.016, rgb('#ffd98a'), lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Art Deco factory (factory, era 4)                                                           */
/* ------------------------------------------------------------------------------------------ */
const DECO_WHITE: RGB[] = ['#f1eee6', '#ece6d8', '#f4efe2'].map(rgb);
const FAIENCE: RGB[] = ['#2e6b4f', '#b8382f', '#2f4a7a', '#c7892f', '#3d7f7a'].map(rgb);

/**
 * 1930s Art Deco "by-pass" factory (after the Hoover and Firestone buildings): a long white-rendered office front
 * with ribbon windows and coloured faience bands, a taller central entrance pylon with fins and a name panel that
 * stays lit, stepped end pylons, a front lawn with clipped hedges, and the plain production shed behind with
 * glazed roof-light ridges.
 */
export function buildDecoFactory(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 131);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, 0.008);
  const y0 = 0.008;
  const white = wc(pick(DECO_WHITE, rr(1)));
  const band = wc(pick(FAIENCE, rr(2)));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.15;
  const fd = 0.15, fv0 = v1 - fd;
  const fh = FLOOR_H * 1.05, H = fh * 2 + 0.03;

  // production shed behind the front range, lower, with roof-light ridges
  const sH = H * 0.78;
  f.rbox(s, u0 + 0.02, v0, u1 - 0.02, fv0, y0, sH, wc(P.concrete[2]), { top: wc(rgb('#5c8c80')) });
  windowRows(f, u0 + 0.02, v0, u1 - 0.02, fv0, 2, [y0 + sH * 0.55], seed + 5, { bays: Math.max(3, Math.round((u1 - u0) / 0.12)), wFrac: 0.7, winH: 0.03, lit: lit * 0.7, noFloors: true });
  const ridges = Math.max(1, Math.min(3, Math.floor((fv0 - v0 - 0.06) / 0.14)));
  for (let i = 0; i < ridges; i++) {
    const rv = v0 + 0.05 + (i + 0.5) * ((fv0 - v0 - 0.1) / ridges);
    f.prismU(f.b.g, u0 + 0.08, u1 - 0.08, rv - 0.03, rv + 0.03, y0 + sH, 0.03, boarded ? rgb('#3a4048') : rgb('#9fb2b8'), shade(P.concrete[2], 0.9));
  }

  // white office front: ribbon windows, faience bands, parapet
  f.rbox(s, u0, fv0, u1, v1, y0, H, white, { top: wc(P.flatRoof[0]) });
  const ys = rowYs(y0, 2, fh, 0.025);
  const width = u1 - u0;
  windowRows(f, u0, fv0, u1, v1, 0, ys, seed, { bays: Math.max(6, Math.round(width / 0.07)), wFrac: 0.86, winH: fh * 0.5, lit, office: true });
  for (const d of [1, 3]) windowRows(f, u0, fv0, u1, v1, d, ys, seed + d, { bays: 2, wFrac: 0.8, winH: fh * 0.5, lit, office: true });
  for (const yb of [y0 + fh - 0.012, y0 + H - 0.026]) f.face(s, 0, v1, 0, 1, u0, u1, yb, yb + 0.01, band, 0, 0.006);
  f.face(s, 0, v1, 0, 1, u0, u1, y0, y0 + 0.016, shade(band, 0.8), 0, 0.006);
  parapet(f, u0, fv0, u1, v1, y0 + H, 0.014, 0.01, shade(white, 0.96));

  // stepped end pylons
  for (const [a, b] of [[u0 - 0.01, u0 + 0.05], [u1 - 0.05, u1 + 0.01]]) {
    f.rbox(s, a, v1 - 0.03, b, v1 + 0.012, y0, H + 0.03, shade(white, 1.02), { top: shade(white, 0.92) });
    f.rbox(s, a + 0.01, v1 - 0.02, b - 0.01, v1 + 0.006, y0 + H + 0.03, 0.025, band);
  }
  // central entrance pylon: fins, doors, name panel (lit at night, e >= 0.9)
  const pw = 0.07, pH = H + 0.15;
  f.rbox(s, -pw, v1 - 0.02, pw, v1 + 0.03, y0, pH, white, { top: shade(white, 0.92) });
  f.face(s, 0, v1 + 0.03, 0, 1, -0.04, 0.04, y0, y0 + 0.08, boarded ? wc(P.door) : rgb('#3a4654'), 0, 0.004);
  for (const t of [-0.045, 0, 0.045]) f.box(s, t, y0 + 0.1, v1 + 0.036, 0.008, pH - 0.11, 0.012, band);
  const ny0 = y0 + pH - 0.045, ny1 = y0 + pH - 0.015;
  for (const sg of [-1, 1]) {
    const t0 = sg < 0 ? -pw + 0.006 : 0.004 + 0.002, t1 = sg < 0 ? -0.004 - 0.002 : pw - 0.006;
    if (lit > 0) f.face(f.b.e, 0, v1 + 0.03, 0, 1, t0, t1, ny0, ny1, rgb('#fff4d6'), 0.95, 0.02);
    else f.face(s, 0, v1 + 0.03, 0, 1, t0, t1, ny0, ny1, shade(band, 0.85), 0, 0.02);
  }
  detail(f, () => f.cyl(m, 0, y0 + pH, v1, 0.004, 0.09, P.white, 5));

  // shed flanks and rear: roller doors with loading bays, high windows, downpipes and a ridge of roof vents
  detail(f, () => {
    const trim = shade(wc(P.concrete[2]), 0.82), iron = wc(P.steelDark);
    for (const d of [1, 3, 2]) {
      const side = wallRef(u0 + 0.02, v0, u1 - 0.02, fv0, d);
      if (side.w < 0.14) continue;
      wallDoor(f, side, d === 2 ? side.w * 0.22 : 0, y0, 0.085, wc(d === 3 ? P.door : P.steel), trim, iron);
      for (const t of [-side.w * 0.3, d === 2 ? -side.w * 0.08 : side.w * 0.3]) wallWindow(f, side, t, y0 + 0.055, 0.05, 0.032, trim);
      for (const t of [-side.w / 2 + 0.012, side.w / 2 - 0.012]) wallDownpipe(f, side, t, y0, y0 + sH, iron);
    }
  });

  // front lawn with a clipped hedge on one side of the entrance path, staff cars on the other
  const lv0 = v1 + 0.045, lv1 = hv - 0.03;
  const la = -hu + 0.04, lb = -0.1;
  f.rbox(s, la, lv0, lb, lv1, y0, 0.006, shade(P.lawn, 0.85), { top: P.lawn });
  f.rbox(s, la + 0.01, lv1 - 0.022, lb - 0.01, lv1 - 0.006, y0 + 0.006, 0.016, P.hedge);
  if (!boarded) {
    for (let i = 0; i < 2; i++) car(f, 0.17 + i * 0.09, (lv0 + lv1) / 2, false, wc(pick(P.cars, rr(3 + i))), y0);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Astral foundry (factory, era 5)                                                             */
/* ------------------------------------------------------------------------------------------ */
const BASALT = rgb('#45424a');
const CONDUIT = rgb('#ffd27a');

/**
 * Astral foundry: twin marble halls with gold cornices and tall slit windows flank a dark basalt obelisk with a
 * gold pyramidion and a gold halo ring; gold conduits run from the halls into its base and glow at night, and a
 * gold orb hovers above the obelisk (lit when powered).
 */
export function buildAstralFoundry(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 109);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9c98a0')), 0, 0.008);
  const y0 = 0.008;
  const marble = wc(pick(P.marble, rr(1)));
  const gold = wc(P.gold);
  const basalt = wc(BASALT);
  const H = FLOOR_H * (1.5 + rr(2) * 0.4);
  const gap = 0.11;
  const v0 = -hv + 0.08, v1 = hv - 0.18;
  const halls: [number, number][] = [[-hu + 0.07, -gap], [gap, hu - 0.07]];
  for (const [a, b] of halls) {
    const base = plinth(f, a, v0, b, v1, y0, 0.02, wc(P.limestone[0]), 0.006);
    f.rbox(s, a, v0, b, v1, base, H, marble);
    const top = cornice(f, a, v0, b, v1, base + H, gold, 0.012, 0.018);
    f.rbox(s, a + 0.04, v0 + 0.04, b - 0.04, v1 - 0.04, top, 0.04, shade(marble, 0.95), { top: wc(rgb('#4c6090')) });
    for (const d of [0, 1, 3]) {
      const width = d === 0 ? b - a : v1 - v0;
      windowRows(f, a, v0, b, v1, d, [base + 0.03], seed + d, { bays: Math.max(2, Math.round(width / 0.09)), wFrac: 0.3, winH: H * 0.6, lit, noFloors: true });
    }
  }
  // obelisk between the halls, at the back
  const ov = v0 + 0.1;
  f.box(s, 0, y0, ov, 0.13, 0.04, 0.13, basalt, { top: shade(basalt, 1.1) });
  const oH = Math.max(0.42, H + 0.2);
  f.cyl(s, 0, y0 + 0.04, ov, 0.07, oH, basalt, 4, 0.032);
  f.cyl(s, 0, y0 + 0.04 + oH, ov, 0.032, 0.05, gold, 4, 0);
  f.cyl(s, 0, y0 + 0.04 + oH * 0.55, ov, 0.11, 0.008, gold, 14);
  // orb above the pyramidion: the must-stay-on light
  const oy = y0 + 0.04 + oH + 0.1;
  if (lit > 0) f.ellipsoid(f.b.e, 0, oy, ov, 0.026, 0.026, 0.026, CONDUIT, 8, 4, 0.95);
  else f.ellipsoid(s, 0, oy, ov, 0.026, 0.026, 0.026, boarded ? wc(shade(P.gold, 0.6)) : gold, 8, 4);
  // gold conduits from each hall into the obelisk base, glowing when powered
  const cv = ov + 0.03;
  const cy = y0 + 0.07;
  const cBat = lit > 0 ? f.b.e : s;
  for (const sg of [-1, 1]) {
    const a = sg < 0 ? -gap : 0.03, b = sg < 0 ? -0.03 : gap;
    f.hcylU(m, a, b, cv, cy, 0.012, gold, 6, false);
    if (lit > 0) f.box(cBat, (a + b) / 2, cy + 0.012, cv, b - a, 0.004, 0.008, CONDUIT, { e: 0.95 });
  }
  // gold pilaster seams on the hall fronts (glow when powered)
  for (const [a, b] of halls) {
    for (const t of [a + 0.012, b - 0.012]) {
      if (lit > 0) f.box(f.b.e, t, y0 + 0.02, v1 + 0.004, 0.01, H, 0.006, CONDUIT, { e: 0.95 });
      else f.box(s, t, y0 + 0.02, v1 + 0.004, 0.01, H, 0.006, gold);
    }
  }
  // yard: ingots and a gold-trimmed gate
  if (!boarded) {
    detail(f, () => {
      for (let i = 0; i < 4; i++) f.box(m, -0.08 + (i % 2) * 0.04, y0 + Math.floor(i / 2) * 0.012, hv - 0.1, 0.034, 0.012, 0.018, gold);
    });
    cargoCrates(f, hu - 0.14, hv - 0.08, y0, seed, { count: 2, scale: 0.6 });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Green arcology factory (factory, era 5)                                                     */
/* ------------------------------------------------------------------------------------------ */
const ARCO_WALL: RGB[] = ['#e6e2d6', '#d9d4c4', '#e9e4da'].map(rgb);
const LOUVRE = rgb('#9a7650');

/**
 * Clean-tech arcology factory: three planted terraces step down to the street, each with a glazed front behind
 * timber wind louvres; vertical-axis wind turbines turn on the top terrace, trees grow on the lower ones, and a
 * lit name band runs along the ground-floor fascia.
 */
export function buildGreenFactory(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 113);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);
  const y0 = 0.008;
  const wall = wc(pick(ARCO_WALL, rr(1)));
  const green = wc(pick(P.greenRoof, rr(2)));
  const fh = FLOOR_H * 1.15;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.14;
  const step = Math.min(0.16, (v1 - v0) / 4);
  let y = y0;
  let topV = v1;
  const tiers = 3;
  for (let k = 0; k < tiers; k++) {
    const tu0 = u0 + k * 0.03, tu1 = u1 - k * 0.03, tv1 = v1 - k * step;
    const h = k === 0 ? fh * 1.2 : fh;
    f.rbox(s, tu0, v0, tu1, tv1, y, h, wall, { top: green });
    windowRows(f, tu0, v0, tu1, tv1, 0, [y + 0.02], seed + k, { bays: Math.max(3, Math.round((tu1 - tu0) / 0.1)), wFrac: 0.82, winH: h * 0.62, lit, office: true, glass: true });
    windowRows(f, tu0, v0, tu1, tv1, 1, [y + 0.02], seed + 10 + k, { bays: Math.max(2, Math.round((tv1 - v0) / 0.12)), wFrac: 0.7, winH: h * 0.55, lit, office: true });
    windowRows(f, tu0, v0, tu1, tv1, 3, [y + 0.02], seed + 20 + k, { bays: Math.max(2, Math.round((tv1 - v0) / 0.12)), wFrac: 0.7, winH: h * 0.55, lit, office: true });
    // timber wind louvres in front of the glazing (near-only fins, a core head rail)
    const width = tu1 - tu0;
    f.face(s, (tu0 + tu1) / 2, tv1, 0, 1, -width / 2, width / 2, y + h - 0.014, y + h, wc(LOUVRE), 0, 0.012);
    detail(f, () => {
      // fins stand out from the glass: two back-to-back quads facing ±u, from tv1 + 0.004 to tv1 + 0.02
      const n = Math.max(4, Math.round(width / 0.06));
      for (let i = 1; i < n; i++) {
        const fu = tu0 + (i * width) / n;
        f.face(s, fu + 0.0012, 0, 1, 0, -(tv1 + 0.02), -(tv1 + 0.004), y + 0.004, y + h - 0.014, LOUVRE);
        f.face(s, fu - 0.0012, 0, -1, 0, tv1 + 0.004, tv1 + 0.02, y + 0.004, y + h - 0.014, shade(LOUVRE, 0.85));
      }
    });
    // planting on the terrace that this tier leaves open in front of the next one
    if (k < tiers - 1 && !boarded) {
      const pv = tv1 - step / 2;
      f.tree(tu0 + 0.08, pv, 0.5, rr(3 + k), false, y + h);
      if (tu1 - tu0 > 0.5) f.tree(tu1 - 0.08, pv, 0.45, rr(6 + k), false, y + h);
    }
    y += h;
    topV = tv1;
  }
  // vertical-axis wind turbines on the top terrace
  const nT = u1 - u0 > 1 ? 3 : 2;
  for (let i = 0; i < nT; i++) {
    const tu = u0 + 0.1 + (i * (u1 - u0 - 0.2)) / Math.max(1, nT - 1);
    const tv = (v0 + topV) / 2;
    f.cyl(m, tu, y, tv, 0.006, 0.16, wc(P.steel), 6);
    const ph = rr(9 + i) * Math.PI;
    for (let b = 0; b < 3; b++) {
      const a = ph + (b / 3) * Math.PI * 2;
      f.box(m, tu + Math.cos(a) * 0.028, y + 0.05, tv + Math.sin(a) * 0.028, 0.006, 0.1, 0.006, wc(P.white));
    }
  }
  // lit name band along the ground-floor fascia (stays on at night)
  const bw = (u1 - u0) * 0.3;
  if (lit > 0) f.face(f.b.e, 0, v1, 0, 1, -bw, bw, y0 + fh * 1.2 - 0.03, y0 + fh * 1.2 - 0.016, rgb('#f2f0e0'), 0.95, 0.016);
  else f.face(s, 0, v1, 0, 1, -bw, bw, y0 + fh * 1.2 - 0.03, y0 + fh * 1.2 - 0.016, wc(P.steelDark), 0, 0.016);
  if (!boarded) {
    awning(f, 0, -bw, bw, v1, y0 + 0.11, 0.04, wc(LOUVRE));
    detail(f, () => {
      for (let i = 0; i < 3; i++) f.box(m, -hu + 0.12 + i * 0.05, y0, hv - 0.07, 0.012, 0.03, 0.03, P.steelDark);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Staddle storehouse (warehouse, era 1–2)                                                     */
/* ------------------------------------------------------------------------------------------ */
/**
 * Staddle storehouse: a boarded timber store raised on mushroom-shaped staddle stones (to keep the rats out),
 * under a steep thatched (or stone-slate) hip roof, inside a wattle fence with sacks, barrels and a lantern.
 * The base storehouse is a small building, so this one stays lean too (one store, four stones).
 */
export function buildStaddleStore(lot: Lot): void {
  const { f, s, boarded, lit, wc, seed, rr } = ctx(lot, 117);
  const { hu, hv, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 1 ? rgb('#8d9a58') : rgb('#8fa35c')), 0, 0.008);
  yardPaint(f, -0.11, -hv * 0.12, 0.05, hv - 0.04, 0.008, wc(rgb('#c2a878')));
  detail(f, () => {
    const straw = wc(rgb('#d9b75c'));
    for (const [su, sv] of [[hu - 0.1, -hv + 0.1], [hu - 0.19, -hv + 0.11]]) f.cyl(s, su, 0.008, sv, 0.04, 0.05, straw, 6, 0.012);
    yardShrub(f, -hu + 0.09, hv - 0.11, 0.008, 0.036, wc(rgb('#47803a')));
  });
  const y0 = 0.008;
  fence(f, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.03, 0.035, wc(P.wood), 0.2, y0);
  const boards = wc(tintCol(lot, pick([P.wood, P.woodLight, rgb('#86684a')], rr(1)), 426, 0.8));
  const stone = wc(P.limestone[3]);
  const roofCol = wc(era <= 1 || rr(2) < 0.5 ? P.thatch : rgb('#77706a'));
  // the store scales with the lot (the base storehouse is small, so this costs geometry size, not vertices)
  const W = Math.min(0.85, hu * 1.02), D = Math.min(0.6, hv * 0.74);
  const cu = -0.04 - (hu - 0.5) * 0.1, cv = -hv * 0.12;
  const u0 = cu - W / 2, u1 = cu + W / 2, v0 = cv - D / 2, v1 = cv + D / 2;
  // staddle stones: square stem and a round cap
  for (const su of [u0 + 0.03, u1 - 0.03]) {
    for (const sv of [v0 + 0.03, v1 - 0.03]) {
      f.box(s, su, y0, sv, 0.018, 0.046, 0.018, stone);
      f.cyl(s, su, y0 + 0.046, sv, 0.03, 0.012, shade(stone, 1.06), 6);
    }
  }
  const fy = y0 + 0.058;
  f.rbox(s, u0, v0, u1, v1, fy, 0.012, wc(P.timber));
  const by = fy + 0.012, H = FLOOR_H * 1.0;
  f.rbox(s, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, by, H, boards);
  f.face(s, cu, v1 - 0.008, 0, 1, -0.03, 0.03, by, by + 0.078, wc(P.door), 0, 0.004);
  detail(f, () => {
    for (const yy of [0.025, 0.05, 0.075]) f.face(s, cu, v0 + 0.008, 0, -1, -(W / 2 - 0.012), W / 2 - 0.012, by + yy, by + yy + 0.003, shade(boards, 0.8), 0, 0.003);
  });
  pitchedRoof(f, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, by + H, Math.min(0.24, D * 0.45), roofCol, { kind: 'hip', overhang: 0.03, trim: shade(roofCol, 0.8), ridgeCap: false });
  if (!boarded) cargoCrates(f, hu - 0.14, hv - 0.1, y0, seed, { count: 3, scale: 0.7, barrels: true });
  lantern(f, 0.12, hv - 0.07, y0, 0.08, lit);
}

/* ------------------------------------------------------------------------------------------ */
/* Horreum (warehouse, era 2)                                                                  */
/* ------------------------------------------------------------------------------------------ */
const HORREUM_WALL: RGB[] = ['#c27a52', '#b8744f', '#d09a6a', '#e3cfa8'].map(rgb);

/** Mono-pitch tiled roof over a range, falling from its outer wall (side `out`) down into the courtyard. */
function courtRoof(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, rise: number, out: number, col: RGB): void {
  const ov = 0.016;
  const a0 = u0 - ov, a1 = u1 + ov, b0 = v0 - ov, b1 = v1 + ov;
  const hi = y + rise, lo = y;
  const s = f.b.s;
  const end = shade(col, 0.8);
  if (out === 0) {
    f.quad(s, [a0, hi, b1], [a1, hi, b1], [a1, lo, b0], [a0, lo, b0], col);
    f.tri(s, [u0, y, v0], [u0, y, v1], [u0, hi, v1], end);
    f.tri(s, [u1, y, v1], [u1, y, v0], [u1, hi, v1], end);
  } else if (out === 2) {
    f.quad(s, [a0, hi, b0], [a0, lo, b1], [a1, lo, b1], [a1, hi, b0], col);
    f.tri(s, [u0, y, v0], [u0, y, v1], [u0, hi, v0], end);
    f.tri(s, [u1, y, v1], [u1, y, v0], [u1, hi, v0], end);
  } else if (out === 3) {
    f.quad(s, [a0, hi, b0], [a0, hi, b1], [a1, lo, b1], [a1, lo, b0], col);
  } else {
    f.quad(s, [a1, hi, b1], [a1, hi, b0], [a0, lo, b0], [a0, lo, b1], col);
  }
}

/**
 * Roman horreum: storerooms in four ranges round an open courtyard, raised on a stone podium against damp. The
 * taller front and back ranges have rows of narrow vent slits, and every range has a tiled roof falling into the
 * court; a pedimented gate porch on two columns opens on the street between two lanterns, and the court has a
 * well head and amphorae. Lean on purpose: the base storehouse it replaces is a small building.
 */
export function buildHorreum(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed, rr } = ctx(lot, 127);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a8987e')), 0, 0.008);
  const y0 = 0.008;
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.15;
  const d = Math.min(0.15, (u1 - u0) * 0.2, (v1 - v0) * 0.24);
  const wall = wc(tintCol(lot, pick(HORREUM_WALL, rr(1)), 426, 0.85));
  const stone = wc(P.limestone[1]);
  const roof = wc(P.terracotta);
  const base = plinth(f, u0, v0, u1, v1, y0, 0.032, wc(P.limestone[3]), 0.006);
  const H = FLOOR_H * 1.55, hS = FLOOR_H * 1.15;
  // front and back ranges (taller), side ranges (lower, so the roofs never share a plane)
  const ranges: [number, number, number, number, number, number][] = [
    [u0, v1 - d, u1, v1, H, 0],
    [u0, v0, u1, v0 + d, H, 2],
    [u0, v0 + d, u0 + d, v1 - d, hS, 3],
    [u1 - d, v0 + d, u1, v1 - d, hS, 1],
  ];
  for (const [a0, b0, a1, b1, h, out] of ranges) {
    f.rbox(s, a0, b0, a1, b1, base, h, wall, { top: shade(wall, 0.7) });
    courtRoof(f, a0, b0, a1, b1, base + h, h === H ? 0.05 : 0.04, out, out === 0 || out === 2 ? roof : shade(roof, 0.94));
  }
  // vent slits on the long outer faces (dark, never lit: storerooms)
  const slit = wc(rgb('#3a2e28'));
  const bays = Math.min(8, Math.max(4, Math.round((u1 - u0) / 0.1)));
  windowRows(f, u0, v1 - d, u1, v1, 0, [base + H * 0.6], seed, { bays, wFrac: 0.2, winH: 0.04, lit: 0, col: slit });
  windowRows(f, u0, v0, u1, v0 + d, 2, [base + H * 0.6], seed + 1, { bays, wFrac: 0.2, winH: 0.04, lit: 0, col: slit });
  // gate porch: arched doorway, two columns, beam and a pediment
  const pw = 0.075, pd = 0.05, pH = H * 0.72;
  archFace(f, s, 0, v1, 0, 1, 0, 0.04, base, base + pH * 0.9, rgb('#2e2824'), 0, 0.007, 5);
  f.rbox(s, -pw, v1 + pd - 0.014, pw, v1 + pd, base + pH - 0.02, 0.02, stone);
  for (const cu of [-pw + 0.012, pw - 0.012]) f.cyl(m, cu, base, v1 + pd - 0.007, 0.009, pH - 0.02, wc(P.limestone[0]), 6);
  const py = base + pH, ph = 0.04, pv0 = v1 + 0.002, pv1 = v1 + pd;
  f.tri(s, [-pw, py, pv1], [pw, py, pv1], [0, py + ph, pv1], stone);
  f.quad(s, [-pw - 0.008, py, pv0], [-pw - 0.008, py, pv1 + 0.006], [0, py + ph + 0.004, pv1 + 0.006], [0, py + ph + 0.004, pv0], roof);
  f.quad(s, [pw + 0.008, py, pv1 + 0.006], [pw + 0.008, py, pv0], [0, py + ph + 0.004, pv0], [0, py + ph + 0.004, pv1 + 0.006], shade(roof, 0.9));
  f.rbox(s, -pw - 0.01, v1 + 0.002, pw + 0.01, v1 + pd + 0.02, y0, base - y0 - 0.004, wc(P.limestone[3]), { top: stone });
  for (const lu of [-pw - 0.03, pw + 0.03]) glow(f, lu, base + 0.07, v1 + 0.008, 0.014, 0.022, 0.012, rgb('#ffd98a'), lit);
  // courtyard: well head and amphorae
  const cvm = (v0 + v1) / 2;
  f.cyl(s, 0, base, cvm, 0.028, 0.03, stone, 6, 0.028, rgb('#2b3236'));
  if (!boarded) {
    for (let i = 0; i < 2; i++) {
      f.ellipsoid(s, u0 + d + 0.04, base + 0.024, cvm - 0.03 + i * 0.05, 0.016, 0.024, 0.016, wc(pick(CLAY, rr(2 + i))), 6, 3);
    }
    cargoCrates(f, hu - 0.15, hv - 0.07, y0, seed, { count: 2, scale: 0.7, barrels: true });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Picker                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/**
 * AD5 round 7: picks a workshop, factory or early warehouse design for a lot the registry's districtVariant() left
 * on the base builder, or returns null to keep the base. Each branch keeps the base on about 35–45% of the lots
 * that reach it. Old town gets no clean-tech or sci-fi pods; port lots keep their port identity: the registry's
 * dock warehouses run first, the Roman port stores in horrea rather than staddle stores, and potter's yards stay
 * off the waterfront (dyers, who need the water, take their place).
 */
export function pickWorkshopVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const era = lot.era;
  const port = d === 'port' || d === 'portFringe';
  const pickPool = (
    k: number,
    rngSalt: number,
    share: number,
    pool: readonly LotBuilder[],
    stratSalt: number,
    customFallback: () => LotBuilder | null
  ): LotBuilder | null => {
    if (k >= share) return null;
    if (Math.abs(k - hash01(lot.tx, lot.ty, rngSalt)) > 1e-9) return customFallback();
    return stratifiedPick(pool, ...latticeXY(lot), stratSalt);
  };
  switch (st) {
    case 'workshop': {
      const k = lot.r(421);
      if (era <= 2) {
        if (port) return k < 0.6 ? buildDyersYard : null;
        return pickPool(k, 421, 0.62, [buildPottersYard, buildDyersYard], 424, () =>
          k < 0.31 ? buildPottersYard : buildDyersYard
        );
      }
      if (era === 3) {
        if (d === 'oldtown') {
          return pickPool(k, 421, 0.6, [buildPottersYard, buildDyersYard], 425, () =>
            k < 0.3 ? buildPottersYard : buildDyersYard
          );
        }
        return pickPool(k, 421, 0.6, [buildArchWorkshop, buildDyersYard], 426, () =>
          k < 0.35 ? buildArchWorkshop : buildDyersYard
        );
      }
      if (era === 4) {
        return pickPool(k, 421, 0.6, [buildArchWorkshop, buildMachineShop], 427, () =>
          k < 0.3 ? buildArchWorkshop : buildMachineShop
        );
      }
      if (d === 'oldtown') {
        return pickPool(k, 421, 0.6, [buildArchWorkshop, buildMachineShop], 427, () =>
          k < 0.3 ? buildArchWorkshop : buildMachineShop
        );
      }
      return pickPool(k, 421, 0.6, [buildFabricatorPod, buildMachineShop], 428, () =>
        k < 0.35 ? buildFabricatorPod : buildMachineShop
      );
    }
    case 'factory': {
      const k = lot.r(422);
      if (era <= 1) {
        return pickPool(k, 422, 0.63, [buildTannery, buildKilnWorks], 424, () =>
          k < 0.32 ? buildTannery : buildKilnWorks
        );
      }
      if (era === 2) {
        return pickPool(k, 422, 0.6, [buildFullery, buildTannery, buildKilnWorks], 425, () =>
          k < 0.3 ? buildFullery : k < 0.45 ? buildTannery : buildKilnWorks
        );
      }
      // era 4: the base already alternates foundry and refinery, so it keeps a larger share
      if (era === 4) return k < 0.55 ? buildDecoFactory : null;
      if (era >= 5) {
        if (d === 'oldtown') return k < 0.55 ? buildAstralFoundry : null;
        return pickPool(k, 422, 0.6, [buildAstralFoundry, buildGreenFactory], 426, () =>
          k < 0.3 ? buildAstralFoundry : buildGreenFactory
        );
      }
      return null;
    }
    case 'warehouse': {
      if (era >= 3) return null;
      const k = lot.r(423);
      // a raised net / grain store suits a founding-era fishing village as well as a farmstead
      if (era <= 1) return k < 0.58 ? buildStaddleStore : null;
      // the Roman waterfront stores in horrea (as at Ostia); the registry's bonded warehouse runs first
      if (port) return k < 0.55 ? buildHorreum : null;
      return pickPool(k, 423, 0.6, [buildHorreum, buildStaddleStore], 424, () =>
        k < 0.35 ? buildHorreum : buildStaddleStore
      );
    }
    default:
      return null;
  }
}
