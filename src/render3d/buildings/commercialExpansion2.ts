/**
 * Commercial Architecture Expansion Catalog II (40 distinct 3D commercial buildings).
 *
 * Covers food, hospitality & street retail (16), department stores, showrooms, entertainment & banks (12),
 * and offices, tech parks & data centers (12) across all 14 zoned commercial structure types.
 *
 * Art-direction & renderer invariants:
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`); zero `THREE.Mesh`, zero `Math.random()`.
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`, `0 <= y < 2.75`) for 1x1..4x4 lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`); distinct Y stacking >= 0.004; `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`); every lit building emits `e > 0`.
 *   - Daytime glass in `f.b.g` via `dayGlassTint(base, WARM_LIT|COOL_LIT, on, 0.15)` with `office: true`
 *     (`0.14–0.225`) and opaque roof caps on vertical glazed volumes; cool LEDs use self-colored `e = 3.88`.
 *   - Dark iron/slate/steel lifted >= #464e58; 5th-facade rooftops articulated; fine props inside `detail()`.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  barrelRibU,
  barrelRibV,
  bench,
  car,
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
  pitchedRoof,
  plinth,
  portico,
  shopfrontUnits,
  steppedGable,
  stripedAwning,
  waterTank,
  weatherCol,
  windowedBlock,
  windowsAround,
  type Lot,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { paint, signBoard, stripes } from './civicKit.ts';
import { dayGlassTint, emitStrut, COOL_LIT, WARM_LIT } from './world/shared.ts';
import type { ComIndVariantEntry } from './commercialIndustrialVariants.ts';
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
const EMERALD_LED = rgb('#8ef2cf');
const AQUA_POOL = rgb('#5cc6dc');
const OFFICE_GLASS = rgb('#4f7c94');
const DARK_HOUSING = rgb('#4b5664');

function mkCtx(lot: Lot, prime: number, salt = 583): CCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 47;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 23, k * 29 + 13, salt),
  };
}

/** Steady backlit architectural fascia sign bar (never flickers; self-colored 3.88 for cool LEDs). */
function fasciaSign(
  f: Lot['f'],
  u0: number,
  u1: number,
  vEdge: number,
  y: number,
  h: number,
  col: RGB,
  lit: number,
  emissive = 2.88
): void {
  if (lit > 0) {
    f.rbox(f.b.e, u0, vEdge + 0.004, u1, vEdge + 0.018, y, h, col, { e: emissive });
  } else {
    f.rbox(f.b.m, u0, vEdge + 0.004, u1, vEdge + 0.018, y, h, DARK_HOUSING);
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
  f.rbox(f.b.m, u0 - 0.004, vm - 0.007, u1 + 0.004, vm + 0.007, ry - 0.003, 0.011, frameCol);
}

// ============================================================================
// GROUP A: FOOD, HOSPITALITY & STREET RETAIL (16)
// ============================================================================

/** 1. Parisian Corner Brasserie: Haussmannian limestone corner cafe with mansard dormers, brass awnings & twin flues. */
export function buildParisianCornerBrasserie(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 701, 581);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4bba8')), 0, Y0);
  const stone = wc(rgb('#ece3d0'));
  const trim = wc(rgb('#dfd4be'));
  const slate = wc(rgb('#6b87a3'));
  const burgundy = wc(rgb('#8c2c38'));
  const brass = wc(rgb('#c9a452'));
  const glass = dayGlassTint(wc(rgb('#547b92')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.78, v0 = -hv * 0.78, v1 = hv * 0.44;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stone,
    trim,
    roof: slate,
    shop: true,
    shopUnits: false,
    awning: burgundy,
    lit: activeLit,
    boarded,
    clutter: false,
    office: true,
  }, seed);

  // Signature circular Haussmann corner bay turret on front-right corner
  const tr = Math.min(hu, hv) * 0.24;
  const tu = u1 - tr * 0.35, tv = v1 - tr * 0.35;
  f.cyl(f.b.s, tu, Y0, tv, tr, topY - Y0 - 0.004, trim, 10);
  f.cyl(f.b.g, tu, Y0 + 0.03, tv, tr + 0.004, FLOOR_H * 0.95, glass, 10, tr + 0.004, undefined, activeLit > 0 ? 0.21 : 0);
  f.cyl(f.b.s, tu, Y0 + 0.03 + FLOOR_H * 0.95 + 0.002, tv, tr + 0.01, 0.016, trim, 10);
  f.cyl(f.b.s, tu, topY + 0.004, tv, tr * 1.06, 0.09, slate, 10, tr * 0.14);
  f.cyl(f.b.m, tu, topY + 0.096, tv, 0.012, 0.036, brass, 6, 0.004);

  // Mansard zinc roof over main block + core limestone chimney flues (outside detail for LOD height parity)
  const mTop = mansard(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, topY + 0.004, 0.11, slate, activeLit, seed + 3);
  f.rbox(f.b.s, u0 + 0.1, v0 + 0.08, u0 + 0.18, v0 + 0.16, mTop + 0.004, 0.055, stone);
  f.rbox(f.b.s, u0 + 0.32, v0 + 0.08, u0 + 0.4, v0 + 0.16, mTop + 0.004, 0.055, stone);

  // Burgundy & cream striped cafe awnings + gilded brasserie fascia bar
  const awDepth = Math.min(0.085, hv - 0.06 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - tr * 1.15, v1 + 0.005, Y0 + FLOOR_H * 1.04, awDepth, burgundy, stone, 0.022);
  }
  fasciaSign(f, u0 + 0.08, u1 - tr * 1.2, v1 + 0.002, Y0 + FLOOR_H * 1.12, 0.026, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    // Terracotta flue pots on the twin chimneys
    f.cyl(f.b.s, u0 + 0.14, mTop + 0.061, v0 + 0.12, 0.016, 0.018, wc(rgb('#b56444')), 6);
    f.cyl(f.b.s, u0 + 0.36, mTop + 0.061, v0 + 0.12, 0.016, 0.018, wc(rgb('#b56444')), 6);
    if (!boarded) {
      emitFrontageProp(f, u0 + 0.14, hv * 0.72, Y0, 'cafe', burgundy);
      emitFrontageProp(f, 0, hv * 0.72, Y0, 'cafe', burgundy);
      emitFrontageProp(f, hu * 0.56, hv * 0.74, Y0, 'planter', brass);
      lampPost(f, -hu * 0.72, hv * 0.74, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 2. Bavarian Timber Biergarten Hall: steep half-timber alpine tavern with balcony & warm lantern beer garden. */
export function buildBavarianTimberBiergarten(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 709, 582);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c5b89e')), 0, Y0);
  const plaster = wc(rgb('#f0e5cf'));
  const timber = wc(rgb('#6b4830'));
  const tile = wc(rgb('#b4543c'));
  const stone = wc(rgb('#9b9588'));
  const glass = dayGlassTint(wc(rgb('#587686')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.24;
  const baseH = FLOOR_H * 1.1;
  const upperH = FLOOR_H * 1.15;
  // Stone ground-floor bierhalle + half-timbered upper gable hall
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, baseH, stone);
  f.rbox(f.b.s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, Y0 + baseH + 0.004, upperH, plaster);

  // Exposed dark-oak timber posts & tie beam on front & sides (proud of plaster, strict Y clearance)
  const postY = Y0 + baseH + 0.008;
  const postH = upperH - 0.012;
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + (i / 4) * (u1 - u0);
    f.rbox(f.b.s, pu - 0.011, v1 + 0.014, pu + 0.011, v1 + 0.026, postY, postH, timber);
  }
  f.rbox(f.b.s, u0 - 0.014, v1 + 0.014, u1 + 0.014, v1 + 0.028, Y0 + baseH + upperH - 0.014, 0.016, timber);

  // Warm tavern windows ground + upper
  const rowList = [Y0 + 0.032, Y0 + baseH + 0.034];
  windowsAround(f, u0, v0, u1, v1, rowList, seed, { lit: activeLit, winH: 0.056, col: glass, office: true, sill: timber });

  // Steep pitched terracotta alpine roof + projecting front timber balcony
  const roofY = Y0 + baseH + upperH + 0.008;
  const ridgeY = pitchedRoof(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, roofY, 0.19, tile, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.028,
    gableWall: plaster,
    trim: timber,
  });
  // Core hearth chimney rising cleanly from rear slope
  f.rbox(f.b.s, u0 + 0.14, v0 + 0.1, u0 + 0.21, v0 + 0.17, roofY + 0.06, ridgeY - roofY + 0.02, stone);

  // Front overhanging wood balcony & Biergarten pergola framing the front patio
  f.rbox(f.b.s, -hu * 0.42, v1 + 0.018, hu * 0.42, v1 + 0.095, Y0 + baseH + 0.004, 0.018, timber);
  f.rbox(f.b.s, -hu * 0.42, v1 + 0.082, hu * 0.42, v1 + 0.096, Y0 + baseH + 0.026, 0.036, timber);

  // Outdoor Biergarten timber pergola posts + crossbars + warm glowing beer-garden lanterns
  const pV0 = v1 + 0.14, pV1 = hv - 0.1;
  const pH = 0.115;
  for (const pu of [-hu * 0.66, hu * 0.66]) {
    f.box(f.b.s, pu, Y0, pV0, 0.022, pH, 0.022, timber);
    f.box(f.b.s, pu, Y0, pV1, 0.022, pH, 0.022, timber);
    f.rbox(f.b.s, pu - 0.014, pV0 - 0.01, pu + 0.014, pV1 + 0.01, Y0 + pH + 0.004, 0.016, timber);
  }
  f.rbox(f.b.s, -hu * 0.68, pV1 - 0.012, hu * 0.68, pV1 + 0.012, Y0 + pH + 0.022, 0.014, timber);
  for (const lu of [-hu * 0.36, 0, hu * 0.36]) {
    if (activeLit > 0) {
      f.cyl(f.b.e, lu, Y0 + pH - 0.016, pV1, 0.016, 0.024, WARM_SIGN, 6, 0.016, undefined, 2.85);
    } else {
      f.cyl(f.b.s, lu, Y0 + pH - 0.016, pV1, 0.016, 0.024, wc(rgb('#8c8274')), 6);
    }
  }

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.62, 0.42, 0.22, false, Y0);
    if (!boarded) {
      bench(f, -hu * 0.24, (pV0 + pV1) * 0.5, true, Y0);
      bench(f, hu * 0.24, (pV0 + pV1) * 0.5, true, Y0);
      emitFrontageProp(f, hu * 0.66, hv * 0.76, Y0, 'planter', timber);
    }
  });
}

/** 3. Wood-Fired Brick Pizzeria: warm Tuscan brick osteria with domed clay pizza oven apse & brick oven flue. */
export function buildWoodFiredBrickPizzeria(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 719, 583);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8b69c')), 0, Y0);
  const brick = wc(rgb('#b5563c'));
  const cream = wc(rgb('#f0e2c8'));
  const tile = wc(rgb('#a44632'));
  const olive = wc(rgb('#527446'));
  const glass = dayGlassTint(wc(rgb('#5b7c8e')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.42, v0 = -hv * 0.76, v1 = hv * 0.44;
  const h = FLOOR_H * 1.65;
  // Main brick dining hall + stone plinth + pitched terracotta roof
  plinth(f, u0, v0, u1, v1, Y0, 0.028, wc(rgb('#9d8f7e')), 0.008);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + 0.032, h, brick);
  const rTop = pitchedRoof(f, u0, v0, u1, v1, Y0 + 0.032 + h + 0.006, 0.13, tile, {
    kind: 'hip',
    overhang: 0.024,
    trim: cream,
  });

  // Signature wood-fired domed brick pizza oven apse on the right flank + tall brick oven chimney
  const ovenU = u1 + Math.min(hu * 0.26, 0.18);
  const ovenR = Math.min(hu * 0.24, 0.14);
  const ovenV = -hv * 0.14;
  f.cyl(f.b.s, ovenU, Y0, ovenV, ovenR, FLOOR_H * 0.9, brick, 10);
  f.dome(f.b.s, ovenU, Y0 + FLOOR_H * 0.9 + 0.004, ovenV, ovenR * 0.96, tile, 10, 4, 0.85);
  // Core brick oven flue rising outside detail()
  const flueH = Math.max(0.18, rTop - Y0 - FLOOR_H * 0.85 + 0.08);
  f.cyl(f.b.s, ovenU, Y0 + FLOOR_H * 0.9 + ovenR * 0.62, ovenV, 0.032, flueH, brick, 8, 0.024);
  f.cyl(f.b.s, ovenU, Y0 + FLOOR_H * 0.9 + ovenR * 0.62 + flueH + 0.003, ovenV, 0.04, 0.014, cream, 8);

  // Arched pizzeria front display windows + glowing brick oven hearth arch
  const midU = (u0 + u1) * 0.5;
  const span = u1 - u0;
  for (const offU of [-span * 0.28, span * 0.28]) {
    archFace(f, f.b.g, midU, v1, 0, 1, offU, Math.min(0.08, span * 0.18), Y0 + 0.042, Y0 + 0.16, glass, activeLit > 0 ? 0.21 : 0, 0.006, 8);
  }
  archFace(
    f,
    activeLit > 0 ? f.b.e : f.b.s,
    ovenU,
    ovenV + ovenR,
    0,
    1,
    0,
    ovenR * 0.42,
    Y0 + 0.032,
    Y0 + 0.11,
    activeLit > 0 ? rgb('#ff9a42') : wc(rgb('#645248')),
    activeLit > 0 ? 2.85 : 0,
    0.005,
    6
  );

  // Red-and-cream striped pizzeria awning + warm fascia bar
  const awD = Math.min(0.08, hv - 0.05 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.03, u1 - 0.03, v1 + 0.005, Y0 + FLOOR_H * 1.15, awD, brick, cream, 0.022);
  }
  fasciaSign(f, u0 + 0.05, u1 - 0.05, v1 + 0.002, Y0 + FLOOR_H * 1.25, 0.024, WARM_SIGN, activeLit, 2.86);
  void seed;

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, u0 + 0.14, hv * 0.72, Y0, 'cafe', olive);
      emitFrontageProp(f, midU + 0.08, hv * 0.72, Y0, 'cafe', olive);
      emitFrontageProp(f, ovenU, hv * 0.66, Y0, 'planter', olive);
      lampPost(f, hu * 0.72, hv * 0.72, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 4. Dim Sum Teahouse Pagoda: two-tier jade-tiled cantilevered pavilion with vermilion columns & glowing lanterns. */
export function buildDimSumTeahousePagoda(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 727, 584);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c1b2')), 0, Y0);
  const jade = wc(rgb('#3e7868'));
  const vermilion = wc(rgb('#b8382c'));
  const cream = wc(rgb('#f0e8d6'));
  const gold = wc(rgb('#d8ab4c'));
  const shoji = dayGlassTint(wc(rgb('#889e98')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.76, u1 = hu * 0.76, v0 = -hv * 0.72, v1 = hv * 0.36;
  // Elevated stone podium terrace
  f.rbox(f.b.s, u0 - 0.04, v0 - 0.04, u1 + 0.04, v1 + 0.08, Y0, 0.028, wc(rgb('#b4ae9e')));

  // Lower tier dining pavilion + perimeter vermilion columns
  const y1 = Y0 + 0.032;
  const h1 = FLOOR_H * 1.15;
  f.rbox(f.b.g, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, y1, h1, shoji, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, y1 + h1 + 0.002, 0.014, vermilion);
  for (const cu of [u0, 0, u1]) {
    for (const cv of [v0, v1]) {
      f.cyl(f.b.s, cu, y1, cv, 0.016, h1, vermilion, 6);
    }
  }
  // Sweeping first-tier jade hip roof
  const r1Y = y1 + h1 + 0.018;
  f.hip(f.b.s, 0, r1Y, (v0 + v1) * 0.5, (u1 - u0) + 0.1, (v1 - v0) + 0.1, 0.095, jade);

  // Upper tier pagoda tea gallery + second sweeping jade roof + golden finial
  const u2a = u0 * 0.64, u2b = u1 * 0.64;
  const vm = (v0 + v1) * 0.5;
  const dv2 = (v1 - v0) * 0.32;
  const y2 = r1Y + 0.058;
  const h2 = FLOOR_H * 0.95;
  f.rbox(f.b.s, u2a - 0.012, vm - dv2 - 0.012, u2b + 0.012, vm + dv2 + 0.012, y2, 0.018, cream);
  f.rbox(f.b.g, u2a, vm - dv2, u2b, vm + dv2, y2 + 0.022, h2, shoji, { e: activeLit > 0 ? 0.22 : 0 });
  const r2Y = y2 + 0.022 + h2 + 0.004;
  f.hip(f.b.s, 0, r2Y, vm, (u2b - u2a) + 0.12, dv2 * 2 + 0.12, 0.11, jade);
  f.cyl(f.b.m, 0, r2Y + 0.108, vm, 0.014, 0.045, gold, 6, 0.004);

  // Glowing crimson hanging pagoda lanterns along the front eaves
  for (const lu of [-hu * 0.48, 0, hu * 0.48]) {
    if (activeLit > 0) {
      f.cyl(f.b.e, lu, r1Y - 0.032, v1 + 0.036, 0.018, 0.028, rgb('#ff6848'), 6, 0.016, undefined, 2.85);
    } else {
      f.cyl(f.b.s, lu, r1Y - 0.032, v1 + 0.036, 0.018, 0.028, vermilion, 6, 0.016);
    }
  }

  detail(f, () => {
    f.tree(-hu * 0.68, hv * 0.72, 0.42, 0.35, false, Y0);
    f.tree(hu * 0.68, hv * 0.72, 0.42, 0.42, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.24, hv * 0.72, Y0, 'bench', vermilion);
      emitFrontageProp(f, hu * 0.24, hv * 0.72, Y0, 'planter', jade);
    }
  });
}

/** 5. Art Nouveau Florist & Patisserie: pastel sage stonework with arched ribbed glass conservatory canopy & flower stalls. */
export function buildArtNouveauFloristPatisserie(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 733, 585);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d2ccb8')), 0, Y0);
  const ivory = wc(rgb('#f2ece0'));
  const sage = wc(rgb('#4d8072'));
  const tealRoof = wc(rgb('#5d8e82'));
  const rose = wc(rgb('#d87886'));
  const glass = dayGlassTint(wc(rgb('#6ea8b6')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.22;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: ivory,
    trim: sage,
    roof: tealRoof,
    lit: activeLit,
    boarded,
    clutter: false,
    office: true,
  }, seed);

  // Curved Art Nouveau ribbed glass-and-iron flower greenhouse projecting forward
  const gv0 = v1 + 0.006, gv1 = hv * 0.56;
  const gh = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0 + 0.04, gv0, u1 - 0.04, gv1, Y0, 0.036, sage);
  f.rbox(f.b.g, u0 + 0.05, gv0 + 0.004, u1 - 0.05, gv1 - 0.004, Y0 + 0.04, gh, glass, { e: activeLit > 0 ? 0.21 : 0 });
  const bvY = Y0 + 0.04 + gh + 0.004;
  f.barrelU(f.b.g, u0 + 0.05, u1 - 0.05, gv0 + 0.004, gv1 - 0.004, bvY, 0.07, glass, 8, activeLit > 0 ? 0.2 : 0, glass);
  for (let i = 0; i <= 4; i++) {
    const ru = u0 + 0.06 + (i / 4) * (u1 - u0 - 0.12);
    barrelRibU(f, f.b.m, ru - 0.006, ru + 0.006, gv0 + 0.004, gv1 - 0.004, bvY, 0.07, sage, 8, 0.007, -0.002);
  }

  // Sculpted Art Nouveau central arched gable crest & copper mansard roof
  const mTop = mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.006, 0.095, tealRoof, activeLit, seed + 5);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, Math.min(hu * 0.34, 0.22), topY + 0.006, mTop + 0.045, ivory, 0, 0.008, 8);
  fasciaSign(f, -hu * 0.36, hu * 0.36, gv1 + 0.002, Y0 + 0.04 + gh - 0.022, 0.022, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    if (!boarded) {
      // Colorful floral display boxes flanking the greenhouse entry
      const flowerCols = [rose, wc(rgb('#e8b84c')), wc(rgb('#b87ed8'))];
      for (let i = 0; i < 3; i++) {
        const fu = -hu * 0.48 + i * hu * 0.48;
        f.box(f.b.s, fu, Y0, hv * 0.74, 0.064, 0.022, 0.036, sage);
        f.box(f.b.s, fu, Y0 + 0.024, hv * 0.74, 0.056, 0.018, 0.028, flowerCols[i]);
      }
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 6. Retro Chrome Roadside Diner: streamline stainless dining car with barrel roof, neon stripes & boomerang pylon sign. */
export function buildRetroChromeRoadsideDiner(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 739, 586);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6e747c')), 0, Y0);
  const chrome = wc(rgb('#d6dee4'));
  const teal = wc(rgb('#389ea4'));
  const cherry = wc(rgb('#c8343e'));
  const glass = dayGlassTint(wc(rgb('#5a8ca2')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.62, v0 = -hv * 0.62, v1 = hv * 0.24;
  // Classic streamline stainless dining car body
  f.rbox(f.b.m, u0, v0, u1, v1, Y0, 0.052, chrome);
  f.rbox(f.b.g, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, Y0 + 0.056, 0.068, glass, { e: activeLit > 0 ? 0.22 : 0 });
  // Rounded chrome front vestibule entry with flush glass door pane & projecting chrome eyebrow hood
  f.rbox(f.b.m, -0.08, v1 + 0.004, 0.08, v1 + 0.1, Y0, 0.128, chrome);
  f.face(f.b.g, 0, v1 + 0.1, 0, 1, -0.055, 0.055, Y0 + 0.012, Y0 + 0.107, glass, activeLit > 0 ? 0.22 : 0, 0.005);
  f.rbox(f.b.m, -0.072, v1 + 0.102, 0.072, v1 + 0.132, Y0 + 0.109, 0.014, chrome);
  // Upper chrome cornice band & barrel-vaulted stainless car roof
  const roofY = Y0 + 0.128;
  f.rbox(f.b.m, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, roofY, 0.024, chrome);
  f.barrelU(f.b.m, u0 + 0.008, u1 - 0.008, v0 + 0.012, v1 - 0.012, roofY + 0.028, 0.065, chrome, 10, 0, shade(chrome, 0.88));

  // Signature neon accent tubes (cherry neon 1.2 + turquoise LED 3.88)
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 - 0.014, v1 + 0.012, u1 + 0.014, v1 + 0.022, roofY + 0.004, 0.012, rgb('#ff5c72'), { e: 1.2 });
    f.rbox(f.b.e, u0 - 0.014, v1 + 0.012, u1 + 0.014, v1 + 0.022, Y0 + 0.032, 0.01, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, u0 - 0.014, v1 + 0.012, u1 + 0.014, v1 + 0.022, roofY + 0.004, 0.012, cherry);
    f.rbox(f.b.m, u0 - 0.014, v1 + 0.012, u1 + 0.014, v1 + 0.022, Y0 + 0.032, 0.01, teal);
  }

  // Towering roadside Googie pylon sign blade on right edge (outside detail for LOD height parity)
  const pyU = hu * 0.76, pyV = hv * 0.36;
  f.rbox(f.b.m, pyU - 0.016, pyV - 0.016, pyU + 0.016, pyV + 0.016, Y0, 0.34, teal);
  f.rbox(f.b.m, pyU - 0.065, pyV - 0.012, pyU + 0.065, pyV + 0.012, Y0 + 0.21, 0.075, cherry);
  if (activeLit > 0) {
    f.rbox(f.b.e, pyU - 0.056, pyV + 0.014, pyU + 0.056, pyV + 0.024, Y0 + 0.222, 0.052, WARM_SIGN, { e: 1.2 });
  } else {
    f.rbox(f.b.m, pyU - 0.056, pyV + 0.014, pyU + 0.056, pyV + 0.024, Y0 + 0.222, 0.052, DARK_HOUSING);
  }

  detail(f, () => {
    hvac(f, u0 + 0.16, (v0 + v1) * 0.5, roofY + 0.088, 0.07, 0.06, 0.036);
    if (!boarded) {
      car(f, -hu * 0.42, hv * 0.64, true, cherry, Y0);
      car(f, hu * 0.18, hv * 0.64, true, teal, Y0);
      emitFrontageProp(f, -hu * 0.76, hv * 0.68, Y0, 'bench', chrome);
    }
  });

  detail(f, () => {
    stripes(f, -hu * 0.7, hu * 0.5, v1 + 0.11, v1 + 0.19, Y0 + 0.0025, 6, 0.075, chrome);
    signBoard(f, -hu * 0.45, v1, 0, 1, -0.1, 0.1, Y0 + 0.012, Y0 + 0.048, teal, chrome, 4, 0.006);
  });
}

/** 7. Corner Spice & Dry-Goods Bazaar: sun-baked sandstone souk with twin vaulted bays & vibrant spice bins. */
export function buildSpiceDryGoodsBazaar(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 743, 587);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d2bfa0')), 0, Y0);
  const sandstone = wc(rgb('#dfb984'));
  const terracotta = wc(rgb('#bc623e'));
  const cedar = wc(rgb('#6e4b30'));
  const saffron = wc(rgb('#dfa634'));
  const glass = dayGlassTint(wc(rgb('#6b8896')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.34;
  const h = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, sandstone, { top: wc(rgb('#c8a87c')) });
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h + 0.004, 0.028, 0.018, sandstone);

  // Twin vaulted sandstone-and-terracotta market bays with transverse sandstone ribs + central domed skylight lantern
  const span = (u1 - u0 - 0.12) * 0.46;
  const rY = Y0 + h + 0.006;
  const b1u0 = u0 + 0.04, b1u1 = u0 + 0.04 + span;
  const b2u0 = u1 - 0.04 - span, b2u1 = u1 - 0.04;
  f.barrelV(f.b.s, b1u0, b1u1, v0 + 0.06, v1 - 0.06, rY, 0.085, terracotta, 8, 0, sandstone);
  f.barrelV(f.b.s, b2u0, b2u1, v0 + 0.06, v1 - 0.06, rY, 0.085, terracotta, 8, 0, sandstone);
  for (let i = 0; i < 3; i++) {
    const rv = v0 + 0.1 + (i / 2) * (v1 - v0 - 0.2);
    barrelRibV(f, f.b.s, b1u0, b1u1, rv - 0.007, rv + 0.007, rY, 0.085, sandstone, 8, 0.007, -0.002);
    barrelRibV(f, f.b.s, b2u0, b2u1, rv - 0.007, rv + 0.007, rY, 0.085, sandstone, 8, 0.007, -0.002);
  }
  const vmLantern = (v0 + v1) * 0.5;
  f.rbox(f.b.s, -0.055, vmLantern - 0.06, 0.055, vmLantern + 0.06, rY, 0.05, sandstone);
  f.rbox(f.b.g, -0.046, vmLantern - 0.05, 0.046, vmLantern + 0.05, rY + 0.054, 0.042, glass, { e: activeLit > 0 ? 0.22 : 0 });
  f.rbox(f.b.s, -0.062, vmLantern - 0.066, 0.062, vmLantern + 0.066, rY + 0.1, 0.016, terracotta);
  f.dome(f.b.s, 0, rY + 0.12, vmLantern, 0.054, terracotta, 10, 4, 0.85);

  // Triple horseshoe/round-headed market arches along the front facade + twin side niches on +u/-u
  const archW = Math.min(0.08, (u1 - u0) * 0.13);
  for (const au of [-hu * 0.48, 0, hu * 0.48]) {
    archFace(f, f.b.g, 0, v1, 0, 1, au, archW, Y0 + 0.018, Y0 + FLOOR_H * 1.1, glass, activeLit > 0 ? 0.21 : 0, 0.005, 8);
  }
  const sideDt = Math.min(0.12, (v1 - v0) * 0.24);
  const sideArchW = Math.min(0.055, (v1 - v0) * 0.12);
  for (const dt of [-sideDt, sideDt]) {
    archFace(f, f.b.g, u1, vmLantern, 1, 0, dt, sideArchW, Y0 + 0.022, Y0 + FLOOR_H * 1.05, glass, activeLit > 0 ? 0.21 : 0, 0.005, 8);
    archFace(f, f.b.g, u0, vmLantern, -1, 0, dt, sideArchW, Y0 + 0.022, Y0 + FLOOR_H * 1.05, glass, activeLit > 0 ? 0.21 : 0, 0.005, 8);
  }
  const awD = Math.min(0.08, hv - 0.05 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.006, Y0 + FLOOR_H * 1.18, awD, terracotta, saffron, 0.022);
  }
  fasciaSign(f, -hu * 0.46, hu * 0.46, v1 + 0.002, Y0 + h - 0.036, 0.024, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    if (!boarded) {
      // Vibrant spice market display bins (saffron, paprika, cardamom, sumac)
      const spices = [saffron, wc(rgb('#c43e2e')), wc(rgb('#6b8e42')), wc(rgb('#9b3b4e'))];
      for (let i = 0; i < 4; i++) {
        const su = -hu * 0.54 + i * hu * 0.36;
        f.box(f.b.s, su, Y0, hv * 0.68, 0.056, 0.022, 0.042, cedar);
        f.cyl(f.b.s, su, Y0 + 0.024, hv * 0.68, 0.022, 0.016, spices[i], 6, 0.004);
      }
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 8. Covered Fishmonger Arcade: weathered maritime timber hall with clerestory skylight monitor & harbor bollards. */
export function buildCoveredFishmongerArcade(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 751, 588);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#aeb4b8')), 0, Y0);
  const clapboard = wc(rgb('#6b8294'));
  const white = wc(rgb('#edeae2'));
  const roofBlue = wc(rgb('#4d86a6'));
  const navy = wc(rgb('#385674'));
  const glass = dayGlassTint(wc(rgb('#6898ac')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.34;
  const h = FLOOR_H * 1.3;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, clapboard);
  // Wide gabled market roof with raised longitudinal glazed clerestory monitor
  const rY = Y0 + h + 0.006;
  pitchedRoof(f, u0, v0, u1, v1, rY, 0.11, roofBlue, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.028,
    gableWall: white,
    trim: white,
  });
  const mU0 = u0 + 0.12, mU1 = u1 - 0.12;
  const vm = (v0 + v1) * 0.5;
  litSkylightPrismU(f, mU0, mU1, vm - 0.075, vm + 0.075, rY + 0.088, 0.055, glass, white, activeLit > 0 ? 0.21 : 0);

  // Market arcade shopfront windows & blue-and-white striped fishmonger stall canopy
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.028], seed, { lit: activeLit, winH: 0.075, col: glass, office: true, sill: white }, [0, 1, 3]);
  const awD = Math.min(0.09, hv - 0.06 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.006, Y0 + FLOOR_H * 0.98, awD, navy, white, 0.024);
  }
  fasciaSign(f, -hu * 0.44, hu * 0.44, v1 + 0.002, Y0 + h - 0.032, 0.024, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    // Timber wharf mooring bollards + iced seafood display trestles
    mooringBollard(f, -hu * 0.74, hv * 0.76, Y0, 0.95);
    mooringBollard(f, hu * 0.74, hv * 0.76, Y0, 0.95);
    if (!boarded) {
      for (const tu of [-hu * 0.34, hu * 0.34]) {
        f.box(f.b.s, tu, Y0, hv * 0.64, 0.11, 0.024, 0.046, white);
        f.box(f.b.g, tu, Y0 + 0.026, hv * 0.64, 0.098, 0.01, 0.036, wc(rgb('#a4d4e6')));
      }
      lampPost(f, 0, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 9. Craft Gelateria & Espresso Bar: warm apricot stucco Italianate cafe with pistachio awnings & rooftop pergola. */
export function buildCraftGelateriaEspressoBar(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 757, 589);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d2c5b0')), 0, Y0);
  const apricot = wc(rgb('#e5a97e'));
  const cream = wc(rgb('#f4ead8'));
  const pistachio = wc(rgb('#6ea072'));
  const terracotta = wc(rgb('#b85d3c'));
  const glass = dayGlassTint(wc(rgb('#5d8898')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.76, v1 = hv * 0.38;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: apricot,
    trim: cream,
    roof: terracotta,
    win: glass,
    shop: true,
    shopUnits: false,
    awning: pistachio,
    lit: activeLit,
    boarded,
    clutter: false,
    office: true,
  }, seed);

  // Cream travertine pilasters on front face (strict clearance from facade & top/bottom)
  for (const pu of [u0 + 0.03, -hu * 0.24, hu * 0.24, u1 - 0.03]) {
    f.rbox(f.b.s, pu - 0.014, v1 + 0.002, pu + 0.014, v1 + 0.018, Y0 + 0.044, topY - Y0 - 0.056, cream);
  }
  cornice(f, u0, v0, u1, v1, topY + 0.004, cream, 0.018, 0.022);
  // Hip terracotta roof on rear half + sunlit front rooftop pergola loggia
  const rY = topY + 0.03;
  const splitV = (v0 + v1) * 0.5;
  pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, splitV, rY, 0.1, terracotta, { kind: 'hip', overhang: 0.018, trim: cream });
  for (const pu of [u0 + 0.06, 0, u1 - 0.06]) {
    f.box(f.b.s, pu, rY, v1 - 0.05, 0.018, 0.075, 0.018, cream);
  }
  f.rbox(f.b.s, u0 + 0.04, splitV + 0.02, u1 - 0.04, v1 - 0.03, rY + 0.078, 0.014, cream);

  // Pistachio & cream awning + glowing warm gelateria sign
  const awD = Math.min(0.08, hv - 0.06 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.02, Y0 + FLOOR_H * 1.06, awD, pistachio, cream, 0.022);
  }
  fasciaSign(f, -hu * 0.42, hu * 0.42, v1 + 0.018, Y0 + FLOOR_H * 1.18, 0.024, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.42, hv * 0.72, Y0, 'cafe', pistachio);
      emitFrontageProp(f, hu * 0.42, hv * 0.72, Y0, 'cafe', pistachio);
      emitFrontageProp(f, 0, hv * 0.74, Y0, 'planter', cream);
      lampPost(f, -hu * 0.72, hv * 0.74, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 10. Vinyl Jazz Listening Bar: walnut-louvered acoustic cube with glowing clerestory, neon marquee & acoustic dome. */
export function buildVinylJazzListeningBar(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 761, 590);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5c6068')), 0, Y0);
  const bronze = wc(rgb('#584c44'));
  const walnut = wc(rgb('#8c5d3c'));
  const brass = wc(rgb('#d2aa52'));
  const glass = dayGlassTint(wc(rgb('#4d6a7a')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.74, v1 = hv * 0.42;
  const h1 = FLOOR_H * 1.35;
  // Acoustic bronze lower hall + glowing recessed amber clerestory ribbon + cantilevered upper louver box
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, bronze);
  f.rbox(f.b.g, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0 + h1 + 0.004, 0.048, glass, { e: activeLit > 0 ? 0.22 : 0 });
  const uY = Y0 + h1 + 0.056;
  const h2 = FLOOR_H * 0.95;
  f.rbox(f.b.s, u0 - 0.016, v0 - 0.012, u1 + 0.016, v1 + 0.012, uY, h2, walnut, { top: wc(rgb('#7a4a66')) });
  // Vertical walnut acoustic fins along front facade
  const nFins = 7;
  for (let i = 0; i < nFins; i++) {
    const fu = u0 + 0.04 + (i / (nFins - 1)) * (u1 - u0 - 0.08);
    f.rbox(f.b.s, fu - 0.008, v1 + 0.014, fu + 0.008, v1 + 0.028, uY + 0.006, h2 - 0.012, brass);
  }
  // Rooftop bronze parapet + acoustic rooftop dome
  const topY = uY + h2 + 0.004;
  parapet(f, u0, v0, u1, v1, topY, 0.026, 0.016, bronze);
  f.dome(f.b.m, 0, topY + 0.004, (v0 + v1) * 0.5, Math.min(hu, hv) * 0.34, brass, 12, 4, 0.52);

  // Cantilevered brass canopy + glowing jazz-club marquee neon bar
  f.rbox(f.b.m, -hu * 0.46, v1 + 0.004, hu * 0.46, v1 + 0.14, Y0 + FLOOR_H * 0.96, 0.024, brass);
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.4, v1 + 0.144, hu * 0.4, v1 + 0.156, Y0 + FLOOR_H * 0.965, 0.018, rgb('#ff9848'), { e: 1.2 });
    f.face(f.b.g, 0, v1, 0, 1, -hu * 0.34, hu * 0.34, Y0 + 0.016, Y0 + FLOOR_H * 0.9, glass, 0.22, 0.005);
  } else {
    f.rbox(f.b.m, -hu * 0.4, v1 + 0.144, hu * 0.4, v1 + 0.156, Y0 + FLOOR_H * 0.965, 0.018, DARK_HOUSING);
    f.face(f.b.g, 0, v1, 0, 1, -hu * 0.34, hu * 0.34, Y0 + 0.016, Y0 + FLOOR_H * 0.9, glass, 0, 0.005);
  }

  detail(f, () => {
    if (!boarded) {
      for (const su of [-hu * 0.32, hu * 0.32]) {
        f.cyl(f.b.m, su, Y0, hv * 0.72, 0.008, 0.036, brass, 6);
      }
      lampPost(f, -hu * 0.7, hv * 0.74, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.7, hv * 0.74, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 11. Rooftop Tapas Cantina: Andalusian whitewashed tavern with cobalt tile dado, arched portico & festoon rooftop terrace. */
export function buildRooftopTapasCantina(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 769, 591);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d0bda2')), 0, Y0);
  const stucco = wc(rgb('#f3ece0'));
  const cobalt = wc(rgb('#34609c'));
  const terracotta = wc(rgb('#c4623e'));
  const timber = wc(rgb('#6b482e'));
  const glass = dayGlassTint(wc(rgb('#5a8092')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.42;
  const h = FLOOR_H * 1.95;
  // Whitewashed cantina mass + cobalt Andalusian tile dado band
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, 0.048, cobalt);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + 0.052, h - 0.052, stucco, { top: terracotta });

  // Ground arched tavern gallery + upper iron-balconied windows
  for (const au of [-hu * 0.46, 0, hu * 0.46]) {
    archFace(f, f.b.g, 0, v1, 0, 1, au, Math.min(0.075, hu * 0.16), Y0 + 0.056, Y0 + FLOOR_H * 1.05, glass, activeLit > 0 ? 0.21 : 0, 0.005, 8);
  }
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.24], seed, { lit: activeLit, winH: 0.056, col: glass, office: true, sill: terracotta });

  // Rooftop tapas dining terrace: terracotta coping parapet + timber pergola + warm glowing festoon lanterns
  const rY = Y0 + h + 0.004;
  parapet(f, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, rY, 0.032, 0.018, stucco);
  const pH = 0.095;
  for (const pu of [u0 + 0.08, u1 - 0.08]) {
    for (const pv of [v0 + 0.08, v1 - 0.08]) {
      f.box(f.b.s, pu, rY + 0.004, pv, 0.018, pH, 0.018, timber);
    }
  }
  for (let i = 0; i < 4; i++) {
    const bv = v0 + 0.1 + (i / 3) * (v1 - v0 - 0.2);
    f.rbox(f.b.s, u0 + 0.06, bv - 0.01, u1 - 0.06, bv + 0.01, rY + pH + 0.006, 0.014, timber);
  }
  for (const lu of [-hu * 0.42, 0, hu * 0.42]) {
    if (activeLit > 0) {
      f.cyl(f.b.e, lu, rY + pH - 0.016, v1 - 0.09, 0.016, 0.02, WARM_SIGN, 6, 0.016, undefined, 2.85);
    } else {
      f.cyl(f.b.s, lu, rY + pH - 0.016, v1 - 0.09, 0.016, 0.02, terracotta, 6);
    }
  }
  fasciaSign(f, -hu * 0.38, hu * 0.38, v1 + 0.002, Y0 + FLOOR_H * 1.08, 0.022, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    f.tree(-hu * 0.68, hv * 0.72, 0.42, 0.55, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, 0, hv * 0.7, Y0, 'cafe', terracotta);
      emitFrontageProp(f, hu * 0.48, hv * 0.7, Y0, 'planter', cobalt);
    }
  });
}

/** 12. Victorian Apothecary & Perfumery: forest-green cast-iron shopfront beneath plum-brick turret block. */
export function buildVictorianApothecaryPerfumery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 773, 592);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b2a6')), 0, Y0);
  const plum = wc(rgb('#7e4c52'));
  const forest = wc(rgb('#386250'));
  const cream = wc(rgb('#e9dfcc'));
  const copper = wc(rgb('#6ea594'));
  const gold = wc(rgb('#d6ad4e'));
  const glass = dayGlassTint(wc(rgb('#5a8688')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.76, v1 = hv * 0.42;
  const gH = FLOOR_H * 1.15;
  // Forest-green cast-iron Victorian apothecary ground floor
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, forest);
  f.face(f.b.g, 0, v1, 0, 1, u0 + 0.06, u1 - 0.06, Y0 + 0.026, Y0 + gH - 0.028, glass, activeLit > 0 ? 0.22 : 0, 0.005);
  // Plum-brick upper residential/atelier floors + limestone belt course
  f.rbox(f.b.s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + gH + 0.004, 0.02, cream);
  const uY = Y0 + gH + 0.028;
  const uH = FLOOR_H * 1.5;
  f.rbox(f.b.s, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, uY, uH, plum, { top: wc(rgb('#71545f')) });
  windowsAround(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, [uY + 0.032, uY + FLOOR_H * 0.85], seed, {
    lit: activeLit,
    winH: 0.056,
    col: glass,
    office: true,
    sill: cream,
  });

  // Faceted octagonal corner spire turret with verdigris copper witch-hat roof
  const tr = Math.min(hu, hv) * 0.2;
  const tu = u0 + tr * 0.72, tv = v1 - tr * 0.55;
  const tTop = uY + uH;
  f.cyl(f.b.s, tu, Y0, tv, tr, tTop - Y0 - 0.004, plum, 8);
  f.cyl(f.b.s, tu, tTop + 0.004, tv, tr * 1.06, 0.14, copper, 8, 0.01);
  f.cyl(f.b.m, tu, tTop + 0.146, tv, 0.012, 0.036, gold, 6, 0.004);

  // Main pitched slate-blue roof behind turret + gilded apothecary sign bar
  pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, tTop + 0.006, 0.11, wc(rgb('#6d5a7a')), {
    kind: 'hip',
    overhang: 0.02,
    trim: cream,
  });
  fasciaSign(f, u0 + tr * 1.15, u1 - 0.06, v1 + 0.002, Y0 + gH - 0.016, 0.024, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, hu * 0.42, hv * 0.7, Y0, 'planter', forest);
      emitFrontageProp(f, -hu * 0.1, hv * 0.72, Y0, 'bench', forest);
      lampPost(f, hu * 0.72, hv * 0.74, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 13. Artisan Cheese & Charcuterie Hall: honey-brick stepped Dutch gable guild market with copper roof cupola. */
export function buildArtisanCheeseCharcuterieHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 787, 593);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4baa4')), 0, Y0);
  const honey = wc(rgb('#c88b4e'));
  const limestone = wc(rgb('#ece2cc'));
  const slate = wc(rgb('#5f8f7c'));
  const butter = wc(rgb('#e2bc52'));
  const green = wc(rgb('#3c6e4e'));
  const copper = wc(rgb('#6aa090'));
  const glass = dayGlassTint(wc(rgb('#5a8090')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.36;
  const h = FLOOR_H * 1.85;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, honey);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.032, Y0 + FLOOR_H * 1.05], seed, {
    lit: activeLit,
    winH: 0.06,
    col: glass,
    office: true,
    sill: limestone,
  });

  // Steep pitched slate roof + signature stepped Dutch guild gable facing street
  const rY = Y0 + h + 0.004;
  pitchedRoof(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.04, rY, 0.15, slate, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.02,
    gableWall: honey,
    trim: limestone,
  });
  steppedGable(f, u0, u1, v1 + 0.004, rY, 0.17, honey, limestone, 4);
  // Central copper-capped cheese-aging roof cupola
  const vm = (v0 + v1) * 0.5;
  f.cyl(f.b.s, 0, rY + 0.145, vm, 0.055, 0.042, limestone, 8);
  f.cyl(f.b.s, 0, rY + 0.19, vm, 0.064, 0.058, copper, 8, 0.008);

  // Butter-yellow & forest-green striped awnings + warm market sign
  const awD = Math.min(0.085, hv - 0.06 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.006, Y0 + FLOOR_H * 0.96, awD, green, butter, 0.022);
  }
  fasciaSign(f, -hu * 0.44, hu * 0.44, v1 + 0.002, Y0 + FLOOR_H * 1.04, 0.024, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    if (!boarded) {
      // Wooden cheese & charcuterie barrels + street bench
      for (const bu of [-hu * 0.54, hu * 0.54]) {
        f.cyl(f.b.s, bu, Y0, hv * 0.68, 0.024, 0.038, wc(rgb('#8c6038')), 8);
        f.cyl(f.b.s, bu, Y0 + 0.04, hv * 0.68, 0.02, 0.012, butter, 8);
      }
      emitFrontageProp(f, 0, hv * 0.72, Y0, 'bench', green);
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 14. Glass-Front Boulangerie & Mill: buff-brick loft bakery with double-height showcase wall, flour silo & skylight roof. */
export function buildGlassFrontBoulangerieMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 797, 594);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bcb6aa')), 0, Y0);
  const buff = wc(rgb('#cfa87c'));
  const steel = wc(rgb('#525b66'));
  const siloCol = wc(rgb('#d0d6dc'));
  const glass = dayGlassTint(wc(rgb('#628ea0')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.42, v0 = -hv * 0.74, v1 = hv * 0.44;
  const h = FLOOR_H * 1.85;
  // Main buff-brick mill hall + double-height steel-mullioned showcase bakery front
  f.rbox(f.b.s, u0, v0, u1, v1 - 0.08, Y0, h, buff, { top: wc(rgb('#686e76')) });
  f.rbox(f.b.g, u0 + 0.02, v1 - 0.076, u1 - 0.02, v1, Y0 + 0.012, h - 0.024, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h + 0.004, 0.024, wc(rgb('#b0654a')));
  // Vertical blackened-steel showcase mullions
  for (let i = 0; i <= 3; i++) {
    const mu = u0 + 0.03 + (i / 3) * (u1 - u0 - 0.06);
    f.rbox(f.b.m, mu - 0.007, v1 + 0.002, mu + 0.007, v1 + 0.014, Y0 + 0.014, h - 0.028, steel);
  }
  // Paired lit roof skylight monitors
  const rY = Y0 + h + 0.032;
  litSkylightPrismU(f, u0 + 0.06, u1 - 0.06, v0 + 0.08, v0 + (v1 - v0) * 0.44, rY, 0.065, glass, steel, activeLit > 0 ? 0.2 : 0);
  litSkylightPrismU(f, u0 + 0.06, u1 - 0.06, v0 + (v1 - v0) * 0.52, v1 - 0.1, rY, 0.065, glass, steel, activeLit > 0 ? 0.2 : 0);

  // Signature stainless steel flour-mill silo tower flanking the right side
  const sR = Math.min(hu * 0.19, 0.12);
  const sU = u1 + sR + 0.022;
  const sV = -hv * 0.24;
  f.cyl(f.b.m, sU, Y0, sV, sR, h + 0.09, siloCol, 12);
  f.cyl(f.b.m, sU, Y0 + h + 0.094, sV, sR * 1.04, 0.055, steel, 12, 0.015);
  // Connecting grain-auger bridge pipe from silo to bakery
  f.hcylU(f.b.m, u1 - 0.02, sU, sV, Y0 + h * 0.72, 0.024, steel, 8, false);

  fasciaSign(f, u0 + 0.06, u1 - 0.06, v1 + 0.012, Y0 + h + 0.006, 0.016, WARM_SIGN, activeLit, 2.88);
  void seed;

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, u0 + 0.14, hv * 0.72, Y0, 'cafe', steel);
      emitFrontageProp(f, (u0 + u1) * 0.5 + 0.08, hv * 0.72, Y0, 'cafe', steel);
      emitFrontageProp(f, sU, hv * 0.68, Y0, 'rack', steel);
      lampPost(f, hu * 0.76, hv * 0.74, Y0, 0.09, activeLit > 0);
    }
  });

  detail(f, () => {
    signBoard(f, (u0 + u1) * 0.5, v1 + 0.014, 0, 1, -0.14, 0.14, Y0 + h - 0.075, Y0 + h - 0.026, buff, steel, 4);
  });
}

/** 15. Nordic Smørrebrød Deli: pale birch-slat Scandinavian pavilion with asymmetric zinc shed roof & glass corner. */
export function buildNordicSmorrebrodDeli(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 809, 595);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8ccc6')), 0, Y0);
  const birch = wc(rgb('#dfc49a'));
  const zinc = wc(rgb('#cc6e52'));
  const slate = wc(rgb('#525c66'));
  const glass = dayGlassTint(wc(rgb('#5d8fa4')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.74, v1 = hv * 0.4;
  const hLow = FLOOR_H * 1.25;
  const hHigh = FLOOR_H * 1.95;
  // Back solid birch kitchen core + 3-sided flush glass showcase enclosure sealed to the tilted shed roof soffit
  const midV = v0 + (v1 - v0) * 0.47;
  const gu0 = u0 + 0.02, gu1 = u1 - 0.02;
  const yBack = Y0 + hLow + 0.008;
  const yFront = Y0 + hHigh;
  const eu0 = u0 - 0.04, eu1 = u1 + 0.04, ev0 = v0 - 0.03, ev1 = v1 + 0.07;
  const thick = 0.024;
  const roofYAt = (v: number): number => yBack + (yFront - yBack) * ((v - ev0) / (ev1 - ev0));
  const yMid = roofYAt(midV) - 0.004;
  const yV1 = roofYAt(v1) - 0.004;
  const gE = activeLit > 0 ? 0.21 : 0;

  f.rbox(f.b.s, u0, v0, u1, v0 + (v1 - v0) * 0.46, Y0, hLow, birch);
  // 3 vertical f.face(f.b.g) showcase walls (no uncapped horizontal glass top) + closed +u/-u triangular clerestories
  f.face(f.b.g, 0, v1, 0, 1, gu0, gu1, Y0, yV1, glass, gE, 0);
  f.face(f.b.g, gu0, (midV + v1) * 0.5, -1, 0, -(v1 - midV) * 0.5, (v1 - midV) * 0.5, Y0, yMid, glass, gE, 0);
  f.face(f.b.g, gu1, (midV + v1) * 0.5, 1, 0, -(v1 - midV) * 0.5, (v1 - midV) * 0.5, Y0, yMid, glass, gE, 0);
  f.tri(f.b.g, [gu0, yMid + 0.002, midV], [gu0, yMid + 0.002, v1], [gu0, yV1, v1], glass, gE);
  f.tri(f.b.g, [gu1, yMid + 0.002, v1], [gu1, yMid + 0.002, midV], [gu1, yV1, v1], glass, gE);
  // 4 slim vertical slate mullions on +v + 2 angled timber overhang braces
  for (let i = 0; i < 4; i++) {
    const mu = gu0 + 0.02 + (i / 3) * (gu1 - gu0 - 0.04);
    f.rbox(f.b.m, mu - 0.005, v1 + 0.002, mu + 0.005, v1 + 0.012, Y0 + 0.002, yV1 - Y0 - 0.004, slate);
  }
  for (const su of [gu0 + 0.05, gu1 - 0.05]) {
    emitStrut(f, f.b.s, [su, yV1 - 0.055, v1 + 0.008], [su, yFront - 0.004, ev1 - 0.012], 0.008, shade(birch, 0.85));
  }
  // Vertical birch timber fins wrapping the side walls
  for (let i = 0; i < 5; i++) {
    const bv = v0 + 0.06 + (i / 4) * ((v1 - v0) * 0.42);
    f.rbox(f.b.s, u0 - 0.014, bv - 0.008, u0 - 0.002, bv + 0.008, Y0 + 0.004, hLow - 0.008, shade(birch, 0.88));
    f.rbox(f.b.s, u1 + 0.002, bv - 0.008, u1 + 0.014, bv + 0.008, Y0 + 0.004, hLow - 0.008, shade(birch, 0.88));
  }
  // Sculptural tilted asymmetric zinc shed roof soaring higher over the street-facing glass corner
  // Top sloped roof plane + underside soffit + 4 closed fascia edges
  f.quad(f.b.m, [eu0, yFront + thick, ev1], [eu1, yFront + thick, ev1], [eu1, yBack + thick, ev0], [eu0, yBack + thick, ev0], zinc);
  f.quad(f.b.s, [eu0, yBack, ev0], [eu1, yBack, ev0], [eu1, yFront, ev1], [eu0, yFront, ev1], birch);
  f.quad(f.b.m, [eu0, yFront, ev1], [eu1, yFront, ev1], [eu1, yFront + thick, ev1], [eu0, yFront + thick, ev1], slate);
  f.quad(f.b.m, [eu1, yBack, ev0], [eu0, yBack, ev0], [eu0, yBack + thick, ev0], [eu1, yBack + thick, ev0], slate);
  f.quad(f.b.m, [eu1, yFront, ev1], [eu1, yBack, ev0], [eu1, yBack + thick, ev0], [eu1, yFront + thick, ev1], slate);
  f.quad(f.b.m, [eu0, yBack, ev0], [eu0, yFront, ev1], [eu0, yFront + thick, ev1], [eu0, yBack + thick, ev0], slate);

  fasciaSign(f, -hu * 0.36, hu * 0.36, ev1 + 0.002, yFront + 0.002, 0.02, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    // standing seams down the tilted zinc roof and the smokehouse flue at its low end
    for (let i = 1; i < 8; i++) {
      const su = eu0 + (i / 8) * (eu1 - eu0);
      f.quad(f.b.m, [su - 0.004, yFront + thick + 0.0045, ev1], [su + 0.004, yFront + thick + 0.0045, ev1], [su + 0.004, yBack + thick + 0.0045, ev0], [su - 0.004, yBack + thick + 0.0045, ev0], shade(zinc, 1.22));
    }
    f.cyl(f.b.m, eu0 + 0.11, roofYAt(v0 + 0.08), v0 + 0.08, 0.018, 0.085, slate, 6, 0.018);
    f.cyl(f.b.m, eu0 + 0.11, roofYAt(v0 + 0.08) + 0.089, v0 + 0.08, 0.027, 0.012, slate, 6, 0.006);
    f.tree(-hu * 0.72, hv * 0.72, 0.42, 0.12, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.16, hv * 0.7, Y0, 'cafe', birch);
      emitFrontageProp(f, hu * 0.48, hv * 0.72, Y0, 'rack', slate);
    }
  });

  detail(f, () => {
    stripes(f, -hu * 0.46, hu * 0.76, v1 + 0.12, hv * 0.9, Y0 + 0.0025, 7, 0.018, birch);
  });
}

/** 16. Lantern Izakaya Alley Grill: charred-cedar two-story yakitori grillhouse with irimoya tiled roof & glowing chochin row. */
export function buildLanternIzakayaAlleyGrill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 811, 596);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#8c887e')), 0, Y0);
  const cedar = wc(rgb('#7a5646'));
  const plaster = wc(rgb('#ece4d4'));
  const tile = wc(rgb('#3f7480'));
  const indigo = wc(rgb('#385272'));
  const red = wc(rgb('#c83e32'));
  const glass = dayGlassTint(wc(rgb('#788e96')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.76, v1 = hv * 0.36;
  const h1 = FLOOR_H * 1.1;
  const h2 = FLOOR_H * 0.95;
  // Ground charred-cedar grill room + projecting timber eave + cream-plaster upper tatami room
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, cedar);
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.02, u1 + 0.03, v1 + 0.08, Y0 + h1 + 0.004, 0.022, tile);
  f.rbox(f.b.s, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, Y0 + h1 + 0.03, h2, plaster);

  // Shoji grill windows + indigo noren curtain panels under front eaves
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.068, col: glass, office: true, sill: cedar }, [0, 1, 3]);
  windowsAround(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, [Y0 + h1 + 0.052], seed + 7, { lit: activeLit, winH: 0.052, col: glass, office: true, sill: cedar });
  for (let i = 0; i < 4; i++) {
    const nu = -hu * 0.36 + i * hu * 0.24;
    f.rbox(f.b.s, nu - 0.035, v1 + 0.048, nu + 0.035, v1 + 0.058, Y0 + h1 - 0.042, 0.042, indigo);
  }

  // Charcoal-tile hip-and-gable roof + vertical metal charcoal-grill exhaust flue (outside detail for LOD height parity)
  const roofY = Y0 + h1 + 0.03 + h2 + 0.006;
  const ridgeY = pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, roofY, 0.125, tile, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.032,
    gableWall: plaster,
    trim: cedar,
  });
  f.cyl(f.b.m, u1 - 0.08, roofY + 0.04, v0 + 0.1, 0.024, ridgeY - roofY + 0.04, wc(rgb('#78808a')), 8);

  // Signature row of glowing red-amber chochin paper lanterns under the front timber eave
  for (let i = 0; i < 5; i++) {
    const lu = u0 + 0.1 + (i / 4) * (u1 - u0 - 0.2);
    if (activeLit > 0) {
      f.cyl(f.b.e, lu, Y0 + h1 - 0.034, v1 + 0.068, 0.016, 0.028, rgb('#ff7048'), 6, 0.014, undefined, 2.85);
    } else {
      f.cyl(f.b.s, lu, Y0 + h1 - 0.034, v1 + 0.068, 0.016, 0.028, red, 6, 0.014);
    }
  }

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.42, hv * 0.72, Y0, 'bench', cedar);
      emitFrontageProp(f, hu * 0.44, hv * 0.72, Y0, 'planter', cedar);
      lampPost(f, hu * 0.74, hv * 0.74, Y0, 0.088, activeLit > 0);
    }
  });
}

// ============================================================================
// GROUP B: DEPARTMENT STORES, SHOWROOMS, ENTERTAINMENT & BANKS (12)
// ============================================================================

/** 17. Belle Époque Glass-Dome Arcade: twin limestone retail wings linked by a ribbed glass barrel galleria & glowing dome. */
export function buildBelleEpoqueGlassDomeArcade(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 821, 597);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cbc4b4')), 0, Y0);
  const stone = wc(rgb('#ede5d4'));
  const trim = wc(rgb('#dcd2bc'));
  const iron = wc(rgb('#4d6864'));
  const copper = wc(rgb('#6ea594'));
  const glass = dayGlassTint(wc(rgb('#6ca2b4')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.56;
  const wingW = (u1 - u0) * 0.3;
  const h = FLOOR_H * 2.35;

  // Left and right limestone Belle Époque shopping wings
  const leftTop = windowedBlock(f, u0, v0, u0 + wingW, v1, Y0, 2, {
    wall: stone, trim, roof: copper, shop: true, shopUnits: false, lit: activeLit, boarded, clutter: false, office: true,
  }, seed);
  const rightTop = windowedBlock(f, u1 - wingW, v0, u1, v1, Y0, 2, {
    wall: stone, trim, roof: copper, shop: true, shopUnits: false, lit: activeLit, boarded, clutter: false, office: true,
  }, seed + 11);
  void rightTop;
  parapet(f, u0 + 0.008, v0 + 0.008, u0 + wingW - 0.008, v1 - 0.008, leftTop + 0.006, 0.028, 0.016, trim);
  parapet(f, u1 - wingW + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, leftTop + 0.006, 0.028, 0.016, trim);

  // Central skylit ribbed glass barrel-vault arcade spanning between the two wings
  const gu0 = u0 + wingW + 0.01, gu1 = u1 - wingW - 0.01;
  const gH = Math.min(h, leftTop - Y0 - 0.04);
  f.rbox(f.b.g, gu0, v0 + 0.03, gu1, v1 - 0.03, Y0, gH, glass, { e: activeLit > 0 ? 0.2 : 0 });
  const bvY = Y0 + gH + 0.004;
  const rise = Math.min(0.11, (gu1 - gu0) * 0.45);
  f.barrelV(f.b.g, gu0, gu1, v0 + 0.03, v1 - 0.03, bvY, rise, glass, 10, activeLit > 0 ? 0.21 : 0, glass);
  for (let i = 0; i <= 4; i++) {
    const rv = v0 + 0.05 + (i / 4) * (v1 - v0 - 0.1);
    barrelRibV(f, f.b.m, gu0, gu1, rv - 0.006, rv + 0.006, bvY, rise, iron, 10, 0.008, -0.002);
  }
  // Central glowing glass rotunda cupola crowning the arcade crossing
  const dR = Math.min((gu1 - gu0) * 0.48, (v1 - v0) * 0.26);
  const vm = (v0 + v1) * 0.5;
  f.cyl(f.b.s, 0, bvY + rise * 0.52, vm, dR, 0.045, trim, 12);
  f.dome(f.b.g, 0, bvY + rise * 0.52 + 0.047, vm, dR * 0.94, glass, 12, 5, 0.95, activeLit > 0 ? 0.22 : 0);
  f.cyl(f.b.m, 0, bvY + rise * 0.52 + 0.047 + dR * 0.9, vm, 0.014, 0.042, copper, 6, 0.004);

  // Grand arched front galleria entrance portal
  archFace(f, f.b.g, 0, v1 - 0.03, 0, 1, 0, Math.min((gu1 - gu0) * 0.42, 0.14), Y0 + 0.016, Y0 + gH - 0.016, glass, activeLit > 0 ? 0.22 : 0, 0.008, 8);
  fasciaSign(f, gu0 + 0.02, gu1 - 0.02, v1 - 0.02, bvY - 0.016, 0.024, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, u0 + wingW * 0.5, hv * 0.76, Y0, 'planter', iron);
      emitFrontageProp(f, u1 - wingW * 0.5, hv * 0.76, Y0, 'planter', iron);
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 18. Grand Brick Merchant Exchange: Romanesque red-brick & sandstone arcade emporium with corner clock tower. */
export function buildGrandBrickMerchantExchange(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 823, 598);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b0a2')), 0, Y0);
  const brick = wc(rgb('#a44838'));
  const sandstone = wc(rgb('#d2be9e'));
  const slate = wc(rgb('#5a8c80'));
  const glass = dayGlassTint(wc(rgb('#547a8e')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.48;
  const gH = FLOOR_H * 1.15;
  const uH = FLOOR_H * 1.75;
  // Rusticated sandstone arcade base + upper Romanesque brick floors
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, sandstone);
  f.rbox(f.b.s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, Y0 + gH + 0.004, uH, brick, { top: slate });
  cornice(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, Y0 + gH + 0.004 + uH + 0.004, sandstone, 0.02, 0.024);

  // Monumental Romanesque arched ground-floor bays
  const archW = Math.min(0.082, (u1 - u0) * 0.13);
  for (const au of [-hu * 0.48, 0, hu * 0.48]) {
    archFace(f, f.b.g, 0, v1, 0, 1, au, archW, Y0 + 0.02, Y0 + gH - 0.018, glass, activeLit > 0 ? 0.21 : 0, 0.006, 8);
  }
  windowsAround(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, [Y0 + gH + 0.04, Y0 + gH + FLOOR_H * 1.02], seed, {
    lit: activeLit, winH: 0.06, col: glass, sill: sandstone, office: true,
  });

  // Hip slate roof over main exchange hall
  const mainTop = Y0 + gH + 0.004 + uH + 0.032;
  pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, mainTop, 0.12, slate, { kind: 'hip', overhang: 0.02, trim: sandstone });

  // Signature front-left Romanesque corner clock tower with pyramidal slate spire & illuminated clock face
  const tw = Math.min(hu, hv) * 0.46;
  const tu0 = u0 - 0.01, tu1 = u0 + tw, tv0 = v1 - tw, tv1 = v1 + 0.01;
  const tH = mainTop - Y0 + 0.22;
  f.rbox(f.b.s, tu0, tv0, tu1, tv1, Y0, tH, brick);
  f.rbox(f.b.s, tu0 - 0.01, tv0 - 0.01, tu1 + 0.01, tv1 + 0.01, Y0 + tH + 0.004, 0.02, sandstone);
  f.hip(f.b.s, (tu0 + tu1) * 0.5, Y0 + tH + 0.026, (tv0 + tv1) * 0.5, tw + 0.04, tw + 0.04, 0.14, slate);
  clockFace(f, (tu0 + tu1) * 0.5, tv1 + 0.006, 0, 1, Y0 + tH - 0.07, Math.min(tw * 0.34, 0.056), activeLit > 0);
  fasciaSign(f, tu1 + 0.04, u1 - 0.06, v1 + 0.002, Y0 + gH - 0.014, 0.024, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, hu * 0.36, hv * 0.72, Y0, 'bench', sandstone);
      lampPost(f, -hu * 0.72, hv * 0.74, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.74, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 19. Timber Musical-Instrument Atelier: artisan luthier guildhouse with steep slate gable, arched salon bay & finial. */
export function buildTimberMusicalAtelier(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 827, 599);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4baa6')), 0, Y0);
  const cedar = wc(rgb('#a87446'));
  const darkWood = wc(rgb('#6a523e'));
  const cream = wc(rgb('#efe6d2'));
  const slate = wc(rgb('#5f8c78'));
  const brass = wc(rgb('#d6ae4c'));
  const burgundy = wc(rgb('#8c303a'));
  const glass = dayGlassTint(wc(rgb('#5b8092')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.74, v1 = hv * 0.38;
  const gH = FLOOR_H * 1.15;
  const uH = FLOOR_H * 1.05;
  // Ground cedar workshop + overhanging cream-and-timber upper recital salon
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, cedar);
  f.rbox(f.b.s, u0 - 0.018, v0 - 0.014, u1 + 0.018, v1 + 0.018, Y0 + gH + 0.004, uH, cream);
  for (const pu of [u0 - 0.01, 0, u1 + 0.01]) {
    f.rbox(f.b.s, pu - 0.012, v1 + 0.02, pu + 0.012, v1 + 0.032, Y0 + gH + 0.008, uH - 0.008, darkWood);
  }
  // Arched showcase violin/cello window on ground + upper acoustic bay window
  archFace(f, f.b.g, 0, v1, 0, 1, -hu * 0.34, Math.min(0.08, hu * 0.18), Y0 + 0.022, Y0 + gH - 0.016, glass, activeLit > 0 ? 0.22 : 0, 0.006, 8);
  archFace(f, f.b.g, 0, v1, 0, 1, hu * 0.34, Math.min(0.08, hu * 0.18), Y0 + 0.022, Y0 + gH - 0.016, glass, activeLit > 0 ? 0.22 : 0, 0.006, 8);
  windowsAround(f, u0 - 0.018, v0 - 0.014, u1 + 0.018, v1 + 0.018, [Y0 + gH + 0.032], seed, {
    lit: activeLit, winH: 0.06, col: glass, office: true, sill: darkWood,
  });

  // Steep cross-gabled slate artisan roof + gilded rooftop tuning-fork/lyre spire
  const rY = Y0 + gH + 0.004 + uH + 0.006;
  const ridgeY = pitchedRoof(f, u0 - 0.018, v0 - 0.014, u1 + 0.018, v1 + 0.018, rY, 0.18, slate, {
    kind: 'gable', ridgeU: false, overhang: 0.026, gableWall: cream, trim: darkWood,
  });
  f.cyl(f.b.m, 0, ridgeY + 0.002, v1 - 0.04, 0.012, 0.065, brass, 6, 0.004);

  const awD = Math.min(0.08, hv - 0.06 - v1);
  if (!boarded) {
    stripedAwning(f, 0, u0 + 0.04, u1 - 0.04, v1 + 0.006, Y0 + gH - 0.014, awD, burgundy, cream, 0.022);
  }
  fasciaSign(f, -hu * 0.4, hu * 0.4, v1 + 0.02, Y0 + gH + 0.006, 0.022, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.38, hv * 0.72, Y0, 'bench', darkWood);
      emitFrontageProp(f, hu * 0.42, hv * 0.72, Y0, 'planter', cedar);
      lampPost(f, hu * 0.72, hv * 0.74, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 20. Classic Auto & Moto Gallery: streamlined Art Deco racing-green & cream showroom with glass rotunda corner & cars. */
export function buildClassicAutoMotoGallery(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 829, 581);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787e86')), 0, Y0);
  const cream = wc(rgb('#efe8d8'));
  const racingGreen = wc(rgb('#2f644e'));
  const chrome = wc(rgb('#d2dae0'));
  const glass = dayGlassTint(wc(rgb('#5a8da2')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.24;
  const h = FLOOR_H * 1.75;
  // Main streamlined gallery body + flush showroom glazing with chrome mullions & eyebrow + glass turntable rotunda
  f.rbox(f.b.s, u0 + 0.12, v0, u1, v1, Y0, h, cream, { top: wc(rgb('#5c626a')) });
  const gU0 = -hu * 0.18, gU1 = u1 - 0.04, gY0 = Y0 + 0.016, gY1 = Y0 + 0.016 + h * 0.72;
  f.face(f.b.g, 0, v1, 0, 1, gU0, gU1, gY0, gY1, glass, activeLit > 0 ? 0.22 : 0, 0.005);
  for (let i = 0; i < 3; i++) {
    const mu = gU0 + ((i + 1) / 4) * (gU1 - gU0);
    f.rbox(f.b.m, mu - 0.005, v1 + 0.006, mu + 0.005, v1 + 0.015, gY0 + 0.002, gY1 - gY0 - 0.004, chrome);
  }
  f.rbox(f.b.m, gU0 - 0.01, v1 + 0.002, gU1 + 0.01, v1 + 0.036, gY1 + 0.004, 0.014, chrome);

  const dR = Math.min(hu * 0.34, 0.21);
  const dU = u0 + dR + 0.02, dV = v1 - dR * 0.35;
  f.cyl(f.b.s, dU, Y0, dV, dR + 0.01, 0.028, racingGreen, 14);
  f.cyl(f.b.g, dU, Y0 + 0.032, dV, dR, h - 0.034, glass, 14, dR, undefined, activeLit > 0 ? 0.22 : 0);
  for (let i = 0; i < 4; i++) {
    const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
    f.box(f.b.m, dU + Math.cos(ang) * (dR + 0.005), Y0 + 0.034, dV + Math.sin(ang) * (dR + 0.005), 0.01, h - 0.038, 0.01, chrome);
  }
  f.cyl(f.b.s, dU, Y0 + h + 0.006, dV, dR + 0.024, 0.052, cream, 14);
  // Stepped racing-green + chrome Deco crown ring & spirelet atop rotunda drum
  const drumTop = Y0 + h + 0.058;
  f.cyl(f.b.s, dU, drumTop + 0.004, dV, dR * 0.82, 0.022, racingGreen, 14);
  f.cyl(f.b.m, dU, drumTop + 0.03, dV, dR * 0.56, 0.016, chrome, 14);
  f.cyl(f.b.m, dU, drumTop + 0.05, dV, 0.014, 0.075, chrome, 6, 0.004);
  // Horizontal Art Deco chrome speed-lines wrapping cornice + main roof parapet
  f.rbox(f.b.s, u0 + 0.1, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h + 0.004, 0.038, racingGreen);
  f.rbox(f.b.m, u0 + 0.09, v1 + 0.012, u1 + 0.014, v1 + 0.022, Y0 + h + 0.014, 0.014, chrome);
  parapet(f, u0 + 0.11, v0, u1, v1, Y0 + h + 0.046, 0.024, 0.016, cream);
  // Rooftop stepped showroom fin & backlit sky-sign
  f.rbox(f.b.s, -hu * 0.24, v0 + 0.12, hu * 0.52, v0 + 0.24, Y0 + h + 0.048, 0.095, cream, { top: racingGreen });
  f.rbox(f.b.m, -hu * 0.2, v0 + 0.244, hu * 0.48, v0 + 0.256, Y0 + h + 0.082, 0.028, chrome);
  fasciaSign(f, -hu * 0.16, hu * 0.68, v1 + 0.024, Y0 + h + 0.01, 0.022, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    hvac(f, hu * 0.62, v0 + 0.06, Y0 + h + 0.048, 0.07, 0.05, 0.036);
    if (!boarded) {
      // Vintage showcase cars parked on the gallery apron
      car(f, -hu * 0.12, hv * 0.62, true, wc(rgb('#c43430')), Y0);
      car(f, hu * 0.44, hv * 0.62, true, racingGreen, Y0);
      lampPost(f, -hu * 0.74, hv * 0.74, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 21. Modernist Ceramic & Tile Showroom: cobalt-and-terracotta glazed breeze-block pavilion with aqua reflecting trough. */
export function buildCeramicTileShowroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 839, 582);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d2cbc0')), 0, Y0);
  const concrete = wc(rgb('#e6e2d8'));
  const cobalt = wc(rgb('#2f64a4'));
  const terracotta = wc(rgb('#c86442'));
  const glass = dayGlassTint(wc(rgb('#5b8ca2')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.34;
  const h = FLOOR_H * 1.9;
  // Recessed glass gallery core
  f.rbox(f.b.g, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.04, Y0, h, glass, { e: activeLit > 0 ? 0.2 : 0 });
  // Sculptural glazed ceramic tile feature walls flanking left (cobalt) and right (terracotta)
  f.rbox(f.b.s, u0, v0, u0 + (u1 - u0) * 0.28, v1, Y0, h + 0.024, cobalt);
  f.rbox(f.b.s, u1 - (u1 - u0) * 0.28, v0, u1, v1, Y0, h + 0.024, terracotta);
  // Crisp breeze-block vertical louver ribs across the central glazed showroom bay
  const mid0 = u0 + (u1 - u0) * 0.31, mid1 = u1 - (u1 - u0) * 0.31;
  for (let i = 0; i <= 4; i++) {
    const lu = mid0 + (i / 4) * (mid1 - mid0);
    f.rbox(f.b.s, lu - 0.008, v1 - 0.036, lu + 0.008, v1 + 0.008, Y0 + 0.004, h - 0.008, concrete);
  }
  // Sweeping cantilevered white concrete pergola roof slab + twin roof skylights
  const roofY = Y0 + h + 0.028;
  f.rbox(f.b.s, u0 - 0.05, v0 - 0.04, u1 + 0.05, v1 + 0.1, roofY, 0.032, concrete, { top: wc(rgb('#b8b4aa')) });
  litSkylightPrismU(f, u0 + 0.1, u1 - 0.1, v0 + 0.1, v1 - 0.1, roofY + 0.036, 0.055, glass, cobalt, activeLit > 0 ? 0.2 : 0);

  // Foreground shallow architectural reflecting water trough (e = 3.62 aqua pool band)
  const pV0 = v1 + 0.14, pV1 = hv * 0.72;
  f.rbox(f.b.s, -hu * 0.58, pV0, hu * 0.58, pV1, Y0, 0.018, concrete);
  if (activeLit > 0) {
    f.flat(f.b.e, -hu * 0.54, pV0 + 0.02, hu * 0.54, pV1 - 0.02, Y0 + 0.02, AQUA_POOL, 3.62);
  } else {
    f.flat(f.b.s, -hu * 0.54, pV0 + 0.02, hu * 0.54, pV1 - 0.02, Y0 + 0.02, wc(rgb('#4d8ca2')));
  }
  fasciaSign(f, -hu * 0.38, hu * 0.38, v1 + 0.102, roofY + 0.006, 0.02, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.72, 0.42, 0.62, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, hu * 0.7, hv * 0.72, Y0, 'planter', terracotta);
      emitFrontageProp(f, 0, hv * 0.82, Y0, 'bench', cobalt);
    }
  });

  detail(f, () => {
    stripes(f, -hu * 0.55, hu * 0.55, hv * 0.76, hv * 0.9, Y0 + 0.0025, 6, 0.09, terracotta);
  });
}

/** 22. Beaux-Arts Marble Trust Bank: Carrara marble temple bank with 6-column pedimented portico & arched banking hall. */
export function buildBeauxArtsMarbleTrustBank(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 853, 583);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c6c2b8')), 0, Y0);
  const marble = wc(rgb('#f2eee6'));
  const granite = wc(rgb('#9a9894'));
  const bronze = wc(rgb('#6a5e48'));
  const copper = wc(rgb('#6ba292'));
  const glass = dayGlassTint(wc(rgb('#527c92')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.34;
  // Grand elevated granite podium steps + main Carrara marble banking hall
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.02, u1 + 0.03, v1 + 0.16, Y0, 0.028, granite);
  f.rbox(f.b.s, u0 - 0.01, v0, u1 + 0.01, v1 + 0.11, Y0 + 0.032, 0.024, shade(marble, 0.94));
  const hallY = Y0 + 0.06;
  const hallH = FLOOR_H * 2.25;
  f.rbox(f.b.s, u0, v0, u1, v1, hallY, hallH, marble, { top: wc(rgb('#788088')) });

  // Tall arched banking hall windows on left/right flanks
  for (const side of [1, 3]) {
    const nu = side === 1 ? 1 : -1;
    const cu = side === 1 ? u1 : u0;
    const vm = (v0 + v1) * 0.5;
    for (const dt of [-0.14, 0, 0.14]) {
      archFace(f, f.b.g, cu, vm, nu, 0, dt, 0.044, hallY + 0.04, hallY + hallH - 0.06, glass, activeLit > 0 ? 0.21 : 0, 0.006, 6);
    }
  }
  // Monumental bronze arched banking portal behind classical portico
  archFace(f, f.b.g, 0, v1, 0, 1, 0, Math.min(0.11, hu * 0.22), hallY + 0.016, hallY + hallH - 0.05, glass, activeLit > 0 ? 0.22 : 0, 0.006, 8);
  portico(f, -hu * 0.62, hu * 0.62, v1 + 0.004, Math.min(0.14, hv - 0.08 - v1), hallY, hallH - 0.02, 6, marble, true, copper);

  // Classical entablature, coffered marble attic parapet & raised bronze-and-glass skylight monitor
  const topY = hallY + hallH + 0.004;
  cornice(f, u0, v0, u1, v1, topY, marble, 0.022, 0.026);
  parapet(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, topY + 0.03, 0.036, 0.02, marble);
  litSkylightPrismU(f, u0 + 0.12, u1 - 0.12, v0 + 0.12, v1 - 0.12, topY + 0.036, 0.075, glass, copper, activeLit > 0 ? 0.2 : 0);
  void seed;

  detail(f, () => {
    if (!boarded) {
      mooringBollard(f, -hu * 0.66, hv * 0.68, Y0, 0.85, bronze);
      mooringBollard(f, hu * 0.66, hv * 0.68, Y0, 0.85, bronze);
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.1, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.1, activeLit > 0);
    }
  });
}

/** 23. Timber-and-Glass Community Credit Union: exposed glulam timber butterfly-roof civic pavilion with emerald LED sign. */
export function buildTimberGlassCreditUnion(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 857, 584);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4c8c0')), 0, Y0);
  const glulam = wc(rgb('#b8844c'));
  const stone = wc(rgb('#ded8cc'));
  const roofDark = wc(rgb('#8a5f44'));
  const glass = dayGlassTint(wc(rgb('#568ca0')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.74, v1 = hv * 0.36;
  const h = FLOOR_H * 1.9;
  // Ground stone vault core at rear + luminous double-height timber-mullioned banking lobby
  const gv0 = v0 + (v1 - v0) * 0.39;
  f.rbox(f.b.s, u0, v0, u1, v0 + (v1 - v0) * 0.38, Y0, h, stone);
  f.rbox(f.b.g, u0 + 0.03, gv0, u1 - 0.03, v1, Y0, h, glass, { e: activeLit > 0 ? 0.2 : 0 });
  for (let i = 0; i < 4; i++) {
    const mu = u0 + 0.06 + (i / 3) * (u1 - u0 - 0.12);
    f.rbox(f.b.s, mu - 0.006, v1 + 0.002, mu + 0.006, v1 + 0.012, Y0 + 0.002, h - 0.004, glulam);
  }
  for (const mv of [gv0 + (v1 - gv0) * 0.33, gv0 + (v1 - gv0) * 0.67]) {
    f.rbox(f.b.s, u0 + 0.018, mv - 0.006, u0 + 0.028, mv + 0.006, Y0 + 0.002, h - 0.004, glulam);
    f.rbox(f.b.s, u1 - 0.028, mv - 0.006, u1 - 0.018, mv + 0.006, Y0 + 0.002, h - 0.004, glulam);
  }
  // Exposed exterior glulam timber V-columns supporting sweeping cantilevered timber roof deck
  for (const cu of [-hu * 0.56, 0, hu * 0.56]) {
    emitStrut(f, f.b.s, [cu, Y0 + 0.004, v1 + 0.032], [cu - 0.04, Y0 + h + 0.01, v1 + 0.06], 0.011, glulam);
    emitStrut(f, f.b.s, [cu, Y0 + 0.004, v1 + 0.032], [cu + 0.04, Y0 + h + 0.01, v1 + 0.06], 0.011, glulam);
  }
  // Soaring warm glulam cantilevered roof soffit + crisp dark-zinc roof plane + stone-framed planted green roof tray
  const rY = Y0 + h + 0.006;
  f.rbox(f.b.s, u0 - 0.06, v0 - 0.04, u1 + 0.06, v1 + 0.12, rY, 0.022, glulam);
  f.rbox(f.b.m, u0 - 0.07, v0 - 0.05, u1 + 0.07, v1 + 0.13, rY + 0.026, 0.018, roofDark);
  parapet(f, u0 + 0.058, v0 + 0.058, u1 - 0.058, v1 - 0.018, rY + 0.048, 0.024, 0.018, stone);
  f.rbox(f.b.s, u0 + 0.08, v0 + 0.08, u1 - 0.08, v1 - 0.04, rY + 0.048, 0.018, wc(rgb('#588c48')));
  litSkylightPrismU(f, -hu * 0.36, hu * 0.36, v0 + 0.14, v1 - 0.12, rY + 0.07, 0.052, glass, glulam, activeLit > 0 ? 0.2 : 0);

  // Self-colored emerald-mint credit union LED fascia bar (e = 3.88)
  fasciaSign(f, -hu * 0.44, hu * 0.44, v1 + 0.132, rY + 0.026, 0.018, EMERALD_LED, activeLit, 3.88);

  detail(f, () => {
    mooringBollard(f, -hu * 0.48, hv * 0.68, Y0, 0.85, roofDark);
    mooringBollard(f, hu * 0.48, hv * 0.68, Y0, 0.85, roofDark);
    f.tree(-hu * 0.7, hv * 0.72, 0.42, 0.28, false, Y0);
    f.tree(hu * 0.7, hv * 0.72, 0.42, 0.48, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.26, hv * 0.72, Y0, 'bench', glulam);
      emitFrontageProp(f, hu * 0.26, hv * 0.72, Y0, 'rack', roofDark);
    }
  });
}

/** 24. Art Deco Gold-Leaf Bullion Bank: fluted limestone & lifted-granite setback fortress with gilded fins & ziggurat crown. */
export function buildArtDecoGoldBullionBank(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 859, 585);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#72767e')), 0, Y0);
  const granite = wc(rgb('#4d535e'));
  const limestone = wc(rgb('#e6dcc6'));
  const gold = wc(rgb('#ddb24c'));
  const glass = dayGlassTint(wc(rgb('#4c748a')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.48;
  // Granite fortress podium + recessed monumental gilded-bronze arch vault portal
  const pH = FLOOR_H * 1.35;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, pH, granite);
  archFace(f, f.b.g, 0, v1, 0, 1, 0, Math.min(0.11, hu * 0.22), Y0 + 0.014, Y0 + pH - 0.02, glass, activeLit > 0 ? 0.22 : 0, 0.008, 8);
  f.rbox(f.b.m, -hu * 0.34, v1 + 0.002, hu * 0.34, v1 + 0.018, Y0 + pH - 0.018, 0.016, gold);

  // Fluted limestone mid-section + soaring vertical gold-leaf Deco fins
  const mY = Y0 + pH + 0.004;
  const mH = FLOOR_H * 2.15;
  f.rbox(f.b.s, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, mY, mH, limestone, { top: granite });
  windowsAround(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, [mY + 0.036, mY + FLOOR_H * 1.15], seed, {
    lit: activeLit, winH: 0.072, col: glass, office: true, sill: gold,
  });
  for (let i = 0; i < 5; i++) {
    const fu = u0 + 0.08 + (i / 4) * (u1 - u0 - 0.16);
    f.rbox(f.b.m, fu - 0.011, v1 - 0.038, fu + 0.011, v1 - 0.014, mY + 0.006, mH + 0.048, gold);
  }

  // Stepped Art Deco ziggurat bullion crown with warm architectural uplight bands
  const cY = mY + mH + 0.004;
  f.rbox(f.b.s, u0 + 0.14, v0 + 0.14, u1 - 0.14, v1 - 0.14, cY, 0.095, limestone, { top: gold });
  f.rbox(f.b.m, u0 + 0.24, v0 + 0.24, u1 - 0.24, v1 - 0.24, cY + 0.099, 0.075, gold);
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.13, v1 - 0.138, u1 - 0.13, v1 - 0.126, cY + 0.072, 0.016, WARM_SIGN, { e: 2.86 });
  } else {
    f.rbox(f.b.m, u0 + 0.13, v1 - 0.138, u1 - 0.13, v1 - 0.126, cY + 0.072, 0.016, DARK_HOUSING);
  }

  detail(f, () => {
    if (!boarded) {
      mooringBollard(f, -hu * 0.52, hv * 0.72, Y0, 0.9, gold);
      mooringBollard(f, hu * 0.52, hv * 0.72, Y0, 0.9, gold);
      lampPost(f, -hu * 0.74, hv * 0.74, Y0, 0.1, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.74, Y0, 0.1, activeLit > 0);
    }
  });
}

/** 25. Grand Opera Music Hall: Second Empire cream-and-rose limestone opera house with arched loggia & copper dome. */
export function buildGrandOperaMusicHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 863, 586);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c2b6')), 0, Y0);
  const stone = wc(rgb('#f0e6d6'));
  const rose = wc(rgb('#d8b6aa'));
  const copper = wc(rgb('#629c8a'));
  const gold = wc(rgb('#dcaf48'));
  const crimson = wc(rgb('#9e2c36'));
  const glass = dayGlassTint(wc(rgb('#587e92')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.44;
  const gH = FLOOR_H * 1.15;
  const uH = FLOOR_H * 1.45;
  // Rusticated grand foyer base + ornate rose-and-cream arched upper loggia
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, stone);
  f.rbox(f.b.s, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, Y0 + gH + 0.004, uH, rose, { top: copper });
  for (const au of [-hu * 0.48, 0, hu * 0.48]) {
    archFace(f, f.b.g, 0, v1, 0, 1, au, Math.min(0.08, hu * 0.16), Y0 + 0.018, Y0 + gH - 0.016, glass, activeLit > 0 ? 0.22 : 0, 0.006, 8);
    archFace(f, f.b.g, 0, v1 - 0.012, 0, 1, au, Math.min(0.072, hu * 0.15), Y0 + gH + 0.024, Y0 + gH + uH - 0.026, glass, activeLit > 0 ? 0.21 : 0, 0.006, 8);
  }
  // Ornate gilded balustrade cornice + Second Empire green-copper mansard
  const topY = Y0 + gH + 0.004 + uH + 0.004;
  cornice(f, u0, v0, u1, v1, topY, stone, 0.02, 0.022);
  const mTop = mansard(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, topY + 0.026, 0.095, copper, activeLit, seed);

  // Monumental central copper opera dome on drum + gilded Apollo lyre finial
  const dR = Math.min(hu, hv) * 0.36;
  const dTop = domeOnDrum(f, 0, (v0 + v1) * 0.5, mTop + 0.004, dR, 0.075, stone, copper, true, activeLit);
  f.cyl(f.b.m, 0, dTop + 0.002, (v0 + v1) * 0.5, 0.014, 0.048, gold, 6, 0.004);
  fasciaSign(f, -hu * 0.48, hu * 0.48, v1 + 0.002, Y0 + gH - 0.01, 0.022, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    // Crimson opera red-carpet runner & classical twin candelabra lamps
    pad(f, -0.085, v1 + 0.02, 0.085, hv - 0.04, crimson, Y0, 0.006);
    if (!boarded) {
      lampPost(f, -hu * 0.68, hv * 0.74, Y0, 0.1, activeLit > 0);
      lampPost(f, hu * 0.68, hv * 0.74, Y0, 0.1, activeLit > 0);
      emitFrontageProp(f, -hu * 0.4, hv * 0.72, Y0, 'planter', gold);
      emitFrontageProp(f, hu * 0.4, hv * 0.72, Y0, 'planter', gold);
    }
  });
}

/** 26. Bowstring Bowling & Recreation Palace: wide-span barrel bowstring hall with Googie butterfly canopy & neon fins. */
export function buildBowstringBowlingPalace(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 877, 587);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#727880')), 0, Y0);
  const cream = wc(rgb('#efe8d8'));
  const teal = wc(rgb('#34848e'));
  const coral = wc(rgb('#dc5e4c'));
  const steel = wc(rgb('#5c6672'));
  const glass = dayGlassTint(wc(rgb('#588ca4')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.78, v1 = hv * 0.28;
  const h = FLOOR_H * 1.4;
  // Wide-span bowling concourse hall + dramatic ribbed bowstring-truss barrel roof
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cream);
  f.face(f.b.g, 0, v1, 0, 1, u0 + 0.06, u1 - 0.06, Y0 + 0.022, Y0 + h - 0.026, glass, activeLit > 0 ? 0.22 : 0, 0.005);
  const bvY = Y0 + h + 0.004;
  f.barrelU(f.b.m, u0 + 0.01, u1 - 0.01, v0 + 0.01, v1 - 0.01, bvY, 0.11, wc(rgb('#c8d0d8')), 12, 0, teal);
  for (let i = 0; i <= 4; i++) {
    const ru = u0 + 0.04 + (i / 4) * (u1 - u0 - 0.08);
    barrelRibU(f, f.b.m, ru - 0.008, ru + 0.008, v0 + 0.01, v1 - 0.01, bvY, 0.11, coral, 12, 0.009, -0.002);
  }

  // Playful Googie angled entrance canopy supported by diagonal V-struts + glowing neon accent bar
  const cV0 = v1 + 0.006, cV1 = v1 + Math.min(0.18, hv - 0.08 - v1);
  f.rbox(f.b.s, -hu * 0.62, cV0, hu * 0.62, cV1, Y0 + h - 0.024, 0.022, teal);
  for (const su of [-hu * 0.44, hu * 0.44]) {
    emitStrut(f, f.b.m, [su, Y0 + 0.004, cV1 - 0.02], [su, Y0 + h - 0.026, cV1 - 0.015], 0.01, steel);
  }
  // Soaring Googie neon fin rising above entrance canopy (outside detail)
  f.rbox(f.b.s, -0.024, cV0 + 0.02, 0.024, cV1 + 0.02, Y0 + h + 0.004, 0.22, coral);
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.56, cV1 + 0.004, hu * 0.56, cV1 + 0.016, Y0 + h - 0.02, 0.016, COOL_LED, { e: 3.88 });
    f.rbox(f.b.e, -0.014, cV1 + 0.022, 0.014, cV1 + 0.034, Y0 + h + 0.03, 0.16, rgb('#ff745c'), { e: 1.2 });
  } else {
    f.rbox(f.b.m, -hu * 0.56, cV1 + 0.004, hu * 0.56, cV1 + 0.016, Y0 + h - 0.02, 0.016, DARK_HOUSING);
    f.rbox(f.b.m, -0.014, cV1 + 0.022, 0.014, cV1 + 0.034, Y0 + h + 0.03, 0.16, DARK_HOUSING);
  }

  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.72, true, coral, Y0);
      car(f, hu * 0.44, hv * 0.72, true, teal, Y0);
      emitFrontageProp(f, 0, hv * 0.74, Y0, 'bench', teal);
    }
  });
}

/** 27. Luxury Couture Corner Maison: champagne travertine flagship with tall gold-framed arches & illuminated atelier skylight. */
export function buildLuxuryCoutureCornerMaison(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 881, 588);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d6cfc4')), 0, Y0);
  const travertine = wc(rgb('#f0e8da'));
  const champagne = wc(rgb('#d6ba82'));
  const zinc = wc(rgb('#667d92'));
  const glass = dayGlassTint(wc(rgb('#5c8296')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.46;
  const gH = FLOOR_H * 1.45;
  const uH = FLOOR_H * 1.65;
  // Double-height travertine flagship vitrine podium + fluted upper couture salons
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, travertine);
  for (const au of [-hu * 0.44, 0, hu * 0.44]) {
    archFace(f, f.b.g, 0, v1, 0, 1, au, Math.min(0.08, hu * 0.16), Y0 + 0.018, Y0 + gH - 0.024, glass, activeLit > 0 ? 0.22 : 0, 0.006, 8);
  }
  f.rbox(f.b.m, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + gH + 0.004, 0.02, champagne);
  const uY = Y0 + gH + 0.028;
  f.rbox(f.b.s, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, uY, uH, shade(travertine, 0.97), { top: zinc });
  windowsAround(f, u0 + 0.014, v0 + 0.014, u1 - 0.014, v1 - 0.014, [uY + 0.036, uY + FLOOR_H * 0.92], seed, {
    lit: activeLit, winH: 0.06, col: glass, sill: champagne, office: true,
  });
  // Fluted champagne-brass vertical piers along front upper facade
  for (const pu of [u0 + 0.03, -hu * 0.26, hu * 0.26, u1 - 0.03]) {
    f.rbox(f.b.m, pu - 0.012, v1 - 0.012, pu + 0.012, v1 + 0.006, uY + 0.006, uH - 0.012, champagne);
  }
  // Recessed Parisian zinc mansard + illuminated couture atelier skylight prism
  const mTop = mansard(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, uY + uH + 0.004, 0.1, zinc, activeLit, seed + 5);
  litSkylightPrismU(f, u0 + 0.14, u1 - 0.14, v0 + 0.14, v1 - 0.14, mTop + 0.004, 0.052, glass, champagne, activeLit > 0 ? 0.21 : 0);
  fasciaSign(f, -hu * 0.42, hu * 0.42, v1 + 0.012, Y0 + gH + 0.004, 0.02, WARM_SIGN, activeLit, 2.88);

  detail(f, () => {
    if (!boarded) {
      // Manicured boxwood planters flanking entrance + Parisian lamps
      for (const pu of [-hu * 0.36, hu * 0.36]) {
        f.box(f.b.s, pu, Y0, hv * 0.72, 0.044, 0.026, 0.044, travertine);
        f.cyl(f.b.s, pu, Y0 + 0.028, hv * 0.72, 0.022, 0.024, wc(rgb('#3e6e42')), 8);
      }
      lampPost(f, -hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 28. Solar-Canopy EV Mobility Showroom: swept cantilevered PV solar wing over transparent EV glass pavilion. */
export function buildSolarCanopyEvShowroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 883, 589);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9aa0a6')), 0, Y0);
  const white = wc(rgb('#eef2f6'));
  const silver = wc(rgb('#c4ccd4'));
  const pvBlue = wc(rgb('#34527a'));
  const glass = dayGlassTint(wc(rgb('#5892ac')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.74, v1 = hv * 0.18;
  const h = FLOOR_H * 1.7;
  // Transparent EV showcase pavilion
  f.rbox(f.b.g, u0, v0, u1, v1, Y0, h, glass, { e: activeLit > 0 ? 0.21 : 0 });
  for (const mu of [u0 - 0.006, 0, u1 + 0.006]) {
    f.box(f.b.m, mu, Y0 + 0.004, v1 + 0.006, 0.012, h - 0.008, 0.012, silver);
  }
  // Sweeping cantilevered photovoltaic solar wing extending over the front EV charging forecourt
  const cU0 = -hu * 0.88, cU1 = hu * 0.88, cV0 = v0 - 0.04, cV1 = hv * 0.62;
  const rY = Y0 + h + 0.006;
  f.rbox(f.b.s, cU0, cV0, cU1, cV1, rY, 0.024, white);
  // Dark-blue solar PV cell array panels seated cleanly above the white wing
  for (let i = 0; i < 3; i++) {
    const pvU0 = cU0 + 0.06 + i * ((cU1 - cU0 - 0.16) / 3);
    const pvU1 = pvU0 + ((cU1 - cU0 - 0.16) / 3) - 0.02;
    f.rbox(f.b.m, pvU0, cV0 + 0.05, pvU1, cV1 - 0.05, rY + 0.028, 0.014, pvBlue);
  }
  // Sculptural angled aluminum V-struts supporting the cantilevered charging canopy
  for (const su of [-hu * 0.56, hu * 0.56]) {
    emitStrut(f, f.b.m, [su, Y0 + 0.004, hv * 0.44], [su - 0.05, rY - 0.002, hv * 0.54], 0.011, silver);
    emitStrut(f, f.b.m, [su, Y0 + 0.004, hv * 0.44], [su + 0.05, rY - 0.002, hv * 0.54], 0.011, silver);
  }
  // Glowing cyan EV-charging halo LED fascia strip (e = 3.88)
  fasciaSign(f, cU0 + 0.06, cU1 - 0.06, cV1 + 0.002, rY + 0.004, 0.016, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    // Sleek EV charging pedestals + 2 electric showcase cars under solar canopy
    for (const cu of [-hu * 0.24, hu * 0.24]) {
      f.box(f.b.m, cu, Y0, hv * 0.28, 0.018, 0.048, 0.018, white);
      if (activeLit > 0) {
        f.box(f.b.e, cu, Y0 + 0.05, hv * 0.28, 0.014, 0.01, 0.014, COOL_LED, { e: 3.88 });
      } else {
        f.box(f.b.m, cu, Y0 + 0.05, hv * 0.28, 0.014, 0.01, 0.014, DARK_HOUSING);
      }
    }
    if (!boarded) {
      car(f, -hu * 0.28, hv * 0.52, true, wc(rgb('#e6eef4')), Y0);
      car(f, hu * 0.28, hv * 0.52, true, wc(rgb('#3880a8')), Y0);
      emitFrontageProp(f, -hu * 0.72, hv * 0.76, Y0, 'planter', silver);
    }
  });

  detail(f, () => {
    stripes(f, -hu * 0.7, hu * 0.7, hv * 0.62, hv * 0.9, Y0 + 0.0025, 4, 0.02, white);
    paint(f, -hu * 0.74, hv * 0.34, hu * 0.74, hv * 0.4, Y0 + 0.0025, wc(rgb('#4fb286')));
  });
}

// ============================================================================
// GROUP C: OFFICES, TECH PARKS & DATA CENTERS (12)
// ============================================================================

/** 29. Chicago Terracotta Bay Office: glazed terracotta commercial block with projecting oriel bays & bracketed cornice. */
export function buildChicagoTerracottaBayOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 887, 590);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a8a298')), 0, Y0);
  const terra = wc(rgb('#bc6848'));
  const cream = wc(rgb('#ebe0cc'));
  const roofDark = wc(rgb('#a3988a'));
  const glass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.56;
  const floors = lot.level >= 3 ? 6 : lot.level >= 2 ? 4 : 3;
  const gH = FLOOR_H * 1.25;
  const midH = floors * FLOOR_H;

  // Rusticated terracotta retail/lobby base + main Chicago School shaft
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, shade(terra, 0.88));
  if (u1 - u0 > 0.35 && v1 + 0.09 <= hv - 0.02) {
    shopfrontUnits(f, u0 + 0.04, u1 - 0.04, v1, Y0, gH, seed, { lit: activeLit, boarded, awnings: true });
  } else {
    f.face(f.b.g, 0, v1, 0, 1, u0 + 0.06, u1 - 0.06, Y0 + 0.024, Y0 + gH - 0.024, glass, activeLit > 0 ? 0.21 : 0, 0.006);
  }

  const mY = Y0 + gH + 0.004;
  f.rbox(f.b.s, u0, v0, u1, v1, mY, midH, terra, { top: roofDark });
  const rowList: number[] = [];
  for (let i = 0; i < floors; i++) rowList.push(mY + i * FLOOR_H + 0.026);
  windowsAround(f, u0, v0, u1, v1, rowList, seed + 5, { lit: activeLit, winH: 0.056, col: glass, office: true, sill: cream });

  // Signature projecting Chicago School terracotta oriel bay columns on front facade
  for (const bu of [-hu * 0.42, hu * 0.42]) {
    const bw = Math.min(0.11, hu * 0.24);
    f.rbox(f.b.s, bu - bw, v1 + 0.002, bu + bw, v1 + 0.052, mY + 0.012, midH - 0.024, cream);
    for (let i = 0; i < floors; i++) {
      f.face(f.b.g, bu, v1 + 0.052, 0, 1, -bw + 0.016, bw - 0.016, mY + i * FLOOR_H + 0.026, mY + i * FLOOR_H + 0.082, glass, activeLit > 0 ? 0.2 : 0, 0.004);
    }
  }

  // Heavy projecting bracketed Chicago cornice + recessed attic penthouse
  const topY = mY + midH + 0.004;
  cornice(f, u0, v0, u1, v1, topY, cream, 0.032, 0.034);
  parapet(f, u0 + 0.012, v0 + 0.012, u1 - 0.012, v1 - 0.012, topY + 0.038, 0.032, 0.018, terra);
  f.rbox(f.b.s, u0 + 0.14, v0 + 0.14, u1 - 0.14, v1 - 0.14, topY + 0.038, 0.09, shade(terra, 0.9), { top: roofDark });

  detail(f, () => {
    waterTank(f, u0 + 0.18, v0 + 0.18, topY + 0.132, 0.72);
    hvac(f, u1 - 0.2, v0 + 0.2, topY + 0.132, 0.075, 0.06, 0.036);
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 30. Bronze Curtain-Wall Seagram Tower: Miesian bronze-anodized glass tower set back behind twin aqua reflecting pools. */
export function buildBronzeCurtainSeagramTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 907, 591);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d4cdc0')), 0, Y0);
  const bronze = wc(rgb('#5a4e46'));
  const travertine = wc(rgb('#e6dfd2'));
  const glass = dayGlassTint(wc(rgb('#4d6e82')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.72, u1 = hu * 0.72, v0 = -hv * 0.82, v1 = hv * 0.24;
  const lobbyH = FLOOR_H * 1.45;
  const floors = lot.level >= 3 ? 8 : lot.level >= 2 ? 5 : 4;
  const shaftH = floors * FLOOR_H;

  // Raised travertine granite plinth + recessed glass Miesian lobby behind perimeter bronze pilotis
  f.rbox(f.b.s, u0 - 0.06, v0 - 0.02, u1 + 0.06, v1 + 0.08, Y0, 0.024, travertine);
  const baseY = Y0 + 0.028;
  f.rbox(f.b.g, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, baseY, lobbyH, glass, { e: activeLit > 0 ? 0.21 : 0 });
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + (i / 4) * (u1 - u0);
    f.box(f.b.m, pu, baseY, v1, 0.018, lobbyH, 0.018, bronze);
    f.box(f.b.m, pu, baseY, v0, 0.018, lobbyH, 0.018, bronze);
  }

  // Soaring Miesian bronze curtain-wall glass shaft + extruded bronze I-beam mullions
  const sY = baseY + lobbyH + 0.004;
  f.rbox(f.b.g, u0, v0, u1, v1, sY, shaftH, glass, { e: activeLit > 0 ? 0.18 : 0 });
  f.rbox(f.b.m, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, sY + shaftH + 0.004, 0.024, bronze);
  const rowList: number[] = [];
  for (let i = 0; i < floors; i++) rowList.push(sY + i * FLOOR_H + 0.024);
  windowsAround(f, u0, v0, u1, v1, rowList, seed, { lit: activeLit, winH: 0.052, col: glass, office: true });
  for (let i = 0; i <= 5; i++) {
    const mu = u0 + (i / 5) * (u1 - u0);
    f.rbox(f.b.m, mu - 0.006, v1 + 0.002, mu + 0.006, v1 + 0.014, sY + 0.004, shaftH - 0.008, bronze);
    f.rbox(f.b.m, mu - 0.006, v0 - 0.014, mu + 0.006, v0 - 0.002, sY + 0.004, shaftH - 0.008, bronze);
  }
  for (let i = 0; i < 4; i++) {
    const mv = v0 + 0.04 + (i / 3) * (v1 - v0 - 0.08);
    f.rbox(f.b.m, u1 + 0.002, mv - 0.006, u1 + 0.014, mv + 0.006, sY + 0.004, shaftH - 0.008, bronze);
    f.rbox(f.b.m, u0 - 0.014, mv - 0.006, u0 - 0.002, mv + 0.006, sY + 0.004, shaftH - 0.008, bronze);
  }
  // Main roof parapet + louvered bronze mechanical crown penthouse with subtle warm roof uplight band
  const cY = sY + shaftH + 0.032;
  parapet(f, u0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, cY, 0.022, 0.014, bronze);
  f.rbox(f.b.m, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, cY, 0.11, shade(bronze, 0.92));
  for (let i = 0; i < 5; i++) {
    const fu = u0 + 0.08 + (i / 4) * (u1 - u0 - 0.16);
    f.rbox(f.b.m, fu - 0.005, v1 - 0.048, fu + 0.005, v1 - 0.038, cY + 0.004, 0.064, bronze);
    f.rbox(f.b.m, fu - 0.005, v0 + 0.038, fu + 0.005, v0 + 0.048, cY + 0.004, 0.102, bronze);
  }
  for (let i = 0; i < 3; i++) {
    const fv = v0 + 0.09 + (i / 2) * (v1 - v0 - 0.18);
    f.rbox(f.b.m, u1 - 0.048, fv - 0.005, u1 - 0.038, fv + 0.005, cY + 0.004, 0.102, bronze);
    f.rbox(f.b.m, u0 + 0.038, fv - 0.005, u0 + 0.048, fv + 0.005, cY + 0.004, 0.102, bronze);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.07, v1 - 0.048, u1 - 0.07, v1 - 0.036, cY + 0.072, 0.014, WARM_SIGN, { e: 2.86 });
  } else {
    f.rbox(f.b.m, u0 + 0.07, v1 - 0.048, u1 - 0.07, v1 - 0.036, cY + 0.072, 0.014, DARK_HOUSING);
  }

  // Iconic symmetrical twin aqua reflecting pools flanking the front travertine plaza (e = 3.62)
  const pV0 = hv * 0.42, pV1 = hv * 0.78;
  for (const sgn of [-1, 1]) {
    const pu0 = sgn < 0 ? -hu * 0.78 : hu * 0.22;
    const pu1 = sgn < 0 ? -hu * 0.22 : hu * 0.78;
    f.rbox(f.b.s, pu0, pV0, pu1, pV1, Y0, 0.018, travertine);
    if (activeLit > 0) {
      f.flat(f.b.e, pu0 + 0.02, pV0 + 0.02, pu1 - 0.02, pV1 - 0.02, Y0 + 0.02, AQUA_POOL, 3.62);
    } else {
      f.flat(f.b.s, pu0 + 0.02, pV0 + 0.02, pu1 - 0.02, pV1 - 0.02, Y0 + 0.02, wc(rgb('#4c8ca2')));
    }
  }

  detail(f, () => {
    if (!boarded) {
      emitFrontageProp(f, 0, hv * 0.72, Y0, 'bench', travertine);
      lampPost(f, -hu * 0.84, hv * 0.82, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.84, hv * 0.82, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 31. Sawtooth Brick Publishing House: red-brick editorial press loft with 3 north-light skylights & clock penthouse. */
export function buildSawtoothBrickPublishingHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 911, 592);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a49e94')), 0, Y0);
  const brick = wc(rgb('#a84b3a'));
  const iron = wc(rgb('#4d5660'));
  const limestone = wc(rgb('#dfd4be'));
  const glass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.48;
  const h = FLOOR_H * 2.5;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: wc(rgb('#5c626a')) });
  // Tall cast-iron loft pilasters + industrial multi-pane pressroom windows
  for (let i = 0; i <= 4; i++) {
    const pu = u0 + (i / 4) * (u1 - u0);
    f.rbox(f.b.m, pu - 0.011, v1 + 0.002, pu + 0.011, v1 + 0.018, Y0 + 0.008, h - 0.016, iron);
  }
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.036, Y0 + FLOOR_H * 1.15], seed, {
    lit: activeLit, winH: 0.072, col: glass, office: true, sill: limestone,
  });
  archFace(f, f.b.g, 0, v1, 0, 1, 0, Math.min(0.085, hu * 0.18), Y0 + 0.016, Y0 + FLOOR_H * 1.1, glass, activeLit > 0 ? 0.22 : 0, 0.01, 8);

  // Articulated brick parapet + triple luminous sawtooth skylight monitors across the press hall roof
  const topY = Y0 + h + 0.004;
  parapet(f, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, topY, 0.034, 0.018, brick);
  const baySpan = (v1 - v0 - 0.16) / 3;
  for (let i = 0; i < 3; i++) {
    const sv0 = v0 + 0.06 + i * baySpan;
    const sv1 = sv0 + baySpan - 0.025;
    litSkylightPrismU(f, u0 + 0.08, u1 - 0.08, sv0, sv1, topY + 0.004, 0.068, glass, iron, activeLit > 0 ? 0.2 : 0);
  }
  // Editorial front clock penthouse rising above street parapet
  const phU = Math.min(hu * 0.36, 0.22);
  f.rbox(f.b.s, -phU, v1 - 0.16, phU, v1 - 0.02, topY + 0.038, 0.11, brick, { top: limestone });
  clockFace(f, 0, v1 - 0.016, 0, 1, topY + 0.092, Math.min(phU * 0.36, 0.044), activeLit > 0);
  fasciaSign(f, -hu * 0.44, hu * 0.44, v1 + 0.004, Y0 + h - 0.04, 0.024, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.76, 0.42, 0.18, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, hu * 0.42, hv * 0.74, Y0, 'kiosk', iron);
      lampPost(f, hu * 0.74, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 32. Timber-Louvered Eco-Studio Campus: warm cedar brise-soleil shading fins, planted green roof & solar pergola. */
export function buildTimberLouverEcoCampus(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 919, 593);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bcc2b8')), 0, Y0);
  const cedar = wc(rgb('#bc844c'));
  const concrete = wc(rgb('#dedcd4'));
  const turf = wc(rgb('#568c46'));
  const pv = wc(rgb('#36547a'));
  const glass = dayGlassTint(wc(rgb('#568ca0')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.76, v1 = hv * 0.42;
  const h = FLOOR_H * 2.25;
  // Glazed biophilic office studio core + concrete floor slabs
  f.rbox(f.b.g, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, Y0, h, glass, { e: activeLit > 0 ? 0.19 : 0 });
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + FLOOR_H * 1.1, 0.02, concrete);
  f.rbox(f.b.s, u0 - 0.014, v0 - 0.014, u1 + 0.014, v1 + 0.014, Y0 + h + 0.004, 0.024, concrete);
  windowsAround(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, [Y0 + 0.03, Y0 + FLOOR_H * 1.24], seed, {
    lit: activeLit, winH: 0.056, col: glass, office: true,
  });

  // Signature exterior vertical cedar-slat brise-soleil shading louvers along street & side facades
  const nSlats = 9;
  for (let i = 0; i < nSlats; i++) {
    const su = u0 + 0.03 + (i / (nSlats - 1)) * (u1 - u0 - 0.06);
    f.rbox(f.b.s, su - 0.007, v1 + 0.004, su + 0.007, v1 + 0.024, Y0 + 0.006, h - 0.012, cedar);
  }
  // Intensive planted green roof tray + elevated solar-canopy roof pergola
  const rY = Y0 + h + 0.032;
  parapet(f, u0, v0, u1, v1, rY, 0.024, 0.016, cedar);
  f.rbox(f.b.s, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, rY + 0.002, 0.018, turf);
  for (const pu of [u0 + 0.12, u1 - 0.12]) {
    for (const pvPos of [v0 + 0.12, v1 - 0.12]) {
      f.box(f.b.s, pu, rY + 0.022, pvPos, 0.016, 0.085, 0.016, cedar);
    }
  }
  f.rbox(f.b.m, u0 + 0.09, v0 + 0.09, u1 - 0.09, v1 - 0.09, rY + 0.11, 0.016, pv);
  fasciaSign(f, -hu * 0.4, hu * 0.4, v1 + 0.018, Y0 + h + 0.006, 0.018, EMERALD_LED, activeLit, 3.88);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.72, 0.42, 0.3, false, Y0);
    f.tree(hu * 0.72, hv * 0.72, 0.42, 0.52, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.24, hv * 0.72, Y0, 'bench', cedar);
      emitFrontageProp(f, hu * 0.24, hv * 0.72, Y0, 'rack', wc(rgb('#525b64')));
    }
  });
}

/** 33. Twin-Bridge Biotech Office Park: parallel silver-and-glass labs joined by an elevated trussed sky-bridge. */
export function buildTwinBridgeBiotechPark(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 929, 594);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8c0c4')), 0, Y0);
  const silver = wc(rgb('#dce2e8'));
  const tealMetal = wc(rgb('#4d7c8a'));
  const turf = wc(rgb('#528c46'));
  const glass = dayGlassTint(wc(rgb('#548ca4')), COOL_LIT, activeLit > 0, 0.15);

  const v0 = -hv * 0.78, v1 = hv * 0.58;
  const wingW = hu * 0.56;
  const lU0 = -hu * 0.86, lU1 = lU0 + wingW;
  const rU1 = hu * 0.86, rU0 = rU1 - wingW;
  const floors = lot.level >= 3 ? 4 : 3;
  const h = floors * FLOOR_H + 0.04;

  // Landscaped central biotech quad turf between the two parallel lab wings
  f.rbox(f.b.s, lU1 + 0.02, v0 + 0.08, rU0 - 0.02, v1 - 0.08, Y0, 0.012, turf);

  const rowList: number[] = [];
  for (let i = 0; i < floors; i++) rowList.push(Y0 + i * FLOOR_H + 0.028);
  for (const [wu0, wu1, sOff] of [[lU0, lU1, 0], [rU0, rU1, 17]] as const) {
    f.rbox(f.b.g, wu0, v0, wu1, v1, Y0, h, glass, { e: activeLit > 0 ? 0.19 : 0 });
    f.rbox(f.b.s, wu0 - 0.008, v0 - 0.008, wu1 + 0.008, v1 + 0.008, Y0 + h + 0.004, 0.022, silver, { top: wc(rgb('#86a06a')) });
    windowsAround(f, wu0, v0, wu1, v1, rowList, seed + sOff, { lit: activeLit, winH: 0.052, col: glass, office: true });
    parapet(f, wu0 + 0.008, v0 + 0.008, wu1 - 0.008, v1 - 0.008, Y0 + h + 0.03, 0.024, 0.014, tealMetal);
  }

  // Dramatic elevated glazed sky-bridge linking the two lab wings + steel truss diagonal struts
  const bY = Y0 + FLOOR_H * 1.25;
  const bH = FLOOR_H * 1.15;
  const bv0 = -hv * 0.24, bv1 = hv * 0.2;
  f.rbox(f.b.m, lU1 + 0.004, bv0 - 0.01, rU0 - 0.004, bv1 + 0.01, bY, 0.018, silver);
  f.rbox(f.b.g, lU1 + 0.004, bv0, rU0 - 0.004, bv1, bY + 0.022, bH, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, lU1 + 0.004, bv0 - 0.01, rU0 - 0.004, bv1 + 0.01, bY + 0.022 + bH + 0.004, 0.018, silver);
  emitStrut(f, f.b.m, [lU1 + 0.01, bY + 0.02, bv1 + 0.014], [rU0 - 0.01, bY + bH + 0.02, bv1 + 0.014], 0.007, tealMetal);
  emitStrut(f, f.b.m, [rU0 - 0.01, bY + 0.02, bv1 + 0.014], [lU1 + 0.01, bY + bH + 0.02, bv1 + 0.014], 0.007, tealMetal);
  // Crisp cyan LED beacon bar on sky-bridge fascia (e = 3.88)
  fasciaSign(f, lU1 + 0.02, rU0 - 0.02, bv1 + 0.01, bY + bH + 0.026, 0.016, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    // Rooftop biotech clean-air scrubbers & courtyard trees
    hvac(f, (lU0 + lU1) * 0.5, -hv * 0.2, Y0 + h + 0.032, 0.08, 0.08, 0.046, silver);
    hvac(f, (rU0 + rU1) * 0.5, -hv * 0.2, Y0 + h + 0.032, 0.08, 0.08, 0.046, silver);
    f.tree(0, hv * 0.44, 0.4, 0.45, false, Y0 + 0.014);
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.78, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 34. Courtyard Brick Legal Chambers: U-shaped Georgian red-brick inn of court enclosing a fountain forecourt. */
export function buildCourtyardBrickLegalChambers(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 937, 595);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bfb8aa')), 0, Y0);
  const brick = wc(rgb('#a44838'));
  const limestone = wc(rgb('#ece3d0'));
  const slate = wc(rgb('#6682a0'));
  const glass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.56;
  const wingW = (u1 - u0) * 0.28;
  const backV1 = -hv * 0.16;
  const h = FLOOR_H * 2.25;
  const hWing = FLOOR_H * 1.92;

  // Rear Georgian chambers hall + slightly lower left and right projecting courtyard wings
  f.rbox(f.b.s, u0, v0, u1, backV1, Y0, h, brick);
  f.rbox(f.b.s, u0, backV1 + 0.012, u0 + wingW, v1, Y0, hWing, brick);
  f.rbox(f.b.s, u1 - wingW, backV1 + 0.012, u1, v1, Y0, hWing, brick);

  const rowList = [Y0 + 0.032, Y0 + FLOOR_H * 1.08];
  windowsAround(f, u0, v0, u1, backV1, [rowList[0]], seed, { lit: activeLit, winH: 0.056, col: glass, sill: limestone, office: true }, [1, 2, 3]);
  windowsAround(f, u0, v0, u1, backV1, [rowList[1]], seed + 3, { lit: activeLit, winH: 0.056, col: glass, sill: limestone, office: true }, [0, 1, 2, 3]);
  windowsAround(f, u0, backV1 + 0.012, u0 + wingW, v1, rowList, seed + 7, { lit: activeLit, winH: 0.052, col: glass, sill: limestone, office: true }, [0, 1, 3]);
  windowsAround(f, u1 - wingW, backV1 + 0.012, u1, v1, rowList, seed + 13, { lit: activeLit, winH: 0.052, col: glass, sill: limestone, office: true }, [0, 1, 3]);

  // Classical Georgian pedimented limestone portico facing the courtyard
  portico(f, -hu * 0.24, hu * 0.24, backV1 + 0.01, 0.095, Y0, FLOOR_H * 1.02, 4, limestone, true, slate);

  // Steep hipped slate roofs over rear block and flanking wings (distinct heights for clean eaves)
  const rY = Y0 + h + 0.006;
  const rWingY = Y0 + hWing + 0.006;
  pitchedRoof(f, u0, v0, u1, backV1, rY, 0.115, slate, { kind: 'hip', overhang: 0.02, trim: limestone });
  pitchedRoof(f, u0, backV1 + 0.016, u0 + wingW, v1, rWingY, 0.092, slate, { kind: 'hip', overhang: 0.014, trim: limestone });
  pitchedRoof(f, u1 - wingW, backV1 + 0.016, u1, v1, rWingY, 0.092, slate, { kind: 'hip', overhang: 0.014, trim: limestone });

  // Central courtyard stone basin fountain (staticJet = true so live chunks render cleanly; lit = activeLit > 0)
  const fR = Math.min((u1 - wingW - (u0 + wingW)) * 0.28, 0.11);
  fountain(f, 0, (backV1 + v1) * 0.5 + 0.04, fR, Y0, activeLit > 0, true);
  // Decorative wrought-iron entry fence across front opening
  fence(f, u0 + wingW + 0.02, v1 - 0.03, u1 - wingW - 0.02, v1, 0.045, wc(rgb('#4d555e')), (u1 - u0) * 0.22, Y0);

  detail(f, () => {
    if (!boarded) {
      mooringBollard(f, -hu * 0.28, hv * 0.74, Y0, 0.85, wc(rgb('#525b64')));
      mooringBollard(f, hu * 0.28, hv * 0.74, Y0, 0.85, wc(rgb('#525b64')));
      lampPost(f, -hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 35. Subterranean Geothermal Data Bunker: earth-bermed precast fortress with twin geothermal cooling towers & cyan LEDs. */
export function buildGeothermalDataBunker(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 941, 596);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787e84')), 0, Y0);
  const concrete = wc(rgb('#c3bcab'));
  const darkMetal = wc(rgb('#586c7c'));
  const stainless = wc(rgb('#cfd6dc'));
  const turf = wc(rgb('#4e8242'));
  const glass = dayGlassTint(wc(rgb('#46768c')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.8, v1 = hv * 0.48;
  // Concrete retaining curb framing the earth-bermed planted plinth wrapping subterranean server vault
  plinth(f, u0, v0, u1, v1, Y0, 0.026, concrete, 0.014);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + 0.028, 0.044, turf);
  // Sloped/stepped architectural precast bunker super-structure
  const bY = Y0 + 0.076;
  const bH = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, bY, bH, concrete, { top: darkMetal });
  // Blast-hardened vertical concrete ribs on front & side bunker walls
  for (let i = 0; i < 6; i++) {
    const ru = u0 + 0.08 + (i / 5) * (u1 - u0 - 0.16);
    f.rbox(f.b.s, ru - 0.012, v1 - 0.038, ru + 0.012, v1 - 0.014, bY + 0.008, bH - 0.016, shade(concrete, 0.88));
  }
  // Recessed security airlock glass vestibule on front face
  f.rbox(f.b.m, -hu * 0.28, v1 - 0.036, hu * 0.28, v1 + 0.05, Y0, 0.115, darkMetal);
  f.face(f.b.g, 0, v1 + 0.05, 0, 1, -hu * 0.2, hu * 0.2, Y0 + 0.018, Y0 + 0.095, glass, activeLit > 0 ? 0.2 : 0, 0.005);

  // Twin cylindrical stainless geothermal heat-exchange cooling towers + steam manifold pipes on roof deck
  const rY = bY + bH + 0.006;
  parapet(f, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, rY, 0.024, 0.018, darkMetal);
  const tR = Math.min(hu * 0.24, 0.13);
  for (const tu of [-hu * 0.34, hu * 0.34]) {
    f.cyl(f.b.m, tu, rY + 0.004, -hv * 0.18, tR, 0.15, stainless, 12, tR * 0.82);
    f.cyl(f.b.m, tu, rY + 0.158, -hv * 0.18, tR * 0.86, 0.02, darkMetal, 12);
  }
  f.hcylU(f.b.m, -hu * 0.34, hu * 0.34, -hv * 0.18, rY + 0.085, 0.024, darkMetal, 8, false);

  // Crisp cyan telemetry LED strips (e = 3.88) along bunker crown & airlock
  fasciaSign(f, u0 + 0.1, u1 - 0.1, v1 - 0.04, bY + bH - 0.028, 0.016, COOL_LED, activeLit, 3.88);
  fasciaSign(f, -hu * 0.22, hu * 0.22, v1 + 0.05, Y0 + 0.098, 0.014, EMERALD_LED, activeLit, 3.88);

  detail(f, () => {
    hvac(f, 0, hv * 0.18, rY + 0.004, 0.14, 0.09, 0.048, stainless);
    // Perimeter security bollards across front apron
    for (let i = 0; i < 5; i++) {
      const bu = -hu * 0.64 + (i / 4) * (hu * 1.28);
      mooringBollard(f, bu, hv * 0.76, Y0, 0.85, darkMetal);
    }
    if (!boarded) {
      lampPost(f, -hu * 0.78, hv * 0.76, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.78, hv * 0.76, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 36. Modular Timber-Clad Green Data Center: cedar-slat modular compute pods topped by tilted solar PV array & cyan fiber bars. */
export function buildModularTimberCladDataCenter(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 947, 597);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a4aca4')), 0, Y0);
  const cedar = wc(rgb('#b88450'));
  const slate = wc(rgb('#637d6c'));
  const pvBlue = wc(rgb('#34527a'));
  const silver = wc(rgb('#cfd6dc'));
  const glass = dayGlassTint(wc(rgb('#4c8498')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.44;
  const podW = (u1 - u0 - 0.08) / 2;
  const h1 = FLOOR_H * 1.55;
  const h2 = FLOOR_H * 1.9;

  // Two staggered cedar-clad modular server halls
  f.rbox(f.b.s, u0, v0, u0 + podW, v1, Y0, h1, cedar, { top: slate });
  f.rbox(f.b.s, u1 - podW, v0, u1, v1 - 0.06, Y0, h2, shade(cedar, 0.94), { top: slate });
  // Central glazed NOC (Network Operations Center) bridge linking the two timber server halls
  f.rbox(f.b.g, u0 + podW + 0.006, v0 + 0.1, u1 - podW - 0.006, v1 - 0.1, Y0, h1 - 0.01, glass, { e: activeLit > 0 ? 0.21 : 0 });
  f.rbox(f.b.m, u0 + podW + 0.004, v0 + 0.09, u1 - podW - 0.004, v1 - 0.09, Y0 + h1 - 0.006, 0.018, slate);

  // Tilted photovoltaic solar arrays on left pod roof + modular chilled-water heat-recovery pods on right pod roof + copings
  const pvY = Y0 + h1 + 0.006;
  parapet(f, u0 + 0.006, v0 + 0.006, u0 + podW - 0.006, v1 - 0.006, pvY, 0.022, 0.014, slate);
  for (let i = 0; i < 3; i++) {
    const pv0 = v0 + 0.06 + i * ((v1 - v0 - 0.14) / 3);
    const pv1 = pv0 + ((v1 - v0 - 0.14) / 3) - 0.025;
    f.quad(f.b.m, [u0 + 0.04, pvY, pv1], [u0 + podW - 0.04, pvY, pv1], [u0 + podW - 0.04, pvY + 0.055, pv0], [u0 + 0.04, pvY + 0.055, pv0], pvBlue);
  }
  const chY = Y0 + h2 + 0.006;
  parapet(f, u1 - podW + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.066, chY, 0.022, 0.014, slate);
  for (let i = 0; i < 2; i++) {
    const cv = v0 + 0.14 + i * ((v1 - v0 - 0.34));
    f.rbox(f.b.m, u1 - podW + 0.05, cv - 0.06, u1 - 0.05, cv + 0.06, chY, 0.058, silver);
  }

  // Self-colored emerald & cyan fiber-status LED accent bars (e = 3.88)
  fasciaSign(f, u0 + 0.04, u0 + podW - 0.04, v1 + 0.002, Y0 + h1 - 0.036, 0.018, EMERALD_LED, activeLit, 3.88);
  fasciaSign(f, u1 - podW + 0.04, u1 - 0.04, v1 - 0.058, Y0 + h2 - 0.036, 0.018, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.72, 0.42, 0.15, false, Y0);
    f.tree(hu * 0.72, hv * 0.72, 0.42, 0.38, false, Y0);
    if (!boarded) {
      mooringBollard(f, -hu * 0.24, hv * 0.74, Y0, 0.85, slate);
      mooringBollard(f, hu * 0.24, hv * 0.74, Y0, 0.85, slate);
    }
  });

  detail(f, () => {
    for (const pu of [u0 + podW * 0.5, u1 - podW * 0.5]) {
      signBoard(f, pu, pu < 0 ? v1 : v1 - 0.06, 0, 1, -0.07, 0.07, Y0 + 0.018, Y0 + 0.062, silver, pvBlue, 3);
    }
  });
}

/** 37. Cylindrical Glass Observatory Office: stacked circular curtain-wall glass drums with silver rings & cyan halo crown. */
export function buildCylindricalGlassObservatoryOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = mkCtx(lot, 953, 598);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8bec4')), 0, Y0);
  const silver = wc(rgb('#d8e0e8'));
  const slate = wc(rgb('#525e6c'));
  const glass = dayGlassTint(wc(rgb('#4d829e')), COOL_LIT, activeLit > 0, 0.15);

  const maxR = Math.min(hu, hv) * 0.66;
  const cv = -hv * 0.08;
  // Circular travertine entry plinth
  f.cyl(f.b.s, 0, Y0, cv, maxR * 1.12, 0.024, wc(rgb('#ded8cc')), 16);

  // Stacked cylindrical curtain-wall office drum floors separated by crisp anodized-silver spandrel rings
  const floors = lot.level >= 3 ? 7 : lot.level >= 2 ? 5 : 4;
  let y = Y0 + 0.028;
  for (let i = 0; i < floors; i++) {
    const r = i === 0 ? maxR * 0.88 : maxR * (1 - i * 0.025);
    const fh = i === 0 ? FLOOR_H * 1.25 : FLOOR_H;
    f.cyl(f.b.g, 0, y, cv, r, fh - 0.022, glass, 16, r, slate, activeLit > 0 ? 0.19 : 0);
    f.cyl(f.b.m, 0, y + fh - 0.018, cv, r + 0.018, 0.018, silver, 16);
    y += fh + 0.004;
  }

  // Cantilevered circular glass observatory crown deck + glowing cyan halo ring (e = 3.88) + central spire mast
  const crownR = maxR * 0.94;
  f.cyl(f.b.m, 0, y, cv, crownR, 0.026, slate, 16);
  f.cyl(f.b.g, 0, y + 0.03, cv, crownR * 0.82, 0.095, glass, 16, crownR * 0.82, slate, activeLit > 0 ? 0.21 : 0);
  f.cyl(f.b.m, 0, y + 0.129, cv, crownR * 0.96, 0.022, silver, 16);
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, y + 0.132, cv, crownR * 0.99, 0.014, COOL_LED, 16, crownR * 0.99, undefined, 3.88);
  } else {
    f.cyl(f.b.m, 0, y + 0.132, cv, crownR * 0.99, 0.014, DARK_HOUSING, 16);
  }
  f.cyl(f.b.m, 0, y + 0.154, cv, 0.014, 0.12, silver, 6, 0.004);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.72, 0.42, 0.25, false, Y0);
    f.tree(hu * 0.72, hv * 0.72, 0.42, 0.65, false, Y0);
    if (!boarded) {
      emitFrontageProp(f, 0, hv * 0.78, Y0, 'bench', silver);
      lampPost(f, -hu * 0.44, hv * 0.78, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.44, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 38. Brutalist Waffle-Slab Civic Office: inverted-stepped bush-hammered concrete block with deep recessed ribbons & stair fins. */
export function buildBrutalistWaffleCivicOffice(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 967, 599);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#a8a49c')), 0, Y0);
  const concrete = wc(rgb('#e0d5bf'));
  const darkConc = wc(rgb('#a8906c'));
  const glass = dayGlassTint(OFFICE_GLASS, WARM_LIT, activeLit > 0, 0.15);

  // Inverted ziggurat Brutalist massing: compact recessed lobby expanding outward on upper waffle-slab decks
  const tiers = [
    { scale: 0.64, fl: 1 },
    { scale: 0.74, fl: 1 },
    { scale: 0.84, fl: lot.level >= 3 ? 3 : 2 },
  ];
  let y = Y0;
  for (let i = 0; i < tiers.length; i++) {
    const sc = tiers[i].scale;
    const u0 = -hu * sc, u1 = hu * sc, v0 = -hv * sc * 0.94, v1 = hv * sc * 0.68;
    const h = tiers[i].fl * FLOOR_H;
    // Recessed ribbon glazing + bold cantilevered waffle-slab concrete spandrel
    f.rbox(f.b.g, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, y, h - 0.032, glass, { e: activeLit > 0 ? 0.19 : 0 });
    f.rbox(f.b.s, u0, v0, u1, v1, y + h - 0.028, 0.032, concrete, { top: darkConc });
    const rowList: number[] = [];
    for (let k = 0; k < tiers[i].fl; k++) rowList.push(y + k * FLOOR_H + 0.018);
    windowsAround(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, rowList, seed + i * 19, {
      lit: activeLit, winH: 0.048, col: glass, office: true,
    });
    y += h + 0.008;
  }

  // Twin monumental bush-hammered concrete vertical stair-core fins anchoring left and right flanks
  const finU = hu * 0.84;
  for (const sgn of [-1, 1]) {
    const fu0 = sgn < 0 ? -finU - 0.02 : finU - 0.08;
    const fu1 = sgn < 0 ? -finU + 0.08 : finU + 0.02;
    f.rbox(f.b.s, fu0, -hv * 0.24, fu1, hv * 0.12, Y0, y - Y0 + 0.075, darkConc);
  }
  // Articulated coffered rooftop mechanical slab + warm soffit uplight bar
  parapet(f, -hu * 0.82, -hv * 0.77, hu * 0.82, hv * 0.55, y, 0.034, 0.022, concrete);
  f.rbox(f.b.s, -hu * 0.46, -hv * 0.42, hu * 0.46, hv * 0.18, y + 0.004, 0.08, darkConc);
  fasciaSign(f, -hu * 0.42, hu * 0.42, hv * 0.57, y - 0.032, 0.018, WARM_SIGN, activeLit, 2.86);

  detail(f, () => {
    hvac(f, 0, -hv * 0.12, y + 0.088, 0.12, 0.08, 0.038);
    if (!boarded) {
      emitFrontageProp(f, -hu * 0.44, hv * 0.74, Y0, 'planter', darkConc);
      emitFrontageProp(f, hu * 0.44, hv * 0.74, Y0, 'planter', darkConc);
      emitFrontageProp(f, 0, hv * 0.76, Y0, 'bench', concrete);
    }
  });
}

/** 39. Cantilevered Sky-Bridge Media HQ: twin charcoal-and-glass broadcast towers joined by an overhanging coral sky-studio. */
export function buildCantileverSkyBridgeMediaHq(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 971, 581);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787e86')), 0, Y0);
  const charcoal = wc(rgb('#566a80'));
  const silver = wc(rgb('#ccd4dc'));
  const coral = wc(rgb('#d85a48'));
  const glass = dayGlassTint(wc(rgb('#4b7c96')), COOL_LIT, activeLit > 0, 0.15);

  const lU0 = -hu * 0.86, lU1 = -hu * 0.18;
  const rU0 = hu * 0.18, rU1 = hu * 0.86;
  const v0 = -hv * 0.78, v1 = hv * 0.34;
  const flL = lot.level >= 3 ? 6 : 4;
  const flR = lot.level >= 3 ? 5 : 3;
  const hL = flL * FLOOR_H + 0.04;
  const hR = flR * FLOOR_H + 0.04;

  // Asymmetric twin broadcast towers + silver corner mullions & rooftop parapets
  f.rbox(f.b.g, lU0, v0, lU1, v1, Y0, hL, glass, { e: activeLit > 0 ? 0.19 : 0 });
  f.rbox(f.b.m, lU0 - 0.008, v0 - 0.008, lU1 + 0.008, v1 + 0.008, Y0 + hL + 0.004, 0.022, charcoal);
  f.rbox(f.b.g, rU0, v0, rU1, v1, Y0, hR, glass, { e: activeLit > 0 ? 0.19 : 0 });
  f.rbox(f.b.m, rU0 - 0.008, v0 - 0.008, rU1 + 0.008, v1 + 0.008, Y0 + hR + 0.004, 0.022, charcoal);
  for (const [tu0, tu1, th] of [[lU0, lU1, hL], [rU0, rU1, hR]] as const) {
    for (const cu of [tu0 - 0.006, tu1 + 0.006]) {
      for (const cv of [v0 - 0.006, v1 + 0.006]) {
        f.box(f.b.m, cu, Y0 + 0.002, cv, 0.014, th - 0.004, 0.014, silver);
      }
    }
  }

  const rowL: number[] = [];
  for (let i = 0; i < flL; i++) rowL.push(Y0 + i * FLOOR_H + 0.026);
  const rowR: number[] = [];
  for (let i = 0; i < flR; i++) rowR.push(Y0 + i * FLOOR_H + 0.026);
  windowsAround(f, lU0, v0, lU1, v1, rowL, seed, { lit: activeLit, winH: 0.052, col: glass, office: true });
  windowsAround(f, rU0, v0, rU1, v1, rowR, seed + 19, { lit: activeLit, winH: 0.052, col: glass, office: true });

  // Signature overhanging cantilevered glass-and-coral broadcast sky-studio bridge projecting forward toward street
  const brY = Y0 + hR + 0.03;
  const brH = FLOOR_H * 1.25;
  const brV0 = -hv * 0.24, brV1 = hv * 0.62;
  f.rbox(f.b.m, lU1 + 0.006, brV0, rU1 + 0.01, brV1, brY, 0.022, coral);
  f.rbox(f.b.g, lU1 + 0.016, brV0 + 0.016, rU1 - 0.01, brV1 - 0.01, brY + 0.026, brH, glass, { e: activeLit > 0 ? 0.22 : 0 });
  f.rbox(f.b.m, lU1 + 0.006, brV0, rU1 + 0.01, brV1, brY + 0.026 + brH + 0.004, 0.022, charcoal);
  // Silver parapets on left tower, rear right tower & sky-studio decks
  parapet(f, lU0, v0, lU1, v1, Y0 + hL + 0.03, 0.022, 0.014, silver);
  parapet(f, rU0, v0, rU1, brV0 - 0.008, Y0 + hR + 0.03, 0.022, 0.014, silver);
  parapet(f, lU1 + 0.012, brV0 + 0.006, rU1 + 0.004, brV1 - 0.006, brY + brH + 0.056, 0.02, 0.014, silver);
  // Diagonal structural struts anchoring cantilevered sky-studio to right tower face
  emitStrut(f, f.b.m, [rU0 + 0.04, Y0 + hR - 0.14, v1 + 0.01], [rU0 + 0.04, brY + 0.004, brV1 - 0.04], 0.01, silver);
  emitStrut(f, f.b.m, [rU1 - 0.04, Y0 + hR - 0.14, v1 + 0.01], [rU1 - 0.04, brY + 0.004, brV1 - 0.04], 0.01, silver);

  // Charcoal mechanical penthouse + rooftop broadcast mast outside detail() so far LOD retains spire silhouette
  const phY = Y0 + hL + 0.03;
  f.rbox(f.b.m, lU0 + 0.05, v0 + 0.08, lU1 - 0.05, v1 - 0.08, phY, 0.064, charcoal);
  f.cyl(f.b.m, (lU0 + lU1) * 0.5, phY + 0.068, (v0 + v1) * 0.5, 0.016, 0.18, silver, 6, 0.004);
  if (activeLit > 0) {
    f.cyl(f.b.e, (lU0 + lU1) * 0.5, phY + 0.25, (v0 + v1) * 0.5, 0.014, 0.016, rgb('#ff5c5c'), 6, 0.014, undefined, 1.2);
  } else {
    f.cyl(f.b.m, (lU0 + lU1) * 0.5, phY + 0.25, (v0 + v1) * 0.5, 0.014, 0.016, DARK_HOUSING, 6);
  }
  fasciaSign(f, lU1 + 0.04, rU1 - 0.04, brV1 + 0.002, brY + 0.002, 0.018, COOL_LED, activeLit, 3.88);

  detail(f, () => {
    // Rear right tower rooftop HVAC + rooftop broadcast dish + plaza lamps
    hvac(f, (rU0 + rU1) * 0.5, (v0 + brV0) * 0.5, Y0 + hR + 0.03, 0.08, 0.06, 0.034, silver);
    f.cyl(f.b.m, (rU0 + rU1) * 0.5, brY + 0.056 + brH, (brV0 + brV1) * 0.5, 0.048, 0.024, silver, 10, 0.012);
    if (!boarded) {
      emitFrontageProp(f, 0, hv * 0.74, Y0, 'bench', charcoal);
      lampPost(f, -hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

/** 40. Finned Glass Financial Tower: sleek tapered ice-blue glass tower with rising champagne-silver airfoil fins & crown glow. */
export function buildFinnedGlassFinancialTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 977, 582);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4c8cc')), 0, Y0);
  const silver = wc(rgb('#dce2e6'));
  const champagne = wc(rgb('#d8cca8'));
  const travertine = wc(rgb('#eae4d6'));
  const glass = dayGlassTint(wc(rgb('#528ea8')), COOL_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.8, v1 = hv * 0.44;
  // Double-height travertine financial lobby podium + 4 travertine pilasters + cantilevered lobby canopy with tie-rods
  const podH = FLOOR_H * 1.45;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, podH, travertine);
  f.face(f.b.g, 0, v1, 0, 1, u0 + 0.06, u1 - 0.06, Y0 + 0.018, Y0 + podH - 0.022, glass, activeLit > 0 ? 0.21 : 0, 0.006);
  for (const pu of [u0 + 0.03, -hu * 0.42, hu * 0.42, u1 - 0.03]) {
    f.rbox(f.b.s, pu - 0.014, v1 + 0.002, pu + 0.014, v1 + 0.018, Y0 + 0.004, podH - 0.008, shade(travertine, 0.94));
  }
  const canY = Y0 + FLOOR_H * 0.96;
  f.rbox(f.b.m, -hu * 0.32, v1 + 0.008, hu * 0.32, v1 + 0.095, canY, 0.016, silver);
  for (const tu of [-hu * 0.24, hu * 0.24]) {
    emitStrut(f, f.b.m, [tu, Y0 + podH - 0.014, v1 + 0.008], [tu, canY + 0.014, v1 + 0.086], 0.005, champagne);
  }

  // Two-tier tapered ice-blue curtain-wall glass shaft + silver deck parapets + Tier 1 champagne flank fins
  const t1Y = Y0 + podH + 0.004;
  parapet(f, u0 + 0.008, v0 + 0.008, u1 - 0.008, v1 - 0.008, t1Y, 0.022, 0.014, silver);
  const fl1 = lot.level >= 3 ? 5 : lot.level >= 2 ? 4 : 3;
  const h1 = fl1 * FLOOR_H;
  const s1u0 = -hu * 0.68, s1u1 = hu * 0.68, s1v0 = -hv * 0.7, s1v1 = hv * 0.34;
  f.rbox(f.b.g, s1u0, s1v0, s1u1, s1v1, t1Y, h1, glass, { e: activeLit > 0 ? 0.18 : 0 });
  f.rbox(f.b.m, s1u0 - 0.008, s1v0 - 0.008, s1u1 + 0.008, s1v1 + 0.008, t1Y + h1 + 0.004, 0.02, silver);
  for (let i = 0; i < 4; i++) {
    const fv = s1v0 + 0.04 + (i / 3) * (s1v1 - s1v0 - 0.08);
    f.rbox(f.b.m, s1u1 + 0.004, fv - 0.006, s1u1 + 0.02, fv + 0.006, t1Y + 0.004, h1 - 0.008, champagne);
    f.rbox(f.b.m, s1u0 - 0.02, fv - 0.006, s1u0 - 0.004, fv + 0.006, t1Y + 0.004, h1 - 0.008, champagne);
  }
  const rows1: number[] = [];
  for (let i = 0; i < fl1; i++) rows1.push(t1Y + i * FLOOR_H + 0.024);
  windowsAround(f, s1u0, s1v0, s1u1, s1v1, rows1, seed, { lit: activeLit, winH: 0.052, col: glass, office: true });

  const t2Y = t1Y + h1 + 0.028;
  parapet(f, s1u0, s1v0, s1u1, s1v1, t2Y, 0.022, 0.014, silver);
  const fl2 = lot.level >= 3 ? 4 : 2;
  const h2 = fl2 * FLOOR_H;
  const s2u0 = -hu * 0.54, s2u1 = hu * 0.54, s2v0 = -hv * 0.58, s2v1 = hv * 0.22;
  f.rbox(f.b.g, s2u0, s2v0, s2u1, s2v1, t2Y, h2, glass, { e: activeLit > 0 ? 0.19 : 0 });
  f.rbox(f.b.m, s2u0 - 0.008, s2v0 - 0.008, s2u1 + 0.008, s2v1 + 0.008, t2Y + h2 + 0.004, 0.02, silver);
  const rows2: number[] = [];
  for (let i = 0; i < fl2; i++) rows2.push(t2Y + i * FLOOR_H + 0.024);
  windowsAround(f, s2u0, s2v0, s2u1, s2v1, rows2, seed + 23, { lit: activeLit, winH: 0.052, col: glass, office: true });

  // Signature sculpted vertical champagne-silver aluminum airfoil fins rising past the crown
  const finTop = t2Y + h2 + 0.16;
  for (let i = 0; i < 5; i++) {
    const fu = s2u0 + 0.03 + (i / 4) * (s2u1 - s2u0 - 0.06);
    const finExtra = i === 2 ? 0.06 : i === 1 || i === 3 ? 0.03 : 0;
    f.rbox(f.b.m, fu - 0.007, s2v1 + 0.01, fu + 0.007, s2v1 + 0.03, t2Y + 0.004, finTop - t2Y + finExtra, champagne);
    f.rbox(f.b.m, fu - 0.007, s2v0 - 0.03, fu + 0.007, s2v0 - 0.01, t2Y + 0.004, finTop - t2Y + finExtra, champagne);
  }
  // Luminous cyan financial crown crest (e = 3.88) + crown deck parapet
  const crY = t2Y + h2 + 0.028;
  parapet(f, s2u0, s2v0, s2u1, s2v1, crY, 0.022, 0.014, silver);
  f.rbox(f.b.m, s2u0 + 0.06, s2v0 + 0.06, s2u1 - 0.06, s2v1 - 0.06, crY, 0.085, wc(rgb('#52606e')));
  if (activeLit > 0) {
    f.rbox(f.b.e, s2u0 + 0.04, s2v1 - 0.058, s2u1 - 0.04, s2v1 - 0.044, crY + 0.062, 0.018, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, s2u0 + 0.04, s2v1 - 0.058, s2u1 - 0.04, s2v1 - 0.044, crY + 0.062, 0.018, DARK_HOUSING);
  }

  // Flagpole carefully kept inside bounds (u + 0.11 <= hu - 0.02)
  flagPole(f, -hu * 0.66, hv * 0.7, Y0, 0.17, wc(rgb('#2a5c8a')));

  detail(f, () => {
    if (!boarded) {
      fountain(f, hu * 0.34, hv * 0.7, Math.min(0.085, hu * 0.16), Y0, activeLit > 0, true);
      lampPost(f, -hu * 0.76, hv * 0.76, Y0, 0.095, activeLit > 0);
      lampPost(f, hu * 0.76, hv * 0.76, Y0, 0.095, activeLit > 0);
    }
  });
}

// ============================================================================
// CATALOG EXPORT (40 distinct commercial buildings)
// ============================================================================

export const COMMERCIAL_EXPANSION_2_VARIANTS: readonly ComIndVariantEntry[] = [
  // Group A: Food, Hospitality & Street Retail (16)
  { name: 'parisianCornerBrasserie', label: 'Parisian Corner Brasserie', style: 'Haussmannian Café', fn: dressed(buildParisianCornerBrasserie, 'shop'), structures: ['bistro', 'cocktail_bar'], minEra: 2 },
  { name: 'bavarianTimberBiergarten', label: 'Bavarian Timber Biergarten Hall', style: 'Alpine Half-Timber Hall', fn: dressed(buildBavarianTimberBiergarten, 'shop'), structures: ['tavern', 'taproom'], minEra: 1 },
  { name: 'woodFiredBrickPizzeria', label: 'Wood-Fired Brick Pizzeria', style: 'Rustic Brick Osteria', fn: dressed(buildWoodFiredBrickPizzeria, 'shop'), structures: ['bistro', 'tavern'], minEra: 1 },
  { name: 'dimSumTeahousePagoda', label: 'Dim Sum Teahouse Pagoda', style: 'Cantonese Pavilion', fn: dressed(buildDimSumTeahousePagoda, 'shop'), structures: ['bistro', 'tavern'], minEra: 1 },
  { name: 'artNouveauFloristPatisserie', label: 'Art Nouveau Florist & Patisserie', style: 'Art Nouveau Boutique', fn: dressed(buildArtNouveauFloristPatisserie, 'shop'), structures: ['bistro', 'boutique_arcade'], minEra: 2 },
  { name: 'retroChromeRoadsideDiner', label: 'Retro Chrome Roadside Diner', style: 'Streamline Chrome Diner', fn: dressed(buildRetroChromeRoadsideDiner, 'shop'), structures: ['bistro', 'tavern'], minEra: 4 },
  { name: 'spiceDryGoodsBazaar', label: 'Corner Spice & Dry-Goods Bazaar', style: 'Timber Arcade Souk', fn: dressed(buildSpiceDryGoodsBazaar, 'shop'), structures: ['market', 'grocer'], minEra: 1 },
  { name: 'coveredFishmongerArcade', label: 'Covered Fishmonger Arcade', style: 'Timber Wharf Market', fn: dressed(buildCoveredFishmongerArcade, 'shop'), structures: ['market', 'grocer'], minEra: 1 },
  { name: 'craftGelateriaEspressoBar', label: 'Craft Gelateria & Espresso Bar', style: 'Italianate Corner Café', fn: dressed(buildCraftGelateriaEspressoBar, 'shop'), structures: ['bistro', 'grocer'], minEra: 2 },
  { name: 'vinylJazzListeningBar', label: 'Vinyl Jazz Listening Bar', style: 'Mid-Century Acoustic Lounge', fn: dressed(buildVinylJazzListeningBar, 'shop'), structures: ['cocktail_bar', 'taproom'], minEra: 4 },
  { name: 'rooftopTapasCantina', label: 'Rooftop Tapas Cantina', style: 'Iberian Courtyard Tavern', fn: dressed(buildRooftopTapasCantina, 'shop'), structures: ['tavern', 'cocktail_bar', 'taproom'], minEra: 2 },
  { name: 'victorianApothecaryPerfumery', label: 'Victorian Apothecary & Perfumery', style: 'Queen Anne Corner Shop', fn: dressed(buildVictorianApothecaryPerfumery, 'shop'), structures: ['boutique_arcade', 'emporium'], minEra: 2 },
  { name: 'artisanCheeseCharcuterieHall', label: 'Artisan Cheese & Charcuterie Hall', style: 'Timber Guild Market', fn: dressed(buildArtisanCheeseCharcuterieHall, 'shop'), structures: ['grocer', 'market'], minEra: 1 },
  { name: 'glassFrontBoulangerieMill', label: 'Glass-Front Boulangerie & Mill', style: 'Industrial Timber Bakery', fn: dressed(buildGlassFrontBoulangerieMill, 'shop'), structures: ['bistro', 'grocer'], minEra: 4 },
  { name: 'nordicSmorrebrodDeli', label: 'Nordic Smørrebrød Deli', style: 'Scandinavian Timber Bistro', fn: dressed(buildNordicSmorrebrodDeli, 'shop'), structures: ['bistro', 'grocer'], minEra: 4 },
  { name: 'lanternIzakayaAlleyGrill', label: 'Lantern Izakaya Alley Grill', style: 'Edo Timber Grillhouse', fn: dressed(buildLanternIzakayaAlleyGrill, 'shop'), structures: ['tavern', 'taproom', 'bistro'], minEra: 1 },

  // Group B: Department Stores, Showrooms, Entertainment & Banks (12)
  { name: 'belleEpoqueGlassDomeArcade', label: 'Belle Époque Glass-Dome Arcade', style: 'Belle Époque Galleria', fn: dressed(buildBelleEpoqueGlassDomeArcade, 'shop'), structures: ['boutique_arcade', 'department_store'], minEra: 2 },
  { name: 'grandBrickMerchantExchange', label: 'Grand Brick Merchant Exchange', style: 'Romanesque Exchange', fn: dressed(buildGrandBrickMerchantExchange, 'shop'), structures: ['emporium', 'department_store', 'bank'], minEra: 2 },
  { name: 'timberMusicalAtelier', label: 'Timber Musical-Instrument Atelier', style: 'Artisan Luthier Guild', fn: dressed(buildTimberMusicalAtelier, 'shop'), structures: ['emporium', 'boutique_arcade', 'market'], minEra: 1 },
  { name: 'classicAutoMotoGallery', label: 'Classic Auto & Moto Gallery', style: 'Art Deco Auto Salon', fn: dressed(buildClassicAutoMotoGallery, 'shop'), structures: ['showroom'], minEra: 4 },
  { name: 'ceramicTileShowroom', label: 'Modernist Ceramic & Tile Showroom', style: 'Mediterranean Modern', fn: dressed(buildCeramicTileShowroom, 'shop'), structures: ['showroom', 'emporium'], minEra: 4 },
  { name: 'beauxArtsMarbleTrustBank', label: 'Beaux-Arts Marble Trust Bank', style: 'Beaux-Arts Temple Bank', fn: dressed(buildBeauxArtsMarbleTrustBank, 'civic'), structures: ['bank'], minEra: 2 },
  { name: 'timberGlassCreditUnion', label: 'Timber-and-Glass Community Credit Union', style: 'Warm Mass-Timber Civic', fn: dressed(buildTimberGlassCreditUnion, 'civic'), structures: ['bank'], minEra: 4 },
  { name: 'artDecoGoldBullionBank', label: 'Art Deco Gold-Leaf Bullion Bank', style: 'Art Deco Monumental', fn: dressed(buildArtDecoGoldBullionBank, 'civic'), structures: ['bank'], minEra: 4 },
  { name: 'grandOperaMusicHall', label: 'Grand Opera Music Hall', style: 'Second Empire Theater', fn: dressed(buildGrandOperaMusicHall, 'shop'), structures: ['emporium', 'department_store', 'cocktail_bar'], minEra: 3 },
  { name: 'bowstringBowlingPalace', label: 'Bowstring Bowling & Recreation Palace', style: 'Mid-Century Googie Hall', fn: dressed(buildBowstringBowlingPalace, 'shop'), structures: ['emporium', 'tavern', 'cocktail_bar'], minEra: 4 },
  { name: 'luxuryCoutureCornerMaison', label: 'Luxury Couture Corner Maison', style: 'Parisian Flagship Maison', fn: dressed(buildLuxuryCoutureCornerMaison, 'shop'), structures: ['boutique_arcade', 'department_store'], minEra: 3 },
  { name: 'solarCanopyEvShowroom', label: 'Solar-Canopy EV Mobility Showroom', style: 'Clean-Tech Mobility Hub', fn: dressed(buildSolarCanopyEvShowroom, 'shop'), structures: ['showroom'], minEra: 4 },

  // Group C: Offices, Tech Parks & Data Centers (12)
  { name: 'chicagoTerracottaBayOffice', label: 'Chicago Terracotta Bay Office', style: 'Chicago School Commercial', fn: dressed(buildChicagoTerracottaBayOffice, 'shop'), structures: ['office_tower', 'bank'], minEra: 3 },
  { name: 'bronzeCurtainSeagramTower', label: 'Bronze Curtain-Wall Seagram Tower', style: 'Miesian International', fn: dressed(buildBronzeCurtainSeagramTower, 'shop'), structures: ['office_tower'], minEra: 4 },
  { name: 'sawtoothBrickPublishingHouse', label: 'Sawtooth Brick Publishing House', style: 'Industrial Print Loft', fn: dressed(buildSawtoothBrickPublishingHouse, 'shop'), structures: ['business_park', 'office_tower'], minEra: 3 },
  { name: 'timberLouverEcoCampus', label: 'Timber-Louvered Eco-Studio Campus', style: 'Biophilic Mass-Timber', fn: dressed(buildTimberLouverEcoCampus, 'shop'), structures: ['business_park'], minEra: 4 },
  { name: 'twinBridgeBiotechPark', label: 'Twin-Bridge Biotech Office Park', style: 'Modern Life-Science Campus', fn: dressed(buildTwinBridgeBiotechPark, 'shop'), structures: ['business_park', 'office_tower'], minEra: 4 },
  { name: 'courtyardBrickLegalChambers', label: 'Courtyard Brick Legal Chambers', style: 'Georgian Inn of Court', fn: dressed(buildCourtyardBrickLegalChambers, 'shop'), structures: ['business_park', 'bank'], minEra: 2 },
  { name: 'geothermalDataBunker', label: 'Subterranean Geothermal Data Bunker', style: 'Geothermal Compute Vault', fn: dressed(buildGeothermalDataBunker, 'works'), structures: ['data_center'], minEra: 4 },
  { name: 'timberCladGreenDataCenter', label: 'Modular Timber-Clad Green Data Center', style: 'Sustainable Modular Compute', fn: dressed(buildModularTimberCladDataCenter, 'works'), structures: ['data_center'], minEra: 4 },
  { name: 'cylindricalGlassObservatoryOffice', label: 'Cylindrical Glass Observatory Office', style: 'Circular Curtain-Wall Tower', fn: dressed(buildCylindricalGlassObservatoryOffice, 'shop'), structures: ['office_tower'], minEra: 4 },
  { name: 'brutalistWaffleCivicOffice', label: 'Brutalist Waffle-Slab Civic Office', style: 'Late-Modernist Brutalism', fn: dressed(buildBrutalistWaffleCivicOffice, 'shop'), structures: ['office_tower', 'business_park'], minEra: 4 },
  { name: 'cantileverSkyBridgeMediaHq', label: 'Cantilevered Sky-Bridge Media HQ', style: 'Contemporary Media Campus', fn: dressed(buildCantileverSkyBridgeMediaHq, 'shop'), structures: ['office_tower', 'business_park'], minEra: 4 },
  { name: 'finnedGlassFinancialTower', label: 'Finned Glass Financial Tower', style: 'Neo-Modernist High-Rise', fn: dressed(buildFinnedGlassFinancialTower, 'shop'), structures: ['office_tower', 'bank'], minEra: 4 },
];
