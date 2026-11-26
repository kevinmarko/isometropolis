/**
 * AD5 round 7 (docs/art-direction/ad5_building_variety.md): more designs for the commercial zone in every era.
 * Lives in its own file so modular.ts keeps the base market / tavern / bank / emporium. The registry asks
 * `pickCommerceVariant` only on lots its district rules leave alone; the picker keeps the base design on 38% of
 * the lots that reach it, so cities still differ.
 *
 *  market   → barter ring (era 1): hide lean-tos round a hearth and a trade pole, baskets and rugs
 *           → trading post (era 1): raised timber store on stilts, trade counter under a hide awning, fur bales
 *           → stoa (era 2–3): colonnaded hall with shop doors and a tile roof, stalls on the agora in front
 *           → macellum (era 2): ring of tabernae round a court with a round tholos in the middle
 *           → market cross (era 3+, old town): timber guildhall over an open stone arcade, a cupola, a stone cross
 *           → canopy market (era 4): farmers' market sheds with striped canopies, produce tables, string lights
 *           → food-truck yard (era 4–5): 1.5-storey seating pavilion with tables, festoons and a kiosk; trucks behind
 *           → floating bazaar (era 5): four rising tiers of canopied stall platforms round a tall beacon spire
 *  bank     → treasury (era 1–2): era 1 a log strongroom on a stone platform; era 2 a marble distyle treasury
 *           → strong tower (era 1–3): round stone vault tower in a walled yard with a counting hut
 *           → money-changer's loggia (era 2–3): bankers' tables under a colonnade / arcade, strongroom behind
 *           → palazzo bank (era 3+): Florentine rusticated palazzo, arched windows, deep cornice, tower or altana
 *           → neoclassical hall (era 4–5): one tall banking hall behind a full-width giant order on a podium
 *           → drive-thru pavilion (era 4–5): low glass pavilion, teller canopy over two lanes, pylon sign
 *           → crystal vault (era 5): faceted crystal on a stepped plinth with shard satellites and lit seams
 *  tavern   → mead hall (era 1–2): long hall, deep roof, crossed gable horns, torches, brew hut on bigger lots
 *           → round alehouse (era 1): thatched roundhouse with porch, brewing fire and cauldron
 *           → thermopolium (era 2): Roman street bar with a jar counter onto the street and a balcony
 *           → coaching inn (era 2–4): front range over a carriage arch, stable wing and coach yard
 *           → pub (era 3–5): tiled ground floor, etched windows, fascia, hanging baskets and sign (ale-stake era 3)
 *           → brewpub (era 4–5): copper tanks in a glass tank room before a brick hall, beer garden
 *           → skyport cantina (era 5): two-tier domed cantina with roof terrace, raised pad with a parked ship, patio
 *  emporium → caravanserai (era 1–2): walled court with a tall gate portal, camels and bales
 *           → tabernae row (era 2): two-storey row of shop bays behind a portico, goods spilling out
 *
 * Rules (AD5): fine props (signs, barrels, goods, tables, animals) go through detail(); every design keeps a lit
 * lamp, fire or sign outside detail() at e >= 0.9 on powered lots; nothing is emissive when lot.lit is 0 or the
 * lot is abandoned / damaged; stacked surfaces are at least 0.002 apart. Per-lot rolls use salts 441–449 only.
 */
import type { GeoBatch } from '../geoKit.ts';
import type { StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import type { LotBuilder } from './registry.ts';
import {
  AWNINGS_X,
  FLOOR_H,
  Frame,
  Lot,
  P,
  RGB,
  V3,
  car,
  cargoCrates,
  cornice,
  detail,
  hash01,
  lampPost,
  pad,
  pick,
  pitchedRoof,
  plinth,
  rgb,
  shade,

  weatherCol,
  windowRows,
} from './kit.ts';
import { archFace } from './heroKit.ts';

/* ------------------------------------------------------------------------------------------ */
/* Shared helpers                                                                              */
/* ------------------------------------------------------------------------------------------ */
interface Ctx {
  lot: Lot;
  f: Frame;
  s: GeoBatch;
  m: GeoBatch;
  e: GeoBatch;
  g: GeoBatch;
  hu: number;
  hv: number;
  boarded: boolean;
  /** 0 when the lot is dark, abandoned or damaged. */
  lit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function ctx(lot: Lot, k: number): Ctx {
  const boarded = lot.abandoned || lot.damaged;
  const f = lot.f;
  return {
    lot,
    f,
    s: f.b.s,
    m: f.b.m,
    e: f.b.e,
    g: f.b.g,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    lit: boarded ? 0 : lot.lit,
    wc: (c: RGB): RGB => weatherCol(lot, c),
    seed: lot.tx * k + lot.ty * 31,
  };
}

/** Per-lot roll from the reserved salt band (441–449); `i` > 0 gives further independent rolls on the same salt. */
function rr(c: Ctx, salt: number, i = 0): number {
  return i === 0 ? c.lot.r(salt) : hash01(c.seed + i * 7, i * 13 + 1, salt);
}

const Y0 = 0.008;
const WARM = rgb('#ffd890');
const SIGN_LIT = rgb('#ffe7b0');
const FIRE = rgb('#ff9a3c');
const CHAR = rgb('#3a3330');
const EARTH = rgb('#9a8456');
const STONE = rgb('#8f8a80');
const DARK_IN = rgb('#2b2420');
const HIDES: RGB[] = ['#b08a5a', '#c9a878', '#8a6a48', '#d8c4a0', '#9c7650'].map(rgb);
const PRODUCE: RGB[] = ['#c8503a', '#e8c23a', '#6c9a3a', '#e07a2a', '#8a3a6a', '#e8e2d2'].map(rgb);
const BASKET = rgb('#b8925a');
const POMPEII = rgb('#9e3a2c');
const COPPER = rgb('#c27a45');
const NEON: RGB[] = ['#ff5ad0', '#5ae8ff', '#ffd45a', '#8aff7a'].map(rgb);
const SKY_METAL = rgb('#cfd6e0');

/** Lamp / lantern body: emissive (e) when the lot is powered, a dull glass box otherwise. Outside detail(). */
function lamp(c: Ctx, u: number, y: number, v: number, sz: number, col: RGB = WARM, e = 1): void {
  if (c.lit > 0) c.f.box(c.e, u, y, v, sz, sz * 1.2, sz, col, { e });
  else c.f.box(c.s, u, y, v, sz, sz * 1.2, sz, shade(col, 0.45));
}

/** Torch on a pole: the flame glows (e = 1) on powered lots, a charred head otherwise. */
function torch(c: Ctx, u: number, v: number, h = 0.07): void {
  c.f.box(c.s, u, Y0, v, 0.008, h, 0.008, c.wc(P.timber));
  if (c.lit > 0) c.f.box(c.e, u, Y0 + h, v, 0.014, 0.018, 0.014, FIRE, { e: 1 });
  else c.f.box(c.s, u, Y0 + h, v, 0.012, 0.008, 0.012, CHAR);
}

/** Hearth / fire glow on a stone ring. */
function hearth(c: Ctx, u: number, v: number, r: number, y = Y0): void {
  c.f.cyl(c.s, u, y, v, r, 0.012, c.wc(STONE), 8);
  if (c.lit > 0) c.f.cyl(c.e, u, y + 0.012, v, r * 0.6, 0.014, FIRE, 6, r * 0.15, undefined, 1);
  else c.f.cyl(c.s, u, y + 0.012, v, r * 0.6, 0.004, CHAR, 6);
}

/** Two-sided sheet (awning, hide, canopy): the up-facing side gets `top`, the down-facing side `under`. */
function sheet(c: Ctx, a: V3, b: V3, cc: V3, d: V3, top: RGB, under: RGB, bat: GeoBatch = c.s): void {
  // local frame keeps handedness, so the local normal's y sign is the world one
  const ny = (b[2] - a[2]) * (cc[0] - a[0]) - (b[0] - a[0]) * (cc[2] - a[2]);
  c.f.quad(bat, a, b, cc, d, ny >= 0 ? top : under);
  c.f.quad(bat, d, cc, b, a, ny >= 0 ? under : top);
}

/** Row of round columns along u at v (seg-sided shafts, square abacus caps near-only). */
function colonnadeU(c: Ctx, u0: number, u1: number, v: number, y: number, h: number, n: number, col: RGB, r = 0.011, seg = 6): void {
  for (let i = 0; i < n; i++) {
    const cu = n === 1 ? (u0 + u1) / 2 : u0 + (i / (n - 1)) * (u1 - u0);
    c.f.cyl(c.s, cu, y, v, r, h, col, seg);
  }
  detail(c.f, () => {
    for (let i = 0; i < n; i++) {
      const cu = n === 1 ? (u0 + u1) / 2 : u0 + (i / (n - 1)) * (u1 - u0);
      c.f.box(c.s, cu, y + h - 0.006, v, r * 2.5, 0.008, r * 2.5, shade(col, 1.05));
    }
  });
}

/** Door on a wall plane: frame then leaf, each on its own offset. */
function door(c: Ctx, cu: number, cv: number, nu: number, nv: number, t: number, w: number, y: number, h: number, leaf: RGB = P.door, off = 0.004): void {
  c.f.face(c.s, cu, cv, nu, nv, t - w / 2 - 0.005, t + w / 2 + 0.005, y, y + h + 0.005, c.wc(shade(leaf, 0.7)), 0, off);
  c.f.face(c.s, cu, cv, nu, nv, t - w / 2, t + w / 2, y, y + h, c.wc(leaf), 0, off + 0.0025);
}

/** Lit opening (shop interior / doorway): warm e >= 0.9 at night, dark by day. Offset `off` from the wall. */
function opening(c: Ctx, cu: number, cv: number, nu: number, nv: number, t0: number, t1: number, y0: number, y1: number, off = 0.004, e = 0.9): void {
  if (c.lit > 0) c.f.face(c.e, cu, cv, nu, nv, t0, t1, y0, y1, WARM, e, off);
  else c.f.face(c.s, cu, cv, nu, nv, t0, t1, y0, y1, c.boarded ? c.wc(shade(P.wood, 0.75)) : DARK_IN, 0, off);
}

/** Hanging sign on an iron bracket out from a front wall at v = edge (near-only; lit faces e = 0.95). */
function hangSign(c: Ctx, u: number, edge: number, y: number, col: RGB, w = 0.036, h = 0.03): void {
  detail(c.f, () => {
    const bv = edge + 0.032;
    c.f.box(c.m, u, y + h, edge + 0.02, 0.005, 0.005, 0.04, P.steelDark);
    c.f.box(c.s, u, y, bv, w, h, 0.006, c.wc(col));
    if (c.lit > 0) for (const nv of [1, -1]) c.f.face(c.e, u, bv + nv * 0.003, 0, nv, -w * 0.36, w * 0.36, y + h * 0.25, y + h * 0.75, SIGN_LIT, 0.95, 0.002);
  });
}

/** Market stall: trestle table, two back posts and a sloped awning that drops toward +v; goods near-only. */
function stall(c: Ctx, u: number, v: number, w: number, d: number, aw: RGB, seed: number): void {
  const { f, s } = c;
  f.box(s, u, Y0, v, w, 0.03, d, c.wc(P.woodLight), { top: c.wc(P.wood) });
  const y1 = Y0 + 0.088, y0 = Y0 + 0.064;
  for (const t of [-1, 1]) f.box(s, u + t * (w / 2 - 0.006), Y0 + 0.03, v - d / 2 + 0.006, 0.006, y1 - Y0 - 0.03, 0.006, c.wc(P.timber));
  const ew = w / 2 + 0.008;
  sheet(c, [u - ew, y1, v - d / 2], [u + ew, y1, v - d / 2], [u + ew, y0, v + d / 2 + 0.02], [u - ew, y0, v + d / 2 + 0.02], c.wc(aw), shade(c.wc(aw), 0.7));
  if (c.boarded) return;
  detail(f, () => {
    const n = Math.max(2, Math.min(4, Math.round(w / 0.035)));
    for (let i = 0; i < n; i++) {
      const gu = u - w / 2 + ((i + 0.5) / n) * w;
      f.box(s, gu, Y0 + 0.03, v + 0.004, (w / n) * 0.7, 0.01, d * 0.6, pick(PRODUCE, hash01(seed, i, 442)));
    }
  });
}

/** Basket with a heap of goods (near-only). */
function basket(c: Ctx, u: number, v: number, col: RGB, y = Y0): void {
  c.f.cyl(c.s, u, y, v, 0.011, 0.014, c.wc(BASKET), 5, 0.014);
  c.f.dome(c.s, u, y + 0.014, v, 0.012, col, 5, 2, 0.6);
}

/** Simple wheel-less cart / coach body (near-only). */
function cart(c: Ctx, u: number, v: number, alongU: boolean, col: RGB): void {
  const L = 0.08, W = 0.045;
  c.f.box(c.s, u, Y0 + 0.02, v, alongU ? L : W, 0.035, alongU ? W : L, col, { top: shade(col, 0.85) });
  for (const t of [-1, 1]) {
    if (alongU) c.f.hcylV(c.m, v - W / 2 - 0.006, v - W / 2 - 0.002, u + t * L * 0.3, Y0 + 0.016, 0.016, P.timber, 6, true);
    else c.f.hcylU(c.m, u - W / 2 - 0.006, u - W / 2 - 0.002, v + t * L * 0.3, Y0 + 0.016, 0.016, P.timber, 6, true);
  }
}

/* ------------------------------------------------------------------------------------------ */
/* MARKET                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Era 1 barter ring: hide lean-tos round a hearth and a painted trade pole, rugs and baskets under each. */
export function buildBarterRing(lot: Lot): void {
  const c = ctx(lot, 443);
  const { f, s, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(EARTH));
  const Ru = hu * 0.6, Rv = hv * 0.6;
  // trampled inner ground, hearth and trade pole
  f.cyl(s, 0, Y0, 0, Math.min(Ru, Rv) * 0.55, 0.003, wc(shade(EARTH, 0.86)), 12);
  hearth(c, 0, 0.02, 0.04, Y0 + 0.003);
  f.cyl(s, -0.06, Y0 + 0.003, -0.07, 0.012, 0.17, wc(P.timber), 6);
  f.box(s, -0.06, Y0 + 0.173, -0.07, 0.034, 0.02, 0.034, wc(pick([P.red, rgb('#2f5d45'), P.yellow], rr(c, 443))));
  const n = Math.min(8, Math.max(5, Math.round((Ru + Rv) * 6)));
  const a0 = rr(c, 444) * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2;
    // the street side (+v) stays open as the way in
    if (Math.sin(a) > 0.86) continue;
    const ca = Math.cos(a), sa = Math.sin(a);
    const cu = ca * Ru, cv = sa * Rv;
    const tu = -sa, tv = ca, w = 0.06, d = 0.045;
    const hide = wc(pick(HIDES, hash01(c.seed, i, 445)));
    // lean-to: high edge toward the hearth, low edge outward
    const iu = cu - ca * d, iv = cv - sa * d, ou = cu + ca * d, ov = cv + sa * d;
    sheet(c, [iu - tu * w, Y0 + 0.078, iv - tv * w], [iu + tu * w, Y0 + 0.078, iv + tv * w], [ou + tu * w, Y0 + 0.036, ov + tv * w], [ou - tu * w, Y0 + 0.036, ov - tv * w], hide, shade(hide, 0.7));
    for (const t of [-1, 1]) f.box(s, iu + tu * w * 0.9 * t, Y0, iv + tv * w * 0.9 * t, 0.007, 0.078, 0.007, wc(P.timber));
    if (boarded) continue;
    detail(f, () => {
      f.flat(s, cu - 0.035, cv - 0.035, cu + 0.035, cv + 0.035, Y0 + 0.002, wc(pick(HIDES, hash01(c.seed, i, 446))));
      basket(c, cu + tu * 0.03, cv + tv * 0.03, pick(PRODUCE, hash01(c.seed, i, 447)), Y0 + 0.002);
      basket(c, cu - tu * 0.028, cv - tv * 0.028, pick(PRODUCE, hash01(c.seed, i, 448)), Y0 + 0.002);
    });
  }
  // two torches at the open front
  torch(c, -0.1, hv - 0.09);
  torch(c, 0.1, hv - 0.09);
}

/** Era 1 trading post: raised log store on stilts, trade counter under a hide awning, fur bales and crates. */
export function buildTradingPost(lot: Lot): void {
  const c = ctx(lot, 447);
  const { f, s, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(EARTH, 1.05)));
  const u0 = -hu + 0.1, u1 = hu - 0.1, v0 = -hv + 0.1, v1 = v0 + Math.min(0.26, hv * 0.6);
  const plank = wc(shade(P.woodLight, 0.9 + rr(c, 448) * 0.15));
  const thatch = wc(shade(P.thatch, 0.92 + rr(c, 449) * 0.14));
  const fy = Y0 + 0.045;
  for (const [pu, pv] of [[u0 + 0.012, v0 + 0.012], [u1 - 0.012, v0 + 0.012], [u0 + 0.012, v1 - 0.012], [u1 - 0.012, v1 - 0.012]]) f.box(s, pu, Y0, pv, 0.016, 0.045, 0.016, wc(P.timber));
  detail(f, () => {
    for (const pu of [(u0 + u1) / 2]) for (const pv of [v0 + 0.012, v1 - 0.012]) f.box(s, pu, Y0, pv, 0.014, 0.045, 0.014, wc(P.timber));
  });
  f.rbox(s, u0 - 0.012, v0 - 0.01, u1 + 0.012, v1 + 0.045, fy, 0.01, wc(P.wood));
  f.rbox(s, u0, v0, u1, v1, fy + 0.01, 0.06, plank, { top: shade(plank, 0.8) });
  door(c, (u0 + u1) / 2, v1, 0, 1, 0, 0.04, fy + 0.01, 0.048);
  pitchedRoof(f, u0, v0, u1, v1, fy + 0.07, Math.min(0.11, (v1 - v0) * 0.6), thatch, { kind: 'gable', ridgeU: true, overhang: 0.025, trim: shade(thatch, 0.8), gableWall: plank });
  // ladder up to the deck (near-only)
  detail(f, () => f.box(s, u0 + 0.05, Y0, v1 + 0.052, 0.03, fy - Y0 + 0.008, 0.006, wc(P.timber)));
  // trade counter in front with a hide awning on two poles
  const cv = v1 + 0.13;
  const cu0 = u0 + 0.04, cu1 = u1 - 0.04;
  f.rbox(s, cu0, cv - 0.02, cu1, cv + 0.02, Y0, 0.034, wc(P.woodLight), { top: wc(P.wood) });
  const hide = wc(pick(HIDES, rr(c, 443, 1)));
  sheet(c, [cu0 - 0.01, Y0 + 0.11, cv - 0.06], [cu1 + 0.01, Y0 + 0.11, cv - 0.06], [cu1 + 0.01, Y0 + 0.075, cv + 0.04], [cu0 - 0.01, Y0 + 0.075, cv + 0.04], hide, shade(hide, 0.7));
  for (const pu of [cu0, cu1]) f.box(s, pu, Y0, cv + 0.036, 0.008, 0.075, 0.008, wc(P.timber));
  torch(c, cu1 + 0.03, cv + 0.06, 0.08);
  if (boarded) return;
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const bu = cu0 + 0.03 + i * ((cu1 - cu0 - 0.06) / 3);
      f.box(s, bu, Y0 + 0.034, cv, 0.03, 0.012, 0.026, wc(pick(HIDES, hash01(c.seed, i, 444))));
    }
    cargoCrates(f, u1 + 0.02, v0 + 0.06, Y0, c.seed, { count: 3, scale: 0.7 });
    basket(c, u0 - 0.03, v1 + 0.08, pick(PRODUCE, rr(c, 445, 2)));
  });
}

/** Era 2–3 stoa: colonnaded hall with shop doors along its back wall under a tile roof, stalls on the agora. */
export function buildStoa(lot: Lot): void {
  const c = ctx(lot, 449);
  const { f, s, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[2]));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06;
  const depth = Math.min(0.24, hv * 0.5), v1 = v0 + depth;
  const marble = wc(pick(P.marble, rr(c, 443)));
  const wall = wc(pick([P.stucco[0], P.stucco[3], P.limestone[0]], rr(c, 444)));
  const trim = wc(P.limestone[1]);
  const sty = plinth(f, u0, v0, u1, v1, Y0, 0.024, wc(P.limestone[3]), 0.006);
  const colH = FLOOR_H * 1.25;
  const vb = v0 + depth * 0.45;
  // enclosed back range with shop doors; end walls close the open hall
  f.rbox(s, u0, v0, u1, vb, sty, colH + 0.022, wall);
  for (const [a, b] of [[u0, u0 + 0.018], [u1 - 0.018, u1]]) f.rbox(s, a, vb, b, v1 - 0.006, sty, colH + 0.022, wall);
  const n = Math.min(Math.max(4, Math.round((u1 - u0) / 0.11)), 9);
  colonnadeU(c, u0 + 0.03, u1 - 0.03, v1 - 0.016, sty, colH, n, marble);
  f.rbox(s, u0 + 0.002, v1 - 0.03, u1 - 0.002, v1, sty + colH, 0.02, trim);
  const bays = Math.max(2, n - 1);
  const bw = (u1 - u0 - 0.06) / bays;
  for (let i = 0; i < bays; i++) {
    const t = u0 + 0.03 + (i + 0.5) * bw;
    if (i % 2 === 0) opening(c, t, vb, 0, 1, -bw * 0.22, bw * 0.22, sty, sty + colH * 0.7);
    else door(c, t, vb, 0, 1, 0, bw * 0.4, sty, colH * 0.7, wc(shade(P.door, 1.3)));
  }
  pitchedRoof(f, u0, v0, u1, v1, sty + colH + 0.022, Math.min(0.09, depth * 0.38), wc(P.terracotta), { kind: 'gable', ridgeU: true, overhang: 0.016, trim, gableWall: wall });
  // agora: stalls and a herm / statue on a pedestal
  const av0 = v1 + 0.08, av1 = hv - 0.1;
  // busier agora on higher-level lots
  const ns = Math.max(1, Math.min(3, lot.level + (u1 - u0 > 1 ? 1 : 0)));
  if (av1 - av0 > 0.06) {
    for (let i = 0; i < ns; i++) {
      const su = u0 + 0.06 + ((i + 0.5) / ns) * (u1 - u0 - 0.12);
      stall(c, su, (av0 + av1) / 2, Math.min(0.1, (u1 - u0) / ns - 0.06), 0.05, pick(AWNINGS_X, hash01(c.seed, i, 445)), c.seed + i);
    }
  }
  f.box(s, u1 - 0.04, Y0, hv - 0.06, 0.03, 0.04, 0.03, trim);
  f.box(s, u1 - 0.04, Y0 + 0.04, hv - 0.06, 0.016, 0.05, 0.016, wc(rgb('#7a6a4a')));
  lamp(c, u0 + 0.04, Y0 + 0.06, hv - 0.06, 0.016, FIRE);
  f.box(s, u0 + 0.04, Y0, hv - 0.06, 0.012, 0.06, 0.012, wc(P.steelDark));
  void boarded;
}

/** Era 2 macellum: three ranges of tabernae round a paved court, a gate on the street and a round tholos. */
export function buildMacellum(lot: Lot): void {
  const c = ctx(lot, 453);
  const { f, s, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.08;
  const wd = Math.min(0.13, (u1 - u0) * 0.18);
  const wall = wc(pick([P.stucco[1], P.stucco[4], P.stucco[0]], rr(c, 446)));
  const roof = wc(P.terracotta);
  const trim = wc(P.limestone[1]);
  const H = FLOOR_H * 1.15;
  // inner court paving
  f.rbox(s, u0 + wd, v0 + wd, u1 - wd, v1, Y0, 0.003, wc(P.limestone[2]));
  const ranges: [number, number, number, number, boolean][] = [
    [u0, v0, u1, v0 + wd, true],
    [u0, v0 + wd + 0.004, u0 + wd, v1 - 0.03, false],
    [u1 - wd, v0 + wd + 0.004, u1, v1 - 0.03, false],
  ];
  for (const [a, b, cc, d, ridgeU] of ranges) {
    f.rbox(s, a, b, cc, d, Y0, H, wall);
    pitchedRoof(f, a, b, cc, d, Y0 + H, ridgeU ? 0.05 : 0.062, roof, { kind: 'hip', ridgeU, overhang: 0.012, trim });
  }
  // shop openings onto the court
  const nb = Math.max(2, Math.round((u1 - u0 - 2 * wd) / 0.12));
  for (let i = 0; i < nb; i++) {
    const t = u0 + wd + ((i + 0.5) / nb) * (u1 - u0 - 2 * wd);
    opening(c, t, v0 + wd, 0, 1, -0.028, 0.028, Y0 + 0.003, Y0 + H * 0.7);
  }
  const ns = Math.max(1, Math.round((v1 - v0 - wd - 0.03) / 0.14));
  for (let i = 0; i < ns; i++) {
    const vv = v0 + wd + 0.004 + ((i + 0.5) / ns) * (v1 - 0.03 - v0 - wd - 0.004);
    opening(c, u0 + wd, vv, 1, 0, -0.026, 0.026, Y0 + 0.003, Y0 + H * 0.7);
    opening(c, u1 - wd, vv, -1, 0, -0.026, 0.026, Y0 + 0.003, Y0 + H * 0.7);
  }
  // gate piers and lintel on the street
  for (const t of [-1, 1]) f.box(s, t * 0.07, Y0, v1 - 0.012, 0.022, H + 0.02, 0.022, trim);
  f.rbox(s, -0.085, v1 - 0.024, 0.085, v1, Y0 + H + 0.02, 0.022, trim);
  // tholos in the court
  const tu = (u0 + u1) / 2, tv = (v0 + wd + v1) / 2 + 0.01, tr = Math.min(0.075, (u1 - u0 - 2 * wd) * 0.24);
  f.cyl(s, tu, Y0 + 0.003, tv, tr + 0.012, 0.02, trim, 10);
  const th = FLOOR_H * 0.85;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    f.cyl(s, tu + Math.cos(a) * tr * 0.85, Y0 + 0.023, tv + Math.sin(a) * tr * 0.85, 0.007, th, wc(pick(P.marble, 0.3)), 5);
  }
  f.cyl(s, tu, Y0 + 0.023 + th, tv, tr, 0.014, trim, 10);
  f.cyl(s, tu, Y0 + 0.037 + th, tv, tr + 0.012, 0.055, roof, 10, 0);
  f.cyl(c.s, tu, Y0 + 0.023, tv, tr * 0.45, 0.022, wc(P.limestone[0]), 8);
  lamp(c, tu, Y0 + 0.023 + th * 0.55, tv, 0.016);
  if (boarded) return;
  detail(f, () => {
    for (let i = 0; i < 3; i++) basket(c, u0 + wd + 0.04 + i * 0.05, v0 + wd + 0.03, pick(PRODUCE, hash01(c.seed, i, 447)), Y0 + 0.003);
  });
}

/** Era 3 market cross: timber-framed guildhall raised on an open stone arcade, louvre cupola, a stone cross. */
export function buildMarketCross(lot: Lot): void {
  const c = ctx(lot, 445);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a39c8f')));
  const u0 = -hu + 0.1, u1 = hu - 0.1, v0 = -hv + 0.08, v1 = v0 + Math.min(0.34, hv * 0.9);
  const stone = wc(pick(P.limestone, rr(c, 444)));
  const plaster = wc(pick([P.stucco[0], P.stucco[2], P.oldTown[2], P.oldTown[5]], rr(c, 443)));
  const timber = wc(P.timber);
  const roofCol = wc(pick([P.terracottaDark, P.slate, rgb('#8d6a52')], rr(c, 446)));
  const gH = FLOOR_H * 1.05;
  // open arcade of stone piers
  const n = Math.max(2, Math.min(4, Math.round((u1 - u0) / 0.16))) + 1;
  for (let i = 0; i < n; i++) {
    const pu = u0 + 0.015 + (i / (n - 1)) * (u1 - u0 - 0.03);
    for (const pv of [v0 + 0.015, v1 - 0.015]) f.box(s, pu, Y0, pv, 0.026, gH, 0.026, stone);
  }
  // floor slab, then the jettied timber upper floor
  f.rbox(s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + gH, 0.016, timber);
  const uy = Y0 + gH + 0.016, uH = FLOOR_H * 0.95;
  f.rbox(s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, uy, uH, plaster);
  windowRows(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, 0, [uy + 0.025], c.seed, { bays: Math.max(2, Math.round((u1 - u0) / 0.1)), wFrac: 0.4, winH: uH * 0.5, lit, noFloors: true, lintel: timber });
  windowRows(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, 1, [uy + 0.025], c.seed + 1, { bays: 2, wFrac: 0.4, winH: uH * 0.5, lit, noFloors: true, lintel: timber });
  // timber framing on the front (rails core, studs near-only)
  f.face(s, 0, v1 + 0.02, 0, 1, -(u1 - u0) / 2 - 0.02, (u1 - u0) / 2 + 0.02, uy + uH - 0.012, uy + uH - 0.004, timber, 0, 0.002);
  detail(f, () => {
    const k = Math.max(3, Math.round((u1 - u0) / 0.05));
    for (let i = 0; i <= k; i++) {
      const t = -(u1 - u0) / 2 - 0.016 + (i / k) * (u1 - u0 + 0.032);
      f.face(s, 0, v1 + 0.02, 0, 1, t - 0.004, t + 0.004, uy + 0.004, uy + 0.022, timber, 0, 0.002);
    }
  });
  const top = uy + uH;
  const ridge = pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, top, Math.min(0.15, (v1 - v0) * 0.5), roofCol, { kind: 'gable', ridgeU: true, overhang: 0.02, trim: timber, gableWall: plaster });
  // louvre cupola on the ridge with a clock
  const cy = ridge - 0.03;
  f.box(s, 0, cy, (v0 + v1) / 2, 0.05, 0.05, 0.05, timber);
  f.cyl(s, 0, cy + 0.05, (v0 + v1) / 2, 0.042, 0.05, roofCol, 4, 0);
  // market cross in front: stepped base, shaft, head
  const xu = (r(c) < 0.5 ? -1 : 1) * Math.min(hu * 0.5, 0.25), xv = hv - 0.11;
  f.box(s, xu, Y0, xv, 0.07, 0.014, 0.07, stone);
  f.box(s, xu, Y0 + 0.014, xv, 0.046, 0.014, 0.046, shade(stone, 1.05));
  f.box(s, xu, Y0 + 0.028, xv, 0.014, 0.11, 0.014, stone);
  f.box(s, xu, Y0 + 0.11, xv, 0.044, 0.012, 0.012, stone);
  // lanterns hung under the hall (stay lit), stalls in the arcade
  for (const t of [-0.25, 0.25]) lamp(c, t * (u1 - u0), Y0 + gH - 0.026, (v0 + v1) / 2, 0.016);
  if (boarded) return;
  detail(f, () => {
    for (let i = 0; i < n - 1; i++) {
      const su = u0 + 0.015 + ((i + 0.5) / (n - 1)) * (u1 - u0 - 0.03);
      f.box(s, su, Y0, (v0 + v1) / 2 + 0.04, 0.07, 0.028, 0.04, wc(P.woodLight), { top: wc(pick(PRODUCE, hash01(c.seed, i, 448))) });
    }
  });
}

/** Lot roll for builder-internal choices (salt 442). */
function r(c: Ctx): number {
  return rr(c, 442);
}

/** Era 4 farmers' market: steel-framed canopy sheds running back from the street, produce tables, festoons. */
export function buildCanopyMarket(lot: Lot): void {
  const c = ctx(lot, 441);
  const { f, s, m, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b5ada0')));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.07, v1 = hv - 0.14;
  const n = u1 - u0 > 1.2 ? 3 : 2;
  const span = (u1 - u0) / n;
  const colA = wc(pick([rgb('#2f7d4f'), rgb('#b02e2e'), rgb('#2a4a8c'), rgb('#c0662a')], rr(c, 443)));
  const colB = wc(rgb('#efe8d8'));
  for (let k = 0; k < n; k++) {
    const cu = u0 + (k + 0.5) * span, hw = span / 2 - 0.03;
    const ey = Y0 + 0.08, ry = Y0 + 0.112;
    for (const pv of [v0 + 0.01, v1 - 0.01]) for (const t of [-1, 1]) f.box(m, cu + t * (hw - 0.004), Y0, pv, 0.008, ey - Y0, 0.008, P.steelDark);
    detail(f, () => {
      const vm = (v0 + v1) / 2;
      for (const t of [-1, 1]) f.box(m, cu + t * (hw - 0.004), Y0, vm, 0.007, ey - Y0, 0.007, P.steelDark);
    });
    // two-pitch canopy, alternating stripe colours per shed
    const top = k % 2 === 0 ? colA : colB, alt = k % 2 === 0 ? colB : colA;
    sheet(c, [cu - hw - 0.012, ey - 0.004, v1 + 0.01], [cu, ry, v1 + 0.01], [cu, ry, v0 - 0.01], [cu - hw - 0.012, ey - 0.004, v0 - 0.01], top, shade(top, 0.75));
    sheet(c, [cu, ry, v1 + 0.01], [cu + hw + 0.012, ey - 0.004, v1 + 0.01], [cu + hw + 0.012, ey - 0.004, v0 - 0.01], [cu, ry, v0 - 0.01], alt, shade(alt, 0.75));
    // produce tables down both sides
    for (const t of [-1, 1]) f.rbox(s, cu + t * hw * 0.55 - 0.025, v0 + 0.04, cu + t * hw * 0.55 + 0.025, v1 - 0.04, Y0, 0.032, wc(P.woodLight), { top: wc(P.wood) });
    // festoon bulbs under the ridge (stay lit on powered lots)
    if (lit > 0) for (let i = 0; i < 3; i++) f.box(c.e, cu, ry - 0.022, v0 + ((i + 0.5) / 3) * (v1 - v0), 0.01, 0.01, 0.01, WARM, { e: 0.95 });
    if (!boarded) {
      detail(f, () => {
        const nc = Math.max(2, Math.min(3, Math.round((v1 - v0) / 0.2)));
        for (const t of [-1, 1]) {
          for (let i = 0; i < nc; i++) {
            const gv = v0 + 0.05 + ((i + 0.5) / nc) * (v1 - v0 - 0.1);
            f.box(s, cu + t * hw * 0.55, Y0 + 0.032, gv, 0.036, 0.012, 0.04, pick(PRODUCE, hash01(c.seed + k, i * 2 + t, 444)));
          }
        }
      });
    }
  }
  // entrance sign arch at the street
  const sv = hv - 0.08;
  for (const t of [-1, 1]) f.box(m, t * 0.16, Y0, sv, 0.012, 0.13, 0.012, P.steelDark);
  f.rbox(s, -0.17, sv - 0.008, 0.17, sv + 0.008, Y0 + 0.13, 0.034, colA, { top: shade(colA, 0.9) });
  if (lit > 0) for (const nv of [1, -1]) f.face(c.e, 0, sv, 0, nv, -0.12, 0.12, Y0 + 0.138, Y0 + 0.156, SIGN_LIT, 0.95, 0.010);
  else f.face(s, 0, sv, 0, 1, -0.12, 0.12, Y0 + 0.138, Y0 + 0.156, P.white, 0, 0.010);
}

/**
 * Era 4–5 food-truck yard: a covered seating pavilion (corrugated gable in era 4, membrane barrel in era 5) over the
 * front of the lot with picnic tables, festoon lights and a kiosk, planters at the kerb, and food trucks (hover pods
 * in era 5) parked along the back with their hatches toward the tables.
 */
export function buildFoodTruckLot(lot: Lot): void {
  const c = ctx(lot, 446);
  const { f, s, m, hu, hv, wc, boarded, lit } = c;
  const hover = lot.era >= 5;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(hover ? rgb('#c9ced6') : P.asphalt));
  // paved deck under the pavilion (front ~60% of the lot)
  const pu0 = -hu + 0.06, pu1 = hu - 0.06, pv0 = -hv + 0.3, pv1 = hv - 0.075;
  const deck = wc(hover ? rgb('#e6e9ee') : rgb('#b9b3a6'));
  f.rbox(s, pu0, pv0, pu1, pv1, Y0, 0.004, shade(deck, 0.9), { top: deck });
  const dy = Y0 + 0.004;
  detail(f, () => {
    for (let k = 1; k < 4; k++) {
      const jv = pv0 + (k / 4) * (pv1 - pv0);
      f.flat(s, pu0 + 0.01, jv - 0.002, pu1 - 0.01, jv + 0.002, dy + 0.002, shade(deck, 0.82));
    }
  });
  // pavilion: steel posts and a roof about 1.5 storeys up
  const eave = Y0 + FLOOR_H * 1.5;
  const ridge = eave + Math.min(0.07, (pv1 - pv0) * 0.2);
  for (const pu of [pu0 + 0.012, pu1 - 0.012]) for (const pv of [pv0 + 0.012, pv1 - 0.012]) f.box(m, pu, dy, pv, 0.012, eave - dy, 0.012, P.steelDark);
  if (pu1 - pu0 > 0.6) detail(f, () => { for (const pv of [pv0 + 0.012, pv1 - 0.012]) f.box(m, (pu0 + pu1) / 2, dy, pv, 0.01, eave - dy, 0.01, P.steelDark); });
  const roofCol = wc(hover ? rgb('#f2f0ea') : pick([rgb('#8a9096'), rgb('#a24d38'), rgb('#2f5d45'), rgb('#c99a2e')], rr(c, 445)));
  const ov = 0.012, vm = (pv0 + pv1) / 2;
  if (hover) {
    f.barrelU(s, pu0 - ov, pu1 + ov, pv0 - ov, pv1 + ov, eave, ridge - eave + 0.02, roofCol, 8, 0, shade(roofCol, 0.9));
  } else {
    sheet(c, [pu0 - ov, eave, pv1 + ov], [pu1 + ov, eave, pv1 + ov], [pu1 + ov, ridge, vm], [pu0 - ov, ridge, vm], roofCol, shade(roofCol, 0.7));
    sheet(c, [pu0 - ov, ridge, vm], [pu1 + ov, ridge, vm], [pu1 + ov, eave, pv0 - ov], [pu0 - ov, eave, pv0 - ov], shade(roofCol, 0.9), shade(roofCol, 0.7));
    for (const ue of [pu0 - ov, pu1 + ov]) {
      f.tri(s, [ue, eave, pv0 - ov], [ue, eave, pv1 + ov], [ue, ridge, vm], shade(roofCol, 0.8));
      f.tri(s, [ue, ridge, vm], [ue, eave, pv1 + ov], [ue, eave, pv0 - ov], shade(roofCol, 0.8));
    }
  }
  // festoon bulbs under the roof (stay lit on powered lots)
  const nb = 5;
  for (let i = 0; i < nb; i++) lamp(c, pu0 + 0.03 + ((i + 0.5) / nb) * (pu1 - pu0 - 0.06), eave - 0.022, vm, 0.01, WARM, 0.95);
  // kiosk / toilet block under the +u end of the pavilion, serving window toward the street
  const ku0 = pu1 - 0.15, ku1 = pu1 - 0.035, kv0 = pv1 - 0.14, kv1 = pv1 - 0.035;
  const kiosk = wc(hover ? rgb('#3a7bd5') : pick([rgb('#e2b23a'), rgb('#2f7d7d'), rgb('#c8503a')], rr(c, 446)));
  f.rbox(s, ku0, kv0, ku1, kv1, dy, 0.09, kiosk, { top: shade(kiosk, 0.85) });
  opening(c, (ku0 + ku1) / 2, kv1, 0, 1, -0.035, 0.035, dy + 0.04, dy + 0.075, 0.003, 0.95);
  door(c, ku0, (kv0 + kv1) / 2, -1, 0, 0, 0.03, dy, 0.065, wc(P.steelDark));
  // planters at the kerb
  for (const t of [-1, 1]) {
    f.box(s, t * (hu - 0.12), Y0, hv - 0.045, 0.1, 0.02, 0.026, wc(P.concrete[2]));
    f.box(s, t * (hu - 0.12), Y0 + 0.02, hv - 0.045, 0.088, 0.014, 0.018, wc(P.hedge));
  }
  // trucks along the back
  const u0 = -hu + 0.07, u1 = hu - 0.07;
  const n = Math.max(1, Math.min(2, Math.floor((u1 - u0) / 0.3)));
  const tv = -hv + 0.14;
  const L = Math.min(0.26, (u1 - u0) / n - 0.08), W = 0.08;
  for (let k = 0; k < n; k++) {
    const tu = u0 + ((k + 0.5) / n) * (u1 - u0);
    const body = wc(pick([rgb('#e8e3d6'), rgb('#e2b23a'), rgb('#3a7bd5'), rgb('#c8503a'), rgb('#2f7d7d'), rgb('#e88aa8')], hash01(c.seed, k, 443)));
    const lift = hover ? 0.03 : 0.016;
    const H = 0.075;
    if (hover) {
      f.cyl(m, tu, Y0 + 0.006, tv, 0.02, lift - 0.006, P.steelDark, 6);
      if (lit > 0) f.cyl(c.e, tu, Y0, tv, 0.06, 0.003, rgb('#7ae8ff'), 6, 0.06, undefined, 0.95);
      f.rbox(s, tu - L / 2 + W / 2, tv - W / 2, tu + L / 2 - W / 2, tv + W / 2, Y0 + lift, H, body, { top: shade(body, 1.06) });
      for (const t of [-1, 1]) f.cyl(s, tu + t * (L / 2 - W / 2), Y0 + lift, tv, W / 2, H, body, 6, W / 2, shade(body, 1.06));
    } else {
      f.rbox(s, tu - L / 2, tv - W / 2, tu + L / 2 - 0.045, tv + W / 2, Y0 + lift, H, body, { top: shade(body, 1.06) });
      f.rbox(s, tu + L / 2 - 0.043, tv - W / 2 + 0.004, tu + L / 2, tv + W / 2 - 0.004, Y0 + lift, H * 0.7, body, { top: shade(body, 0.95) });
      f.face(f.b.g, tu + L / 2, tv, 1, 0, -W / 2 + 0.012, W / 2 - 0.012, Y0 + lift + H * 0.38, Y0 + lift + H * 0.64, P.winDay, 0, 0.002);
      detail(f, () => {
        for (const wu of [tu - L / 2 + 0.03, tu + L / 2 - 0.03]) f.hcylV(m, tv + W / 2 - 0.006, tv + W / 2 + 0.004, wu, Y0 + 0.014, 0.014, rgb('#222428'), 5, true);
      });
    }
    const hw = Math.min(0.05, L * 0.3);
    opening(c, tu - 0.01, tv + W / 2, 0, 1, -hw, hw, Y0 + lift + H * 0.38, Y0 + lift + H * 0.82, 0.003, 0.95);
    sheet(c, [tu - 0.01 - hw - 0.006, Y0 + lift + H * 0.88, tv + W / 2 + 0.002], [tu - 0.01 + hw + 0.006, Y0 + lift + H * 0.88, tv + W / 2 + 0.002], [tu - 0.01 + hw + 0.006, Y0 + lift + H * 0.8, tv + W / 2 + 0.04], [tu - 0.01 - hw - 0.006, Y0 + lift + H * 0.8, tv + W / 2 + 0.04], shade(body, 0.8), shade(body, 0.6));
    detail(f, () => {
      f.box(s, tu - 0.02, Y0 + lift + H, tv, 0.06, 0.022, 0.008, shade(body, 0.7));
      if (lit > 0) f.face(c.e, tu - 0.02, tv + 0.004, 0, 1, -0.024, 0.024, Y0 + lift + H + 0.005, Y0 + lift + H + 0.017, pick(NEON, hash01(c.seed, k, 444)), 0.95, 0.002);
    });
  }
  if (boarded) return;
  detail(f, () => {
    // picnic tables under the pavilion, clear of the kiosk
    const tu1 = ku0 - 0.03;
    const nt = Math.max(2, Math.min(4, Math.round((tu1 - pu0) / 0.2)));
    for (let i = 0; i < nt; i++) {
      const pu = pu0 + 0.04 + ((i + 0.5) / nt) * (tu1 - pu0 - 0.04);
      f.box(s, pu, dy + 0.022, vm, 0.07, 0.006, 0.036, wc(P.woodLight));
      for (const t of [-1, 1]) f.box(s, pu, dy, vm + t * 0.03, 0.07, 0.014, 0.012, wc(P.wood));
    }
  });
}

/**
 * Era 5 floating bazaar: four tiers of hovering stall platforms rising round a tall beacon spire, each under a broad
 * coloured canopy and casting a light pool at night, over a plaza with a paving cross and planters.
 */
export function buildFloatingBazaar(lot: Lot): void {
  const c = ctx(lot, 448);
  const { f, s, m, g, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8dde6')));
  // paving cross (the second strip stands 0.002 proud of the first)
  f.rbox(s, -hu + 0.06, -0.03, hu - 0.06, 0.03, Y0, 0.003, wc(rgb('#c4ccd8')));
  f.rbox(s, -0.03, -hv + 0.06, 0.03, hv - 0.06, Y0, 0.005, wc(rgb('#b4bccb')));
  // tall beacon spire with a halo ring and a crystal tip (glows on powered lots)
  const accent = wc(pick([rgb('#3a7bd5'), rgb('#8a3a6a'), rgb('#2f7d7d')], rr(c, 445)));
  f.cyl(s, 0, Y0 + 0.005, 0, 0.05, 0.03, wc(SKY_METAL), 6);
  f.cyl(s, 0, Y0 + 0.035, 0, 0.03, 0.3, wc(SKY_METAL), 6, 0.012);
  f.cyl(m, 0, Y0 + 0.2, 0, 0.046, 0.008, accent, 6);
  const tipCol = pick([rgb('#9ee8ff'), rgb('#d6a8ff'), rgb('#ffe08a')], rr(c, 443));
  if (lit > 0) f.cyl(c.e, 0, Y0 + 0.335, 0, 0.024, 0.07, tipCol, 6, 0, undefined, 0.95);
  else f.cyl(g, 0, Y0 + 0.335, 0, 0.024, 0.07, shade(tipCol, 0.7), 6, 0);
  // four stall platforms on rising tiers
  const K = Math.min(hu, hv);
  const Rp = K * 0.48, pr = K * 0.34;
  const a0 = Math.floor(rr(c, 444) * 4) * (Math.PI / 2) + Math.PI / 4;
  for (let k = 0; k < 4; k++) {
    const a = a0 + k * (Math.PI / 2);
    const su = Math.cos(a) * Rp, sv = Math.sin(a) * Rp;
    const ty = Y0 + 0.06 + k * 0.05;
    const fab = wc(pick(AWNINGS_X, hash01(c.seed, k, 446)));
    f.cyl(s, su, ty, sv, pr, 0.014, wc(SKY_METAL), 6);
    f.cyl(m, su, ty - 0.02, sv, 0.012, 0.02, P.steelDark, 5, pr * 0.4);
    f.box(m, su, ty + 0.014, sv, 0.006, 0.06, 0.006, P.steel);
    f.cyl(s, su, ty + 0.074, sv, pr * 1.12, 0.035, fab, 6, 0);
    if (lit > 0) f.cyl(c.e, su, Y0, sv, pr * 0.7, 0.008, rgb('#7ae8ff'), 6, pr * 0.7, undefined, 0.95);
    if (!boarded) {
      detail(f, () => {
        for (let j = 0; j < 2; j++) {
          const ja = a + Math.PI / 2 + j * Math.PI;
          f.box(s, su + Math.cos(ja) * pr * 0.5, ty + 0.014, sv + Math.sin(ja) * pr * 0.5, 0.03, 0.016, 0.03, pick(PRODUCE, hash01(c.seed + k, j, 447)));
        }
      });
    }
  }
  // planters at the back corners
  for (const t of [-1, 1]) {
    f.box(s, t * (hu - 0.08), Y0, -hv + 0.08, 0.06, 0.022, 0.06, wc(SKY_METAL));
    f.box(s, t * (hu - 0.08), Y0 + 0.022, -hv + 0.08, 0.05, 0.02, 0.05, wc(P.hedge));
  }
}

/* ------------------------------------------------------------------------------------------ */
/* BANK                                                                                        */
/* ------------------------------------------------------------------------------------------ */
/**
 * Era 1–2 treasury. Era 1: log strongroom on a stone platform under a heavy thatch, in a palisade with guard
 * fires. Era 2: small marble treasury on a stepped base with two columns between antae and a pediment to the street.
 */
export function buildTreasury(lot: Lot): void {
  const c = ctx(lot, 444);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  if (lot.era <= 1) {
    pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(EARTH));
    const u0 = -hu + 0.16, u1 = hu - 0.16, v0 = -hv + 0.16, v1 = Math.min(hv - 0.2, v0 + 0.36);
    const top = plinth(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, Y0, 0.03, wc(STONE), 0.006);
    const log = wc(shade(P.wood, 0.85 + rr(c, 443) * 0.2));
    f.rbox(s, u0, v0, u1, v1, top, 0.07, log, { top: shade(log, 0.8) });
    detail(f, () => {
      for (let k = 1; k < 4; k++) f.rbox(s, u0 - 0.0015, v0 - 0.0015, u1 + 0.0015, v1 + 0.0015, top + k * 0.0175 - 0.002, 0.004, shade(log, 0.75));
    });
    door(c, (u0 + u1) / 2, v1, 0, 1, 0, 0.036, top, 0.05, wc(P.timber));
    const thatch = wc(shade(P.thatch, 0.9 + rr(c, 445) * 0.15));
    pitchedRoof(f, u0, v0, u1, v1, top + 0.07, Math.min(0.13, (u1 - u0) * 0.5), thatch, { kind: 'hip', ridgeU: true, overhang: 0.03, trim: shade(thatch, 0.78) });
    // palisade with a gap at the front
    const pu0 = -hu + 0.07, pu1 = hu - 0.07, pv0 = -hv + 0.07, pv1 = hv - 0.1;
    const fc = wc(P.timber);
    f.rbox(s, pu0, pv0, pu1, pv0 + 0.012, Y0, 0.05, fc);
    f.rbox(s, pu0, pv0 + 0.012, pu0 + 0.012, pv1, Y0, 0.05, fc);
    f.rbox(s, pu1 - 0.012, pv0 + 0.012, pu1, pv1, Y0, 0.05, fc);
    f.rbox(s, pu0 + 0.012, pv1 - 0.012, -0.07, pv1, Y0, 0.05, fc);
    f.rbox(s, 0.07, pv1 - 0.012, pu1 - 0.012, pv1, Y0, 0.05, fc);
    torch(c, -0.055, pv1 + 0.02, 0.08);
    torch(c, 0.055, pv1 + 0.02, 0.08);
    if (!boarded) detail(f, () => cargoCrates(f, u1 + 0.05, v0 + 0.04, Y0, c.seed, { count: 2, scale: 0.6 }));
    return;
  }
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]));
  const marble = wc(pick(P.marble, rr(c, 446)));
  const u0 = -hu + 0.15, u1 = hu - 0.15, v0 = -hv + 0.12, v1 = hv - 0.14;
  // crepidoma: three steps
  let y = Y0;
  for (let k = 0; k < 3; k++) {
    const o = 0.03 - k * 0.012;
    y = plinth(f, u0 - o, v0 - o, u1 + o, v1 + o, y, 0.014, shade(marble, 0.92 + k * 0.03), 0);
  }
  const H = FLOOR_H * 1.6;
  const pv = v1 - Math.min(0.09, (v1 - v0) * 0.3);
  // cella with antae reaching the front; the porch has two columns between them
  f.rbox(s, u0, v0, u1, pv, y, H, marble);
  for (const [a, b] of [[u0, u0 + 0.022], [u1 - 0.022, u1]]) f.rbox(s, a, pv + 0.002, b, v1 - 0.004, y, H, marble);
  colonnadeU(c, u0 + (u1 - u0) * 0.33, u1 - (u1 - u0) * 0.33, v1 - 0.016, y, H - 0.004, 2, marble, 0.013, 8);
  door(c, 0, pv, 0, 1, 0, (u1 - u0) * 0.2, y, H * 0.72, wc(rgb('#6b4a2a')));
  f.rbox(s, u0 + 0.002, v0 + 0.002, u1 - 0.002, v1, y + H, 0.022, wc(P.limestone[0]));
  const ridge = pitchedRoof(f, u0, v0, u1, v1, y + H + 0.022, Math.min(0.08, (u1 - u0) * 0.24), wc(P.terracotta), { kind: 'gable', ridgeU: false, overhang: 0.014, trim: wc(P.limestone[0]), gableWall: marble });
  detail(f, () => f.box(s, 0, ridge - 0.004, v1 + 0.012, 0.02, 0.02, 0.008, wc(P.gold)));
  // bronze statue on a pedestal and two tripod braziers
  const su = u0 - 0.06 > -hu + 0.06 ? u0 - 0.06 : u1 + 0.06;
  f.box(s, su, Y0, hv - 0.09, 0.034, 0.04, 0.034, wc(P.limestone[0]));
  f.box(s, su, Y0 + 0.04, hv - 0.09, 0.016, 0.06, 0.016, wc(rgb('#6a5a3a')));
  for (const t of [-1, 1]) {
    f.box(f.b.m, t * (u1 - u0) * 0.42, Y0, hv - 0.07, 0.008, 0.05, 0.008, P.steelDark);
    lamp(c, t * (u1 - u0) * 0.42, Y0 + 0.05, hv - 0.07, 0.018, FIRE);
  }
  void lit;
}

/** Era 1–3 strong tower: round battered vault tower in a walled yard, counting hut, well. */
export function buildStrongTower(lot: Lot): void {
  const c = ctx(lot, 445);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(lot.era <= 1 ? EARTH : P.gravel));
  const stone = wc(pick([STONE, P.limestone[3], rgb('#a59b88')], rr(c, 446)));
  const tu = -hu * 0.3, tv = -hv * 0.3, R = Math.min(hu, hv) * 0.26;
  const H = 0.16 + lot.level * 0.03;
  f.cyl(s, tu, Y0, tv, R, H, stone, 12, R * 0.86);
  // corbel ring and roof
  const rt = R * 0.86;
  f.cyl(s, tu, Y0 + H, tv, rt + 0.012, 0.016, shade(stone, 1.06), 12);
  const roof = lot.era <= 1 ? wc(P.thatch) : lot.era === 2 ? wc(P.terracotta) : wc(P.slate);
  f.cyl(s, tu, Y0 + H + 0.016, tv, rt + 0.02, rt * 1.1, roof, 12, 0);
  // slit windows (lit) on the street-facing side
  for (let k = 0; k < 3; k++) {
    const a = Math.PI / 2 + (k - 1) * 0.6;
    const ca = Math.cos(a), sa = Math.sin(a);
    const yy = Y0 + H * (0.35 + 0.2 * k);
    const rad = R - (R - rt) * ((yy - Y0) / H) + 0.004;
    if (lit > 0 && k !== 1) f.face(c.e, tu + ca * rad, tv + sa * rad, ca, sa, -0.006, 0.006, yy, yy + 0.03, WARM, 0.9, 0.002);
    else f.face(s, tu + ca * rad, tv + sa * rad, ca, sa, -0.006, 0.006, yy, yy + 0.03, DARK_IN, 0, 0.002);
  }
  door(c, tu, tv + R + 0.002, 0, 1, 0, 0.034, Y0, 0.055, wc(rgb('#4a3a2a')));
  // yard wall (front gap), counting hut and well
  const wu0 = -hu + 0.06, wu1 = hu - 0.06, wv0 = -hv + 0.06, wv1 = hv - 0.08;
  const wcol = shade(stone, 0.95);
  f.rbox(s, wu0, wv0, wu1, wv0 + 0.016, Y0, 0.04, wcol);
  f.rbox(s, wu0, wv0 + 0.016, wu0 + 0.016, wv1, Y0, 0.04, wcol);
  f.rbox(s, wu1 - 0.016, wv0 + 0.016, wu1, wv1, Y0, 0.04, wcol);
  f.rbox(s, wu0 + 0.016, wv1 - 0.016, -0.06, wv1, Y0, 0.04, wcol);
  f.rbox(s, 0.06, wv1 - 0.016, wu1 - 0.016, wv1, Y0, 0.04, wcol);
  const hu0 = hu * 0.1, hu1 = hu - 0.1, hv0 = -hv * 0.1, hv1 = hv0 + Math.min(0.16, hv * 0.4);
  const hut = wc(lot.era <= 1 ? P.woodLight : pick(P.stucco, rr(c, 447)));
  f.rbox(s, hu0, hv0, hu1, hv1, Y0, 0.055, hut);
  windowRows(f, hu0, hv0, hu1, hv1, 0, [Y0 + 0.018], c.seed, { bays: 2, wFrac: 0.4, winH: 0.026, lit, noFloors: true });
  pitchedRoof(f, hu0, hv0, hu1, hv1, Y0 + 0.055, 0.06, roof, { kind: 'gable', ridgeU: true, overhang: 0.014, gableWall: hut });
  f.cyl(s, hu1 - 0.04, Y0, wv1 - 0.07, 0.026, 0.022, stone, 8);
  torch(c, -0.05, wv1 + 0.02, 0.07);
  torch(c, 0.05, wv1 + 0.02, 0.07);
  if (!boarded) detail(f, () => cargoCrates(f, hu0 + 0.03, hv1 + 0.05, Y0, c.seed, { count: 2, scale: 0.6, barrels: true }));
}

/** Era 2–3 money-changers' loggia: bankers' tables under a colonnade (era 2) or arcade (era 3), strongroom behind. */
export function buildMoneyChanger(lot: Lot): void {
  const c = ctx(lot, 446);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  const roman = lot.era <= 2;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(roman ? P.paving : rgb('#a39c8f')));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1, v1 = hv - 0.12;
  const vb = v0 + (v1 - v0) * 0.48;
  const wall = wc(roman ? pick([P.stucco[1], P.stucco[4]], rr(c, 443)) : pick(P.limestone, rr(c, 443)));
  const trim = wc(P.limestone[2]);
  const roof = wc(roman ? P.terracotta : P.slate);
  const H = FLOOR_H * 1.7;
  // strongroom with small barred windows
  f.rbox(s, u0, v0, u1, vb, Y0, H, wall);
  windowRows(f, u0, v0, u1, vb, 0, [Y0 + H * 0.62], c.seed, { bays: Math.max(3, Math.round((u1 - u0) / 0.11)), wFrac: 0.3, winH: 0.026, lit, noFloors: true, sill: trim });
  windowRows(f, u0, v0, u1, vb, 1, [Y0 + H * 0.62], c.seed + 1, { bays: 2, wFrac: 0.3, winH: 0.026, lit, noFloors: true });
  pitchedRoof(f, u0, v0, u1, vb, Y0 + H, 0.07, roof, { kind: 'hip', ridgeU: true, overhang: 0.016, trim });
  // loggia: front supports, roof slab and a lean-to roof
  const lH = FLOOR_H * 1.1;
  const n = Math.max(3, Math.round((u1 - u0) / 0.11)) + 1;
  if (roman) colonnadeU(c, u0 + 0.014, u1 - 0.014, v1 - 0.014, Y0, lH, n, wc(pick(P.marble, rr(c, 444))));
  else for (let i = 0; i < n; i++) f.box(s, u0 + 0.012 + (i / (n - 1)) * (u1 - u0 - 0.024), Y0, v1 - 0.012, 0.022, lH, 0.022, trim);
  f.rbox(s, u0, vb + 0.002, u1, v1, Y0 + lH, 0.02, trim);
  sheet(c, [u0 - 0.01, Y0 + lH + 0.06, vb + 0.004], [u1 + 0.01, Y0 + lH + 0.06, vb + 0.004], [u1 + 0.01, Y0 + lH + 0.024, v1 + 0.016], [u0 - 0.01, Y0 + lH + 0.024, v1 + 0.016], roof, shade(roof, 0.7));
  if (!roman) {
    detail(f, () => {
      for (let i = 0; i < n - 1; i++) {
        const t = u0 + 0.012 + ((i + 0.5) / (n - 1)) * (u1 - u0 - 0.024);
        archFace(f, s, t, v1, 0, 1, 0, (u1 - u0) / (n - 1) / 2 - 0.012, Y0 + lH * 0.6, Y0 + lH, trim, 0, 0.002, 6);
      }
    });
  }
  door(c, 0, vb, 0, 1, 0, 0.045, Y0, H * 0.55, wc(rgb('#5a3a26')));
  // bankers' tables with coin stacks and benches; lamps hang under the loggia
  const nt = Math.max(2, Math.round((u1 - u0) / 0.2));
  for (let i = 0; i < nt; i++) {
    const tu = u0 + ((i + 0.5) / nt) * (u1 - u0);
    f.box(s, tu, Y0, (vb + v1) / 2 + 0.01, 0.08, 0.03, 0.04, wc(roman ? P.limestone[0] : P.wood), { top: wc(roman ? P.marble[0] : rgb('#2f5d45')) });
    lamp(c, tu, Y0 + lH - 0.028, (vb + v1) / 2 + 0.01, 0.014);
    if (!boarded) {
      detail(f, () => {
        for (let k = 0; k < 3; k++) f.cyl(s, tu - 0.025 + k * 0.025, Y0 + 0.03, (vb + v1) / 2 + 0.01, 0.006, 0.006 + 0.004 * k, P.gold, 5);
        f.box(s, tu, Y0, (vb + v1) / 2 - 0.03, 0.07, 0.014, 0.014, wc(P.wood));
      });
    }
  }
  if (!roman) hangSign(c, u1 - 0.04, v1, Y0 + lH + 0.03, rgb('#2a4a8c'));
}

/** Era 3+ Florentine palazzo bank: rusticated base, arched piano nobile, deep cornice, a tower or roof altana. */
export function buildPalazzoBank(lot: Lot): void {
  const c = ctx(lot, 447);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a39c8f')));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.08, v1 = hv - 0.1;
  const rust = wc(pick([rgb('#a89a80'), rgb('#9c8f78'), rgb('#b3a487')], rr(c, 443)));
  const ashlar = wc(pick([P.limestone[0], P.limestone[4], P.oldTown[2]], rr(c, 444)));
  const trim = wc(P.limestone[2]);
  const gH = FLOOR_H * 1.3;
  f.rbox(s, u0, v0, u1, v1, Y0, gH, rust);
  // rustication: deep horizontal joints proud of the wall
  for (let k = 1; k < 4; k++) f.rbox(s, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, Y0 + (k * gH) / 4 - 0.003, 0.005, shade(rust, 0.78));
  archFace(f, s, 0, v1, 0, 1, 0, 0.045, Y0, Y0 + gH * 0.82, wc(rgb('#3b2c24')), 0, 0.008, 8);
  for (const t of [-1, 1]) {
    const wu = t * (u1 - u0) * 0.32;
    if (lit > 0) f.face(c.e, 0, v1, 0, 1, wu - 0.016, wu + 0.016, Y0 + gH * 0.5, Y0 + gH * 0.72, WARM, 0.9, 0.008);
    else f.face(s, 0, v1, 0, 1, wu - 0.016, wu + 0.016, Y0 + gH * 0.5, Y0 + gH * 0.72, P.winDay, 0, 0.008);
  }
  const sc = Y0 + gH;
  f.rbox(s, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, sc, 0.012, trim);
  const floors = 1 + Math.min(2, lot.level);
  const uy = sc + 0.012, uH = floors * FLOOR_H;
  f.rbox(s, u0, v0, u1, v1, uy, uH, ashlar);
  const bays = Math.max(3, Math.round((u1 - u0) / 0.11));
  for (let fl = 0; fl < floors; fl++) {
    const y0 = uy + fl * FLOOR_H + 0.02, y1 = y0 + FLOOR_H * 0.62;
    for (let i = 0; i < bays; i++) {
      const t = -(u1 - u0) / 2 + ((i + 0.5) / bays) * (u1 - u0);
      const on = lit > 0 && hash01(c.seed + i, fl, 448) < 0.35 + lit * 0.4;
      archFace(f, on ? c.e : f.b.g, 0, v1, 0, 1, t, 0.017, y0, y1, on ? WARM : P.winDay, on ? 0.9 : 0, 0.004, 6);
    }
    windowRows(f, u0, v0, u1, v1, 1, [y0], c.seed + fl, { bays: Math.max(2, Math.round((v1 - v0) / 0.12)), wFrac: 0.32, winH: FLOOR_H * 0.6, lit, noFloors: true });
  }
  const ct = cornice(f, u0, v0, u1, v1, uy + uH, trim, 0.03, 0.028);
  const roof = wc(P.terracotta);
  pitchedRoof(f, u0, v0, u1, v1, ct, 0.06, roof, { kind: 'hip', ridgeU: true, overhang: 0.004, trim });
  if (r(c) < 0.5) {
    // Palazzo Vecchio-style tower with machicolated top and a clock
    const tu0 = u1 - 0.12, tu1 = u1 - 0.02, tv0 = v0 + 0.03, tv1 = v0 + 0.13;
    const tH = 0.14;
    f.rbox(s, tu0, tv0, tu1, tv1, ct + 0.004, tH, ashlar);
    f.rbox(s, tu0 - 0.012, tv0 - 0.012, tu1 + 0.012, tv1 + 0.012, ct + 0.004 + tH, 0.03, rust);
    f.cyl(s, (tu0 + tu1) / 2, ct + 0.034 + tH, (tv0 + tv1) / 2, 0.055, 0.06, roof, 4, 0);
    const clockY = ct + tH - 0.04;
    if (lit > 0) f.face(c.e, (tu0 + tu1) / 2, tv1, 0, 1, -0.018, 0.018, clockY, clockY + 0.036, rgb('#efe6c8'), 0.95, 0.003);
    else f.face(s, (tu0 + tu1) / 2, tv1, 0, 1, -0.018, 0.018, clockY, clockY + 0.036, rgb('#c8bfa2'), 0, 0.003);
  } else {
    // roof altana: an open timber loggia on posts
    const au0 = -0.1, au1 = 0.1, av0 = v0 + 0.05, av1 = v0 + 0.15;
    const ay = ct + 0.032;
    detail(f, () => {
      for (const pu of [au0, au1]) for (const pv of [av0, av1]) f.box(s, pu, ay, pv, 0.01, 0.06, 0.01, wc(P.timber));
    });
    f.rbox(s, au0 - 0.01, av0 - 0.01, au1 + 0.01, av1 + 0.01, ay + 0.06, 0.008, wc(P.timber));
    pitchedRoof(f, au0, av0, au1, av1, ay + 0.068, 0.035, roof, { kind: 'hip', ridgeU: true, overhang: 0.008 });
  }
  // portal torch-holders (stay lit) and the bank's arms on the corner (near-only)
  for (const t of [-1, 1]) lamp(c, t * 0.065, Y0 + gH * 0.7, v1 + 0.012, 0.012, FIRE);
  if (!boarded) {
    detail(f, () => {
      f.face(s, u1, v1 - 0.06, 1, 0, -0.022, 0.022, sc - 0.045, sc - 0.006, wc(P.gold), 0, 0.003);
      for (let k = 0; k < 3; k++) f.box(s, u1 + 0.006, sc - 0.035 + k * 0.01, v1 - 0.06 + (k - 1) * 0.012, 0.004, 0.008, 0.008, P.red);
    });
  }
}

/** Era 4–5 neoclassical banking hall: one tall hall behind a full-width giant order on a podium, attic or pediment. */
export function buildNeoBank(lot: Lot): void {
  const c = ctx(lot, 448);
  const { f, s, hu, hv, wc, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.limestone[1]));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.08, v1 = hv - 0.15;
  const stone = wc(pick([P.marble[1], P.limestone[0], P.limestone[2], rgb('#e8e0cc')], rr(c, 443)));
  const granite = wc(pick([rgb('#7d7a76'), rgb('#8a7f74'), rgb('#6f6c6a')], rr(c, 444)));
  const pt = plinth(f, u0, v0, u1, v1, Y0, 0.04, granite, 0.006);
  // full-width steps
  f.rbox(s, u0 + 0.03, v1 + 0.006, u1 - 0.03, v1 + 0.035, Y0, 0.027, shade(stone, 0.92));
  f.rbox(s, u0 + 0.03, v1 + 0.035, u1 - 0.03, v1 + 0.062, Y0, 0.013, shade(stone, 0.88));
  const colH = FLOOR_H * (2 + Math.min(1, lot.level - 1) * 0.5);
  const fv = v1 - 0.055;
  f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, fv, pt, colH, stone);
  const n = Math.max(4, Math.min(8, Math.round((u1 - u0) / 0.075)));
  colonnadeU(c, u0 + 0.025, u1 - 0.025, v1 - 0.022, pt, colH, n, stone, 0.015, 8);
  // tall windows between the columns (banking hall), bronze doors in the middle
  windowRows(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, fv, 0, [pt + 0.03], c.seed, { bays: n - 1, wFrac: 0.42, winH: colH * 0.62, lit, office: true, noFloors: true, col: P.winDay2 });
  windowRows(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, fv, 1, [pt + 0.03], c.seed + 1, { bays: Math.max(2, Math.round((fv - v0) / 0.12)), wFrac: 0.4, winH: colH * 0.62, lit, office: true, noFloors: true });
  door(c, 0, fv, 0, 1, 0, 0.05, pt, colH * 0.5, wc(rgb('#7a5a2a')), 0.007);
  const et = pt + colH;
  f.rbox(s, u0, v0, u1, v1, et, 0.03, shade(stone, 1.03));
  if (r(c) < 0.5) {
    // attic storey with an inscription panel and flagpoles
    f.rbox(s, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, et + 0.03, 0.045, stone);
    f.face(s, 0, v1 - 0.02, 0, 1, -(u1 - u0) * 0.3, (u1 - u0) * 0.3, et + 0.04, et + 0.065, wc(rgb('#5a4a32')), 0, 0.003);
    detail(f, () => {
      for (const t of [-1, 1]) {
        f.cyl(f.b.m, t * (u1 - u0) * 0.4, et + 0.075, v1 - 0.04, 0.004, 0.09, P.white, 5);
        f.box(s, t * (u1 - u0) * 0.4 + 0.022, et + 0.14, v1 - 0.04, 0.04, 0.022, 0.004, lot.civCol);
      }
    });
  } else {
    pitchedRoof(f, u0, v0, u1, v1, et + 0.03, Math.min(0.11, (u1 - u0) * 0.16), wc(P.copper), { kind: 'gable', ridgeU: false, overhang: 0.01, trim: stone, gableWall: stone });
  }
  // bronze standard lamps by the steps
  for (const t of [-1, 1]) lampPost(f, t * (u1 - u0) * 0.46, hv - 0.06, Y0, 0.09, lit > 0);
  for (const t of [-1, 1]) lamp(c, t * 0.06, pt + colH * 0.56, fv + 0.008, 0.014);
}

/** Era 4–5 drive-thru bank: low glass pavilion, teller canopy over two lanes, pylon sign, car park. */
export function buildDriveThruBank(lot: Lot): void {
  const c = ctx(lot, 449);
  const { f, s, m, g, hu, hv, wc, boarded, lit } = c;
  const future = lot.era >= 5;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const brand = wc(pick([rgb('#1f4e8c'), rgb('#2f7d4f'), rgb('#b02e2e'), rgb('#c99a2e'), rgb('#5a3d6e')], rr(c, 443)));
  const u0 = -hu + 0.07, u1 = u0 + Math.min(0.5, hu * 2 * 0.5), v0 = -hv + 0.1, v1 = v0 + Math.min(0.3, hv * 2 * 0.36);
  const H = FLOOR_H * 1.25;
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.008, wc(P.concrete[2]), 0.004);
  const roofY = base + H;
  if (future) {
    const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, R = Math.min(u1 - u0, v1 - v0) / 2;
    f.cyl(g, cu, base, cv, R, H, rgb('#8fb4c8'), 16, R, undefined, lit > 0 ? 0.5 : 0);
    f.cyl(s, cu, roofY, cv, R + 0.03, 0.014, wc(SKY_METAL), 16);
  } else {
    f.rbox(s, u0, v0, u1, v1, base, H, wc(P.modern[1]));
    for (const side of [0, 3]) windowRows(f, u0, v0, u1, v1, side, [base + 0.01], c.seed + side, { bays: Math.max(3, Math.round((side === 0 ? u1 - u0 : v1 - v0) / 0.08)), wFrac: 0.88, winH: H - 0.03, lit, office: true, noFloors: true, glass: true, col: rgb('#7fa7b6') });
    f.rbox(s, u0 - 0.02, v0 - 0.015, u1 + 0.002, v1 + 0.03, roofY, 0.016, wc(P.white));
  }
  // teller canopy over two lanes on the +u side
  const cu0 = u1 + 0.004, cu1 = Math.min(hu - 0.08, u1 + 0.22);
  const cy = Y0 + FLOOR_H * 1.15;
  f.rbox(s, cu0, v0 + 0.02, cu1, v1 - 0.02, cy, 0.016, brand, { top: wc(P.white) });
  for (const pv of [v0 + 0.03, v1 - 0.03]) f.box(m, cu1 - 0.01, Y0, pv, 0.012, cy - Y0, 0.012, P.steelDark);
  // teller island with a lit screen
  const iu = (cu0 + cu1) / 2;
  f.box(s, iu, Y0, (v0 + v1) / 2, 0.022, 0.05, 0.06, wc(P.concrete[1]));
  if (lit > 0) f.face(c.e, iu, (v0 + v1) / 2, 1, 0, -0.016, 0.016, Y0 + 0.024, Y0 + 0.044, rgb('#cfe7f2'), 0.95, 0.012);
  else f.face(s, iu, (v0 + v1) / 2, 1, 0, -0.016, 0.016, Y0 + 0.024, Y0 + 0.044, rgb('#3a4654'), 0, 0.012);
  // fascia logo on the front
  f.face(s, (u0 + u1) / 2, v1 + (future ? 0 : 0.03), 0, 1, -0.07, 0.07, roofY + 0.001, roofY + 0.015, brand, 0, future ? 0.04 : 0.002);
  // pylon sign at the street
  const pu = hu - 0.08, pv = hv - 0.08;
  f.rbox(s, pu - 0.012, pv - 0.012, pu + 0.012, pv + 0.012, Y0, 0.15, wc(P.steelDark));
  f.rbox(s, pu - 0.045, pv - 0.01, pu + 0.045, pv + 0.01, Y0 + 0.15, 0.05, brand, { top: shade(brand, 0.85) });
  for (const nv of [1, -1]) {
    if (lit > 0) f.face(c.e, pu, pv, 0, nv, -0.036, 0.036, Y0 + 0.158, Y0 + 0.192, SIGN_LIT, 0.95, 0.012);
    else f.face(s, pu, pv, 0, nv, -0.036, 0.036, Y0 + 0.158, Y0 + 0.192, P.white, 0, 0.012);
  }
  if (boarded) return;
  detail(f, () => {
    // lane arrows and parking bays
    for (const lu of [cu0 + (cu1 - cu0) * 0.3, cu0 + (cu1 - cu0) * 0.75]) f.flat(s, lu - 0.004, v1 + 0.02, lu + 0.004, v1 + 0.08, Y0 + 0.002, P.white);
    for (let i = 0; i < 3; i++) f.flat(s, u0 + 0.02 + i * 0.1 - 0.003, v1 + 0.1, u0 + 0.02 + i * 0.1 + 0.003, v1 + 0.19, Y0 + 0.002, P.white);
  });
  if (!future) car(f, cu0 + (cu1 - cu0) * 0.3, (v0 + v1) / 2 + 0.03, false, pick(P.cars, rr(c, 444)), Y0);
  if (rr(c, 445) < 0.7) car(f, u0 + 0.07, v1 + 0.145, false, pick(P.cars, rr(c, 446)), Y0);
  lampPost(f, -hu + 0.06, hv - 0.06, Y0, 0.1, lit > 0);
}

/** Era 5 crystal vault: faceted crystal on a stepped round plinth, shard satellites, lit seams and portal. */
export function buildCrystalVault(lot: Lot): void {
  const c = ctx(lot, 441);
  const { f, s, g, hu, hv, wc, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c9ced6')));
  const cv = -0.03, R = Math.min(hu, hv) * 0.36;
  const dark = wc(rgb('#3a3f4c'));
  f.cyl(s, 0, Y0, cv, R * 1.35, 0.018, wc(SKY_METAL), 12);
  f.cyl(s, 0, Y0 + 0.018, cv, R * 1.15, 0.018, dark, 12);
  const y = Y0 + 0.036;
  const tint = pick([rgb('#9ec8f0'), rgb('#c0a8f0'), rgb('#9ef0d8'), rgb('#f0d8a8')], rr(c, 443));
  const H = 0.16 + lot.level * 0.04;
  f.cyl(g, 0, y, cv, R, H, tint, 6, R * 0.82);
  f.cyl(g, 0, y + H, cv, R * 0.82, R * 1.2, shade(tint, 1.08), 6, 0);
  // lit seams up the crystal's edges and a glowing portal
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6;
    const ca = Math.cos(a), sa = Math.sin(a);
    if (k % 2 === 0) continue;
    if (lit > 0) f.face(c.e, ca * R * 0.88, cv + sa * R * 0.88, ca, sa, -0.004, 0.004, y + 0.01, y + H * 0.85, tint, 0.9, 0.012);
  }
  if (lit > 0) f.face(c.e, 0, cv + R * 0.9, 0, 1, -0.026, 0.026, y, y + 0.07, SIGN_LIT, 0.95, 0.008);
  else f.face(s, 0, cv + R * 0.9, 0, 1, -0.026, 0.026, y, y + 0.07, dark, 0, 0.008);
  // floating shard satellites
  const n = 3 + (lot.level >= 2 ? 1 : 0);
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rr(c, 444) * 2;
    const su = Math.cos(a) * R * 1.75, sv = cv + Math.sin(a) * R * 1.75;
    const sy = y + 0.07 + 0.05 * hash01(c.seed, k, 445);
    f.cyl(g, su, sy, sv, 0.018, 0.04, tint, 6, 0.012);
    f.cyl(g, su, sy + 0.04, sv, 0.012, 0.03, tint, 6, 0);
    f.cyl(g, su, sy - 0.024, sv, 0.0005, 0.024, tint, 6, 0.018);
  }
  for (const t of [-1, 1]) lampPost(f, t * (hu - 0.08), hv - 0.06, Y0, 0.1, lit > 0);
}

/* ------------------------------------------------------------------------------------------ */
/* TAVERN                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Era 1–2 mead hall: long timber hall under a deep roof with crossed gable horns, torches, a brew hut on big lots. */
export function buildMeadHall(lot: Lot): void {
  const c = ctx(lot, 442);
  const { f, s, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(EARTH));
  const u0 = -hu + 0.09, u1 = hu - 0.09, v0 = -hv + 0.1, v1 = v0 + Math.min(0.26, hv * 0.56);
  const plank = wc(shade(P.wood, 0.85 + rr(c, 443) * 0.25));
  const roofCol = wc(rr(c, 444) < 0.5 ? shade(P.thatch, 0.95) : rgb('#6e5a44'));
  const base = plinth(f, u0, v0, u1, v1, Y0, 0.012, wc(STONE), 0.004);
  const H = 0.06;
  f.rbox(s, u0, v0, u1, v1, base, H, plank, { top: shade(plank, 0.8) });
  const rh = Math.min(0.17, (v1 - v0) * 0.75);
  const ridge = pitchedRoof(f, u0, v0, u1, v1, base + H, rh, roofCol, { kind: 'gable', ridgeU: true, overhang: 0.028, trim: wc(P.timber), gableWall: plank });
  // crossed gable horns at both ends, beyond the eave
  const vm = (v0 + v1) / 2;
  for (const ue of [u0 - 0.036, u1 + 0.036]) {
    for (const t of [-1, 1]) sheet(c, [ue, ridge - 0.03, vm - t * 0.03], [ue, ridge - 0.03, vm - t * 0.022], [ue, ridge + 0.035, vm + t * 0.03], [ue, ridge + 0.035, vm + t * 0.022], wc(P.timber), wc(P.timber));
  }
  // smoke louvre on the ridge
  f.box(s, (u0 + u1) * 0.5, ridge - 0.02, vm, 0.04, 0.03, 0.03, wc(P.timber));
  door(c, (u0 + u1) / 2, v1, 0, 1, 0, 0.04, base, 0.05, wc(P.timber));
  torch(c, (u0 + u1) / 2 - 0.05, v1 + 0.025, 0.07);
  torch(c, (u0 + u1) / 2 + 0.05, v1 + 0.025, 0.07);
  if (lot.level >= 2) {
    // brew hut in the front corner
    const bu0 = u0, bu1 = u0 + 0.14, bv0 = v1 + 0.08, bv1 = Math.min(hv - 0.1, v1 + 0.2);
    f.rbox(s, bu0, bv0, bu1, bv1, Y0, 0.045, plank, { top: shade(plank, 0.8) });
    pitchedRoof(f, bu0, bv0, bu1, bv1, Y0 + 0.045, 0.06, roofCol, { kind: 'gable', ridgeU: false, overhang: 0.012, gableWall: plank });
    hearth(c, bu1 + 0.05, (bv0 + bv1) / 2, 0.03);
  }
  if (boarded) return;
  detail(f, () => {
    // shields along the front wall, an ale bench and barrels
    const ns = Math.max(3, Math.round((u1 - u0) / 0.09));
    for (let i = 0; i < ns; i++) {
      const t = -(u1 - u0) / 2 + 0.03 + ((i + 0.5) / ns) * (u1 - u0 - 0.06);
      if (Math.abs(t) < 0.04) continue;
      f.face(s, (u0 + u1) / 2, v1, 0, 1, t - 0.012, t + 0.012, base + 0.022, base + 0.046, pick([P.red, P.yellow, rgb('#2a4a8c'), P.white], hash01(c.seed, i, 445)), 0, 0.003);
    }
    f.box(s, u1 - 0.12, Y0, v1 + 0.09, 0.14, 0.02, 0.03, wc(P.wood));
    for (let k = 0; k < 2; k++) f.cyl(s, u1 - 0.03, Y0, v1 + 0.06 + k * 0.035, 0.014, 0.03, wc(P.wood), 6);
  });
}

/** Era 1 round alehouse: thatched roundhouse with a porch, brewing fire and cauldron, a store roundhouse on big lots. */
export function buildRoundAlehouse(lot: Lot): void {
  const c = ctx(lot, 443);
  const { f, s, m, hu, hv, wc, boarded } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(shade(EARTH, 0.96)));
  const daub = wc(pick([P.stucco[2], P.stucco[4], rgb('#c9ad84')], rr(c, 445)));
  const thatch = wc(shade(P.thatch, 0.9 + rr(c, 446) * 0.16));
  const cu = -hu * 0.12, cv = -hv * 0.15, R = Math.min(hu, hv) * 0.38;
  f.cyl(s, cu, Y0, cv, R, 0.055, daub, 14);
  f.cyl(s, cu, Y0 + 0.048, cv, R + 0.035, 0.17, thatch, 14, 0);
  // porch toward the street
  const pv0 = cv + R - 0.02, pv1 = cv + R + 0.06;
  f.rbox(s, cu - 0.035, pv0, cu + 0.035, pv1, Y0, 0.05, daub);
  pitchedRoof(f, cu - 0.035, pv0, cu + 0.035, pv1, Y0 + 0.05, 0.04, thatch, { kind: 'gable', ridgeU: false, overhang: 0.01, gableWall: daub });
  opening(c, cu, pv1, 0, 1, -0.016, 0.016, Y0, Y0 + 0.04, 0.003, 0.9);
  // brewing fire with a tripod and cauldron
  const fu = hu * 0.45, fv = hv * 0.35;
  hearth(c, fu, fv, 0.034);
  f.cyl(m, fu, Y0 + 0.03, fv, 0.02, 0.022, rgb('#2a2a2c'), 8, 0.024);
  detail(f, () => {
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * Math.PI * 2;
      f.box(s, fu + Math.cos(a) * 0.03, Y0, fv + Math.sin(a) * 0.03, 0.005, 0.07, 0.005, wc(P.timber));
    }
  });
  if (lot.level >= 2) {
    const su = hu * 0.45, sv = -hv * 0.45, sr = R * 0.5;
    f.cyl(s, su, Y0, sv, sr, 0.04, daub, 10);
    f.cyl(s, su, Y0 + 0.036, sv, sr + 0.02, 0.1, thatch, 10, 0);
  }
  if (boarded) return;
  detail(f, () => {
    // log benches round the fire and ale jars by the porch
    for (const a of [0.4, 2.2, 4.2]) f.hcylU(s, fu + Math.cos(a) * 0.07 - 0.03, fu + Math.cos(a) * 0.07 + 0.03, fv + Math.sin(a) * 0.07, Y0 + 0.01, 0.01, wc(P.wood), 5, true);
    for (let k = 0; k < 3; k++) f.cyl(s, cu + 0.06 + k * 0.024, Y0, pv1 + 0.02, 0.01, 0.026, wc(P.terracotta), 6, 0.006);
  });
}

/** Era 2 thermopolium: Roman street bar with an L-shaped jar counter onto the street, upper floor and balcony. */
export function buildThermopolium(lot: Lot): void {
  const c = ctx(lot, 444);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.1, v1 = hv - 0.2;
  const span = u1 - u0;
  const st = wc(pick([P.stucco[1], P.stucco[4], P.oldTown[0], P.oldTown[2]], rr(c, 443)));
  const st2 = shade(st, 1.04);
  const gH = FLOOR_H * 1.2;
  f.rbox(s, u0, v0, u1, v1, Y0, gH, st);
  f.rbox(s, u0 - 0.003, v0 - 0.003, u1 + 0.003, v1 + 0.003, Y0, 0.03, wc(POMPEII));
  opening(c, 0, v1, 0, 1, -span * 0.36, span * 0.36, Y0 + 0.032, Y0 + gH - 0.016, 0.006, 0.9);
  const uy = Y0 + gH, uH = FLOOR_H * 0.9;
  f.rbox(s, u0, v0, u1, v1, uy, uH, st2);
  windowRows(f, u0, v0, u1, v1, 0, [uy + 0.03], c.seed, { bays: Math.max(2, Math.round(span / 0.12)), wFrac: 0.3, winH: uH * 0.45, lit, noFloors: true });
  windowRows(f, u0, v0, u1, v1, 1, [uy + 0.03], c.seed + 1, { bays: 2, wFrac: 0.3, winH: uH * 0.45, lit, noFloors: true });
  pitchedRoof(f, u0, v0, u1, v1, uy + uH, 0.07, wc(P.terracotta), { kind: 'hip', ridgeU: true, overhang: 0.018, trim: wc(P.limestone[1]) });
  // timber balcony (maenianum) over the counter
  f.rbox(s, u0 + 0.03, v1 + 0.002, u1 - 0.03, v1 + 0.04, uy, 0.01, wc(P.wood));
  detail(f, () => f.rbox(s, u0 + 0.032, v1 + 0.034, u1 - 0.032, v1 + 0.04, uy + 0.01, 0.022, wc(P.timber)));
  // L-shaped counter: marble top, painted front, jar mouths (dolia) set into it
  const ca = -span * 0.34, cb = span * 0.26, cv0 = v1 + 0.05, cv1 = v1 + 0.09;
  const cH = 0.038;
  const ctop = wc(P.marble[0]);
  f.rbox(s, ca, cv0, cb, cv1, Y0, cH, wc(POMPEII), { top: ctop });
  f.rbox(s, cb, v1 + 0.008, cb + 0.04, cv1, Y0, cH, wc(POMPEII), { top: ctop });
  for (let k = 0; k < 3; k++) f.cyl(s, ca + 0.03 + k * ((cb - ca - 0.06) / 2), Y0 + cH, (cv0 + cv1) / 2, 0.011, 0.003, wc(P.terracottaDark), 6);
  lamp(c, cb + 0.02, Y0 + cH, (cv0 + cv1) / 2, 0.012);
  if (boarded) return;
  detail(f, () => {
    // amphorae stacked by the door and a painted sign
    for (let k = 0; k < 3; k++) f.cyl(s, u1 - 0.03 - k * 0.022, Y0, cv1 + 0.02, 0.009, 0.034, wc(P.terracotta), 6, 0.003);
    f.face(s, 0, v1, 0, 1, -0.06, 0.06, Y0 + gH - 0.014, Y0 + gH - 0.002, wc(rgb('#2f5d45')), 0, 0.008);
  });
}

/** Era 2–4 coaching inn: front range over a carriage arch, stable wing and coach yard behind, inn sign. */
export function buildCoachingInn(lot: Lot): void {
  const c = ctx(lot, 445);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  const era = lot.era;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a39c8f')));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v1 = hv - 0.1;
  const fd = Math.min(0.2, hv * 0.42), vF0 = v1 - fd;
  const wall = wc(era <= 2 ? pick([P.stucco[0], P.stucco[4]], rr(c, 443)) : era === 3 ? pick([P.stucco[3], P.oldTown[2]], rr(c, 443)) : pick(P.bricks, rr(c, 443)));
  const trim = wc(era === 3 ? P.timber : P.limestone[1]);
  const roof = wc(era <= 2 ? P.terracotta : era === 3 ? P.terracottaDark : P.slate);
  const H = FLOOR_H * 2.05, aw = 0.045, aH = FLOOR_H * 1.1;
  // front range: two blocks either side of a real carriage passage, bridged above it
  f.rbox(s, u0, vF0, -aw, v1, Y0, H, wall);
  f.rbox(s, aw, vF0, u1, v1, Y0, H, wall);
  f.rbox(s, -aw, vF0, aw, v1, Y0 + aH, H - aH, wall);
  const rows = [Y0 + 0.025, Y0 + FLOOR_H + 0.025];
  for (const [a, b, sd] of [[u0, -aw, 0], [aw, u1, 0]] as const) {
    windowRows(f, a, vF0, b, v1, sd, rows, c.seed + (a > 0 ? 3 : 0), { bays: Math.max(1, Math.round((b - a) / 0.09)), wFrac: 0.45, winH: FLOOR_H * 0.5, lit, noFloors: true, lintel: trim });
  }
  windowRows(f, u0, vF0, -aw, v1, 3, rows, c.seed + 5, { bays: 2, wFrac: 0.4, winH: FLOOR_H * 0.5, lit, noFloors: true });
  if (era === 3) {
    detail(f, () => {
      for (const [a, b] of [[u0, -aw], [aw, u1]]) f.face(s, (a + b) / 2, v1, 0, 1, -(b - a) / 2, (b - a) / 2, Y0 + FLOOR_H - 0.006, Y0 + FLOOR_H + 0.004, trim, 0, 0.002);
    });
  }
  const ridge = pitchedRoof(f, u0, vF0, u1, v1, Y0 + H, Math.min(0.12, fd * 0.6), roof, { kind: 'gable', ridgeU: true, overhang: 0.016, trim, gableWall: wall, chimney: { u: u1 - 0.07, v: (vF0 + v1) / 2, col: wc(P.bricks[0]) } });
  void ridge;
  // stable wing down the -u side of the yard
  const sv0 = -hv + 0.07, sw = Math.min(0.15, (u1 - u0) * 0.26);
  const sH = FLOOR_H * 1.1;
  f.rbox(s, u0, sv0, u0 + sw, vF0 - 0.004, Y0, sH, wall);
  pitchedRoof(f, u0, sv0, u0 + sw, vF0 - 0.004, Y0 + sH, 0.06, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, trim, gableWall: wall });
  const nd = Math.max(2, Math.round((vF0 - sv0) / 0.09));
  for (let i = 0; i < nd; i++) {
    const t = -(vF0 - sv0) / 2 + ((i + 0.5) / nd) * (vF0 - sv0);
    // stable door: dark upper half, timber lower half (adjacent, never overlapping)
    f.face(s, u0 + sw, (sv0 + vF0) / 2, 1, 0, t - 0.02, t + 0.02, Y0 + 0.002, Y0 + sH * 0.4, wc(P.wood), 0, 0.003);
    f.face(s, u0 + sw, (sv0 + vF0) / 2, 1, 0, t - 0.02, t + 0.02, Y0 + sH * 0.4, Y0 + sH * 0.72, DARK_IN, 0, 0.003);
  }
  // lanterns either side of the arch (stay lit) and the inn sign
  for (const t of [-1, 1]) lamp(c, t * (aw + 0.018), Y0 + aH * 0.72, v1 + 0.01, 0.014);
  hangSign(c, u1 - 0.06, v1, Y0 + FLOOR_H * 1.25, pick([rgb('#7a2a2a'), rgb('#2f5d45'), rgb('#273a5c')], rr(c, 444)), 0.044, 0.036);
  if (boarded) return;
  detail(f, () => {
    // coach in the yard, a horse trough and hay
    cart(c, (u0 + sw + u1) / 2 + 0.03, (sv0 + vF0) / 2, true, wc(pick([rgb('#2a2f3a'), rgb('#5a2a22'), rgb('#2f4a3a')], rr(c, 446))));
    f.box(s, u0 + sw + 0.03, Y0, sv0 + 0.04, 0.025, 0.02, 0.07, wc(STONE));
    f.box(s, u1 - 0.05, Y0, sv0 + 0.05, 0.05, 0.035, 0.04, wc(shade(P.thatch, 1.1)));
  });
}

/** Era 3–5 pub: tiled ground floor with etched windows and a lit fascia, hanging baskets and a swinging sign. */
export function buildPub(lot: Lot): void {
  const c = ctx(lot, 446);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  const old = lot.era <= 3;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.12, v1 = hv - 0.12;
  const span = u1 - u0;
  const tile = wc(pick([rgb('#2f5d45'), rgb('#7a2a2a'), rgb('#273a5c'), rgb('#26282b')], rr(c, 443)));
  const upper = wc(old ? pick([P.stucco[0], P.stucco[3]], rr(c, 444)) : pick(P.bricks, rr(c, 444)));
  const gH = FLOOR_H * 1.15;
  const floors = 1 + (lot.level >= 3 ? 2 : 1);
  f.rbox(s, u0, v0, u1, v1, Y0, gH, old ? wc(P.timber) : tile);
  // etched windows either side of the door; lit warm at night (e = 0.95)
  for (const [a, b] of [[-span / 2 + 0.02, -0.032], [0.032, span / 2 - 0.02]]) opening(c, 0, v1, 0, 1, a, b, Y0 + 0.02, Y0 + gH - 0.03, 0.004, 0.95);
  door(c, 0, v1, 0, 1, 0, 0.04, Y0, gH - 0.03, wc(rgb('#3b2c24')));
  opening(c, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) * 0.3, (v1 - v0) * 0.3, Y0 + 0.02, Y0 + gH - 0.03, 0.004, 0.95);
  // fascia with lettering
  f.face(s, 0, v1, 0, 1, -span / 2, span / 2, Y0 + gH - 0.024, Y0 + gH - 0.004, old ? wc(P.wood) : shade(tile, 0.8), 0, 0.006);
  if (lit > 0) f.face(c.e, 0, v1, 0, 1, -span * 0.25, span * 0.25, Y0 + gH - 0.02, Y0 + gH - 0.008, rgb('#ffe08a'), 0.95, 0.008);
  const jet = old ? 0.02 : 0;
  const upperFl = floors - 1;
  const uy = Y0 + gH, uH = upperFl * FLOOR_H;
  f.rbox(s, u0 - jet, v0 - jet, u1 + jet, v1 + jet, uy, uH, upper);
  const ys: number[] = [];
  for (let k = 0; k < upperFl; k++) ys.push(uy + 0.025 + k * FLOOR_H);
  windowRows(f, u0 - jet, v0 - jet, u1 + jet, v1 + jet, 0, ys, c.seed, { bays: Math.max(2, Math.round(span / 0.1)), wFrac: 0.45, winH: FLOOR_H * 0.52, lit, noFloors: true, sill: old ? null : wc(P.limestone[1]) });
  windowRows(f, u0 - jet, v0 - jet, u1 + jet, v1 + jet, 1, ys, c.seed + 1, { bays: 2, wFrac: 0.45, winH: FLOOR_H * 0.52, lit, noFloors: true });
  if (old) {
    detail(f, () => {
      const k = Math.max(3, Math.round(span / 0.05));
      for (let i = 0; i <= k; i++) {
        const t = -span / 2 - jet + 0.004 + (i / k) * (span + 2 * jet - 0.008);
        f.face(s, 0, v1 + jet, 0, 1, t - 0.0035, t + 0.0035, uy + 0.004, uy + 0.022, wc(P.timber), 0, 0.002);
      }
    });
  }
  const top = uy + uH;
  pitchedRoof(f, u0 - jet, v0 - jet, u1 + jet, v1 + jet, top, Math.min(0.12, (v1 - v0) * 0.4), wc(old ? P.terracottaDark : P.slate), {
    kind: old ? 'gable' : 'hip',
    ridgeU: true,
    overhang: 0.018,
    trim: wc(old ? P.timber : P.limestone[1]),
    gableWall: upper,
    chimney: { u: u1 - 0.06, v: v0 + 0.06, col: wc(P.bricks[2]) },
  });
  // wall lamps by the door (stay lit)
  for (const t of [-1, 1]) lamp(c, t * 0.042, Y0 + gH * 0.62, v1 + 0.01, 0.012);
  if (old) {
    // ale-stake: a pole with a green bush over the door
    f.box(s, 0, Y0 + gH + 0.01, v1 + 0.04, 0.006, 0.006, 0.08, wc(P.timber));
    f.dome(s, 0, Y0 + gH - 0.012, v1 + 0.08, 0.022, wc(P.hedge), 6, 2, 1);
  } else hangSign(c, u1 - 0.03, v1, Y0 + gH + 0.03, pick([rgb('#7a2a2a'), rgb('#2f5d45'), rgb('#c99a2e')], rr(c, 445)));
  if (boarded) return;
  detail(f, () => {
    // hanging baskets between the first-floor windows, barrels and a bench on the pavement
    for (const t of [-span * 0.36, span * 0.36]) f.dome(s, t, uy + 0.004, v1 + jet + 0.018, 0.014, pick([rgb('#d65a7a'), rgb('#e8c23a'), rgb('#c8503a'), rgb('#8a6ad0')], hash01(c.seed, Math.round(t * 10), 447)), 6, 2, 1.1);
    for (let k = 0; k < 2; k++) f.cyl(s, u0 + 0.03 + k * 0.032, Y0, v1 + 0.04, 0.014, 0.03, wc(P.wood), 6);
    f.box(s, u1 - 0.07, Y0, v1 + 0.05, 0.08, 0.018, 0.02, wc(P.wood));
  });
}

/** Era 4–5 brewpub: copper tanks in a glass tank room before a brick (era 5: white panel) hall, beer garden. */
export function buildBrewpub(lot: Lot): void {
  const c = ctx(lot, 447);
  const { f, s, m, g, hu, hv, wc, boarded, lit } = c;
  const future = lot.era >= 5;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.08, v1 = hv - 0.16;
  const wall = wc(future ? pick(P.modern, rr(c, 443)) : pick(P.bricks, rr(c, 443)));
  const vh = v0 + (v1 - v0) * 0.55;
  const H = FLOOR_H * 1.7;
  f.rbox(s, u0, v0, u1, vh, Y0, H, wall);
  windowRows(f, u0, v0, u1, vh, 1, [Y0 + 0.04], c.seed, { bays: 3, wFrac: 0.5, winH: H * 0.5, lit, noFloors: true, warm: true });
  if (future) f.barrelU(s, u0, u1, v0, vh, Y0 + H, 0.06, wc(SKY_METAL), 8, 0, shade(wall, 0.95));
  else pitchedRoof(f, u0, v0, u1, vh, Y0 + H, 0.08, wc(rgb('#5f6670')), { kind: 'gable', ridgeU: true, overhang: 0.012, gableWall: wall });
  // glass tank room in front of the hall: frame, glass walls, flat roof, tanks rising through it
  const tH = FLOOR_H * 1.05, tv1 = v1;
  for (const [pu, pv] of [[u0 + 0.008, tv1 - 0.008], [u1 - 0.008, tv1 - 0.008]]) f.box(m, pu, Y0, pv, 0.012, tH, 0.012, P.steelDark);
  const gc = rgb('#8fb0c0');
  f.face(g, 0, tv1, 0, 1, -(u1 - u0) / 2 + 0.014, (u1 - u0) / 2 - 0.014, Y0 + 0.004, Y0 + tH - 0.004, gc, 0, 0);
  for (const [ue, nu] of [[u1, 1], [u0, -1]] as const) f.face(g, ue, (vh + tv1) / 2, nu, 0, -(tv1 - vh) / 2 + 0.004, (tv1 - vh) / 2 - 0.014, Y0 + 0.004, Y0 + tH - 0.004, gc, 0, 0);
  f.rbox(s, u0, vh + 0.002, u1, tv1, Y0 + tH, 0.012, wc(P.steelDark));
  const nt = Math.max(2, Math.min(4, Math.round((u1 - u0) / 0.16)));
  const tank = future ? wc(rgb('#cfd6e0')) : wc(COPPER);
  for (let k = 0; k < nt; k++) {
    const tu = u0 + ((k + 0.5) / nt) * (u1 - u0);
    const tr = Math.min(0.04, (u1 - u0) / nt * 0.3);
    f.cyl(s, tu, Y0, (vh + tv1) / 2, tr, tH + 0.03, tank, 10);
    f.dome(s, tu, Y0 + tH + 0.03, (vh + tv1) / 2, tr, shade(tank, 1.08), 10, 2, 0.6);
  }
  // neon sign on the hall above the tank room
  f.rbox(s, -0.1, vh, 0.1, vh + 0.012, Y0 + tH + 0.024, 0.036, wc(shade(wall, 0.7)), { top: shade(wall, 0.7) });
  if (lit > 0) f.face(c.e, 0, vh + 0.012, 0, 1, -0.085, 0.085, Y0 + tH + 0.031, Y0 + tH + 0.053, pick(NEON, rr(c, 444)), 0.95, 0.002);
  else f.face(s, 0, vh + 0.012, 0, 1, -0.085, 0.085, Y0 + tH + 0.031, Y0 + tH + 0.053, wc(P.white), 0, 0.002);
  // festoon lights over the beer garden
  const bv = hv - 0.08;
  for (const t of [-1, 1]) f.box(m, t * (u1 - 0.01), Y0, bv, 0.007, 0.1, 0.007, P.steelDark);
  for (let i = 0; i < 4; i++) lamp(c, -(u1 - 0.01) + ((i + 0.5) / 4) * 2 * (u1 - 0.01), Y0 + 0.09 - Math.sin(((i + 0.5) / 4) * Math.PI) * 0.012, bv, 0.009, WARM, 0.95);
  if (boarded) return;
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      const pu = (i - 0.5) * (u1 - u0) * 0.5;
      f.box(s, pu, Y0 + 0.022, bv - 0.03, 0.08, 0.006, 0.036, wc(P.woodLight));
      for (const t of [-1, 1]) f.box(s, pu, Y0, bv - 0.03 + t * 0.03, 0.08, 0.014, 0.012, wc(P.wood));
    }
    f.box(s, u0 + 0.04, Y0, tv1 + 0.03, 0.03, 0.05, 0.006, rgb('#2a2c2e'));
  });
}

/**
 * Era 5 skyport cantina: a two-tier domed cantina (wide drum, roof terrace with parasols, upper drum and dome, comms
 * mast with a beacon), a raised landing pad on legs with a ship parked on it, a shaded patio by the door, a paved
 * path, cactus planters and a neon pylon sign.
 */
export function buildCantina(lot: Lot): void {
  const c = ctx(lot, 448);
  const { f, s, m, g, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d9c49a')));
  const adobe = wc(pick([rgb('#efe6d4'), rgb('#e6d2b0'), rgb('#f2ece2')], rr(c, 443)));
  const K = Math.min(hu, hv);
  const cu = -hu * 0.22, cv = -hv * 0.12, R = K * 0.42;
  // paved path from the street to the door
  f.rbox(s, cu - 0.04, cv + R * 0.9, cu + 0.04, hv - 0.03, Y0, 0.003, wc(rgb('#bfa77c')));
  // lower drum, terrace deck, upper drum and dome
  const H1 = 0.075;
  f.cyl(s, cu, Y0, cv, R, H1, adobe, 14);
  f.cyl(s, cu, Y0 + H1, cv, R + 0.014, 0.012, shade(adobe, 0.85), 14);
  const ty = Y0 + H1 + 0.012;
  const R2 = R * 0.62, H2 = 0.06;
  f.cyl(s, cu, ty, cv, R2, H2, shade(adobe, 1.03), 12);
  f.dome(s, cu, ty + H2, cv, R2, shade(adobe, 1.06), 12, 4, 0.75);
  // door on the front facet, round windows on other facets (all lit warm at night)
  const Ra = R * Math.cos(Math.PI / 14);
  opening(c, cu, cv + Ra, 0, 1, -0.024, 0.024, Y0, Y0 + 0.055, 0.004, 0.95);
  for (const k of [1, 5, 10, 12]) {
    const a = ((k + 0.5) / 14) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    opening(c, cu + ca * Ra, cv + sa * Ra, ca, sa, -0.012, 0.012, Y0 + 0.028, Y0 + 0.05, 0.004, 0.9);
  }
  const Rb = R2 * Math.cos(Math.PI / 12);
  for (const k of [1, 2, 3]) {
    const a = ((k + 0.5) / 12) * Math.PI * 2;
    const ca = Math.cos(a), sa = Math.sin(a);
    opening(c, cu + ca * Rb, cv + sa * Rb, ca, sa, -0.01, 0.01, ty + 0.02, ty + 0.042, 0.004, 0.9);
  }
  // parasols on the roof terrace
  const rm = (R + R2) / 2;
  for (const a of [Math.PI * 0.15, Math.PI * 0.85]) {
    const pu = cu + Math.cos(a) * rm, pv = cv + Math.sin(a) * rm;
    f.box(m, pu, ty, pv, 0.005, 0.05, 0.005, P.steel);
    f.cyl(s, pu, ty + 0.05, pv, 0.04, 0.018, wc(pick(AWNINGS_X, hash01(c.seed, Math.round(a * 10), 446))), 6, 0);
  }
  // comms mast on the terrace with a dish and a beacon
  const ma = Math.PI * 1.25;
  const mu = cu + Math.cos(ma) * rm, mv = cv + Math.sin(ma) * rm;
  f.box(m, mu, ty, mv, 0.008, 0.17, 0.008, P.steel);
  f.dome(m, mu, ty + 0.12, mv, 0.026, wc(SKY_METAL), 8, 2, 0.4);
  lamp(c, mu, ty + 0.17, mv, 0.014, rgb('#ff5a3c'));
  // shaded patio in front of the door
  const av0 = cv + R * 0.85, av1 = Math.min(hv - 0.1, cv + R + 0.12);
  const awn = wc(pick([rgb('#c8503a'), rgb('#2f7d7d'), rgb('#e2b23a')], rr(c, 447)));
  sheet(c, [cu - 0.1, Y0 + 0.072, av0], [cu + 0.1, Y0 + 0.072, av0], [cu + 0.1, Y0 + 0.056, av1], [cu - 0.1, Y0 + 0.056, av1], awn, shade(awn, 0.7));
  for (const t of [-1, 1]) f.box(m, cu + t * 0.094, Y0, av1 - 0.006, 0.006, 0.056, 0.006, P.steelDark);
  // raised landing pad on legs with a parked ship and rim markers
  const pu = hu * 0.52, pv = -hv * 0.38, pr = K * 0.3;
  const padY = Y0 + 0.05;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.5;
    f.box(m, pu + Math.cos(a) * pr * 0.6, Y0, pv + Math.sin(a) * pr * 0.6, 0.014, padY - Y0, 0.014, P.steelDark);
  }
  f.cyl(s, pu, padY, pv, pr, 0.014, wc(rgb('#4a4f5a')), 12);
  const pt = padY + 0.014;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    lamp(c, pu + Math.cos(a) * pr * 0.86, pt, pv + Math.sin(a) * pr * 0.86, 0.01, rgb('#7ae8ff'), 0.95);
  }
  const hull = wc(pick([rgb('#c8503a'), rgb('#e8e3d6'), rgb('#3a7bd5')], rr(c, 445)));
  const sl = pr * 0.68;
  f.ellipsoid(m, pu, pt + 0.03, pv, sl, 0.028, 0.045, hull, 10, 4);
  f.ellipsoid(g, pu + sl * 0.35, pt + 0.05, pv, 0.03, 0.016, 0.02, rgb('#8fb4c8'), 6, 3);
  f.box(m, pu - sl * 0.25, pt + 0.026, pv, 0.05, 0.006, pr * 1.4, shade(hull, 0.8));
  f.box(m, pu - sl * 0.85, pt + 0.03, pv, 0.012, 0.04, 0.008, shade(hull, 0.8));
  if (lit > 0) f.box(c.e, pu - sl - 0.006, pt + 0.022, pv, 0.008, 0.016, 0.03, rgb('#7ae8ff'), { e: 0.95 });
  // neon pylon sign at the street corner
  const su = hu - 0.09, sv = hv - 0.07;
  f.box(m, su, Y0, sv, 0.012, 0.14, 0.012, P.steelDark);
  f.rbox(s, su - 0.05, sv - 0.008, su + 0.05, sv + 0.008, Y0 + 0.14, 0.036, wc(rgb('#2a2c34')));
  const neon = pick(NEON, rr(c, 444));
  for (const nv of [1, -1]) {
    if (lit > 0) f.face(c.e, su, sv, 0, nv, -0.042, 0.042, Y0 + 0.146, Y0 + 0.17, neon, 0.95, 0.010);
    else f.face(s, su, sv, 0, nv, -0.042, 0.042, Y0 + 0.146, Y0 + 0.17, shade(neon, 0.5), 0, 0.010);
  }
  // cactus planters along the path
  for (const t of [-1, 1]) {
    const qu = cu + t * 0.075, qv = hv - 0.07;
    f.cyl(s, qu, Y0, qv, 0.02, 0.02, wc(P.terracotta), 6);
    f.cyl(s, qu, Y0 + 0.02, qv, 0.008, 0.045, wc(rgb('#5f8f4a')), 6, 0.006);
  }
  if (boarded) return;
  detail(f, () => {
    // patio tables, a ladder up to the pad and a moisture vaporator
    for (const t of [-1, 1]) f.cyl(s, cu + t * 0.05, Y0, (av0 + av1) / 2 + 0.03, 0.018, 0.024, wc(SKY_METAL), 8);
    f.box(m, pu - pr * 0.9, Y0, pv + pr * 0.4, 0.02, padY - Y0, 0.006, P.steel);
    f.cyl(m, -hu + 0.07, Y0, hv - 0.08, 0.012, 0.11, wc(SKY_METAL), 6, 0.006);
  });
}

/* ------------------------------------------------------------------------------------------ */
/* EMPORIUM (era 1–2)                                                                          */
/* ------------------------------------------------------------------------------------------ */
/** Era 1–2 caravanserai: walled court with a tall gate portal (towers in era 2), well, camels and bales. */
export function buildCaravanserai(lot: Lot): void {
  const c = ctx(lot, 449);
  const { f, s, hu, hv, wc, boarded } = c;
  const early = lot.era <= 1;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cdb489')));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.06, v1 = hv - 0.08;
  const wd = Math.min(0.12, (u1 - u0) * 0.17);
  const wall = wc(early ? pick([rgb('#c49a6c'), rgb('#b88c5e')], rr(c, 443)) : pick([rgb('#d8c39a'), rgb('#e0cfa8'), P.limestone[3]], rr(c, 443)));
  const parapet = shade(wall, 0.9);
  const H = FLOOR_H * (early ? 1.05 : 1.3);
  f.rbox(s, u0 + wd, v0 + wd, u1 - wd, v1 - wd, Y0, 0.003, wc(rgb('#bfa67c')));
  const wings: [number, number, number, number][] = [
    [u0, v0, u1, v0 + wd],
    [u0, v1 - wd, u1, v1],
    [u0, v0 + wd, u0 + wd, v1 - wd],
    [u1 - wd, v0 + wd, u1, v1 - wd],
  ];
  for (const [a, b, cc, d] of wings) f.rbox(s, a, b, cc, d, Y0, H, wall, { top: parapet });
  // gate portal (pishtaq) on the street
  const pw = Math.min(0.09, (u1 - u0) * 0.14);
  const pH = H * 1.6;
  f.rbox(s, -pw, v1 - wd - 0.01, pw, v1 + 0.012, Y0, pH, shade(wall, 1.04), { top: parapet });
  archFace(f, s, 0, v1 + 0.012, 0, 1, 0, pw * 0.6, Y0, Y0 + pH * 0.78, wc(shade(wall, 0.62)), 0, 0.003, 8);
  archFace(f, s, 0, v1 + 0.012, 0, 1, 0, pw * 0.38, Y0, Y0 + pH * 0.5, DARK_IN, 0, 0.006, 6);
  for (const t of [-1, 1]) lamp(c, t * (pw + 0.014), Y0 + H * 0.7, v1 + 0.008, 0.014, FIRE);
  if (!early || lot.level >= 3) {
    for (const [tu, tv] of [[u0, v0], [u1, v0], [u0, v1], [u1, v1]]) f.cyl(s, tu, Y0, tv, 0.034, H + 0.035, shade(wall, 1.05), 8);
  }
  // wind-catcher towers on the back range, one per level above the first
  for (let k = 0; k < lot.level - 1; k++) {
    const wu = u0 + wd + 0.06 + k * 0.16;
    if (wu > u1 - wd - 0.04) break;
    f.box(s, wu, Y0 + H, v0 + wd / 2, 0.034, 0.06, 0.034, shade(wall, 1.03), { top: parapet });
    f.face(s, wu, v0 + wd / 2 + 0.017, 0, 1, -0.01, 0.01, Y0 + H + 0.03, Y0 + H + 0.052, DARK_IN, 0, 0.002);
  }
  // cell doors round the court (core: one per bay on the back wing)
  const nb = Math.max(2, Math.round((u1 - u0 - 2 * wd) / 0.1));
  for (let i = 0; i < nb; i++) {
    const t = u0 + wd + ((i + 0.5) / nb) * (u1 - u0 - 2 * wd);
    archFace(f, s, t, v0 + wd, 0, 1, 0, 0.02, Y0 + 0.003, Y0 + H * 0.75, DARK_IN, 0, 0.003, 4);
  }
  // well in the court
  const wv = (v0 + v1) / 2;
  f.cyl(s, 0, Y0 + 0.003, wv, 0.03, 0.022, wc(STONE), 8);
  f.cyl(c.g, 0, Y0 + 0.025, wv, 0.022, 0.002, P.water, 8);
  if (boarded) return;
  detail(f, () => {
    // camels and bales
    const camel = wc(rgb('#c49a5c'));
    for (let k = 0; k < 2; k++) {
      const cu = -0.08 + k * 0.17, cv = wv + (k ? -0.07 : 0.07);
      f.ellipsoid(s, cu, Y0 + 0.05, cv, 0.035, 0.016, 0.016, camel, 6, 3);
      f.dome(s, cu, Y0 + 0.062, cv, 0.014, camel, 5, 2, 1);
      f.box(s, cu + 0.034, Y0 + 0.05, cv, 0.01, 0.03, 0.01, camel);
      f.box(s, cu + 0.044, Y0 + 0.078, cv, 0.022, 0.01, 0.01, camel);
      for (const lu of [-0.02, 0.02]) f.box(s, cu + lu, Y0, cv, 0.006, 0.038, 0.006, shade(camel, 0.85));
    }
    for (let k = 0; k < 3; k++) f.box(s, u1 - wd - 0.04, Y0 + 0.003, v0 + wd + 0.03 + k * 0.035, 0.04, 0.025, 0.028, wc(pick(HIDES, hash01(c.seed, k, 444))));
  });
}

/** Era 2 tabernae row: two-storey row of shop bays behind a timber-roofed portico, goods spilling onto the street. */
export function buildTabernaeRow(lot: Lot): void {
  const c = ctx(lot, 442);
  const { f, s, hu, hv, wc, boarded, lit } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving));
  const u0 = -hu + 0.06, u1 = hu - 0.06, v0 = -hv + 0.1, v1 = hv - 0.2;
  const span = u1 - u0;
  const st = wc(pick([P.stucco[0], P.stucco[1], P.oldTown[0], P.oldTown[3]], rr(c, 443)));
  const gH = FLOOR_H * 1.25, uH = FLOOR_H * 0.95;
  f.rbox(s, u0, v0, u1, v1, Y0, gH, st);
  f.rbox(s, u0, v0, u1, v1, Y0 + gH, uH, shade(st, 1.05));
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + gH + 0.03], c.seed, { bays: Math.max(3, Math.round(span / 0.09)), wFrac: 0.32, winH: uH * 0.45, lit, noFloors: true });
  windowRows(f, u0, v0, u1, v1, 1, [Y0 + gH + 0.03], c.seed + 1, { bays: 2, wFrac: 0.32, winH: uH * 0.45, lit, noFloors: true });
  pitchedRoof(f, u0, v0, u1, v1, Y0 + gH + uH, 0.07, wc(P.terracotta), { kind: 'gable', ridgeU: true, overhang: 0.016, trim: wc(P.limestone[1]), gableWall: shade(st, 1.05) });
  // shop bays: wide openings (lit inside at night)
  const n = Math.max(3, Math.round(span / 0.17));
  const bw = span / n;
  for (let i = 0; i < n; i++) {
    const t = -span / 2 + (i + 0.5) * bw;
    opening(c, 0, v1, 0, 1, t - bw * 0.36, t + bw * 0.36, Y0, Y0 + gH * 0.78, 0.004, 0.9);
  }
  // portico: columns, beam and a tile lean-to roof
  const pv = v1 + 0.07;
  colonnadeU(c, u0 + 0.012, u1 - 0.012, pv - 0.012, Y0, gH - 0.012, n + 1, wc(P.limestone[0]), 0.009, 6);
  f.rbox(s, u0 + 0.002, pv - 0.022, u1 - 0.002, pv, Y0 + gH - 0.012, 0.012, wc(P.wood));
  const roof = wc(P.terracotta);
  sheet(c, [u0 - 0.006, Y0 + gH + 0.03, v1 + 0.004], [u1 + 0.006, Y0 + gH + 0.03, v1 + 0.004], [u1 + 0.006, Y0 + gH + 0.002, pv + 0.012], [u0 - 0.006, Y0 + gH + 0.002, pv + 0.012], roof, shade(roof, 0.7));
  for (let i = 0; i < n; i += 2) lamp(c, -span / 2 + (i + 0.5) * bw, Y0 + gH - 0.04, v1 + 0.04, 0.012);
  if (boarded) return;
  detail(f, () => {
    for (let i = 0; i < n; i++) {
      const t = -span / 2 + (i + 0.5) * bw;
      const k = hash01(c.seed, i, 445);
      if (k < 0.33) for (let j = 0; j < 3; j++) f.cyl(s, t - 0.02 + j * 0.02, Y0, v1 + 0.025, 0.008, 0.03, wc(P.terracotta), 6, 0.003);
      else if (k < 0.66) for (let j = 0; j < 3; j++) f.box(s, t - 0.02 + j * 0.02, Y0, v1 + 0.025, 0.016, 0.012 + j * 0.006, 0.02, pick(AWNINGS_X, hash01(c.seed + i, j, 446)));
      else basket(c, t, v1 + 0.025, pick(PRODUCE, hash01(c.seed, i, 447)));
      f.face(s, 0, v1, 0, 1, t - bw * 0.25, t + bw * 0.25, Y0 + gH * 0.82, Y0 + gH * 0.94, pick([rgb('#9e3a2c'), rgb('#2f5d45'), rgb('#c99a2e')], hash01(c.seed, i, 448)), 0, 0.004);
    }
  });

}

/* ------------------------------------------------------------------------------------------ */
/* Picker                                                                                      */
/* ------------------------------------------------------------------------------------------ */
/** Share of the lots reaching the picker that keep the base modular.ts design. */
export const COMMERCE_BASE_SHARE = 0.38;

type Opt = [LotBuilder, number];

function choose(lot: Lot, opts: Opt[]): LotBuilder | null {
  const list = opts.filter(([, w]) => w > 0);
  if (list.length === 0) return null;
  const roll = lot.r(441);
  if (roll < COMMERCE_BASE_SHARE) return null;
  let total = 0;
  for (const [, w] of list) total += w;
  let x = ((roll - COMMERCE_BASE_SHARE) / (1 - COMMERCE_BASE_SHARE)) * total;
  for (const [b, w] of list) {
    if (x < w) return b;
    x -= w;
  }
  return list[list.length - 1][0];
}

/** Candidate designs (with weights) for a type, era and district; the base design is implied. */
export function commerceOptions(st: StructureType, era: number, d: VisualDistrict, style?: string): Opt[] {
  const e = Math.max(1, Math.min(5, Math.round(era)));
  const old = d === 'oldtown', fin = d === 'financial';
  // modern / futuristic designs stay out of the old town; rustic ones out of the financial core
  const modern = old ? 0 : 1;
  const rustic = fin ? 0 : 1;
  switch (st) {
    case 'market':
      if (e === 1) return [[buildBarterRing, rustic], [buildTradingPost, 1]];
      if (e === 2) return [[buildStoa, 1], [buildMacellum, 1]];
      if (e === 3) return [[buildMarketCross, 2], [buildStoa, style === 'classical' ? 1 : 0]];
      if (e === 4) return [[buildCanopyMarket, modern], [buildFoodTruckLot, modern * rustic], [buildMarketCross, old ? 1 : 0]];
      return [[buildFloatingBazaar, modern], [buildFoodTruckLot, modern * rustic], [buildMarketCross, old ? 1 : 0]];
    case 'bank':
      // the financial core keeps grand or glass banks
      if (e === 1) return [[buildTreasury, 1], [buildStrongTower, rustic]];
      if (e === 2) return [[buildTreasury, 1], [buildStrongTower, rustic], [buildMoneyChanger, rustic]];
      if (e === 3) return [[buildPalazzoBank, 2], [buildMoneyChanger, rustic], [buildStrongTower, rustic * (old ? 0 : 1)]];
      if (e === 4) return [[buildNeoBank, 2], [buildDriveThruBank, modern * rustic * 2], [buildPalazzoBank, old ? 2 : 0]];
      return [[buildCrystalVault, modern * 2], [buildDriveThruBank, modern * rustic], [buildNeoBank, 1], [buildPalazzoBank, old ? 1 : 0]];
    case 'tavern':
      if (e === 1) return [[buildMeadHall, 1], [buildRoundAlehouse, rustic]];
      if (e === 2) return [[buildThermopolium, 2], [buildMeadHall, rustic], [buildCoachingInn, 1]];
      if (e === 3) return [[buildCoachingInn, 2], [buildPub, 1]];
      if (e === 4) return [[buildPub, 2], [buildBrewpub, modern], [buildCoachingInn, 1]];
      return [[buildCantina, modern * 2], [buildBrewpub, modern], [buildPub, 1], [buildCoachingInn, old ? 1 : 0]];
    case 'emporium':
      if (e === 1) return [[buildCaravanserai, 1]];
      if (e === 2) return [[buildCaravanserai, 1], [buildTabernaeRow, 1]];
      return [];
    default:
      return [];
  }
}

/**
 * AD5 round 7: commercial variety. Returns an alternative design for a market / bank / tavern / emporium (era 1–2)
 * lot, or null to keep the base modular.ts design (about 38% of the lots that reach it). Render-only and
 * deterministic (lot.r(441) picks the design; the builders use salts 442–449).
 */
export function pickCommerceVariant(st: StructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  if (st !== 'market' && st !== 'bank' && st !== 'tavern' && st !== 'emporium') return null;
  return choose(lot, commerceOptions(st, lot.era, d, lot.style));
}
