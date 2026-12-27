/**
 * AD5 round 6 (docs/features/building-variety.md): more farm designs for the agricultural edge. Lives in its own file
 * so industrial.ts keeps the base farm (homestead / windmill / red barn / greenhouse); registry.ts picks a design per
 * lot with a stable hash and keeps the base design part of the time so the countryside still varies.
 *
 *  farm → longhouse farmstead (era 1–2): low timber longhouse under a deep thatched hip roof, strip fields, wattle
 *         yard with haystacks and a granary on staddle stones
 *       → dairy farm (era 3–5): gambrel-roofed barn with hay hood and big doors, twin silos (concrete staves, or
 *         blue glass-lined from era 4), white-railed paddock with cows
 *       → grain farm (era 4–5): row of corrugated grain bins with a bucket-elevator leg, steel machine shed,
 *         clapboard farmhouse with a porch and big golden fields
 *       → orchard (era 2–5): rows of round fruit trees on mown alleys, farmhouse and an open packing shed
 *       → vineyard estate (era 2–5): trellised vine rows, a stone farmhouse with a dovecote tower and cypresses
 *
 * Farms are common across the map, so every design keeps its triangle count close to the base farm: crops, trees
 * and buildings are a few big shapes, and animals, posts, bales and crates go through detail(). Every design has a
 * yard lamp outside detail() (e = 1) so a powered farm still shows a light at far zoom; nothing is emissive when
 * lot.lit is 0 or the lot is abandoned / damaged.
 */
import type { GeoBatch } from '../geoKit.ts';
import {
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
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
import { propFenceRun, propTrough, yardPaint, yardShrub } from './industrial.ts';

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
    seed: lot.tx * k + lot.ty * 29,
  };
}

const Y0 = 0.008;
const LAMP = rgb('#ffe9b8');
const CROP_GOLD = rgb('#c49334');
const CROP_GREEN = rgb('#6c8f35');
const FALLOW = rgb('#8a6c45');
const FURROW = rgb('#7a5f3b');
const PASTURE = rgb('#7fae4e');

/**
 * Farm yard lamp: a lamp box on the wall or a short pole that stays on steadily at night (e = 2.78).
 */
function yardLamp(f: Frame, u: number, v: number, y: number, lit: number, pole = 0): void {
  if (lit <= 0) return;
  if (pole > 0) detail(f, () => f.box(f.b.m, u, y, v, 0.006, pole, 0.006, P.steelDark));
  f.box(f.b.e, u, y + pole, v, 0.016, 0.012, 0.016, LAMP, { e: 2.78 });
}

/** Crop rows across a rect: furrowed soil strips with a crop band on each, running along u or v. */
function cropRows(f: Frame, u0: number, v0: number, u1: number, v1: number, alongV: boolean, col: RGB, soil: RGB, pitch = 0.09): void {
  const s = f.b.s;
  const span = alongV ? u1 - u0 : v1 - v0;
  // capped so a 2x2 farm costs about the same as a 1x1 one (wider rows instead of more of them)
  const n = Math.max(2, Math.min(10, Math.round(span / pitch)));
  const step = span / n;
  // one furrowed soil slab under all the crop bands (a slab per row cost 10 triangles each for the same look)
  f.rbox(s, u0, v0, u1, v1, Y0, 0.004, soil);
  for (let i = 0; i < n; i++) {
    const a0 = (alongV ? u0 : v0) + i * step + step * 0.08;
    const a1 = a0 + step * 0.84;
    const c0 = a0 + step * 0.14, c1 = a1 - step * 0.14;
    if (alongV) f.rbox(s, c0, v0 + 0.01, c1, v1 - 0.01, Y0 + 0.004, 0.01, col);
    else f.rbox(s, u0 + 0.01, c0, u1 - 0.01, c1, Y0 + 0.004, 0.01, col);
  }
}

/** Simple farmhouse: walls, one row of windows on the front and the +u side, a pitched roof with a chimney. */
function farmhouse(
  f: Frame,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  wall: RGB,
  roof: RGB,
  trim: RGB,
  lit: number,
  seed: number,
  o: { floors?: number; kind?: 'gable' | 'hip'; ridgeU?: boolean; roofH?: number } = {}
): number {
  const s = f.b.s;
  const floors = o.floors ?? 1;
  const fh = FLOOR_H * 0.85;
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.012, shade(wall, 0.72), 0.003);
  const H = floors * fh;
  f.rbox(s, u0, v0, u1, v1, base, H, wall, { top: shade(wall, 0.8) });
  const ys: number[] = [];
  for (let k = 0; k < floors; k++) ys.push(base + k * fh + fh * 0.26);
  windowRows(f, u0, v0, u1, v1, 0, ys, seed, { bays: Math.max(2, Math.round((u1 - u0) / 0.07)), wFrac: 0.45, winH: fh * 0.46, lit: lit * 0.7, lintel: trim, noFloors: true });
  windowRows(f, u0, v0, u1, v1, 1, ys, seed + 1, { bays: Math.max(1, Math.round((v1 - v0) / 0.08)), wFrac: 0.45, winH: fh * 0.46, lit: lit * 0.6, lintel: trim, noFloors: true });
  // front door, framed (frame and leaf on separate offsets)
  const dm = u0 + (u1 - u0) * 0.3;
  f.face(s, dm, v1, 0, 1, -0.017, 0.017, base, base + fh * 0.7, trim, 0, 0.003);
  f.face(s, dm, v1, 0, 1, -0.012, 0.012, base, base + fh * 0.64, P.door, 0, 0.006);
  const ridgeU = o.ridgeU ?? u1 - u0 >= v1 - v0;
  pitchedRoof(f, u0, v0, u1, v1, base + H, o.roofH ?? Math.min(0.08, Math.min(u1 - u0, v1 - v0) * 0.55), roof, {
    kind: o.kind ?? 'gable',
    ridgeU,
    overhang: 0.014,
    trim,
    gableWall: wall,
    chimney: { u: ridgeU ? u1 - 0.03 : (u0 + u1) / 2, v: ridgeU ? (v0 + v1) / 2 : v0 + 0.03, col: shade(wall, 0.75) },
  });
  return base + H;
}

/** Cow / sheep: an ellipsoid body and a box head (near-only, call inside detail()). */
function beast(f: Frame, u: number, v: number, alongU: boolean, col: RGB, head: RGB, k = 1): void {
  const ru = (alongU ? 0.03 : 0.016) * k, rv = (alongU ? 0.016 : 0.03) * k;
  f.ellipsoid(f.b.s, u, Y0 + 0.032 * k, v, ru, 0.02 * k, rv, col, 6, 3);
  const hu = alongU ? 0.032 * k : 0, hv = alongU ? 0 : 0.032 * k;
  f.box(f.b.s, u + hu, Y0 + 0.03 * k, v + hv, 0.016 * k, 0.016 * k, 0.016 * k, head);
  f.box(f.b.s, u, Y0, v, alongU ? 0.04 * k : 0.018 * k, 0.014 * k, alongU ? 0.018 * k : 0.04 * k, shade(col, 0.6));
}

/* ------------------------------------------------------------------------------------------ */
/* Longhouse farmstead (era 1–2)                                                               */
/* ------------------------------------------------------------------------------------------ */
/**
 * Early farmstead: a low timber-and-daub longhouse under a deep thatched hip roof (people at one end, animals at the
 * other), long strip fields beside it, a wattle-fenced yard with haystacks, a granary raised on staddle stones and a
 * couple of sheep.
 */
export function buildLonghouseFarm(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 53);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9a8550')), 0, Y0);

  // open strip fields on the +u side: long narrow strips along v, crops rotating with fallow
  const fu0 = 0.0, fu1 = hu - 0.05, fv0 = -hv + 0.06, fv1 = hv - 0.06;
  const n = Math.max(3, Math.round((fu1 - fu0) / 0.08));
  const step = (fu1 - fu0) / n;
  const off = Math.floor(r(601) * 3);
  for (let i = 0; i < n; i++) {
    const k = (i + off) % 3;
    const col = wc(k === 0 ? CROP_GOLD : k === 1 ? CROP_GREEN : FALLOW);
    f.rbox(s, fu0 + i * step + 0.006, fv0, fu0 + (i + 1) * step - 0.006, fv1, Y0, k === 2 ? 0.004 : 0.011, col);
  }

  // longhouse at the back: daub walls, timber corner posts, door on the yard side, thatch reaching low
  const lu0 = -hu + 0.07, lu1 = -0.05, lv0 = -hv + 0.08, lv1 = lv0 + Math.min(0.2, hv * 0.42);
  const daub = wc(tintCol(lot, P.stucco[2], 602, 0.5));
  const timber = wc(P.timber);
  const thatch = wc(shade(P.thatch, 0.92 + r(603) * 0.14));
  const wallH = 0.05;
  f.rbox(s, lu0, lv0, lu1, lv1, Y0, wallH, daub, { top: shade(daub, 0.8) });
  for (const [pu, pv] of [[lu0, lv0], [lu1, lv0], [lu0, lv1], [lu1, lv1]]) f.box(s, pu, Y0, pv, 0.014, wallH, 0.014, timber);
  const dm = lu0 + (lu1 - lu0) * 0.38;
  f.face(s, dm, lv1, 0, 1, -0.02, 0.02, Y0, Y0 + 0.042, timber, 0, 0.004);
  pitchedRoof(f, lu0, lv0, lu1, lv1, Y0 + wallH, Math.min(0.13, (lv1 - lv0) * 0.75), thatch, {
    kind: 'hip',
    ridgeU: true,
    overhang: 0.03,
    trim: shade(thatch, 0.78),
  });
  // lantern by the door (the one light that stays on)
  yardLamp(f, dm + 0.04, lv1 + 0.008, Y0 + 0.036, lit);

  // wattle-fenced yard in front of the longhouse
  const yu0 = lu0, yu1 = lu1, yv0 = lv1 + 0.05, yv1 = hv - 0.06;
  if (yv1 - yv0 > 0.1) {
    fence(f, yu0, yv0, yu1, yv1, 0.026, wc(P.woodLight), 0.07, Y0);
    // haystacks: squat cones of thatch-coloured hay
    const hay = wc(shade(P.thatch, 1.08));
    f.cyl(s, yu0 + 0.06, Y0, yv0 + 0.06, 0.036, 0.055, hay, 8, 0.01);
    if (yu1 - yu0 > 0.25) f.cyl(s, yu0 + 0.14, Y0, yv0 + 0.075, 0.03, 0.045, shade(hay, 0.94), 8, 0.008);
    // granary on staddle stones (stones near-only; the body floats a hair above the yard at far zoom)
    const gu = yu1 - 0.06, gv = yv1 - 0.06;
    detail(f, () => {
      for (const [du, dv] of [[-0.022, -0.022], [0.022, -0.022], [-0.022, 0.022], [0.022, 0.022]]) {
        f.cyl(s, gu + du, Y0, gv + dv, 0.007, 0.022, wc(P.limestone[3]), 5, 0.004);
      }
    });
    f.box(s, gu, Y0 + 0.024, gv, 0.06, 0.036, 0.06, wc(P.woodLight));
    pitchedRoof(f, gu - 0.03, gv - 0.03, gu + 0.03, gv + 0.03, Y0 + 0.06, 0.035, thatch, { kind: 'gable', ridgeU: true, overhang: 0.008 });
    if (!boarded) {
      detail(f, () => {
        beast(f, (yu0 + yu1) / 2 - 0.02, (yv0 + yv1) / 2 + 0.01, true, wc(rgb('#e8e2d2')), wc(rgb('#3a3430')), 0.75);
        beast(f, (yu0 + yu1) / 2 + 0.05, (yv0 + yv1) / 2 - 0.03, false, wc(rgb('#ddd5c2')), wc(rgb('#3a3430')), 0.7);
      });
    }
  }
  // field-edge cart and a tree
  if (!boarded) {
    detail(f, () => {
      f.box(s, fu0 + 0.03, Y0 + 0.012, hv - 0.035, 0.05, 0.016, 0.03, wc(P.wood));
      f.hcylV(m, hv - 0.052, hv - 0.018, fu0 + 0.03, Y0 + 0.012, 0.012, wc(P.timber), 6, true);
    });
    f.tree(-hu + 0.06, hv - 0.06, 0.36, r(9), false, Y0);
  }
  void seed;
}

/* ------------------------------------------------------------------------------------------ */
/* Dairy farm (era 3–5)                                                                        */
/* ------------------------------------------------------------------------------------------ */
const BARN_COLS: RGB[] = ['#a8362c', '#9b3a2e', '#b4473a', '#e8e3d6', '#7a5a3c'].map(rgb);

/**
 * Gambrel (two-pitch) roof with the ridge along v, so the gable ends face the street and the yard. Slopes come out
 * of a five-point profile (eave, knee, ridge, knee, eave); the gable walls fill the profile at v0 and v1.
 */
function gambrelRoofV(f: Frame, u0: number, v0: number, u1: number, v1: number, y: number, h: number, col: RGB, gable: RGB): number {
  const s = f.b.s;
  const du = u1 - u0;
  const ov = 0.014, ext = 0.01;
  const P5: [number, number][] = [
    [u0 - ov, y - ov * 0.6],
    [u0 + du * 0.14, y + h * 0.62],
    [(u0 + u1) / 2, y + h],
    [u1 - du * 0.14, y + h * 0.62],
    [u1 + ov, y - ov * 0.6],
  ];
  const ev0 = v0 - ext, ev1 = v1 + ext;
  for (let i = 0; i < 4; i++) {
    const [ua, ya] = P5[i], [ub, yb] = P5[i + 1];
    const c = i === 0 || i === 3 ? shade(col, 0.9) : col;
    f.quad(s, [ua, ya, ev0], [ua, ya, ev1], [ub, yb, ev1], [ub, yb, ev0], c);
    // underside, so the eaves don't look hollow from below the overhang
    f.quad(s, [ua, ya - 0.004, ev1], [ua, ya - 0.004, ev0], [ub, yb - 0.004, ev0], [ub, yb - 0.004, ev1], shade(col, 0.6));
  }
  // gable walls (inside the wall line), fan from the centre of the eave line
  const G: [number, number][] = [[u0, y], [u0 + du * 0.14, y + h * 0.62 - 0.006], [(u0 + u1) / 2, y + h - 0.008], [u1 - du * 0.14, y + h * 0.62 - 0.006], [u1, y]];
  const um = (u0 + u1) / 2;
  for (let i = 0; i < 4; i++) {
    const [ua, ya] = G[i], [ub, yb] = G[i + 1];
    f.tri(s, [um, y, v1], [ub, yb, v1], [ua, ya, v1], gable);
    f.tri(s, [um, y, v0], [ua, ya, v0], [ub, yb, v0], gable);
  }
  return y + h;
}

/**
 * Dairy farm: a gambrel-roofed barn end-on to the street with big framed doors, a hay-loft door under a hay hood and
 * a yard lamp; twin silos behind (concrete staves before era 4, blue glass-lined after); a white-railed paddock with
 * a few cows, round bales and milk churns.
 */
export function buildDairyFarm(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 61);
  const { hu, hv, r, era } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a8945e')), 0, Y0);

  // barn on the -u side, long axis along v
  const bu0 = -hu + 0.07, bu1 = bu0 + Math.min(0.34, hu * 0.7);
  const bv0 = -hv + 0.1, bv1 = hv - 0.17;
  const barn = wc(tintCol(lot, pick(BARN_COLS, r(611)), 612, 0.6));
  const white = barn[0] > 0.8 ? wc(rgb('#8c2f28')) : wc(P.white);
  const roofCol = wc(r(613) < 0.5 ? P.slateDark : rgb('#6f7478'));
  const base = plinth(f, bu0, bv0, bu1, bv1, Y0, 0.016, wc(P.limestone[3]), 0.004);
  const wallH = 0.1;
  f.rbox(s, bu0, bv0, bu1, bv1, base, wallH, barn, { top: shade(barn, 0.7) });
  const topY = gambrelRoofV(f, bu0, bv0, bu1, bv1, base + wallH, Math.min(0.16, (bu1 - bu0) * 0.5), roofCol, barn);
  // street gable: big framed doors, hay-loft door, hay hood, lamp
  const um = (bu0 + bu1) / 2;
  const dw = Math.min(0.07, (bu1 - bu0) * 0.24);
  f.face(s, um, bv1, 0, 1, -dw, dw, base, base + 0.084, white, 0, 0.003);
  f.face(s, um, bv1, 0, 1, -dw + 0.008, dw - 0.008, base, base + 0.076, wc(shade(barn, 0.62)), 0, 0.006);
  detail(f, () => f.face(s, um, bv1, 0, 1, -dw + 0.008, dw - 0.008, base + 0.036, base + 0.042, white, 0, 0.009));
  const loftY = base + wallH + 0.02;
  f.face(s, um, bv1, 0, 1, -0.026, 0.026, loftY, loftY + 0.05, white, 0, 0.003);
  f.face(s, um, bv1, 0, 1, -0.019, 0.019, loftY, loftY + 0.043, wc(P.door), 0, 0.006);
  f.box(s, um, topY - 0.03, bv1 + 0.022, 0.05, 0.012, 0.03, roofCol);
  yardLamp(f, um + dw + 0.02, bv1 + 0.008, base + 0.07, lit);
  // side windows: a row of small stall windows
  windowRows(f, bu0, bv0, bu1, bv1, 1, [base + 0.045], seed, { bays: Math.max(3, Math.round((bv1 - bv0) / 0.11)), wFrac: 0.4, winH: 0.026, lit: lit * 0.5, lintel: white, noFloors: true });
  detail(f, () => {
    // white corner boards, louvered barn cupola & water trough in the paddock
    for (const [cu, cv] of [[bu0, bv1], [bu1, bv1]]) f.box(s, cu, base, cv + 0.002, 0.012, wallH, 0.008, white);
    f.box(s, um, topY - 0.004, (bv0 + bv1) / 2, 0.036, 0.028, 0.036, white, { top: roofCol });
    f.box(m, um, topY + 0.024, (bv0 + bv1) / 2, 0.006, 0.022, 0.006, P.steelDark);
  });

  // twin silos behind the paddock, against the back fence
  const glassLined = era >= 4 && r(614) < 0.6;
  const siloCol = wc(glassLined ? rgb('#3f74a8') : P.concrete[2]);
  const capCol = wc(glassLined ? P.white : P.steel);
  const R = 0.052;
  const siloH = 0.3 + (era >= 4 ? 0.06 : 0) + r(615) * 0.04;
  const su0 = bu1 + 0.08, sv = bv0 + 0.05;
  const nSilo = hu - su0 > 0.3 ? 2 : 1;
  for (let i = 0; i < nSilo; i++) {
    const su = su0 + i * (2 * R + 0.03);
    const h = siloH - i * 0.04;
    f.cyl(s, su, Y0, sv, R, h, siloCol, 8);
    f.dome(s, su, Y0 + h, sv, R, capCol, 8, 2, 0.7);
    detail(f, () => {
      f.cyl(m, su, Y0 + h * 0.5, sv, R + 0.003, 0.005, glassLined ? P.white : P.steelDark, 8);
      f.box(m, su - R - 0.006, Y0, sv, 0.008, h, 0.014, P.steelDark);
    });
  }
  detail(f, () => f.box(m, (bu1 + su0) / 2, base + wallH * 0.8, sv, su0 - bu1 - R, 0.01, 0.014, P.steel));

  // paddock with white rails, cows
  const pu0 = bu1 + 0.05, pu1 = hu - 0.05, pv0 = sv + R + 0.06, pv1 = hv - 0.05;
  if (pu1 - pu0 > 0.12 && pv1 - pv0 > 0.12) {
    // grass inset 5 mm inside the rails, so the slab's side faces never share a plane with the fence panels
    f.rbox(s, pu0 + 0.005, pv0 + 0.005, pu1 - 0.005, pv1 - 0.005, Y0, 0.004, wc(PASTURE));
    fence(f, pu0, pv0, pu1, pv1, 0.026, wc(P.white), 0, Y0);
    if (!boarded) {
      const nCow = Math.min(3, 1 + Math.floor(((pu1 - pu0) * (pv1 - pv0)) / 0.2));
      detail(f, () => {
        for (let i = 0; i < nCow; i++) {
          const cu = pu0 + 0.05 + r(620 + i) * (pu1 - pu0 - 0.1);
          const cv = pv0 + 0.05 + r(630 + i) * (pv1 - pv0 - 0.1);
          const brown = r(640 + i) < 0.3;
          beast(f, cu, cv, r(650 + i) < 0.5, wc(brown ? rgb('#7a4a2e') : rgb('#ecebe6')), wc(brown ? rgb('#5a3420') : rgb('#2a2a2c')));
        }
      });
    }
  }
  detail(f, () => {
    // rail fence along the back field and a water trough in the paddock (farms are common: kept inside the farm budget)
    propFenceRun(f, -hu + 0.035, -hv + 0.035, hu - 0.035, -hv + 0.035, Y0, wc(P.woodLight));
    if (pu1 - pu0 > 0.12 && pv1 - pv0 > 0.12) propTrough(f, pu1 - 0.06, pv0 + 0.035, Y0 + 0.004, true, wc(P.wood));
  });
  // round bales and churns in the barn yard
  if (!boarded) {
    detail(f, () => {
      const bv = bv1 + 0.05;
      if (hv - bv > 0.06) {
        f.hcylU(s, bu0 + 0.01, bu0 + 0.05, bv + 0.01, Y0 + 0.022, 0.022, wc(shade(P.thatch, 1.1)), 6, true);
        f.hcylU(s, bu0 + 0.06, bu0 + 0.1, bv + 0.02, Y0 + 0.022, 0.022, wc(shade(P.thatch, 1.02)), 6, true);
      }
      for (let k = 0; k < 2; k++) f.cyl(m, um + dw + 0.03 + k * 0.016, Y0, bv1 + 0.03, 0.007, 0.022, P.steel, 5);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Grain farm (era 4–5)                                                                        */
/* ------------------------------------------------------------------------------------------ */
const BIN_COL = rgb('#c3c8cc');
const SHED_COLS: RGB[] = ['#5f7a5a', '#9c3b2f', '#6f7c86', '#c9c2b0'].map(rgb);
const TRACTOR_COLS: RGB[] = ['#3f7a3a', '#c2412f', '#2f5f9c', '#d7a13a'].map(rgb);

/**
 * Prairie grain farm: a gravel farmyard at the back with a row of corrugated steel grain bins and a tall bucket-
 * elevator leg feeding them, a steel machine shed, a clapboard farmhouse with a porch in the front corner and wide
 * golden fields filling the rest of the lot.
 */
export function buildGrainFarm(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 67);
  const { hu, hv, r } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a89363')), 0, Y0);
  // farmyard at the back
  const yv1 = -hv + Math.min(0.46, hv * 0.9);
  f.rbox(s, -hu + 0.05, -hv + 0.05, hu - 0.05, yv1, Y0, 0.003, wc(P.gravel));

  // grain bins along the back with conical roofs; the leg stands at the end of the row
  const R = 0.062;
  const nBins = Math.max(2, Math.min(4, Math.floor((hu * 2 - 0.5) / (2 * R + 0.03))));
  const bv = -hv + 0.05 + R + 0.02;
  const bin = wc(BIN_COL);
  const binRoof = wc(shade(BIN_COL, 1.06));
  let bu = -hu + 0.06 + R;
  const binTops: [number, number][] = [];
  for (let i = 0; i < nBins; i++) {
    const h = 0.12 + (i % 2) * 0.03 + r(661 + i) * 0.02;
    f.cyl(s, bu, Y0, bv, R, h, bin, 10, R, shade(bin, 0.9));
    f.cyl(s, bu, Y0 + h, bv, R + 0.006, 0.042, binRoof, 8, 0.012);
    binTops.push([bu, Y0 + h + 0.042]);
    bu += 2 * R + 0.03;
  }
  const legU = bu - R + 0.02, legH = 0.4 + r(669) * 0.06;
  f.box(m, legU, Y0, bv, 0.034, legH, 0.034, wc(P.steel));
  f.box(m, legU, Y0 + legH, bv, 0.05, 0.03, 0.05, wc(shade(P.steel, 0.9)));
  // aviation-style steady lamp on the leg head (e = 3.85 pure red; reads at far zoom)
  if (lit > 0) f.box(f.b.e, legU, Y0 + legH + 0.03, bv, 0.014, 0.012, 0.014, rgb('#ff5a4a'), { e: 3.85 });
  detail(f, () => {
    // spouts from the leg head down to each bin roof + receiving hopper & machine-shed ridge vent
    for (const [tu, ty] of binTops) {
      const a: [number, number, number] = [legU, Y0 + legH, bv - 0.006];
      const b: [number, number, number] = [tu, ty, bv - 0.006];
      f.quad(m, [a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], b[1] + 0.008, b[2]], [a[0], a[1] + 0.008, a[2]], P.steelDark);
      f.quad(m, [a[0], a[1] + 0.008, a[2] + 0.012], [b[0], b[1] + 0.008, b[2] + 0.012], [b[0], b[1], b[2] + 0.012], [a[0], a[1], a[2] + 0.012], P.steelDark);
    }
    f.box(m, legU + 0.026, Y0, bv, 0.006, legH, 0.012, P.steelDark);
    f.box(m, legU, Y0, bv + 0.038, 0.044, 0.024, 0.036, P.steelDark);
  });

  // steel machine shed at the other end of the yard
  const mu1 = hu - 0.06, mu0 = Math.max(legU + 0.06, mu1 - 0.3), mv0 = -hv + 0.06, mv1 = Math.min(yv1 - 0.04, mv0 + 0.24);
  if (mu1 - mu0 > 0.14) {
    const clad = wc(tintCol(lot, pick(SHED_COLS, r(671)), 672, 0.5));
    const sh = 0.085;
    f.rbox(s, mu0, mv0, mu1, mv1, Y0, sh, clad, { top: shade(clad, 0.8) });
    pitchedRoof(f, mu0, mv0, mu1, mv1, Y0 + sh, 0.045, wc(rgb('#8c9399')), { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: clad });
    const dmu = (mu0 + mu1) / 2;
    f.face(s, dmu, mv1, 0, 1, -(mu1 - mu0) * 0.32, (mu1 - mu0) * 0.32, Y0, Y0 + sh * 0.82, wc(shade(clad, 0.55)), 0, 0.004);
    yardLamp(f, dmu, mv1 + 0.008, Y0 + sh * 0.9, lit);
  }

  // farmhouse in the front corner; fields fill the rest
  const hu0 = -hu + 0.07, hu1 = hu0 + Math.min(0.22, hu * 0.46), hv1 = hv - 0.08, hv0 = Math.max(yv1 + 0.06, hv1 - 0.18);
  const clap = wc(r(673) < 0.7 ? P.white : rgb('#e6dcc4'));
  farmhouse(f, hu0, hv0, hu1, hv1, clap, wc(r(674) < 0.5 ? P.slateDark : rgb('#6b3a30')), wc(shade(clap, 0.82)), lit, seed, { ridgeU: true });
  // porch: a thin roof slab on near-only posts
  f.rbox(s, hu0 + 0.01, hv1 + 0.004, hu1 - 0.01, hv1 + 0.04, Y0 + FLOOR_H * 0.6, 0.008, wc(shade(clap, 0.75)));
  detail(f, () => {
    for (const pu of [hu0 + 0.014, hu1 - 0.014]) f.box(s, pu, Y0, hv1 + 0.036, 0.006, FLOOR_H * 0.6, 0.006, clap);
  });
  const fu0 = hu1 + 0.05;
  if (hu - 0.05 - fu0 > 0.1) cropRows(f, fu0, yv1 + 0.04, hu - 0.05, hv - 0.05, r(675) < 0.5, wc(r(676) < 0.75 ? CROP_GOLD : CROP_GREEN), wc(FURROW), 0.085);
  // a short run of rail fence closes the field off from the road (farms are common: kept inside the farm budget)
  detail(f, () => propFenceRun(f, hu - 0.47, hv - 0.026, hu - 0.033, hv - 0.026, Y0, wc(P.woodLight)));
  if (!boarded) {
    detail(f, () => {
      const tc = wc(pick(TRACTOR_COLS, r(677)));
      const tu = (legU + mu0) / 2, tv = yv1 - 0.06;
      f.box(s, tu, Y0 + 0.012, tv, 0.06, 0.022, 0.032, tc);
      f.box(s, tu - 0.012, Y0 + 0.034, tv, 0.026, 0.026, 0.026, shade(tc, 0.8));
      f.hcylV(m, tv - 0.022, tv + 0.022, tu + 0.02, Y0 + 0.016, 0.016, P.steelDark, 6, true);
    });
  }
}

/* ------------------------------------------------------------------------------------------ */
/* Orchard (era 2–5)                                                                           */
/* ------------------------------------------------------------------------------------------ */
const LEAF_COLS: RGB[] = ['#4f8a38', '#5a9440', '#467f33', '#649a45'].map(rgb);
const FRUIT_COLS: RGB[] = ['#c8352b', '#e08a2a', '#d9c23a', '#b8432f'].map(rgb);

/**
 * Orchard: rows of small round-crowned fruit trees on mown grass alleys, fruit in the near view, a farmhouse of the
 * era's material at the back and an open-sided packing shed with stacked crates.
 */
export function buildOrchard(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 71);
  const { hu, hv, r, era, season } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.lawn), 0, Y0);
  // worn cart track from the packing shed to the road, and bee-friendly flowers beside it
  yardPaint(f, hu - 0.13, -hv + 0.24, hu - 0.065, hv - 0.035, Y0, wc(rgb('#c4a876')));
  detail(f, () => {
    for (let i = 0; i < 3; i++) yardShrub(f, -hu + 0.07 + i * 0.075, hv - 0.04, Y0, 0.024, wc(rgb(i === 1 ? '#e8b93c' : '#e58aa8')));
  });

  // farmhouse and packing shed along the back
  const wall = wc(era <= 2 ? P.stucco[1] : era === 3 ? pick(P.bricks, r(681)) : r(682) < 0.6 ? P.white : P.stucco[3]);
  const roof = wc(era <= 3 ? P.terracotta : P.slateDark);
  const trim = wc(era <= 2 ? P.timber : P.limestone[2]);
  const hu0 = -hu + 0.06, hu1 = hu0 + Math.min(0.22, hu * 0.46), hv0 = -hv + 0.06, hv1 = hv0 + 0.16;
  farmhouse(f, hu0, hv0, hu1, hv1, wall, roof, trim, lit, seed, { floors: era >= 3 && r(683) < 0.5 ? 2 : 1, ridgeU: true });
  const pu0 = hu1 + 0.06, pu1 = Math.min(hu - 0.06, pu0 + 0.24), pv0 = hv0, pv1 = hv0 + 0.13;
  if (pu1 - pu0 > 0.1) {
    const post = wc(era <= 3 ? P.timber : P.steelDark);
    f.rbox(s, pu0, pv0, pu1, pv0 + 0.02, Y0, 0.07, wc(P.woodLight));
    detail(f, () => {
      for (const pu of [pu0 + 0.006, (pu0 + pu1) / 2, pu1 - 0.006]) f.box(s, pu, Y0, pv1 - 0.006, 0.008, 0.07, 0.008, post);
    });
    pitchedRoof(f, pu0, pv0, pu1, pv1, Y0 + 0.07, 0.035, wc(era <= 3 ? P.terracottaDark : rgb('#8c9399')), { kind: 'gable', ridgeU: true, overhang: 0.01 });
    if (!boarded) detail(f, () => cargoCrates(f, (pu0 + pu1) / 2, (pv0 + pv1) / 2 + 0.01, Y0, seed, { count: 3, scale: 0.55 }));
    yardLamp(f, pu1 - 0.03, pv1 + 0.01, Y0, lit, 0.075);
  } else {
    yardLamp(f, hu1 + 0.03, hv1 + 0.02, Y0, lit, 0.075);
  }

  // tree rows in front: crowns and cone trunks in the core, fruit near-only
  const ou0 = -hu + 0.08, ou1 = hu - 0.07, ov0 = hv1 + 0.08, ov1 = hv - 0.07;
  // a 3 x 3 grid on a 1-wide lot, 4 x 3 on wider ones (at most 12 trees): bigger lots get bigger trees, not more
  const cols = hu > 0.75 ? 4 : 3;
  const rows = ov1 - ov0 > 0.4 ? 3 : 2;
  const pitch = Math.min((ou1 - ou0) / (cols - 1), (ov1 - ov0) / (rows - 1));
  const kLot = Math.min(1.5, Math.max(1, pitch / 0.2));
  const leafy = season !== 'Winter';
  const autumn = season === 'Autumn';
  const fruit = wc(pick(FRUIT_COLS, r(684)));
  for (let j = 0; j < rows; j++) {
    const tv = ov0 + (j * (ov1 - ov0)) / (rows - 1);
    // mown alley under each row
    f.flat(s, ou0 - 0.03, tv - 0.03, ou1 + 0.03, tv + 0.03, Y0 + 0.003, wc(P.lawnDark));
    for (let i = 0; i < cols; i++) {
      const tu = ou0 + (i * (ou1 - ou0)) / (cols - 1) + (j % 2 ? 0.012 : -0.012);
      const k = kLot * (0.85 + r(690 + i + j * 7) * 0.3);
      const crown = autumn ? wc(mixLeaf(pick(LEAF_COLS, r(700 + i + j * 7)), 0.5)) : wc(pick(LEAF_COLS, r(700 + i + j * 7)));
      if (leafy) f.ellipsoid(s, tu, Y0 + 0.062 * k, tv, 0.042 * k, 0.032 * k, 0.042 * k, crown, 5, 3);
      else f.cyl(s, tu, Y0 + 0.03 * k, tv, 0.03 * k, 0.05 * k, wc(rgb('#6b5a48')), 5, 0.008);
      // trunk: a 4-triangle tapering spike in the core (not detail()), so the crown never floats at far zoom
      f.cyl(s, tu, Y0, tv, 0.007, 0.05 * k, wc(P.wood), 4, 0);
      // fruit on every third tree
      if (leafy && !boarded && (i + j * 2) % 3 === 0) {
        detail(f, () => {
          const a = r(710 + i + j * 7) * Math.PI * 2;
          f.box(s, tu + Math.cos(a) * 0.038 * k, Y0 + 0.05 * k, tv + Math.sin(a) * 0.038 * k, 0.01, 0.01, 0.01, fruit);
        });
      }
    }
  }
  void m;
}

function mixLeaf(c: RGB, k: number): RGB {
  const gold = rgb('#c98a2f');
  return [c[0] + (gold[0] - c[0]) * k, c[1] + (gold[1] - c[1]) * k, c[2] + (gold[2] - c[2]) * k] as RGB;
}

/* ------------------------------------------------------------------------------------------ */
/* Vineyard estate (era 2–5)                                                                   */
/* ------------------------------------------------------------------------------------------ */
/**
 * Vineyard estate: trellised vine rows on warm earth filling most of the lot, a stone farmhouse with a low terracotta
 * hip roof and a square dovecote tower at the back, cypresses by the drive, a pergola and wine barrels.
 */
export function buildVineyard(lot: Lot): void {
  const { f, s, m, boarded, lit, wc, seed } = ctx(lot, 73);
  const { hu, hv, r, season } = lot;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b49a68')), 0, Y0);

  // farmhouse (mas) at the back-left, dovecote tower beside it
  const stone = wc(tintCol(lot, pick([P.limestone[0], P.limestone[3], P.stucco[4], P.stucco[1]], r(721)), 722, 0.5));
  const roof = wc(pick(P.oldTownRoof, r(723)));
  const trim = wc(shade(stone, 0.8));
  const hu0 = -hu + 0.06, hu1 = hu0 + Math.min(0.26, hu * 0.54), hv0 = -hv + 0.06, hv1 = hv0 + 0.16;
  farmhouse(f, hu0, hv0, hu1, hv1, stone, roof, trim, lit, seed, { floors: 2, kind: 'hip', roofH: 0.045 });
  const tu = hu1 + 0.05, tv = hv0 + 0.045;
  if (tu + 0.04 < hu - 0.05) {
    const th = FLOOR_H * 2.4;
    f.box(s, tu, Y0, tv, 0.075, th, 0.075, shade(stone, 0.96));
    detail(f, () => {
      for (const du of [-0.016, 0.016]) f.face(s, tu + du, tv + 0.0375, 0, 1, -0.006, 0.006, Y0 + th - 0.05, Y0 + th - 0.035, P.winDay, 0, 0.003);
      // dovecote limestone string course & roof finial
      f.box(s, tu, Y0 + th - 0.068, tv, 0.082, 0.008, 0.082, trim);
      f.cyl(m, tu, Y0 + th + 0.045, tv, 0.004, 0.024, P.steelDark, 4);
    });
    pitchedRoof(f, tu - 0.0375, tv - 0.0375, tu + 0.0375, tv + 0.0375, Y0 + th, 0.045, roof, { kind: 'hip', overhang: 0.01 });
  }
  // pergola and barrels in front of the house
  const gv = hv1 + 0.04;
  detail(f, () => {
    for (const pu of [hu0 + 0.02, hu0 + 0.1]) f.box(s, pu, Y0, gv + 0.04, 0.008, 0.07, 0.008, wc(P.wood));
    f.rbox(s, hu0 + 0.01, hv1 + 0.004, hu0 + 0.11, gv + 0.045, Y0 + 0.07, 0.006, wc(rgb('#5e7f34')));
    if (!boarded) for (let k = 0; k < 2; k++) f.hcylU(s, hu0 + 0.14 + k * 0.03, hu0 + 0.165 + k * 0.03, gv + 0.02, Y0 + 0.012, 0.012, wc(P.wood), 6, true);
  });
  yardLamp(f, hu0 + 0.06, hv1 + 0.008, Y0 + FLOOR_H * 0.65, lit);

  // vine rows along v on the front and side; leaves turn in autumn and are bare in winter
  const vu0 = -hu + 0.07, vu1 = hu - 0.06, vv0 = hv1 + 0.11, vv1 = hv - 0.06;
  const leaf = season === 'Autumn' ? rgb('#a8763a') : season === 'Winter' ? rgb('#6b5a48') : rgb('#5e7f34');
  // at most 10 rows (wider rows and spacing on bigger lots), over one warm-earth slab
  const nRows = Math.max(3, Math.min(10, Math.round((vu1 - vu0) / 0.08)));
  const step = (vu1 - vu0) / nRows;
  f.rbox(s, vu0, vv0, vu1, vv1, Y0, 0.003, wc(rgb('#8a6a45')));
  for (let i = 0; i < nRows; i++) {
    const cu = vu0 + (i + 0.5) * step;
    f.rbox(s, cu - 0.009, vv0 + 0.01, cu + 0.009, vv1 - 0.01, Y0 + 0.003, season === 'Winter' ? 0.02 : 0.038, wc(shade(leaf, 0.94 + (i % 2) * 0.08)));
  }
  detail(f, () => {
    // end posts on every other row
    for (let i = 0; i < nRows; i += 2) {
      const cu = vu0 + (i + 0.5) * step;
      f.cyl(m, cu, Y0, vv0 + 0.004, 0.004, 0.046, P.wood, 3, 0);
      f.cyl(m, cu, Y0, vv1 - 0.004, 0.004, 0.046, P.wood, 3, 0);
    }
  });
  // a rose bush at the head of every third row, as vintners do
  detail(f, () => {
    for (let i = 0; i < nRows; i += 3) yardShrub(f, vu0 + (i + 0.5) * step, vv1 + 0.022, Y0, 0.022, wc(rgb('#d9546a')));
  });
  // cypresses along the right edge of the house yard
  if (!boarded) {
    const cu = hu - 0.06;
    f.tree(cu, hv1 + 0.03, 0.3, r(724), true, Y0);
    if (hv > 0.6) f.tree(cu, hv1 - 0.09, 0.3, r(725), true, Y0);
  }
}
