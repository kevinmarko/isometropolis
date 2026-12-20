/**
 * Adaptive-reuse looks (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A5, art-directed in round 2.
 *
 * An old warehouse, workshop or mill keeps its footprint and its industrial bones, and becomes one of three things.
 * From the play camera a 2x2 lot is about 130 px wide and a four-storey wall only ~16 px tall, so the ROOF and the
 * ground carry the identity (the first round read as three dark-roofed warehouses). Each look owns one colour family
 * and one roof language, and every feature that has to read is at least ~0.04 of a tile:
 *
 *  - loft_apartments  Warm red-brown brick, white-framed tall windows, a cream parapet outline. Roof: a timber terrace with
 *                     a lawn, trees, parasols and a hedge along the front, the old sawtooth skylights (now pale zinc with
 *                     bright glazed monitors) kept on the back half, a brick chimney, a wooden water tank and a hoist beam
 *                     over the door. Cobbled forecourt with planters, bikes and trees.
 *  - gallery_loft     A white box on a dark glass ground floor that glows at night. Roof: pale membrane, a glazed roof
 *                     lantern, a stair tower and a big red-and-blue sculpture. Cobalt/red/yellow banners on the street face
 *                     and an abstract colour-block mural on the side wall. Pale striped courtyard with plinth sculptures.
 *  - craft_market     Open air: the old brick back wall (pilasters, painted frieze, striped chimney) kept, the rest tents.
 *                     Rows of striped marquees in a different hue per pitch, parasols and tables in the aisles, lamp poles
 *                     and bunting, a sign gate with lit lettering and flag poles, warm cobbled lanes that glow at night.
 *
 * Rules (docs/guides/adding-a-building.md): everything is deterministic from the lot (`lot.r`, `stratifiedPick`), every
 * light is gated by `lit` (an unpowered, closed or damaged lot draws no emissive geometry at all), nothing leaves the lot,
 * layered faces keep >= 2 mm apart so nothing z-fights, and every glow value stays in the window band 0.12..0.88 (never the
 * neon 0.90+ or steady-accent 2.5+ bands). The authored colours are the final colours (`keepColours`: the city grade would
 * turn the gallery's white walls honey and the zinc roofs blue). Footprints from 1x1 to 4x4 and 1xN all work: the number of
 * floors, bays, tents and sculptures follows the lot, capped so a 4x4 stays well under 12,000 triangles.
 *
 * Salts 711-759 are reserved for this file's `lot.r` / `stratifiedPick` rolls.
 */
import type { GeoBatch } from '../../geoKit.ts';
import { stratifiedPick } from '../spatialVariety.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  SIDE_N,
  bench,
  detail,
  flagPole,
  keepColours,
  pad,
  parapet,
  rgb,
  shade,
  waterTank,
  weatherCol,
  WinOpts,
  windowRows,
} from '../kit.ts';

const Y0 = 0.008;

const WARM = rgb('#ffd890');
const CREAM = rgb('#ece2cb');
const FRAME_WHITE = rgb('#f4efe3');
const STEEL_DARK = rgb('#2f3a42');

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const pal = (hexes: string[]): RGB[] => hexes.map(rgb);

interface Ctx {
  f: Frame;
  s: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  m: GeoBatch;
  hu: number;
  hv: number;
  era: number;
  area: number;
  /** Closed, damaged or burning: no light at all. */
  boarded: boolean;
  /** Night lit probability, 0 when unpowered or boarded. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function makeCtx(lot: Lot): Ctx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    era: lot.era,
    area: lot.w * lot.h,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * 31 + lot.ty,
  };
}

/**
 * Multi-bay north-light sawtooth roof: sloped opaque backs and glazed +v faces that glow when `e` > 0.
 * (The kept industrial skylights; each tooth is two quads, two end triangles and one glass face.)
 */
function sawtooth(
  c: Ctx,
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  n: number,
  rise: number,
  roofCol: RGB,
  glassCol: RGB,
  e: number
): void {
  const { f, s, g } = c;
  const dv = (v1 - v0) / n;
  const endCol = shade(roofCol, 0.86);
  for (let i = 0; i < n; i++) {
    const va = v0 + i * dv + 0.002;
    const vb = v0 + (i + 1) * dv - 0.002;
    f.quad(s, [u1, y, va], [u0, y, va], [u0, y + rise, vb], [u1, y + rise, vb], shade(roofCol, i % 2 === 0 ? 1 : 0.94));
    f.face(g, (u0 + u1) * 0.5, vb, 0, 1, -(u1 - u0) * 0.48, (u1 - u0) * 0.48, y + 0.003, y + rise - 0.003, glassCol, e, 0.002);
    f.tri(s, [u1, y, vb], [u1, y, va], [u1, y + rise, vb], endCol);
    f.tri(s, [u0, y, va], [u0, y, vb], [u0, y + rise, vb], endCol);
  }
}

/** A cream/white surround behind each pane of a window run (same bay maths as `windowRows`), a hair proud of the wall. */
function winSurround(f: Frame, u0: number, v0: number, u1: number, v1: number, side: number, rowYs: number[], bays: number, wFrac: number, wh: number, col: RGB): void {
  const [nu, nv] = SIDE_N[side];
  const width = side === 0 || side === 2 ? u1 - u0 : v1 - v0;
  const cu = side === 1 ? u1 : side === 3 ? u0 : (u0 + u1) / 2;
  const cv = side === 0 ? v1 : side === 2 ? v0 : (v0 + v1) / 2;
  const bw = width / bays;
  const hw = (bw * wFrac) / 2 + 0.01;
  for (const y of rowYs) {
    for (let i = 0; i < bays; i++) {
      const cc = -width / 2 + (i + 0.5) * bw;
      f.face(f.b.s, cu, cv, nu, nv, cc - hw, cc + hw, y - 0.008, y + wh + 0.006, col, 0, 0.0026);
    }
  }
}

/** A glazed ridge lantern on a low upstand (roof skylight): glass slopes glow when `e` > 0. */
function lantern(c: Ctx, u0: number, u1: number, v0: number, v1: number, y: number, rise: number, rim: RGB, glass: RGB, e: number): void {
  const { f, s, g } = c;
  const base = 0.02;
  f.rbox(s, u0, v0, u1, v1, y, base, rim, { top: rim });
  const yb = y + base;
  const vm = (v0 + v1) / 2;
  const iu0 = u0 + 0.012;
  const iu1 = u1 - 0.012;
  const iv0 = v0 + 0.012;
  const iv1 = v1 - 0.012;
  f.quad(g, [iu0, yb, iv1], [iu1, yb, iv1], [iu1, yb + rise, vm], [iu0, yb + rise, vm], glass, e);
  f.quad(g, [iu1, yb, iv0], [iu0, yb, iv0], [iu0, yb + rise, vm], [iu1, yb + rise, vm], glass, e);
  f.tri(s, [iu1, yb, iv1], [iu1, yb, iv0], [iu1, yb + rise, vm], rim);
  f.tri(s, [iu0, yb, iv0], [iu0, yb, iv1], [iu0, yb + rise, vm], rim);
}

/* ------------------------------------------------------------------------------------------ */
/* Loft apartments                                                                             */
/* ------------------------------------------------------------------------------------------ */

const LOFT_BRICKS = pal(['#b4573f', '#bb6446', '#a94e39', '#c07650']);
const LOFT_GLASS = rgb('#6f9ab5');
const MONITOR_GLASS = rgb('#9ccbe4');
const ZINC = rgb('#aeaba2');
const ZINC_ALT = rgb('#bdbab0');
const SETT = rgb('#a29b8e');
const PAVER = rgb('#cdc4b2');
const TEAL = rgb('#1f6f6a');
const DECK_TOP = rgb('#c79c64');
const DECK_SIDE = rgb('#8a6944');
const DECK_LINE = rgb('#a47b4a');
const LAWN = rgb('#78b550');
const SHRUBS = pal(['#4b8f3a', '#5da042', '#3f7c35', '#68a944']);
const PARASOLS = pal(['#f1e7cd', '#d9573f', '#2f7fb8', '#e6b23a', '#3f9a7a']);
const BIKES = pal(['#d9382b', '#2f7fb8', '#e6b23a', '#3f9a7a']);

function loftLook(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, e, m, hu, hv, era, area, boarded, lit, wc, seed } = c;
  const r = lot.r;

  // Cobbled yard and a lighter paved forecourt in front
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(SETT), 0, Y0);
  const u0 = -hu + 0.07;
  const u1 = hu - 0.07;
  const v0 = -hv + 0.07;
  const v1 = hv - 0.2;
  const W = u1 - u0;
  const floors = 3 + (area >= 4 ? 1 : 0) + (area >= 9 ? 1 : 0);
  const H = floors * FLOOR_H + 0.04;
  const roofY = Y0 + H;
  const brick = wc(stratifiedPick(LOFT_BRICKS, lot.tx, lot.ty, 711));
  const cream = wc(CREAM);
  const white = wc(FRAME_WHITE);
  pad(f, -hu + 0.05, v1 + 0.03, hu - 0.05, hv - 0.04, wc(PAVER), Y0, 0.006);

  // Brick shell on a darker plinth
  const plinthH = 0.026;
  f.rbox(s, u0, v0, u1, v1, Y0, H, brick, { top: wc(ZINC) });
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, Y0, plinthH, wc(shade(brick, 0.66)));

  // Tall steel windows with white surrounds: fewer, bigger bays than a warehouse, so the brick piers read between them
  const wh = FLOOR_H * 0.7;
  const rowYs = Array.from({ length: floors }, (_, i) => Y0 + plinthH + 0.014 + i * FLOOR_H);
  const wFrac = 0.56;
  const opts = (width: number): WinOpts => ({
    bays: Math.max(2, Math.round(width / 0.23)),
    wFrac,
    winH: wh,
    col: wc(LOFT_GLASS),
    lit,
    mullion: era <= 2 ? wc(P.timber) : white,
    sill: cream,
    lintel: cream,
  });
  const winFace = (a0: number, b0: number, a1: number, b1: number, side: number, rows: number[], salt: number): void => {
    const width = side === 0 || side === 2 ? a1 - a0 : b1 - b0;
    const o = opts(width);
    detail(f, () => winSurround(f, a0, b0, a1, b1, side, rows, o.bays ?? 2, wFrac, wh, white));
    windowRows(f, a0, b0, a1, b1, side, rows, seed + salt, o);
  };
  const doorGap = 0.1;
  winFace(u0, v0, -doorGap, v1, 0, [rowYs[0]], 3);
  winFace(doorGap, v0, u1, v1, 0, [rowYs[0]], 5);
  if (floors > 1) winFace(u0, v0, u1, v1, 0, rowYs.slice(1), 4);
  for (const side of [1, 2, 3]) winFace(u0, v0, u1, v1, side, rowYs, side * 7);

  // Street entrance: teal frame, dark glazed door, a teal canopy and a warm lantern each side
  f.face(s, 0, v1, 0, 1, -0.078, 0.078, Y0, Y0 + 0.1, wc(TEAL), 0, 0.011);
  f.face(s, 0, v1, 0, 1, -0.064, 0.064, Y0, Y0 + 0.09, wc(P.door), 0, 0.0135);
  f.rbox(m, -0.105, v1 + 0.016, 0.105, v1 + 0.11, Y0 + 0.104, 0.011, wc(TEAL));
  if (lit > 0) for (const sgn of [-1, 1]) f.box(e, sgn * 0.092, Y0 + 0.07, v1 + 0.016, 0.014, 0.026, 0.014, WARM, { e: 0.8 });

  // Cream parapet: the crisp outline that separates the brick from the roof
  parapet(f, u0, v0, u1, v1, roofY, 0.03, 0.012, cream);
  const ri0 = u0 + 0.034;
  const ri1 = u1 - 0.034;
  const rv0 = v0 + 0.034;
  const rv1 = v1 - 0.034;

  // Front 40% of the roof: timber terrace. Back: the original sawtooth skylights, kept.
  const deckD = clamp((rv1 - rv0) * 0.42, 0.24, 1.3);
  const vDeck = rv1 - deckD;
  const deckH = 0.014;
  const deckTop = roofY + deckH;
  f.rbox(s, ri0, vDeck, ri1, rv1, roofY, deckH, wc(DECK_SIDE), { top: wc(DECK_TOP) });
  const split = ri0 + (ri1 - ri0) * 0.44;

  // Lawn, shrubs and trees on the left of the terrace
  const lu0 = ri0 + 0.04;
  const lu1 = split - 0.03;
  const lv0 = vDeck + 0.05;
  const lv1 = rv1 - 0.14;
  const haveLawn = lu1 - lu0 > 0.16 && lv1 - lv0 > 0.08;
  if (haveLawn) {
    f.rbox(s, lu0, lv0, lu1, lv1, deckTop, 0.014, wc(shade(DECK_SIDE, 0.8)), { top: wc(LAWN) });
    const lawnTop = deckTop + 0.014;
    detail(f, () => {
      const trees = clamp(Math.round((lu1 - lu0) / 0.45), 1, 3);
      for (let i = 0; i < trees; i++) {
        const tu = lu0 + ((i + 0.5) * (lu1 - lu0)) / trees;
        const tv = lv0 + (lv1 - lv0) * (0.42 + 0.2 * r(716 + i));
        f.tree(tu, tv, 0.3 + 0.06 * r(717 + i), r(718 + i), false, lawnTop);
      }
      const shrubs = clamp(Math.round((lu1 - lu0) / 0.2), 2, 8);
      for (let i = 0; i < shrubs; i++) {
        const su = lu0 + 0.05 + ((i + 0.5) * (lu1 - lu0 - 0.1)) / shrubs;
        const sv = i % 2 === 0 ? lv0 + 0.045 : lv1 - 0.045;
        f.dome(s, su, lawnTop, sv, 0.03 + 0.012 * r(719 + i), wc(SHRUBS[i % SHRUBS.length]), 6, 2);
      }
    });
  }

  // Dining deck on the right of the terrace: plank lines, then parasols or a pergola with a shade sail
  const du0 = split + 0.03;
  const du1 = ri1 - 0.05;
  const dv0 = vDeck + 0.06;
  const dv1 = rv1 - 0.13;
  const vMid = (dv0 + dv1) / 2;
  if (du1 - du0 > 0.18 && dv1 - dv0 > 0.06) {
    detail(f, () => {
      const lines = clamp(Math.round(deckD / 0.07), 2, 16);
      for (let k = 1; k < lines; k++) {
        const vk = vDeck + (deckD * k) / lines;
        if (vk > lv0 - 0.01 && vk < lv1 + 0.01 && haveLawn && du0 < lu1) continue;
        f.flat(s, split + 0.01, vk - 0.003, ri1 - 0.01, vk + 0.003, deckTop + 0.003, wc(DECK_LINE));
      }
      if (r(713) < 0.55) {
        const umbrellas = clamp(Math.round((du1 - du0) / 0.26), 1, 8);
        for (let i = 0; i < umbrellas; i++) {
          const uu = du0 + ((i + 0.5) * (du1 - du0)) / umbrellas;
          const uv = vMid + (i % 2 === 0 ? -1 : 1) * Math.min(0.06, (dv1 - dv0) * 0.2);
          f.cyl(s, uu, deckTop, uv, 0.032, 0.007, wc(P.wood), 8, 0.032);
          f.box(m, uu, deckTop + 0.007, uv, 0.006, 0.075, 0.006, wc(P.steelDark));
          f.cyl(s, uu, deckTop + 0.07, uv, 0.058, 0.02, wc(stratifiedPick(PARASOLS, lot.tx + i, lot.ty, 715)), 8, 0.004);
        }
      } else {
        const bays = clamp(Math.round((du1 - du0) / 0.55), 1, 5);
        const bw = (du1 - du0) / bays;
        const pd = Math.min(0.12, (dv1 - dv0) * 0.45);
        for (let i = 0; i < bays; i++) {
          const pu0 = du0 + i * bw + 0.03;
          const pu1 = du0 + (i + 1) * bw - 0.03;
          for (const pv of [vMid - pd, vMid + pd]) for (const pu of [pu0, pu1]) f.box(s, pu, deckTop, pv, 0.016, 0.085, 0.016, wc(P.wood));
          for (const pv of [vMid - pd, vMid + pd]) f.rbox(s, pu0 - 0.012, pv - 0.009, pu1 + 0.012, pv + 0.009, deckTop + 0.085, 0.012, wc(P.wood));
          // a cream shade sail pitched between the beams
          f.quad(s, [pu0, deckTop + 0.088, vMid + pd], [pu1, deckTop + 0.088, vMid + pd], [pu1, deckTop + 0.102, vMid - pd], [pu0, deckTop + 0.102, vMid - pd], wc(PARASOLS[0]));
        }
      }
      // festoon lamp posts at the dining corners
      for (const [pu, pv] of [[du0, dv1 + 0.03], [du1, dv1 + 0.03]] as Array<[number, number]>) {
        f.box(m, pu, deckTop, pv, 0.007, 0.09, 0.007, wc(P.steelDark));
        if (lit > 0) f.ellipsoid(e, pu, deckTop + 0.1, pv, 0.016, 0.016, 0.016, WARM, 6, 3, 0.8);
        else f.ellipsoid(s, pu, deckTop + 0.1, pv, 0.016, 0.016, 0.016, wc(rgb('#d8d2c0')), 6, 3);
      }
    });
  }

  // Hedge in cream planters along the front rail: a continuous green line along the roof edge
  const planters = clamp(Math.round((ri1 - ri0) / 0.26), 2, 14);
  const pw = (ri1 - ri0) / planters;
  for (let i = 0; i < planters; i++) {
    const pu = ri0 + (i + 0.5) * pw;
    f.box(s, pu, deckTop, rv1 - 0.05, pw - 0.04, 0.02, 0.05, wc(CREAM));
    f.box(s, pu, deckTop + 0.02, rv1 - 0.05, pw - 0.048, 0.03, 0.042, wc(SHRUBS[(i + seed) % SHRUBS.length]), { top: wc(shade(SHRUBS[i % SHRUBS.length], 1.18)) });
  }

  // Old sawtooth skylights on the back half, in pale zinc with bright glazed monitors; chimney and water tank beside them
  const svc = Math.min(0.2, (ri1 - ri0) * 0.24);
  const sawV0 = rv0 + 0.02;
  const sawV1 = vDeck - 0.03;
  if (sawV1 - sawV0 > 0.14) {
    const teeth = Math.max(2, Math.round((sawV1 - sawV0) / 0.2));
    sawtooth(c, ri0 + 0.02, ri1 - svc, sawV0, sawV1, roofY, teeth, 0.07, wc(ZINC_ALT), wc(MONITOR_GLASS), lit > 0 ? 0.34 : 0);
  }
  const cu = ri1 - svc * 0.5;
  const chH = 0.15 + 0.02 * floors;
  f.box(s, cu, roofY, rv0 + 0.07, 0.07, chH, 0.07, wc(shade(brick, 0.88)), { top: wc(shade(brick, 0.7)) });
  f.box(s, cu, roofY + chH, rv0 + 0.07, 0.086, 0.014, 0.086, cream, { top: cream });
  if (sawV1 - sawV0 > 0.14) waterTank(f, cu, rv0 + 0.2, roofY, 1.35);

  // Warehouse hoist beam over the door: the old loading crane, kept as a feature
  f.box(m, 0, roofY + 0.03, v1 - 0.006, 0.012, 0.1, 0.012, wc(STEEL_DARK));
  f.box(m, 0, roofY + 0.13, v1 + 0.04, 0.011, 0.011, 0.12, wc(STEEL_DARK));
  detail(f, () => {
    f.box(m, 0, roofY + 0.07, v1 + 0.098, 0.003, 0.06, 0.003, wc(P.steelDark));
    f.box(s, 0, roofY + 0.04, v1 + 0.098, 0.034, 0.03, 0.034, wc(P.wood), { top: wc(P.woodLight) });
  });

  // Steel fire escape zig-zagging up the +u wall: landings under the sills joined by thin diagonal stringers
  detail(f, () => {
    const eu = u1 + 0.05;
    const steel = wc(rgb('#46525c'));
    const span = Math.min(0.2, (v1 - v0) * 0.16);
    const vc = v0 + (v1 - v0) * 0.64;
    const vA = vc - span / 2;
    const vB = vc + span / 2;
    // a vertical-plane triangle at u = x, wound to face +u whichever way round the points are given
    const triU = (x: number, p: [number, number], q: [number, number], r2: [number, number]): void => {
      const flip = (q[1] - p[1]) * (r2[0] - p[0]) - (q[0] - p[0]) * (r2[1] - p[1]) < 0;
      const [b2, c2] = flip ? [r2, q] : [q, r2];
      f.tri(m, [x, p[1], p[0]], [x, b2[1], b2[0]], [x, c2[1], c2[0]], steel);
    };
    for (let i = 0; i < floors; i++) {
      const y = rowYs[i] - 0.012;
      const atA = i % 2 === 0;
      const lv = atA ? vA : vB;
      f.box(m, u1 + 0.025, y, lv, 0.05, 0.007, 0.07, steel);
      f.box(m, eu, y + 0.007, lv, 0.004, 0.034, 0.07, steel);
      if (i < floors - 1) {
        const a = atA ? vA + 0.035 : vB - 0.035;
        const b = atA ? vB - 0.035 : vA + 0.035;
        const y0 = y + 0.007;
        const y1 = y + FLOOR_H;
        const x = eu - 0.003;
        triU(x, [a, y0], [a + 0.016, y0], [b + 0.016, y1]);
        triU(x, [a, y0], [b + 0.016, y1], [b, y1]);
      }
    }
  });

  // Forecourt: planters each side of the door, bikes on the rail, a bench and two trees
  const planterY = Y0 + 0.006;
  for (const sgn of [-1, 1]) {
    f.box(s, sgn * 0.19, planterY, v1 + 0.072, 0.1, 0.03, 0.05, wc(CREAM), { top: wc(shade(SHRUBS[0], 1.1)) });
    f.dome(s, sgn * 0.19, planterY + 0.03, v1 + 0.072, 0.034, wc(SHRUBS[(sgn + 3) % SHRUBS.length]), 6, 2);
  }
  detail(f, () => {
    if (boarded) return;
    const bikes = clamp(Math.floor(W / 0.5), 1, 4);
    for (let i = 0; i < bikes; i++) {
      const bu = -W * 0.3 - i * 0.09;
      const col = wc(stratifiedPick(BIKES, lot.tx + i, lot.ty, 717));
      f.box(m, bu, planterY + 0.012, v1 + 0.04, 0.072, 0.022, 0.008, col);
      for (const dw of [-0.03, 0.03]) f.box(m, bu + dw, planterY, v1 + 0.04, 0.022, 0.022, 0.006, wc(P.steelDark));
    }
    bench(f, u1 - 0.16, v1 + 0.085, true, planterY);
    for (const sgn of [-1, 1]) f.tree(sgn * (hu - 0.15), hv - 0.1, 0.3, r(720 + (sgn > 0 ? 1 : 0)), false, planterY);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* Gallery loft                                                                                */
/* ------------------------------------------------------------------------------------------ */

type Sculpture = 'sphere' | 'stack' | 'arch' | 'spire';
const SCULPTURES: readonly Sculpture[] = ['sphere', 'stack', 'arch', 'spire'];
const GALLERY_WHITES = pal(['#f2efe7', '#ece8de', '#f4f1ea']);
const ROOF_WHITE = rgb('#e1ded3');
const COPING = rgb('#f7f4ee');
const CHARCOAL = rgb('#2b323a');
const GALLERY_GLASS = rgb('#79a8c4');
const LANTERN_GLASS = rgb('#a9d6ee');
const COURT_A = rgb('#e0dbcd');
const COURT_B = rgb('#c3bdac');
const GROUND_PALE = rgb('#cdc8ba');
const SCULPT = pal(['#d9382b', '#2457b5', '#f0b92a', '#1f9a8a', '#e8742a', '#8a4fa8']);
const BANNERS = pal(['#d9382b', '#2457b5', '#f0b92a']);
const INK = rgb('#22272d');

function sculpture(c: Ctx, kind: Sculpture, u: number, v: number, y: number, col: RGB, lit: boolean, k: number): void {
  const { f, s, m, e, wc } = c;
  f.box(s, u, y, v, 0.09 * k, 0.034 * k, 0.09 * k, wc(rgb('#f0ece2')), { top: wc(rgb('#fbf8f1')) });
  const top = y + 0.034 * k;
  if (kind === 'sphere') {
    f.ellipsoid(m, u, top + 0.06 * k, v, 0.06 * k, 0.06 * k, 0.06 * k, col, 10, 6);
  } else if (kind === 'stack') {
    f.box(m, u, top, v, 0.07 * k, 0.05 * k, 0.07 * k, col);
    f.box(m, u + 0.014 * k, top + 0.05 * k, v - 0.01 * k, 0.055 * k, 0.045 * k, 0.055 * k, shade(col, 0.88));
    f.box(m, u - 0.01 * k, top + 0.095 * k, v + 0.012 * k, 0.04 * k, 0.04 * k, 0.04 * k, shade(col, 1.1));
  } else if (kind === 'arch') {
    for (const du of [-0.04, 0.04]) f.box(m, u + du * k, top, v, 0.016 * k, 0.13 * k, 0.016 * k, col);
    f.box(m, u, top + 0.13 * k, v, 0.1 * k, 0.018 * k, 0.02 * k, col);
  } else {
    f.cyl(m, u, top, v, 0.03 * k, 0.2 * k, col, 6, 0.004);
  }
  // a small uplight at the foot of the plinth
  if (lit) f.box(e, u, y + 0.034 * k - 0.004, v + 0.05 * k, 0.02, 0.012, 0.012, WARM, { e: 0.78 });
}

function galleryLook(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, e, m, hu, hv, area, boarded, lit, wc, seed } = c;
  const r = lot.r;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(GROUND_PALE), 0, Y0);

  const courtD = clamp(hv * 0.34, 0.15, 0.55);
  const u0 = -hu + 0.08;
  const u1 = hu - 0.08;
  const v0 = -hv + 0.08;
  const v1 = hv - 0.1 - courtD;
  const gH = FLOOR_H * 1.45;
  const upH = FLOOR_H * (1.9 + (area >= 9 ? 0.6 : 0) + (area >= 16 ? 0.4 : 0));
  const yUp = Y0 + gH;
  const roofY = yUp + upH;
  const wall = wc(stratifiedPick(GALLERY_WHITES, lot.tx, lot.ty, 721));

  // Glazed ground floor: dark steel frame with big panes (glowing warm at night)
  const gu0 = u0 + 0.02;
  const gu1 = u1 - 0.02;
  const gv0 = v0 + 0.02;
  const gv1 = v1 - 0.01;
  f.rbox(s, gu0, gv0, gu1, gv1, Y0, gH, wc(CHARCOAL));
  for (const side of [0, 1, 2, 3]) {
    const width = side === 0 || side === 2 ? gu1 - gu0 : gv1 - gv0;
    windowRows(f, gu0, gv0, gu1, gv1, side, [Y0 + 0.014], seed + side * 11, {
      bays: Math.max(3, Math.round(width / 0.17)),
      wFrac: 0.9,
      winH: gH - 0.028,
      col: wc(GALLERY_GLASS),
      lit: lit > 0 ? 1.1 : 0,
      glass: true,
      noFloors: true,
    });
  }

  // Upper volume: the old shell, rendered white, standing proud of the glass floor
  const uu0 = u0 - 0.03;
  const uu1 = u1 + 0.03;
  const uv0 = v0 - 0.03;
  const uv1 = v1 + 0.04;
  const Wu = uu1 - uu0;
  f.rbox(s, uu0, uv0, uu1, uv1, yUp, upH, wall, { top: wc(ROOF_WHITE) });
  parapet(f, uu0, uv0, uu1, uv1, roofY, 0.03, 0.014, wc(COPING));

  // Street face: tall cobalt / red / yellow banners with a lit slot of window between them
  const nB = clamp(Math.round(Wu / 0.6), 2, 6);
  const bwid = (Wu / nB) * 0.46;
  for (let i = 0; i < nB; i++) {
    const bu = uu0 + ((i + 0.5) * Wu) / nB;
    f.face(s, bu, uv1, 0, 1, -bwid / 2, bwid / 2, yUp + 0.03, roofY - 0.03, wc(stratifiedPick(BANNERS, lot.tx + i, lot.ty, 723)), 0, 0.005);
    if (i > 0) {
      const su = uu0 + (i * Wu) / nB;
      if (lit > 0) f.face(e, su, uv1, 0, 1, -0.022, 0.022, yUp + 0.045, roofY - 0.045, WARM, 0.55, 0.004);
      else f.face(s, su, uv1, 0, 1, -0.022, 0.022, yUp + 0.045, roofY - 0.045, wc(INK), 0, 0.004);
    }
  }
  // Side wall: an abstract colour-block mural, readable from the camera side
  const mv0 = uv0 + 0.1;
  const mv1 = uv1 - 0.1;
  const my0 = yUp + 0.028;
  const my1 = roofY - 0.028;
  const mH = my1 - my0;
  if (mv1 - mv0 > 0.2) {
    const mD = mv1 - mv0;
    const block = (a: number, b: number, ya: number, yb: number, col: RGB, layer: number): void => {
      f.face(s, uu1, 0, 1, 0, -(mv0 + mD * b), -(mv0 + mD * a), my0 + mH * ya, my0 + mH * yb, wc(col), 0, 0.003 + 0.003 * layer);
    };
    block(0, 0.58, 0, 1, SCULPT[1], 0);
    block(0.5, 1, 0, 0.64, SCULPT[0], 1);
    block(0.62, 0.9, 0.5, 0.92, SCULPT[2], 2);
    block(0.52, 0.55, 0, 1, INK, 3);
    block(0.08, 0.3, 0.22, 0.46, SCULPT[2], 1);
  }

  // Roof: pale membrane, a stair tower, a glazed lantern and a big sculpture
  const ru0 = uu0 + 0.034;
  const ru1 = uu1 - 0.034;
  const rv0 = uv0 + 0.034;
  const rv1 = uv1 - 0.034;
  const ts = clamp((ru1 - ru0) * 0.12, 0.14, 0.26);
  f.rbox(s, ru0 + 0.02, rv0 + 0.02, ru0 + 0.02 + ts, rv0 + 0.02 + ts, roofY, 0.1, wall, { top: wc(shade(ROOF_WHITE, 0.88)) });
  f.face(s, ru0 + 0.02 + ts, rv0 + 0.02 + ts / 2, 1, 0, -ts * 0.18, ts * 0.18, roofY + 0.025, roofY + 0.085, wc(INK), 0, 0.004);
  const lantern0 = rv0 + 0.02 + ts + 0.08;
  const lDepth = clamp((rv1 - lantern0) * 0.42, 0.14, 0.55);
  const lLen = clamp((ru1 - ru0) * 0.56, 0.3, 2.4);
  const lantCu = (ru0 + ru1) / 2 - (ru1 - ru0) * 0.16;
  const nLant = area >= 9 ? 2 : 1;
  if (rv1 - lantern0 > 0.2) {
    const n = nLant;
    const len = n === 2 ? lLen * 0.5 : lLen;
    for (let i = 0; i < n; i++) {
      const cu0 = n === 2 ? lantCu + (i === 0 ? -lLen * 0.3 : lLen * 0.3) : lantCu;
      lantern(c, cu0 - len / 2, cu0 + len / 2, lantern0, lantern0 + lDepth, roofY, 0.07, wc(COPING), wc(LANTERN_GLASS), lit > 0 ? 0.46 : 0);
    }
  }
  // A rooftop painting: a red, cobalt and yellow bullseye on the free right of the roof, the thing you see from the sky
  const lantRight = lantCu + (nLant === 2 ? lLen * 0.55 : lLen / 2);
  const paintR = Math.min(0.34, (ru1 - 0.06 - (lantRight + 0.1)) / 2);
  if (paintR >= 0.13 && rv0 + 0.06 + 2 * paintR < rv1 - 0.45) {
    const pu = ru1 - 0.06 - paintR;
    const pv = rv0 + 0.06 + paintR;
    f.cyl(s, pu, roofY + 0.003, pv, paintR, 0.002, wc(SCULPT[0]), 16);
    f.cyl(s, pu, roofY + 0.0035, pv, paintR * 0.68, 0.004, wc(SCULPT[1]), 16);
    f.cyl(s, pu, roofY + 0.0055, pv, paintR * 0.36, 0.0045, wc(SCULPT[2]), 16);
  }

  // the roof sculpture park: a big red arch with a blue sphere and a yellow disc, and plinth pieces beside it
  const k = clamp(0.8 + hu * 0.12, 0.85, 1.5);
  const su = ru1 - 0.2 * k;
  const sv = rv1 - 0.2 * k;
  f.box(s, su, roofY, sv, 0.15 * k, 0.02, 0.15 * k, wc(rgb('#f3efe6')), { top: wc(COPING) });
  for (const du of [-0.055, 0.055]) f.box(m, su + du * k, roofY + 0.02, sv, 0.022 * k, 0.17 * k, 0.022 * k, wc(SCULPT[0]));
  f.box(m, su, roofY + 0.19 * k, sv, 0.132 * k, 0.024 * k, 0.026 * k, wc(SCULPT[0]));
  f.ellipsoid(m, su, roofY + 0.1 * k, sv, 0.04 * k, 0.04 * k, 0.04 * k, wc(SCULPT[1]), 8, 5);
  f.cyl(m, su + 0.07 * k, roofY + 0.214 * k, sv + 0.01 * k, 0.034 * k, 0.012 * k, wc(SCULPT[2]), 8, 0.034 * k);
  const extras = clamp(Math.floor((su - 0.4 * k - (ru0 + 0.26)) / (0.4 * k)) + 1, 0, 4);
  const roofKinds: Sculpture[] = ['sphere', 'spire', 'stack', 'sphere'];
  const roofCols = [SCULPT[1], SCULPT[2], SCULPT[3], SCULPT[4]];
  for (let i = 0; i < extras; i++) {
    const eu = ru0 + 0.26 + i * 0.4 * k;
    sculpture(c, roofKinds[i], eu, rv1 - 0.2 * k, roofY, wc(roofCols[i]), false, 1.15 * k);
  }

  // Entrance canopy in signal red
  f.rbox(m, -0.12, gv1 + 0.012, 0.12, gv1 + 0.075, Y0 + gH - 0.026, 0.008, wc(SCULPT[0]));

  // Sculpture courtyard: pale stone with long stripes leading to the door, plinths, planters and a bench
  const cv0 = uv1 + 0.03;
  const cv1 = hv - 0.03;
  if (cv1 - cv0 > 0.08) {
    pad(f, u0, cv0, u1, cv1, wc(COURT_A), Y0, 0.006);
    const nS = clamp(Math.round((u1 - u0) / 0.22), 4, 28);
    const sw = (u1 - u0) / nS;
    for (let i = 0; i < nS; i += 2) pad(f, u0 + i * sw, cv0, u0 + (i + 1) * sw, cv1, wc(COURT_B), Y0 + 0.006, 0.006);
    const baseY = Y0 + 0.012;
    const count = clamp(Math.round((u1 - u0) / 0.46), 1, 7);
    const kk = clamp(1 + (cv1 - cv0) * 0.5, 1, 1.35);
    for (let i = 0; i < count; i++) {
      const su2 = u0 + ((i + 0.5) * (u1 - u0)) / count;
      const sv2 = (cv0 + cv1) / 2 + (r(725 + i) - 0.5) * Math.max(0, cv1 - cv0 - 0.14);
      const kind = stratifiedPick(SCULPTURES, lot.tx + i, lot.ty, 727);
      const col = wc(stratifiedPick(SCULPT, lot.tx, lot.ty + i, 729));
      detail(f, () => sculpture(c, kind, su2, sv2, baseY, col, lit > 0, kk));
    }
    detail(f, () => {
      for (const sgn of [-1, 1]) {
        const pu = sgn * (hu - 0.16);
        f.box(s, pu, baseY, (cv0 + cv1) / 2, 0.1, 0.03, 0.1, wc(rgb('#f0ece2')), { top: wc(rgb('#6a4a30')) });
        f.tree(pu, (cv0 + cv1) / 2, 0.34, r(731 + (sgn > 0 ? 1 : 0)), false, baseY + 0.03);
      }
      if (!boarded) bench(f, 0.5 * (u0 + u1) - 0.0, cv1 - 0.04, true, baseY);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Craft market                                                                                */
/* ------------------------------------------------------------------------------------------ */

const COBBLE = rgb('#9d9484');
const MARKET_FLOOR = rgb('#bba88a');
const LANE = rgb('#d6c6a3');
const MARKET_BRICKS = pal(['#98473a', '#8a3f33', '#a2523d']);
const TENT_CREAM = rgb('#f4ead3');
const TENTS = pal(['#d63a30', '#2c63c4', '#e8b82a', '#229a55', '#ea7a1c', '#8c48ac', '#119c97', '#d9507a']);
const TIMBER = rgb('#6a4a30');
const FRIEZE = pal(['#d63a30', '#e8b82a', '#2c63c4', '#229a55', '#f4ead3', '#ea7a1c']);
const BUNTING = pal(['#d63a30', '#e2b23a', '#2c63c4', '#229a55', '#f2f0ea', '#ea7a1c']);
const PRODUCE = pal(['#c8372d', '#e8892a', '#6aa448', '#e6c84a', '#7a3f8f', '#d9534f', '#3f9a7a']);

/** One striped marquee on four posts: the +u slope in a hue, the -u slope in cream (it glows at night), gabled ends. */
function tent(c: Ctx, u: number, bw: number, vB: number, vF: number, y: number, h: number, hue: RGB, cream: RGB, lit: boolean): void {
  const { f, s, e } = c;
  const uL = u - bw / 2;
  const uR = u + bw / 2;
  f.quad(s, [u, y + h, vF], [uR, y, vF], [uR, y, vB], [u, y + h, vB], hue);
  if (lit) f.quad(e, [uL, y, vF], [u, y + h, vF], [u, y + h, vB], [uL, y, vB], cream, 0.42);
  else f.quad(s, [uL, y, vF], [u, y + h, vF], [u, y + h, vB], [uL, y, vB], cream);
  f.tri(s, [uL, y, vF], [uR, y, vF], [u, y + h, vF], shade(hue, 0.92));
  f.tri(s, [uR, y, vB], [uL, y, vB], [u, y + h, vB], shade(hue, 0.8));
  // scalloped valance board under the front eave
  f.face(s, u, vF, 0, 1, -bw / 2, bw / 2, y - 0.022, y, shade(hue, 0.86), 0, 0);
}

function marketLook(lot: Lot): void {
  const c = makeCtx(lot);
  const { f, s, e, m, hu, hv, era, boarded, lit, wc } = c;
  const r = lot.r;

  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(era <= 2 ? COBBLE : shade(COBBLE, 1.04)), 0, Y0);

  const u0 = -hu + 0.07;
  const u1 = hu - 0.07;
  const v0 = -hv + 0.07;
  const v1 = hv - 0.14;
  const W = u1 - u0;
  const D = v1 - v0;
  const brick = wc(stratifiedPick(MARKET_BRICKS, lot.tx, lot.ty, 741));
  const timber = wc(TIMBER);
  const wallH = FLOOR_H * 1.65;
  const floorY = Y0 + 0.006;

  // The old warehouse's back wall, kept, with pilasters and a painted frieze; low brick sills along the sides
  const wT = 0.04;
  f.rbox(s, u0, v0, u1, v0 + wT, Y0, wallH, brick, { top: wc(shade(brick, 1.25)) });
  for (const [a, b] of [[u0, u0 + 0.03], [u1 - 0.03, u1]] as Array<[number, number]>) {
    f.rbox(s, a, v0 + wT, b, v1, Y0, 0.05, shade(brick, 0.92), { top: shade(brick, 1.1) });
  }
  const piers = clamp(Math.round(W / 0.4), 2, 12);
  const bayW = W / piers;
  for (let i = 0; i <= piers; i++) {
    const pu = clamp(u0 + i * bayW, u0 + 0.03, u1 - 0.03);
    f.box(s, pu, Y0, v0 + wT + 0.012, 0.044, wallH + 0.014, 0.024, wc(shade(brick, 1.08)), { top: wc(shade(brick, 1.3)) });
  }
  const wallFront = v0 + wT;
  for (let i = 0; i < piers; i++) {
    const cu = u0 + (i + 0.5) * bayW;
    const col = wc(stratifiedPick(FRIEZE, lot.tx + i, lot.ty, 743));
    f.face(s, cu, wallFront, 0, 1, -bayW * 0.3, bayW * 0.3, Y0 + wallH * 0.52, Y0 + wallH * 0.9, col, 0, 0.004);
    f.face(s, cu, wallFront, 0, 1, -bayW * 0.28, bayW * 0.28, Y0 + 0.02, Y0 + wallH * 0.44, wc(rgb('#3d2c28')), 0, 0.004);
  }
  // market floor and the lit lanes
  pad(f, u0 + 0.03, wallFront, u1 - 0.03, v1, wc(MARKET_FLOOR), Y0, 0.006);

  // Tent rows: ridge across the lane, a hue per pitch, and an aisle (with parasols and lamps) between rows
  const tentD = 0.34;
  const postH = 0.108;
  const rise = 0.058;
  const rows = clamp(Math.round(D / 0.8), 1, 4);
  const usable0 = wallFront + 0.03;
  const usable1 = v1 - 0.2;
  const pitch = (usable1 - usable0) / rows;
  const nT = clamp(Math.round(W / 0.36), 2, 14);
  const slot = (W - 0.08) / nT;
  const tw = slot * 0.86;
  const aisles: number[] = [];
  const poles: Array<{ u: number; v: number }> = [];
  for (let k = 0; k < rows; k++) {
    const vB = usable0 + k * pitch;
    const vF = vB + tentD;
    const aisleV = vF + (pitch - tentD) / 2 + (k === rows - 1 ? 0 : 0);
    aisles.push(k === rows - 1 ? (vF + v1 - 0.02) / 2 : aisleV);
    for (let i = 0; i < nT; i++) {
      const tu = u0 + 0.04 + (i + 0.5) * slot;
      const idx = lot.tx + i + k * 3;
      const open = nT > 3 && r(760 + k * 13 + i) < 0.12; // a pitch not let: the counter stands in the open
      const hue = wc(stratifiedPick(TENTS, idx, lot.ty + k, 745));
      if (!open) tent(c, tu, tw, vB, vF, floorY + postH, rise, hue, wc(TENT_CREAM), lit > 0);
      // four timber posts
      detail(f, () => {
        if (open) return;
        for (const du of [-1, 1]) for (const [pv, d] of [[vB, 1], [vF, -1]] as Array<[number, number]>) f.box(s, tu + du * (tw / 2 - 0.016), floorY, pv + d * 0.016, 0.014, postH, 0.014, timber);
      });
      // counter with a cloth, and crates of goods
      const cloth = wc(stratifiedPick(TENTS, idx + 3, lot.ty + k, 747));
      f.box(s, tu, floorY, vB + 0.09, tw * 0.74, 0.042, 0.07, wc(P.wood), { top: cloth });
      detail(f, () => {
        const goods = 2 + Math.floor(r(790 + k * 13 + i) * 3);
        for (let q = 0; q < goods; q++) {
          const gu = tu + (q - (goods - 1) / 2) * 0.05;
          f.box(s, gu, floorY + 0.042, vB + 0.09 + (q % 2 === 0 ? -0.01 : 0.012), 0.034, 0.02, 0.03, wc(stratifiedPick(PRODUCE, idx + q, lot.ty + k, 749)));
        }
        if (open) f.cyl(s, tu, floorY + 0.045, vB + 0.14, 0.05, 0.01, cloth, 8, 0.05);
      });
    }
    // lamp poles along the front of each row (every second slot)
    for (let i = 1; i < nT; i += 2) poles.push({ u: u0 + 0.04 + i * slot, v: vF + 0.03 });
  }

  // Aisles: a light lane that glows at night, tables with big parasols, lamp poles with warm orbs, bunting
  for (const av of aisles) {
    const laneW = 0.09;
    if (lit > 0) f.rbox(e, u0 + 0.06, av - laneW / 2, u1 - 0.06, av + laneW / 2, floorY, 0.004, wc(LANE), { e: 0.4 });
    else f.rbox(s, u0 + 0.06, av - laneW / 2, u1 - 0.06, av + laneW / 2, floorY, 0.004, wc(LANE));
    const laneY = floorY + 0.004;
    detail(f, () => {
      const tables = clamp(Math.round(W / 0.46), 1, 9);
      for (let i = 0; i < tables; i++) {
        const tu = u0 + 0.1 + ((i + 0.5) * (W - 0.2)) / tables;
        const tv = av + (i % 2 === 0 ? 0.075 : -0.075);
        f.cyl(s, tu, laneY, tv, 0.025, 0.045, wc(P.wood), 6, 0.02);
        f.box(m, tu, laneY + 0.04, tv, 0.006, 0.05, 0.006, wc(P.steelDark));
        f.cyl(s, tu, laneY + 0.082, tv, 0.062, 0.022, wc(stratifiedPick(TENTS, lot.tx + i, lot.ty + 5, 751)), 8, 0.004);
      }
    });
  }
  const orbY = floorY + 0.19;
  detail(f, () => {
    for (const p of poles) {
      f.box(m, p.u, floorY, p.v, 0.007, 0.19, 0.007, wc(P.steelDark));
      if (lit > 0) f.ellipsoid(e, p.u, orbY + 0.012, p.v, 0.02, 0.02, 0.02, WARM, 6, 3, 0.8);
      else f.ellipsoid(s, p.u, orbY + 0.012, p.v, 0.02, 0.02, 0.02, wc(rgb('#d8d2c0')), 6, 3);
    }
    // bunting strung between neighbouring poles of the same row
    for (let i = 0; i + 1 < poles.length; i++) {
      const a = poles[i];
      const b = poles[i + 1];
      if (Math.abs(a.v - b.v) > 0.01) continue;
      const len = b.u - a.u;
      const flags = clamp(Math.round(len / 0.06), 2, 10);
      for (let q = 0; q < flags; q++) {
        const t = (q + 0.5) / flags;
        const fy = orbY - 0.004 - 0.012 * Math.sin(Math.PI * t);
        f.face(s, a.u + len * t, a.v, 0, 1, -0.02, 0.02, fy - 0.034, fy, stratifiedPick(BUNTING, lot.tx + q, lot.ty + i, 753), 0, 0);
      }
    }
  });

  // Kept chimney with painted bands, back left
  const chu = u0 + 0.14;
  const chv = v0 + 0.02; // astride the back wall, clear of the first tent row
  for (let i = 0; i < 5; i++) f.box(s, chu, Y0 + i * 0.075, chv, 0.075 - i * 0.003, 0.075, 0.075 - i * 0.003, wc(i % 2 === 0 ? TENTS[0] : TENT_CREAM), { top: wc(shade(brick, 0.8)) });
  f.box(s, chu, Y0 + 0.375, chv, 0.094, 0.016, 0.094, wc(shade(brick, 0.85)));

  // Sign gate at the street: timber posts, a teal board with lit lettering blocks, and flag poles
  const gateV = v1 + 0.06;
  const gateW = clamp(0.22 + hu * 0.06, 0.22, 0.4);
  for (const sgn of [-1, 1]) f.box(s, sgn * gateW, Y0, gateV, 0.03, 0.2, 0.03, timber);
  f.rbox(s, -gateW - 0.025, gateV - 0.012, gateW + 0.025, gateV + 0.012, Y0 + 0.15, 0.07, wc(rgb('#1f6f6a')));
  const letters = 6;
  const lw = (gateW * 2 * 0.8) / (letters * 1.5);
  for (let i = 0; i < letters; i++) {
    const lu = -gateW * 0.8 + (i + 0.5) * ((gateW * 1.6) / letters);
    if (lit > 0) f.face(e, lu, gateV + 0.012, 0, 1, -lw / 2, lw / 2, Y0 + 0.163, Y0 + 0.207, WARM, 0.8, 0.004);
    else f.face(s, lu, gateV + 0.012, 0, 1, -lw / 2, lw / 2, Y0 + 0.163, Y0 + 0.207, wc(TENT_CREAM), 0, 0.004);
  }
  flagPole(f, -gateW - 0.07, gateV, Y0, 0.27, wc(TENTS[0]));
  flagPole(f, gateW + 0.07, gateV, Y0, 0.27, wc(TENTS[1]));

  // A cart or two outside the gate on a bigger lot, and a bench
  detail(f, () => {
    if (boarded) return;
    const carts = clamp(Math.floor(hu / 0.6), 0, 3);
    for (let i = 0; i < carts; i++) {
      const cu = (i % 2 === 0 ? -1 : 1) * (gateW + 0.18 + Math.floor(i / 2) * 0.17);
      if (Math.abs(cu) > hu - 0.1) continue;
      f.box(s, cu, Y0, gateV + 0.005, 0.1, 0.04, 0.05, wc(P.wood), { top: wc(stratifiedPick(TENTS, lot.tx + i, lot.ty, 755)) });
      f.box(m, cu, Y0 + 0.04, gateV + 0.005, 0.004, 0.07, 0.004, wc(P.steelDark));
      f.cyl(s, cu, Y0 + 0.1, gateV + 0.005, 0.055, 0.012, wc(stratifiedPick(TENTS, lot.tx + i, lot.ty + 1, 757)), 8, 0.004);
    }
    bench(f, hu - 0.14, gateV + 0.01, true, Y0);
  });
}

export function buildLoftApartments(lot: Lot): void {
  keepColours(loftLook)(lot);
}

export function buildGalleryLoft(lot: Lot): void {
  keepColours(galleryLook)(lot);
}

export function buildCraftMarket(lot: Lot): void {
  keepColours(marketLook)(lot);
}
