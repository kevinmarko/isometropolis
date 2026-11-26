/**
 * AD5 round 7 (docs/art-direction/ad5_building_variety.md): more designs for the extraction industries. Every
 * lumber camp, mine and forge used to build the same geometry in every era. This file holds the alternatives;
 * industrial.ts keeps the base builders, and `pickExtractionVariant` (wired in by registry.ts) picks one per lot with
 * a stable hash, keeping the base design on roughly 35–40% of lots in every era.
 *
 *  lumber_camp → log clearing (era 1–3): brush shelters by a camp fire, log piles, stumps, drying rack, conifers
 *              → water-powered sawmill (era 2–4): mill house, overshot wheel fed by a flume on trestles, mill race
 *              → timber yard (era 4–5): lumber packages under a travelling gantry crane, kiln sheds, floodlight
 *              → grove harvester (era 5): woven living-wood hall among giant trees with glowing seed pods
 *  mine        → bell pit and adit (era 1–3): grassy hill with a timbered adit, bell pits with a windlass, spoil
 *              → pithead (era 3–4): headframe with back-leg struts and twin sheaves, brick winding house and
 *                chimney, conical spoil tip, tubs on the track
 *              → open-pit quarry (era 2–5): stepped terraces; a stone quarry with an ox cart and shear-leg crane
 *                before era 4, a haul truck, conveyor and crusher after
 *              → crystal extractor rig (era 5): crystal outcrop under a three-legged gilded rig with a glowing core
 *  forge       → bloomery (era 1–3): round thatched hut, clay shaft furnace under a shelter, charcoal and ore heaps
 *              → hammer smithy (era 2–4): stone smithy with a waterwheel driving a trip hammer, hearth glow
 *              → steelworks (era 4–5): blast furnace with hot-blast stoves, downcomer and skip hoist, cast house
 *              → star forge (era 5): marble dais, armillary rings around a captive star, obelisks
 *
 * Rules (as the other AD5 variant files): merged vertex-coloured geometry; fine props (logs on racks, tools, rails,
 * paddles, bracing, crates) go through detail(); nothing is emissive when lot.lit is 0 or the lot is abandoned /
 * damaged; every design keeps one e >= 0.9 light outside detail() so a powered lot still glows at far zoom. Each
 * design stays within about 1.6x the base builder's vertex count (asserted in extractionVariety.test.ts).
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
  V3,
  cargoCrates,
  detail,
  fence,
  pad,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  shade,
  tintCol,
  weatherCol,
  windowRows,
} from './kit.ts';

export type LotBuilder = (lot: Lot) => void;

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
  const boarded = lot.abandoned || lot.damaged;
  return {
    f: lot.f,
    s: lot.f.b.s,
    m: lot.f.b.m,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 37,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe2a0');
const FIRE = rgb('#ff9a3c');
const EMBER = rgb('#ea6a1c');
const DARK = rgb('#1c222a');
const ASH = rgb('#4a4540');
const EARTH = rgb('#8a7350');
const FOREST_FLOOR = rgb('#7b6a47');
const TRAMPLED = rgb('#9c8458');
const CLAY = rgb('#a8654a');
const COAL = rgb('#3a3836');
const GOLD = rgb('#c9a24a');
const MARBLE = rgb('#ece6d8');

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */

/** A lamp or glow box that stays on at night (e = 1). Draws nothing when the lot is dark. Outside detail(). */
function glow(f: Frame, u: number, y: number, v: number, su: number, sy: number, sv: number, lit: number, col: RGB = LAMP): void {
  if (lit <= 0) return;
  f.box(f.b.e, u, y, v, su, sy, sv, col, { e: 1 });
}

/** Square beam (4 side quads, no ends) between two local points a and b, width w. */
function strut(f: Frame, bat: GeoBatch, a: V3, b: V3, w: number, col: RGB): void {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const L = Math.hypot(d[0], d[1], d[2]) || 1;
  const D = [d[0] / L, d[1] / L, d[2] / L];
  // p1 = D x up (or D x u-axis when D is vertical), p2 = D x p1, so p1 x p2 = D
  let p1 = Math.abs(D[1]) > 0.95 ? [0, D[2], -D[1]] : [-D[2], 0, D[0]];
  const l1 = Math.hypot(p1[0], p1[1], p1[2]) || 1;
  p1 = [p1[0] / l1, p1[1] / l1, p1[2] / l1];
  const p2 = [D[1] * p1[2] - D[2] * p1[1], D[2] * p1[0] - D[0] * p1[2], D[0] * p1[1] - D[1] * p1[0]];
  const h = w / 2;
  const o = [0, 1, 2, 3].map((k) => {
    const c = [1, -1, -1, 1][k], s = [1, 1, -1, -1][k];
    return [(p1[0] * c + p2[0] * s) * h, (p1[1] * c + p2[1] * s) * h, (p1[2] * c + p2[2] * s) * h];
  });
  for (let i = 0; i < 4; i++) {
    const oa = o[i], ob = o[(i + 1) % 4];
    const sc = i % 2 === 0 ? col : shade(col, 0.86);
    f.quad(bat, [a[0] + oa[0], a[1] + oa[1], a[2] + oa[2]], [a[0] + ob[0], a[1] + ob[1], a[2] + ob[2]], [b[0] + ob[0], b[1] + ob[1], b[2] + ob[2]], [b[0] + oa[0], b[1] + oa[1], b[2] + oa[2]], sc);
  }
}

/** Pyramid of logs lying along u: `n` on the ground row, one fewer on each row above. */
function logPile(f: Frame, u0: number, u1: number, v0: number, n: number, r: number, col: RGB, seg = 6): void {
  for (let row = 0; row < n; row++) {
    for (let i = 0; i < n - row; i++) {
      const v = v0 + r + i * 2 * r + row * r;
      f.hcylU(f.b.s, u0 + row * 0.004, u1 - row * 0.004, v, Y0 + r + row * r * 1.72, r, shade(col, 1 - (i + row) % 2 * 0.08), seg, true);
    }
  }
}

/** Ordered pair (min, max). */
function span(a: number, b: number): [number, number] {
  return a < b ? [a, b] : [b, a];
}

/**
 * Mill race: a stone-kerbed water channel along v on the +u (sg = 1) or -u (sg = -1) edge of the lot.
 * Returns the channel's [inner, outer] u bounds of the water (sorted) and the inner kerb face.
 */
function millRace(f: Frame, hu: number, hv: number, sg: number, kerb: RGB): { c0: number; c1: number; inner: number } {
  const [c0, c1] = span(sg * (hu - 0.05), sg * (hu - 0.13));
  const v0 = -hv + 0.04, v1 = hv - 0.04;
  f.flat(f.b.g, c0, v0, c1, v1, Y0 + 0.003, P.water);
  f.rbox(f.b.s, c0 - 0.012, v0, c0, v1, Y0, 0.014, kerb);
  f.rbox(f.b.s, c1, v0, c1 + 0.012, v1, Y0, 0.014, kerb);
  return { c0, c1, inner: sg > 0 ? c0 - 0.012 : c1 + 0.012 };
}

/** Waterwheel with its axis along u (the wheel stands in a v-y plane): rim disc, hub, paddles near-only. */
function waterWheel(f: Frame, uc: number, v: number, yc: number, r: number, wood: RGB, hub: RGB): void {
  const w = 0.022;
  f.hcylU(f.b.s, uc - w / 2, uc + w / 2, v, yc, r, wood, 10, true);
  f.hcylU(f.b.m, uc - w / 2 - 0.006, uc + w / 2 + 0.006, v, yc, r * 0.22, hub, 6, true);
  detail(f, () => {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2 + 0.2;
      const pv = v + Math.cos(a) * (r + 0.006), py = yc + Math.sin(a) * (r + 0.006);
      strut(f, f.b.s, [uc - w / 2 - 0.004, py, pv], [uc + w / 2 + 0.004, py, pv], 0.012, shade(wood, 0.8));
    }
  });
}

/* ================================================================================================ */
/* LUMBER CAMP                                                                                      */
/* ================================================================================================ */

/**
 * Brush shelter: an A-frame of bark and brush along u (ridge pole at height h), with wattle gable ends; a ridge pole
 * end sticks out near-only.
 */
function brushShelter(f: Frame, u0: number, u1: number, v0: number, v1: number, h: number, roof: RGB, side: RGB, post: RGB): void {
  f.prismU(f.b.s, u0, u1, v0, v1, Y0, h, roof, side);
  detail(f, () => f.hcylU(f.b.s, u0 - 0.012, u1 + 0.012, (v0 + v1) / 2, Y0 + h + 0.004, 0.005, post, 4, true));
}

/**
 * Founding-era log clearing: two bark-and-brush A-frame shelters at the back of a stone-ringed camp fire, log piles
 * of felled trunks, stumps with an axe, a hide-drying rack and the forest edge standing round it.
 */
export function buildLogClearing(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 83);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(FOREST_FLOOR), 0, Y0);
  // trampled clearing in the middle
  const fu = (r(4201) - 0.5) * 0.08, fv = 0.02;
  const R = Math.min(hu, hv) * 0.6;
  f.cyl(s, fu, Y0, fv, R, 0.003, wc(TRAMPLED), 10);

  // brush shelters along the back
  const roof = wc(era <= 1 ? shade(P.thatch, 0.85) : rgb('#6e5236'));
  const side = wc(rgb('#8a6a42'));
  const post = wc(P.timber);
  const lw = Math.min(0.24, hu * 0.48);
  const lv0 = -hv + 0.07, lv1 = lv0 + 0.15;
  brushShelter(f, -hu + 0.08, -hu + 0.08 + lw, lv0, lv1, 0.12, roof, side, post);
  if (hu - 0.1 - lw > 0.02) brushShelter(f, hu - 0.1 - lw, hu - 0.1, lv0 + 0.02, lv1, 0.1, shade(roof, 1.08), side, post);

  // camp fire: stone ring with an ash bed, flames only while the camp is lit
  f.cyl(s, fu, Y0 + 0.003, fv, 0.038, 0.012, wc(P.limestone[3]), 7, 0.032, wc(ASH));
  if (lit > 0) f.cyl(f.b.e, fu, Y0 + 0.015, fv, 0.018, 0.04, FIRE, 5, 0, undefined, 1);
  else if (!boarded) detail(f, () => f.hcylU(s, fu - 0.02, fu + 0.02, fv, Y0 + 0.02, 0.006, wc(P.timber), 5, true));

  // felled trunks: a big pile at the front right, a smaller one at the front left
  const tc = wc(rgb('#6b4a30'));
  logPile(f, 0.06, hu - 0.07, hv - 0.21, 3, 0.022, tc);
  logPile(f, -hu + 0.07, -hu + 0.07 + Math.min(0.2, hu * 0.36), hv - 0.13, 2, 0.017, wc(rgb('#7a5a3a')));

  if (!boarded) {
    detail(f, () => {
      // stumps, one with an axe
      for (const [su, sv, k] of [[fu - 0.17, fv + 0.08, 0], [fu + 0.2, fv - 0.06, 1], [fu - 0.06, hv - 0.06, 2]]) {
        f.cyl(s, su, Y0, sv, 0.018 - k * 0.002, 0.02, tc, 5, 0.016, wc(rgb('#c9a46a')));
      }
      f.box(m, fu - 0.17, Y0 + 0.02, fv + 0.08, 0.004, 0.03, 0.004, wc(P.wood));
      f.box(m, fu - 0.17, Y0 + 0.044, fv + 0.084, 0.006, 0.01, 0.014, P.steelDark);
      // hide-drying rack beside the fire
      const ru = fu + 0.12, rv = fv + 0.1;
      f.box(s, ru - 0.035, Y0, rv, 0.006, 0.07, 0.006, post);
      f.box(s, ru + 0.035, Y0, rv, 0.006, 0.07, 0.006, post);
      f.box(s, ru, Y0 + 0.064, rv, 0.08, 0.006, 0.006, post);
      f.face(s, ru, rv, 0, 1, -0.028, 0.028, Y0 + 0.022, Y0 + 0.062, wc(rgb('#b08a5a')), 0, 0.004);
      // sledge for hauling logs
      f.box(s, -hu + 0.2, Y0 + 0.006, hv - 0.24, 0.08, 0.008, 0.04, wc(P.woodLight));
    });
  }
  // the forest edge
  f.tree(hu - 0.1, -hv + 0.1 + lv1 - lv0 + 0.02, 0.42, r(4202), true, Y0);
  f.tree(-hu + 0.1, fv + 0.02, 0.38, r(4203), true, Y0);
}

/**
 * Water-powered sawmill: a stone-and-timber mill house beside a kerbed mill race, an overshot wheel fed by a flume on
 * trestles from the back of the lot, a log deck and stickered boards in the yard, a lantern at the door.
 */
export function buildWaterSawmill(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 89);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9a8460')), 0, Y0);
  // the wheel goes on the water side when the lot touches water on -u
  const sg = lot.waterSides[3] && !lot.waterSides[1] ? -1 : 1;
  const stone = wc(P.limestone[3]);
  const race = millRace(f, hu, hv, sg, stone);

  // mill house against the race
  const hw = Math.min(0.46, hu * 2 - 0.3);
  const [hu0, hu1] = span(race.inner - sg * 0.003, race.inner - sg * (0.003 + hw));
  const hv0 = -hv + 0.12, hv1 = hv0 + Math.min(0.28, hv * 0.56);
  const timber = wc(era >= 4 ? tintCol(lot, rgb('#8c5a3c'), 4211, 0.5) : tintCol(lot, P.wood, 4211, 0.6));
  const base = plinth(f, hu0, hv0, hu1, hv1, Y0, 0.03, stone, 0.004);
  // two storeys: the saw floor and the loft above it
  const wallH = 0.17;
  f.rbox(s, hu0, hv0, hu1, hv1, base, wallH, timber, { top: shade(timber, 0.7) });
  const rows = [base + 0.035, base + 0.115];
  windowRows(f, hu0, hv0, hu1, hv1, 0, rows, seed, { bays: 3, wFrac: 0.4, winH: 0.038, lit: lit * 0.7, lintel: wc(P.timber), noFloors: true });
  windowRows(f, hu0, hv0, hu1, hv1, sg > 0 ? 3 : 1, rows, seed + 1, { bays: 2, wFrac: 0.4, winH: 0.038, lit: lit * 0.6, noFloors: true });
  const roofCol = wc(era <= 2 ? P.thatch : era === 3 ? pick([P.terracottaDark, P.slate], r(4212)) : rgb('#8c9399'));
  pitchedRoof(f, hu0, hv0, hu1, hv1, base + wallH, 0.085, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.018, trim: wc(P.timber), gableWall: timber });
  // big doors on the front, lantern beside them (the light that stays on)
  const dm = (hu0 + hu1) / 2 - sg * 0.04;
  f.face(s, dm, hv1, 0, 1, -0.04, 0.04, base, base + 0.075, wc(P.timber), 0, 0.003);
  f.face(s, dm, hv1, 0, 1, -0.032, 0.032, base, base + 0.068, wc(P.door), 0, 0.006);
  glow(f, dm + 0.055, base + 0.06, hv1 + 0.01, 0.016, 0.014, 0.012, lit);

  // overshot wheel in the race, at the middle of the house wall
  const wr = 0.075;
  const wu = (race.c0 + race.c1) / 2, wv = (hv0 + hv1) / 2, wy = Y0 + wr + 0.008;
  waterWheel(f, wu, wv, wy, wr, wc(rgb('#5e4630')), P.steelDark);
  // axle into the house
  f.hcylU(m, Math.min(wu, race.inner), Math.max(wu, race.inner), wv, wy, 0.008, P.steelDark, 5, false);
  // flume on trestles from the back edge to the top of the wheel
  const fy = wy + wr + 0.008;
  const fv0 = -hv + 0.04, fv1 = wv + 0.01;
  f.rbox(s, wu - 0.018, fv0, wu + 0.018, fv1, fy, 0.016, wc(P.wood));
  f.flat(f.b.g, wu - 0.012, fv0 + 0.004, wu + 0.012, fv1 - 0.004, fy + 0.018, P.water);
  detail(f, () => {
    for (let tv = fv0 + 0.03; tv < wv - wr - 0.01; tv += 0.07) {
      f.box(s, wu - 0.014, Y0, tv, 0.008, fy - Y0, 0.008, wc(P.timber));
      f.box(s, wu + 0.014, Y0, tv, 0.008, fy - Y0, 0.008, wc(P.timber));
    }
  });

  // yard: log deck and stickered boards
  const yv0 = hv1 + 0.06, yv1 = hv - 0.06;
  const [yu0, yu1] = span(-sg * (hu - 0.07), race.inner - sg * 0.04);
  if (yv1 - yv0 > 0.12) {
    const lu1 = Math.min(yu1, yu0 + 0.26);
    logPile(f, yu0, lu1, yv0, 2, 0.022, wc(rgb('#6b4a30')));
    const bu0 = lu1 + 0.04, bu1 = Math.min(yu1, bu0 + 0.18);
    if (bu1 - bu0 > 0.08) {
      f.rbox(s, bu0, yv0 + 0.01, bu1, yv0 + 0.09, Y0, 0.02, wc(P.woodLight));
      detail(f, () => f.rbox(s, bu0 + 0.015, yv0 + 0.015, bu1 - 0.015, yv0 + 0.085, Y0 + 0.02, 0.005, wc(P.timber)));
      f.rbox(s, bu0, yv0 + 0.01, bu1, yv0 + 0.09, Y0 + 0.025, 0.018, wc(shade(P.woodLight, 1.06)));
    }
  }
  if (!boarded) {
    detail(f, () => cargoCrates(f, (yu0 + yu1) / 2, hv - 0.05, Y0, seed + 5, { count: 2, scale: 0.6, barrels: true }));
  }
  // a tree by the race, upstream of the house
  if (hv1 + 0.1 < hv - 0.1 || hv0 > -hv + 0.2) f.tree(-sg * (hu - 0.1), -hv + 0.1, 0.36, r(4213), false, Y0);
}

const KILN_CLAD: RGB[] = ['#7f8f86', '#9aa3a8', '#8c3f34', '#6f7f95'].map(rgb);
const PACK_COLS: RGB[] = ['#d8b27a', '#cfa66c', '#e2c08a', '#c49a62'].map(rgb);

/**
 * Modern timber yard: two drying kilns along the back, rows of strapped lumber packages, a yellow travelling gantry
 * crane spanning the yard with a package on its hook, and a floodlight mast.
 */
export function buildTimberYard(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 97);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.concrete[era >= 5 ? 0 : 3]), 0, Y0);
  fence(f, -hu + 0.025, -hv + 0.025, hu - 0.025, hv - 0.025, 0.03, wc(P.steelDark), 0.26, Y0);

  // drying kilns along the back
  const clad = wc(tintCol(lot, pick(KILN_CLAD, r(4221)), 4222, 0.5));
  const kv0 = -hv + 0.07, kv1 = kv0 + 0.17, kh = 0.1;
  const nK = hu > 0.75 ? 3 : 2;
  const kw = (2 * hu - 0.16 - (nK - 1) * 0.02) / nK;
  for (let i = 0; i < nK; i++) {
    const ku0 = -hu + 0.08 + i * (kw + 0.02), ku1 = ku0 + kw;
    f.rbox(s, ku0, kv0, ku1, kv1, Y0, kh, clad, { top: shade(clad, 0.75) });
    f.barrelU(s, ku0 + 0.004, ku1 - 0.004, kv0, kv1, Y0 + kh, 0.03, wc(rgb('#a7adb2')), 6, 0, shade(clad, 0.9));
    f.face(s, (ku0 + ku1) / 2, kv1, 0, 1, -kw * 0.36, kw * 0.36, Y0, Y0 + kh * 0.82, wc(shade(clad, 0.6)), 0, 0.004);
    detail(f, () => f.box(m, (ku0 + ku1) / 2 + kw * 0.3, Y0 + kh + 0.02, (kv0 + kv1) / 2, 0.02, 0.03, 0.02, P.steelDark));
  }

  // lumber packages in two rows across the yard
  const pv = [kv1 + 0.11, kv1 + 0.11 + Math.min(0.2, (hv - kv1) * 0.42)];
  const nC = hu > 0.75 ? 5 : 3;
  const step = (2 * hu - 0.2) / nC;
  for (let j = 0; j < 2; j++) {
    for (let i = 0; i < nC; i++) {
      const cu = -hu + 0.1 + (i + 0.5) * step;
      const hgt = 1 + Math.floor(r(4230 + i + j * 7) * 3);
      for (let k = 0; k < hgt; k++) {
        const y = Y0 + k * 0.04;
        const col = wc(pick(PACK_COLS, r(4240 + i + j * 7 + k)));
        f.box(s, cu, y, pv[j], step * 0.8, 0.036, 0.07, col, { top: shade(col, 1.05) });
      }
      detail(f, () => {
        for (let k = 0; k < hgt; k++) f.box(s, cu - step * 0.22, Y0 + k * 0.04 + 0.008, pv[j] + 0.0355, 0.008, 0.02, 0.004, wc(rgb('#2f4a7a')));
      });
    }
  }

  // travelling gantry crane over the packages
  const gy = 0.34, gv = (pv[0] + pv[1]) / 2, gu = hu - 0.06;
  const yel = wc(P.yellow);
  for (const su of [-1, 1]) {
    f.box(m, su * gu, Y0, gv - 0.07, 0.016, gy - Y0, 0.016, yel);
    f.box(m, su * gu, Y0, gv + 0.07, 0.016, gy - Y0, 0.016, yel);
    f.box(m, su * gu, Y0, gv, 0.03, 0.012, 0.16, shade(yel, 0.8));
  }
  f.box(m, 0, gy, gv, 2 * gu + 0.016, 0.026, 0.16, yel, { top: shade(yel, 1.08) });
  const tu = (r(4223) - 0.5) * gu;
  f.box(m, tu, gy + 0.026, gv, 0.05, 0.022, 0.05, wc(shade(P.steel, 0.9)));
  detail(f, () => {
    f.box(m, tu, gy - 0.116, gv, 0.003, 0.116, 0.003, P.steelDark);
    for (const su of [-1, 1]) f.rbox(m, su * gu - 0.006, -hv + 0.04, su * gu + 0.006, hv - 0.04, Y0, 0.004, P.steelDark);
  });
  f.box(s, tu, gy - 0.15, gv, 0.12, 0.034, 0.06, wc(PACK_COLS[0]));
  // floodlight mast at the gate (stays on), forklift
  if (lit > 0) {
    detail(f, () => f.cyl(m, -gu + 0.04, Y0, hv - 0.06, 0.005, 0.2, P.steel, 5));
    f.box(f.b.e, -gu + 0.04, Y0 + 0.2, hv - 0.06, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 1 });
  }
  if (!boarded) {
    detail(f, () => {
      const fu = gu - 0.12, fv = hv - 0.07;
      f.box(s, fu, Y0 + 0.006, fv, 0.05, 0.026, 0.03, wc(rgb('#d0822f')));
      f.box(m, fu + 0.03, Y0, fv, 0.006, 0.05, 0.026, P.steelDark);
    });
  }
}

const CROWN_COLS: RGB[] = ['#5f8a4a', '#6e9a52', '#7f8f3e', '#b89a48'].map(rgb);
const LIVING_WOOD = rgb('#8a6a48');

/**
 * Astral living-wood grove: giant trees with seed pods that glow at night stand round a woven-wood dome hall on a
 * marble ring; a gilded harvest pylon and a stack of pale golden timber at the front.
 */
export function buildGroveHarvester(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 101);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f8f5a')), 0, Y0);

  // woven dome hall on a marble ring
  const hc = -0.06, vc = -hv + 0.27;
  f.cyl(s, hc, Y0, vc, 0.2, 0.006, wc(MARBLE), 12);
  const wood = wc(tintCol(lot, LIVING_WOOD, 4251, 0.5));
  f.dome(s, hc, Y0 + 0.006, vc, 0.16, wood, 10, 3, 0.85);
  // entrance porch with a warm door
  f.box(s, hc, Y0 + 0.006, vc + 0.15, 0.07, 0.07, 0.04, shade(wood, 0.85), { top: wc(GOLD) });
  if (lit > 0) f.face(f.b.e, hc, vc + 0.17, 0, 1, -0.022, 0.022, Y0 + 0.006, Y0 + 0.056, LAMP, 0.95, 0.002);
  else f.face(s, hc, vc + 0.17, 0, 1, -0.022, 0.022, Y0 + 0.006, Y0 + 0.056, DARK, 0, 0.002);
  detail(f, () => {
    // woven ribs over the dome
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI;
      const du = Math.cos(a) * 0.165, dv = Math.sin(a) * 0.165;
      strut(f, s, [hc - du, Y0 + 0.006, vc - dv], [hc, Y0 + 0.006 + 0.14, vc], 0.008, shade(wood, 0.7));
      strut(f, s, [hc, Y0 + 0.006 + 0.14, vc], [hc + du, Y0 + 0.006, vc + dv], 0.008, shade(wood, 0.7));
    }
  });

  // giant trees: tapering trunk, broad crown, a glowing seed pod under each crown
  const spots: [number, number][] = [[-hu + 0.14, 0.06], [hu - 0.14, hv - 0.24], [hu - 0.15, -hv + 0.15]];
  spots.forEach(([tu, tv], i) => {
    const k = 0.9 + r(4252 + i) * 0.25;
    const th = 0.28 * k;
    f.cyl(s, tu, Y0, tv, 0.032, th, wood, 6, 0.018);
    const crown = wc(pick(CROWN_COLS, r(4255 + i)));
    f.ellipsoid(s, tu, Y0 + th + 0.04, tv, 0.11 * k, 0.075 * k, 0.11 * k, crown, 8, 4);
    if (lit > 0) f.box(f.b.e, tu + 0.05 * k, Y0 + th - 0.035, tv, 0.016, 0.022, 0.016, rgb('#ffd27a'), { e: 1 });
    else f.box(s, tu + 0.05 * k, Y0 + th - 0.035, tv, 0.016, 0.022, 0.016, wc(rgb('#b8954a')));
  });

  // gilded harvest pylon and the day's timber
  const pu = 0.1, pv = hv - 0.12;
  f.cyl(s, pu, Y0, pv, 0.03, 0.02, wc(MARBLE), 6);
  f.cyl(s, pu, Y0 + 0.02, pv, 0.02, 0.22, wc(MARBLE), 4, 0.011);
  f.cyl(m, pu, Y0 + 0.16, pv, 0.022, 0.012, wc(GOLD), 6);
  glow(f, pu, Y0 + 0.24, pv, 0.018, 0.018, 0.018, lit, rgb('#ffe9b0'));
  logPile(f, -hu + 0.1, -0.06, hv - 0.06 - 0.1, 2, 0.02, wc(rgb('#c9a46a')));
  if (!boarded) {
    detail(f, () => {
      // seedling beds
      for (const [bu, bv] of [[pu + 0.1, pv - 0.04], [pu + 0.1, pv - 0.12]]) {
        f.rbox(s, bu - 0.05, bv - 0.025, bu + 0.05, bv + 0.025, Y0, 0.01, wc(rgb('#5a4a36')));
        for (const du of [-0.03, 0, 0.03]) f.cyl(s, bu + du, Y0 + 0.01, bv, 0.01, 0.025, wc(P.hedge), 4, 0);
      }
    });
  }
}

/* ================================================================================================ */
/* MINE                                                                                             */
/* ================================================================================================ */

/**
 * Early mine: a grassy hill at the back with a timbered adit and a torch, bell pits in the yard (spoil rings round a
 * dark shaft mouth), a windlass over one, spoil cones, an ore cart and a tree on the slope.
 */
export function buildBellPit(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 103);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(EARTH), 0, Y0);

  // hill
  const hr = 0.28, hc = -0.06, vc = -hv + 0.31, hs = 0.55;
  const hillY = (du: number, dv: number): number => Y0 + hs * Math.sqrt(Math.max(0, hr * hr - du * du - dv * dv));
  f.dome(s, hc, Y0, vc, hr, wc(rgb('#7f8a4e')), 10, 3, hs);
  // rock outcrops breaking the turf
  f.box(s, hc - 0.12, hillY(-0.12, -0.04) - 0.03, vc - 0.04, 0.08, 0.06, 0.06, wc(P.slate), { rotY: 0.4 });
  f.box(s, hc + 0.1, hillY(0.1, -0.07) - 0.025, vc - 0.07, 0.06, 0.05, 0.05, wc(shade(P.slate, 1.12)), { rotY: -0.3 });
  // adit portal standing at the foot of the hill
  const timb = wc(P.timber);
  const au = hc, av = vc + hr - 0.015;
  f.box(s, au - 0.04, Y0, av, 0.016, 0.09, 0.04, timb);
  f.box(s, au + 0.04, Y0, av, 0.016, 0.09, 0.04, timb);
  f.box(s, au, Y0 + 0.09, av, 0.1, 0.016, 0.044, shade(timb, 1.1));
  f.face(s, au, av + 0.02, 0, 1, -0.032, 0.032, Y0, Y0 + 0.09, DARK, 0, 0.002);
  glow(f, au + 0.058, Y0 + 0.06, av + 0.018, 0.012, 0.018, 0.012, lit, FIRE);
  if (lit > 0) detail(f, () => f.box(m, au + 0.058, Y0 + 0.03, av + 0.018, 0.004, 0.03, 0.004, P.timber));

  // bell pits: spoil rings round a dark shaft mouth
  const pits: [number, number][] = [[hu - 0.17, 0.06], [-hu + 0.3, hv - 0.12]];
  pits.forEach(([pu, pv], i) => {
    f.cyl(s, pu, Y0, pv, 0.062, 0.024, wc(shade(EARTH, 0.85 + i * 0.06)), 8, 0.042, DARK);
  });
  // windlass over the first pit
  const [wu, wv] = pits[0];
  f.box(s, wu - 0.05, Y0, wv, 0.012, 0.075, 0.012, timb);
  f.box(s, wu + 0.05, Y0, wv, 0.012, 0.075, 0.012, timb);
  f.hcylU(s, wu - 0.044, wu + 0.044, wv, Y0 + 0.068, 0.01, wc(P.woodLight), 6, true);
  detail(f, () => {
    f.box(m, wu + 0.062, Y0 + 0.058, wv, 0.012, 0.004, 0.004, P.timber);
    f.box(m, wu, Y0 + 0.024, wv, 0.002, 0.044, 0.002, P.steelDark);
  });
  // horse whim (gin) winding the second pit: trodden ring, post, drum and a little conical roof on the post
  const gu = -hu + 0.16, gv = 0.2;
  f.cyl(s, gu, Y0, gv, 0.085, 0.003, wc(TRAMPLED), 10);
  f.box(s, gu, Y0 + 0.003, gv, 0.014, 0.12, 0.014, timb);
  f.cyl(s, gu, Y0 + 0.05, gv, 0.036, 0.03, wc(P.woodLight), 8);
  f.cyl(s, gu, Y0 + 0.123, gv, 0.05, 0.045, wc(shade(P.thatch, 0.9)), 8, 0.004);
  strut(f, s, [gu, Y0 + 0.045, gv], [gu + 0.08, Y0 + 0.04, gv + 0.02], 0.008, timb);
  detail(f, () => {
    const [pu, pv] = pits[1];
    strut(f, m, [gu + 0.03, Y0 + 0.065, gv + 0.02], [pu, Y0 + 0.03, pv], 0.002, P.steelDark);
    f.ellipsoid(s, gu + 0.08, Y0 + 0.032, gv + 0.03, 0.016, 0.014, 0.028, wc(rgb('#7a5a3e')), 6, 3);
    f.box(s, gu + 0.08, Y0 + 0.032, gv + 0.06, 0.012, 0.014, 0.014, wc(rgb('#6a4a32')));
  });
  // spoil cones and ore cart
  f.cyl(s, hu - 0.12, Y0, hv - 0.32, 0.055, 0.05, wc(rgb('#8f8478')), 6, 0.006);
  f.cyl(s, -hu + 0.13, Y0, hv - 0.12, 0.045, 0.04, wc(rgb('#7d7469')), 6, 0.005);
  f.box(s, au + 0.02, Y0 + 0.012, av + 0.14, 0.05, 0.03, 0.04, wc(P.wood), { top: wc(rgb('#6f6a62')) });
  if (!boarded) {
    detail(f, () => {
      for (const du of [-0.016, 0.016]) f.rbox(m, au + du - 0.002, av + 0.04, au + du + 0.002, hv - 0.05, Y0, 0.004, P.timber);
      for (const dv of [-0.02, 0.02]) f.hcylU(m, au - 0.008, au + 0.048, av + 0.14 + dv, Y0 + 0.01, 0.009, P.steelDark, 5, true);
      cargoCrates(f, hu - 0.3, hv - 0.12, Y0, seed, { count: 2, scale: 0.55, barrels: true });
    });
  }
  f.tree(hc + 0.15, vc + 0.04, 0.32, r(4301), false, hillY(0.15, 0.04) - 0.012);
}

/**
 * Colliery pithead: a headframe (timber in era 3, steel from era 4) with back-leg struts and twin sheaves over the
 * shaft, a brick winding house with tall windows and its chimney, a conical spoil tip and tubs on the track.
 */
export function buildPithead(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 107);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6a645c')), 0, Y0);

  // conical spoil tip, back right
  const tr = Math.min(0.17, hu * 0.34);
  f.cyl(s, hu - 0.05 - tr, Y0, -hv + 0.05 + tr, tr, 0.22, wc(rgb('#3f3b38')), 10, 0.014);

  // winding house, back left, with its chimney
  const brick = wc(tintCol(lot, pick(P.bricks, r(4311)), 4312, 0.7));
  const wu0 = -hu + 0.07, wu1 = wu0 + Math.min(0.3, hu * 0.6), wv0 = -hv + 0.08, wv1 = wv0 + 0.17;
  const base = plinth(f, wu0, wv0, wu1, wv1, Y0, 0.016, wc(P.limestone[3]), 0.004);
  const wallH = 0.12;
  f.rbox(s, wu0, wv0, wu1, wv1, base, wallH, brick, { top: shade(brick, 0.7) });
  windowRows(f, wu0, wv0, wu1, wv1, 0, [base + 0.02], seed, { bays: 3, wFrac: 0.42, winH: 0.075, lit: lit * 0.8, lintel: wc(P.limestone[2]), noFloors: true });
  windowRows(f, wu0, wv0, wu1, wv1, 1, [base + 0.02], seed + 1, { bays: 2, wFrac: 0.42, winH: 0.075, lit: lit * 0.8, noFloors: true });
  pitchedRoof(f, wu0, wv0, wu1, wv1, base + wallH, 0.06, wc(P.slateDark), { kind: 'hip', overhang: 0.014, trim: shade(brick, 0.7) });
  const cu = wu0 + 0.035, cv = wv0 - 0.0;
  f.box(s, cu, Y0, cv + 0.002, 0.06, 0.05, 0.05, wc(P.limestone[3]), { top: shade(brick, 0.8) });
  f.cyl(s, cu, Y0 + 0.05, cv + 0.002, 0.026, 0.4, brick, 8, 0.019);
  detail(f, () => f.cyl(s, cu, Y0 + 0.45, cv + 0.002, 0.023, 0.012, shade(brick, 0.6), 8));

  // headframe over the shaft, front middle
  const hx = Math.min(0.12, hu * 0.24), hz = 0.14, H = 0.36;
  const frame = wc(era <= 3 ? rgb('#6b4a30') : pick([rgb('#7a3b2e'), P.steelDark, rgb('#3f5d6e')], r(4313)));
  const bat = era <= 3 ? s : m;
  const lw = era <= 3 ? 0.018 : 0.014;
  for (const du of [-0.045, 0.045]) for (const dv of [-0.035, 0.035]) f.box(bat, hx + du, Y0, hz + dv, lw, H, lw, frame);
  f.box(bat, hx, Y0 + H, hz, 0.11, 0.016, 0.09, shade(frame, 1.1));
  f.box(bat, hx, Y0 + H * 0.5, hz, 0.1, 0.012, 0.08, frame);
  // back-leg struts toward the winding house
  for (const du of [-0.045, 0.045]) strut(f, bat, [hx + du, Y0 + H, hz - 0.035], [hx + du * 0.8, Y0, hz - 0.24], lw, shade(frame, 0.9));
  // twin sheaves
  const sy = Y0 + H + 0.016 + 0.04;
  for (const du of [-0.024, 0.024]) f.hcylU(m, hx + du - 0.004, hx + du + 0.004, hz, sy, 0.04, wc(era <= 3 ? P.steelDark : P.yellow), 10, true);
  glow(f, hx, sy + 0.045, hz, 0.012, 0.012, 0.012, lit, rgb('#ff6a4a'));
  detail(f, () => {
    // cross bracing and the ropes down to the winding house
    for (const du of [-0.045, 0.045]) {
      strut(f, bat, [hx + du, Y0, hz - 0.035], [hx + du, Y0 + H * 0.5, hz + 0.035], 0.006, frame);
      strut(f, bat, [hx + du, Y0 + H * 0.5, hz - 0.035], [hx + du, Y0 + H, hz + 0.035], 0.006, frame);
    }
    for (const du of [-0.024, 0.024]) strut(f, m, [hx + du, sy + 0.035, hz - 0.01], [Math.min(wu1 - 0.02, hx + du), base + wallH * 0.8, wv1 + 0.004], 0.003, P.steelDark);
  });
  // banksman's cabin at the foot of the frame
  f.box(s, hx + 0.09, Y0, hz + 0.02, 0.06, 0.05, 0.05, wc(P.limestone[2]), { top: wc(P.slateDark) });

  // track and tubs toward the front
  f.box(s, hx, Y0 + 0.008, hv - 0.12, 0.04, 0.028, 0.05, wc(P.steelDark), { top: wc(COAL) });
  f.box(s, hx, Y0 + 0.008, hv - 0.06, 0.04, 0.028, 0.05, wc(P.steelDark), { top: wc(COAL) });
  if (!boarded) {
    detail(f, () => {
      for (const du of [-0.014, 0.014]) f.rbox(m, hx + du - 0.002, hz + 0.05, hx + du + 0.002, hv - 0.03, Y0, 0.004, P.steel);
      cargoCrates(f, -hu + 0.14, hv - 0.08, Y0, seed + 3, { count: 2, scale: 0.6 });
    });
  }
}

const ROCK_TOP: RGB[] = ['#c9b38a', '#b9a888', '#c4a77a'].map(rgb);

/**
 * Open-pit quarry: three stepped terraces cut down to a pit floor with a pond, a haul truck on a bench, a conveyor
 * up to a crusher with a hopper, an ore stockpile and a floodlight. Terraces are one skin (tops and risers), no
 * buried boxes. In eras 2–3 it is a stone quarry instead: pale limestone or marble benches, an ox cart with a block,
 * a timber shear-leg crane over the pit, stacked cut blocks and a lantern.
 */
export function buildOpenPit(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 109);
  const { hu, hv, r, era } = lot;
  // before the motor age it is a stone quarry: pale cut faces, ox cart, shear-leg crane, cut blocks
  const ancient = era <= 3;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.gravel), 0, Y0);
  const top = wc(ancient ? pick([P.limestone[0], P.limestone[2], P.marble[1]], r(4321)) : pick(ROCK_TOP, r(4321)));
  const riser = wc(shade(top, 0.72));

  // terraces: rect k is inset 0.075*k; level k top at hk, from the rim (0.08) down to the floor
  const U0 = -hu + 0.05, U1 = hu - 0.05, V0 = -hv + 0.05, V1 = hv - 0.25;
  const levels = [Y0 + 0.08, Y0 + 0.053, Y0 + 0.027];
  const rect = (k: number): [number, number, number, number] => [U0 + 0.075 * k, V0 + 0.075 * k, U1 - 0.075 * k, V1 - 0.075 * k];
  // outer walls of the rim
  {
    const [a0, b0, a1, b1] = rect(0);
    const um = (a0 + a1) / 2, vm = (b0 + b1) / 2;
    f.face(s, um, b1, 0, 1, -(a1 - a0) / 2, (a1 - a0) / 2, Y0, levels[0], riser);
    f.face(s, um, b0, 0, -1, -(a1 - a0) / 2, (a1 - a0) / 2, Y0, levels[0], riser);
    f.face(s, a1, vm, 1, 0, -(b1 - b0) / 2, (b1 - b0) / 2, Y0, levels[0], riser);
    f.face(s, a0, vm, -1, 0, -(b1 - b0) / 2, (b1 - b0) / 2, Y0, levels[0], riser);
  }
  for (let k = 0; k < 3; k++) {
    const [a0, b0, a1, b1] = rect(k);
    const [c0, d0, c1, d1] = rect(k + 1);
    const y = levels[k];
    const col = k % 2 === 0 ? top : shade(top, 0.92);
    // the bench (ring of four strips)
    f.flat(s, a0, d1, a1, b1, y, col);
    f.flat(s, a0, b0, a1, d0, y, col);
    f.flat(s, a0, d0, c0, d1, y, col);
    f.flat(s, c1, d0, a1, d1, y, col);
    // inward-facing riser down to the next level (or the floor)
    const yb = k < 2 ? levels[k + 1] : Y0 + 0.002;
    const um = (c0 + c1) / 2, vm = (d0 + d1) / 2;
    f.face(s, um, d1, 0, -1, -(c1 - c0) / 2, (c1 - c0) / 2, yb, y, riser);
    f.face(s, um, d0, 0, 1, -(c1 - c0) / 2, (c1 - c0) / 2, yb, y, riser);
    f.face(s, c1, vm, -1, 0, -(d1 - d0) / 2, (d1 - d0) / 2, yb, y, riser);
    f.face(s, c0, vm, 1, 0, -(d1 - d0) / 2, (d1 - d0) / 2, yb, y, riser);
  }
  const [p0, q0, p1, q1] = rect(3);
  f.flat(s, p0, q0, p1, q1, Y0 + 0.002, wc(rgb('#8c7a60')));
  const pw = Math.min(0.08, (p1 - p0) * 0.3);
  f.flat(f.b.g, p0 + 0.02, q0 + 0.02, p0 + 0.02 + pw, q0 + 0.02 + pw * 0.7, Y0 + 0.005, wc(rgb('#6f9a8c')));

  const [, , , b1a] = rect(0);
  const [, , , d1a] = rect(1);
  const tv = (b1a + d1a) / 2, tu = (r(4322) - 0.5) * (U1 - U0) * 0.5;
  const ty = levels[0];
  if (ancient) {
    // ox cart with a block on the first bench, shear-leg crane over the pit, cut blocks stacked at the front
    f.box(s, tu, ty + 0.014, tv, 0.08, 0.01, 0.045, wc(P.wood));
    f.box(s, tu, ty + 0.024, tv, 0.04, 0.03, 0.032, top, { top: shade(top, 1.06) });
    detail(f, () => {
      f.hcylV(s, tv - 0.028, tv + 0.028, tu, ty + 0.014, 0.014, wc(P.timber), 6, true);
      f.ellipsoid(s, tu + 0.08, ty + 0.026, tv, 0.026, 0.016, 0.014, wc(rgb('#8a6a4a')), 6, 3);
    });
    const [, d0b] = rect(1);
    const cu = (U0 + U1) / 2 - 0.1, cvb = (V0 + d0b) / 2;
    const ay = levels[0] + 0.2, apex: V3 = [cu, ay, cvb + 0.08];
    strut(f, s, [cu - 0.05, levels[0], cvb], apex, 0.012, wc(P.timber));
    strut(f, s, [cu + 0.05, levels[0], cvb], apex, 0.012, wc(P.timber));
    detail(f, () => {
      f.box(m, cu, Y0 + 0.07, cvb + 0.08, 0.002, ay - Y0 - 0.07, 0.002, P.steelDark);
      strut(f, m, apex, [cu, levels[0], cvb - 0.06], 0.003, P.steelDark);
    });
    f.box(s, cu, Y0 + 0.04, cvb + 0.08, 0.035, 0.03, 0.035, top, { top: shade(top, 1.06) });
    const bu = hu - 0.16, bv = hv - 0.13;
    for (let k = 0; k < 3; k++) f.box(s, bu - 0.05 + k * 0.05, Y0, bv, 0.044, 0.04, 0.06, shade(top, 1.04 - k * 0.04), { top: shade(top, 1.1) });
    f.box(s, bu - 0.025, Y0 + 0.04, bv, 0.044, 0.036, 0.06, shade(top, 0.98), { top: shade(top, 1.1) });
    // rubble heap at the front left, lantern on a post at the gate
    f.cyl(s, -hu + 0.14, Y0, hv - 0.12, 0.075, 0.05, wc(shade(top, 0.85)), 7, 0.008);
    if (lit > 0) {
      detail(f, () => f.box(m, 0.0, Y0, hv - 0.06, 0.008, 0.08, 0.008, P.timber));
      f.box(f.b.e, 0.0, Y0 + 0.08, hv - 0.06, 0.016, 0.018, 0.016, FIRE, { e: 1 });
    }
    return;
  }

  // haul truck on the first bench (front)
  const yel = wc(P.yellow);
  f.box(s, tu, ty + 0.012, tv, 0.085, 0.028, 0.05, yel, { top: wc(rgb('#a08a6a')) });
  f.box(s, tu + 0.055, ty + 0.012, tv, 0.03, 0.036, 0.046, shade(yel, 0.9), { top: wc(P.steelDark) });
  detail(f, () => {
    for (const du of [-0.025, 0.045]) f.hcylV(m, tv - 0.03, tv + 0.03, tu + du, ty + 0.012, 0.012, P.steelDark, 6, true);
  });

  // crusher and hopper at the front right, conveyor up from the pit floor
  const cu = hu - 0.14, cv = hv - 0.13;
  f.box(s, cu, Y0, cv, 0.13, 0.1, 0.1, wc(P.concrete[1]), { top: wc(P.concrete[3]) });
  f.cyl(m, cu, Y0 + 0.1, cv, 0.03, 0.05, wc(P.steel), 6, 0.06);
  strut(f, m, [(p0 + p1) / 2 + 0.05, Y0 + 0.01, (q0 + q1) / 2], [cu - 0.02, Y0 + 0.15, cv - 0.02], 0.022, wc(P.steelDark));
  glow(f, cu - 0.067, Y0 + 0.075, cv, 0.006, 0.014, 0.03, lit, rgb('#fff1c9'));
  // ore stockpile at the front left
  f.cyl(s, -hu + 0.14, Y0, hv - 0.12, 0.085, 0.085, wc(shade(top, 0.85)), 8, 0.008);
  // floodlight mast
  if (lit > 0) {
    detail(f, () => f.cyl(m, 0.0, Y0, hv - 0.06, 0.005, 0.2, P.steel, 5));
    f.box(f.b.e, 0.0, Y0 + 0.2, hv - 0.06, 0.03, 0.012, 0.03, rgb('#fff1c9'), { e: 1 });
  }
  if (!boarded) detail(f, () => f.box(s, -0.1, Y0 + 0.006, hv - 0.08, 0.06, 0.03, 0.035, wc(P.white), { top: wc(P.red) }));
}

const CRYSTAL_COLS: RGB[] = ['#ddd6e6', '#d8bcc8', '#b8a8cc', '#e6e0d2'].map(rgb);

/** Crystal shard: a 5-sided pyramid from a horizontal ring at (u, y, v) to a (leaning) tip. */
function shard(f: Frame, bat: GeoBatch, u: number, y: number, v: number, tip: V3, r: number, col: RGB, e = 0): void {
  const n = 5;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    f.tri(bat, [u + Math.cos(a0) * r, y, v + Math.sin(a0) * r], tip, [u + Math.cos(a1) * r, y, v + Math.sin(a1) * r], i % 2 ? shade(col, 0.88) : col, e);
  }
}

/**
 * Astral crystal extractor: a rocky crystal outcrop under a three-legged gilded rig whose crown holds a drill column
 * and a glowing ring; a domed marble control pavilion on a hexagonal plinth; gilded ore crates.
 */
export function buildCrystalRig(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 113);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#aaa5b2')), 0, Y0);
  const g = f.b.g;
  const oc = 0.04, ov = -hv + 0.3;
  f.dome(s, oc, Y0, ov, 0.19, wc(rgb('#77727e')), 8, 2, 0.4);
  // crystal shards out of the outcrop
  const shards: [number, number, number, number, number][] = [
    [0, 0, 0.3, 0.035, 0],
    [-0.08, 0.03, 0.17, 0.026, -0.04],
    [0.08, -0.02, 0.2, 0.028, 0.05],
    [0.03, 0.09, 0.14, 0.022, 0.03],
    [-0.05, -0.08, 0.15, 0.024, -0.02],
  ];
  shards.forEach(([du, dv, h, rr, lean], i) => {
    const col = wc(pick(CRYSTAL_COLS, r(4331 + i)));
    const base = Y0 + 0.04;
    const tip: V3 = [oc + du + lean, base + h, ov + dv + lean * 0.5];
    // the central shard is the glowing core while the rig runs
    if (i === 0 && lit > 0) shard(f, f.b.e, oc + du, base, ov + dv, tip, rr, rgb('#f2e4ff'), 0.95);
    else shard(f, g, oc + du, base, ov + dv, tip, rr, col);
  });

  // gilded tripod rig over the outcrop
  const gold = wc(GOLD);
  const cy = Y0 + 0.42;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    strut(f, m, [oc + Math.cos(a) * 0.22, Y0, ov + Math.sin(a) * 0.2], [oc + Math.cos(a) * 0.04, cy, ov + Math.sin(a) * 0.04], 0.018, gold);
  }
  f.cyl(m, oc, cy - 0.01, ov, 0.06, 0.03, gold, 8);
  f.cyl(m, oc, cy + 0.02, ov, 0.03, 0.05, wc(MARBLE), 6, 0.012);
  f.cyl(m, oc, Y0 + 0.33, ov, 0.012, cy - 0.01 - (Y0 + 0.33), wc(P.steel), 6);
  if (lit > 0) f.cyl(f.b.e, oc, cy + 0.006, ov, 0.062, 0.008, rgb('#ffe2a0'), 8, 0.062, undefined, 1);

  // control pavilion on a hexagonal plinth at the front left
  const pu = -hu + 0.17, pv = hv - 0.17;
  f.cyl(s, pu, Y0, pv, 0.11, 0.02, wc(MARBLE), 6);
  f.cyl(s, pu, Y0 + 0.02, pv, 0.06, 0.07, wc(shade(MARBLE, 0.96)), 6);
  f.dome(s, pu, Y0 + 0.09, pv, 0.062, gold, 6, 2, 0.8);
  if (lit > 0) f.face(f.b.e, pu, pv + 0.052, 0, 1, -0.022, 0.022, Y0 + 0.045, Y0 + 0.07, rgb('#ffe2a0'), 0.9, 0.003);
  else f.face(s, pu, pv + 0.052, 0, 1, -0.022, 0.022, Y0 + 0.045, Y0 + 0.07, P.winDay, 0, 0.003);
  // crates and a hover sledge
  if (!boarded) {
    detail(f, () => {
      cargoCrates(f, hu - 0.15, hv - 0.1, Y0, seed, { count: 3, scale: 0.6 });
      f.box(s, hu - 0.16, Y0 + 0.02, hv - 0.24, 0.08, 0.012, 0.05, wc(MARBLE), { top: gold });
    });
  }
}

/* ================================================================================================ */
/* FORGE                                                                                            */
/* ================================================================================================ */

/**
 * Founding-era bloomery: a round daub hut with a conical thatch roof, a clay shaft furnace under an open thatched
 * shelter (glowing tap hole and throat while it burns), charcoal and ore heaps, a slag pile, an anvil stone and a
 * pile of firewood.
 */
export function buildBloomery(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 127);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(EARTH), 0, Y0);
  const thatch = wc(shade(P.thatch, 0.9 + r(4401) * 0.15));
  const timb = wc(P.timber);

  // round hut, back left
  const hc = -hu + 0.19, hvc = -hv + 0.19;
  const daub = wc(tintCol(lot, P.stucco[2], 4402, 0.5));
  f.cyl(s, hc, Y0, hvc, 0.11, 0.065, daub, 8);
  f.cyl(s, hc, Y0 + 0.062, hvc, 0.14, 0.12, thatch, 8, 0.004);
  f.box(s, hc, Y0, hvc + 0.105, 0.042, 0.052, 0.016, timb);
  f.face(s, hc, hvc + 0.113, 0, 1, -0.015, 0.015, Y0, Y0 + 0.046, DARK, 0, 0.002);

  // furnace shelter: four posts and a thatched gable
  const fu = 0.1, fv = 0.0;
  const sw = 0.12, sd = 0.09, sh = 0.16;
  for (const du of [-sw, sw]) for (const dv of [-sd, sd]) f.box(s, fu + du, Y0, fv + dv, 0.012, sh, 0.012, timb);
  f.gable(s, fu, Y0 + sh, fv, sw * 2 + 0.02, sd * 2 + 0.02, 0.065, thatch, true, 0.02);
  // clay shaft furnace
  const clay = wc(CLAY);
  f.cyl(s, fu, Y0, fv, 0.05, 0.12, clay, 8, 0.03, wc(shade(CLAY, 0.6)));
  if (lit > 0) {
    f.box(f.b.e, fu, Y0, fv + 0.046, 0.022, 0.024, 0.006, FIRE, { e: 1 });
    f.cyl(f.b.e, fu, Y0 + 0.12, fv, 0.018, 0.006, EMBER, 6, 0.018, undefined, 0.95);
  } else {
    f.box(s, fu, Y0, fv + 0.046, 0.022, 0.024, 0.006, DARK);
  }
  detail(f, () => {
    // bellows behind the furnace
    for (const du of [-0.03, 0.03]) f.box(s, fu + du, Y0, fv - 0.075, 0.026, 0.016, 0.04, wc(rgb('#6b4a30')), { top: wc(rgb('#8a6a48')) });
    // tuyere
    f.box(m, fu, Y0 + 0.012, fv - 0.05, 0.008, 0.008, 0.03, wc(CLAY));
  });

  // heaps: charcoal, ore, slag
  f.cyl(s, hu - 0.13, Y0, -hv + 0.15, 0.075, 0.06, wc(COAL), 8, 0.006);
  f.cyl(s, hu - 0.12, Y0, 0.18, 0.05, 0.04, wc(rgb('#8c4a32')), 6, 0.005);
  f.cyl(s, -0.06, Y0, hv - 0.12, 0.045, 0.026, wc(rgb('#3d3f46')), 6, 0.008);
  // anvil stone and the firewood pile
  f.box(s, fu - 0.02, Y0, fv + 0.16, 0.04, 0.03, 0.03, wc(P.slate), { top: wc(P.steelDark) });
  logPile(f, -hu + 0.07, -hu + 0.07 + Math.min(0.2, hu * 0.4), hv - 0.14, 2, 0.016, wc(rgb('#7a5a3a')));
  if (!boarded) {
    detail(f, () => {
      f.box(m, fu - 0.02, Y0 + 0.03, fv + 0.16, 0.03, 0.006, 0.012, P.steelDark);
      f.cyl(s, fu + 0.06, Y0, fv + 0.17, 0.016, 0.022, wc(CLAY), 6);
      f.box(s, hu - 0.2, Y0, hv - 0.08, 0.05, 0.03, 0.03, wc(rgb('#9a7a50')), { top: wc(rgb('#5a4a36')) });
    });
  }
  if (era <= 1 || r(4403) < 0.6) f.tree(hu - 0.1, hv - 0.1, 0.36, r(4404), false, Y0);
}

/**
 * Hammer smithy: a stone (later brick) smithy beside a mill race; the waterwheel's axle runs into the yard where its
 * cams lift the helve of a trip hammer under an open lean-to. A tall chimney, a glowing hearth door and a lamp.
 */
export function buildHammerSmithy(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 131);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? P.paving : rgb('#8f877a')), 0, Y0);
  const sg = lot.waterSides[3] && !lot.waterSides[1] ? -1 : 1;
  const stone = wc(P.limestone[3]);
  const race = millRace(f, hu, hv, sg, stone);

  // smithy hall at the back
  const wall = wc(era <= 2 ? tintCol(lot, P.limestone[1], 4411, 0.5) : tintCol(lot, pick(P.bricks, r(4412)), 4413, 0.7));
  const [su0, su1] = span(-sg * (hu - 0.07), race.inner - sg * 0.06);
  const sv0 = -hv + 0.08, sv1 = sv0 + Math.min(0.22, hv * 0.44);
  const wallH = FLOOR_H * 1.1;
  f.rbox(s, su0, sv0, su1, sv1, Y0, wallH, wall, { top: shade(wall, 0.7) });
  windowRows(f, su0, sv0, su1, sv1, 0, [Y0 + 0.03], seed, { bays: 3, wFrac: 0.38, winH: 0.04, lit: lit * 0.7, lintel: stone, noFloors: true });
  const roofCol = wc(era <= 2 ? P.terracottaDark : P.slateDark);
  const roofTop = pitchedRoof(f, su0, sv0, su1, sv1, Y0 + wallH, 0.07, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.016, trim: shade(wall, 0.75), gableWall: wall });
  // chimney straddling the back wall at the far end
  const chu = sg > 0 ? su0 + 0.05 : su1 - 0.05;
  f.box(s, chu, Y0, sv0 + 0.01, 0.05, roofTop - Y0 + 0.06, 0.05, shade(wall, 0.85), { top: wc(COAL) });
  glow(f, chu, roofTop + 0.06, sv0 + 0.01, 0.026, 0.006, 0.026, lit, EMBER);
  // hearth door glowing on the front
  const dm = (su0 + su1) / 2;
  f.face(s, dm, sv1, 0, 1, -0.036, 0.036, Y0, Y0 + 0.072, stone, 0, 0.003);
  if (lit > 0) f.face(f.b.e, dm, sv1, 0, 1, -0.027, 0.027, Y0, Y0 + 0.062, EMBER, 0.95, 0.006);
  else f.face(s, dm, sv1, 0, 1, -0.027, 0.027, Y0, Y0 + 0.062, DARK, 0, 0.006);

  // waterwheel in the race at the front, axle across to the trip hammer
  const wr = 0.068;
  const wu = (race.c0 + race.c1) / 2, wv = Math.min(hv - 0.14, sv1 + 0.16), wy = Y0 + wr + 0.008;
  waterWheel(f, wu, wv, wy, wr, wc(rgb('#5e4630')), P.steelDark);
  const hammerU = race.inner - sg * 0.13;
  const [au0, au1] = span(hammerU, wu);
  f.hcylU(s, au0, au1, wv, wy, 0.012, wc(P.timber), 6, true);
  // trip hammer: pivot posts, helve along v, head over the anvil
  const timb = wc(P.timber);
  f.box(s, hammerU - 0.02, Y0, wv - 0.05, 0.012, 0.06, 0.012, timb);
  f.box(s, hammerU + 0.02, Y0, wv - 0.05, 0.012, 0.06, 0.012, timb);
  strut(f, s, [hammerU, wy + 0.016, wv + 0.004], [hammerU, Y0 + 0.05, wv - 0.05], 0.012, timb);
  strut(f, s, [hammerU, Y0 + 0.05, wv - 0.05], [hammerU, Y0 + 0.045, wv - 0.11], 0.012, timb);
  f.box(m, hammerU, Y0 + 0.022, wv - 0.115, 0.026, 0.03, 0.026, P.steelDark);
  f.box(s, hammerU, Y0, wv - 0.115, 0.04, 0.02, 0.04, wc(P.slate), { top: P.steelDark });
  // open lean-to over the hammer
  const [lu0, lu1] = span(hammerU - sg * 0.07, race.inner - sg * 0.004);
  const lv0 = Math.max(wv - 0.17, sv1 + 0.012), lv1 = wv + 0.03;
  f.quad(s, [lu0, Y0 + 0.13, lv1], [lu1, Y0 + 0.13, lv1], [lu1, Y0 + 0.16, lv0], [lu0, Y0 + 0.16, lv0], roofCol);
  f.quad(s, [lu0, Y0 + 0.155, lv0], [lu1, Y0 + 0.155, lv0], [lu1, Y0 + 0.125, lv1], [lu0, Y0 + 0.125, lv1], shade(roofCol, 0.55));
  for (const pu of [lu0 + 0.008, lu1 - 0.008]) {
    f.box(s, pu, Y0, lv1 - 0.008, 0.01, 0.125, 0.01, timb);
    f.box(s, pu, Y0, lv0 + 0.008, 0.01, 0.152, 0.01, timb);
  }
  if (!boarded) {
    detail(f, () => {
      // rack of iron bars and a cart wheel against the smithy
      const ru = sg > 0 ? su0 + 0.12 : su1 - 0.12;
      f.box(s, ru, Y0, sv1 + 0.02, 0.08, 0.05, 0.012, timb);
      for (const du of [-0.024, 0, 0.024]) f.box(m, ru + du, Y0 + 0.01, sv1 + 0.03, 0.004, 0.05, 0.004, P.steelDark);
      f.hcylV(s, sv1 + 0.01, sv1 + 0.018, ru + 0.08 * -sg, Y0 + 0.03, 0.03, wc(P.wood), 8, true);
      cargoCrates(f, -sg * (hu - 0.15), hv - 0.08, Y0, seed + 3, { count: 2, scale: 0.6, barrels: true });
    });
  }
}

/**
 * Steelworks: a blast furnace (brick hearth, steel bosh and stack, top with bleeder pipes) with two domed hot-blast
 * stoves, a downcomer to the dust catcher and an inclined skip hoist; a long clad cast house along the front with
 * glowing doors. Era 5 trades the rust for pale enamel and gold bands.
 */
export function buildSteelworks(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 137);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt), 0, Y0);
  const astral = era >= 5;
  const shell = wc(astral ? rgb('#d9d4c8') : pick([rgb('#6e4a3a'), rgb('#5a5f66'), rgb('#7a5a42')], r(4421)));
  const band = wc(astral ? GOLD : P.steelDark);

  // blast furnace, back right
  const bu = Math.min(hu - 0.16, 0.2), bv = -hv + 0.19;
  f.cyl(s, bu, Y0, bv, 0.08, 0.06, wc(pick(P.bricks, r(4422))), 10);
  f.cyl(m, bu, Y0 + 0.06, bv, 0.08, 0.07, shell, 10, 0.064);
  f.cyl(m, bu, Y0 + 0.13, bv, 0.064, 0.17, shell, 10, 0.046);
  f.cyl(m, bu, Y0 + 0.3, bv, 0.034, 0.045, shade(shell, 0.85), 8, 0.03);
  f.cyl(m, bu, Y0 + 0.2, bv, 0.058, 0.01, band, 10);
  for (const du of [-0.022, 0.022]) f.cyl(m, bu + du, Y0 + 0.345, bv, 0.006, 0.07, P.steelDark, 5);
  // tap hole glow at the hearth front
  if (lit > 0) f.box(f.b.e, bu, Y0, bv + 0.082, 0.03, 0.03, 0.01, FIRE, { e: 1 });
  else f.box(s, bu, Y0, bv + 0.082, 0.03, 0.03, 0.01, DARK);

  // hot-blast stoves and dust catcher, to the -u side of the furnace
  for (let i = 0; i < 2; i++) {
    const su = bu - 0.15 - i * 0.1, sv = bv - 0.04;
    f.cyl(m, su, Y0, sv, 0.042, 0.24, shell, 8);
    f.dome(m, su, Y0 + 0.24, sv, 0.042, shade(shell, 0.9), 8, 2, 0.8);
  }
  const du0 = bu - 0.1, dv0 = bv + 0.09;
  f.cyl(m, du0, Y0 + 0.04, dv0, 0.03, 0.1, shade(shell, 0.95), 8, 0.03);
  f.cyl(m, du0, Y0, dv0, 0.006, 0.04, P.steelDark, 4, 0.02);
  strut(f, m, [bu - 0.02, Y0 + 0.33, bv + 0.01], [du0, Y0 + 0.14, dv0], 0.016, band);
  // inclined skip hoist from the yard to the furnace top
  strut(f, m, [bu + 0.03, Y0 + 0.33, bv + 0.02], [Math.min(hu - 0.06, bu + 0.2), Y0, bv + 0.24], 0.022, wc(P.steelDark));
  detail(f, () => {
    // bustle pipe and stove connections
    f.cyl(m, bu, Y0 + 0.08, bv, 0.09, 0.008, P.steelDark, 10);
    for (let i = 0; i < 2; i++) strut(f, m, [bu - 0.15 - i * 0.1, Y0 + 0.08, bv - 0.04], [bu - 0.08, Y0 + 0.084, bv - 0.02], 0.008, P.steelDark);
  });

  // cast house along the front
  const cu0 = -hu + 0.07, cu1 = Math.min(hu - 0.07, cu0 + 0.62), cv0 = 0.06, cv1 = hv - 0.12;
  const clad = wc(astral ? rgb('#e9e5db') : tintCol(lot, pick([rgb('#7f8a8c'), rgb('#8c5a48'), rgb('#6f7a86')], r(4423)), 4424, 0.5));
  const ch = 0.11;
  if (cv1 - cv0 > 0.1) {
    f.rbox(s, cu0, cv0, cu1, cv1, Y0, ch, clad, { top: shade(clad, 0.75) });
    windowRows(f, cu0, cv0, cu1, cv1, 0, [Y0 + ch - 0.035], seed, { bays: Math.max(3, Math.round((cu1 - cu0) / 0.1)), wFrac: 0.6, winH: 0.022, lit: lit * 0.7, noFloors: true });
    pitchedRoof(f, cu0, cv0, cu1, cv1, Y0 + ch, 0.05, wc(astral ? GOLD : rgb('#5f656c')), { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: clad });
    const dm = (cu0 + cu1) / 2;
    for (const off of [-0.12, 0.12]) {
      if (lit > 0) f.face(f.b.e, dm + off, cv1, 0, 1, -0.035, 0.035, Y0, Y0 + 0.06, EMBER, 0.95, 0.004);
      else f.face(s, dm + off, cv1, 0, 1, -0.035, 0.035, Y0, Y0 + 0.06, wc(shade(clad, 0.5)), 0, 0.004);
    }
  }
  if (!boarded) {
    detail(f, () => {
      // ladle car on its rails
      f.rbox(m, cu0 + 0.02, hv - 0.07, cu1 - 0.02, hv - 0.066, Y0, 0.004, P.steel);
      f.rbox(m, cu0 + 0.02, hv - 0.044, cu1 - 0.02, hv - 0.04, Y0, 0.004, P.steel);
      f.cyl(m, cu0 + 0.12, Y0 + 0.01, hv - 0.055, 0.026, 0.04, P.steelDark, 8, 0.032);
    });
  }
}

/**
 * Astral star forge: a two-tier marble dais with four gilded obelisks, armillary rings (one level, one upright) round
 * a captive star that blazes while the forge is powered, an anvil block before it and a marble hall at the back.
 */
export function buildStarForge(lot: Lot): void {
  const { f, s, m, boarded, lit, wc } = ctx(lot, 139);
  const { hu, hv } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(MARBLE, 0.9)), 0, Y0);
  const marble = wc(MARBLE);
  const gold = wc(GOLD);

  // hall at the back
  const hu0 = -0.2, hu1 = 0.2, hv0 = -hv + 0.06, hv1 = hv0 + 0.12;
  f.rbox(s, hu0, hv0, hu1, hv1, Y0, 0.1, marble, { top: shade(marble, 0.9) });
  f.rbox(s, hu0 - 0.006, hv0 - 0.006, hu1 + 0.006, hv1 + 0.006, Y0 + 0.1, 0.014, gold);
  if (lit > 0) f.face(f.b.e, 0, hv1, 0, 1, -0.05, 0.05, Y0, Y0 + 0.07, rgb('#ffd890'), 0.9, 0.003);
  else f.face(s, 0, hv1, 0, 1, -0.05, 0.05, Y0, Y0 + 0.07, P.winDay, 0, 0.003);

  // dais
  const dc = 0.0, dv = Math.min(0.12, hv - 0.36);
  f.cyl(s, dc, Y0, dv, 0.3, 0.016, shade(marble, 0.95), 12);
  f.cyl(s, dc, Y0 + 0.016, dv, 0.22, 0.016, marble, 12);
  // obelisks
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const ou = dc + Math.cos(a) * 0.26, ov = dv + Math.sin(a) * 0.26;
    f.cyl(s, ou, Y0 + 0.016, ov, 0.022, 0.18, marble, 4, 0.012);
    f.cyl(m, ou, Y0 + 0.196, ov, 0.012, 0.03, gold, 4, 0);
  }
  // armillary rings
  const yc = Y0 + 0.2, R = 0.14;
  const ring = (fn: (a: number) => V3): void => {
    for (let k = 0; k < 8; k++) strut(f, m, fn((k / 8) * Math.PI * 2), fn(((k + 1) / 8) * Math.PI * 2), 0.012, gold);
  };
  ring((a) => [dc + Math.cos(a) * R, yc, dv + Math.sin(a) * R]);
  ring((a) => [dc + Math.cos(a) * R * 0.85, yc + Math.sin(a) * R * 0.85, dv]);
  for (const du of [-1, 1]) f.box(m, dc + du * R, Y0 + 0.032, dv, 0.014, yc - Y0 - 0.032, 0.014, gold);
  // the star
  if (lit > 0) f.ellipsoid(f.b.e, dc, yc, dv, 0.055, 0.055, 0.055, rgb('#fff0c0'), 8, 4, 1);
  else f.ellipsoid(s, dc, yc, dv, 0.055, 0.055, 0.055, wc(rgb('#9c8a6a')), 8, 4);
  // anvil before the star
  f.box(s, dc, Y0 + 0.032, dv + 0.2, 0.07, 0.035, 0.04, wc(rgb('#3a3e46')), { top: gold });
  if (!boarded) {
    detail(f, () => {
      f.box(m, dc + 0.02, Y0 + 0.067, dv + 0.2, 0.03, 0.006, 0.01, gold);
      for (const su of [-1, 1]) f.box(s, su * (hu - 0.08), Y0, hv - 0.08, 0.04, 0.03, 0.04, marble, { top: gold });
    });
  }
}

/* ================================================================================================ */
/* Picker                                                                                           */
/* ================================================================================================ */

/**
 * Picks an extraction design for a lumber camp, mine or forge lot, or null to keep the base design. One roll
 * (salt 411) per lot; the base keeps 35–40% of lots in every era. The visual district only matters for era-4 forges:
 * in the old town they stay smithies rather than steelworks.
 */
export function pickExtractionVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const v = lot.r(411);
  const era = lot.era;
  switch (st) {
    case 'lumber_camp':
      if (era <= 1) return v < 0.6 ? buildLogClearing : null;
      if (era === 2) return v < 0.3 ? buildLogClearing : v < 0.65 ? buildWaterSawmill : null;
      if (era === 3) return v < 0.2 ? buildLogClearing : v < 0.6 ? buildWaterSawmill : null;
      if (era === 4) return v < 0.2 ? buildWaterSawmill : v < 0.6 ? buildTimberYard : null;
      return v < 0.3 ? buildTimberYard : v < 0.65 ? buildGroveHarvester : null;
    case 'mine':
      if (era <= 1) return v < 0.6 ? buildBellPit : null;
      if (era === 2) return v < 0.35 ? buildBellPit : v < 0.6 ? buildOpenPit : null;
      if (era === 3) return v < 0.15 ? buildBellPit : v < 0.3 ? buildOpenPit : v < 0.6 ? buildPithead : null;
      if (era === 4) return v < 0.3 ? buildPithead : v < 0.65 ? buildOpenPit : null;
      return v < 0.3 ? buildOpenPit : v < 0.65 ? buildCrystalRig : null;
    case 'forge':
      if (era <= 1) return v < 0.6 ? buildBloomery : null;
      if (era === 2) return v < 0.3 ? buildBloomery : v < 0.65 ? buildHammerSmithy : null;
      if (era === 3) return v < 0.2 ? buildBloomery : v < 0.6 ? buildHammerSmithy : null;
      // heavy industry does not fit the old town's lanes: a smithy there instead
      if (era === 4) return d === 'oldtown' ? (v < 0.6 ? buildHammerSmithy : null) : v < 0.2 ? buildHammerSmithy : v < 0.6 ? buildSteelworks : null;
      return v < 0.3 ? buildSteelworks : v < 0.65 ? buildStarForge : null;
    default:
      return null;
  }
}
