/**
 * Commercial Architecture Expansion Catalog (30 distinct 3D commercial buildings).
 *
 * Covers food, hospitality & street retail (13), department stores, showrooms & banks (8),
 * and corporate campuses, tech hubs, data centers & offices (9) across all 14 zoned
 * commercial structure types.
 *
 * Art-direction & renderer invariants (Art Director audited):
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`).
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`), clean across 1x1..4x4 lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`); distinct Y stacking >= 0.004; `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`).
 *   - Sleek daytime glass in `f.b.g` via `dayGlassTint(base, WARM_LIT|COOL_LIT, on, 0.15)` with exact
 *     `0.14–0.225` office/commercial schedule (`office: true`); opaque roof caps on all glazed volumes.
 *   - Dark iron/slate/steel lifted >= #464e58; 5th-facade rooftops articulated with parapets, skylights & HVAC.
 *   - Fine props wrapped in `detail()`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  barrelRibU,
  bench,
  car,
  chimneyStack,
  clockFace,
  cornice,
  detail,
  domeOnDrum,
  emitFrontageProp,
  fence,
  flagPole,
  fountain,
  hash01,
  hvac,
  lampPost,
  mansard,
  mooringBollard,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  portico,
  shopfrontUnits,
  stripedAwning,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  type Lot,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { paint, panes, planterBox, signBoard, stripes } from './civicKit.ts';
import { dayGlassTint, emitStrut, COOL_LIT, WARM_LIT } from './world/shared.ts';
import type { ComIndVariantEntry } from './commercialIndustrialVariants.ts';
import { COMMERCIAL_EXPANSION_2_VARIANTS } from './commercialExpansion2.ts';
import { dressed } from './realWorld/wallDressing.ts';

interface CCtx {
  lot: Lot;
  f: Lot['f'];
  hu: number;
  hv: number;
  boarded: boolean;
  activeLit: number;
  wc: (c: RGB) => RGB;
  seed: number;
  rr: (k: number) => number;
}

const Y0 = 0.008;
const WARM_SIGN = rgb('#ffdfa0');
const COOL_LED = rgb('#b4e6ff');
const OFFICE_GLASS = rgb('#4f7c94');

function mkCtx(lot: Lot, prime: number): CCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 43;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 23, k * 29 + 11, 551),
  };
}

/** Steady backlit architectural fascia sign bar (never flickers; self-colored >= 3.0 for cool LEDs). */
function fasciaSign(
  f: Lot['f'],
  u0: number,
  u1: number,
  vEdge: number,
  y: number,
  h: number,
  col: RGB,
  lit: number,
  emissive = 2.9
): void {
  if (lit > 0) {
    f.rbox(f.b.e, u0, vEdge + 0.004, u1, vEdge + 0.018, y, h, col, { e: emissive });
  } else {
    f.rbox(f.b.s, u0, vEdge + 0.004, u1, vEdge + 0.018, y, h, shade(col, 0.58));
  }
}

/** Night-lit pitched glass skylight roof (since Frame.prismU emits e=0) with crisp metal ridge cap. */
function litSkylightPrismU(
  f: Lot['f'],
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  y: number,
  rise: number,
  glassCol: RGB,
  frameCol: RGB,
  e: number
): void {
  const vm = (v0 + v1) * 0.5;
  const ry = y + rise;
  f.quad(f.b.g, [u0, y, v1], [u1, y, v1], [u1, ry, vm], [u0, ry, vm], glassCol, e);
  f.quad(f.b.g, [u1, y, v0], [u0, y, v0], [u0, ry, vm], [u1, ry, vm], shade(glassCol, 0.92), e);
  f.tri(f.b.g, [u0, y, v0], [u0, y, v1], [u0, ry, vm], shade(glassCol, 0.9), e);
  f.tri(f.b.g, [u1, y, v1], [u1, y, v0], [u1, ry, vm], shade(glassCol, 0.9), e);
  f.rbox(f.b.m, u0 - 0.004, vm - 0.008, u1 + 0.004, vm + 0.008, ry - 0.004, 0.012, frameCol);
}

// ============================================================================
// FOOD, HOSPITALITY & STREET RETAIL (12)
// ============================================================================

/** 1. Glass Conservatory Bakery: arched iron-and-glass sunroom café attached to warm brick bakehouse & oven flue. */
export function buildGlassConservatoryBakery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 251);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bda8')), 0, Y0);
  const brick = wc(rgb('#ad5c42'));
  const iron = wc(rgb('#46605b'));
  const glass = dayGlassTint(wc(rgb('#6b9eac')), WARM_LIT, activeLit > 0, 0.15);

  // Rear 2-story warm brick bakehouse
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, vMid = -hv * 0.04;
  const topY = windowedBlock(f, u0, v0, u1, vMid, Y0, 2, {
    wall: brick, trim: wc(rgb('#efe6d4')), roof: wc(rgb('#5f9183')), lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, vMid, topY, 0.085, wc(rgb('#5f9183')), { kind: 'hip', overhang: 0.018, trim: wc(rgb('#efe6d4')) });
  chimneyStack(f, u1 - 0.14, (v0 + vMid) * 0.5, topY + 0.04, 0.12, brick, 0.032, !boarded && activeLit > 0);

  // Front arched glass conservatory sunroom with iron vault ribs, vertical mullions & ridge bar
  const cv0 = vMid + 0.004, cv1 = hv * 0.56;
  const ch = FLOOR_H * 1.1;
  const barrelY = Y0 + 0.028 + ch + 0.002;
  f.rbox(f.b.s, u0 + 0.04, cv0, u1 - 0.04, cv1, Y0, 0.026, iron);
  f.rbox(f.b.g, u0 + 0.05, cv0 + 0.01, u1 - 0.05, cv1 - 0.01, Y0 + 0.028, ch, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.barrelU(f.b.g, u0 + 0.05, u1 - 0.05, cv0 + 0.01, cv1 - 0.01, barrelY, 0.068, glass, 8, activeLit > 0 ? 0.19 : 0, iron);
  // 4 wrought-iron conservatory arch ribs + crest ridge bar + front glazing mullions
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.075 + i * ((u1 - u0 - 0.15) / 3);
    barrelRibU(f, f.b.m, ru - 0.006, ru + 0.006, cv0 + 0.01, cv1 - 0.01, barrelY, 0.068, iron, 8, 0.007, -0.002);
    f.rbox(f.b.m, ru - 0.005, cv1 - 0.008, ru + 0.005, cv1, Y0 + 0.028, ch, iron);
  }
  f.rbox(f.b.m, u0 + 0.048, (cv0 + cv1) * 0.5 - 0.008, u1 - 0.048, (cv0 + cv1) * 0.5 + 0.008, barrelY + 0.066, 0.012, iron);
  fasciaSign(f, -hu * 0.36, hu * 0.36, cv1, Y0 + ch + 0.008, 0.024, WARM_SIGN, activeLit);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.44, hv * 0.76, Y0, 'cafe', iron);
      emitFrontageProp(f, hu * 0.44, hv * 0.76, Y0, 'cafe', iron);
      emitFrontageProp(f, -hu * 0.18, hv * 0.64, Y0, 'planter', brick);
      emitFrontageProp(f, hu * 0.18, hv * 0.64, Y0, 'planter', brick);
      lampPost(f, -hu * 0.74, hv - 0.06, Y0, 0.085, activeLit > 0);
    }
  });
}

/** 2. Lantern Noodle & Ramen House: timber-screened 2-story eatery with warm lantern eaves & noren curtain. */
export function buildRooftopRamenHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 257);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787570')), 0, Y0);
  const timber = wc(rgb('#8a5636'));
  const cream = wc(rgb('#ece3d0'));
  const tile = wc(rgb('#3f7378'));
  const noren = wc(rgb('#b8382c'));

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.74, v1 = hv * 0.46;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: cream, trim: timber, roof: tile, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.095, tile, { kind: 'hip', overhang: 0.036, trim: cream });
  // Timber ridge steam-vent cowl perched cleanly above hip peak
  f.rbox(f.b.s, -hu * 0.2, (v0 + v1) * 0.5 - 0.035, hu * 0.2, (v0 + v1) * 0.5 + 0.035, topY + 0.092, 0.034, timber, { top: tile });
  // Lower projecting awning eaves + red noren entry curtain
  f.rbox(f.b.s, u0 - 0.02, v1 + 0.004, u1 + 0.02, v1 + 0.11, Y0 + FLOOR_H * 0.96, 0.016, tile);
  f.rbox(f.b.s, -hu * 0.34, v1 + 0.08, hu * 0.34, v1 + 0.098, Y0 + FLOOR_H * 0.62, 0.032, noren);
  // Warm red-amber paper lanterns hanging beneath eaves (outside detail for night read)
  for (const lu of [-hu * 0.56, 0, hu * 0.56]) {
    if (activeLit > 0) {
      f.cyl(f.b.e, lu, Y0 + FLOOR_H * 0.64, v1 + 0.09, 0.022, 0.032, rgb('#ff9452'), 6, 0.022, undefined, 2.85);
    } else {
      f.cyl(f.b.s, lu, Y0 + FLOOR_H * 0.64, v1 + 0.09, 0.022, 0.032, wc(rgb('#8c4034')), 6);
    }
  }

  detail(f, () => {
    if (!boarded) {
      bench(f, -hu * 0.45, hv * 0.76, true, Y0);
      lampPost(f, hu * 0.68, hv * 0.76, Y0, 0.085, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.13, 0.13, Y0 + FLOOR_H * 0.62, Y0 + FLOOR_H * 0.94, noren, cream, 3, 0.017);
  planterBox(f, -hu * 0.74, hv * 0.72, Y0, 0.1, 0.07, timber);
}

/** 3. Timber Truss Farmers Market: soaring exposed-timber monitor roof over vibrant produce stalls & clock gable. */
export function buildCoveredFarmersPavilion(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, rr } = mkCtx(lot, 263);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b0a0')), 0, Y0);
  const timber = wc(rgb('#7e5636'));
  const roof = wc(rgb('#4d6e54'));
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.66;
  const colH = FLOOR_H * 1.35;

  // Exposed heavy timber perimeter posts
  for (const pu of [u0 + 0.04, 0, u1 - 0.04]) {
    for (const pv of [v0 + 0.04, (v0 + v1) * 0.5, v1 - 0.04]) {
      f.box(f.b.s, pu, Y0, pv, 0.026, colH, 0.026, timber);
    }
  }
  // Main gabled roof + elevated reflective clerestory monitor + gable clock face
  const monGlass = dayGlassTint(wc(rgb('#6b96a8')), WARM_LIT, activeLit > 0, 0.15);
  f.prismU(f.b.s, u0 - 0.02, u1 + 0.02, v0 - 0.02, v1 + 0.02, Y0 + colH + 0.002, 0.11, roof, timber);
  const monY = Y0 + colH + 0.105;
  f.rbox(f.b.g, u0 * 0.72, -hv * 0.2, u1 * 0.72, hv * 0.16, monY, 0.046, monGlass, { e: activeLit > 0 ? 0.21 : 0 });
  f.prismU(f.b.s, u0 * 0.76, u1 * 0.76, -hv * 0.24, hv * 0.2, monY + 0.048, 0.042, shade(roof, 0.92), timber);
  clockFace(f, 0, v1 + 0.024, 0, 1, Y0 + colH + 0.052, 0.032, activeLit > 0);

  // Produce stalls & colorful bins under the pavilion
  const binCols = [rgb('#cf4a38'), rgb('#e6be3c'), rgb('#5c963c'), rgb('#df7c2c')];
  for (let i = 0; i < 4; i++) {
    const bu = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 3);
    f.rbox(f.b.s, bu - 0.065, -hv * 0.34, bu + 0.065, hv * 0.24, Y0, 0.046, wc(rgb('#a47a4c')));
    f.rbox(f.b.s, bu - 0.055, -hv * 0.28, bu + 0.055, hv * 0.18, Y0 + 0.048, 0.022, wc(pick(binCols, rr(i + 1))));
  }

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv - 0.06, Y0, 0.085, activeLit > 0);
      lampPost(f, hu * 0.74, hv - 0.06, Y0, 0.085, activeLit > 0);
    }
  });
}

/** 4. Heritage Corner Bookshop & Café: emerald bay-window shopfront, striped awning, upper reading loft & dormer. */
export function buildCornerBookshopCafe(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 269);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b2a6')), 0, Y0);
  const emerald = wc(rgb('#3f8268'));
  const brick = wc(rgb('#a85842'));
  const cream = wc(rgb('#f2ead8'));
  const slate = wc(rgb('#a4614c'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.44;
  // Emerald timber ground shopfront
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, FLOOR_H * 1.15, emerald);
  shopfrontUnits(f, u0 + 0.04, u1 - 0.04, v1, Y0 + 0.004, FLOOR_H * 1.1, seed, {
    lit: activeLit, boarded, awnings: true,
  });
  // Brick upper reading loft + steeply pitched dormer roof + chimney
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0 + FLOOR_H * 1.15 + 0.002, 1, {
    wall: brick, trim: cream, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, office: true,
  }, seed + 17);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, slate, { kind: 'gable', overhang: 0.02, dormers: 2, lit: activeLit, seed, trim: cream });
  f.box(f.b.s, u1 - 0.14, topY + 0.05, (v0 + v1) * 0.5, 0.036, 0.09, 0.036, brick);
  fasciaSign(f, -hu * 0.48, hu * 0.48, v1, Y0 + FLOOR_H * 1.16, 0.022, WARM_SIGN, activeLit);

  detail(f, () => {
    // Sidewalk bookstall table & café bench
    f.rbox(f.b.s, -hu * 0.62, hv * 0.56, -hu * 0.14, hv * 0.72, Y0, 0.044, wc(rgb('#8c623d')));
    if (!boarded) bench(f, hu * 0.44, hv * 0.66, true, Y0);
  });
  panes(f, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) * 0.38, (v1 - v0) * 0.38, Y0 + 0.028, Y0 + FLOOR_H * 0.82, 3, wc(rgb('#9cc3c9')), activeLit > 0 ? 0.2 : 0);
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.14, 0.14, Y0 + FLOOR_H * 0.9, Y0 + FLOOR_H * 1.11, cream, emerald, 4);
  planterBox(f, -hu * 0.74, hv * 0.62, Y0, 0.08, 0.08, brick);
}

/** 5. Harbor Fish & Oyster Hall: nautical blue-and-white clapboard market hall with cupola weathervane & canopies. */
export function buildSeafoodOysterMarket(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 271);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a4a8ac')), 0, Y0);
  const navy = wc(rgb('#2b5276'));
  const white = wc(rgb('#eef2f6'));
  const tin = wc(rgb('#6f9bb0'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.72, v1 = hv * 0.42;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: navy, trim: white, roof: tin, lit: activeLit, boarded, parapet: false, clutter: false, winH: 0.05, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, tin, { kind: 'gable', overhang: 0.024, trim: white });
  // Rooftop maritime glazed lantern cupola + brass weathervane finial
  const cupY = topY + 0.095;
  const cupGlass = dayGlassTint(wc(rgb('#6b9eb4')), COOL_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.g, -0.075, -hv * 0.24, 0.075, -hv * 0.08, cupY, 0.056, cupGlass, { e: activeLit > 0 ? 0.2 : 0 });
  f.hip(f.b.s, 0, cupY + 0.058, -hv * 0.16, 0.18, 0.18, 0.046, navy);
  f.cyl(f.b.m, 0, cupY + 0.104, -hv * 0.16, 0.008, 0.042, wc(rgb('#d4b25c')), 6);
  stripedAwning(f, 0, u0 + 0.05, u1 - 0.05, v1, Y0 + FLOOR_H * 0.86, 0.08, navy, white, 0.024);
  fasciaSign(f, -hu * 0.44, hu * 0.44, v1, Y0 + FLOOR_H * 0.94, 0.024, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    flagPole(f, hu * 0.68, hv * 0.68, Y0, 0.22, navy);
    if (!boarded) bench(f, -hu * 0.4, hv * 0.68, true, Y0);
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.13, 0.13, Y0 + 0.03, Y0 + 0.085, white, navy, 4, 0.012);
  stripes(f, -hu * 0.7, hu * 0.5, v1 + 0.1, hv * 0.92, Y0 + 0.0025, 6, 0.012, wc(rgb('#c8a878')));
}

/** 6. Pergola Wine Bar & Enoteca: limestone wine cellar front, arched barrel bay & vine-draped rooftop tasting deck. */
export function buildVineyardWineBistro(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 277);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4b8a2')), 0, Y0);
  const lime = wc(rgb('#e4d8c0'));
  const wine = wc(rgb('#843945'));
  const timber = wc(rgb('#785234'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.44;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: lime, trim: wc(rgb('#f4ede0')), roof: wc(rgb('#b87a5c')), lit: activeLit, boarded, parapet: false, clutter: false, entrance: false, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.028, 0.016, lime);

  // Framed arched wine cellar entry with warm-tinted glass
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.11, Y0 + 0.004, Y0 + FLOOR_H * 0.92, wine, 0, 0.005);
  archFace(f, f.b.g, 0, v1, 0, 1, 0, 0.085, Y0 + 0.012, Y0 + FLOOR_H * 0.86, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.008);
  // Rooftop open-slat vine-draped timber tasting pergola
  for (const pu of [u0 + 0.14, 0, u1 - 0.14]) {
    for (const pv of [v0 + 0.14, v1 - 0.14]) {
      f.box(f.b.s, pu, topY + 0.004, pv, 0.018, 0.08, 0.018, timber);
    }
  }
  for (let i = 0; i < 4; i++) {
    const bv = v0 + 0.14 + i * ((v1 - v0 - 0.28) / 3);
    f.rbox(f.b.s, u0 + 0.12, bv - 0.016, u1 - 0.12, bv + 0.016, topY + 0.086, 0.014, timber);
  }
  f.rbox(f.b.s, u0 + 0.22, v0 + 0.22, u1 - 0.22, v0 + 0.34, topY + 0.102, 0.016, wc(rgb('#557d3e')));
  fasciaSign(f, -hu * 0.4, hu * 0.4, v1, Y0 + FLOOR_H * 0.98, 0.022, WARM_SIGN, activeLit);

  detail(f, () => {
    // Oak wine barrels flanking entrance
    for (const bu of [-hu * 0.52, hu * 0.52]) {
      f.cyl(f.b.s, bu, Y0, v1 + 0.08, 0.026, 0.056, timber, 8);
    }
    if (!boarded) lampPost(f, -hu * 0.72, hv - 0.06, Y0, 0.085, activeLit > 0);
  });
}

/** 7. Streamline Velvet Supper Club: curved Art Deco cream drum, chrome speedlines & glowing rooftop fin. */
export function buildArtDecoJazzLounge(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 281);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5a5d62')), 0, Y0);
  const cream = wc(rgb('#ebe2ce'));
  const chrome = wc(rgb('#cfd6de'));
  const velvet = wc(rgb('#913852'));

  const u0 = -hu * 0.84, u1 = hu * 0.72, v0 = -hv * 0.74, v1 = hv * 0.44;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: cream, trim: chrome, roof: wc(rgb('#b4807a')), lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  // Chrome-trimmed parapet + curved rooftop mechanical drum (5th-facade polish)
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.016, chrome);
  f.cyl(f.b.s, -hu * 0.24, topY + 0.004, -hv * 0.24, 0.11, 0.064, cream, 10, 0.11, chrome);
  // Signature Streamline Moderne rounded corner drum at (+u, +v) with continuous chrome speedline rings & glass-block band
  const dr = Math.min(0.16, hu * 0.3);
  const drumU = u1 - 0.04, drumV = v1 - 0.04;
  const drumTop = topY + 0.04;
  f.cyl(f.b.s, drumU, Y0, drumV, dr, drumTop - Y0, cream, 12);
  // Wrap-around reflective glass-block band cleanly seated between lower & upper chrome speedline rings
  const gbY0 = Y0 + FLOOR_H * 0.92 + 0.018;
  const gbH = (topY - 0.014) - gbY0;
  if (gbH > 0.015) {
    const drumGlass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);
    f.cyl(f.b.g, drumU, gbY0, drumV, dr + 0.005, gbH, drumGlass, 12, dr + 0.005, undefined, activeLit > 0 ? 0.21 : 0);
  }
  // Horizontal chrome speedline bands terminating cleanly at drum tangent + matching cylindrical rings
  for (const sy of [Y0 + FLOOR_H * 0.92, topY - 0.01]) {
    f.rbox(f.b.m, u0 - 0.01, v1 + 0.002, drumU - dr - 0.006, v1 + 0.018, sy, 0.014, chrome);
    f.cyl(f.b.m, drumU, sy, drumV, dr + 0.012, 0.014, chrome, 12);
  }
  // Stepped chrome bezel & Deco spirelet atop corner drum
  f.cyl(f.b.m, drumU, drumTop + 0.004, drumV, dr * 0.86, 0.018, chrome, 12);
  f.cyl(f.b.m, drumU, drumTop + 0.026, drumV, dr * 0.56, 0.016, shade(chrome, 0.92), 12);
  f.cyl(f.b.m, drumU, drumTop + 0.046, drumV, 0.014, 0.075, chrome, 6, 0.004);
  // Velvet marquee canopy + rooftop glowing neon blade fin (with unlit dark-tube housing fallback)
  f.rbox(f.b.s, -hu * 0.44, v1 + 0.004, hu * 0.36, v1 + 0.14, Y0 + FLOOR_H * 0.88, 0.022, velvet);
  f.rbox(f.b.m, -0.022, v1 - 0.08, 0.022, v1 + 0.02, topY + 0.004, 0.14, chrome);
  if (activeLit > 0) {
    f.rbox(f.b.e, -0.012, v1 + 0.022, 0.012, v1 + 0.036, topY + 0.02, 0.11, rgb('#ff74b8'), { e: 1.15 });
  } else {
    f.rbox(f.b.m, -0.012, v1 + 0.022, 0.012, v1 + 0.036, topY + 0.02, 0.11, wc(rgb('#724c60')));
  }

  detail(f, () => {
    const brass = wc(rgb('#c8a252'));
    for (const su of [-hu * 0.34, hu * 0.12]) {
      for (const sv of [v1 + 0.05, v1 + 0.115]) {
        f.cyl(f.b.m, su, Y0, sv, 0.007, 0.034, brass, 6);
      }
    }
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv - 0.06, Y0, 0.085, activeLit > 0);
      car(f, hu * 0.38, hv * 0.72, true, velvet, Y0);
    }
  });
}

/** 8. Industrial Brick Coffee Roastery: loft-brick corner roastery with tall factory sash, copper stack & patio. */
export function buildCraftCoffeeRoastery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 283);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c867e')), 0, Y0);
  const brick = wc(rgb('#a4553f'));
  const iron = wc(rgb('#4a525c'));
  const copper = wc(rgb('#c27642'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.36;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: brick, trim: iron, roof: wc(rgb('#bd7a5e')), lit: activeLit, boarded, parapet: false, clutter: false, shop: true, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.03, 0.018, brick);
  // Gleaming copper coffee-roaster cyclone stack + balancing rooftop skylight on right
  f.cyl(f.b.m, -hu * 0.42, topY + 0.004, -hv * 0.25, 0.044, 0.16, copper, 10);
  f.cyl(f.b.m, -hu * 0.42, topY + 0.166, -hv * 0.25, 0.026, 0.07, shade(copper, 0.9), 8);
  f.rbox(f.b.m, hu * 0.12, -hv * 0.42, hu * 0.56, -hv * 0.06, topY + 0.004, 0.022, iron);
  litSkylightPrismU(f, hu * 0.14, hu * 0.54, -hv * 0.4, -hv * 0.08, topY + 0.028, 0.044, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), iron, activeLit > 0 ? 0.2 : 0);
  // Front cedar coffee patio deck + steel canopy
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, u1 - 0.04, hv * 0.74, Y0, 0.014, wc(rgb('#9b7248')));
  f.rbox(f.b.m, u0 + 0.04, v1 + 0.004, u1 - 0.04, v1 + 0.14, Y0 + FLOOR_H * 0.94, 0.014, iron);
  fasciaSign(f, -hu * 0.42, hu * 0.42, v1 + 0.14, Y0 + FLOOR_H * 0.94, 0.022, WARM_SIGN, activeLit);

  detail(f, () => {
    if (!boarded) {
      bench(f, -hu * 0.42, hv * 0.6, true, Y0 + 0.016);
      bench(f, hu * 0.42, hv * 0.6, true, Y0 + 0.016);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.14, 0.14, Y0 + FLOOR_H * 1.12, Y0 + FLOOR_H * 1.36, wc(rgb('#3c2a20')), wc(rgb('#f3dfb8')), 4, 0.018);
  planterBox(f, -hu * 0.72, hv * 0.63, Y0, 0.08, 0.08, iron);
  planterBox(f, hu * 0.72, hv * 0.63, Y0, 0.08, 0.08, iron);
}

/** 9. Marble Flagship Luxury Boutique: fluted travertine & brushed-brass facade, tall arched vitrines & crown. */
export function buildLuxuryWatchBoutique(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 293);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d4cec2')), 0, Y0);
  const marble = wc(rgb('#efeae0'));
  const brass = wc(rgb('#c8a252'));
  const darkRoof = wc(rgb('#4e555e'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.56;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: marble, trim: brass, roof: darkRoof, lit: activeLit, boarded, parapet: false, clutter: false, piers: true, entrance: false, office: true,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, brass, 0.02, 0.022);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.026, 0.032, 0.016, marble);
  // Rooftop brass-framed skylight & marble mechanical enclosure (5th-facade polish)
  f.rbox(f.b.m, -hu * 0.34, -hv * 0.36, hu * 0.34, hv * 0.14, topY + 0.026, 0.022, brass);
  litSkylightPrismU(f, -hu * 0.32, hu * 0.32, -hv * 0.34, hv * 0.12, topY + 0.05, 0.046, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), brass, activeLit > 0 ? 0.2 : 0);
  // Three tall arched brass-framed luxury vitrine bays in reflective f.b.g
  const vitGlass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);
  for (const au of [-hu * 0.48, 0, hu * 0.48]) {
    archFace(f, f.b.g, au, v1, 0, 1, 0, 0.07, Y0 + 0.008, Y0 + FLOOR_H * 1.15, vitGlass, activeLit > 0 ? 0.21 : 0, 0.005);
  }
  fasciaSign(f, -hu * 0.48, hu * 0.48, v1, Y0 + FLOOR_H * 1.32, 0.024, brass, activeLit);

  detail(f, () => {
    for (const lu of [-hu * 0.72, hu * 0.72]) {
      f.tree(lu, hv * 0.76, 0.44, 0.14, true, Y0);
    }
  });
}

/** 10. Mid-Century Vinyl & Hi-Fi Emporium: folded-plate concrete canopy, atomic pylon sign & full-height glazing. */
export function buildRetroRecordCinemaShop(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, rr } = mkCtx(lot, 307);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787b80')), 0, Y0);
  const cream = wc(rgb('#ece6d8'));
  const teal = wc(pick([rgb('#2e888a'), rgb('#d4603a'), rgb('#3a6ea4')], rr(1)));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.42;
  const h = FLOOR_H * 1.7;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cream, { top: wc(rgb('#626870')) });
  // Full-height reflective glass showroom front + aluminum mullions + side/rear clerestory bands in f.b.g
  const showGlass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);
  const gE = activeLit > 0 ? 0.21 : 0;
  const alum = wc(rgb('#c4ccd4'));
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, Y0 + 0.012, Y0 + h - 0.036, showGlass, gE, 0.005);
  f.face(f.b.g, u1, (v0 + v1) * 0.5, 1, 0, -(v1 - v0) * 0.36, (v1 - v0) * 0.36, Y0 + h * 0.52, Y0 + h - 0.036, showGlass, gE, 0.005);
  f.face(f.b.g, u0, (v0 + v1) * 0.5, -1, 0, -(v1 - v0) * 0.36, (v1 - v0) * 0.36, Y0 + h * 0.52, Y0 + h - 0.036, showGlass, gE, 0.005);
  f.face(f.b.g, 0, v0, 0, -1, -(u1 - u0) * 0.34, (u1 - u0) * 0.34, Y0 + h * 0.56, Y0 + h - 0.036, showGlass, gE, 0.005);
  // Crisp vertical aluminum storefront mullions proud of glass
  for (const mu of [-(u1 - u0) * 0.22, 0, (u1 - u0) * 0.22]) {
    f.rbox(f.b.m, mu - 0.005, v1 + 0.006, mu + 0.005, v1 + 0.014, Y0 + 0.012, h - 0.048, alum);
  }
  // Folded-plate cantilevered saw-wave canopy across the roof front + angled Googie V-struts
  for (let i = 0; i < 4; i++) {
    const cu0 = u0 + i * ((u1 - u0) / 4);
    const cu1 = cu0 + (u1 - u0) / 4;
    f.prismU(f.b.s, cu0, cu1, v0 - 0.01, v1 + 0.14, Y0 + h + 0.004, 0.048, teal);
  }
  for (const su of [u0 + 0.14, 0, u1 - 0.14]) {
    emitStrut(f, f.b.m, [su, Y0 + h * 0.62, v1 + 0.01], [su - 0.03, Y0 + h + 0.002, v1 + 0.125], 0.007, alum);
    emitStrut(f, f.b.m, [su, Y0 + h * 0.62, v1 + 0.01], [su + 0.03, Y0 + h + 0.002, v1 + 0.125], 0.007, alum);
  }
  // Tall atomic-age pylon sign standing at front +u corner with retro vinyl-disc medallion
  f.rbox(f.b.m, hu * 0.62, hv * 0.56, hu * 0.74, hv * 0.66, Y0, h + 0.14, teal);
  f.cyl(f.b.s, hu * 0.68, Y0 + h + 0.144, hv * 0.61, 0.038, 0.012, wc(rgb('#4c5560')), 10);
  if (activeLit > 0) {
    f.rbox(f.b.e, hu * 0.58, hv * 0.664, hu * 0.78, hv * 0.684, Y0 + h - 0.02, 0.11, rgb('#ffdb5c'), { e: 1.15 });
  } else {
    f.rbox(f.b.s, hu * 0.58, hv * 0.664, hu * 0.78, hv * 0.684, Y0 + h - 0.02, 0.11, wc(rgb('#9b8648')));
  }

  detail(f, () => {
    hvac(f, -hu * 0.36, -hv * 0.36, Y0 + h + 0.052, 0.08, 0.06, 0.032, alum);
    if (!boarded) car(f, -hu * 0.36, hv * 0.7, true, teal, Y0);
    // giant vinyl record standing on the roof: black disc, coloured label, spindle hole
    const cu = hu * 0.1, cy = Y0 + h + 0.116, cv = v1 * 0.4, r = 0.064;
    const disc = (rad: number, dv: number, col: RGB): void => {
      const at = (i: number): [number, number, number] => [cu + Math.cos((i / 14) * Math.PI * 2) * rad, cy + Math.sin((i / 14) * Math.PI * 2) * rad, cv + dv];
      const rear = (i: number): [number, number, number] => [at(i)[0], at(i)[1], cv - dv];
      for (let i = 0; i < 14; i++) {
        f.tri(f.b.s, [cu, cy, cv + dv], at(i), at(i + 1), col);
        f.tri(f.b.s, [cu, cy, cv - dv], rear(i + 1), rear(i), col);
      }
    };
    disc(r, 0.004, wc(rgb('#2e3138')));
    disc(r * 0.42, 0.0085, teal);
    disc(r * 0.09, 0.013, cream);
    f.rbox(f.b.m, cu - 0.006, cv - 0.006, cu + 0.006, cv + 0.006, Y0 + h + 0.002, 0.052, alum);
  });
}

/** 11. Victorian Iron-Front Emporium: ornate cast-iron pilaster facade, central clock pediment & mansard cresting. */
export function buildAntiqueCurioEmporium(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 311);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b958c')), 0, Y0);
  const castIron = wc(rgb('#d8d2c6'));
  const trim = wc(rgb('#b89248'));
  const slate = wc(rgb('#587d70'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.78, v1 = hv * 0.6;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: castIron, trim, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, shop: true, piers: true, office: true,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, trim, 0.02, 0.02);
  mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.024, 0.095, slate, activeLit, seed + 13);
  // Central arched clock pediment crowning the front cornice with illuminated clock dial
  f.rbox(f.b.s, -0.14, v1 - 0.04, 0.14, v1 + 0.012, topY + 0.024, 0.095, castIron, { top: trim });
  clockFace(f, 0, v1 + 0.016, 0, 1, topY + 0.074, 0.032, activeLit > 0);
  fasciaSign(f, -hu * 0.56, hu * 0.56, v1, Y0 + FLOOR_H * 0.96, 0.026, trim, activeLit);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.76, hv - 0.06, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.76, hv - 0.06, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 12. Timber-Canopy Organic Grocer: soaring cantilevered glulam canopy, living green wall & clerestory aisle. */
export function buildOrganicWholeFoodsHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 313);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#aba89f')), 0, Y0);
  const pine = wc(rgb('#c4945c'));
  const greenWall = wc(rgb('#4d8642'));
  const stone = wc(rgb('#dcd6c8'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.36;
  const h = FLOOR_H * 1.55;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, stone, { top: wc(rgb('#6b747a')) });
  // Living green vertical accent panel with tiered cedar planter ledges + glazed front, sides & rear clerestory
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, -hu * 0.18, v1 + 0.026, Y0 + 0.02, h - 0.05, greenWall);
  for (const ly of [Y0 + 0.055, Y0 + 0.105]) {
    f.rbox(f.b.s, u0 + 0.035, v1 + 0.028, -hu * 0.175, v1 + 0.04, ly, 0.01, pine);
  }
  windowRows(f, -hu * 0.14, v0, u1, v1, 0, [Y0 + 0.022], seed, { lit: activeLit, winH: h * 0.62, office: true });
  windowsAround(f, u0, v0, u1, v1, [Y0 + h * 0.56], seed + 11, { lit: activeLit, winH: 0.04, office: true }, [1, 2, 3]);
  // Soaring cantilevered glulam timber canopy grounded by 3 pairs of angled timber V-columns + clerestory monitor
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.02, u1 + 0.03, v1 + 0.18, Y0 + h + 0.004, 0.022, pine);
  for (const vu of [u0 + 0.12, 0, u1 - 0.12]) {
    emitStrut(f, f.b.s, [vu, Y0, v1 + 0.14], [vu - 0.042, Y0 + h + 0.002, v1 + 0.14], 0.009, shade(pine, 0.85));
    emitStrut(f, f.b.s, [vu, Y0, v1 + 0.14], [vu + 0.042, Y0 + h + 0.002, v1 + 0.14], 0.009, shade(pine, 0.85));
  }
  f.rbox(f.b.g, u0 * 0.72, -hv * 0.38, u1 * 0.72, hv * 0.08, Y0 + h + 0.028, 0.048, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.2 : 0 });
  f.rbox(f.b.s, u0 * 0.76, -hv * 0.42, u1 * 0.76, hv * 0.12, Y0 + h + 0.078, 0.016, pine);
  fasciaSign(f, -hu * 0.1, hu * 0.72, v1 + 0.18, Y0 + h + 0.004, 0.024, WARM_SIGN, activeLit);

  detail(f, () => {
    // Organic sidewalk produce crates + cyclist bike rack
    f.rbox(f.b.s, -hu * 0.56, v1 + 0.04, -hu * 0.24, v1 + 0.11, Y0, 0.032, pine);
    f.rbox(f.b.s, -hu * 0.53, v1 + 0.05, -hu * 0.41, v1 + 0.1, Y0 + 0.034, 0.014, wc(rgb('#c85a32')));
    f.rbox(f.b.s, -hu * 0.39, v1 + 0.05, -hu * 0.27, v1 + 0.1, Y0 + 0.034, 0.014, wc(rgb('#6b9c42')));
    emitFrontageProp(f, hu * 0.14, hv * 0.74, Y0, 'rack', wc(rgb('#4d555e')));
    f.tree(-hu * 0.7, hv * 0.74, 0.54, 0.16, false, Y0);
    if (!boarded) bench(f, hu * 0.48, hv * 0.74, true, Y0);
  });
}

// ============================================================================
// DEPARTMENT STORES, SHOWROOMS & BANKS (6)
// ============================================================================

/** 13. Skylit Atrium Department Store: monumental limestone block crowned with stepped glass pyramid skylight & brass marquee. */
export function buildAtriumDepartmentFlagship(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 317);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b2a6')), 0, Y0);
  const lime = wc(rgb('#e6dfd0'));
  const brass = wc(rgb('#c49c4c'));
  const glass = wc(rgb('#6fa4bc'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.66;
  const fl = lot.level >= 3 ? 5 : 4;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, fl, {
    wall: lime, trim: brass, roof: wc(rgb('#5a6068')), lit: activeLit, boarded, parapet: false, clutter: false, shop: true, piers: true, office: true,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.032, 0.018, lime);

  // Monumental glazed atrium pyramid skylight (brass curb + 4 sloped reflective f.b.g triangles + 4 diagonal brass hip ribs)
  const curbY = topY + 0.004;
  const cv = (v0 + v1) * 0.5;
  const hw = (u1 - u0) * 0.31, hd = (v1 - v0) * 0.31, ph = 0.14;
  f.rbox(f.b.m, -hw - 0.016, cv - hd - 0.016, hw + 0.016, cv + hd + 0.016, curbY, 0.018, brass);
  const py = curbY + 0.022;
  const pCol = dayGlassTint(glass, WARM_LIT, activeLit > 0, 0.15);
  const pE = activeLit > 0 ? 0.21 : 0;
  const apex: [number, number, number] = [0, py + ph, cv];
  const c0: [number, number, number] = [-hw, py, cv + hd];
  const c1: [number, number, number] = [hw, py, cv + hd];
  const c2: [number, number, number] = [hw, py, cv - hd];
  const c3: [number, number, number] = [-hw, py, cv - hd];
  f.tri(f.b.g, c0, c1, apex, pCol, pE);
  f.tri(f.b.g, c1, c2, apex, shade(pCol, 0.94), pE);
  f.tri(f.b.g, c2, c3, apex, shade(pCol, 0.9), pE);
  f.tri(f.b.g, c3, c0, apex, shade(pCol, 0.94), pE);
  for (const c of [c0, c1, c2, c3]) {
    emitStrut(f, f.b.m, [c[0], c[1] + 0.003, c[2]], [apex[0], apex[1] + 0.003, apex[2]], 0.008, brass);
  }
  f.cyl(f.b.m, 0, py + ph - 0.006, cv, 0.022, 0.028, brass, 6, 0.006);
  // Flanking ground-floor arched brass-framed display vitrines
  const vitW = Math.min(0.068, hu * 0.14);
  for (const vu of [-hu * 0.66, hu * 0.66]) {
    archFace(f, f.b.m, vu, v1, 0, 1, 0, vitW + 0.012, Y0 + 0.042, Y0 + FLOOR_H * 1.32, brass, 0, 0.007, 8);
    archFace(f, f.b.g, vu, v1, 0, 1, 0, vitW, Y0 + 0.046, Y0 + FLOOR_H * 1.26, pCol, pE, 0.011, 8);
  }
  // Brass entrance marquee + backlit flagship fascia
  f.rbox(f.b.m, -hu * 0.44, v1 + 0.004, hu * 0.44, v1 + 0.14, Y0 + FLOOR_H * 1.05, 0.024, brass);
  fasciaSign(f, -hu * 0.38, hu * 0.38, v1 + 0.14, Y0 + FLOOR_H * 1.052, 0.02, WARM_SIGN, activeLit);

  detail(f, () => {
    hvac(f, -hu * 0.44, v0 + 0.068, topY + 0.004, 0.072, 0.046, 0.032);
    hvac(f, hu * 0.44, v0 + 0.068, topY + 0.004, 0.072, 0.046, 0.032);
    flagPole(f, -hu * 0.72, v1 - 0.06, topY + 0.036, 0.16, brass);
    flagPole(f, hu * 0.72, v1 - 0.06, topY + 0.036, 0.16, brass);
  });
}

/** 14. Coastal Yacht & Marine Showroom: sail-curve wave roof over panoramic glass floor, teak boardwalk & mast. */
export function buildBoatMarineShowroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 331);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9aa4ae')), 0, Y0);
  const white = wc(rgb('#f0f4f8'));
  const navy = wc(rgb('#356492'));
  const teak = wc(rgb('#a47a4c'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.74, v1 = hv * 0.42;
  const h = FLOOR_H * 1.65;
  // Teak waterfront boardwalk apron
  pad(f, u0, v1 + 0.004, u1, hv - 0.04, teak, Y0, 0.008);
  // Panoramic reflective glass showroom walls in f.b.g + crisp navy mullions & entry hood
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.028, navy);
  f.rbox(f.b.g, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, Y0 + 0.03, h, dayGlassTint(OFFICE_GLASS, COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  const vaultY = Y0 + 0.03 + h + 0.002;
  // Sweeping arched sail-vault white roof articulated with 4 structural navy arch ribs
  f.barrelU(f.b.s, u0 - 0.03, u1 + 0.03, v0 - 0.02, v1 + 0.08, vaultY, 0.12, white, 10, 0, navy);
  for (let i = 0; i < 4; i++) {
    const ru = u0 + 0.05 + i * ((u1 - u0 - 0.1) / 3);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0 - 0.02, v1 + 0.08, vaultY, 0.12, navy, 10, 0.008, -0.002);
    f.rbox(f.b.m, ru - 0.006, v1 - 0.016, ru + 0.006, v1 - 0.006, Y0 + 0.03, h, navy);
  }
  // Nautical aluminum entry hood over front double doors
  f.rbox(f.b.m, -hu * 0.24, v1 - 0.012, hu * 0.24, v1 + 0.08, Y0 + FLOOR_H * 0.92, 0.014, white);
  fasciaSign(f, -hu * 0.42, hu * 0.42, v1 + 0.02, Y0 + h - 0.01, 0.024, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    // Brass mooring bollards along the teak boardwalk + display yacht hull on showroom apron
    for (const bu of [-hu * 0.72, -hu * 0.26, hu * 0.26, hu * 0.72]) {
      mooringBollard(f, bu, hv - 0.06, Y0 + 0.008, 0.95);
    }
    f.rbox(f.b.s, -hu * 0.62, hv * 0.56, -hu * 0.16, hv * 0.7, Y0 + 0.008, 0.014, navy);
    f.rbox(f.b.s, -hu * 0.58, hv * 0.58, -hu * 0.2, hv * 0.68, Y0 + 0.024, 0.024, white);
    flagPole(f, hu * 0.74, hv * 0.72, Y0 + 0.008, 0.26, navy);
    if (!boarded) car(f, hu * 0.36, hv * 0.72, true, white, Y0 + 0.008);
  });
}

/** 15. Minimalist Design & Furniture Gallery: stacked travertine & glass display cubes with cantilevered vitrine & pool. */
export function buildFurnitureDesignGallery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 337);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c4bc')), 0, Y0);
  const trav = wc(rgb('#e6dfd2'));
  const bronze = wc(rgb('#665a4e'));
  const gCol = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);

  // Lower gallery block with front showcase vitrine + side/rear architectural slot windows
  const h1 = FLOOR_H * 1.45;
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.76, hu * 0.64, hv * 0.24, Y0, h1, trav, { top: wc(rgb('#c2a983')) });
  f.face(f.b.g, -hu * 0.1, hv * 0.24, 0, 1, -hu * 0.66, hu * 0.66, Y0 + 0.016, Y0 + h1 - 0.024, gCol, activeLit > 0 ? 0.21 : 0, 0.005);
  windowsAround(f, -hu * 0.84, -hv * 0.76, hu * 0.64, hv * 0.24, [Y0 + h1 * 0.5], 337, { lit: activeLit, winH: 0.044, office: true }, [1, 2, 3]);

  // Upper cantilevered reflective glass showcase cube framed by 4 bronze corner columns & mullions
  const y2 = Y0 + h1 + 0.004;
  const h2 = FLOOR_H * 1.35;
  f.rbox(f.b.s, -hu * 0.46, -hv * 0.48, hu * 0.84, hv * 0.52, y2, 0.02, bronze);
  f.rbox(f.b.g, -hu * 0.44, -hv * 0.46, hu * 0.82, hv * 0.5, y2 + 0.022, h2, gCol, { e: activeLit > 0 ? 0.2 : 0 });
  for (const cu of [-hu * 0.445, hu * 0.825]) {
    for (const cv of [-hv * 0.465, hv * 0.505]) {
      f.box(f.b.m, cu, y2 + 0.024, cv, 0.016, h2 - 0.004, 0.016, bronze);
    }
  }
  for (const mu of [-hu * 0.02, hu * 0.4]) {
    f.rbox(f.b.m, mu - 0.006, hv * 0.502, mu + 0.006, hv * 0.512, y2 + 0.024, h2 - 0.004, bronze);
  }
  const capY = y2 + 0.022 + h2 + 0.002;
  f.rbox(f.b.s, -hu * 0.46, -hv * 0.48, hu * 0.84, hv * 0.52, capY, 0.022, trav, { top: wc(rgb('#76905a')) });
  parapet(f, -hu * 0.45, -hv * 0.47, hu * 0.83, hv * 0.51, capY + 0.024, 0.022, 0.014, trav);
  f.rbox(f.b.g, -hu * 0.2, -hv * 0.22, hu * 0.56, hv * 0.24, capY + 0.024, 0.016, gCol, { e: activeLit > 0 ? 0.19 : 0 });
  fasciaSign(f, -hu * 0.2, hu * 0.54, hv * 0.52, capY + 0.002, 0.018, WARM_SIGN, activeLit);

  // Sculptural forecourt stone curb + self-colored aqua reflecting pool (3.62) + bronze gallery sculpture
  f.rbox(f.b.s, -hu * 0.77, hv * 0.41, hu * 0.31, hv * 0.81, Y0, 0.012, trav);
  f.rbox(f.b.g, -hu * 0.74, hv * 0.44, hu * 0.28, hv * 0.78, Y0 + 0.013, 0.008, rgb('#40a8c4'), { e: activeLit > 0 ? 3.62 : 0 });

  detail(f, () => {
    // Bronze skylight cross-muntins & sculptural gallery plinth beside reflecting pool
    f.rbox(f.b.m, hu * 0.175, -hv * 0.22, hu * 0.185, hv * 0.24, capY + 0.041, 0.006, bronze);
    f.rbox(f.b.m, -hu * 0.2, hv * 0.005, hu * 0.56, hv * 0.015, capY + 0.041, 0.006, bronze);
    f.box(f.b.s, hu * 0.42, Y0, hv * 0.66, 0.038, 0.042, 0.038, trav);
    f.cyl(f.b.m, hu * 0.42, Y0 + 0.044, hv * 0.66, 0.016, 0.056, wc(rgb('#b88e46')), 6, 0.006);
    if (!boarded) {
      bench(f, hu * 0.62, hv * 0.72, true, Y0);
      lampPost(f, hu * 0.76, hv * 0.82, Y0, 0.09, activeLit > 0);
    }
  });
  planterBox(f, hu * 0.74, -hv * 0.1, Y0, 0.07, 0.16, trav);
  planterBox(f, hu * 0.74, hv * 0.28, Y0, 0.07, 0.16, trav);
}

/** 16. Domed Copper-Roof Savings Bank: octagonal limestone banking rotunda with patinated copper ribbed dome & portico. */
export function buildRotundaCivicBank(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 347);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bab4a8')), 0, Y0);
  const lime = wc(rgb('#e8e0ce'));
  const copper = wc(rgb('#4d9482'));
  const bronze = wc(rgb('#7e6844'));
  const r = Math.min(hu, hv) * 0.72;

  // Stepped classical plinth + octagonal rotunda + patinated copper dome
  f.cyl(f.b.s, 0, Y0, -hv * 0.08, r * 1.06, 0.036, wc(rgb('#c8c0b0')), 8);
  domeOnDrum(f, 0, -hv * 0.08, Y0 + 0.038, r * 0.86, FLOOR_H * 2.1, lime, copper, true, activeLit);
  // Front classical pedimented portico + 3-step classical limestone stair flight + framed arched bronze & glass bank portal
  const portalV = -hv * 0.08 + r * 0.86 * Math.cos(Math.PI / 8);
  const portV = Math.max(hv * 0.44, portalV + 0.01);
  portico(f, -r * 0.56, r * 0.56, portV, 0.14, Y0 + 0.004, FLOOR_H * 1.45, 4, lime, true, copper);
  for (let s = 0; s < 3; s++) {
    const sv0 = portV + 0.034 + s * 0.028;
    const sw = r * (0.5 + s * 0.04);
    f.rbox(f.b.s, -sw, sv0, sw, sv0 + 0.026, Y0, 0.028 - s * 0.008, shade(lime, 0.95 - s * 0.03));
  }
  archFace(f, f.b.m, 0, portalV, 0, 1, 0, r * 0.28, Y0 + 0.038, Y0 + 0.038 + FLOOR_H * 1.2, bronze, 0, 0.005);
  archFace(f, f.b.g, 0, portalV, 0, 1, 0, r * 0.21, Y0 + 0.044, Y0 + 0.038 + FLOOR_H * 1.12, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.009);

  detail(f, () => {
    mooringBollard(f, -r * 0.66, portV + 0.11, Y0, 0.88, bronze);
    mooringBollard(f, r * 0.66, portV + 0.11, Y0, 0.88, bronze);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.72, hv * 0.74, Y0, 'planter', lime);
      emitFrontageProp(f, hu * 0.72, hv * 0.74, Y0, 'planter', lime);
      lampPost(f, -hu * 0.68, hv - 0.06, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.68, hv - 0.06, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 17. Glass-Cube Private Bank: transparent glass cube revealing a glowing brushed-steel vault core on floating plinth. */
export function buildModernistVaultBank(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 349);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b7076')), 0, Y0);
  const granite = wc(rgb('#d8d6d0'));
  const steel = wc(rgb('#aeb6be'));
  const glass = wc(rgb('#689cb4'));

  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.74, v1 = hv * 0.56;
  // Floating white granite plinth + 3 stepped grand entrance stairs
  plinth(f, u0 - 0.04, v0 - 0.04, u1 + 0.04, v1 + 0.04, Y0, 0.04, granite);
  for (let s = 0; s < 3; s++) {
    f.rbox(f.b.s, -hu * 0.32, v1 + 0.042 + s * 0.028, hu * 0.32, v1 + 0.068 + s * 0.028, Y0, 0.034 - s * 0.01, granite);
  }
  const baseY = Y0 + 0.042;
  const h = FLOOR_H * 2.4;
  // Crisp exterior structural glass cube with reflective dayGlassTint, 4 steel corner piers & mid belt spandrel
  f.rbox(f.b.g, u0, v0, u1, v1, baseY, h, dayGlassTint(glass, COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.19 : 0 });
  for (const cu of [u0 - 0.006, u1 + 0.006]) {
    for (const cv of [v0 - 0.006, v1 + 0.006]) {
      f.box(f.b.m, cu, baseY + 0.002, cv, 0.022, h - 0.004, 0.022, steel);
    }
  }
  f.rbox(f.b.m, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, baseY + h * 0.5 - 0.01, 0.016, shade(steel, 0.88));
  // Recessed brushed-steel entry portal on front elevation
  f.rbox(f.b.m, -hu * 0.24, v1 + 0.004, hu * 0.24, v1 + 0.028, baseY, FLOOR_H * 0.96, shade(steel, 0.82));
  f.face(f.b.g, 0, v1 + 0.028, 0, 1, -hu * 0.18, hu * 0.18, baseY + 0.008, baseY + FLOOR_H * 0.88, dayGlassTint(glass, WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.004);
  const capY = baseY + h + 0.002;
  f.rbox(f.b.m, u0 - 0.015, v0 - 0.015, u1 + 0.015, v1 + 0.015, capY, 0.026, steel);
  parapet(f, u0, v0, u1, v1, capY + 0.028, 0.022, 0.014, steel);
  // Sculptural brushed-steel vault rotunda penthouse with radial security fins
  const vr = Math.min(hu, hv) * 0.34;
  const vcv = (v0 + v1) * 0.5;
  f.cyl(f.b.m, 0, capY + 0.028, vcv, vr, 0.068, wc(rgb('#cdab62')), 12);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2;
    f.box(f.b.m, Math.cos(ang) * (vr + 0.005), capY + 0.028, vcv + Math.sin(ang) * (vr + 0.005), 0.01, 0.068, 0.01, wc(rgb('#b8914a')));
  }
  fasciaSign(f, -hu * 0.34, hu * 0.34, v1 + 0.014, capY + 0.006, 0.018, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    // Slim vertical steel mullions across front curtain wall + 6 security plaza bollards
    for (const mu of [-hu * 0.42, hu * 0.42]) {
      f.rbox(f.b.m, mu - 0.005, v1 + 0.004, mu + 0.005, v1 + 0.012, baseY, h, steel);
    }
    for (let i = 0; i < 6; i++) {
      const bu = u0 + 0.04 + i * ((u1 - u0 - 0.08) / 5);
      f.cyl(f.b.m, bu, Y0, hv * 0.78, 0.009, 0.034, shade(steel, 0.8), 6);
    }
    if (!boarded) {
      fountain(f, -hu * 0.54, hv * 0.8, 0.06, Y0, activeLit > 0);
      lampPost(f, hu * 0.68, hv * 0.8, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 18. Timber-Frame Outdoor Outfitters: heavy post-and-beam lodge hall with stone hearth chimney & glazed prow. */
export function buildAlpineSkiOutfitters(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 353);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c887e')), 0, Y0);
  const stone = wc(rgb('#88847a'));
  const timber = wc(rgb('#785032'));
  const roof = wc(rgb('#466452'));

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.74, v1 = hv * 0.42;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: timber, trim: stone, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.13, roof, { kind: 'gable', overhang: 0.038, trim: timber });
  // Massive stone fireplace chimney rising through roof (core stone shaft visible at far zoom)
  f.box(f.b.s, -hu * 0.54, Y0 + 0.02, (v0 + v1) * 0.5, 0.07, topY - Y0 + 0.16, 0.07, stone);
  chimneyStack(f, -hu * 0.54, (v0 + v1) * 0.5, topY + 0.15, 0.04, stone, 0.056, !boarded && activeLit > 0);
  // Projecting reflective glazed entry prow with heavy log beams & lodge fascia sign
  f.rbox(f.b.g, -hu * 0.34, v1 + 0.004, hu * 0.34, v1 + 0.14, Y0, FLOOR_H * 1.25, dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.21 : 0 });
  f.prismU(f.b.s, -hu * 0.38, hu * 0.38, v1 + 0.002, v1 + 0.16, Y0 + FLOOR_H * 1.25 + 0.002, 0.068, roof, timber);
  fasciaSign(f, -hu * 0.28, hu * 0.28, v1 + 0.144, Y0 + FLOOR_H * 1.12, 0.022, WARM_SIGN, activeLit);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.74, 0.62, 0.21, true, Y0);
    f.tree(hu * 0.72, hv * 0.74, 0.58, 0.19, true, Y0);
  });
}

// ============================================================================
// CORPORATE CAMPUSES, TECH HUBS, DATA CENTERS & OFFICES (8)
// ============================================================================

/** 19. Creative Media & Design Campus: north-light sawtooth gallery wing paired with glazed stair tower & courtyard. */
export function buildSawtoothCreativeStudio(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 359);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b9c9e')), 0, Y0);
  const brick = wc(rgb('#b9664c'));
  const steel = wc(rgb('#4d5764'));
  const glass = wc(rgb('#5b8ca4'));
  const sawGlass = dayGlassTint(glass, WARM_LIT, activeLit > 0, 0.15);
  const towerGlass = dayGlassTint(glass, COOL_LIT, activeLit > 0, 0.15);

  // Main studio hall with 3 rhythmic sawtooth north-light skylights
  const u0 = -hu * 0.86, u1 = hu * 0.38, v0 = -hv * 0.76, v1 = hv * 0.44;
  const hHall = FLOOR_H * 1.85;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, hHall, brick, { top: steel });
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.03, Y0 + FLOOR_H], seed, { lit: activeLit, winH: 0.044, office: true }, [0, 2, 3]);
  const toothW = (v1 - v0) / 3;
  for (let i = 0; i < 3; i++) {
    const tv0 = v0 + i * toothW;
    const tv1 = tv0 + toothW - 0.006;
    const ty = Y0 + hHall + 0.003;
    // Outward-facing steel roof slope (+Y, -V), glazed north skylight face (+V), and closed gable ends (-U, +U)
    f.quad(f.b.s, [u0 + 0.01, ty + 0.068, tv1], [u1 - 0.01, ty + 0.068, tv1], [u1 - 0.01, ty, tv0], [u0 + 0.01, ty, tv0], wc(rgb('#d9a05c')));
    f.quad(f.b.g, [u0 + 0.01, ty, tv1], [u1 - 0.01, ty, tv1], [u1 - 0.01, ty + 0.068, tv1], [u0 + 0.01, ty + 0.068, tv1], sawGlass, activeLit > 0 ? 0.2 : 0);
    f.tri(f.b.s, [u0 + 0.01, ty, tv0], [u0 + 0.01, ty, tv1], [u0 + 0.01, ty + 0.068, tv1], shade(steel, 0.9));
    f.tri(f.b.s, [u1 - 0.01, ty, tv1], [u1 - 0.01, ty, tv0], [u1 - 0.01, ty + 0.068, tv1], shade(steel, 0.9));
  }
  // Tall glazed corner stair & creative tower on +u side framed by 4 steel corner piers, 2 spandrels, entry hood & steel cap
  const tu0 = hu * 0.42, tu1 = hu * 0.86, tv0 = -hv * 0.56, tv1 = hv * 0.52;
  const towerH = hHall + 0.18;
  f.rbox(f.b.g, tu0, tv0, tu1, tv1, Y0, towerH, towerGlass, { e: activeLit > 0 ? 0.21 : 0 });
  for (const cu of [tu0 - 0.006, tu1 + 0.006]) {
    for (const cv of [tv0 - 0.006, tv1 + 0.006]) {
      f.box(f.b.m, cu, Y0 + 0.002, cv, 0.016, towerH - 0.004, 0.016, steel);
    }
  }
  for (const sy of [Y0 + towerH * 0.36, Y0 + towerH * 0.69]) {
    f.rbox(f.b.m, tu0 - 0.008, tv0 - 0.008, tu1 + 0.008, tv1 + 0.008, sy, 0.016, shade(steel, 0.92));
  }
  f.rbox(f.b.m, tu0 + 0.02, tv1 + 0.004, tu1 - 0.02, tv1 + 0.072, Y0 + FLOOR_H * 0.78, 0.014, shade(steel, 1.08));
  f.rbox(f.b.m, tu0 - 0.01, tv0 - 0.01, tu1 + 0.01, tv1 + 0.01, Y0 + towerH + 0.002, 0.022, steel);
  parapet(f, tu0, tv0, tu1, tv1, Y0 + towerH + 0.026, 0.022, 0.014, steel);
  fasciaSign(f, tu0 + 0.04, tu1 - 0.04, tv1 + 0.01, Y0 + FLOOR_H * 0.94, 0.02, WARM_SIGN, activeLit);

  detail(f, () => {
    if (!boarded) {
      bench(f, -hu * 0.36, hv * 0.72, true, Y0);
      lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
  stripes(f, -hu * 0.74, hu * 0.2, v1 + 0.04, hv * 0.84, Y0 + 0.0025, 4, 0.012, wc(rgb('#eeeae0')));
  signBoard(f, -hu * 0.24, v1, 0, 1, -0.16, 0.16, Y0 + FLOOR_H * 1.52, Y0 + FLOOR_H * 1.8, wc(rgb('#f2e6cc')), steel, 4);
}

/** 20. Cantilevered R&D Tech Campus: twin offset dark-steel & glass bars linked by an elevated skywalk & solar canopy. */
export function buildCantileverTechCampus(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 367);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#788088')), 0, Y0);
  const darkSteel = wc(rgb('#5d7690'));
  const silver = wc(rgb('#cfd6de'));
  const glass = dayGlassTint(wc(rgb('#5286a0')), COOL_LIT, activeLit > 0, 0.15);

  // Left 3-storey tech bar & right 4-storey R&D bar (office schedule + crisp silver parapets)
  const topL = windowedBlock(f, -hu * 0.88, -hv * 0.76, -hu * 0.12, hv * 0.58, Y0, 3, {
    wall: darkSteel, trim: silver, roof: darkSteel, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  const topR = windowedBlock(f, hu * 0.12, -hv * 0.62, hu * 0.88, hv * 0.68, Y0, 4, {
    wall: silver, trim: darkSteel, roof: darkSteel, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed + 23);
  parapet(f, -hu * 0.87, -hv * 0.75, -hu * 0.13, hv * 0.57, topL + 0.004, 0.024, 0.014, silver);
  parapet(f, hu * 0.13, -hv * 0.61, hu * 0.87, hv * 0.67, topR + 0.004, 0.024, 0.014, darkSteel);
  // Elevated reflective glazed skybridge connecting both wings with opaque metal lid
  const brY = Y0 + FLOOR_H * 1.4;
  f.rbox(f.b.g, -hu * 0.11, -hv * 0.24, hu * 0.11, hv * 0.18, brY, FLOOR_H * 0.88, glass, { e: activeLit > 0 ? 0.22 : 0 });
  f.rbox(f.b.m, -hu * 0.11, -hv * 0.25, hu * 0.11, hv * 0.19, brY + FLOOR_H * 0.88 + 0.002, 0.016, darkSteel);
  // Rooftop photovoltaic arrays with lifted navy-blue PV cells
  f.rbox(f.b.g, -hu * 0.78, -hv * 0.62, -hu * 0.22, hv * 0.42, topL + 0.005, 0.014, wc(rgb('#3b5e86')));
  f.rbox(f.b.g, hu * 0.22, -hv * 0.48, hu * 0.78, hv * 0.52, topR + 0.005, 0.014, wc(rgb('#3b5e86')));

  detail(f, () => {
    if (!boarded) {
      fountain(f, 0, hv * 0.72, 0.068, Y0, activeLit > 0);
      f.tree(-hu * 0.72, hv * 0.8, 0.46, 0.14, false, Y0);
    }
  });
}

/** 21. Limestone Cloister Office Court: U-shaped classical limestone professional chambers framing a fountain court. */
export function buildCourtyardLawChambers(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 373);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4bca8')), 0, Y0);
  const lime = wc(rgb('#e6dec8'));
  const slate = wc(rgb('#5d857c'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.64;
  // Back 3-story main range + two 2-story flanking wings (office schedule + classical ridge cupola)
  const topBack = windowedBlock(f, u0, v0, u1, -hv * 0.14, Y0, 3, {
    wall: lime, trim: wc(rgb('#f4efe2')), roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed);
  pitchedRoof(f, u0, v0, u1, -hv * 0.14, topBack, 0.08, slate, { kind: 'hip', overhang: 0.014, trim: wc(rgb('#f4efe2')) });
  f.rbox(f.b.s, -0.075, -hv * 0.54, 0.075, -hv * 0.38, topBack + 0.075, 0.056, lime);
  f.hip(f.b.s, 0, topBack + 0.133, -hv * 0.46, 0.18, 0.18, 0.044, slate);

  const wingW = (u1 - u0) * 0.28;
  const topL = windowedBlock(f, u0, -hv * 0.12, u0 + wingW, v1, Y0, 2, {
    wall: lime, trim: wc(rgb('#f4efe2')), roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed + 13);
  const topR = windowedBlock(f, u1 - wingW, -hv * 0.12, u1, v1, Y0, 2, {
    wall: lime, trim: wc(rgb('#f4efe2')), roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, office: true,
  }, seed + 29);
  pitchedRoof(f, u0, -hv * 0.12, u0 + wingW, v1, topL, 0.065, slate, { kind: 'hip', overhang: 0.012, trim: wc(rgb('#f4efe2')) });
  pitchedRoof(f, u1 - wingW, -hv * 0.12, u1, v1, topR, 0.065, slate, { kind: 'hip', overhang: 0.012, trim: wc(rgb('#f4efe2')) });

  // Central courtyard fountain
  fountain(f, 0, hv * 0.28, 0.085, Y0 + 0.004, !boarded && activeLit > 0);
  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.34, hv * 0.78, Y0, 0.085, activeLit > 0);
      lampPost(f, hu * 0.34, hv * 0.78, Y0, 0.085, activeLit > 0);
    }
  });
}

/** 22. Bunker-Grade Colocation Vault: ribbed precast concrete fortress with rooftop chillers & cyan telemetry beacon. */
export function buildTier4EdgeDataVault(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 379);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#4d535a')), 0, Y0);
  const conc = wc(rgb('#bcb3a2'));
  const dark = wc(rgb('#566878'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.44;
  const h = FLOOR_H * 2.55;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, conc, { top: dark });
  // Vertical acoustic concrete fins along street & side facades
  for (let i = 0; i < 6; i++) {
    const fu = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 5);
    f.rbox(f.b.s, fu - 0.016, v1 + 0.002, fu + 0.016, v1 + 0.036, Y0 + 0.01, h - 0.02, shade(conc, 0.92));
  }
  for (let i = 0; i < 4; i++) {
    const fv = v0 + 0.1 + i * ((v1 - v0 - 0.2) / 3);
    f.rbox(f.b.s, u1 + 0.002, fv - 0.016, u1 + 0.028, fv + 0.016, Y0 + 0.01, h - 0.02, shade(conc, 0.92));
    f.rbox(f.b.s, u0 - 0.028, fv - 0.016, u0 - 0.002, fv + 0.016, Y0 + 0.01, h - 0.02, shade(conc, 0.92));
  }
  // Security entry vestibule with cantilevered steel canopy, biometric glass strip & self-colored cyan telemetry LED (3.88)
  f.rbox(f.b.s, -hu * 0.28, v1 + 0.038, hu * 0.28, v1 + 0.16, Y0, FLOOR_H * 0.96, dark);
  f.rbox(f.b.m, -hu * 0.32, v1 + 0.038, hu * 0.32, v1 + 0.22, Y0 + FLOOR_H * 0.96 + 0.002, 0.014, wc(rgb('#788490')));
  f.face(f.b.g, 0, v1 + 0.16, 0, 1, -hu * 0.18, hu * 0.18, Y0 + 0.014, Y0 + FLOOR_H * 0.76, dayGlassTint(OFFICE_GLASS, COOL_LED, activeLit > 0, 0.15), activeLit > 0 ? 0.21 : 0, 0.004);
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.04, v1 + 0.038, u1 - 0.04, v1 + 0.052, Y0 + h - 0.035, 0.018, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, u0 + 0.04, v1 + 0.038, u1 - 0.04, v1 + 0.052, Y0 + h - 0.035, 0.018, wc(rgb('#4d5a66')));
  }
  // Rooftop steel chiller dunnage frame, coolant header manifold & cooling chiller banks
  const ry = Y0 + h + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.028, 0.018, conc);
  f.rbox(f.b.m, u0 + 0.1, -hv * 0.34, u1 - 0.1, -hv * 0.1, ry, 0.014, dark);
  f.hcylU(f.b.m, u0 + 0.12, u1 - 0.12, -hv * 0.06, ry + 0.048, 0.014, wc(rgb('#8896a2')), 8);
  for (let i = 0; i < 4; i++) {
    const cu = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 3);
    f.cyl(f.b.m, cu, ry + 0.016, -hv * 0.22, 0.045, 0.072, wc(rgb('#7e8a96')), 8);
  }

  detail(f, () => {
    // Anti-ram security bollards & perimeter fence
    for (let i = 0; i < 5; i++) {
      const bu = -hu * 0.42 + i * (hu * 0.21);
      f.cyl(f.b.m, bu, Y0, hv * 0.72, 0.012, 0.036, wc(rgb('#6b747d')), 6);
    }
    fence(f, -hu + 0.04, hv * 0.62, hu - 0.04, hv - 0.04, 0.044, dark, 0.18, Y0);
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 23. Modular Liquid-Cooled AI Campus: dual prefab server halls linked by coolant gantry, fin arrays & ops bridge. */
export function buildModularServerCampus(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 383);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#525860')), 0, Y0);
  const silver = wc(rgb('#d4dce2'));
  const slate = wc(rgb('#8499a8'));
  const cyan = rgb('#5ce4ff');

  // Twin parallel liquid-cooled server halls + perimeter parapets
  const h = FLOOR_H * 2.05;
  f.rbox(f.b.s, -hu * 0.88, -hv * 0.78, -hu * 0.1, hv * 0.54, Y0, h, silver, { top: slate });
  f.rbox(f.b.s, hu * 0.1, -hv * 0.78, hu * 0.88, hv * 0.54, Y0, h, silver, { top: slate });
  // Central reflective glazed operations & telemetry bridge with opaque metal roof cap
  const opsY = Y0 + FLOOR_H * 0.8;
  const opsH = FLOOR_H * 1.1;
  f.rbox(f.b.g, -hu * 0.09, -hv * 0.22, hu * 0.09, hv * 0.28, opsY, opsH, dayGlassTint(OFFICE_GLASS, COOL_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.22 : 0 });
  f.rbox(f.b.m, -hu * 0.095, -hv * 0.23, hu * 0.095, hv * 0.29, opsY + opsH + 0.002, 0.018, silver);
  // Overhead stainless coolant manifold pipes + rooftop parapets & dry-cooler fins
  const ry = Y0 + h + 0.004;
  parapet(f, -hu * 0.87, -hv * 0.77, -hu * 0.11, hv * 0.53, ry, 0.022, 0.014, silver);
  parapet(f, hu * 0.11, -hv * 0.77, hu * 0.87, hv * 0.53, ry, 0.022, 0.014, silver);
  f.rbox(f.b.m, -hu * 0.48, -hv * 0.52, hu * 0.48, -hv * 0.42, ry + 0.015, 0.026, wc(rgb('#8c98a4')));
  for (const side of [-hu * 0.48, hu * 0.48]) {
    for (let i = 0; i < 3; i++) {
      const fv = -hv * 0.34 + i * (hv * 0.32);
      f.rbox(f.b.m, side - 0.12, fv - 0.045, side + 0.12, fv + 0.045, ry, 0.06, wc(rgb('#788694')));
    }
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.84, hv * 0.544, -hu * 0.14, hv * 0.558, Y0 + h - 0.036, 0.016, cyan, { e: 3.88 });
    f.rbox(f.b.e, hu * 0.14, hv * 0.544, hu * 0.84, hv * 0.558, Y0 + h - 0.036, 0.016, cyan, { e: 3.88 });
  } else {
    f.rbox(f.b.m, -hu * 0.84, hv * 0.544, -hu * 0.14, hv * 0.558, Y0 + h - 0.036, 0.016, slate);
    f.rbox(f.b.m, hu * 0.14, hv * 0.544, hu * 0.84, hv * 0.558, Y0 + h - 0.036, 0.016, slate);
  }

  detail(f, () => {
    if (!boarded) car(f, 0, hv * 0.76, false, silver, Y0);
  });
  panes(f, hu * 0.88, (-hv * 0.78 + hv * 0.54) / 2, 1, 0, -hv * 0.56, hv * 0.56, Y0 + FLOOR_H * 0.5, Y0 + FLOOR_H * 1.35, 4, wc(rgb('#46687e')));
  signBoard(f, -hu * 0.49, hv * 0.54, 0, 1, -0.11, 0.11, Y0 + FLOOR_H * 0.9, Y0 + FLOOR_H * 1.3, wc(rgb('#1f7189')), silver, 3);
  stripes(f, -hu * 0.8, hu * 0.8, hv * 0.57, hv * 0.6, Y0 + 0.0025, 2, 0.24, wc(rgb('#e8c84a')));
}

/** 24. Wedge-Prow Corner Office Block: chamfered wedge prow facade, rhythmic terracotta piers & sculpted crown. */
export function buildFlatironCornerOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 389);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c8882')), 0, Y0);
  const terra = wc(rgb('#d8c4a4'));
  const trim = wc(rgb('#f0e6d2'));
  const roof = wc(rgb('#525860'));

  const fl = lot.level >= 3 ? 9 : lot.level >= 2 ? 6 : 4;
  // Stepped classical wedge office: wide anchor + narrowing prow + core parapets & mechanical penthouse
  const topBack = windowedBlock(f, -hu * 0.84, -hv * 0.8, hu * 0.84, -hv * 0.06, Y0, fl, {
    wall: terra, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true, piers: true, shop: true,
  }, seed);
  const topMid = windowedBlock(f, -hu * 0.62, -hv * 0.02, hu * 0.62, hv * 0.36, Y0, fl, {
    wall: terra, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true, piers: true,
  }, seed + 19);
  const topProw = windowedBlock(f, -hu * 0.34, hv * 0.4, hu * 0.34, hv * 0.74, Y0, fl, {
    wall: terra, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, office: true, piers: true,
  }, seed + 37);
  // Sculpted classical cornice, rooftop mechanical penthouse & glowing prow crown lantern
  cornice(f, -hu * 0.34, hv * 0.4, hu * 0.34, hv * 0.74, topProw + 0.002, trim, 0.018, 0.022);
  parapet(f, -hu * 0.82, -hv * 0.78, hu * 0.82, -hv * 0.08, topBack + 0.004, 0.028, 0.016, trim);
  parapet(f, -hu * 0.6, 0, hu * 0.6, hv * 0.34, topMid + 0.004, 0.024, 0.014, trim);
  f.rbox(f.b.s, -hu * 0.42, -hv * 0.64, hu * 0.42, -hv * 0.24, topBack + 0.004, 0.068, terra, { top: roof });
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, topProw + 0.028, hv * 0.57, 0.055, 0.065, WARM_SIGN, 8, 0.055, undefined, 2.85);
  } else {
    f.cyl(f.b.s, 0, topProw + 0.028, hv * 0.57, 0.055, 0.065, trim, 8);
  }

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.68, hv * 0.76, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.68, hv * 0.76, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 25. Diagrid Exoskeleton Office: sleek glass mid-rise wrapped in metallic cross-bracing & recessed sky-deck. */
export function buildDiagridGlassMidrise(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 397);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787e86')), 0, Y0);
  const metal = wc(rgb('#cfd8e0'));
  const glass = dayGlassTint(wc(rgb('#4d7f9c')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.66;
  const fl = lot.level >= 3 ? 9 : lot.level >= 2 ? 6 : 4;
  const h = fl * FLOOR_H;
  // Glazed curtain-wall shaft (routed to f.b.g with office emissive band 0.18 + opaque roof deck cap!)
  f.rbox(f.b.g, u0, v0, u1, v1, Y0, h, glass, { e: activeLit > 0 ? 0.18 : 0 });
  const winYs: number[] = [];
  for (let k = 0; k < fl; k++) winYs.push(Y0 + k * FLOOR_H + 0.024);
  windowsAround(f, u0, v0, u1, v1, winYs, seed, { lit: activeLit, winH: 0.036, office: true });
  // Crisp exterior metallic exoskeleton columns, belt trusses & diagonal X-bracing
  for (const cu of [u0, 0, u1]) {
    f.box(f.b.m, cu, Y0, v1 + 0.012, 0.022, h + 0.01, 0.018, metal);
    f.box(f.b.m, cu, Y0, v0 - 0.012, 0.022, h + 0.01, 0.018, metal);
  }
  for (let k = 2; k <= fl; k += 2) {
    const yBot = Y0 + (k - 2) * FLOOR_H;
    const yTop = Y0 + k * FLOOR_H;
    if (k < fl) {
      f.rbox(f.b.m, u0 - 0.015, v0 - 0.015, u1 + 0.015, v1 + 0.015, yTop - 0.018, 0.018, metal);
    }
    // Real diagonal X-bracing struts across street (+v) face
    emitStrut(f, f.b.m, [u0, yBot, v1 + 0.014], [0, yTop, v1 + 0.014], 0.012, metal);
    emitStrut(f, f.b.m, [0, yBot, v1 + 0.014], [u0, yTop, v1 + 0.014], 0.012, metal);
    emitStrut(f, f.b.m, [0, yBot, v1 + 0.014], [u1, yTop, v1 + 0.014], 0.012, metal);
    emitStrut(f, f.b.m, [u1, yBot, v1 + 0.014], [0, yTop, v1 + 0.014], 0.012, metal);
  }
  // Full opaque roof deck slab covering the f.b.g shaft + recessed parapet & mechanical crown
  const deckY = Y0 + h + 0.002;
  f.rbox(f.b.s, u0, v0, u1, v1, deckY, 0.018, metal, { top: wc(rgb('#525a64')) });
  const ry = deckY + 0.02;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.03, 0.016, metal);
  f.rbox(f.b.m, -hu * 0.42, -hv * 0.38, hu * 0.42, hv * 0.28, ry, 0.075, wc(rgb('#8896a4')));
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.42, hv * 0.284, hu * 0.42, hv * 0.298, ry + 0.05, 0.016, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, -hu * 0.42, hv * 0.284, hu * 0.42, hv * 0.298, ry + 0.05, 0.016, wc(rgb('#52606e')));
  }

  detail(f, () => {
    if (!boarded) {
      f.tree(-hu * 0.72, hv * 0.82, 0.46, 0.14, false, Y0);
      f.tree(hu * 0.72, hv * 0.82, 0.46, 0.14, false, Y0);
    }
  });
}

/** 26. Art Deco Terracotta Office Plaza: fluted terracotta & bronze mid-rise stepping inward to frosted-glass lantern. */
export function buildSteppedTerracottaOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 401);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b948a')), 0, Y0);
  const terra = wc(rgb('#c88262'));
  const bronze = wc(rgb('#9c7842'));
  const darkRoof = wc(rgb('#4e555e'));

  // Tier 1 podium + Tier 2 setback shaft + Tier 3 reflective frosted-glass crown lantern
  const fl2 = lot.level >= 3 ? 6 : 3;
  const y1 = windowedBlock(f, -hu * 0.86, -hv * 0.8, hu * 0.86, hv * 0.66, Y0, 3, {
    wall: terra, trim: bronze, roof: darkRoof, lit: activeLit, boarded, parapet: false, clutter: false, office: true, piers: true, shop: true,
  }, seed);
  parapet(f, -hu * 0.85, -hv * 0.79, hu * 0.85, hv * 0.65, y1 + 0.004, 0.024, 0.016, bronze);

  const y2 = windowedBlock(f, -hu * 0.64, -hv * 0.58, hu * 0.64, hv * 0.44, y1 + 0.005, fl2, {
    wall: terra, trim: bronze, roof: darkRoof, lit: activeLit, boarded, parapet: false, clutter: false, office: true, piers: true, entrance: false,
  }, seed + 23);
  parapet(f, -hu * 0.63, -hv * 0.57, hu * 0.63, hv * 0.43, y2 + 0.004, 0.024, 0.016, bronze);

  // Frosted-glass illuminated Art Deco crown lantern (subtle dayGlassTint by day, steady architectural glow at night)
  const y3 = y2 + 0.005;
  const lanternGlass = dayGlassTint(wc(rgb('#7894a4')), WARM_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.g, -hu * 0.34, -hv * 0.32, hu * 0.34, hv * 0.22, y3, 0.11, lanternGlass, { e: activeLit > 0 ? 2.78 : 0 });
  f.rbox(f.b.m, -hu * 0.36, -hv * 0.34, hu * 0.36, hv * 0.24, y3 + 0.112, 0.018, bronze);
  f.cyl(f.b.m, 0, y3 + 0.132, -hv * 0.05, 0.024, 0.11, bronze, 6, 0.005);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.82, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.82, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 27. Botanical Tea House & Patisserie: octagonal iron-and-glass garden pavilion with tiered skylight & terrace. */
export function buildBotanicalTeaHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 403);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bfa8')), 0, Y0);
  const sage = wc(rgb('#4d7668'));
  const cream = wc(rgb('#f0eadc'));
  const glass = dayGlassTint(wc(rgb('#6fa4b4')), WARM_LIT, activeLit > 0, 0.15);
  const r = Math.min(hu, hv) * 0.68;

  // Octagonal stone base + tall glazed conservatory tea-room + tiered pagoda glass roof
  f.cyl(f.b.s, 0, Y0, -hv * 0.08, r * 1.04, 0.036, cream, 8);
  f.cyl(f.b.g, 0, Y0 + 0.038, -hv * 0.08, r * 0.92, FLOOR_H * 1.45, glass, 8, r * 0.92, sage, activeLit > 0 ? 0.21 : 0);
  // Crisp sage cornice ring + two-tier octagonal glass cupola roof
  const rY = Y0 + 0.038 + FLOOR_H * 1.45 + 0.002;
  f.cyl(f.b.s, 0, rY, -hv * 0.08, r * 1.02, 0.022, sage, 8);
  f.cyl(f.b.g, 0, rY + 0.024, -hv * 0.08, r * 0.94, 0.072, glass, 8, r * 0.44, sage, activeLit > 0 ? 0.2 : 0);
  f.cyl(f.b.s, 0, rY + 0.098, -hv * 0.08, r * 0.46, 0.045, cream, 8);
  f.cyl(f.b.s, 0, rY + 0.145, -hv * 0.08, r * 0.5, 0.055, sage, 8, 0.02);
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, rY + 0.202, -hv * 0.08, 0.024, 0.024, WARM_SIGN, 6, 0.016, undefined, 2.85);
  } else {
    f.cyl(f.b.m, 0, rY + 0.202, -hv * 0.08, 0.024, 0.024, wc(rgb('#9b8658')), 6, 0.016);
  }
  // Striped front garden tea-patio awning
  stripedAwning(f, 0, -r * 0.56, r * 0.56, hv * 0.42, Y0 + FLOOR_H * 0.96, 0.08, sage, cream, 0.022);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.68, 0.48, 0.15, false, Y0);
    f.tree(hu * 0.72, hv * 0.68, 0.48, 0.15, false, Y0);
    if (!boarded) bench(f, 0, hv * 0.76, true, Y0);
  });
}

/** 28. Grand Art Deco Cinema & Theater: stepped polychrome terracotta facade, glowing marquee blade & ticket booth. */
export function buildFlagshipCinemaPalace(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 407);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#646870')), 0, Y0);
  const cream = wc(rgb('#ebe0c8'));
  const teal = wc(rgb('#2d747a'));
  const crimson = wc(rgb('#a83238'));
  const gold = wc(rgb('#d4a84c'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.48;
  const h = FLOOR_H * 2.75;
  // Auditorium massing + gold cornice band + stepped Art Deco front parapet with 3 gold crown fins + rear fly-tower
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cream, { top: wc(rgb('#525860')) });
  cornice(f, u0, v0, u1, v1, Y0 + h - 0.02, gold, 0.014, 0.014);
  f.rbox(f.b.s, -hu * 0.46, v1 - 0.08, hu * 0.46, v1, Y0 + h + 0.002, 0.11, teal, { top: gold });
  for (const fu of [-hu * 0.28, 0, hu * 0.28]) {
    f.rbox(f.b.m, fu - 0.014, v1 - 0.06, fu + 0.014, v1 + 0.006, Y0 + h + 0.114, fu === 0 ? 0.056 : 0.038, gold);
  }
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.09, Y0 + h + 0.004, 0.028, 0.016, cream);
  f.rbox(f.b.s, -hu * 0.44, v0 + 0.06, hu * 0.44, v0 + 0.34, Y0 + h + 0.004, 0.095, cream, { top: teal });
  for (const pu of [-hu * 0.66, -hu * 0.36, hu * 0.36, hu * 0.66]) {
    f.rbox(f.b.s, pu - 0.02, v1 + 0.002, pu + 0.02, v1 + 0.024, Y0 + 0.02, h - 0.04, teal);
  }
  // 4 fluted teal pilasters articulating both auditorium side flanks
  for (let i = 0; i < 4; i++) {
    const pv = v0 + 0.12 + i * ((v1 - v0 - 0.24) / 3);
    f.rbox(f.b.s, u0 - 0.018, pv - 0.018, u0 - 0.002, pv + 0.018, Y0 + 0.02, h - 0.04, teal);
    f.rbox(f.b.s, u1 + 0.002, pv - 0.018, u1 + 0.018, pv + 0.018, Y0 + 0.02, h - 0.04, teal);
  }
  // Backlit poster vitrines flanking the ticket kiosk
  const vitGlass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);
  for (const vu of [-hu * 0.32, hu * 0.32]) {
    f.face(f.b.g, vu, v1, 0, 1, -0.055, 0.055, Y0 + 0.025, Y0 + 0.095, vitGlass, activeLit > 0 ? 0.22 : 0, 0.005);
  }
  // Cantilevered theater marquee canopy + brass suspension tie-rods + ticket kiosk
  f.rbox(f.b.s, -hu * 0.58, v1 + 0.004, hu * 0.58, v1 + 0.18, Y0 + FLOOR_H * 1.05, 0.042, crimson, { top: gold });
  for (const tu of [-hu * 0.44, hu * 0.44]) {
    emitStrut(f, f.b.m, [tu, Y0 + FLOOR_H * 1.72, v1 + 0.008], [tu, Y0 + FLOOR_H * 1.09, v1 + 0.16], 0.006, gold);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.52, v1 + 0.184, hu * 0.52, v1 + 0.198, Y0 + FLOOR_H * 1.06, 0.032, WARM_SIGN, { e: 1.15 });
  } else {
    f.rbox(f.b.s, -hu * 0.52, v1 + 0.184, hu * 0.52, v1 + 0.198, Y0 + FLOOR_H * 1.06, 0.032, wc(rgb('#b8ab92')));
  }
  // Soaring vertical illuminated marquee blade fin rising above roofline
  f.rbox(f.b.m, -0.026, v1 + 0.004, 0.026, v1 + 0.09, Y0 + FLOOR_H * 1.5, 0.28, teal);
  if (activeLit > 0) {
    f.rbox(f.b.e, -0.016, v1 + 0.092, 0.016, v1 + 0.106, Y0 + FLOOR_H * 1.55, 0.24, rgb('#ff74a8'), { e: 1.2 });
  } else {
    f.rbox(f.b.m, -0.016, v1 + 0.092, 0.016, v1 + 0.106, Y0 + FLOOR_H * 1.55, 0.24, wc(rgb('#784c60')));
  }
  // Central brass & glass ticket kiosk underneath marquee
  f.rbox(f.b.m, -0.075, v1 + 0.03, 0.075, v1 + 0.12, Y0, 0.034, gold);
  f.rbox(f.b.g, -0.068, v1 + 0.034, 0.068, v1 + 0.116, Y0 + 0.036, 0.042, vitGlass, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, -0.078, v1 + 0.026, 0.078, v1 + 0.124, Y0 + 0.08, 0.014, gold);
  void seed;

  detail(f, () => {
    // Crimson red-carpet runner & brass velvet-rope stanchions
    pad(f, -0.09, v1 + 0.13, 0.09, hv - 0.04, crimson, Y0, 0.004);
    for (const su of [-0.11, 0.11]) {
      for (const sv of [v1 + 0.16, hv - 0.08]) {
        f.cyl(f.b.m, su, Y0, sv, 0.008, 0.032, gold, 6);
      }
    }
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 29. Cantilevered Flagship Tech Store: floating white composite canopy over crystal-clear double-height display hall. */
export function buildGlassShowroomPavilion(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 411);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8ccc8')), 0, Y0);
  const white = wc(rgb('#f0f3f6'));
  const oak = wc(rgb('#c49862'));
  const glass = dayGlassTint(wc(rgb('#5c90a8')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.72, v1 = hv * 0.44;
  const h = FLOOR_H * 2.05;
  // Crystal-clear double-height structural glass pavilion walls + slim silver corner, front & side mullions + stainless entry frame
  const silver = wc(rgb('#c8d0d8'));
  f.rbox(f.b.g, u0, v0, u1, v1, Y0, h, glass, { e: activeLit > 0 ? 0.21 : 0 });
  for (const cu of [u0 - 0.004, u1 + 0.004]) {
    for (const cv of [v0 - 0.004, v1 + 0.004]) {
      f.box(f.b.m, cu, Y0 + 0.002, cv, 0.012, h - 0.004, 0.012, silver);
    }
  }
  for (const mu of [-hu * 0.26, hu * 0.26]) {
    f.rbox(f.b.m, mu - 0.005, v1 + 0.002, mu + 0.005, v1 + 0.01, Y0 + 0.002, h - 0.004, silver);
  }
  for (const mv of [v0 + (v1 - v0) * 0.33, v0 + (v1 - v0) * 0.67]) {
    f.rbox(f.b.m, u0 - 0.01, mv - 0.005, u0 - 0.002, mv + 0.005, Y0 + 0.002, h - 0.004, silver);
    f.rbox(f.b.m, u1 + 0.002, mv - 0.005, u1 + 0.01, mv + 0.005, Y0 + 0.002, h - 0.004, silver);
  }
  const entH = FLOOR_H * 0.94;
  f.rbox(f.b.m, -hu * 0.16, v1 + 0.004, -hu * 0.16 + 0.012, v1 + 0.02, Y0 + 0.002, entH, shade(silver, 0.9));
  f.rbox(f.b.m, hu * 0.16 - 0.012, v1 + 0.004, hu * 0.16, v1 + 0.02, Y0 + 0.002, entH, shade(silver, 0.9));
  f.rbox(f.b.m, -hu * 0.165, v1 + 0.004, hu * 0.165, v1 + 0.024, Y0 + entH + 0.004, 0.014, shade(silver, 0.92));
  // Signature floating cantilevered thin white roof plane with warm oak soffit rim + low white coping parapet
  f.rbox(f.b.s, u0 - 0.08, v0 - 0.08, u1 + 0.08, v1 + 0.12, Y0 + h + 0.002, 0.016, oak);
  f.rbox(f.b.s, u0 - 0.09, v0 - 0.09, u1 + 0.09, v1 + 0.13, Y0 + h + 0.02, 0.022, white);
  const rTopY = Y0 + h + 0.046;
  parapet(f, u0 - 0.085, v0 - 0.085, u1 + 0.085, v1 + 0.125, rTopY, 0.018, 0.014, white);
  // Rooftop metal-framed skylight well (office/commercial band 0.21) + louvered silver HVAC screen behind skylight
  f.rbox(f.b.m, -hu * 0.38, -hv * 0.34, hu * 0.38, hv * 0.16, rTopY, 0.018, wc(rgb('#a8b4be')));
  f.rbox(f.b.g, -hu * 0.34, -hv * 0.3, hu * 0.34, hv * 0.12, rTopY + 0.022, 0.012, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, -hu * 0.34, v0 - 0.01, hu * 0.34, -hv * 0.42, rTopY, 0.032, silver);
  for (let i = 0; i < 4; i++) {
    const lu = -hu * 0.28 + (i / 3) * (hu * 0.56);
    f.rbox(f.b.m, lu - 0.005, -hv * 0.418, lu + 0.005, -hv * 0.41, rTopY + 0.004, 0.024, shade(silver, 0.85));
  }
  fasciaSign(f, -hu * 0.28, hu * 0.28, v1 + 0.13, Y0 + h + 0.022, 0.018, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    for (const bu of [-hu * 0.56, -hu * 0.24, hu * 0.24, hu * 0.56]) {
      mooringBollard(f, bu, hv * 0.66, Y0, 0.85, silver);
    }
    f.tree(-hu * 0.74, hv * 0.78, 0.48, 0.15, false, Y0);
    f.tree(hu * 0.74, hv * 0.78, 0.48, 0.15, false, Y0);
    if (!boarded) bench(f, 0, hv * 0.78, true, Y0);
  });
  paint(f, -hu * 0.62, v1 + 0.15, hu * 0.62, v1 + 0.2, Y0 + 0.0025, oak);
}

/** 30. Stepped Sky-Terrace Office Tower: cascading commercial mid-rise with 3 planted sky-garden terrace setbacks. */
export function buildTerracedSkyPlazaOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 413);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#888e96')), 0, Y0);
  const silver = wc(rgb('#d8e0e6'));
  const glass = dayGlassTint(wc(rgb('#4c7c98')), COOL_LIT, activeLit > 0, 0.15);
  const turf = wc(rgb('#528644'));
  const darkRoof = wc(rgb('#4d555e'));

  const tiers = [
    { u0: -hu * 0.86, u1: hu * 0.86, v0: -hv * 0.8, v1: hv * 0.68, fl: 2 },
    { u0: -hu * 0.72, u1: hu * 0.78, v0: -hv * 0.76, v1: hv * 0.36, fl: 2 },
    { u0: -hu * 0.54, u1: hu * 0.66, v0: -hv * 0.72, v1: hv * 0.04, fl: lot.level >= 3 ? 5 : lot.level >= 2 ? 3 : 2 },
  ];
  let y = Y0;
  for (let i = 0; i < tiers.length; i++) {
    const t = tiers[i];
    const h = t.fl * FLOOR_H;
    // Glazed office shaft + crisp silver horizontal floor spandrels & opaque top roof
    f.rbox(f.b.g, t.u0, t.v0, t.u1, t.v1, y, h, glass, { e: activeLit > 0 ? 0.19 : 0 });
    f.rbox(f.b.s, t.u0 - 0.01, t.v0 - 0.01, t.u1 + 0.01, t.v1 + 0.01, y + h + 0.002, 0.018, silver, { top: darkRoof });
    const rowYList: number[] = [];
    for (let k = 0; k < t.fl; k++) rowYList.push(y + k * FLOOR_H + 0.026);
    windowsAround(f, t.u0, t.v0, t.u1, t.v1, rowYList, seed + i * 29, { lit: activeLit, winH: 0.04, office: true });
    // Framed planted sky-terrace on each exposed front setback step
    if (i < tiers.length - 1) {
      const next = tiers[i + 1];
      const stepY = y + h + 0.022;
      f.rbox(f.b.s, t.u0 + 0.04, next.v1 + 0.03, t.u1 - 0.04, t.v1 - 0.04, stepY, 0.02, silver);
      f.rbox(f.b.s, t.u0 + 0.07, next.v1 + 0.06, t.u1 - 0.07, t.v1 - 0.07, stepY + 0.022, 0.016, turf);
    }
    y += h + 0.022;
  }
  // Crisp parapet + rooftop mechanical penthouse with steady crown accent
  const topT = tiers[tiers.length - 1];
  parapet(f, topT.u0 + 0.01, topT.v0 + 0.01, topT.u1 - 0.01, topT.v1 - 0.01, y + 0.002, 0.026, 0.016, silver);
  f.rbox(f.b.m, topT.u0 + 0.14, topT.v0 + 0.12, topT.u1 - 0.14, topT.v1 - 0.12, y + 0.002, 0.075, wc(rgb('#7e8c98')));
  if (activeLit > 0) {
    f.rbox(f.b.e, topT.u0 + 0.16, topT.v1 - 0.118, topT.u1 - 0.16, topT.v1 - 0.104, y + 0.048, 0.016, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, topT.u0 + 0.16, topT.v1 - 0.118, topT.u1 - 0.16, topT.v1 - 0.104, y + 0.048, 0.016, wc(rgb('#52606e')));
  }

  detail(f, () => {
    if (!boarded) {
      f.tree(-hu * 0.72, hv * 0.82, 0.46, 0.14, false, Y0);
      lampPost(f, hu * 0.72, hv * 0.82, Y0, 0.09, activeLit > 0);
    }
  });
}

// ============================================================================
// CATALOG EXPORT (30 distinct commercial buildings)
// ============================================================================

export const COMMERCIAL_EXPANSION_VARIANTS: readonly ComIndVariantEntry[] = [
  // Food, hospitality & street retail (13) — calibrated across Age I (1), Age II (2-3), and Age III (4-5)
  { name: 'glassConservatoryBakery', label: 'Glass Conservatory Bakery', style: 'Iron & Glass Sunroom', fn: dressed(buildGlassConservatoryBakery, 'shop'), structures: ['bistro'], minEra: 2 },
  { name: 'rooftopRamenHouse', label: 'Lantern Noodle & Ramen House', style: 'Timber Izakaya Eatery', fn: dressed(buildRooftopRamenHouse, 'shop'), structures: ['bistro', 'tavern'], minEra: 1 },
  { name: 'coveredFarmersPavilion', label: 'Timber Truss Farmers Market', style: 'Timber Market Hall', fn: dressed(buildCoveredFarmersPavilion, 'shop'), structures: ['grocer', 'market'], minEra: 1 },
  { name: 'cornerBookshopCafe', label: 'Heritage Corner Bookshop & Café', style: 'Victorian Shopfront', fn: dressed(buildCornerBookshopCafe, 'shop'), structures: ['bistro', 'boutique_arcade'], minEra: 2 },
  { name: 'seafoodOysterMarket', label: 'Harbor Fish & Oyster Hall', style: 'Maritime Market Hall', fn: dressed(buildSeafoodOysterMarket, 'shop'), structures: ['grocer', 'market'], minEra: 1 },
  { name: 'vineyardWineBistro', label: 'Pergola Wine Bar & Enoteca', style: 'Mediterranean Enoteca', fn: dressed(buildVineyardWineBistro, 'shop'), structures: ['tavern', 'taproom', 'cocktail_bar'], minEra: 1 },
  { name: 'artDecoJazzLounge', label: 'Streamline Velvet Supper Club', style: 'Streamline Moderne', fn: dressed(buildArtDecoJazzLounge, 'shop'), structures: ['cocktail_bar', 'tavern'], minEra: 4 },
  { name: 'craftCoffeeRoastery', label: 'Industrial Brick Coffee Roastery', style: 'Loft Roastery', fn: dressed(buildCraftCoffeeRoastery, 'shop'), structures: ['bistro', 'taproom'], minEra: 2 },
  { name: 'luxuryWatchBoutique', label: 'Marble Flagship Luxury Boutique', style: 'Neoclassical Flagship', fn: dressed(buildLuxuryWatchBoutique, 'shop'), structures: ['boutique_arcade', 'department_store'], minEra: 3 },
  { name: 'retroRecordCinemaShop', label: 'Mid-Century Vinyl & Hi-Fi Emporium', style: 'Googie Mid-Century', fn: dressed(buildRetroRecordCinemaShop, 'shop'), structures: ['emporium', 'boutique_arcade'], minEra: 4 },
  { name: 'antiqueCurioEmporium', label: 'Victorian Iron-Front Emporium', style: 'Cast-Iron Commercial', fn: dressed(buildAntiqueCurioEmporium, 'shop'), structures: ['emporium', 'department_store'], minEra: 2 },
  { name: 'organicWholeFoodsHall', label: 'Timber-Canopy Organic Grocer', style: 'Biophilic Retail', fn: dressed(buildOrganicWholeFoodsHall, 'shop'), structures: ['grocer', 'market'], minEra: 4 },
  { name: 'botanicalTeaHouse', label: 'Botanical Tea House & Patisserie', style: 'Victorian Conservatory', fn: dressed(buildBotanicalTeaHouse, 'shop'), structures: ['bistro', 'tavern'], minEra: 2 },
  // Department stores, showrooms & banks (8)
  { name: 'atriumDepartmentFlagship', label: 'Skylit Atrium Department Store', style: 'Grand Atrium Retail', fn: dressed(buildAtriumDepartmentFlagship, 'shop'), structures: ['department_store'], minEra: 3 },
  { name: 'boatMarineShowroom', label: 'Coastal Yacht & Marine Showroom', style: 'Nautical Pavilion', fn: dressed(buildBoatMarineShowroom, 'shop'), structures: ['showroom'], minEra: 4 },
  { name: 'furnitureDesignGallery', label: 'Minimalist Design & Furniture Gallery', style: 'Contemporary Gallery', fn: dressed(buildFurnitureDesignGallery, 'shop'), structures: ['showroom', 'emporium'], minEra: 4 },
  { name: 'rotundaCivicBank', label: 'Domed Copper-Roof Savings Bank', style: 'Beaux-Arts Rotunda', fn: dressed(buildRotundaCivicBank, 'civic'), structures: ['bank'], minEra: 2 },
  { name: 'modernistVaultBank', label: 'Glass-Cube Private Bank', style: 'International Modern', fn: dressed(buildModernistVaultBank, 'civic'), structures: ['bank'], minEra: 4 },
  { name: 'alpineSkiOutfitters', label: 'Timber-Frame Outdoor Outfitters', style: 'Alpine Lodge Retail', fn: dressed(buildAlpineSkiOutfitters, 'shop'), structures: ['market', 'showroom', 'emporium'], minEra: 1 },
  { name: 'flagshipCinemaPalace', label: 'Grand Art Deco Cinema & Theater', style: 'Art Deco Picture Palace', fn: dressed(buildFlagshipCinemaPalace, 'shop'), structures: ['emporium', 'department_store', 'cocktail_bar'], minEra: 4 },
  { name: 'glassShowroomPavilion', label: 'Cantilevered Flagship Tech Store', style: 'Minimalist Glass Pavilion', fn: dressed(buildGlassShowroomPavilion, 'shop'), structures: ['showroom', 'boutique_arcade'], minEra: 4 },
  // Corporate campuses, tech hubs, data centers & offices (9)
  { name: 'sawtoothCreativeStudio', label: 'Creative Media & Design Campus', style: 'Adaptive Sawtooth Studio', fn: dressed(buildSawtoothCreativeStudio, 'shop'), structures: ['business_park'], minEra: 4 },
  { name: 'cantileverTechCampus', label: 'Cantilevered R&D Tech Campus', style: 'High-Tech Campus', fn: dressed(buildCantileverTechCampus, 'shop'), structures: ['business_park'], minEra: 4 },
  { name: 'courtyardLawChambers', label: 'Limestone Cloister Office Court', style: 'Classical Chambers', fn: dressed(buildCourtyardLawChambers, 'shop'), structures: ['business_park', 'bank'], minEra: 3 },
  { name: 'tier4EdgeDataVault', label: 'Bunker-Grade Colocation Vault', style: 'Precast Tech Fortress', fn: dressed(buildTier4EdgeDataVault, 'works'), structures: ['data_center'], minEra: 4 },
  { name: 'modularServerCampus', label: 'Modular Liquid-Cooled AI Campus', style: 'Hyperscale Compute', fn: dressed(buildModularServerCampus, 'works'), structures: ['data_center'], minEra: 4 },
  { name: 'flatironCornerOffice', label: 'Wedge-Prow Corner Office Block', style: 'Beaux-Arts Wedge Office', fn: dressed(buildFlatironCornerOffice, 'shop'), structures: ['office_tower', 'bank'], minEra: 3 },
  { name: 'diagridGlassMidrise', label: 'Diagrid Exoskeleton Office', style: 'Structural Diagrid', fn: dressed(buildDiagridGlassMidrise, 'shop'), structures: ['office_tower', 'business_park'], minEra: 4 },
  { name: 'steppedTerracottaOffice', label: 'Art Deco Terracotta Office Plaza', style: 'Art Deco Setback', fn: dressed(buildSteppedTerracottaOffice, 'shop'), structures: ['office_tower'], minEra: 4 },
  { name: 'terracedSkyPlazaOffice', label: 'Stepped Sky-Terrace Office Tower', style: 'Biophilic Commercial Tower', fn: dressed(buildTerracedSkyPlazaOffice, 'shop'), structures: ['office_tower', 'business_park'], minEra: 4 },
  // +40 Expansion Wave 2 (reaching 70 Commercial)
  ...COMMERCIAL_EXPANSION_2_VARIANTS,
];
