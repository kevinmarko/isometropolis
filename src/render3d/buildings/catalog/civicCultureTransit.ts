/**
 * 35 train stations, libraries, courthouses & post offices. Registered via this file's CIVIC_CULTURE_TRANSIT_CATALOG array.
 *
 * Libraries, courthouses and post offices have no civic-style variants besides these, so each keeps the signature
 * of its type (reading-room windows, portico and scales of justice, postboxes and mail vans). Train stations are
 * ground-mode stations on the shared rail/platform kit (rail on v = 0, platform on +v, headhouse behind the track).
 *
 * The helpers imported from civicStyleCatalog.ts are used only inside builder functions (that module imports this one
 * while it is still loading); palette colours are copied locally with rgb('#...').
 * Reserved random salt band: 3800-3849 (one salt per builder, 3800 + index).
 */
import {
  ROAD_YELLOW,
  bikeRack,
  cornerQuoins,
  emitStationTrackAndPlatform,
  finishTrainStation,
  frontSteps,
  mkC,
  planterBox,
  recessedRoofMembrane,
  roofChimney,
  roofPenthouse,
  roofSkylight,
  roofVentilator,
  securityBollards,
  stationPlatformDetails,
  type CCtx,
  type CivicStyleEntry,
} from '../civicStyleCatalog.ts';
import { rgb, shade, type RGB } from '../../geoKit.ts';
import { archFace } from '../heroKit.ts';
import { ringBand } from '../civicKit.ts';
import {
  P,
  bench,
  clockFace,
  detail,
  domeOnDrum,
  flagPole,
  groundPlaza,
  lampPost,
  lawn,
  mansard,
  parapet,
  pitchedRoof,
  portico,
  type Lot,
} from '../kit.ts';
import { bed, doorTrim, kitBlock, roofBits, winTrim } from './civicTrim.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from '../world/shared.ts';

const WARM = rgb('#ffd98a');
const GOLD = rgb('#d7b14a');
const GLASS_BLUE = rgb('#5b7e96');
const GLASS_TEAL_C = rgb('#4a838e');
const DOOR_GREY = rgb('#4b545e');
const IRON_GREY = rgb('#555e69');
const SLATE_BLUE = rgb('#667589');
/** Pale stone for sills, lintels and door surrounds. */
const FRAME = rgb('#e2dac6');
/** Deliberate roof colours that the pale-neutral roof grading leaves alone (dark zinc or chromatic). */
const ROOF_ZINC = rgb('#79858f');

/* -------------------------------------------------------------------------------------------- */
/* Shared helpers                                                                                */
/* -------------------------------------------------------------------------------------------- */

/** Deterministic left/right flip for asymmetric designs, from this file's salt band. */
function sgn(lot: Lot, k: number): 1 | -1 {
  return lot.r(3800 + k) < 0.5 ? -1 : 1;
}

interface Layout {
  /** half width of the main building */
  bw: number;
  /** front wall v */
  vF: number;
  /** back wall v */
  vB: number;
  vM: number;
  big: boolean;
}

/** Standard civic lot layout: a building toward the front of the lot, a lawn behind it on big lots. */
function layout(c: CCtx, depthMax = 0.9, front = 0.15): Layout {
  const bw = Math.min(c.hu - 0.07, 0.8);
  const vF = Math.min(c.hv - front, 0.62);
  const vB = Math.max(-c.hv + 0.07, vF - depthMax);
  return { bw, vF, vB, vM: (vF + vB) / 2, big: c.hu >= 0.9 };
}

/** Paved forecourt under the building plus a lawn behind it on big lots. Returns the deck height. */
function lotGround(c: CCtx, L: Layout, col: RGB, curb: RGB, lawnCol?: RGB): number {
  const { f, hu, hv, wc } = c;
  const back = L.vB - 0.05;
  const y = groundPlaza(f, -hu + 0.02, Math.max(-hv + 0.02, back), hu - 0.02, hv - 0.02, 0, { col: wc(col), curb: wc(curb), h: 0.008 });
  if (back > -hv + 0.06) lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, back, wc(lawnCol ?? P.lawn));
  return y;
}

/** Trees on the rear lawn of big lots and on the side verges. */
function lotTrees(c: CCtx, L: Layout, salt: number): void {
  const { f, hu, hv, lot, boarded } = c;
  if (boarded) return;
  const back = L.vB - 0.05;
  if (back > -hv + 0.3) {
    for (const k of [-1, 1]) f.tree(k * (hu - 0.14), -hv + 0.16 + (back + hv) * 0.3, 0.5, lot.r(3800 + salt));
    if (hu >= 0.9) f.tree(0, -hv + 0.18, 0.55, lot.r(3800 + salt) * 0.7 + 0.1);
  }
}

/** Round-arched dark doorways with pale surrounds on the +v wall (kept 0.0075+ proud of window planes). */
function archRow(c: CCtx, us: readonly number[], vWall: number, y0: number, hw: number, h: number, trim: RGB, door: RGB, glowEvery = 1): void {
  const { f, s, e, on } = c;
  us.forEach((u, i) => {
    archFace(f, s, u, vWall, 0, 1, 0, hw + 0.012, y0, y0 + h + 0.012, trim, 0, 0.0075);
    archFace(f, s, u, vWall, 0, 1, 0, hw, y0, y0 + h, door, 0, 0.0095);
    doorTrim(f, u, vWall, 0, 1, hw, y0, y0 + h, 0.0095, { trim: shade(trim, 0.92), jambs: false, leaf: door });
    if (on && i % glowEvery === 0) archFace(f, e, u, vWall, 0, 1, 0, hw * 0.6, y0 + h * 0.3, y0 + h * 0.92, WARM, 2.7, 0.0115);
  });
}

/** Square door panel with a warm steady glow pane. */
function squareDoor(c: CCtx, u: number, vWall: number, y0: number, hw: number, h: number, col: RGB): void {
  const { f, s, e, on } = c;
  f.face(s, u, vWall, 0, 1, -hw, hw, y0, y0 + h, col, 0, 0.0095);
  doorTrim(f, u, vWall, 0, 1, hw, y0, y0 + h, 0.0095, { trim: c.wc(FRAME), leaf: col });
  if (on) f.face(e, u, vWall, 0, 1, -hw * 0.7, hw * 0.7, y0 + h * 0.3, y0 + h * 0.92, WARM, 2.7, 0.0115);
}

/** Gridded glass wall (glass batch, both lit and unlit panes) with mullions and transoms. */
function glassBays(
  c: CCtx,
  cu: number,
  cv: number,
  nu: number,
  nv: number,
  t0: number,
  t1: number,
  y0: number,
  y1: number,
  bays: number,
  rows: number,
  base: RGB,
  tint: RGB,
  mull: RGB,
  eOn = 0.2,
  off = 0.004,
  litKeep = 4
): void {
  const { f, g, s, on, seed } = c;
  const bw = (t1 - t0) / bays, rh = (y1 - y0) / rows;
  const gl = dayGlassTint(base, tint, on, 0.14);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i < bays; i++) {
      const k5 = (i * 7 + r * 3 + seed) % 5;
      const litPane = on && k5 !== 0 && k5 >= 5 - litKeep;
      f.face(g, cu, cv, nu, nv, t0 + i * bw + 0.004, t0 + (i + 1) * bw - 0.004, y0 + r * rh + 0.004, y0 + (r + 1) * rh - 0.004, gl, litPane ? eOn : 0, off);
    }
  }
  detail(f, () => {
    for (let i = 0; i <= bays; i++) f.face(s, cu, cv, nu, nv, t0 + i * bw - 0.0025, t0 + i * bw + 0.0025, y0, y1, mull, 0, off + 0.0025);
    for (let r = 0; r <= rows; r++) f.face(s, cu, cv, nu, nv, t0, t1, y0 + r * rh - 0.003, y0 + r * rh + 0.003, mull, 0, off + 0.0025);
  });
}

/** Tall reading-room window strips between stone piers on the +v wall. */
function readingWindows(c: CCtx, u0: number, u1: number, vWall: number, y0: number, y1: number, n: number, base: RGB, pier: RGB, eOn = 0.2): void {
  const { f, g, s, on } = c;
  const bw = (u1 - u0) / n;
  const gl = dayGlassTint(base, WARM_LIT, on, 0.14);
  for (let i = 0; i < n; i++) {
    const cu = u0 + (i + 0.5) * bw;
    f.face(g, cu, vWall, 0, 1, -bw * 0.3, bw * 0.3, y0, y1, gl, on && (i + c.seed) % 4 !== 3 ? eOn : 0, 0.0075);
    detail(f, () => {
      f.face(s, cu, vWall, 0, 1, -bw * 0.3 - 0.004, -bw * 0.3, y0 - 0.004, y1 + 0.004, pier, 0, 0.0095);
      f.face(s, cu, vWall, 0, 1, bw * 0.3, bw * 0.3 + 0.004, y0 - 0.004, y1 + 0.004, pier, 0, 0.0095);
      f.face(s, cu, vWall, 0, 1, -bw * 0.3 - 0.004, bw * 0.3 + 0.004, y1, y1 + 0.006, pier, 0, 0.0095);
    });
    winTrim(f, cu, vWall, 0, 1, -bw * 0.3, bw * 0.3, y0, y1, 0.0075, pier, { lintel: false, ext: 0.006, bars: 1, transom: true, barCol: shade(pier, 0.85) });
  }
}

/** Near-only forecourt furniture: lamps (e = 2.75 when lit & unboarded), benches and planters flanking the entrance. */
function forecourt(c: CCtx, L: Layout, y: number, spread: number, showBollards = false): void {
  const { f, hv, hu, on, boarded, wc } = c;
  if (boarded) return;
  const v = Math.min(hv - 0.06, L.vF + 0.08);
  const sp = Math.min(spread, hu - 0.06);
  for (const k of [-1, 1]) {
    lampPost(f, k * sp, v, y, 0.095, on);
    if (on) detail(f, () => f.box(c.e, k * sp, y + 0.046, v, 0.03, 0.03, 0.03, rgb('#fef08a'), { e: 2.75 }));
  }
  const bv = Math.min(hv - 0.05, L.vF + 0.1);
  bench(f, -sp * 0.58, bv, true, y);
  if (sp >= 0.28) bench(f, sp * 0.58, bv, true, y);
  if (sp >= 0.24) {
    for (const k of [-1, 1]) planterBox(c, k * Math.max(0.16, sp * 0.78), Math.min(hv - 0.05, L.vF + 0.045), y, 0.042, 0.036, wc(P.limestone[1]));
  }
  if (showBollards && sp >= 0.26) {
    const bv2 = Math.min(hv - 0.035, v + 0.025);
    securityBollards(c, -sp * 0.72, -0.14, bv2, y, 3, wc(IRON_GREY));
    securityBollards(c, 0.14, sp * 0.72, bv2, y, 3, wc(IRON_GREY));
  }
}

/** Grand 3-riser ceremonial entry staircase with flanking stone cheek walls (clamped within lot bounds). */
function grandStaircase(c: CCtx, u0: number, u1: number, vWall: number, depth: number, baseY: number, col: RGB, cheek = true): void {
  const { f, s, m, e, hv, on, boarded } = c;
  const maxD = Math.max(0.03, hv - 0.04 - vWall);
  const d = Math.min(depth, maxD);
  if (d < 0.03 || u1 <= u0 + 0.06) return;
  f.rbox(s, u0 - 0.014, vWall + 0.003, u1 + 0.014, vWall + d, baseY + 0.003, 0.008, shade(col, 0.9));
  f.rbox(s, u0 - 0.006, vWall + 0.003, u1 + 0.006, vWall + d * 0.66, baseY + 0.011, 0.008, shade(col, 0.95));
  f.rbox(s, u0, vWall + 0.003, u1, vWall + d * 0.34, baseY + 0.019, 0.008, col);
  if (cheek) {
    detail(f, () => {
      for (const k of [-1, 1]) {
        const cu = k < 0 ? u0 - 0.028 : u1 + 0.028;
        f.rbox(s, cu - 0.012, vWall + 0.004, cu + 0.012, vWall + d + 0.002, baseY + 0.003, 0.032, shade(col, 1.04));
        f.box(m, cu, baseY + 0.035, vWall + d - 0.012, 0.016, 0.012, 0.016, c.wc(IRON_GREY));
        if (on && !boarded) f.box(e, cu, baseY + 0.049, vWall + d - 0.012, 0.014, 0.018, 0.014, rgb('#fef08a'), { e: 2.75 });
        else f.box(s, cu, baseY + 0.049, vWall + d - 0.012, 0.014, 0.018, 0.014, c.wc(rgb('#8b9096')));
      }
    });
  }
}

/** Sculpted triangular stone pediment with entablature & dentils projecting from +v wall. */
function stonePediment(c: CCtx, u0: number, u1: number, vWall: number, depth: number, y: number, h: number, col: RGB, roofCol: RGB): number {
  const { f, s } = c;
  const um = (u0 + u1) / 2;
  f.rbox(s, u0 - 0.012, vWall + 0.002, u1 + 0.012, vWall + depth + 0.006, y, 0.024, shade(col, 1.02));
  const ty = y + 0.024;
  f.gable(s, um, ty, vWall + depth / 2 + 0.002, u1 - u0 + 0.02, depth + 0.012, h, roofCol, false, 0.006);
  f.tri(s, [u0 - 0.006, ty, vWall + depth + 0.016], [u1 + 0.006, ty, vWall + depth + 0.016], [um, ty + h, vWall + depth + 0.016], shade(col, 0.96));
  detail(f, () => {
    const n = Math.max(4, Math.round((u1 - u0) / 0.04));
    for (let i = 0; i <= n; i++) {
      const du = u0 + ((u1 - u0) * i) / n;
      f.box(s, du, y - 0.004, vWall + depth + 0.007, 0.008, 0.006, 0.006, shade(col, 0.88));
    }
  });
  return ty + h;
}

/** Glazed rooftop skylight dome on a framed curb drum with radial mullions (zero coplanar overlap). */
function skylightDome(c: CCtx, u: number, v: number, baseY: number, r: number, frameCol: RGB, glassBase: RGB = GLASS_BLUE, litTint: RGB = COOL_LIT): void {
  const { f, s, g, on } = c;
  f.cyl(s, u, baseY, v, r * 1.08, 0.022, frameCol, 12);
  const gl = dayGlassTint(glassBase, litTint, on, 0.14);
  f.dome(g, u, baseY + 0.022, v, r, gl, 12, 4, 0.58, on ? 0.18 : 0);
  detail(f, () => {
    f.box(s, u, baseY + 0.022 + r * 0.56, v, r * 1.35, 0.006, 0.007, frameCol);
    f.box(s, u, baseY + 0.022 + r * 0.56, v, 0.007, 0.006, r * 1.35, frameCol);
    f.cyl(c.m, u, baseY + 0.022 + r * 0.58, v, r * 0.16, 0.016, frameCol, 8);
  });
}

/** Steady wall-mounted entry sconces (e = 2.75 ONLY when lit & unboarded). */
function entrySconces(c: CCtx, us: readonly number[], vWall: number, y: number, off = 0.012): void {
  const { f, s, m, e, on, boarded, wc } = c;
  if (boarded) return;
  detail(f, () => {
    for (const u of us) {
      f.box(m, u, y - 0.004, vWall + off, 0.01, 0.006, 0.01, wc(IRON_GREY));
      if (on) f.box(e, u, y + 0.004, vWall + off + 0.002, 0.012, 0.016, 0.012, WARM, { e: 2.75 });
      else f.box(s, u, y + 0.004, vWall + off + 0.002, 0.012, 0.016, 0.012, wc(rgb('#8b9096')));
    }
  });
}

/** Mail van (box body, cab, stripe, wheels) pointing along +u (dir 1) or -u (dir -1). Near-only. */
function mailVan(c: CCtx, u: number, v: number, y: number, dir: 1 | -1, body: RGB, stripe: RGB): void {
  const { f, s, g, wc } = c;
  detail(f, () => {
    f.box(s, u, y + 0.007, v, 0.075, 0.034, 0.042, wc(body));
    f.box(s, u + dir * 0.0475, y + 0.007, v, 0.026, 0.024, 0.04, wc(shade(body, 0.92)));
    f.box(g, u + dir * 0.052, y + 0.021, v, 0.016, 0.009, 0.036, GLASS_BLUE);
    f.face(s, u, v + 0.021, 0, 1, -0.037, 0.037, y + 0.018, y + 0.026, wc(stripe), 0, 0.002);
    f.face(s, u, v - 0.021, 0, -1, -0.037, 0.037, y + 0.018, y + 0.026, wc(stripe), 0, 0.002);
    for (const du of [-0.026, 0.03]) for (const dv of [-0.017, 0.017]) f.box(s, u + du, y, v + dv, 0.014, 0.012, 0.007, rgb('#4b4f55'));
  });
}

/** Pillar / drop postbox. */
function postBox(c: CCtx, u: number, v: number, y: number, col: RGB): void {
  const { f, s, wc } = c;
  f.cyl(s, u, y, v, 0.013, 0.04, wc(col), 8);
  f.dome(s, u, y + 0.04, v, 0.013, wc(col), 8, 2, 0.6);
  detail(f, () => f.box(s, u, y + 0.026, v + 0.0125, 0.012, 0.004, 0.003, wc(shade(col, 0.55))));
}

/** Scales of justice relief (gilded) on the +v wall plane. */
function scalesOfJustice(c: CCtx, u: number, y: number, vWall: number, col: RGB): void {
  const { f, m } = c;
  detail(f, () => {
    f.box(m, u, y, vWall + 0.008, 0.006, 0.05, 0.004, col);
    f.box(m, u, y + 0.047, vWall + 0.008, 0.07, 0.006, 0.004, col);
    for (const k of [-1, 1]) {
      f.box(m, u + k * 0.032, y + 0.03, vWall + 0.008, 0.002, 0.018, 0.003, col);
      f.box(m, u + k * 0.032, y + 0.027, vWall + 0.008, 0.022, 0.004, 0.004, col);
    }
    f.box(m, u, y - 0.004, vWall + 0.008, 0.024, 0.006, 0.006, col);
  });
}

/** Gilded eagle with spread wings (federal post office). */
function eagle(c: CCtx, u: number, y: number, vWall: number): void {
  const { f, m } = c;
  f.box(m, u, y, vWall + 0.01, 0.014, 0.034, 0.007, GOLD);
  f.box(m, u, y + 0.03, vWall + 0.01, 0.01, 0.012, 0.007, GOLD);
  for (const k of [-1, 1]) {
    f.box(m, u + k * 0.034, y + 0.022, vWall + 0.01, 0.054, 0.012, 0.006, GOLD);
    f.box(m, u + k * 0.058, y + 0.03, vWall + 0.01, 0.03, 0.014, 0.006, GOLD);
  }
}

/** Platform posts, canopy trusses, suspended departure board & roof over the platform (hip, gable or flat slab). */
function platformRoof(
  c: CCtx,
  platV0: number,
  platV1: number,
  platMidV: number,
  kind: 'hip' | 'gable' | 'flat',
  postCol: RGB,
  roofCol: RGB,
  trim: RGB,
  yTop = 0.19,
  rise = 0.055,
  inset = 0.05,
  posts = 3
): number {
  const { f, s, m, e, hu, on, boarded } = c;
  const span = hu - inset - 0.08;
  for (let i = 0; i < posts; i++) {
    const pu = posts === 1 ? 0 : -span + (2 * span * i) / (posts - 1);
    f.box(s, pu, 0.064, platMidV, 0.02, yTop - 0.064, 0.02, postCol);
  }
  detail(f, () => {
    // Transverse canopy truss chords and knee braces
    const tCount = Math.max(3, posts);
    for (let i = 0; i < tCount; i++) {
      const tu = tCount === 1 ? 0 : -span + (2 * span * i) / (tCount - 1);
      f.rbox(m, tu - 0.005, platV0 + 0.02, tu + 0.005, platV1 - 0.02, yTop - 0.012, 0.008, postCol);
      for (const dv of [-0.03, 0.03]) {
        f.box(m, tu, yTop - 0.028, platMidV + dv, 0.006, 0.016, 0.006, postCol);
      }
    }
    // Longitudinal truss purlin & suspended departure board (e = 2.75 when lit & unboarded)
    f.rbox(m, -hu + inset + 0.02, platMidV - 0.004, hu - inset - 0.02, platMidV + 0.004, yTop - 0.01, 0.006, postCol);
    f.box(m, 0, yTop - 0.034, platMidV, 0.14, 0.022, 0.012, c.wc(IRON_GREY));
    if (on && !boarded) {
      f.box(e, 0, yTop - 0.034, platMidV + 0.007, 0.12, 0.014, 0.003, WARM, { e: 2.75 });
      f.box(e, 0, yTop - 0.034, platMidV - 0.007, 0.12, 0.014, 0.003, WARM, { e: 2.75 });
    }
  });
  if (kind === 'flat') {
    f.rbox(s, -hu + inset, platV0 + 0.012, hu - inset, platV1 - 0.012, yTop, 0.018, trim, { top: roofCol });
    return yTop + 0.018;
  }
  return pitchedRoof(f, -hu + inset, platV0 + 0.012, hu - inset, platV1 - 0.012, yTop, rise, roofCol, { kind, overhang: 0.01, trim, gableWall: trim });
}

/** Benches, glazed shelter windscreens and lamps on the platform of any station. */
function platformFurniture(c: CCtx, platMidV: number, benchU: number): void {
  const { f, s, g, m, hu, on, boarded, wc } = c;
  if (boarded) return;
  bench(f, benchU, platMidV, true, 0.064);
  if (hu >= 0.6) bench(f, -benchU, platMidV, true, 0.064);
  detail(f, () => {
    const su = benchU > 0 ? -Math.min(hu - 0.18, 0.28) : Math.min(hu - 0.18, 0.28);
    const frame = wc(IRON_GREY);
    f.rbox(m, su - 0.05, platMidV + 0.032, su - 0.044, platMidV + 0.038, 0.064, 0.052, frame);
    f.rbox(m, su + 0.044, platMidV + 0.032, su + 0.05, platMidV + 0.038, 0.064, 0.052, frame);
    f.rbox(m, su - 0.044, platMidV + 0.032, su + 0.044, platMidV + 0.038, 0.064, 0.008, frame);
    f.rbox(m, su - 0.044, platMidV + 0.032, su + 0.044, platMidV + 0.038, 0.11, 0.006, frame);
    f.rbox(g, su - 0.044, platMidV + 0.033, su + 0.044, platMidV + 0.037, 0.072, 0.038, dayGlassTint(GLASS_BLUE, COOL_LIT, on, 0.14), { e: on ? 0.16 : 0 });
    f.box(s, su, 0.064, platMidV + 0.018, 0.06, 0.014, 0.016, wc(rgb('#78644c')));
  });
  lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
  lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  if (on) {
    // lit platform-edge dashes beside the yellow safety line (steady accent band), so the platform reads at night
    const n = Math.max(4, Math.round((2 * hu - 0.3) / 0.14));
    const span = 2 * hu - 0.3;
    for (let i = 0; i < n; i++) {
      const u0 = -hu + 0.15 + (span * i) / n + 0.012;
      f.rbox(c.e, u0, 0.154, u0 + span / n - 0.024, 0.164, 0.064, 0.003, WARM, { e: 2.6 });
    }
    // oversized globes on the two end lamps
    detail(f, () => {
      for (const k of [-1, 1]) f.box(c.e, k * (hu - 0.08), 0.064 + 0.037, platMidV, 0.028, 0.028, 0.028, rgb('#fef08a'), { e: 2.75 });
    });
  }
}

/* -------------------------------------------------------------------------------------------- */
/* TRAIN STATIONS                                                                                */
/* -------------------------------------------------------------------------------------------- */

// Reference: H. H. Richardson's Romanesque Revival depots (Boston & Albany line): rock-faced brick, round arches, a round tower with a conical cap. Generic, not a copy of one station.
function buildTrainRomanesque(lot: Lot): void {
  const c = mkC(lot, 241);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const side = sgn(lot, 0);
  const brick = wc(rgb('#a65f45')), sand = wc(rgb('#dfc79d')), slate = wc(SLATE_BLUE), iron = wc(IRON_GREY);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#cdc2ab')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.46), vMid = (hV0 + hV1) / 2;
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 2, { wall: brick, trim: sand, roof: slate, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.12, slate, { kind: 'gable', overhang: 0.014, trim: sand, gableWall: brick, dormers: 2, lit: activeLit, seed });
  // Round tower with corbelled cap, conical slate roof and clock
  const tu = side * (hw - 0.12), tv = hV1 - 0.015, tr = 0.082, tTop = topY + 0.09;
  f.cyl(s, tu, 0.008, tv, tr, tTop - 0.008, brick, 16, tr, sand);
  f.cyl(s, tu, tTop - 0.095, tv, tr + 0.006, 0.014, sand, 16);
  f.cyl(s, tu, tTop, tv, tr + 0.014, 0.016, sand, 16);
  f.cyl(s, tu, tTop + 0.016, tv, tr + 0.008, 0.16, slate, 16, 0);
  f.cyl(m, tu, tTop + 0.176, tv, 0.004, 0.05, P.gold, 5, 0.001);
  clockFace(f, tu, tv + tr, 0, 1, tTop - 0.03, 0.026, on);
  // Round-arched arcade and a grand entrance arch
  const us = [-0.26, -0.09, 0.09, 0.26].filter((u) => Math.abs(u) < hw - 0.05 && Math.abs(u - tu) > 0.15);
  archRow(c, us, hV1, 0.012, 0.036, 0.085, sand, wc(DOOR_GREY));
  cornerQuoins(c, -hw, hV0, hw, hV1, 0.036, topY - 0.02, sand);
  frontSteps(c, -0.14, 0.14, hV1, 0.026, 0.008, sand);
  entrySconces(c, [-0.15, 0.15].filter((u) => Math.abs(u - tu) > 0.1), hV1, 0.092);
  roofChimney(c, -side * (hw - 0.1), vMid, topY + 0.05, 0.03, 0.1, brick, sand);
  roofVentilator(c, 0, vMid, topY + 0.118, brick, sand);
  platformRoof(c, platV0, platV1, platMidV, 'hip', iron, slate, sand, 0.19, 0.06);
  platformFurniture(c, platMidV, 0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, iron, brick, 0.12);
  finishTrainStation(lot);
}

// Reference: St Pancras / Midland Grand Hotel (London): red brick Gothic Revival frontage with a tall clock tower and spire, in front of a vast single-span glazed train shed. Proportions simplified.
function buildTrainGothicRevival(lot: Lot): void {
  const c = mkC(lot, 251);
  const { f, s, m, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const brick = wc(rgb('#b24a38')), stone = wc(rgb('#e2d3b2')), slate = wc(rgb('#41597a')), iron = wc(rgb('#5b6470'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#c9bda4')), ROAD_YELLOW);
  // Single-span glazed train shed over the platform
  const shedGl = dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14);
  f.barrelU(g, -hu + 0.05, hu - 0.05, platV0 + 0.01, platV1 - 0.01, 0.2, 0.12, shedGl, 12, on ? 0.13 : 0, iron);
  for (const pu of [-hu + 0.1, hu - 0.1]) {
    f.box(s, pu, 0.064, platV0 + 0.02, 0.02, 0.136, 0.02, iron);
    f.box(s, pu, 0.064, platV1 - 0.02, 0.02, 0.136, 0.02, iron);
  }
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const ru = -hu + 0.1 + ((2 * hu - 0.2) * i) / 3;
      f.cyl(m, ru, 0.2, platMidV, 0.006, 0.124, iron, 4, 0.006);
      f.rbox(m, ru - 0.005, platV0 + 0.02, ru + 0.005, platV1 - 0.02, 0.196, 0.008, iron);
    }
    f.box(m, 0, 0.172, platMidV, 0.14, 0.022, 0.012, iron);
    if (on && !boarded) {
      f.box(c.e, 0, 0.172, platMidV + 0.007, 0.12, 0.014, 0.003, WARM, { e: 2.75 });
      f.box(c.e, 0, 0.172, platMidV - 0.007, 0.12, 0.014, 0.003, WARM, { e: 2.75 });
    }
  });
  // Red brick hotel frontage: wings with steep gables and a central clock tower
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.4), vMid = (hV0 + hV1) / 2;
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 3, { wall: brick, trim: stone, roof: slate, bayW: 0.1, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.11, slate, { kind: 'gable', overhang: 0.012, trim: stone, gableWall: brick, dormers: 3, lit: activeLit, seed });
  // End pavilions with front-facing gables
  for (const k of [-1, 1]) {
    const pu = k * (hw - 0.11);
    f.gable(s, pu, topY + 0.001, hV1 - 0.04, 0.2, 0.1, 0.12, slate, false, 0.008);
    archFace(f, s, pu, hV1 + 0.018, 0, 1, 0, 0.014, topY + 0.02, topY + 0.075, wc(DOOR_GREY), 0, 0.004);
    detail(f, () => f.cyl(m, pu, topY + 0.121, hV1 - 0.04, 0.004, 0.04, P.gold, 4, 0.001));
  }
  // Central clock tower: shaft, belfry stage, spire
  const tw = 0.15;
  const tb = kitBlock(c, f, -tw / 2, vMid - 0.09, tw / 2, hV1 + 0.04, 0.008, 5, { wall: brick, trim: stone, roof: slate, bayW: 0.075, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false, bands: false }, seed + 3);
  f.hip(s, 0, tb + 0.002, (vMid - 0.09 + hV1 + 0.04) / 2, tw + 0.02, hV1 + 0.04 - (vMid - 0.09) + 0.02, 0.2, slate);
  detail(f, () => {
    for (const k of [-1, 1]) f.box(s, k * (tw / 2 - 0.004), tb - 0.01, hV1 + 0.04 - 0.004, 0.012, 0.05, 0.012, stone);
  });
  f.cyl(m, 0, tb + 0.2, (vMid - 0.09 + hV1 + 0.04) / 2, 0.004, 0.06, P.gold, 4, 0.001);
  clockFace(f, 0, hV1 + 0.04, 0, 1, tb - 0.07, 0.034, on);
  // Pointed-arch entrance and arcade
  const us = [-0.3, -0.18, 0.18, 0.3].filter((u) => Math.abs(u) < hw - 0.05);
  archRow(c, us, hV1, 0.012, 0.03, 0.075, stone, wc(DOOR_GREY), 2);
  frontSteps(c, -0.12, 0.12, hV1 + 0.04, 0.024, 0.008, stone);
  entrySconces(c, [-0.1, 0.1], hV1 + 0.04, 0.095);
  platformFurniture(c, platMidV, -0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, iron, brick, -0.12);
  finishTrainStation(lot);
}

// Reference: Italianate "villa style" railway halts (e.g. 1840s-50s British and Australian stations): stucco, bracketed eaves, a square campanile.
function buildTrainItalianate(lot: Lot): void {
  const c = mkC(lot, 257);
  const { f, s, m, hu, hv, activeLit, boarded, wc, seed } = c;
  const side = sgn(lot, 2);
  const stucco = wc(rgb('#e3c58f')), cream = wc(rgb('#f4ead2')), tile = wc(rgb('#c0714c')), timber = wc(rgb('#6a5a4a')), shed = wc(rgb('#4f9a80'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#d3c8b0')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.1, 0.42);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.06, hV1 - 0.3), vMid = (hV0 + hV1) / 2;
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 2, { wall: stucco, trim: cream, roof: tile, bayW: 0.1, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false }, seed);
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.075, tile, { kind: 'hip', overhang: 0.034, trim: cream });
  // Eave brackets under the wide overhang
  detail(f, () => {
    for (let i = 0; i <= 8; i++) {
      const bu = -hw + (2 * hw * i) / 8;
      f.box(s, bu, topY - 0.022, hV1 + 0.006, 0.01, 0.022, 0.014, timber);
    }
  });
  // Square campanile with belvedere arches and a pyramidal cap
  const cu = side * (hw - 0.09), tb = topY + 0.13, cv = vMid;
  f.rbox(s, cu - 0.065, cv - 0.065, cu + 0.065, cv + 0.065, topY - 0.004, 0.134, stucco, { top: cream });
  f.rbox(s, cu - 0.075, cv - 0.075, cu + 0.075, cv + 0.075, tb, 0.014, cream);
  for (const [nu, nv, ox, oz] of [[0, 1, 0, 0.065], [0, -1, 0, -0.065], [1, 0, 0.065, 0], [-1, 0, -0.065, 0]] as Array<[number, number, number, number]>) {
    archFace(f, s, cu + ox, cv + oz, nu, nv, 0, 0.022, topY + 0.03, topY + 0.09, wc(DOOR_GREY), 0, 0.0075);
  }
  f.hip(s, cu, tb + 0.014, cv, 0.16, 0.16, 0.085, tile);
  f.cyl(m, cu, tb + 0.099, cv, 0.0035, 0.035, P.gold, 4, 0.001);
  clockFace(f, cu, cv + 0.065, 0, 1, tb - 0.02, 0.022, c.on);
  // Ground-floor round arcade and a wide front door
  archRow(c, [-0.2, 0.2].filter((u) => Math.abs(u - cu) > 0.14), hV1, 0.012, 0.034, 0.07, cream, wc(DOOR_GREY));
  frontSteps(c, -0.14, 0.14, hV1, 0.024, 0.008, cream);
  entrySconces(c, [-0.12, 0.12], hV1, 0.082);
  platformRoof(c, platV0, platV1, platMidV, 'gable', timber, shed, cream, 0.17, 0.05, 0.1, 2);
  platformFurniture(c, platMidV, 0.1);
  stationPlatformDetails(c, platV0, platV1, platMidV, timber, tile, 0.1);
  finishTrainStation(lot);
}

// Reference: English "Tudor Revival" country halts (e.g. Great Western and Southern Railway rural stations): half-timbered gables, tall brick stacks.
function buildTrainTudor(lot: Lot): void {
  const c = mkC(lot, 263);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const side = sgn(lot, 3);
  const plaster = wc(rgb('#efe3c6')), beam = wc(rgb('#6a4a35')), tile = wc(rgb('#4f6781')), brick = wc(rgb('#a94d3b'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#d0c5ac')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.1, 0.4);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.06, hV1 - 0.26);
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 1, { wall: plaster, trim: beam, roof: tile, bayW: 0.1, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false, bands: false }, seed);
  // Half-timbering: studs and rails proud of the plaster wall
  detail(f, () => {
    for (let i = 0; i <= 8; i++) f.face(s, -hw + (2 * hw * i) / 8, hV1, 0, 1, -0.004, 0.004, 0.012, topY, beam, 0, 0.0095);
    f.face(s, 0, hV1, 0, 1, -hw, hw, 0.05, 0.058, beam, 0, 0.0115);
  });
  // Main roof plus a steep jettied front gable at one end
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.1, tile, { kind: 'gable', overhang: 0.02, trim: beam, gableWall: plaster });
  f.box(s, -side * (hw - 0.1), topY + 0.03, (hV0 + hV1) / 2, 0.034, 0.15, 0.034, brick, { top: wc(rgb('#d9c9a8')) });
  const gu = side * (hw - 0.14);
  f.rbox(s, gu - 0.1, hV1 - 0.0, gu + 0.1, hV1 + 0.05, 0.012, topY - 0.004, plaster, { top: plaster });
  f.gable(s, gu, topY - 0.004, hV1 + 0.025, 0.2, 0.05, 0.12, tile, false, 0.012);
  detail(f, () => {
    for (let i = 0; i <= 4; i++) f.face(s, gu - 0.1 + 0.05 * i, hV1 + 0.05, 0, 1, -0.003, 0.003, 0.014, topY - 0.01, beam, 0, 0.003);
    f.face(s, gu, hV1 + 0.05, 0, 1, -0.1, 0.1, 0.07, 0.077, beam, 0, 0.0045);
  });
  if (on) f.face(c.e, gu, hV1 + 0.05, 0, 1, -0.03, 0.03, 0.03, 0.075, WARM, 2.7, 0.006);
  else f.face(s, gu, hV1 + 0.05, 0, 1, -0.03, 0.03, 0.03, 0.075, wc(rgb('#8d9aa8')), 0, 0.006);
  clockFace(f, gu, hV1 + 0.025, 0, 1, topY + 0.05, 0.022, on);
  frontSteps(c, gu - 0.08, gu + 0.08, hV1 + 0.05, 0.022, 0.008, plaster);
  entrySconces(c, [gu - 0.075, gu + 0.075], hV1 + 0.05, 0.095, 0.008);
  // Timber platform shelter with a pierced valance
  platformRoof(c, platV0, platV1, platMidV, 'gable', beam, tile, plaster, 0.16, 0.05, 0.1, 2);
  detail(f, () => {
    for (let i = 0; i <= 10; i++) {
      const vu = -hu + 0.12 + ((2 * hu - 0.24) * i) / 10;
      f.box(s, vu, 0.14, platV0 + 0.012, 0.012, 0.022, 0.006, beam);
    }
  });
  platformFurniture(c, platMidV, -0.1);
  stationPlatformDetails(c, platV0, platV1, platMidV, beam, tile, -0.1);
  finishTrainStation(lot);
}

// Reference: Neo-Mudejar railway stations of Spain (Madrid Toledo and Atocha-era stations): red brick, horseshoe-arch arcades, glazed-tile bands, a tall clock tower. Simplified.
function buildTrainNeoMudejar(lot: Lot): void {
  const c = mkC(lot, 269);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const side = sgn(lot, 4);
  const brick = wc(rgb('#b8583c')), cream = wc(rgb('#ecdcb6')), tileGreen = wc(rgb('#3f9a86')), tileBlue = wc(rgb('#3d6aa5')), tileTeal = wc(rgb('#3f8f94')), roofTile = wc(rgb('#b8603f')), iron = wc(IRON_GREY);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#d6c9a9')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.4), vMid = (hV0 + hV1) / 2;
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 2, { wall: brick, trim: cream, roof: roofTile, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, bands: false }, seed);
  // Glazed-tile frieze: alternating green and blue lozenges under the cornice
  ringBand(f, -hw, hV0, hw, hV1, topY - 0.062, 0.02, 0.006, cream);
  detail(f, () => {
    for (let i = 0; i < 14; i++) {
      const fu = -hw + 0.03 + ((2 * hw - 0.06) * i) / 13;
      f.face(s, fu, hV1, 0, 1, -0.008, 0.008, topY - 0.058, topY - 0.044, i % 2 ? tileGreen : tileBlue, 0, 0.0145);
    }
  });
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.08, roofTile, { kind: 'hip', overhang: 0.016, trim: cream });
  // Tall tower with tiled belfry, blind arches and a green glazed-tile pyramid
  const tu = side * (hw - 0.11), tv = vMid;
  const tTop = topY + 0.18;
  f.rbox(s, tu - 0.075, tv - 0.075, tu + 0.075, tv + 0.075, topY - 0.004, tTop - topY + 0.004, brick, { top: cream });
  for (const u of [-0.026, 0.026]) archFace(f, s, tu + u, tv + 0.075, 0, 1, 0, 0.016, tTop - 0.085, tTop - 0.02, wc(DOOR_GREY), 0, 0.0075);
  f.rbox(s, tu - 0.083, tv - 0.083, tu + 0.083, tv + 0.083, tTop - 0.014, 0.018, cream);
  f.hip(s, tu, tTop + 0.004, tv, 0.17, 0.17, 0.1, tileGreen);
  f.cyl(m, tu, tTop + 0.104, tv, 0.004, 0.04, P.gold, 4, 0.001);
  clockFace(f, tu, tv + 0.075, 0, 1, tTop - 0.11, 0.026, on);
  // Horseshoe-style arcade of tall arches
  const us = [-0.28, -0.14, 0, 0.14, 0.28].filter((u) => Math.abs(u) < hw - 0.05 && Math.abs(u - tu) > 0.12);
  archRow(c, us, hV1, 0.012, 0.032, 0.08, cream, wc(DOOR_GREY));
  skylightDome(c, -side * hw * 0.25, vMid, topY + 0.075, 0.06, cream);
  frontSteps(c, -0.14, 0.14, hV1, 0.024, 0.008, cream);
  entrySconces(c, [-0.1, 0.1].filter((u) => Math.abs(u - tu) > 0.1), hV1, 0.095);
  platformRoof(c, platV0, platV1, platMidV, 'flat', iron, tileTeal, cream, 0.19, 0.04, 0.05, 3);
  platformFurniture(c, platMidV, 0.1);
  stationPlatformDetails(c, platV0, platV1, platMidV, iron, brick, 0.1);
  finishTrainStation(lot);
}

// Reference: Japanese railway stations in traditional style (kawara-tiled irimoya roofs, white plaster, timber lattice, e.g. old Kyoto-area and Meiji-era provincial stations). Not a copy of one station.
function buildTrainJapanese(lot: Lot): void {
  const c = mkC(lot, 271);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const plaster = wc(rgb('#f1ece0')), timber = wc(rgb('#7a5a40')), kawara = wc(rgb('#3f4a58')), eaves = wc(rgb('#d9cfbc'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#cfc7b3')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.1, 0.5);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.06, hV1 - 0.3);
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 1, { wall: plaster, trim: timber, roof: kawara, bayW: 0.1, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false, bands: false, win: rgb('#5b6c7a') }, seed);
  // Dark timber lattice on the street wall
  detail(f, () => {
    for (let i = 0; i <= 12; i++) {
      const lu = -hw + (2 * hw * i) / 12;
      if (Math.abs(lu) > 0.07) f.face(s, lu, hV1, 0, 1, -0.0025, 0.0025, 0.014, topY - 0.01, timber, 0, 0.0095);
    }
    f.face(s, 0, hV1, 0, 1, -hw, hw, 0.016, 0.026, timber, 0, 0.0115);
  });
  // Deep hipped irimoya roof with a second tier ridge cap
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.1, kawara, { kind: 'hip', overhang: 0.05, trim: eaves });
  // Karahafu-style gabled entrance porch on two posts
  const pw = 0.2;
  for (const k of [-1, 1]) f.box(s, k * (pw / 2 - 0.012), 0.008, hV1 + 0.09, 0.016, 0.1, 0.016, timber);
  f.gable(s, 0, 0.108, hV1 + 0.05, pw + 0.04, 0.12, 0.07, kawara, false, 0.016);
  f.rbox(s, -pw / 2, hV1 + 0.01, pw / 2, hV1 + 0.1, 0.008, 0.008, wc(rgb('#a8a08f')));
  frontSteps(c, -pw * 0.45, pw * 0.45, hV1 + 0.1, 0.022, 0.008, wc(rgb('#a8a08f')));
  clockFace(f, 0, hV1 + 0.11, 0, 1, 0.135, 0.02, on);
  squareDoor(c, 0, hV1, 0.012, 0.035, 0.08, wc(DOOR_GREY));
  // Red paper lanterns beside the door and a banner on the wall (kept off the rail ballast)
  if (!boarded) {
    detail(f, () => {
      for (const k of [-1, 1]) {
        if (on) f.box(c.e, k * 0.16, 0.046, hV1 + 0.012, 0.02, 0.034, 0.02, rgb('#ff9a5a'), { e: 2.7 });
        else f.box(s, k * 0.16, 0.046, hV1 + 0.012, 0.02, 0.034, 0.02, wc(rgb('#c9453a')));
        f.box(s, k * 0.16, 0.08, hV1 + 0.012, 0.026, 0.006, 0.026, wc(rgb('#3f3a36')));
      }
      f.box(s, hw * 0.66, 0.05, hV1 + 0.012, 0.026, 0.09, 0.004, wc(rgb('#c9453a')));
    });
  }
  platformRoof(c, platV0, platV1, platMidV, 'gable', timber, kawara, eaves, 0.17, 0.055, 0.08, 4);
  platformFurniture(c, platMidV, -0.1);
  stationPlatformDetails(c, platV0, platV1, platMidV, timber, kawara, -0.1);
  finishTrainStation(lot);
}

// Reference: Stalinist "wedding-cake" station halls (Moscow's Belorusskaya / Kievskaya era): cream colonnaded wings, a stepped central tower with a spire and a gilded star. Simplified.
function buildTrainStalinist(lot: Lot): void {
  const c = mkC(lot, 277);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const cream = wc(rgb('#eadcb4')), white = wc(rgb('#f4efe2')), green = wc(rgb('#5f947c')), slabCol = wc(rgb('#b9b3a3'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, slabCol, ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.42), vMid = (hV0 + hV1) / 2;
  const topY = kitBlock(c, f, -hw, hV0, hw, hV1, 0.008, 2, { wall: cream, trim: white, roof: green, bayW: 0.12, piers: true, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -hw, hV0, hw, hV1, topY, 0.06, green, { kind: 'hip', overhang: 0.012, trim: white });
  // Stepped tower: two square tiers, an octagonal drum, a green spire and a gold star
  const t1 = topY + 0.14;
  f.rbox(s, -0.16, vMid - 0.13, 0.16, vMid + 0.13, topY - 0.004, 0.144, cream, { top: white });
  glassBays(c, 0, vMid + 0.13, 0, 1, -0.12, 0.12, topY + 0.02, topY + 0.115, 4, 1, GLASS_BLUE, WARM_LIT, white, 0.2);
  f.rbox(s, -0.115, vMid - 0.095, 0.115, vMid + 0.095, t1, 0.1, cream, { top: white });
  f.rbox(s, -0.125, vMid - 0.105, 0.125, vMid + 0.105, t1 + 0.1, 0.012, white);
  f.cyl(s, 0, t1 + 0.112, vMid, 0.075, 0.08, white, 8, 0.075, green);
  f.cyl(s, 0, t1 + 0.192, vMid, 0.085, 0.22, green, 8, 0);
  f.cyl(m, 0, t1 + 0.412, vMid, 0.004, 0.04, GOLD, 4, 0.001);
  f.cyl(m, 0, t1 + 0.44, vMid, 0.014, 0.012, GOLD, 5, 0.003);
  clockFace(f, 0, vMid + 0.095, 0, 1, t1 + 0.05, 0.03, on);
  // Colonnade in front of the wings
  for (let i = 0; i < 8; i++) {
    const cu = -0.4 + i * 0.1143;
    if (Math.abs(cu) < hw - 0.04) f.cyl(s, cu, 0.008, hV1 + 0.03, 0.012, 0.19, white, 8);
  }
  f.rbox(s, -Math.min(hw - 0.04, 0.42), hV1 + 0.012, Math.min(hw - 0.04, 0.42), hV1 + 0.05, 0.198, 0.016, white, { top: cream });
  stonePediment(c, -Math.min(hw - 0.08, 0.22), Math.min(hw - 0.08, 0.22), hV1 + 0.012, 0.038, 0.214, 0.048, white, green);
  frontSteps(c, -Math.min(hw - 0.06, 0.3), Math.min(hw - 0.06, 0.3), hV1 + 0.04, 0.024, 0.008, white);
  entrySconces(c, [-0.18, 0.18].filter((u) => Math.abs(u) < hw - 0.06), hV1, 0.105);
  archRow(c, [-0.343, -0.114, 0.114, 0.343].filter((u) => Math.abs(u) < hw - 0.05), hV1, 0.012, 0.034, 0.085, white, wc(DOOR_GREY));
  platformRoof(c, platV0, platV1, platMidV, 'flat', white, green, cream, 0.19, 0.04, 0.05, 4);
  platformFurniture(c, platMidV, 0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, wc(IRON_GREY), green, 0.12);
  finishTrainStation(lot);
}

// Reference: Neue Sachlichkeit / Bauhaus-influenced stations of 1920s-30s Germany and Czechoslovakia: white cubic volumes, ribbon windows, a cantilevered canopy and a vertical station sign. Generic.
function buildTrainBauhaus(lot: Lot): void {
  const c = mkC(lot, 281);
  const { f, s, m, e, hu, hv, on, wc } = c;
  const side = sgn(lot, 7);
  const white = wc(rgb('#f0eee6')), grey = wc(rgb('#8e949b')), gravel = wc(rgb('#566069')), accent = wc(rgb('#c4483a'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#c9c6bd')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.4), vMid = (hV0 + hV1) / 2;
  const hallH = 0.13, hallTop = 0.008 + hallH;
  f.rbox(s, -hw, hV0, hw, hV1, 0.008, hallH, white, { top: gravel });
  glassBays(c, 0, hV1, 0, 1, -hw + 0.04, hw - 0.04, 0.034, 0.112, Math.max(4, Math.round(hw * 9)), 2, GLASS_BLUE, COOL_LIT, grey, 0.22);
  recessedRoofMembrane(c, -hw, hV0, hw, hV1, hallTop, 0.014, 0.014, white, gravel);
  // Tall block set back on the hall roof, ribbon windows on every floor
  const tu = side * (hw - 0.19), tw = 0.19;
  const tTop = hallTop + 0.27;
  f.rbox(s, tu - tw, hV0 + 0.012, tu + tw, hV1 - 0.06, hallTop, tTop - hallTop, white, { top: gravel });
  glassBays(c, tu, hV1 - 0.06, 0, 1, -tw + 0.02, tw - 0.02, hallTop + 0.03, tTop - 0.03, 5, 3, GLASS_BLUE, COOL_LIT, grey, 0.2);
  const bd0 = hV0 + 0.012, bd1 = hV1 - 0.06, bcv = (bd0 + bd1) / 2, bh = (bd1 - bd0) / 2 - 0.03;
  for (const k of [-1, 1]) {
    glassBays(c, tu + k * tw, bcv, k, 0, -bh, bh, hallTop + 0.03, tTop - 0.03, 3, 3, GLASS_BLUE, COOL_LIT, grey, 0.2);
  }
  recessedRoofMembrane(c, tu - tw, hV0 + 0.012, tu + tw, hV1 - 0.06, tTop, 0.012, 0.012, white, gravel);
  roofPenthouse(c, tu - tw * 0.4, vMid - 0.03, tTop + 0.004, 0.07, 0.06, 0.05, white, grey);
  roofSkylight(c, -side * hw * 0.35, vMid, hallTop + 0.004, Math.min(0.22, hw * 0.45), 0.1, 0.026, white, GLASS_BLUE, COOL_LIT, 0.2);
  clockFace(f, 0, hV1 + 0.05, 0, 1, 0.122, 0.018, on);
  frontSteps(c, -0.12, 0.12, hV1, 0.024, 0.008, white);
  entrySconces(c, [-0.14, 0.14], hV1, 0.1);
  // Vertical station sign blade with steady lit letter cells
  const sgU = tu + side * (tw + 0.0), sgV = hV1 - 0.04;
  f.box(s, sgU + side * 0.012, hallTop, sgV, 0.02, tTop - hallTop + 0.06, 0.014, accent);
  if (on) for (let i = 0; i < 6; i++) f.box(e, sgU + side * 0.012, hallTop + 0.03 + i * 0.05, sgV + 0.0085, 0.012, 0.022, 0.003, WARM, { e: 2.8 });
  // Cantilevered entrance canopy on slim steel columns
  f.rbox(s, -0.18, hV1 + 0.002, 0.18, hV1 + 0.05, 0.116, 0.012, white, { top: gravel });
  for (const k of [-1, 1]) f.box(m, k * 0.17, 0.008, hV1 + 0.044, 0.008, 0.108, 0.008, grey);
  squareDoor(c, 0, hV1, 0.012, 0.05, 0.085, wc(DOOR_GREY));
  platformRoof(c, platV0, platV1, platMidV, 'flat', grey, gravel, white, 0.18, 0.04, 0.05, 3);
  platformFurniture(c, platMidV, 0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, grey, accent, 0.12);
  finishTrainStation(lot);
}

// Reference: International / Streamline Moderne terminals of the 1930s (Cincinnati Union Terminal's rotunda, Los Angeles Union Station): a curved concourse drum, horizontal speed bands, a tail-fin sign. Generic.
function buildTrainStreamline(lot: Lot): void {
  const c = mkC(lot, 283);
  const { f, s, g, e, hu, hv, on, wc } = c;
  const side = sgn(lot, 8);
  const cream = wc(rgb('#efe6d0')), teal = wc(rgb('#3f9aa0')), chrome = wc(rgb('#aeb6be')), tar = wc(rgb('#4f7396'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#cbc5b6')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.4), vMid = (hV0 + hV1) / 2;
  // Low wing with a continuous ribbon of glass and teal speed bands
  const wingH = 0.12;
  f.rbox(s, -hw, hV0, hw, hV1, 0.008, wingH, cream, { top: tar });
  glassBays(c, 0, hV1, 0, 1, -hw + 0.03, hw - 0.03, 0.03, 0.1, Math.max(5, Math.round(hw * 10)), 1, GLASS_TEAL_C, COOL_LIT, chrome, 0.2);
  f.rbox(s, -hw - 0.004, hV0 - 0.004, hw + 0.004, hV1 + 0.006, 0.008 + wingH - 0.02, 0.014, teal);
  f.rbox(s, -hw - 0.004, hV0 - 0.004, hw + 0.004, hV1 + 0.006, 0.012, 0.01, teal);
  // Round concourse drum with glass ribbon, roof lantern and tail fin
  const dr = Math.min(0.2, (hV1 - hV0) / 2 - 0.03), du = side * (hw - dr - 0.02), dh = 0.2;
  f.cyl(s, du, 0.008, vMid, dr, dh, cream, 20, dr, tar);
  f.cyl(g, du, 0.058, vMid, dr + 0.004, 0.06, dayGlassTint(GLASS_TEAL_C, COOL_LIT, on, 0.14), 20, dr + 0.004, undefined, on ? 0.2 : 0);
  f.cyl(s, du, 0.138, vMid, dr + 0.006, 0.014, teal, 20);
  f.cyl(s, du, 0.008 + dh, vMid, dr + 0.012, 0.016, cream, 20, dr + 0.012, cream);
  f.cyl(g, du, 0.008 + dh + 0.016, vMid, dr * 0.5, 0.04, dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14), 14, dr * 0.5, tar, on ? 0.2 : 0);
  f.box(s, du - side * (dr - 0.02), 0.008, vMid + 0.02, 0.022, 0.34, 0.16, teal, { top: chrome });
  if (on) for (let i = 0; i < 3; i++) f.box(e, du - side * (dr - 0.02), 0.1 + i * 0.07, vMid + 0.103, 0.012, 0.024, 0.003, WARM, { e: 2.8 });
  archFace(f, s, du, hV1, 0, 1, 0, 0.04, 0.012, 0.1, wc(DOOR_GREY), 0, 0.0095);
  if (on) archFace(f, e, du, hV1, 0, 1, 0, 0.026, 0.04, 0.095, WARM, 2.7, 0.0115);
  clockFace(f, du, hV1, 0, 1, 0.16, 0.026, on);
  skylightDome(c, du, vMid, 0.008 + dh + 0.056, dr * 0.36, chrome, GLASS_BLUE, COOL_LIT);
  frontSteps(c, du - 0.08, du + 0.08, hV1, 0.024, 0.012, cream);
  entrySconces(c, [du - 0.08, du + 0.08], hV1, 0.095);
  // Sweeping canopy with a rounded nose over the platform
  platformRoof(c, platV0, platV1, platMidV, 'flat', chrome, tar, cream, 0.19, 0.04, 0.05, 4);
  f.rbox(s, -hu + 0.046, platV0 + 0.004, hu - 0.046, platV0 + 0.014, 0.196, 0.014, teal);
  platformFurniture(c, platMidV, -0.1);
  stationPlatformDetails(c, platV0, platV1, platMidV, chrome, teal, -0.1);
  finishTrainStation(lot);
}

// Reference: Brutalist transport interchanges of the 1960s-70s (concrete bus and rail interchanges on pilotis, slot windows, stair towers). Generic.
function buildTrainBrutalist(lot: Lot): void {
  const c = mkC(lot, 293);
  const { f, s, g, hu, hv, on, wc } = c;
  const side = sgn(lot, 9);
  const conc = wc(rgb('#8d8a82')), concLight = wc(rgb('#a09d95')), roofDk = wc(ROOF_ZINC), slot = wc(rgb('#6b7886')), rust = wc(rgb('#a8643f'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#b8b4a9')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.4), vMid = (hV0 + hV1) / 2;
  // Ground storey on heavy pilotis, deep slab above
  const pil = 0.12;
  const n = Math.max(3, Math.round(hw * 5));
  const pus: number[] = [];
  for (let i = 0; i < n; i++) {
    const pu = -hw + 0.07 + ((2 * hw - 0.14) * i) / (n - 1);
    pus.push(pu);
    f.box(s, pu, 0.008, hV1 - 0.05, 0.05, pil, 0.05, conc, { top: roofDk });
    f.box(s, pu, 0.008, hV0 + 0.05, 0.05, pil, 0.05, conc, { top: roofDk });
  }
  // Recessed ground-floor core wall behind the front pilotis, with the entrance door between two columns
  f.rbox(s, -hw + 0.04, hV1 - 0.16, hw - 0.04, hV1 - 0.1, 0.008, pil, slot);
  squareDoor(c, (pus[0] + pus[1]) / 2, hV1 - 0.1, 0.012, 0.04, 0.09, wc(DOOR_GREY));
  const slabY = 0.008 + pil;
  f.rbox(s, -hw, hV0, hw, hV1 + 0.03, slabY, 0.15, conc, { top: roofDk });
  // Slot windows in a recessed dark band, board-marked concrete grooves
  glassBays(c, 0, hV1 + 0.03, 0, 1, -hw + 0.05, hw - 0.05, slabY + 0.045, slabY + 0.105, Math.max(6, Math.round(hw * 10)), 1, slot, COOL_LIT, conc, 0.2, 0.004);
  detail(f, () => {
    for (let i = 1; i <= 3; i++) f.face(s, 0, hV1 + 0.03, 0, 1, -hw, hw, slabY + 0.15 * (i / 4) + 0.004, slabY + 0.15 * (i / 4) + 0.01, shade(conc, 0.86), 0, 0.0085);
  });
  // Stepped upper volume and two stair towers with vertical slits
  const upY = slabY + 0.15;
  f.rbox(s, -hw * 0.6, hV0 + 0.03, hw * 0.45, hV1 - 0.06, upY, 0.12, concLight, { top: roofDk });
  glassBays(c, 0, hV1 - 0.06, 0, 1, -hw * 0.6 + 0.04, hw * 0.45 - 0.04, upY + 0.035, upY + 0.09, 5, 1, slot, COOL_LIT, conc, 0.2);
  for (const k of [-1, 1]) {
    const tu = k === side ? hw - 0.07 : -hw + 0.07;
    f.rbox(s, tu - 0.09, hV0 + 0.02, tu + 0.09, hV0 + 0.17, upY - 0.15, 0.36, conc, { top: roofDk });
    f.face(g, tu, hV0 + 0.17, 0, 1, -0.02, 0.02, upY + 0.03, upY + 0.21, dayGlassTint(slot, COOL_LIT, on, 0.14), on ? 0.2 : 0, 0.004);
  }
  roofSkylight(c, hw * 0.1, vMid, upY + 0.12, 0.2, 0.12, 0.05, concLight, GLASS_BLUE, COOL_LIT, 0.2);
  f.rbox(s, hw * 0.3, hV1 + 0.03, hw * 0.3 + 0.2, hV1 + 0.11, slabY - 0.02, 0.02, rust);
  clockFace(f, -hw * 0.3, hV1 + 0.03, 0, 1, slabY + 0.075, 0.024, on);
  entrySconces(c, [(pus[0] + pus[1]) / 2 - 0.07, (pus[0] + pus[1]) / 2 + 0.07], hV1 - 0.1, 0.09);
  // Heavy concrete platform canopy: twin beams and a slab on fat piers
  const cy = 0.2;
  for (const pu of [-hu + 0.16, 0, hu - 0.16]) f.box(s, pu, 0.064, platMidV, 0.05, cy - 0.064, 0.05, conc, { top: roofDk });
  f.rbox(s, -hu + 0.05, platV0 + 0.012, hu - 0.05, platV1 - 0.012, cy, 0.032, conc, { top: roofDk });
  detail(f, () => {
    for (let i = 0; i < 6; i++) f.rbox(s, -hu + 0.1 + i * ((2 * hu - 0.2) / 5) - 0.008, platV0 + 0.012, -hu + 0.1 + i * ((2 * hu - 0.2) / 5) + 0.008, platV1 - 0.012, cy + 0.032, 0.014, conc);
    for (let i = 0; i < 5; i++) {
      const ru = -hu + 0.14 + ((2 * hu - 0.28) * i) / 4;
      f.rbox(s, ru - 0.006, platV0 + 0.02, ru + 0.006, platV1 - 0.02, cy - 0.016, 0.01, concLight);
    }
    f.box(c.m, 0, cy - 0.036, platMidV, 0.15, 0.024, 0.012, wc(IRON_GREY));
    if (on && !c.boarded) {
      f.box(c.e, 0, cy - 0.036, platMidV + 0.007, 0.13, 0.014, 0.003, WARM, { e: 2.75 });
      f.box(c.e, 0, cy - 0.036, platMidV - 0.007, 0.13, 0.014, 0.003, WARM, { e: 2.75 });
    }
  });
  platformFurniture(c, platMidV, 0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, wc(IRON_GREY), rust, 0.12);
  finishTrainStation(lot);
}

// Reference: high-speed rail terminals with undulating roofs (e.g. Chinese and Spanish high-speed stations, Calatrava-style wave canopies). Generic.
function buildTrainHighSpeed(lot: Lot): void {
  const c = mkC(lot, 299);
  const { f, s, m, hu, hv, on, wc } = c;
  const white = wc(rgb('#f1f1ee')), steel = wc(rgb('#9ba3ab')), under = wc(rgb('#c9ced3'));
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(rgb('#d0d3d5')), ROAD_YELLOW);
  const hw = Math.min(hu - 0.07, 0.86);
  const hV1 = -0.14, hV0 = Math.max(-hv + 0.05, hV1 - 0.34), vMid = (hV0 + hV1) / 2;
  // Low glazed station hall with long skylights
  f.rbox(s, -hw, hV0, hw, hV1, 0.008, 0.14, white, { top: under });
  glassBays(c, 0, hV1, 0, 1, -hw + 0.03, hw - 0.03, 0.03, 0.128, Math.max(6, Math.round(hw * 10)), 2, GLASS_BLUE, COOL_LIT, steel, 0.2);
  recessedRoofMembrane(c, -hw, hV0, hw, hV1, 0.148, 0.014, 0.014, white, under);
  roofSkylight(c, -hw * 0.4, vMid, 0.152, 0.34, 0.1, 0.024, white, GLASS_BLUE, COOL_LIT, 0.2);
  roofSkylight(c, hw * 0.4, vMid, 0.152, 0.34, 0.1, 0.024, white, GLASS_BLUE, COOL_LIT, 0.2);
  squareDoor(c, 0, hV1, 0.012, 0.05, 0.1, wc(DOOR_GREY));
  frontSteps(c, -0.1, 0.1, hV1, 0.024, 0.008, white);
  clockFace(f, 0, hV1, 0, 1, 0.12, 0.02, on);
  entrySconces(c, [-0.08, 0.08], hV1, 0.1);
  // Wave roof over the platform: continuous ribbon whose height follows a sine, resting on slim tree columns
  const nSl = Math.max(14, Math.round(hu * 18));
  const u0 = -hu + 0.05, u1 = hu - 0.05, v0 = platV0 + 0.012, v1 = platV1 - 0.012;
  const prof = (u: number): number => 0.22 + 0.07 * Math.sin(((u - u0) / (u1 - u0)) * Math.PI * 3.0);
  const th = 0.014;
  for (let i = 0; i < nSl; i++) {
    const ua = u0 + ((u1 - u0) * i) / nSl, ub = u0 + ((u1 - u0) * (i + 1)) / nSl;
    const ya = prof(ua), yb = prof(ub);
    f.quad(s, [ua, ya, v1], [ub, yb, v1], [ub, yb, v0], [ua, ya, v0], white);
    f.quad(s, [ua, ya - th, v0], [ub, yb - th, v0], [ub, yb - th, v1], [ua, ya - th, v1], under);
    f.quad(s, [ua, ya - th, v1], [ub, yb - th, v1], [ub, yb, v1], [ua, ya, v1], white);
    f.quad(s, [ub, yb - th, v0], [ua, ya - th, v0], [ua, ya, v0], [ub, yb, v0], white);
  }
  f.quad(s, [u0, prof(u0) - th, v0], [u0, prof(u0) - th, v1], [u0, prof(u0), v1], [u0, prof(u0), v0], white);
  f.quad(s, [u1, prof(u1) - th, v1], [u1, prof(u1) - th, v0], [u1, prof(u1), v0], [u1, prof(u1), v1], white);
  // Skylight stripes laid on the wave, slice by slice so they follow the curve
  const gl = dayGlassTint(GLASS_BLUE, COOL_LIT, on, 0.14);
  for (let i = 0; i < nSl; i++) {
    if (i % 5 > 2) continue;
    const ua = u0 + ((u1 - u0) * i) / nSl, ub = u0 + ((u1 - u0) * (i + 1)) / nSl;
    f.quad(c.g, [ua, prof(ua) + 0.003, platMidV + 0.035], [ub, prof(ub) + 0.003, platMidV + 0.035], [ub, prof(ub) + 0.003, platMidV - 0.035], [ua, prof(ua) + 0.003, platMidV - 0.035], gl, on ? 0.2 : 0);
  }
  const cols = Math.max(4, Math.round(hu * 5));
  for (let i = 0; i < cols; i++) {
    const cu = u0 + 0.04 + ((u1 - u0 - 0.08) * i) / (cols - 1);
    f.box(m, cu, 0.064, platMidV, 0.014, prof(cu) - th - 0.064, 0.014, steel);
    detail(f, () => {
      f.box(m, cu, prof(cu) - th - 0.03, platMidV, 0.05, 0.006, 0.006, steel);
      f.rbox(m, cu - 0.005, platV0 + 0.02, cu + 0.005, platV1 - 0.02, prof(cu) - th - 0.014, 0.01, steel);
    });
  }
  detail(f, () => {
    f.box(m, 0, 0.18, platMidV, 0.15, 0.022, 0.012, wc(IRON_GREY));
    if (on && !c.boarded) {
      f.box(c.e, 0, 0.18, platMidV + 0.007, 0.13, 0.014, 0.003, WARM, { e: 2.75 });
      f.box(c.e, 0, 0.18, platMidV - 0.007, 0.13, 0.014, 0.003, WARM, { e: 2.75 });
    }
  });
  platformFurniture(c, platMidV, 0.12);
  stationPlatformDetails(c, platV0, platV1, platMidV, steel, wc(rgb('#2f6fb0')), 0.12);
  finishTrainStation(lot);
}

/* -------------------------------------------------------------------------------------------- */
/* LIBRARIES                                                                                     */
/* -------------------------------------------------------------------------------------------- */

// Reference: Carnegie libraries (c. 1900-1920): a temple front with steps, a raised reading room, Carnegie lamps at the stairs.
function buildLibCarnegie(lot: Lot): void {
  const c = mkC(lot, 307);
  const { f, s, hu, activeLit, boarded, on, wc, seed } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, P.paving, P.limestone[1]);
  const brick = wc(rgb('#d2b184')), stone = wc(rgb('#f1e8d2')), roof = wc(rgb('#4f8a6a'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: brick, trim: stone, roof, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, top, 0.1, roof, { kind: 'gable', ridgeU: false, overhang: 0.012, trim: stone, gableWall: stone });
  const pt = portico(f, -0.2, 0.2, L.vF + 0.1, 0.1, y, 0.14, 4, stone, true, stone);
  grandStaircase(c, -0.2, 0.2, L.vF + 0.132, 0.045, y, stone);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, stone);
  clockFace(f, 0, L.vF + 0.1, 0, 1, y + 0.185, 0.024, on);
  squareDoor(c, 0, L.vF, y + 0.01, 0.04, 0.1, wc(DOOR_GREY));
  f.cyl(c.m, 0, pt, L.vF + 0.05, 0.004, 0.03, P.gold, 4, 0.001);
  skylightDome(c, 0, L.vM, top + 0.075, 0.075, stone, GLASS_BLUE, WARM_LIT);
  readingWindows(c, -L.bw + 0.04, -0.26, L.vF, y + 0.05, y + 0.15, 1, GLASS_BLUE, stone);
  readingWindows(c, 0.26, L.bw - 0.04, L.vF, y + 0.05, y + 0.15, 1, GLASS_BLUE, stone);
  entrySconces(c, [-0.14, 0.14], L.vF + 0.1, y + 0.11, 0.014);
  if (!boarded) {
    for (const k of [-1, 1]) lampPost(f, k * 0.27, Math.min(c.hv - 0.05, L.vF + 0.14), y, 0.1, on);
    bikeRack(c, 0.34, Math.min(c.hv - 0.05, L.vF + 0.1), y);
    flagPole(f, L.bw - 0.05, Math.min(c.hv - 0.05, L.vF + 0.12), y, 0.2, c.lot.civCol);
  }
  forecourt(c, L, y, Math.min(hu - 0.08, 0.4));
  f.box(s, -0.36, y, Math.min(c.hv - 0.05, L.vF + 0.1), 0.026, 0.04, 0.022, wc(rgb('#2f5c8a')), { top: stone });
  lotTrees(c, L, 1);
}

// Reference: collegiate Gothic libraries (Yale's Sterling Memorial, Oxford's Bodleian): pointed windows, buttresses, a corner tower with pinnacles.
function buildLibGothic(lot: Lot): void {
  const c = mkC(lot, 311);
  const { f, s, g, m, on, wc } = c;
  const side = sgn(lot, 11);
  const L = layout(c, 0.85);
  const y = lotGround(c, L, rgb('#b9b3a6'), P.limestone[2], P.lawnDark);
  const stone = wc(rgb('#d9cdb0')), trim = wc(rgb('#efe6d0')), slate = wc(rgb('#41597a'));
  const H = 0.27;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, H, stone, { top: shade(stone, 0.9) });
  const n = Math.max(3, Math.round(L.bw * 6));
  const gl = dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14);
  for (let i = 0; i < n; i++) {
    const u = -L.bw + 0.07 + ((2 * L.bw - 0.14) * i) / (n - 1);
    archFace(f, s, u, L.vF, 0, 1, 0, 0.026, y + 0.06, y + 0.2, trim, 0, 0.0075);
    archFace(f, g, u, L.vF, 0, 1, 0, 0.019, y + 0.065, y + 0.19, gl, on && (i + c.seed) % 4 !== 3 ? 0.22 : 0, 0.0095);
    if (i < n - 1) f.box(s, u + (L.bw - 0.07) / (n - 1), y, L.vF + 0.012, 0.014, H - 0.02, 0.024, trim);
  }
  f.rbox(s, -L.bw - 0.012, L.vB - 0.012, L.bw + 0.012, L.vF + 0.012, y + H - 0.02, 0.024, trim);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, y + H, 0.14, slate, { kind: 'gable', ridgeU: true, overhang: 0.012, trim, gableWall: stone });
  roofVentilator(c, -side * 0.16, L.vM, y + H + 0.135, trim, slate);
  const tu = side * (L.bw - 0.08);
  f.rbox(s, tu - 0.07, L.vF - 0.14, tu + 0.07, L.vF, y, 0.4, stone, { top: trim });
  archFace(f, s, tu, L.vF, 0, 1, 0, 0.022, y + 0.3, y + 0.38, DOOR_GREY ? wc(DOOR_GREY) : stone, 0, 0.0075);
  clockFace(f, tu, L.vF, 0, 1, y + 0.24, 0.026, on);
  f.hip(s, tu, y + 0.4, L.vF - 0.07, 0.15, 0.15, 0.16, slate);
  for (const [du, dv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) f.cyl(s, tu + du * 0.07, y + 0.4, L.vF - 0.07 + dv * 0.07, 0.01, 0.07, stone, 4, 0);
  f.cyl(m, tu, y + 0.56, L.vF - 0.07, 0.004, 0.05, P.gold, 4, 0.001);
  archFace(f, s, -side * 0.2, L.vF, 0, 1, 0, 0.036, y + 0.0, y + 0.09, wc(DOOR_GREY), 0, 0.0125);
  if (on) archFace(f, c.e, -side * 0.2, L.vF, 0, 1, 0, 0.022, y + 0.02, y + 0.082, WARM, 2.7, 0.0165);
  grandStaircase(c, -side * 0.2 - 0.07, -side * 0.2 + 0.07, L.vF, 0.055, y, trim);
  entrySconces(c, [-side * 0.2 - 0.06, -side * 0.2 + 0.06], L.vF, y + 0.095, 0.014);
  if (!c.boarded) bikeRack(c, side * 0.12, Math.min(c.hv - 0.05, L.vF + 0.09), y);
  forecourt(c, L, y, 0.4);
  lotTrees(c, L, 2);
  // lancet windows and stepped buttresses along the sides and back
  detail(f, () => {
    for (const s2 of [-1, 1]) for (let i = 0; i < 3; i++) {
      const sv = L.vB + 0.07 + ((L.vF - L.vB - 0.2) * i) / 2;
      archFace(f, s, s2 * L.bw, sv, s2, 0, 0, 0.025, y + 0.06, y + 0.19, trim, 0, 0.004);
      archFace(f, g, s2 * L.bw, sv, s2, 0, 0, 0.018, y + 0.066, y + 0.18, gl, 0, 0.0065);
    }
    for (let i = 0; i < 5; i++) {
      const bu = -L.bw + 0.04 + ((2 * L.bw - 0.08) * i) / 4;
      f.box(s, bu, y, L.vB - 0.012, 0.022, H * 0.62, 0.024, trim, { noBottom: true });
      f.box(s, bu, y + H * 0.62, L.vB - 0.006, 0.02, H * 0.22, 0.012, shade(trim, 0.92), { noBottom: true });
    }
  });
}

// Reference: domed circular reading rooms (British Museum, Library of Congress Main Reading Room): a square block carrying a drum and dome.
function buildLibDomed(lot: Lot): void {
  const c = mkC(lot, 313);
  const { f, s, g, activeLit, boarded, on, wc, seed } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, P.paving, P.limestone[1]);
  const wall = wc(rgb('#e4dbc2')), trim = wc(rgb('#f6f0e0')), copper = wc(P.copper), roof = wc(ROOF_ZINC);
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall, trim, roof, bayW: 0.12, piers: true, lit: activeLit, boarded, parapet: true, clutter: false, entrance: false }, seed);
  const r = Math.min(0.17, L.bw * 0.4);
  // Tall round reading-room drum under a low copper dome and a small lantern
  const dy = top + 0.004;
  f.cyl(s, 0, dy, L.vM, r * 1.12, 0.03, shade(wall, 0.95), 16);
  f.cyl(s, 0, dy + 0.03, L.vM, r, 0.13, wall, 16);
  detail(f, () => {
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + 0.15, ca = Math.cos(a), sa = Math.sin(a);
      f.face(g, ca * r, L.vM + sa * r, ca, sa, -0.016, 0.016, dy + 0.07, dy + 0.15, dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14), on && i % 4 !== 3 ? 0.2 : 0, 0.004);
    }
  });
  f.cyl(s, 0, dy + 0.16, L.vM, r * 1.07, 0.016, shade(wall, 1.04), 16);
  f.dome(s, 0, dy + 0.176, L.vM, r, copper, 16, 5, 0.5);
  f.cyl(s, 0, dy + 0.176 + r * 0.5 - 0.01, L.vM, r * 0.18, 0.04, trim, 8);
  f.cyl(c.m, 0, dy + 0.176 + r * 0.5 + 0.03, L.vM, 0.005, 0.05, P.gold, 4, 0.001);
  const pt = portico(f, -0.16, 0.16, L.vF + 0.08, 0.08, y, 0.14, 4, trim, true, copper);
  grandStaircase(c, -0.16, 0.16, L.vF + 0.112, 0.045, y, trim);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, trim);
  clockFace(f, 0, L.vF + 0.08, 0, 1, y + 0.185, 0.022, on);
  squareDoor(c, 0, L.vF, y + 0.01, 0.04, 0.1, wc(DOOR_GREY));
  void pt;
  readingWindows(c, -L.bw + 0.04, -0.22, L.vF, y + 0.05, y + 0.17, 1, GLASS_BLUE, trim);
  readingWindows(c, 0.22, L.bw - 0.04, L.vF, y + 0.05, y + 0.17, 1, GLASS_BLUE, trim);
  entrySconces(c, [-0.12, 0.12], L.vF + 0.08, y + 0.1, 0.012);
  if (!boarded) {
    bikeRack(c, 0.28, Math.min(c.hv - 0.05, L.vF + 0.09), y);
    flagPole(f, -L.bw + 0.05, Math.min(c.hv - 0.05, L.vF + 0.11), y, 0.2, c.lot.civCol);
  }
  forecourt(c, L, y, 0.36);
  lotTrees(c, L, 3);
}

// Reference: 1930s Art Deco civic libraries (WPA-era): stepped limestone massing, tall reading-room windows between fins.
function buildLibArtDeco(lot: Lot): void {
  const c = mkC(lot, 317);
  const { f, s, m, e, boarded, on, wc } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#cfc8b8'), P.limestone[2]);
  const lime = wc(rgb('#e3d9c0')), bronze = wc(rgb('#9a7a4a')), top = wc(ROOF_ZINC);
  const H1 = 0.24;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, H1, lime, { top });
  const n = Math.max(4, Math.round(L.bw * 7));
  readingWindows(c, -L.bw + 0.04, L.bw - 0.04, L.vF, y + 0.07, y + 0.2, n, GLASS_BLUE, bronze);
  for (let i = 0; i <= n; i++) f.box(s, -L.bw + 0.04 + ((2 * L.bw - 0.08) * i) / n, y, L.vF + 0.01, 0.016, H1, 0.02, lime, { top: bronze });
  f.rbox(s, -L.bw * 0.7, L.vB + 0.06, L.bw * 0.7, L.vF - 0.08, y + H1, 0.09, lime, { top });
  const teal = wc(rgb('#3f9a86'));
  f.rbox(s, -L.bw * 0.3, L.vB + 0.12, L.bw * 0.3, L.vF - 0.16, y + H1 + 0.09, 0.16, lime, { top: teal });
  glassBays(c, 0, L.vF - 0.16, 0, 1, -L.bw * 0.3 + 0.03, L.bw * 0.3 - 0.03, y + H1 + 0.12, y + H1 + 0.23, 3, 1, GLASS_BLUE, WARM_LIT, bronze, 0.22, 0.004);
  f.box(m, 0, y + H1 + 0.25, L.vM, 0.03, 0.08, 0.03, bronze);
  skylightDome(c, -L.bw * 0.45, L.vM, y + H1 + 0.09, 0.055, bronze, GLASS_BLUE, WARM_LIT);
  squareDoor(c, 0, L.vF, y + 0.012, 0.045, 0.06, bronze);
  f.rbox(s, -0.1, L.vF + 0.002, 0.1, L.vF + 0.05, y + 0.07, 0.014, bronze, { top: lime });
  grandStaircase(c, -0.12, 0.12, L.vF, 0.055, y, lime);
  clockFace(f, 0, L.vF + 0.05, 0, 1, y + 0.078, 0.018, on);
  entrySconces(c, [-0.11, 0.11], L.vF, y + 0.07, 0.014);
  if (on) f.box(e, 0, y + H1 - 0.03, L.vF + 0.012, 0.2, 0.014, 0.004, WARM, { e: 2.8 });
  if (!boarded) flagPole(f, L.bw - 0.05, Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.2, c.lot.civCol);
  forecourt(c, L, y, 0.36, true);
  lotTrees(c, L, 4);
}

// Reference: Brutalist libraries of the 1960s-70s (Boston Public Library's Johnson building, Geisel Library): an upper box cantilevered over a glazed ground floor.
function buildLibBrutalist(lot: Lot): void {
  const c = mkC(lot, 331);
  const { f, s, on, wc } = c;
  const side = sgn(lot, 13);
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#b9b5aa'), rgb('#9d998f'));
  const conc = wc(rgb('#8d8a82')), lightC = wc(rgb('#a09d95')), slot = wc(rgb('#4f5d6c')), roofDk = wc(ROOF_ZINC);
  const gh = 0.1;
  f.rbox(s, -L.bw + 0.05, L.vB + 0.06, L.bw - 0.05, L.vF - 0.1, y, gh, slot);
  glassBays(c, 0, L.vF - 0.1, 0, 1, -L.bw + 0.08, L.bw - 0.08, y + 0.02, y + gh - 0.01, 6, 1, GLASS_BLUE, COOL_LIT, conc, 0.2);
  for (const k of [-1, 1]) f.box(s, k * (L.bw - 0.08), y, L.vF - 0.04, 0.06, gh, 0.06, conc, { top: roofDk });
  const upY = y + gh;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, upY, 0.26, conc, { top: roofDk });
  glassBays(c, 0, L.vF, 0, 1, -L.bw + 0.05, L.bw - 0.05, upY + 0.06, upY + 0.14, 5, 1, slot, COOL_LIT, conc, 0.16, 0.004, 3);
  f.rbox(s, -L.bw * 0.5 * side, L.vB + 0.1, L.bw * 0.1 * side, L.vF - 0.1, upY + 0.26, 0.1, lightC, { top: roofDk });
  recessedRoofMembrane(c, -L.bw, L.vB, L.bw, L.vF, upY + 0.26, 0.016, 0.014, conc, roofDk);
  roofSkylight(c, -side * 0.12, L.vM, upY + 0.36, 0.2, 0.14, 0.04, lightC, GLASS_BLUE, COOL_LIT, 0.2);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const ru = -L.bw + 0.08 + ((2 * L.bw - 0.16) * i) / 5;
      f.rbox(s, ru - 0.008, L.vF - 0.09, ru + 0.008, L.vF - 0.004, upY - 0.014, 0.012, lightC);
    }
  });
  squareDoor(c, 0, L.vF - 0.1, y + 0.012, 0.045, 0.07, wc(DOOR_GREY));
  grandStaircase(c, -0.1, 0.1, L.vF - 0.1, 0.06, y, conc, false);
  entrySconces(c, [-0.08, 0.08], L.vF - 0.1, y + 0.075, 0.012);
  if (!c.boarded) bikeRack(c, side * 0.24, Math.min(c.hv - 0.05, L.vF + 0.08), y);
  forecourt(c, L, y, 0.36);
  if (on) f.rbox(c.e, -0.1, L.vF - 0.098, 0.1, L.vF - 0.092, y + gh - 0.014, 0.006, WARM, { e: 2.7 });
  lotTrees(c, L, 5);
  // deep side slits with concrete ledges, roof vents and planted beds by the stair
  detail(f, () => {
    for (const s2 of [-1, 1]) for (let i = 0; i < 4; i++) {
      const sv = L.vB + 0.06 + ((L.vF - L.vB - 0.12) * i) / 3;
      f.face(s, s2 * L.bw, sv, s2, 0, -0.012, 0.012, upY + 0.06, upY + 0.19, slot, 0, 0.004);
      winTrim(f, s2 * L.bw, sv, s2, 0, -0.012, 0.012, upY + 0.06, upY + 0.19, 0.004, lightC, { bars: 0, ext: 0.008 });
    }
    roofBits(f, -L.bw + 0.03, L.vB + 0.03, L.bw - 0.03, L.vM, upY + 0.2605, lightC);
    for (const k of [-1, 1]) bed(f, k < 0 ? -L.bw + 0.03 : 0.16, L.vF - 0.02, k < 0 ? -0.16 : L.bw - 0.13, L.vF + 0.012, y, lightC, wc(rgb('#5f9a4a')));
  });
}

// Reference: glass-cube public libraries (Seattle Central Library, Sendai Mediatheque): a glazed box on a stone podium with a floating roof plate.
function buildLibGlassCube(lot: Lot): void {
  const c = mkC(lot, 337);
  const { f, s, hu, wc } = c;
  const L = layout(c, 0.75);
  const y = lotGround(c, L, rgb('#d3d1c9'), rgb('#a9a79f'), rgb('#7fae5a'));
  const white = wc(rgb('#eceae4')), steel = wc(rgb('#8f979f')), roofDk = wc(ROOF_ZINC);
  const h = 0.36;
  const w = Math.min(L.bw, 0.5);
  f.rbox(s, -w, L.vB + 0.05, w, L.vF, y, 0.03, white, { top: roofDk });
  f.rbox(s, -w + 0.02, L.vB + 0.07, w - 0.02, L.vF - 0.02, y + 0.03, h, white, { top: roofDk });
  glassBays(c, 0, L.vF - 0.02, 0, 1, -w + 0.04, w - 0.04, y + 0.04, y + 0.03 + h - 0.02, 6, 3, GLASS_BLUE, COOL_LIT, steel, 0.16, 0.004, 2);
  for (const k of [-1, 1]) glassBays(c, k * (w - 0.02), L.vM, k, 0, -(L.vF - L.vB) / 2 + 0.1, (L.vF - L.vB) / 2 - 0.1, y + 0.04, y + 0.03 + h - 0.02, 4, 3, GLASS_BLUE, COOL_LIT, steel, 0.16, 0.004, 2);
  const rf = y + 0.03 + h;
  f.rbox(s, -w - 0.03, L.vB + 0.04, w + 0.03, L.vF + 0.03, rf, 0.014, white, { top: roofDk });
  f.rbox(s, -w * 0.5, L.vM - 0.08, w * 0.5, L.vM + 0.08, rf + 0.014, 0.05, white, { top: roofDk });
  skylightDome(c, 0, L.vM, rf + 0.064, 0.07, steel, GLASS_BLUE, COOL_LIT);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const du = -w + 0.08 + ((2 * w - 0.16) * i) / 3;
      f.box(c.m, du, y + 0.03, L.vF - 0.014, 0.008, h, 0.01, steel);
    }
  });
  squareDoor(c, 0, L.vF - 0.02, y + 0.034, 0.05, 0.1, wc(DOOR_GREY));
  grandStaircase(c, -0.14, 0.14, L.vF, 0.055, y, white);
  entrySconces(c, [-0.09, 0.09], L.vF - 0.02, y + 0.125, 0.012);
  if (!c.boarded) {
    bikeRack(c, -0.26, Math.min(c.hv - 0.05, L.vF + 0.09), y);
    flagPole(f, hu - 0.08, Math.min(c.hv - 0.05, L.vF + 0.11), y, 0.2, c.lot.civCol);
  }
  forecourt(c, L, y, Math.min(hu - 0.08, 0.4));
  lotTrees(c, L, 6);
}

// Reference: timber-clad green-roof libraries (Scandinavian and Japanese community libraries): a low timber box with a framed turf roof and clerestory glazing.
function buildLibTimber(lot: Lot): void {
  const c = mkC(lot, 347);
  const { f, s, on, wc } = c;
  const L = layout(c, 0.75);
  const y = lotGround(c, L, rgb('#d0c6b0'), rgb('#a69d89'), rgb('#6fa152'));
  const cedar = wc(rgb('#b98557')), dark = wc(rgb('#7d5a3c')), pale = wc(rgb('#f1ead8'));
  const H = 0.16;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, H, cedar, { top: pale });
  detail(f, () => {
    for (let i = 0; i <= 16; i++) f.face(s, 0, L.vF, 0, 1, -L.bw + (2 * L.bw * i) / 16 - 0.002, -L.bw + (2 * L.bw * i) / 16 + 0.002, y + 0.004, y + H - 0.004, dark, 0, 0.003);
  });
  glassBays(c, 0, L.vF, 0, 1, -L.bw * 0.7, L.bw * 0.7, y + 0.03, y + 0.12, 5, 1, GLASS_BLUE, WARM_LIT, dark, 0.2, 0.006);
  parapet(f, -L.bw, L.vB, L.bw, L.vF, y + H, 0.022, 0.02, pale);
  f.rbox(s, -L.bw + 0.02, L.vB + 0.02, L.bw - 0.02, L.vF - 0.02, y + H, 0.012, wc(rgb('#6a9a4a')), { top: wc(rgb('#79ab55')) });
  const sedum = [wc(rgb('#d98aa6')), wc(rgb('#e0b84a')), wc(rgb('#b4562f')), wc(rgb('#8fc4a0'))];
  for (const k of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const u0 = k * (L.bw * 0.5 + i * 0.07);
      f.rbox(s, Math.min(u0, u0 + k * 0.045), L.vB + 0.05, Math.max(u0, u0 + k * 0.045), L.vF - 0.05, y + H + 0.012, 0.005, sedum[(i + (k > 0 ? 1 : 0)) % 4]);
    }
  }
  f.rbox(s, -L.bw * 0.4, L.vM - 0.08, L.bw * 0.4, L.vM + 0.08, y + H + 0.012, 0.05, cedar, { top: pale });
  f.face(c.g, 0, L.vM + 0.08, 0, 1, -L.bw * 0.4 + 0.01, L.bw * 0.4 - 0.01, y + H + 0.02, y + H + 0.055, dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14), on ? 0.2 : 0, 0.004);
  roofSkylight(c, 0, L.vM, y + H + 0.062, L.bw * 0.5, 0.1, 0.028, dark, GLASS_BLUE, WARM_LIT, 0.2);
  f.rbox(s, -0.12, L.vF, 0.12, L.vF + 0.06, y + 0.12, 0.012, dark, { top: pale });
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const ru = -L.bw + 0.06 + ((2 * L.bw - 0.12) * i) / 5;
      f.box(s, ru, y + H - 0.006, L.vF + 0.008, 0.01, 0.012, 0.02, dark);
    }
  });
  squareDoor(c, 0, L.vF, y + 0.012, 0.045, 0.085, wc(DOOR_GREY));
  grandStaircase(c, -0.12, 0.12, L.vF, 0.055, y, pale);
  entrySconces(c, [-0.09, 0.09], L.vF, y + 0.1, 0.014);
  if (!c.boarded) bikeRack(c, 0.24, Math.min(c.hv - 0.05, L.vF + 0.08), y);
  forecourt(c, L, y, 0.36);
  lotTrees(c, L, 7);
}

// Reference: wave-roofed Scandinavian libraries (e.g. Oodi Helsinki's undulating canopy, Dokk1 Aarhus): a pale undulating roof over a glass box.
function buildLibWavy(lot: Lot): void {
  const c = mkC(lot, 349);
  const { f, s, on, wc } = c;
  const L = layout(c, 0.75);
  const y = lotGround(c, L, rgb('#dcd9d0'), rgb('#b2afa6'), rgb('#86b061'));
  const white = wc(rgb('#f1efea')), timber = wc(rgb('#c49a68')), under = wc(rgb('#d6d2c8'));
  const w = L.bw;
  f.rbox(s, -w + 0.04, L.vB + 0.06, w - 0.04, L.vF - 0.04, y, 0.14, timber, { top: under });
  glassBays(c, 0, L.vF - 0.04, 0, 1, -w + 0.08, w - 0.08, y + 0.02, y + 0.13, 7, 1, GLASS_BLUE, WARM_LIT, white, 0.2);
  const n = Math.max(12, Math.round(w * 22));
  const u0 = -w, u1 = w, v0 = L.vB + 0.02, v1 = L.vF + 0.02, th = 0.016;
  const prof = (u: number): number => y + 0.2 + 0.06 * Math.sin(((u - u0) / (u1 - u0)) * Math.PI * 2.5);
  for (let i = 0; i < n; i++) {
    const ua = u0 + ((u1 - u0) * i) / n, ub = u0 + ((u1 - u0) * (i + 1)) / n;
    f.quad(s, [ua, prof(ua), v1], [ub, prof(ub), v1], [ub, prof(ub), v0], [ua, prof(ua), v0], white);
    f.quad(s, [ua, prof(ua) - th, v0], [ub, prof(ub) - th, v0], [ub, prof(ub) - th, v1], [ua, prof(ua) - th, v1], under);
    f.quad(s, [ua, prof(ua) - th, v1], [ub, prof(ub) - th, v1], [ub, prof(ub), v1], [ua, prof(ua), v1], white);
    f.quad(s, [ub, prof(ub) - th, v0], [ua, prof(ua) - th, v0], [ua, prof(ua), v0], [ub, prof(ub), v0], white);
  }
  f.quad(s, [u0, prof(u0) - th, v0], [u0, prof(u0) - th, v1], [u0, prof(u0), v1], [u0, prof(u0), v0], white);
  f.quad(s, [u1, prof(u1) - th, v1], [u1, prof(u1) - th, v0], [u1, prof(u1), v0], [u1, prof(u1), v1], white);
  for (const pu of [-w + 0.1, -w * 0.33, w * 0.33, w - 0.1]) f.box(c.m, pu, y + 0.14, v1 - 0.03, 0.012, prof(pu) - th - y - 0.14, 0.012, wc(rgb('#a9b0b7')));
  detail(f, () => {
    for (const ou of [-w * 0.42, 0, w * 0.42]) {
      f.cyl(c.s, ou, prof(ou) - 0.004, L.vM, 0.055, 0.016, white, 10);
      f.cyl(c.g, ou, prof(ou) + 0.012, L.vM, 0.048, 0.006, dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14), 10, 0.048, undefined, on ? 0.18 : 0);
    }
  });
  squareDoor(c, 0, L.vF - 0.04, y + 0.012, 0.045, 0.09, wc(DOOR_GREY));
  grandStaircase(c, -0.13, 0.13, L.vF - 0.04, 0.055, y, under);
  entrySconces(c, [-0.09, 0.09], L.vF - 0.04, y + 0.105, 0.012);
  if (!c.boarded) bikeRack(c, -0.25, Math.min(c.hv - 0.05, L.vF + 0.08), y);
  forecourt(c, L, y, 0.36);
  lotTrees(c, L, 8);
}

/* -------------------------------------------------------------------------------------------- */
/* COURTHOUSES                                                                                   */
/* -------------------------------------------------------------------------------------------- */

// Reference: Greek Revival courthouses (early US county courthouses): a white temple front with a full pediment over a low hipped block and cupola.
function buildCourtGreekRevival(lot: Lot): void {
  const c = mkC(lot, 353);
  const { f, s, m, activeLit, boarded, wc, seed } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, P.paving, P.limestone[1]);
  const white = wc(rgb('#f2eee2')), roof = wc(rgb('#47658a'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: white, trim: wc(rgb('#e0d9c6')), roof, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, top, 0.06, roof, { kind: 'hip', overhang: 0.012, trim: white });
  portico(f, -0.26, 0.26, L.vF + 0.1, 0.1, y, 0.17, 6, white, true, roof);
  grandStaircase(c, -0.26, 0.26, L.vF + 0.132, 0.045, y, white);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, wc(rgb('#e0d9c6')));
  squareDoor(c, 0, L.vF, y + 0.01, 0.04, 0.11, wc(DOOR_GREY));
  scalesOfJustice(c, 0, y + 0.19, L.vF + 0.1, GOLD);
  f.rbox(s, -0.06, L.vM - 0.06, 0.06, L.vM + 0.06, top + 0.05, 0.05, white, { top: roof });
  clockFace(f, 0, L.vM + 0.06, 0, 1, top + 0.075, 0.022, c.on);
  f.hip(s, 0, top + 0.1, L.vM, 0.1, 0.1, 0.05, roof);
  f.cyl(m, 0, top + 0.15, L.vM, 0.004, 0.04, P.gold, 4, 0.001);
  entrySconces(c, [-0.16, 0.16], L.vF + 0.1, y + 0.12, 0.012);
  if (!boarded) { flagPole(f, -L.bw + 0.04, Math.min(c.hv - 0.05, L.vF + 0.12), y, 0.2, c.lot.civCol); }
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 9);
}

// Reference: Richardsonian Romanesque county courthouses (Allegheny County Courthouse, Pittsburgh): rock-faced stone, round arches, a tall clock tower.
function buildCourtRomanesque(lot: Lot): void {
  const c = mkC(lot, 359);
  const { f, s, m, activeLit, boarded, on, wc, seed } = c;
  const side = sgn(lot, 17);
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#c2b9a6'), rgb('#9a917e'));
  const stone = wc(rgb('#a2735a')), trim = wc(rgb('#d9bf98')), slate = wc(rgb('#3f6a5a'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: stone, trim, roof: slate, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, top, 0.09, slate, { kind: 'hip', overhang: 0.012, trim, dormers: 2, lit: activeLit, seed });
  archRow(c, [-0.3, -0.1, 0.1].map((u) => u * -side).filter((u) => Math.abs(u) < L.bw - 0.06), L.vF, y + 0.012, 0.034, 0.085, trim, wc(DOOR_GREY));
  grandStaircase(c, -side * 0.1 - 0.12, -side * 0.1 + 0.12, L.vF, 0.055, y, trim);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, trim);
  const tu = side * (L.bw - 0.12), tv = L.vF - 0.09, tTop = top + 0.2;
  f.rbox(s, tu - 0.085, tv - 0.085, tu + 0.085, tv + 0.085, y, tTop - y, stone, { top: trim });
  f.rbox(s, tu - 0.095, tv - 0.095, tu + 0.095, tv + 0.095, tTop - 0.012, 0.016, trim);
  f.hip(s, tu, tTop + 0.004, tv, 0.19, 0.19, 0.17, slate);
  f.cyl(m, tu, tTop + 0.174, tv, 0.004, 0.05, P.gold, 4, 0.001);
  clockFace(f, tu, tv + 0.085, 0, 1, tTop - 0.06, 0.03, on);
  clockFace(f, tu + side * 0.085, tv, side, 0, tTop - 0.06, 0.028, on);
  for (const k of [-1, 1]) f.cyl(s, k * (-side) * (L.bw - 0.05) + (k === 1 ? 0 : 0), top, L.vB + 0.05, 0.03, 0.05, stone, 10, 0.03, trim);
  scalesOfJustice(c, -side * 0.2, y + 0.16, L.vF, GOLD);
  entrySconces(c, [-side * 0.1 - 0.08, -side * 0.1 + 0.08], L.vF, y + 0.088, 0.012);
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 10);
}

// Reference: Second Empire courthouses (1860s-80s American city halls and courthouses): a mansard roof with dormers and a central pavilion tower.
function buildCourtSecondEmpire(lot: Lot): void {
  const c = mkC(lot, 367);
  const { f, s, m, activeLit, boarded, on, wc, seed } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, P.paving, P.limestone[1]);
  const brick = wc(rgb('#b88e72')), trim = wc(rgb('#efe6d0')), slate = wc(rgb('#3f5470'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 3, { wall: brick, trim, roof: slate, bayW: 0.11, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  const mt = mansard(f, -L.bw, L.vB, L.bw, L.vF, top, 0.1, slate, activeLit, seed);
  const pw = 0.17;
  const pt = kitBlock(c, f, -pw, L.vM - 0.12, pw, L.vF + 0.04, y, 4, { wall: brick, trim, roof: slate, bayW: 0.1, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false }, seed + 4);
  const mt2 = mansard(f, -pw, L.vM - 0.12, pw, L.vF + 0.04, pt, 0.1, slate, activeLit, seed + 4);
  f.hip(s, 0, mt2, (L.vM - 0.12 + L.vF + 0.04) / 2, 0.14, 0.14, 0.1, slate);
  f.cyl(m, 0, mt2 + 0.1, (L.vM - 0.12 + L.vF + 0.04) / 2, 0.004, 0.05, P.gold, 4, 0.001);
  clockFace(f, 0, L.vF + 0.04, 0, 1, pt - 0.07, 0.03, on);
  squareDoor(c, 0, L.vF + 0.04, y + 0.012, 0.045, 0.1, wc(DOOR_GREY));
  scalesOfJustice(c, 0, pt - 0.22, L.vF + 0.04, GOLD);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, trim);
  detail(f, () => {
    for (let i = 0; i < 6; i++) {
      const fu = -L.bw + 0.12 + ((2 * L.bw - 0.24) * i) / 5;
      f.cyl(m, fu, mt + 0.002, L.vM, 0.004, 0.022, wc(IRON_GREY), 4);
    }
  });
  void mt;
  grandStaircase(c, -0.14, 0.14, L.vF + 0.04, 0.06, y, trim);
  entrySconces(c, [-0.09, 0.09], L.vF + 0.04, y + 0.105, 0.012);
  if (!boarded) flagPole(f, L.bw - 0.05, Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.22, c.lot.civCol);
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 11);
}

// Reference: Beaux-Arts palaces of justice (Palais de Justice, Brussels; many US county courthouses): a colonnaded front under a great dome.
function buildCourtBeauxArts(lot: Lot): void {
  const c = mkC(lot, 373);
  const { f, s, activeLit, boarded, wc, seed } = c;
  const L = layout(c, 0.85);
  const y = lotGround(c, L, rgb('#d5cfc0'), P.limestone[1]);
  const stone = wc(rgb('#ece3cc')), trim = wc(rgb('#faf5e6')), dome = wc(rgb('#6aa592')), roof = wc(ROOF_ZINC);
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 3, { wall: stone, trim, roof, bayW: 0.12, piers: true, lit: activeLit, boarded, parapet: true, clutter: false, entrance: false }, seed);
  const r = Math.min(0.2, L.bw * 0.45);
  domeOnDrum(f, 0, L.vM, top + 0.004, r, 0.09, stone, dome, true, activeLit);
  portico(f, -0.28, 0.28, L.vF + 0.1, 0.1, y, 0.2, 6, trim, true, roof);
  grandStaircase(c, -0.28, 0.28, L.vF + 0.132, 0.045, y, trim);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, trim);
  clockFace(f, 0, L.vF + 0.1, 0, 1, y + 0.24, 0.026, c.on);
  squareDoor(c, 0, L.vF, y + 0.01, 0.045, 0.12, wc(DOOR_GREY));
  scalesOfJustice(c, 0, y + 0.26, L.vF + 0.1, GOLD);
  for (const k of [-1, 1]) f.cyl(s, k * (L.bw - 0.06), top, L.vF - 0.05, 0.03, 0.06, trim, 8, 0.02);
  entrySconces(c, [-0.18, 0.18], L.vF + 0.1, y + 0.13, 0.012);
  if (!boarded) flagPole(f, -L.bw + 0.05, Math.min(c.hv - 0.05, L.vF + 0.11), y, 0.22, c.lot.civCol);
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 12);
}

// Reference: Art Deco courthouses (1930s US Federal/county courthouses): fluted limestone piers, stepped crown, relief panels.
function buildCourtArtDeco(lot: Lot): void {
  const c = mkC(lot, 379);
  const { f, s, m, e, on, wc } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#cfc9ba'), P.limestone[2]);
  const lime = wc(rgb('#e6dcc3')), bronze = wc(rgb('#9a7a4a')), dark = wc(rgb('#4f5d6c')), roofDk = wc(ROOF_ZINC);
  const H = 0.36;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, H, lime, { top: roofDk });
  const n = Math.max(5, Math.round(L.bw * 8));
  for (let i = 0; i <= n; i++) f.box(s, -L.bw + 0.04 + ((2 * L.bw - 0.08) * i) / n, y, L.vF + 0.012, 0.022, H + 0.05, 0.024, lime, { top: bronze });
  glassBays(c, 0, L.vF, 0, 1, -L.bw + 0.05, L.bw - 0.05, y + 0.1, y + 0.29, n, 2, dark, COOL_LIT, bronze, 0.22, 0.004, 3);
  f.rbox(s, -L.bw * 0.65, L.vB + 0.05, L.bw * 0.65, L.vF - 0.06, y + H, 0.1, lime, { top: roofDk });
  f.rbox(s, -L.bw * 0.3, L.vB + 0.12, L.bw * 0.3, L.vF - 0.14, y + H + 0.1, 0.1, lime, { top: roofDk });
  recessedRoofMembrane(c, -L.bw, L.vB, L.bw, L.vF, y + H, 0.016, 0.014, lime, roofDk);
  roofSkylight(c, -L.bw * 0.48, L.vM, y + H + 0.004, 0.12, 0.08, 0.028, bronze, dark, COOL_LIT, 0.2);
  f.box(m, 0, y + H + 0.2, L.vM, 0.03, 0.08, 0.03, bronze);
  squareDoor(c, 0, L.vF, y + 0.012, 0.05, 0.1, bronze);
  grandStaircase(c, -0.14, 0.14, L.vF, 0.055, y, lime);
  clockFace(f, 0, L.vF + 0.026, 0, 1, y + 0.22, 0.024, on);
  scalesOfJustice(c, 0, y + 0.15, L.vF + 0.026, GOLD);
  f.rbox(s, -0.12, L.vF + 0.01, 0.12, L.vF + 0.04, y + 0.12, 0.012, bronze, { top: lime });
  entrySconces(c, [-0.11, 0.11], L.vF, y + 0.115, 0.018);
  if (on) f.box(e, 0, y + 0.31, L.vF + 0.026, 0.4, 0.012, 0.004, WARM, { e: 2.8 });
  if (!c.boarded) flagPole(f, L.bw - 0.05, Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.22, c.lot.civCol);
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 13);
}

// Reference: Brutalist courthouses (1970s federal and county justice centres): a massive concrete box with deep-set slot windows and a cantilevered entry.
function buildCourtBrutalist(lot: Lot): void {
  const c = mkC(lot, 383);
  const { f, s, wc } = c;
  const side = sgn(lot, 21);
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#b9b5aa'), rgb('#9d998f'));
  const conc = wc(rgb('#8d8a82')), lightC = wc(rgb('#a09d95')), slot = wc(rgb('#4f5d6c')), roofDk = wc(ROOF_ZINC);
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF - 0.04, y, 0.2, conc, { top: roofDk });
  f.rbox(s, -L.bw * 0.8, L.vB + 0.05, L.bw * 0.8, L.vF + 0.02, y + 0.2, 0.2, lightC, { top: roofDk });
  const n = Math.max(5, Math.round(L.bw * 8));
  glassBays(c, 0, L.vF + 0.02, 0, 1, -L.bw * 0.8 + 0.04, L.bw * 0.8 - 0.04, y + 0.25, y + 0.34, n, 1, slot, COOL_LIT, conc, 0.16, 0.004, 3);
  glassBays(c, 0, L.vF - 0.04, 0, 1, -L.bw + 0.06, L.bw - 0.06, y + 0.05, y + 0.14, n, 1, slot, COOL_LIT, conc, 0.16, 0.004, 3);
  f.rbox(s, side * 0.1 - 0.16, L.vF - 0.04, side * 0.1 + 0.16, L.vF + 0.1, y + 0.16, 0.03, conc, { top: roofDk });
  for (const k of [-1, 1]) f.box(s, side * 0.1 + k * 0.14, y, L.vF + 0.07, 0.03, 0.16, 0.03, conc, { top: roofDk });
  squareDoor(c, side * 0.1, L.vF - 0.04, y + 0.012, 0.05, 0.1, wc(DOOR_GREY));
  grandStaircase(c, side * 0.1 - 0.14, side * 0.1 + 0.14, L.vF - 0.04, 0.06, y, conc, false);
  entrySconces(c, [side * 0.1 - 0.11, side * 0.1 + 0.11], L.vF - 0.04, y + 0.11, 0.012);
  if (c.on) c.f.face(c.e, side * 0.1, L.vF + 0.1, 0, 1, -0.13, 0.13, y + 0.168, y + 0.182, WARM, 2.7, 0.004);
  scalesOfJustice(c, -side * 0.25, y + 0.1, L.vF + 0.02, wc(rgb('#8a6d3a')));
  recessedRoofMembrane(c, -L.bw * 0.8, L.vB + 0.05, L.bw * 0.8, L.vF + 0.02, y + 0.4, 0.016, 0.014, lightC, roofDk);
  roofSkylight(c, side * 0.22, L.vM, y + 0.404, 0.14, 0.1, 0.036, lightC, slot, COOL_LIT, 0.18);
  roofPenthouse(c, -side * 0.2, L.vM, y + 0.404, 0.14, 0.1, 0.05, lightC, conc);
  if (!c.boarded) flagPole(f, -side * (L.bw - 0.06), Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.2, c.lot.civCol);
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 14);
}

// Reference: glass-atrium courthouses (Phoenix Sandra Day O'Connor, Cambridge MA's Moakley federal courthouse): stone wings around a tall glazed hall.
function buildCourtGlassAtrium(lot: Lot): void {
  const c = mkC(lot, 389);
  const { f, s, g, on, wc } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#d7d4cb'), rgb('#aaa79e'), rgb('#7fae5a'));
  const stone = wc(rgb('#d9d1bd')), steel = wc(rgb('#8d959d')), roof = wc(ROOF_ZINC);
  const aw = 0.2, H = 0.34;
  for (const k of [-1, 1]) {
    const u0 = k < 0 ? -L.bw : aw, u1 = k < 0 ? -aw : L.bw;
    f.rbox(s, u0, L.vB, u1, L.vF - 0.04, y, 0.24, stone, { top: roof });
    glassBays(c, (u0 + u1) / 2, L.vF - 0.04, 0, 1, -(u1 - u0) / 2 + 0.03, (u1 - u0) / 2 - 0.03, y + 0.04, y + 0.2, 3, 2, GLASS_BLUE, COOL_LIT, steel, 0.16, 0.004, 3);
  }
  f.rbox(s, -aw, L.vB, aw, L.vF + 0.04, y, 0.01, steel);
  glassBays(c, 0, L.vF + 0.04, 0, 1, -aw + 0.01, aw - 0.01, y + 0.02, y + H, 4, 4, GLASS_BLUE, WARM_LIT, steel, 0.14, 0.004, 2);
  f.quad(g, [-aw, y + H, L.vF + 0.04], [aw, y + H, L.vF + 0.04], [aw, y + H + 0.1, L.vM], [-aw, y + H + 0.1, L.vM], dayGlassTint(GLASS_BLUE, WARM_LIT, on, 0.14), on ? 0.12 : 0);
  f.quad(g, [aw, y + H, L.vB + 0.02], [-aw, y + H, L.vB + 0.02], [-aw, y + H + 0.1, L.vM], [aw, y + H + 0.1, L.vM], dayGlassTint(GLASS_BLUE, COOL_LIT, on, 0.14), on ? 0.12 : 0);
  f.rbox(s, -aw, L.vB + 0.02, aw, L.vF + 0.04, y + H - 0.004, 0.004, steel);
  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const tv = L.vB + 0.08 + ((L.vF - L.vB - 0.12) * i) / 3;
      f.box(c.m, 0, y + H + 0.03, tv, aw * 1.9, 0.006, 0.006, steel);
    }
  });
  clockFace(f, 0, L.vF + 0.04, 0, 1, y + H + 0.045, 0.024, on);
  squareDoor(c, 0, L.vF + 0.04, y + 0.022, 0.05, 0.12, wc(DOOR_GREY));
  grandStaircase(c, -0.15, 0.15, L.vF + 0.04, 0.055, y, stone);
  entrySconces(c, [-0.1, 0.1], L.vF + 0.04, y + 0.13, 0.012);
  scalesOfJustice(c, 0, y + 0.3, L.vF + 0.04, wc(rgb('#8a6d3a')));
  if (!c.boarded) flagPole(f, L.bw - 0.05, Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.22, c.lot.civCol);
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 15);
}

// Reference: Spanish Colonial Revival courthouses (Santa Barbara County Courthouse, 1929): white stucco, red tile roofs, an arcaded loggia and a tiled-dome tower.
function buildCourtSpanishColonial(lot: Lot): void {
  const c = mkC(lot, 397);
  const { f, s, m, activeLit, boarded, wc, seed } = c;
  const side = sgn(lot, 25);
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#d9cdb2'), rgb('#b7a98a'));
  const stucco = wc(rgb('#f3ebd8')), tile = wc(rgb('#c0623f')), trim = wc(rgb('#e3d4b0'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: stucco, trim, roof: tile, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false }, seed);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, top, 0.07, tile, { kind: 'gable', overhang: 0.02, trim, gableWall: stucco });
  const lu = [-0.28, -0.1, 0.1, 0.28].map((u) => u * side).filter((u) => Math.abs(u) < L.bw - 0.05);
  archRow(c, lu, L.vF, y + 0.012, 0.036, 0.09, trim, wc(DOOR_GREY));
  grandStaircase(c, -0.16, 0.16, L.vF, 0.055, y, trim);
  const tu = -side * (L.bw - 0.1), tv = L.vF - 0.1, tTop = top + 0.12;
  f.rbox(s, tu - 0.07, tv - 0.07, tu + 0.07, tv + 0.07, y, tTop - y, stucco, { top: trim });
  archFace(f, s, tu, tv + 0.07, 0, 1, 0, 0.026, tTop - 0.08, tTop - 0.01, wc(DOOR_GREY), 0, 0.0075);
  clockFace(f, tu, tv + 0.07, 0, 1, tTop - 0.13, 0.024, c.on);
  f.dome(s, tu, tTop, tv, 0.075, tile, 12, 4, 0.9);
  f.cyl(m, tu, tTop + 0.07, tv, 0.004, 0.05, P.gold, 4, 0.001);
  skylightDome(c, side * 0.14, L.vM, top + 0.055, 0.05, trim, GLASS_BLUE, WARM_LIT);
  entrySconces(c, [-0.14, 0.14].filter((u) => Math.abs(u - tu) > 0.1), L.vF, y + 0.088, 0.012);
  scalesOfJustice(c, 0, y + 0.17, L.vF, wc(rgb('#8a6d3a')));
  forecourt(c, L, y, 0.4);
  lotTrees(c, L, 16);
}

/* -------------------------------------------------------------------------------------------- */
/* POST OFFICES                                                                                  */
/* -------------------------------------------------------------------------------------------- */

/** Rear loading apron with mail dock platform, bumpers and vans, shared by the post offices. */
function postYard(c: CCtx, L: Layout, y: number, vans: number, body: RGB): void {
  const { f, s, hv, hu, on, boarded, wc } = c;
  if (boarded) return;
  const v = Math.max(-hv + 0.08, L.vB - 0.02);
  if (L.vB > -hv + 0.1) {
    f.rbox(s, -L.bw * 0.72, L.vB - 0.044, L.bw * 0.72, L.vB - 0.008, y, 0.018, wc(P.concrete[1]));
    f.rbox(s, -L.bw * 0.65, L.vB - 0.052, L.bw * 0.65, L.vB - 0.008, y + 0.095, 0.01, wc(IRON_GREY));
    detail(f, () => {
      for (const bu of [-L.bw * 0.45, 0, L.bw * 0.45]) f.box(s, bu, y + 0.002, L.vB - 0.048, 0.014, 0.014, 0.007, ROAD_YELLOW);
      if (on) f.box(c.e, 0, y + 0.09, L.vB - 0.03, L.bw * 0.8, 0.004, 0.01, WARM, { e: 2.75 });
    });
  }
  for (let i = 0; i < vans; i++) mailVan(c, -hu + 0.2 + i * 0.12, v, y, 1, body, rgb('#c2362a'));
}

// Reference: US federal post offices of the 1930s (WPA/Treasury Section murals, eagle over the door): a limestone block with a gilded eagle and flag.
function buildPostFederal(lot: Lot): void {
  const c = mkC(lot, 401);
  const { f, s, activeLit, boarded, wc, seed } = c;
  const L = layout(c, 0.7);
  const y = lotGround(c, L, P.paving, P.limestone[1]);
  const lime = wc(rgb('#e3d9c1')), trim = wc(rgb('#f4eedc')), roof = wc(ROOF_ZINC);
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: lime, trim, roof, bayW: 0.12, piers: true, lit: activeLit, boarded, parapet: true, clutter: false, entrance: false }, seed);
  for (const k of [-1, 1]) for (const j of [0.1, 0.2]) f.cyl(s, k * j, y, L.vF + 0.03, 0.012, 0.18, trim, 8);
  f.rbox(s, -0.26, L.vF + 0.012, 0.26, L.vF + 0.05, y + 0.18, 0.02, trim, { top: lime });
  stonePediment(c, -0.24, 0.24, L.vF + 0.012, 0.036, y + 0.2, 0.044, trim, roof);
  grandStaircase(c, -0.24, 0.24, L.vF + 0.04, 0.055, y, trim);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, trim);
  squareDoor(c, 0, L.vF, y + 0.012, 0.045, 0.11, wc(DOOR_GREY));
  eagle(c, 0, y + 0.205, L.vF + 0.02);
  clockFace(f, 0, L.vF + 0.05, 0, 1, y + 0.155, 0.02, c.on);
  entrySconces(c, [-0.14, 0.14], L.vF, y + 0.11, 0.012);
  postBox(c, -0.3, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#2f5c9a'));
  postBox(c, 0.3, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#2f5c9a'));
  if (!boarded) flagPole(f, L.bw - 0.06, Math.min(c.hv - 0.05, L.vF + 0.1), y, 0.22, c.lot.civCol);
  skylightDome(c, -L.bw * 0.45, L.vM, top + 0.004, 0.055, trim, GLASS_BLUE, WARM_LIT);
  roofPenthouse(c, 0, L.vM, top + 0.004, 0.12, 0.08, 0.05, lime, trim);
  postYard(c, L, y, 2, rgb('#f2f0ea'));
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 17);
}

// Reference: Victorian red-brick post offices with clock towers (e.g. Wellington's old GPO, Australian GPOs): polychrome brick and a corner clock tower.
function buildPostVictorian(lot: Lot): void {
  const c = mkC(lot, 409);
  const { f, s, m, activeLit, boarded, on, wc, seed } = c;
  const side = sgn(lot, 29);
  const L = layout(c, 0.7);
  const y = lotGround(c, L, P.paving, P.limestone[2]);
  const brick = wc(rgb('#a8483a')), stone = wc(rgb('#e5d6b4')), slate = wc(rgb('#3f5a7a'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: brick, trim: stone, roof: slate, bayW: 0.11, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  pitchedRoof(f, -L.bw, L.vB, L.bw, L.vF, top, 0.1, slate, { kind: 'gable', overhang: 0.014, trim: stone, gableWall: brick, dormers: 2, lit: activeLit, seed });
  const tu = side * (L.bw - 0.1), tv = L.vF - 0.1, tTop = top + 0.2;
  f.rbox(s, tu - 0.08, tv - 0.08, tu + 0.08, tv + 0.08, y, tTop - y, brick, { top: stone });
  f.rbox(s, tu - 0.09, tv - 0.09, tu + 0.09, tv + 0.09, tTop - 0.012, 0.016, stone);
  f.hip(s, tu, tTop + 0.004, tv, 0.18, 0.18, 0.15, slate);
  f.cyl(m, tu, tTop + 0.154, tv, 0.004, 0.05, P.gold, 4, 0.001);
  clockFace(f, tu, tv + 0.08, 0, 1, tTop - 0.06, 0.032, on);
  clockFace(f, tu + side * 0.08, tv, side, 0, tTop - 0.06, 0.032, on);
  archRow(c, [-side * 0.1, -side * 0.28].filter((u) => Math.abs(u) < L.bw - 0.06), L.vF, y + 0.012, 0.036, 0.085, stone, wc(DOOR_GREY));
  grandStaircase(c, -side * 0.19 - 0.13, -side * 0.19 + 0.13, L.vF, 0.05, y, stone);
  cornerQuoins(c, -L.bw, L.vB, L.bw, L.vF, y + 0.036, top - 0.02, stone);
  roofVentilator(c, -side * 0.14, L.vM, top + 0.095, stone, slate);
  entrySconces(c, [-side * 0.18, -side * 0.02], L.vF, y + 0.088, 0.012);
  postBox(c, -side * 0.34, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#c2362a'));
  postBox(c, -side * 0.2, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#c2362a'));
  postYard(c, L, y, 2, rgb('#d9423a'));
  forecourt(c, L, y, 0.4);
  lotTrees(c, L, 18);
}

// Reference: Beaux-Arts central post offices (James A. Farley Building, New York; Union Station-era mail halls): a colonnade across a long limestone front.
function buildPostBeauxArts(lot: Lot): void {
  const c = mkC(lot, 419);
  const { f, s, activeLit, boarded, wc, seed } = c;
  const L = layout(c, 0.75);
  const y = lotGround(c, L, rgb('#d7d1c3'), P.limestone[1]);
  const lime = wc(rgb('#e6dec8')), trim = wc(rgb('#f8f3e4')), slate = wc(rgb('#455a70'));
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: lime, trim, roof: slate, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false }, seed);
  const mt = mansard(f, -L.bw, L.vB, L.bw, L.vF, top, 0.08, slate, activeLit, seed);
  const n = Math.max(6, Math.round(L.bw * 12));
  for (let i = 0; i < n; i++) f.cyl(s, -L.bw + 0.07 + ((2 * L.bw - 0.14) * i) / (n - 1), y, L.vF + 0.034, 0.011, 0.19, trim, 8);
  f.rbox(s, -L.bw + 0.04, L.vF + 0.012, L.bw - 0.04, L.vF + 0.056, y + 0.19, 0.022, trim, { top: lime });
  squareDoor(c, 0, L.vF, y + 0.012, 0.045, 0.11, wc(DOOR_GREY));
  grandStaircase(c, -0.26, 0.26, L.vF + 0.05, 0.055, y, trim);
  stonePediment(c, -0.24, 0.24, L.vF + 0.012, 0.044, y + 0.212, 0.048, trim, slate);
  clockFace(f, 0, L.vF + 0.072, 0, 1, y + 0.258, 0.026, c.on);
  skylightDome(c, 0, L.vM, mt + 0.002, 0.08, trim, GLASS_BLUE, WARM_LIT);
  entrySconces(c, [-0.14, 0.14], L.vF, y + 0.11, 0.014);
  void mt;
  for (const k of [-1, 1]) postBox(c, k * 0.3, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#2f5c9a'));
  postYard(c, L, y, 3, rgb('#f2f0ea'));
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 19);
}

// Reference: Art Deco post offices with WPA murals (1930s): a cream block with bronze fins and a coloured mural panel over the entrance.
function buildPostArtDeco(lot: Lot): void {
  const c = mkC(lot, 421);
  const { f, s, m, e, activeLit, boarded, on, wc, seed } = c;
  const L = layout(c, 0.7);
  const y = lotGround(c, L, rgb('#d3ccbb'), P.limestone[2]);
  const cream = wc(rgb('#eadfc4')), bronze = wc(rgb('#9a7a4a')), top2 = wc(ROOF_ZINC);
  const top = kitBlock(c, f, -L.bw, L.vB, L.bw, L.vF, y, 2, { wall: cream, trim: bronze, roof: top2, bayW: 0.12, piers: true, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, bands: false, office: true }, seed);
  recessedRoofMembrane(c, -L.bw, L.vB, L.bw, L.vF, top, 0.02, 0.016, cream, wc(ROOF_ZINC));
  f.rbox(s, -L.bw * 0.45, L.vM - 0.12, L.bw * 0.45, L.vM + 0.12, top + 0.0, 0.06, cream, { top: bronze });
  const mur = [rgb('#3f7fb0'), rgb('#c2503a'), rgb('#e0b040'), rgb('#4f9a62')];
  for (let i = 0; i < 4; i++) f.face(s, -0.12 + i * 0.06 + 0.03, L.vF, 0, 1, -0.028, 0.028, y + 0.13, y + 0.2, wc(mur[i]), 0, 0.0095);
  f.rbox(s, -0.135, L.vF + 0.0, 0.135, L.vF + 0.01, y + 0.2, 0.012, bronze);
  squareDoor(c, 0, L.vF, y + 0.012, 0.045, 0.1, bronze);
  grandStaircase(c, -0.14, 0.14, L.vF, 0.055, y, cream);
  clockFace(f, 0, L.vF + 0.014, 0, 1, y + 0.246, 0.022, on);
  roofSkylight(c, 0, L.vM, top + 0.06, 0.16, 0.1, 0.03, bronze, GLASS_BLUE, WARM_LIT, 0.2);
  entrySconces(c, [-0.1, 0.1], L.vF, y + 0.088, 0.014);
  for (const k of [-1, 1]) f.box(m, k * 0.168, y, L.vF + 0.012, 0.012, 0.19, 0.012, bronze);
  if (on) f.box(e, 0, y + 0.214, L.vF + 0.012, 0.2, 0.01, 0.004, WARM, { e: 2.8 });
  for (const k of [-1, 1]) postBox(c, k * 0.3, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#2f5c9a'));
  postYard(c, L, y, 2, rgb('#f2f0ea'));
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 20);
}

// Reference: Streamline Moderne sorting offices (1930s-40s): a rounded corner drum, ribbon windows and a van bay.
function buildPostStreamline(lot: Lot): void {
  const c = mkC(lot, 431);
  const { f, s, g, on, wc } = c;
  const side = sgn(lot, 31);
  const L = layout(c, 0.7);
  const y = lotGround(c, L, rgb('#cfcabd'), rgb('#a8a396'));
  const cream = wc(rgb('#f0e8d2')), red = wc(rgb('#c2362a')), tar = wc(rgb('#4f7396'));
  const h = 0.16;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, h, cream, { top: tar });
  glassBays(c, 0, L.vF, 0, 1, -L.bw + 0.2, L.bw - 0.05, y + 0.04, y + 0.12, 5, 1, GLASS_TEAL_C, COOL_LIT, cream, 0.2);
  const dr = Math.min(0.17, (L.vF - L.vB) / 2 - 0.02), du = side * (L.bw - dr - 0.01);
  f.cyl(s, du, y, L.vM, dr, h + 0.07, cream, 18, dr, tar);
  f.cyl(g, du, y + 0.05, L.vM, dr + 0.004, 0.07, dayGlassTint(GLASS_TEAL_C, COOL_LIT, on, 0.14), 18, dr + 0.004, undefined, on ? 0.2 : 0);
  f.cyl(s, du, y + h + 0.07, L.vM, dr + 0.01, 0.012, red, 18);
  f.cyl(s, du, y + h + 0.082, L.vM, dr * 0.66, 0.07, cream, 18, dr * 0.66, red);
  f.cyl(s, du, y + h + 0.152, L.vM, dr * 0.3, 0.03, red, 12);
  f.rbox(s, -L.bw - 0.004, L.vB - 0.004, L.bw + 0.004, L.vF + 0.006, y + h - 0.02, 0.014, red);
  const bay0 = -side * (L.bw - 0.3);
  f.rbox(s, bay0 - 0.1, L.vF - 0.0, bay0 + 0.1, L.vF + 0.07, y + 0.14, 0.012, cream, { top: red });
  squareDoor(c, -side * 0.0, L.vF, y + 0.012, 0.04, 0.09, wc(DOOR_GREY));
  grandStaircase(c, -0.11, 0.11, L.vF, 0.05, y, cream);
  clockFace(f, du, L.vM + dr, 0, 1, y + h + 0.045, 0.022, on);
  skylightDome(c, du, L.vM, y + h + 0.182, dr * 0.28, red, GLASS_TEAL_C, COOL_LIT);
  entrySconces(c, [-0.08, 0.08], L.vF, y + 0.095, 0.012);
  mailVan(c, bay0, Math.min(c.hv - 0.06, L.vF + 0.05), y, 1, rgb('#f2f0ea'), rgb('#c2362a'));
  postBox(c, side * 0.0 + 0.15, Math.min(c.hv - 0.05, L.vF + 0.1), y, rgb('#c2362a'));
  postYard(c, L, y, 2, rgb('#f2f0ea'));
  forecourt(c, L, y, 0.4);
  lotTrees(c, L, 21);
}

// Reference: Brutalist mail sorting centres (1960s-70s): stacked concrete blocks with a row of truck docks.
function buildPostBrutalist(lot: Lot): void {
  const c = mkC(lot, 433);
  const { f, s, wc } = c;
  const L = layout(c, 0.8);
  const y = lotGround(c, L, rgb('#b6b2a8'), rgb('#9a968c'));
  const conc = wc(rgb('#8d8a82')), lightC = wc(rgb('#a09d95')), slot = wc(rgb('#4f5d6c')), red = wc(rgb('#c2362a')), roofDk = wc(ROOF_ZINC);
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF - 0.08, y, 0.2, conc, { top: roofDk });
  f.rbox(s, -L.bw * 0.6, L.vB + 0.06, L.bw * 0.35, L.vF - 0.2, y + 0.2, 0.14, lightC, { top: roofDk });
  glassBays(c, 0, L.vF - 0.2, 0, 1, -L.bw * 0.6 + 0.03, L.bw * 0.35 - 0.03, y + 0.24, y + 0.31, 4, 1, slot, COOL_LIT, conc, 0.16, 0.004, 3);
  const dock = 4;
  for (let i = 0; i < dock; i++) {
    const du = -L.bw + 0.14 + ((2 * L.bw - 0.28) * i) / (dock - 1);
    f.face(s, du, L.vF - 0.08, 0, 1, -0.04, 0.04, y + 0.01, y + 0.1, wc(rgb('#6a7280')), 0, 0.0075);
    f.face(s, du, L.vF - 0.08, 0, 1, -0.046, 0.046, y + 0.1, y + 0.108, red, 0, 0.0095);
    if (c.on) f.face(c.e, du, L.vF - 0.08, 0, 1, -0.03, 0.03, y + 0.066, y + 0.092, WARM, 2.6, 0.012);
    detail(f, () => {
      for (const sgnB of [-1, 1]) f.box(s, du + sgnB * 0.044, y + 0.014, L.vF - 0.072, 0.008, 0.04, 0.01, wc(IRON_GREY));
    });
  }
  f.rbox(s, -L.bw, L.vF - 0.08, L.bw, L.vF - 0.02, y + 0.12, 0.014, lightC, { top: roofDk });
  mailVan(c, -L.bw + 0.14, Math.min(c.hv - 0.05, L.vF + 0.0), y, 1, rgb('#f2f0ea'), rgb('#c2362a'));
  mailVan(c, L.bw - 0.14, Math.min(c.hv - 0.05, L.vF + 0.0), y, -1, rgb('#f2f0ea'), rgb('#c2362a'));
  squareDoor(c, 0, L.vF - 0.08, y + 0.14, 0.04, 0.05, wc(DOOR_GREY));
  recessedRoofMembrane(c, -L.bw, L.vB, L.bw, L.vF - 0.08, y + 0.2, 0.016, 0.014, conc, roofDk);
  roofSkylight(c, -L.bw * 0.35, L.vM, y + 0.34, 0.14, 0.09, 0.034, lightC, slot, COOL_LIT, 0.18);
  roofPenthouse(c, L.bw * 0.1, L.vM, y + 0.34, 0.1, 0.07, 0.05, lightC, conc);
  forecourt(c, L, y, 0.42, true);
  lotTrees(c, L, 22);
}

// Reference: rural US/Canadian timber post offices (general-store style): clapboard walls, a gabled roof and a covered front porch with mailboxes.
function buildPostRuralTimber(lot: Lot): void {
  const c = mkC(lot, 439);
  const { f, s, m, boarded, wc, seed } = c;
  const side = sgn(lot, 35);
  const hw = Math.min(c.hu - 0.12, 0.34);
  const L = { ...layout(c, 0.5), bw: hw };
  const y = lotGround(c, L, rgb('#c9b898'), rgb('#a89878'), rgb('#78a455'));
  const board = wc(rgb('#e8e0cc')), green = wc(rgb('#4f7a52')), roof = wc(rgb('#8c6a52')), wood = wc(rgb('#8a6244'));
  const top = kitBlock(c, f, -hw, L.vB, hw, L.vF, y, 1, { wall: board, trim: wood, roof, bayW: 0.1, lit: c.activeLit, boarded, parapet: false, clutter: false, entrance: false, cornice: false, bands: false }, seed);
  pitchedRoof(f, -hw, L.vB, hw, L.vF, top, 0.1, roof, { kind: 'gable', ridgeU: false, overhang: 0.02, trim: wood, gableWall: board, chimney: { u: -side * hw * 0.5, col: rgb('#a05a44'), h: 0.14 } });
  detail(f, () => {
    for (let i = 1; i < 6; i++) f.face(s, 0, L.vF, 0, 1, -hw, hw, y + 0.016 * i, y + 0.016 * i + 0.003, shade(board, 0.82), 0, 0.0085);
  });
  f.rbox(s, -hw - 0.01, L.vF, hw + 0.01, L.vF + 0.1, y, 0.014, wood, { top: wc(rgb('#b08a64')) });
  for (const k of [-1, 1]) f.box(s, k * (hw - 0.01), y + 0.014, L.vF + 0.09, 0.014, 0.1, 0.014, wood);
  f.rbox(s, -hw - 0.02, L.vF, hw + 0.02, L.vF + 0.11, y + 0.114, 0.01, green, { top: roof });
  grandStaircase(c, -0.09, 0.09, L.vF + 0.1, 0.048, y, wood, false);
  detail(f, () => {
    for (const [ra, rb] of [[-hw, -0.09], [0.09, hw]] as Array<[number, number]>) {
      if (rb > ra + 0.04) f.rbox(s, ra, L.vF + 0.092, rb, L.vF + 0.1, y + 0.046, 0.008, wood);
    }
  });
  entrySconces(c, [-0.08, 0.08], L.vF, y + 0.092, 0.012);
  roofVentilator(c, side * hw * 0.35, L.vM, top + 0.095, board, green);
  squareDoor(c, 0, L.vF, y + 0.026, 0.035, 0.07, green);
  f.box(s, side * 0.18, y + 0.014, L.vF + 0.06, 0.07, 0.03, 0.026, green, { top: wood });
  for (let i = 0; i < 4; i++) f.box(m, side * 0.15 + i * 0.016, y + 0.044, L.vF + 0.06, 0.01, 0.014, 0.012, rgb('#c9ced4'));
  postBox(c, -side * 0.22, Math.min(c.hv - 0.05, L.vF + 0.17), y, rgb('#2f5c9a'));
  postYard(c, L, y, 1, rgb('#f2f0ea'));
  forecourt(c, L, y, Math.min(c.hu - 0.08, 0.32));
  lotTrees(c, L, 23);
}

// Reference: modern glass post-and-parcel hubs (Royal Mail / USPS retail-plus-locker depots): a glazed retail front, parcel lockers and a canopy over the van bay.
function buildPostGlassHub(lot: Lot): void {
  const c = mkC(lot, 443);
  const { f, s, m, e, on, wc } = c;
  const L = layout(c, 0.7);
  const y = lotGround(c, L, rgb('#d3d1ca'), rgb('#a9a79f'));
  const white = wc(rgb('#eeece6')), red = wc(rgb('#c2362a')), steel = wc(rgb('#8f979f'));
  const h = 0.22;
  f.rbox(s, -L.bw, L.vB, L.bw, L.vF, y, h, white, { top: ROOF_ZINC });
  glassBays(c, 0, L.vF, 0, 1, -L.bw * 0.6, L.bw * 0.6, y + 0.03, y + 0.17, 5, 2, GLASS_BLUE, COOL_LIT, steel, 0.2);
  f.box(on ? e : s, 0, y + h - 0.034, L.vF + 0.01, L.bw * 1.2, 0.028, 0.012, red, { e: on ? 3.35 : 0 });
  recessedRoofMembrane(c, -L.bw, L.vB, L.bw, L.vF, y + h, 0.014, 0.014, red, ROOF_ZINC);
  roofSkylight(c, 0, L.vM, y + h + 0.004, 0.3, 0.12, 0.034, white, GLASS_BLUE, COOL_LIT, 0.2);
  f.rbox(s, -0.15, L.vF + 0.002, 0.15, L.vF + 0.07, y + 0.18, 0.012, white, { top: red });
  for (const k of [-1, 1]) f.box(m, k * 0.14, y, L.vF + 0.06, 0.008, 0.18, 0.008, steel);
  detail(f, () => {
    for (let i = 0; i < 4; i++) f.box(m, -0.12 + i * 0.08, y + 0.176, L.vF + 0.036, 0.006, 0.006, 0.066, steel);
  });
  squareDoor(c, 0, L.vF, y + 0.012, 0.05, 0.1, wc(DOOR_GREY));
  grandStaircase(c, -0.12, 0.12, L.vF, 0.045, y, white, false);
  entrySconces(c, [-0.09, 0.09], L.vF, y + 0.115, 0.012);
  if (!c.boarded) bikeRack(c, 0.22, Math.min(c.hv - 0.05, L.vF + 0.11), y);
  f.box(s, -L.bw + 0.12, y, L.vF + 0.06, 0.12, 0.06, 0.03, white, { top: red });
  if (on) f.box(e, -L.bw + 0.12, y + 0.04, L.vF + 0.0755, 0.03, 0.016, 0.003, rgb('#7fe3ff'), { e: 3.35 });
  mailVan(c, L.bw - 0.12, Math.min(c.hv - 0.05, L.vF + 0.06), y, -1, rgb('#f2f0ea'), rgb('#c2362a'));
  postYard(c, L, y, 2, rgb('#f2f0ea'));
  forecourt(c, L, y, 0.4, true);
  lotTrees(c, L, 24);
}

/* -------------------------------------------------------------------------------------------- */
/* CATALOG                                                                                       */
/* -------------------------------------------------------------------------------------------- */
export const CIVIC_CULTURE_TRANSIT_CATALOG: readonly CivicStyleEntry[] = [
  { id: 'train_romanesque_terminus', label: 'Romanesque Terminus Station', style: 'Romanesque Revival', fn: buildTrainRomanesque, structure: 'train_station', minEra: 2 },
  { id: 'train_gothic_revival_shed', label: 'Gothic Revival Clock-Tower Terminus', style: 'Victorian Gothic Revival', fn: buildTrainGothicRevival, structure: 'train_station', minEra: 2 },
  { id: 'train_italianate_halt', label: 'Italianate Villa-Style Halt', style: 'Italianate', fn: buildTrainItalianate, structure: 'train_station', minEra: 2 },
  { id: 'train_tudor_halt', label: 'Tudor Half-Timbered Country Halt', style: 'Tudor Revival', fn: buildTrainTudor, structure: 'train_station', minEra: 2 },
  { id: 'train_neo_mudejar', label: 'Neo-Mudejar Brick Station', style: 'Neo-Mudejar', fn: buildTrainNeoMudejar, structure: 'train_station', minEra: 3 },
  { id: 'train_japanese_tiled', label: 'Japanese Tiled-Roof Station', style: 'Japanese Traditional', fn: buildTrainJapanese, structure: 'train_station', minEra: 3 },
  { id: 'train_stalinist_hall', label: 'Stalinist Tower Station Hall', style: 'Stalinist Classicism', fn: buildTrainStalinist, structure: 'train_station', minEra: 4 },
  { id: 'train_bauhaus_functional', label: 'Bauhaus Functional Station', style: 'Neue Sachlichkeit', fn: buildTrainBauhaus, structure: 'train_station', minEra: 3 },
  { id: 'train_streamline_international', label: 'Streamline International Station', style: 'Streamline Moderne', fn: buildTrainStreamline, structure: 'train_station', minEra: 4 },
  { id: 'train_brutalist_interchange', label: 'Brutalist Interchange Station', style: 'Brutalist', fn: buildTrainBrutalist, structure: 'train_station', minEra: 5 },
  { id: 'train_high_speed_wave', label: 'High-Speed Rail Wave-Roof Terminal', style: 'Contemporary High-Speed', fn: buildTrainHighSpeed, structure: 'train_station', minEra: 5 },
  { id: 'library_carnegie_temple', label: 'Carnegie Temple-Front Library', style: 'Neoclassical Carnegie', fn: buildLibCarnegie, structure: 'library', minEra: 1 },
  { id: 'library_gothic_collegiate', label: 'Gothic Collegiate Library', style: 'Collegiate Gothic', fn: buildLibGothic, structure: 'library', minEra: 1 },
  { id: 'library_domed_reading_room', label: 'Domed Reading Room Library', style: 'Neoclassical Rotunda', fn: buildLibDomed, structure: 'library', minEra: 3 },
  { id: 'library_art_deco', label: 'Art Deco Public Library', style: 'Art Deco', fn: buildLibArtDeco, structure: 'library', minEra: 3 },
  { id: 'library_brutalist', label: 'Brutalist Cantilever Library', style: 'Brutalist', fn: buildLibBrutalist, structure: 'library', minEra: 4 },
  { id: 'library_timber_green_roof', label: 'Timber and Green-Roof Library', style: 'Contemporary Timber', fn: buildLibTimber, structure: 'library', minEra: 4 },
  { id: 'library_glass_cube', label: 'Glass Cube Library', style: 'Contemporary Glass', fn: buildLibGlassCube, structure: 'library', minEra: 5 },
  { id: 'library_scandinavian_wavy', label: 'Scandinavian Wave-Roof Library', style: 'Nordic Contemporary', fn: buildLibWavy, structure: 'library', minEra: 5 },
  { id: 'court_greek_revival', label: 'Greek Revival Courthouse', style: 'Greek Revival', fn: buildCourtGreekRevival, structure: 'courthouse', minEra: 2 },
  { id: 'court_romanesque_county', label: 'Romanesque County Courthouse', style: 'Richardsonian Romanesque', fn: buildCourtRomanesque, structure: 'courthouse', minEra: 2 },
  { id: 'court_second_empire', label: 'Second Empire Courthouse', style: 'Second Empire', fn: buildCourtSecondEmpire, structure: 'courthouse', minEra: 3 },
  { id: 'court_beaux_arts_dome', label: 'Beaux-Arts Palace of Justice', style: 'Beaux-Arts', fn: buildCourtBeauxArts, structure: 'courthouse', minEra: 3 },
  { id: 'court_art_deco', label: 'Art Deco Courthouse', style: 'Art Deco', fn: buildCourtArtDeco, structure: 'courthouse', minEra: 3 },
  { id: 'court_spanish_colonial', label: 'Spanish Colonial Courthouse', style: 'Spanish Colonial Revival', fn: buildCourtSpanishColonial, structure: 'courthouse', minEra: 3 },
  { id: 'court_brutalist', label: 'Brutalist Courthouse', style: 'Brutalist', fn: buildCourtBrutalist, structure: 'courthouse', minEra: 4 },
  { id: 'court_glass_atrium', label: 'Glass-Atrium Courthouse', style: 'Contemporary Glass', fn: buildCourtGlassAtrium, structure: 'courthouse', minEra: 5 },
  { id: 'post_federal_eagle', label: 'Federal Post Office with Eagle', style: 'Federal Classical', fn: buildPostFederal, structure: 'post_office', minEra: 2 },
  { id: 'post_victorian_clock', label: 'Victorian Brick Post Office with Clock Tower', style: 'Victorian', fn: buildPostVictorian, structure: 'post_office', minEra: 2 },
  { id: 'post_beaux_arts_central', label: 'Beaux-Arts Central Post Office', style: 'Beaux-Arts', fn: buildPostBeauxArts, structure: 'post_office', minEra: 3 },
  { id: 'post_art_deco_mural', label: 'Art Deco Post Office with Murals', style: 'Art Deco', fn: buildPostArtDeco, structure: 'post_office', minEra: 3 },
  { id: 'post_rural_timber', label: 'Rural Timber Post Office with Porch', style: 'Rural Vernacular', fn: buildPostRuralTimber, structure: 'post_office', minEra: 3 },
  { id: 'post_streamline_sorting', label: 'Streamline Sorting Office', style: 'Streamline Moderne', fn: buildPostStreamline, structure: 'post_office', minEra: 4 },
  { id: 'post_brutalist_sorting', label: 'Brutalist Sorting Centre', style: 'Brutalist', fn: buildPostBrutalist, structure: 'post_office', minEra: 5 },
  { id: 'post_glass_parcel_hub', label: 'Glass Post-and-Parcel Hub', style: 'Contemporary Glass', fn: buildPostGlassHub, structure: 'post_office', minEra: 5 },
];
