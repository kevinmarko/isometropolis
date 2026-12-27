/**
 * Residential Architecture Expansion 2 Catalog (40 distinct 3D residential buildings).
 *
 * Adds 14 single-family houses, 10 urban townhouses, 8 estates & villas, and
 * 8 mid/high-rise apartment blocks calibrated across Age I (minEra 1), Age II (minEra 2–3),
 * and Age III (minEra 4).
 *
 * Art-direction & renderer invariants:
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`); zero per-building meshes.
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`), clean across 1x1..2x2 lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`): >= 0.004 Y clearance and `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`, never emit `e > 0` when 0).
 *   - Daytime glass via `dayGlassTint(base, WARM_LIT, activeLit > 0, 0.15)` in `f.b.g`.
 *   - Emissive bands: 0.35–0.68 residential windows, 2.75–2.90 warm lanterns, 3.62 aqua pools, 3.88 cool LEDs.
 *   - Dark roofs/ironwork lifted >= #464e58 with crisp pale eave/trim contrast; 5th-facade rooftops articulated.
 *   - Reserved random salt band: 561–579; unique prime seeds: 601–859.
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  arcadeFront,
  balconyRow,
  bayStack,
  bench,
  car,
  chamferedBlock,
  chimneyStack,
  cornice,
  detail,
  emitFrontageProp,
  fence,
  fountain,
  gambrelRoof,
  hash01,
  lampPost,
  lawn,
  mansard,
  octRoofCrown,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  portico,
  roofDeck,
  rowYs,
  steppedGable,
  stripedAwning,
  waterTank,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  type Lot,
} from './kit.ts';
import { cropBed, flowerPatch, groundPath, groundRect, shrub, stepStones } from './homeVariants.ts';
import { COOL_LIT, WARM_LIT, dayGlassTint, emitStrut } from './world/shared.ts';
import { archFace } from './heroKit.ts';
import type { ResidentialExpansionEntry } from './residentialExpansion.ts';
import { dressed } from './realWorld/wallDressing.ts';

interface RCtx {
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
const PORCH_GLOW = rgb('#ffd480');
const POOL_WATER = rgb('#38b6d4');
const COOL_LED = rgb('#c8ecff');
const ROSE = rgb('#e0607a');
const MARIGOLD = rgb('#f2c03c');
const LAVENDER = rgb('#a48ad8');
const DAISY = rgb('#f6f2e6');
const LEAF = rgb('#57903c');
const BOX_HEDGE = rgb('#3f7c35');
const BED_SOIL = rgb('#7a5838');
const DECK_WOOD = rgb('#b4895a');

function mkCtx(lot: Lot, prime: number): RCtx {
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
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, 569),
  };
}

/** Emits a steady architectural porch/lantern light (dark when unpowered or boarded). */
function porchLantern(f: Lot['f'], u: number, v: number, y: number, lit: number): void {
  if (lit > 0) {
    f.box(f.b.e, u, y, v, 0.018, 0.02, 0.018, PORCH_GLOW, { e: 2.85 });
  } else {
    f.box(f.b.s, u, y, v, 0.018, 0.02, 0.018, rgb('#4d535c'));
  }
}

/** Emits a crisp 3D front door proud of the front wall (+v) and clear of window panes (off = 0.004). */
function frontDoor(f: Lot['f'], u: number, vEdge: number, y: number, w: number, h: number, col: RGB): void {
  f.rbox(f.b.s, u - w / 2, vEdge + 0.005, u + w / 2, vEdge + 0.013, y, h, col);
}

/** Emits a glowing or daytime reflecting water basin strictly within bounds. */
function waterBasin(
  f: Lot['f'],
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  y: number,
  copingCol: RGB,
  lit: number
): void {
  f.rbox(f.b.s, u0, v0, u1, v1, y, 0.012, copingCol);
  const inset = Math.min(0.018, (u1 - u0) * 0.14, (v1 - v0) * 0.14);
  if (u1 - u0 > inset * 2.5 && v1 - v0 > inset * 2.5) {
    f.rbox(f.b.g, u0 + inset, v0 + inset, u1 - inset, v1 - inset, y + 0.014, 0.008, POOL_WATER, {
      e: lit > 0 ? 3.62 : 0,
    });
  }
}

// ============================================================================
// HOUSES (14 distinct single-family residences)
// ============================================================================

/** 1. Storybook Half-Timber Cottage: steep cross-gable oak half-timbering, brick chimney & flower garden. */
export function buildStorybookHalfTimber(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 601);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6a9648')), 0);
  const plaster = wc(pick([rgb('#f0e7d4'), rgb('#ebd9b8'), rgb('#e8e0cf')], rr(1)));
  const timber = wc(rgb('#684e3a'));
  const roof = wc(pick([rgb('#8c4936'), rgb('#694c3c'), rgb('#7a5a68')], rr(2)));
  const trim = wc(rgb('#dfd4be'));
  const stone = wc(rgb('#908a80'));

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.66, v1 = hv * 0.24;
  // Stone base plinth + warm plaster core
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: plaster,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.044,
    bayW: 0.16,
  }, seed);

  // Exposed dark-oak half-timber studs & horizontal beam proudly offset from walls (clear of windows at +0.004)
  const hBody = topY - Y0;
  f.rbox(f.b.s, u0 - 0.01, v1 + 0.007, u1 + 0.01, v1 + 0.015, Y0 + FLOOR_H - 0.006, 0.014, timber);
  for (const frac of [0.06, 0.34, 0.66, 0.94]) {
    const tu = u0 + (u1 - u0) * frac;
    f.rbox(f.b.s, tu - 0.007, v1 + 0.005, tu + 0.007, v1 + 0.011, Y0 + 0.032, hBody - 0.04, timber);
  }
  // Steep main gable roof + cross-gable front porch wing
  const roofH = Math.min(0.2, (v1 - v0) * 0.44);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.005, roofH, roof, {
    kind: 'gable',
    overhang: 0.022,
    lit: activeLit,
    seed,
    trim,
    gableWall: plaster,
    dormers: 1,
  });

  // Projecting front stone-and-timber gable vestibule
  const pu0 = -Math.min(0.14, hu * 0.28), pu1 = Math.min(0.14, hu * 0.28);
  const pv1 = Math.min(hv - 0.12, v1 + Math.min(0.13, hv * 0.26));
  const porchH = FLOOR_H * 1.05;
  f.rbox(f.b.s, pu0, v1 + 0.014, pu1, pv1, Y0, porchH, plaster, { top: roof });
  pitchedRoof(f, pu0, v1 + 0.014, pu1, pv1, Y0 + porchH + 0.005, 0.075, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.014,
    trim,
    gableWall: plaster,
  });
  frontDoor(f, 0, pv1, Y0 + 0.004, 0.056, 0.072, timber);
  porchLantern(f, pu1 - 0.024, pv1 + 0.016, Y0 + 0.074, activeLit);

  // Solid brick chimney shaft outside detail() so far LOD retains silhouette
  const cu = u1 - 0.07, cv = (v0 + v1) * 0.5;
  f.box(f.b.s, cu, topY + 0.02, cv, 0.044, roofH + 0.08, 0.044, wc(rgb('#9b4d3c')));
  f.box(f.b.s, cu, topY + roofH + 0.104, cv, 0.056, 0.014, 0.056, stone);

  detail(f, () => {
    // Diagonal half-timber knee braces on front gable + cottage garden
    emitStrut(f, f.b.s, [u0 + 0.03, Y0 + FLOOR_H + 0.014, v1 + 0.01], [u0 + 0.09, topY - 0.016, v1 + 0.01], 0.005, timber);
    emitStrut(f, f.b.s, [u1 - 0.03, Y0 + FLOOR_H + 0.014, v1 + 0.01], [u1 - 0.09, topY - 0.016, v1 + 0.01], 0.005, timber);
    pad(f, -0.048, pv1 + 0.018, 0.048, hv - 0.03, stone, Y0, 0.006);
    emitFrontageProp(f, u0 + 0.08, v1 + 0.05, Y0, 'planter', timber);
    emitFrontageProp(f, u1 - 0.08, v1 + 0.05, Y0, 'planter', timber);
    fence(f, -hu + 0.04, hv * 0.44, hu - 0.04, hv - 0.04, 0.032, trim, 0.14, Y0);
    f.tree(-hu * 0.64, hv * 0.54, 0.56, 0.14, false, Y0);
  });
  if (!boarded) for (const [pu, col] of [[-0.62, ROSE], [-0.34, LAVENDER], [0.34, MARIGOLD], [0.62, ROSE]] as const) flowerPatch(f, pu * hu, hv * 0.55, 0.048, col, BOX_HEDGE);
}

/** 2. Swiss Log Balcony Chalet: rubble-stone base, honey-spruce log body, deep low-slope gable & carved balconies. */
export function buildSwissAlpineChalet(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 607);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5c8a47')), 0);
  const stone = wc(rgb('#8c867c'));
  const spruce = wc(pick([rgb('#b37d4a'), rgb('#9e6b3e'), rgb('#c28c56')], rr(1)));
  const darkWood = wc(rgb('#684e3a'));
  const roof = wc(rgb('#8a5a40'));
  const cream = wc(rgb('#ece5d6'));

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.66, v1 = hv * 0.28;
  // Ground-floor Alpine stone plinth
  const baseH = FLOOR_H * 0.85;
  plinth(f, u0, v0, u1, v1, Y0, baseH, stone, 0.008);
  windowsAround(f, u0 - 0.008, v0 - 0.008, u1 + 0.008, v1 + 0.008, [Y0 + 0.02], seed, {
    lit: activeLit,
    winH: 0.04,
    sill: cream,
  }, [0, 1, 2, 3]);

  // Upper honey-spruce chalet timber storey
  const yUp = Y0 + baseH + 0.004;
  const upY = windowedBlock(f, u0, v0, u1, v1, yUp, 1, {
    wall: spruce,
    trim: cream,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.048,
  }, seed + 17);

  // Broad sweeping low-slope chalet gable facing the street (+v) with wide eaves
  const roofH = Math.min(0.15, (u1 - u0) * 0.24);
  pitchedRoof(f, u0, v0, u1, v1, upY + 0.005, roofH, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: Math.min(0.055, hu * 0.11),
    lit: activeLit,
    seed,
    trim: cream,
    gableWall: spruce,
  });

  // Full-width carved timber balcony across the street facade
  const balDepth = Math.min(0.08, hv * 0.16);
  balconyRow(f, u0 + 0.03, u1 - 0.03, v1 + 0.006, yUp + 0.004, balDepth, darkWood, spruce, false, 0);
  // Geranium flowerbox accent along balcony rail
  f.rbox(f.b.s, u0 + 0.06, v1 + balDepth + 0.007, u1 - 0.06, v1 + balDepth + 0.02, yUp + 0.026, 0.012, wc(rgb('#c84440')));

  // Ground-floor chalet front door & warm lantern
  frontDoor(f, 0, v1 + 0.008, Y0 + 0.004, 0.056, 0.068, darkWood);
  porchLantern(f, 0.06, v1 + 0.022, Y0 + 0.062, activeLit);

  // Solid stone chimney rising cleanly through roof
  f.box(f.b.s, u0 + 0.12, upY + 0.01, -hv * 0.24, 0.042, roofH + 0.065, 0.042, stone);

  detail(f, () => {
    // Timber balcony brackets + Alpine conifers + stacked firewood
    for (const bu of [u0 + 0.08, 0, u1 - 0.08]) {
      emitStrut(f, f.b.s, [bu, yUp - 0.026, v1 + 0.012], [bu, yUp + 0.004, v1 + balDepth], 0.005, darkWood);
    }
    f.hcylU(f.b.s, u0 + 0.02, u0 + 0.11, v1 + 0.042, Y0 + 0.014, 0.012, darkWood, 6);
    f.tree(-hu * 0.64, hv * 0.56, 0.62, 0.24, true, Y0);
    f.tree(hu * 0.64, hv * 0.54, 0.56, 0.31, true, Y0);
    if (!boarded) bench(f, hu * 0.3, hv * 0.66, true, Y0);
  });
  // log stack, gravel walk and alpine flowers
  groundPath(f, 0, v1 + 0.1, 0, hv - 0.03, 0.09, wc(rgb('#cdc0a4')));
  if (!boarded) for (const [pu, pv, col] of [[-0.4, 0.74, ROSE], [-0.2, 0.6, DAISY], [0.62, 0.78, MARIGOLD], [0.34, 0.84, LAVENDER]] as const) flowerPatch(f, pu * hu, pv * hv, 0.045, col, LEAF);
}

/** 3. Provence Lavender Stone Farmhouse: honey-limestone L-wing mas, terracotta roofs, sage shutters & lavender rows. */
export function buildProvenceStoneFarmhouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 613);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#7fa056')), 0);
  const stone = wc(pick([rgb('#e4d2ae'), rgb('#dec89e'), rgb('#e8dac0')], rr(1)));
  const tile = wc(pick([rgb('#c46d46'), rgb('#b8603e'), rgb('#cc7b50')], rr(2)));
  const shutter = wc(pick([rgb('#6a8a78'), rgb('#5c7c92'), rgb('#7d9472')], rr(3)));
  const trim = wc(rgb('#f2ead8'));
  const lavender = wc(rgb('#8b72b4'));

  // Main 2-storey rear limestone wing
  const u0 = -hu * 0.78, u1 = hu * 0.78;
  const v0 = -hv * 0.72, v1 = hv * 0.04;
  const mainTop = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stone,
    trim,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.046,
  }, seed);
  const mainRoofH = Math.min(0.11, (v1 - v0) * 0.28);
  pitchedRoof(f, u0, v0, u1, v1, mainTop + 0.005, mainRoofH, tile, {
    kind: 'hip',
    overhang: 0.022,
    trim,
    lit: activeLit,
    seed,
  });

  // Lower 1-storey projecting guest/kitchen wing on -u side (leaving courtyard on +u)
  const wu1 = -hu * 0.08, wv0 = v1 + 0.006, wv1 = hv * 0.52;
  const wingTop = windowedBlock(f, u0 + 0.02, wv0, wu1, wv1, Y0, 1, {
    wall: shade(stone, 0.96),
    trim,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.044,
  }, seed + 29);
  pitchedRoof(f, u0 + 0.02, wv0, wu1, wv1, wingTop + 0.005, 0.075, tile, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.018,
    trim,
    gableWall: stone,
  });

  // Gravel forecourt pad on +u side + arched Provence entry door
  pad(f, wu1 + 0.016, v1 + 0.016, u1 - 0.02, hv * 0.64, wc(rgb('#d4c8b2')), Y0, 0.006);
  const doorU = hu * 0.36;
  archFace(f, f.b.s, doorU, v1, 0, 1, 0, 0.032, Y0 + 0.032, Y0 + 0.098, shutter, 0, 0.007);
  porchLantern(f, doorU + 0.056, v1 + 0.018, Y0 + 0.082, activeLit);

  // Stone chimney rising through main roof
  f.box(f.b.s, u1 - 0.14, mainTop + 0.01, (v0 + v1) * 0.5, 0.04, mainRoofH + 0.06, 0.04, stone);

  detail(f, () => {
    // Decorative louvered shutter pairs flanking upper main windows
    for (const su of [-hu * 0.42, 0, hu * 0.42]) {
      f.rbox(f.b.s, su - 0.046, v1 + 0.005, su - 0.032, v1 + 0.011, Y0 + FLOOR_H + 0.024, 0.044, shutter);
      f.rbox(f.b.s, su + 0.032, v1 + 0.005, su + 0.046, v1 + 0.011, Y0 + FLOOR_H + 0.024, 0.044, shutter);
    }
    // Neat lavender hedge rows along front garden
    for (let i = 0; i < 3; i++) {
      const lv = hv * 0.68 + i * 0.038;
      if (lv + 0.012 < hv - 0.03) {
        f.rbox(f.b.s, -hu * 0.72, lv - 0.01, hu * 0.72, lv + 0.01, Y0, 0.022, lavender, { top: shade(lavender, 1.12) });
      }
    }
    f.tree(hu * 0.66, hv * 0.34, 0.52, 0.2, true, Y0);
    if (!boarded) emitFrontageProp(f, hu * 0.36, hv * 0.38, Y0 + 0.008, 'cafe', trim);
  });
}

/** 4. Korean Hanok Tile-Courtyard House: granite gidan, pine columns, hanji screens & sweeping giwa curved roof. */
export function buildKoreanHanokCourtyard(lot: Lot): void {
  const { f, hu, hv, activeLit, wc, seed } = mkCtx(lot, 617);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cfc8b8')), 0, Y0);
  const granite = wc(rgb('#9b968d'));
  const pine = wc(rgb('#8c5d36'));
  const hanji = wc(rgb('#f2ece0'));
  const giwa = wc(rgb('#54707e'));
  const eaveTrim = wc(rgb('#c8bfa8'));
  const glass = dayGlassTint(wc(rgb('#6b8492')), WARM_LIT, activeLit > 0, 0.15);

  // Raised granite foundation platform (gidan) for rear main hall (anchae)
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.74, v1 = -hv * 0.08;
  plinth(f, u0, v0, u1, v1, Y0, 0.034, granite, 0.014);
  const hallY = Y0 + 0.038;
  const hallH = FLOOR_H * 1.08;
  f.rbox(f.b.s, u0, v0, u1, v1, hallY, hallH, hanji, { top: giwa });
  // Warm hanji/glass lattice facade bands across front maru veranda
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, hallY + 0.016, hallY + hallH - 0.016, glass, activeLit > 0 ? 0.54 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [hallY + 0.02], seed, { lit: activeLit, winH: 0.044, sill: pine }, [1, 2, 3]);
  // Pine corner & bay columns proud of hanji wall
  for (const frac of [0.02, 0.34, 0.66, 0.98]) {
    const cu = u0 + (u1 - u0) * frac;
    f.box(f.b.s, cu, hallY + 0.002, v1 + 0.01, 0.016, hallH - 0.004, 0.016, pine);
  }
  // Sweeping giwa hip-gable roof with upturned ridge tips
  const roofH = Math.min(0.14, (v1 - v0) * 0.36);
  const rTop = pitchedRoof(f, u0, v0, u1, v1, hallY + hallH + 0.005, roofH, giwa, {
    kind: 'hip',
    overhang: Math.min(0.055, hu * 0.11),
    trim: eaveTrim,
  });
  // Crisp white-lime ridge spine (yongmaru) with slight upturned ends
  f.rbox(f.b.s, u0 - 0.02, (v0 + v1) * 0.5 - 0.012, u1 + 0.02, (v0 + v1) * 0.5 + 0.012, rTop + 0.002, 0.014, eaveTrim);

  // Two side wing pavilions framing central stone courtyard (madang)
  const wingW = Math.min(0.18, hu * 0.34);
  const wv0 = v1 + 0.012, wv1 = hv * 0.58;
  const wingH = FLOOR_H * 0.86;
  for (const [wu0, wu1] of [
    [u0, u0 + wingW],
    [u1 - wingW, u1],
  ] as const) {
    plinth(f, wu0, wv0, wu1, wv1, Y0, 0.026, granite, 0.006);
    f.rbox(f.b.s, wu0, wv0, wu1, wv1, Y0 + 0.03, wingH, hanji, { top: giwa });
    windowsAround(f, wu0, wv0, wu1, wv1, [Y0 + 0.046], seed + 7, { lit: activeLit, winH: 0.038 }, [0, 1, 3]);
    pitchedRoof(f, wu0, wv0, wu1, wv1, Y0 + 0.03 + wingH + 0.005, 0.068, giwa, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.018,
      trim: eaveTrim,
      gableWall: hanji,
    });
  }

  // Front tiled courtyard gate wall (daemun) with lantern
  const gateY = Y0 + 0.002;
  const gw = Math.min(0.14, hu * 0.28);
  f.rbox(f.b.s, u0 + wingW + 0.01, hv * 0.62, -gw * 0.5, hv * 0.68, gateY, 0.064, hanji, { top: giwa });
  f.rbox(f.b.s, gw * 0.5, hv * 0.62, u1 - wingW - 0.01, hv * 0.68, gateY, 0.064, hanji, { top: giwa });
  pitchedRoof(f, -gw * 0.6, hv * 0.58, gw * 0.6, hv * 0.72, gateY + 0.072, 0.048, giwa, {
    kind: 'gable',
    overhang: 0.016,
    trim: eaveTrim,
  });
  porchLantern(f, 0, hv * 0.73, gateY + 0.066, activeLit);

  detail(f, () => {
    // Central courtyard stepping stones + wooden maru veranda deck + pine tree
    f.rbox(f.b.s, u0 + wingW + 0.02, v1 + 0.016, u1 - wingW - 0.02, v1 + 0.08, Y0 + 0.004, 0.022, pine);
    for (let i = 0; i < 3; i++) {
      f.box(f.b.s, 0, Y0 + 0.002, v1 + 0.12 + i * 0.065, 0.048, 0.008, 0.036, granite);
    }
    f.tree(0, hv * 0.32, 0.44, 0.16, true, Y0 + 0.002);
  });
}

/** 5. Moroccan Riad Arch-Courtyard Home: terracotta tadelakt perimeter walls, sunken aqua pool & horseshoe arches. */
export function buildMoroccanRiadCourtyard(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 619);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8c4a4')), 0, Y0);
  const tadelakt = wc(pick([rgb('#d4845e'), rgb('#c97752'), rgb('#dca072'), rgb('#e0b384')], rr(1)));
  const trim = wc(rgb('#f4ead6'));
  const cedar = wc(rgb('#6b462b'));
  const tileAccent = wc(rgb('#2f858d'));

  const u0 = -hu * 0.82, u1 = hu * 0.82;
  const v0 = -hv * 0.78, v1 = hv * 0.72;
  const ringT = Math.min(0.22, hu * 0.36);
  const wallH = FLOOR_H * 2.05;

  // Four enclosing courtyard wings leaving open central sky-courtyard (strictly non-overlapping corners)
  // Rear wing (-v)
  f.rbox(f.b.s, u0, v0, u1, v0 + ringT, Y0, wallH, tadelakt, { top: wc(rgb('#c8a888')) });
  // Front wing (+v)
  f.rbox(f.b.s, u0, v1 - ringT, u1, v1, Y0, wallH, tadelakt, { top: wc(rgb('#c8a888')) });
  // Left wing (-u) strictly between front & rear wings
  f.rbox(f.b.s, u0, v0 + ringT + 0.004, u0 + ringT, v1 - ringT - 0.004, Y0, wallH - 0.004, shade(tadelakt, 0.96), { top: wc(rgb('#c8a888')) });
  // Right wing (+u) strictly between front & rear wings
  f.rbox(f.b.s, u1 - ringT, v0 + ringT + 0.004, u1, v1 - ringT - 0.004, Y0, wallH - 0.004, shade(tadelakt, 0.96), { top: wc(rgb('#c8a888')) });

  // Outer windows & horseshoe-arch street portal
  windowsAround(f, u0, v0, u1, v1, [Y0 + FLOOR_H * 1.1], seed, { lit: activeLit, winH: 0.044, sill: trim }, [0, 1, 2, 3]);
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.036, Y0 + 0.008, Y0 + 0.088, cedar, 0, 0.006);
  // Inner courtyard arched loggia openings facing the central basin
  const innerGlass = dayGlassTint(wc(rgb('#4d7d8a')), WARM_LIT, activeLit > 0, 0.15);
  archFace(f, f.b.g, 0, v0 + ringT, 0, 1, 0, Math.min(0.06, hu * 0.12), Y0 + 0.012, Y0 + FLOOR_H * 0.9, innerGlass, activeLit > 0 ? 0.56 : 0, 0.005);
  archFace(f, f.b.g, 0, v0 + ringT, 0, 1, 0, Math.min(0.055, hu * 0.11), Y0 + FLOOR_H * 1.1, Y0 + FLOOR_H * 1.85, innerGlass, activeLit > 0 ? 0.52 : 0, 0.005);

  // Sunken central zellige reflection pool (glowing 3.62 aqua when lit)
  const cu0 = u0 + ringT + 0.03, cu1 = u1 - ringT - 0.03;
  const cv0 = v0 + ringT + 0.03, cv1 = v1 - ringT - 0.03;
  if (cu1 - cu0 > 0.08 && cv1 - cv0 > 0.08) {
    waterBasin(f, cu0, cv0, cu1, cv1, Y0 + 0.004, tileAccent, activeLit);
  }

  // Rooftop crenulated parapet + cedar sun-pergola on rear terrace
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v0 + ringT - 0.01, Y0 + wallH + 0.004, 0.026, 0.016, trim);
  parapet(f, u0 + 0.01, v1 - ringT + 0.01, u1 - 0.01, v1 - 0.01, Y0 + wallH + 0.004, 0.026, 0.016, trim);
  // Rooftop rear cedar pergola (outside detail for silhouette)
  const pergY = Y0 + wallH + 0.006;
  const pu0 = -hu * 0.42, pu1 = hu * 0.42;
  for (const px of [pu0, pu1]) {
    f.box(f.b.s, px, pergY, v0 + ringT * 0.5, 0.016, 0.062, 0.016, cedar);
  }
  f.rbox(f.b.s, pu0 - 0.015, v0 + 0.03, pu1 + 0.015, v0 + ringT - 0.03, pergY + 0.064, 0.014, trim);
  porchLantern(f, 0.055, v1 + 0.016, Y0 + 0.08, activeLit);

  detail(f, () => {
    // Zellige corner planters & hanging rooftop lanterns
    emitFrontageProp(f, u0 + 0.08, v1 + 0.05, Y0, 'planter', tileAccent);
    emitFrontageProp(f, u1 - 0.08, v1 + 0.05, Y0, 'planter', tileAccent);
    for (let i = 0; i < 4; i++) {
      const lu = pu0 + 0.03 + i * ((pu1 - pu0 - 0.06) / 3);
      f.rbox(f.b.s, lu - 0.006, v0 + 0.04, lu + 0.006, v0 + ringT - 0.04, pergY + 0.052, 0.008, cedar);
    }
    if (!boarded) bench(f, 0, v1 + 0.08, true, Y0);
  });
}

/** 6. English Thatched Cob Cottage: limewashed cob walls, thick rounded golden-ochre thatch roof & stone chimney. */
export function buildEnglishThatchedCob(lot: Lot): void {
  const { f, hu, hv, activeLit, wc, seed, rr, boarded } = mkCtx(lot, 631);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9c4a')), 0);
  const cob = wc(pick([rgb('#f4ede0'), rgb('#efe2c8'), rgb('#f2e2d4')], rr(1)));
  const thatch = wc(pick([rgb('#b89658'), rgb('#a8874e'), rgb('#c2a264')], rr(2)));
  const stone = wc(rgb('#8c867c'));
  const wood = wc(rgb('#684e3a'));

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.62, v1 = hv * 0.24;
  const wallH = FLOOR_H * 1.18;
  // Thick rounded-feel limewashed cob ground floor
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, wallH, cob, { top: shade(thatch, 0.85) });
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.028], seed, { lit: activeLit, winH: 0.046, sill: wood }, [0, 1, 2, 3]);

  // Sculpted rounded thatch roof: barrel vault over deep overhanging eaves + clipped thatched ridge cap
  const thY = Y0 + wallH + 0.004;
  const ov = Math.min(0.036, hu * 0.07);
  const rise = Math.min(0.17, (v1 - v0) * 0.4);
  f.rbox(f.b.s, u0 - ov, v0 - ov, u1 + ov, v1 + ov, thY, 0.026, shade(thatch, 0.88), { top: thatch });
  f.barrelU(f.b.s, u0 - ov * 0.8, u1 + ov * 0.8, v0 - ov * 0.8, v1 + ov * 0.8, thY + 0.028, rise, thatch, 10, 0, shade(thatch, 0.84));
  // Braided ornamental thatch ridge saddle
  f.rbox(f.b.s, u0 - ov * 0.6, (v0 + v1) * 0.5 - 0.02, u1 + ov * 0.6, (v0 + v1) * 0.5 + 0.02, thY + 0.028 + rise - 0.004, 0.018, shade(thatch, 1.08));

  // Eyebrow dormer glowing warmly under thatch curve
  const dormW = Math.min(0.12, (u1 - u0) * 0.24);
  const dormY = thY + 0.036;
  const dormGlass = dayGlassTint(wc(rgb('#4d6b7c')), WARM_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.s, -dormW * 0.5, v1 - 0.02, dormW * 0.5, v1 + 0.03, dormY, 0.052, cob, { top: thatch });
  f.face(f.b.g, 0, v1 + 0.03, 0, 1, -dormW * 0.34, dormW * 0.34, dormY + 0.008, dormY + 0.042, dormGlass, activeLit > 0 ? 0.56 : 0, 0.003);
  f.barrelV(f.b.s, -dormW * 0.65, dormW * 0.65, v1 - 0.03, v1 + 0.045, dormY + 0.054, 0.028, shade(thatch, 1.04), 6, 0, shade(thatch, 0.86));

  // Heavy rubble-stone end chimney stack rising through thatch
  f.box(f.b.s, u0 + 0.08, thY, (v0 + v1) * 0.5, 0.048, rise + 0.12, 0.048, stone);
  f.cyl(f.b.s, u0 + 0.08, thY + rise + 0.122, (v0 + v1) * 0.5, 0.012, 0.026, wc(rgb('#b8603f')), 6);

  // Cottage oak plank door & warm lantern
  frontDoor(f, 0, v1, Y0 + 0.004, 0.054, 0.072, wood);
  porchLantern(f, 0.052, v1 + 0.016, Y0 + 0.068, activeLit);

  detail(f, () => {
    // Winding stepping-stone path + rose cottage shrubs + low stone garden wall
    for (let i = 0; i < 4; i++) {
      f.box(f.b.s, (i % 2 === 0 ? -0.015 : 0.015), Y0 + 0.002, v1 + 0.05 + i * 0.055, 0.044, 0.007, 0.032, stone);
    }
    fence(f, -hu + 0.04, hv * 0.44, hu - 0.04, hv - 0.04, 0.028, stone, 0.14, Y0);
    f.dome(f.b.s, -hu * 0.42, Y0 + 0.004, hv * 0.38, 0.032, wc(rgb('#d66a78')), 6, 3, 0.9);
    f.dome(f.b.s, hu * 0.42, Y0 + 0.004, hv * 0.38, 0.032, wc(rgb('#e6a8b4')), 6, 3, 0.9);
    f.tree(hu * 0.64, hv * 0.56, 0.58, 0.18, false, Y0);
  });
  // cottage garden
  stepStones(f, 0, v1 + 0.05, 0, hv * 0.42, 4, wc(rgb('#c4bba8')), 0.026);
  if (!boarded) {
    for (const [pu, pv, col] of [[-0.66, 0.34, LAVENDER], [-0.4, 0.7, ROSE], [-0.12, 0.72, DAISY], [0.3, 0.68, MARIGOLD], [0.18, 0.36, LAVENDER], [-0.2, 0.36, ROSE]] as const) flowerPatch(f, pu * hu, pv * hv, 0.048, col, BOX_HEDGE);
  }
}

/** 7. Queenslander Timber Veranda House: elevated timber stumps, undercroft lattice, wrap-around veranda & pyramid roof. */
export function buildQueenslanderVerandaHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 641);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#629644')), 0);
  const wall = wc(pick([rgb('#eef1ec'), rgb('#d6e2d8'), rgb('#e8dfc8'), rgb('#d6e0e8')], rr(1)));
  const trim = wc(rgb('#f6f4ee'));
  const timber = wc(rgb('#785538'));
  const tinRoof = wc(pick([rgb('#5f8c9c'), rgb('#9aa894'), rgb('#745248')], rr(2)));

  const u0 = -hu * 0.78, u1 = hu * 0.78;
  const v0 = -hv * 0.72, v1 = hv * 0.34;
  const stiltH = 0.068;

  // Timber stumps elevating the house + shaded lattice batten undercroft core
  f.rbox(f.b.s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, Y0, stiltH - 0.004, wc(rgb('#5a4938')));
  for (const su of [u0 + 0.02, 0, u1 - 0.02]) {
    for (const sv of [v0 + 0.02, v1 - 0.02]) {
      f.box(f.b.s, su, Y0, sv, 0.018, stiltH, 0.018, timber);
    }
  }
  // Elevated veranda deck platform
  const deckY = Y0 + stiltH;
  f.rbox(f.b.s, u0, v0, u1, v1, deckY, 0.014, timber, { top: shade(timber, 1.15) });

  // Recessed inner weatherboard core surrounded on 3 sides by deep veranda
  const verD = Math.min(0.08, hu * 0.16);
  const cu0 = u0 + verD, cu1 = u1 - verD;
  const cv0 = v0 + 0.03, cv1 = v1 - verD;
  const coreY = deckY + 0.018;
  const coreTop = windowedBlock(f, cu0, cv0, cu1, cv1, coreY, 1, {
    wall,
    trim,
    roof: tinRoof,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.048,
  }, seed);

  // Veranda timber posts & crisp white balustrade rail wrapping front & sides
  const postH = coreTop - coreY;
  for (let i = 0; i < 4; i++) {
    const pu = u0 + 0.016 + i * ((u1 - u0 - 0.032) / 3);
    f.box(f.b.s, pu, coreY, v1 - 0.014, 0.012, postH, 0.012, trim);
  }
  f.rbox(f.b.s, u0 + 0.02, v1 - 0.018, -0.052, v1 - 0.008, coreY + 0.024, 0.012, trim);
  f.rbox(f.b.s, 0.052, v1 - 0.018, u1 - 0.02, v1 - 0.008, coreY + 0.024, 0.012, trim);

  // Broad corrugated iron pyramid-hip roof sheltering core & wrap-around veranda
  const roofH = Math.min(0.16, (v1 - v0) * 0.34);
  pitchedRoof(f, u0, v0, u1, v1, coreTop + 0.005, roofH, tinRoof, {
    kind: 'hip',
    overhang: 0.024,
    trim,
    lit: activeLit,
    seed,
  });

  // Elevated front entry staircase descending to garden
  const stDepth = Math.min(0.12, hv - 0.04 - v1);
  f.rbox(f.b.s, -0.055, v1 + 0.004, 0.055, v1 + stDepth * 0.52, Y0, stiltH * 0.68, timber);
  f.rbox(f.b.s, -0.055, v1 + stDepth * 0.56, 0.055, v1 + stDepth, Y0, stiltH * 0.34, shade(timber, 1.08));
  frontDoor(f, 0, cv1, coreY + 0.004, 0.054, 0.072, timber);
  porchLantern(f, 0.068, v1 - 0.012, coreTop - 0.022, activeLit);

  detail(f, () => {
    // Subtropical garden palms/trees & veranda chairs
    emitFrontageProp(f, -hu * 0.44, v1 + 0.06, Y0, 'planter', timber);
    emitFrontageProp(f, hu * 0.44, v1 + 0.06, Y0, 'planter', timber);
    f.tree(-hu * 0.64, hv * 0.6, 0.58, 0.35, false, Y0);
    f.tree(hu * 0.64, hv * 0.6, 0.52, 0.42, false, Y0);
    if (!boarded) bench(f, -hu * 0.45, v1 - 0.04, true, coreY);
  });
  // path to the stairs and tropical beds
  groundPath(f, 0, v1 + 0.13, 0, hv - 0.03, 0.09, wc(rgb('#c4ae88')));
  if (!boarded) for (const [pu, col] of [[-0.36, rgb('#e8623c')], [0.36, ROSE]] as const) {
    flowerPatch(f, pu * hu, hv * 0.74, 0.06, col, BOX_HEDGE);
    shrub(f, pu * 1.45 * hu, hv * 0.76, 0.034, wc(rgb('#62a044')));
  }
}

/** 8. California Spanish Mission Bungalow: ivory stucco, curved Mission-bell parapet gable, red clay tile & arch loggia. */
export function buildCaliforniaSpanishMission(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 643);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#789852')), 0);
  const stucco = wc(pick([rgb('#f4ece0'), rgb('#efe3cf'), rgb('#f2e6d8')], rr(1)));
  const tile = wc(rgb('#c25d3e'));
  const wood = wc(rgb('#6b432a'));
  const iron = wc(rgb('#485058'));

  const u0 = -hu * 0.76, u1 = hu * 0.76;
  const v0 = -hv * 0.68, v1 = hv * 0.26;
  const bodyTop = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: stucco,
    trim: shade(stucco, 0.92),
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.05,
  }, seed);

  // Side clay-tile hip roof behind curved Mission front parapet
  const roofH = Math.min(0.11, (v1 - v0) * 0.28);
  pitchedRoof(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.04, bodyTop + 0.005, roofH, tile, {
    kind: 'hip',
    overhang: 0.018,
    trim: wood,
  });

  // Iconic stepped & arched Spanish Mission parapet gable along front wall (+v)
  const parW = Math.min(0.24, (u1 - u0) * 0.36);
  f.rbox(f.b.s, u0, v1 - 0.036, u1, v1, bodyTop + 0.004, 0.032, stucco, { top: tile });
  f.rbox(f.b.s, -parW * 0.5, v1 - 0.036, parW * 0.5, v1, bodyTop + 0.04, 0.042, stucco, { top: tile });
  f.barrelV(f.b.s, -parW * 0.44, parW * 0.44, v1 - 0.036, v1, bodyTop + 0.084, 0.046, tile, 8, 0, stucco);

  // Recessed arched front veranda loggia extending onto courtyard
  const arcDepth = Math.min(0.11, hv * 0.22);
  const arcY = arcadeFront(f, u0 + 0.06, u1 - 0.06, v1 + 0.004, Y0, FLOOR_H * 0.92, arcDepth, 3, stucco, tile);
  // Tile lean-to awning cap above arcade
  f.quad(f.b.s, [u0 + 0.05, arcY + 0.004, v1 + arcDepth + 0.015], [u1 - 0.05, arcY + 0.004, v1 + arcDepth + 0.015], [u1 - 0.05, arcY + 0.032, v1 + 0.004], [u0 + 0.05, arcY + 0.032, v1 + 0.004], tile);

  frontDoor(f, 0, v1, Y0 + 0.006, 0.058, 0.074, wood);
  porchLantern(f, 0, v1 + arcDepth + 0.012, arcY - 0.016, activeLit);

  detail(f, () => {
    // Terracotta patio pad, courtyard mini-fountain & desert-coastal trees
    pad(f, -hu * 0.52, v1 + arcDepth + 0.018, hu * 0.52, hv - 0.04, wc(rgb('#c88b68')), Y0, 0.006);
    if (hv >= 0.5) {
      fountain(f, 0, Math.min(hv - 0.1, v1 + arcDepth + 0.1), Math.min(0.055, hu * 0.1), Y0 + 0.008, activeLit > 0, true);
    }
    emitFrontageProp(f, -hu * 0.56, hv * 0.62, Y0, 'planter', tile);
    emitFrontageProp(f, hu * 0.56, hv * 0.62, Y0, 'planter', tile);
    f.tree(-hu * 0.66, hv * 0.56, 0.52, 0.22, false, Y0);
    f.box(f.b.m, 0, bodyTop + 0.095, v1 + 0.005, 0.012, 0.022, 0.012, iron);
  });
}

/** 9. Prairie Horizontal Brick Home: Frank Lloyd Wright horizontal Roman brick bands, cantilevered hip roofs & ribbons. */
export function buildPrairieHorizontalBrick(lot: Lot): void {
  const { f, hu, hv, activeLit, wc, seed, rr } = mkCtx(lot, 647);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9448')), 0);
  const brick = wc(pick([rgb('#a86b4c'), rgb('#b57c54'), rgb('#985a40')], rr(1)));
  const limestone = wc(rgb('#e5dcc8'));
  const stucco = wc(rgb('#efe6d2'));
  const roof = wc(rgb('#8c6248'));
  const glass = dayGlassTint(wc(rgb('#4d6b7c')), WARM_LIT, activeLit > 0, 0.15);

  // Broad horizontal 1st-storey Roman brick base extending wide across lot
  const u0 = -hu * 0.84, u1 = hu * 0.84;
  const v0 = -hv * 0.62, v1 = hv * 0.3;
  const h1 = FLOOR_H * 1.08;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, brick, { top: roof });
  // Bold limestone horizontal water-table sill & fascia banding
  f.rbox(f.b.s, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, Y0 + 0.026, 0.014, limestone);
  // Ribbon window strip on ground floor
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + 0.044, Y0 + h1 - 0.018, glass, activeLit > 0 ? 0.55 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.044], seed, { lit: activeLit, winH: 0.044, sill: limestone }, [1, 2, 3]);

  // Deep cantilevered 1st-storey hip roof overhang
  const yRoof1 = Y0 + h1 + 0.004;
  f.rbox(f.b.s, u0 - 0.04, v0 - 0.03, u1 + 0.04, v1 + 0.04, yRoof1, 0.016, limestone, { top: roof });

  // Recessed 2nd-storey clerestory stucco pavilion crowned by ultra-low wide-eave hip roof
  const u20 = -hu * 0.56, u21 = hu * 0.56;
  const v20 = -hv * 0.48, v21 = hv * 0.16;
  const y2 = yRoof1 + 0.02;
  const h2 = FLOOR_H * 0.95;
  f.rbox(f.b.s, u20, v20, u21, v21, y2, h2, stucco, { top: roof });
  windowsAround(f, u20, v20, u21, v21, [y2 + 0.022], seed + 19, { lit: activeLit, winH: 0.044, wFrac: 0.78, sill: limestone }, [0, 1, 2, 3]);
  const roof2H = Math.min(0.088, (v21 - v20) * 0.24);
  pitchedRoof(f, u20, v20, u21, v21, y2 + h2 + 0.005, roof2H, roof, {
    kind: 'hip',
    overhang: Math.min(0.065, hu * 0.13),
    trim: limestone,
  });

  // Broad central brick hearth chimney anchoring the horizontal composition
  f.box(f.b.s, -hu * 0.18, y2 + h2 + 0.01, (v20 + v21) * 0.5, 0.075, roof2H + 0.065, 0.05, brick, { top: limestone });

  // Low horizontal limestone-capped garden wall & glowing brick pier lanterns
  const wallV = Math.min(hv - 0.08, v1 + 0.12);
  f.rbox(f.b.s, u0 + 0.04, wallV, -0.07, wallV + 0.032, Y0, 0.042, brick, { top: limestone });
  f.rbox(f.b.s, 0.07, wallV, u1 - 0.04, wallV + 0.032, Y0, 0.042, brick, { top: limestone });
  porchLantern(f, -0.085, wallV + 0.016, Y0 + 0.046, activeLit);
  porchLantern(f, 0.085, wallV + 0.016, Y0 + 0.046, activeLit);

  detail(f, () => {
    // Architectural brick urn planters & prairie shrubbery
    emitFrontageProp(f, u0 + 0.1, wallV + 0.06, Y0, 'planter', limestone);
    emitFrontageProp(f, u1 - 0.1, wallV + 0.06, Y0, 'planter', limestone);
    f.tree(-hu * 0.64, hv * 0.62, 0.54, 0.12, false, Y0);
    f.tree(hu * 0.64, hv * 0.62, 0.5, 0.26, false, Y0);
  });
}

/** 10. Craftsman Tapered-Pillar Bungalow: battered stone porch piers, cedar posts, broad front gable & dormer. */
export function buildCraftsmanTaperedBungalow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 653);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#649246')), 0);
  const shingle = wc(pick([rgb('#7b8668'), rgb('#966c4c'), rgb('#867458'), rgb('#6e7d78')], rr(1)));
  const trim = wc(rgb('#efe8d8'));
  const stone = wc(rgb('#8c857a'));
  const roof = wc(rgb('#6c7c52'));
  const cedar = wc(rgb('#785032'));

  const u0 = -hu * 0.74, u1 = hu * 0.74;
  const v0 = -hv * 0.68, v1 = hv * 0.14;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: shingle,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.048,
  }, seed);

  // Broad Craftsman low-slope main gable roof with front dormer
  const roofH = Math.min(0.14, (v1 - v0) * 0.34);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.005, roofH, roof, {
    kind: 'gable',
    overhang: 0.032,
    trim,
    gableWall: shingle,
    dormers: 1,
    lit: activeLit,
    seed,
  });

  // Deep full-width front porch deck with tapered river-stone piers & stout cedar columns
  const pv0 = v1 + 0.004, pv1 = Math.min(hv - 0.1, v1 + Math.min(0.18, hv * 0.36));
  const deckH = 0.026;
  f.rbox(f.b.s, u0 + 0.02, pv0, u1 - 0.02, pv1, Y0, deckH, stone, { top: wc(rgb('#b8b0a0')) });
  const pY = Y0 + deckH + 0.002;
  const pierH = 0.044;
  const colH = Math.max(0.04, topY - pY - pierH - 0.006);
  for (const pu of [u0 + 0.07, -hu * 0.22, hu * 0.22, u1 - 0.07]) {
    // Tapered stone base (wider bottom, narrower top)
    f.cyl(f.b.s, pu, pY, pv1 - 0.026, 0.028, pierH, stone, 4, 0.02, trim);
    // Stout tapered wood post above stone cap
    f.cyl(f.b.s, pu, pY + pierH + 0.002, pv1 - 0.026, 0.016, colH, trim, 4, 0.012);
  }
  // Porch gable roof projecting cleanly over front porch
  const porchRoofY = pY + pierH + colH + 0.006;
  pitchedRoof(f, u0 + 0.02, pv0, u1 - 0.02, pv1, porchRoofY, 0.088, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.024,
    trim,
    gableWall: shingle,
  });

  // River-stone chimney on -u wall
  f.box(f.b.s, u0 + 0.04, topY + 0.01, (v0 + v1) * 0.5, 0.048, roofH + 0.075, 0.048, stone);
  frontDoor(f, 0, v1, pY, 0.056, 0.072, cedar);
  porchLantern(f, 0.06, v1 + 0.018, pY + 0.068, activeLit);

  detail(f, () => {
    // Exposed Craftsman rafter tails under front porch eave + entry steps + garden
    f.rbox(f.b.s, -0.065, pv1 + 0.004, 0.065, Math.min(hv - 0.03, pv1 + 0.05), Y0, 0.014, stone);
    for (let i = 0; i < 5; i++) {
      const ru = u0 + 0.06 + i * ((u1 - u0 - 0.12) / 4);
      f.rbox(f.b.s, ru - 0.006, pv1 - 0.008, ru + 0.006, pv1 + 0.022, porchRoofY - 0.012, 0.01, cedar);
    }
    emitFrontageProp(f, -hu * 0.54, hv * 0.66, Y0, 'planter', stone);
    emitFrontageProp(f, hu * 0.54, hv * 0.66, Y0, 'planter', stone);
    f.tree(-hu * 0.66, hv * 0.56, 0.56, 0.25, false, Y0);
    if (!boarded) bench(f, -hu * 0.44, (pv0 + pv1) * 0.5, true, pY);
  });
  // front walk and cottage flower beds
  groundPath(f, 0, pv1 + 0.05, 0, hv - 0.03, 0.09, wc(rgb('#cbbfa6')));
  if (!boarded) for (const [pu, col] of [[-0.66, ROSE], [-0.34, MARIGOLD], [0.34, LAVENDER], [0.66, DAISY]] as const) flowerPatch(f, pu * hu, pv1 + 0.045, 0.05, col, BOX_HEDGE);
}

/** 11. Painted-Lady Bay-Window Victorian: polychrome pastel siding, stacked chamfered bay window & ornate bargeboard gable. */
export function buildPaintedLadyVictorian(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 659);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#68944a')), 0);
  const palettes: [RGB, RGB, RGB][] = [
    [rgb('#b89cc8'), rgb('#f5efe2'), rgb('#6a4e7a')], // lavender & cream
    [rgb('#8ec4b2'), rgb('#f6f1e4'), rgb('#3d6e62')], // mint & cream
    [rgb('#e09a8c'), rgb('#f6efe4'), rgb('#8f463c')], // coral & cream
    [rgb('#e2c882'), rgb('#f7f2e6'), rgb('#7c6238')], // butter & cream
  ];
  const [wallRaw, trimRaw, accentRaw] = pick(palettes, rr(1));
  const wall = wc(wallRaw), trim = wc(trimRaw), accent = wc(accentRaw);
  const roof = wc(rgb('#6c5274'));

  const u0 = -hu * 0.68, u1 = hu * 0.68;
  const v0 = -hv * 0.68, v1 = hv * 0.24;
  // Raised brick/stone Victorian basement plinth
  plinth(f, u0, v0, u1, v1, Y0, 0.044, wc(rgb('#8c847a')), 0.006);
  const bodyY = Y0 + 0.048;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, 2, {
    wall,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    blind: [0],
    winH: 0.052,
  }, seed);

  // Projecting 2-storey chamfered Victorian bay window stack on -u side of front face
  const bayW = Math.min(0.24, (u1 - u0) * 0.44);
  const bayU = u0 + bayW * 0.56;
  const bayD = Math.min(0.085, hv * 0.17);
  bayStack(f, bayU, v1 + 0.002, bodyY + 0.004, 2, FLOOR_H, bayW, bayD, wall, trim, accent, activeLit, seed + 13, 0);
  // Front upper window on +u side above porch entry
  windowRows(f, 0.02, v0, u1 - 0.02, v1, 0, [bodyY + FLOOR_H + 0.026], seed + 7, { lit: activeLit, winH: 0.052, bays: 1, sill: trim });

  // Steep front-facing Victorian gable roof with bold decorative bargeboard
  const roofH = Math.min(0.18, (u1 - u0) * 0.36);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.005, roofH, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.024,
    trim,
    gableWall: shade(wall, 0.94),
    lit: activeLit,
    seed,
  });

  // Ornate +u front entry stair, porch canopy & painted door
  const doorU = hu * 0.34;
  const stV1 = Math.min(hv - 0.06, v1 + 0.14);
  f.rbox(f.b.s, doorU - 0.07, v1 + 0.006, doorU + 0.07, stV1, Y0, 0.044, trim);
  f.rbox(f.b.s, doorU - 0.08, v1 + 0.006, doorU + 0.08, stV1 - 0.02, bodyY + FLOOR_H - 0.012, 0.016, accent);
  for (const pu of [doorU - 0.068, doorU + 0.068]) {
    f.box(f.b.s, pu, Y0 + 0.046, stV1 - 0.032, 0.012, FLOOR_H - 0.014, 0.012, trim);
  }
  frontDoor(f, doorU, v1, bodyY + 0.004, 0.054, 0.076, accent);
  porchLantern(f, doorU + 0.056, v1 + 0.02, bodyY + 0.074, activeLit);

  detail(f, () => {
    // Gable finial, spindle accent & wrought-iron Victorian garden fence
    f.cyl(f.b.m, 0, topY + roofH + 0.02, v1 + 0.01, 0.006, 0.042, trim, 4, 0.002);
    fence(f, -hu + 0.04, hv * 0.44, hu - 0.04, hv - 0.04, 0.038, wc(rgb('#485058')), 0.15, Y0);
    f.tree(-hu * 0.64, hv * 0.62, 0.5, 0.19, false, Y0);
  });
  if (!boarded) for (const [pu, col] of [[-0.38, ROSE], [-0.16, DAISY], [0.62, MARIGOLD]] as const) flowerPatch(f, pu * hu, hv * 0.56, 0.048, col, BOX_HEDGE);
}

/** 12. Desert Rammed-Earth Modern: stratified ochre-terracotta monoliths, cantilevered steel shade roof & plunge pool. */
export function buildDesertRammedEarthModern(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 661);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d6be96')), 0, Y0);
  const earthLo = wc(pick([rgb('#b87048'), rgb('#c27d52'), rgb('#a96442')], rr(1)));
  const earthHi = wc(shade(earthLo, 1.14));
  const steel = wc(rgb('#4b5158'));
  const roofDeckCol = wc(rgb('#c8b69c'));
  const glass = dayGlassTint(wc(rgb('#4c7684')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8;
  const v0 = -hv * 0.72, v1 = hv * 0.12;
  const hLo = FLOOR_H * 0.56;
  const hHi = FLOOR_H * 0.74;

  // Stratified 2-band rammed-earth main living wing (distinct Y layers for strata aesthetic)
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, hLo, earthLo);
  f.rbox(f.b.s, u0 + 0.002, v0 + 0.002, u1 - 0.002, v1 - 0.002, Y0 + hLo + 0.004, hHi, earthHi, { top: roofDeckCol });
  // Panoramic desert floor-to-ceiling living glass facing courtyard
  const glY0 = Y0 + 0.012, glY1 = Y0 + hLo + hHi - 0.012;
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, glY0, glY1, glass, activeLit > 0 ? 0.56 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.036], seed, { lit: activeLit, winH: 0.056, sill: steel }, [1, 2, 3]);

  // Soaring cantilevered weathered-steel floating roof slab projecting over front terrace
  const roofY = Y0 + hLo + hHi + 0.012;
  const canV1 = Math.min(hv * 0.36, v1 + 0.14);
  f.rbox(f.b.m, u0 - 0.03, v0 - 0.02, u1 + 0.03, canV1, roofY, 0.018, steel, { top: roofDeckCol });

  // Secondary sculpted rammed-earth bedroom monolith on -u side rising higher + steel parapet & framed skylight
  const mu0 = u0, mu1 = -hu * 0.18;
  const mv0 = v0 + 0.04, mv1 = v1 - 0.04;
  const mY = roofY + 0.022;
  const mH = FLOOR_H * 0.82;
  f.rbox(f.b.s, mu0, mv0, mu1, mv1, mY, mH, earthLo, { top: roofDeckCol });
  windowsAround(f, mu0, mv0, mu1, mv1, [mY + 0.018], seed + 23, { lit: activeLit, winH: 0.042 }, [0, 1, 2, 3]);
  const mTop = mY + mH;
  parapet(f, mu0 + 0.008, mv0 + 0.008, mu1 - 0.008, mv1 - 0.008, mTop + 0.004, 0.016, 0.01, steel);
  f.rbox(f.b.m, mu0 + 0.055, mv0 + 0.06, mu1 - 0.055, mv1 - 0.06, mTop + 0.004, 0.014, steel);
  f.rbox(f.b.g, mu0 + 0.063, mv0 + 0.068, mu1 - 0.063, mv1 - 0.068, mTop + 0.019, 0.008, glass, { e: activeLit > 0 ? 0.44 : 0 });

  // Cedar-slat shade trellis on +u lower roof terrace
  const cedar = wc(rgb('#9b6c42'));
  const trU0 = -hu * 0.1, trU1 = u1 - 0.06;
  const trV0 = v0 + 0.06, trV1 = v1 - 0.04;
  const trY = roofY + 0.022;
  const trH = 0.056;
  for (const pu of [trU0 + 0.01, trU1 - 0.01]) {
    for (const pv of [trV0 + 0.01, trV1 - 0.01]) {
      f.box(f.b.m, pu, trY, pv, 0.01, trH, 0.01, steel);
    }
  }
  f.rbox(f.b.m, trU0, trV0 + 0.004, trU0 + 0.012, trV1 - 0.004, trY + trH + 0.001, 0.009, steel);
  f.rbox(f.b.m, trU1 - 0.012, trV0 + 0.004, trU1, trV1 - 0.004, trY + trH + 0.001, 0.009, steel);
  for (let i = 0; i < 5; i++) {
    const sv = trV0 + 0.016 + i * ((trV1 - trV0 - 0.032) / 4);
    f.rbox(f.b.s, trU0 - 0.008, sv - 0.007, trU1 + 0.008, sv + 0.007, trY + trH + 0.012, 0.008, cedar);
  }

  // Glowing desert plunge pool in front xeriscape court
  waterBasin(f, -hu * 0.1, v1 + 0.08, hu * 0.72, hv * 0.68, Y0 + 0.004, wc(rgb('#cbb99c')), activeLit);
  // Warm architectural courtyard sconce
  porchLantern(f, -hu * 0.42, v1 + 0.022, Y0 + 0.075, activeLit);

  detail(f, () => {
    // 3 slim steel mullions on front panoramic glass + slender shade columns & desert xeriscape
    for (const mu of [-(u1 - u0) * 0.2, 0, (u1 - u0) * 0.2]) {
      f.rbox(f.b.m, mu - 0.005, v1 + 0.006, mu + 0.005, v1 + 0.014, glY0 + 0.001, glY1 - glY0 - 0.002, steel);
    }
    for (const cu of [u0 + 0.06, u1 - 0.06]) {
      f.box(f.b.m, cu, Y0, canV1 - 0.022, 0.012, roofY - Y0 - 0.002, 0.012, steel);
    }
    f.dome(f.b.s, -hu * 0.56, Y0 + 0.004, hv * 0.54, 0.032, wc(rgb('#6b8e5e')), 6, 3, 0.85);
    f.dome(f.b.s, -hu * 0.36, Y0 + 0.004, hv * 0.62, 0.024, wc(rgb('#8c8274')), 6, 2, 0.6);
    if (!boarded) bench(f, -hu * 0.48, v1 + 0.14, true, Y0);
  });
}

/** 13. Japanese Minimalist Cedar Cube: charred yakisugi cantilevered cube over pale plaster & hinoki slatted screen. */
export function buildJapaneseMinimalistCedar(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 673);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bc9e')), 0, Y0);
  const plaster = wc(rgb('#f0ede6'));
  const yakisugi = wc(rgb('#4a5058')); // lifted dark charred cedar >= #464e58
  const hinoki = wc(rgb('#c89c68'));
  const roofCol = wc(rgb('#9aa0a6'));
  const glass = dayGlassTint(wc(rgb('#527a8e')), WARM_LIT, activeLit > 0, 0.15);

  // Ground-floor pale plaster & recessed corner garden volume
  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.68, v1 = hv * 0.24;
  const h1 = FLOOR_H * 1.12;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, plaster, { top: roofCol });
  // Ground-floor horizontal picture window + hinoki vertical privacy screen
  f.face(f.b.g, -hu * 0.22, v1, 0, 1, -hu * 0.34, hu * 0.34, Y0 + 0.016, Y0 + h1 - 0.018, glass, activeLit > 0 ? 0.54 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.048 }, [1, 2, 3]);

  // Crisp cantilevered 2nd-floor charred-cedar (yakisugi) monolithic cube projecting slightly forward
  const y2 = Y0 + h1 + 0.004;
  const h2 = FLOOR_H * 1.24;
  const cu0 = u0 - 0.02, cu1 = u1 + 0.02;
  const cv0 = v0 + 0.02, cv1 = v1 + Math.min(0.09, hv * 0.18);
  f.rbox(f.b.s, cu0, cv0, cu1, cv1, y2, h2, yakisugi, { top: roofCol });
  // Pale architectural aluminum trim reveal band + recessed rooftop skylight court & gallery ribbon window
  f.rbox(f.b.s, cu0 - 0.006, cv0 - 0.006, cu1 + 0.006, cv1 + 0.006, y2 + h2 + 0.004, 0.014, plaster, { top: roofCol });
  const roofTop = y2 + h2 + 0.018;
  parapet(f, cu0 + 0.006, cv0 + 0.006, cu1 - 0.006, cv1 - 0.006, roofTop + 0.004, 0.022, 0.014, yakisugi);
  const skU0 = cu0 + 0.07, skU1 = 0.02, skV0 = cv0 + 0.08, skV1 = cv1 - 0.08;
  f.rbox(f.b.m, skU0, skV0, skU1, skV1, roofTop + 0.004, 0.016, yakisugi);
  f.rbox(f.b.g, skU0 + 0.01, skV0 + 0.01, skU1 - 0.01, skV1 - 0.01, roofTop + 0.021, 0.008, glass, { e: activeLit > 0 ? 0.44 : 0 });
  const scU = cu1 - 0.08;
  for (const sv of [cv0 + 0.08, cv1 - 0.08]) {
    f.box(f.b.s, scU, roofTop + 0.004, sv, 0.01, 0.046, 0.01, yakisugi);
  }
  for (let i = 0; i < 3; i++) {
    f.rbox(f.b.s, scU + 0.007, cv0 + 0.075, scU + 0.013, cv1 - 0.075, roofTop + 0.012 + i * 0.012, 0.006, hinoki);
  }
  f.face(f.b.g, 0, cv1, 0, 1, -(cu1 - cu0) * 0.36, (cu1 - cu0) * 0.36, y2 + 0.032, y2 + h2 - 0.024, glass, activeLit > 0 ? 0.58 : 0, 0.004);
  windowsAround(f, cu0, cv0, cu1, cv1, [y2 + 0.032], seed + 31, { lit: activeLit, winH: 0.05 }, [1, 2, 3]);

  // Entry cedar door tucked under thin steel entry canopy + warm zen sconce
  frontDoor(f, hu * 0.36, v1, Y0 + 0.004, 0.056, 0.078, hinoki);
  f.rbox(f.b.m, hu * 0.36 - 0.048, v1 + 0.002, hu * 0.36 + 0.048, v1 + 0.068, Y0 + 0.09, 0.007, yakisugi);
  porchLantern(f, hu * 0.52, v1 + 0.018, Y0 + 0.076, activeLit);

  detail(f, () => {
    // 3 vertical hinoki mullions on upper gallery glass + ground screen louvers & zen forecourt
    for (const mu of [-(cu1 - cu0) * 0.18, 0, (cu1 - cu0) * 0.18]) {
      f.rbox(f.b.s, mu - 0.005, cv1 + 0.006, mu + 0.005, cv1 + 0.013, y2 + 0.033, h2 - 0.058, hinoki);
    }
    for (let i = 0; i < 4; i++) {
      const lu = hu * 0.14 + i * 0.028;
      f.box(f.b.s, lu, Y0 + 0.006, v1 + 0.012, 0.008, h1 - 0.012, 0.012, hinoki);
    }
    f.dome(f.b.s, -hu * 0.42, Y0 + 0.002, hv * 0.56, 0.048, wc(rgb('#5b8444')), 8, 3, 0.45);
    f.tree(-hu * 0.58, hv * 0.52, 0.46, 0.22, false, Y0);
    if (!boarded) emitFrontageProp(f, hu * 0.38, hv * 0.64, Y0, 'rack', yakisugi);
  });
  // moss roof garden beside the skylight
  groundRect(f, 0.05, skV0, scU - 0.04, skV1, wc(rgb('#76924c')), 1, roofTop + 0.001);
  for (let i = 0; i < 3; i++) groundRect(f, 0.09 + i * 0.06, skV0 + 0.04 + i * 0.05, 0.12 + i * 0.06, skV0 + 0.07 + i * 0.05, wc(rgb('#d8d0bc')), 3, roofTop + 0.001);
  stepStones(f, hu * 0.36, v1 + 0.09, hu * 0.36, hv - 0.04, 4, wc(rgb('#8c8a82')), 0.03);
}

/** 14. Nordic Black-Clad Glass Cabin: lifted charcoal standing-seam gable shell with recessed glowing birch-and-glass atrium. */
export function buildNordicBlackGlassCabin(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 677);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#547e44')), 0);
  const blackClad = wc(rgb('#465060')); // lifted >= #464e58
  const birch = wc(rgb('#d9ba8c'));
  const roofTrim = wc(rgb('#cfd6dc'));
  const glass = dayGlassTint(wc(rgb('#4e7b94')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.68, u1 = hu * 0.68;
  const v0 = -hv * 0.72, v1 = hv * 0.26;
  const wallH = FLOOR_H * 1.24;
  const roofH = Math.min(0.22, (u1 - u0) * 0.4);

  // Main charcoal standing-seam cabin box (recessed slightly behind overhanging gable shell)
  f.rbox(f.b.s, u0, v0, u1, v1 - 0.03, Y0, wallH, blackClad, { top: shade(blackClad, 1.1) });
  // Birch-framed full-height recessed front glass atrium
  f.rbox(f.b.s, u0 + 0.018, v1 - 0.026, u1 - 0.018, v1, Y0, wallH - 0.004, birch);
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + 0.014, Y0 + wallH - 0.018, glass, activeLit > 0 ? 0.6 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1 - 0.03, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.052, sill: birch }, [1, 2, 3]);

  // Crisp Nordic gable roof shell overhanging both sides & front glazed gable
  const rY = Y0 + wallH + 0.005;
  pitchedRoof(f, u0, v0, u1, v1 + 0.02, rY, roofH, blackClad, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.024,
    trim: roofTrim,
    gableWall: birch,
  });
  // Triangular glazed upper gable skylight face in front birch gable (strictly inside triangle)
  const gHalfW = (u1 - u0) * 0.28;
  f.tri(
    f.b.g,
    [-gHalfW, rY + 0.014, v1 + 0.024],
    [gHalfW, rY + 0.014, v1 + 0.024],
    [0, rY + roofH * 0.72, v1 + 0.024],
    glass,
    activeLit > 0 ? 0.58 : 0
  );

  // Slim matte-steel Nordic wood-stove flue pipe rising outside detail()
  f.cyl(f.b.m, u1 - 0.1, rY + 0.02, -hv * 0.28, 0.014, roofH + 0.09, wc(rgb('#5b636d')), 8);

  // Blonde timber front sun-deck & warm entry sconce
  const deckV1 = Math.min(hv - 0.06, v1 + 0.18);
  f.rbox(f.b.s, u0 - 0.02, v1 + 0.006, u1 + 0.02, deckV1, Y0, 0.016, birch, { top: shade(birch, 1.06) });
  porchLantern(f, u1 - 0.06, v1 + 0.02, Y0 + 0.088, activeLit);

  detail(f, () => {
    // Vertical glass mullions + Nordic spruce forest framing
    for (const mu of [-(u1 - u0) * 0.16, (u1 - u0) * 0.16]) {
      f.box(f.b.m, mu, Y0 + 0.014, v1 + 0.008, 0.008, wallH - 0.032, 0.008, blackClad);
    }
    f.tree(-hu * 0.66, hv * 0.56, 0.64, 0.18, true, Y0);
    f.tree(hu * 0.66, hv * 0.52, 0.56, 0.32, true, Y0);
    if (!boarded) bench(f, -hu * 0.22, (v1 + deckV1) * 0.5, true, Y0 + 0.018);
  });
  // gravel walk and meadow flowers by the deck
  groundPath(f, 0, deckV1, 0, hv - 0.03, 0.08, wc(rgb('#cfc6b0')));
  if (!boarded) for (const [pu, col] of [[-0.32, DAISY], [0.34, MARIGOLD]] as const) flowerPatch(f, pu * hu, hv * 0.72, 0.05, col, LEAF);
}

// ============================================================================
// TOWNHOUSES (10 distinct urban rowhouse & terrace designs)
// ============================================================================

/** 15. Brooklyn Limestone Brownstone: rusticated base, grand projecting stoop, polygonal bay & carved cornice. */
export function buildBrooklynLimestoneBrownstone(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 683);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#beb098')), 0, Y0);
  const stone = wc(pick([rgb('#9b725e'), rgb('#b8a992'), rgb('#866252'), rgb('#cbbca4')], rr(1)));
  const trim = wc(rgb('#e6dcc8'));
  const iron = wc(rgb('#4c5560'));
  const roof = wc(rgb('#8e6a58'));

  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.72, v1 = hv * 0.44;
  // Rusticated brownstone English-basement plinth
  plinth(f, u0, v0, u1, v1, Y0, 0.056, shade(stone, 0.84), 0.008);
  const bodyY = Y0 + 0.06;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, 3, {
    wall: stone,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    blind: [0],
    winH: 0.052,
  }, seed);

  // Projecting 2-storey parlor-and-master polygonal brownstone bay on -u side
  const bayW = Math.min(0.28, (u1 - u0) * 0.44);
  const bayU = u0 + bayW * 0.54;
  const bayD = Math.min(0.085, hv * 0.17);
  bayStack(f, bayU, v1 + 0.002, bodyY + 0.004, 2, FLOOR_H, bayW, bayD, stone, trim, shade(stone, 0.82), activeLit, seed + 11, 0);
  // Remaining front facade windows (top floor full width + right side 2nd floor)
  windowRows(f, 0.02, v0, u1 - 0.02, v1, 0, [bodyY + FLOOR_H + 0.026], seed + 5, { lit: activeLit, winH: 0.052, bays: 1, sill: trim });
  windowRows(f, u0 + 0.02, v0, u1 - 0.02, v1, 0, [bodyY + FLOOR_H * 2 + 0.026], seed + 9, { lit: activeLit, winH: 0.05, sill: trim });

  // Heavy bracketed Italianate brownstone roof cornice + parapet + stair bulkhead
  cornice(f, u0, v0, u1, v1, topY + 0.004, shade(stone, 0.82), 0.024, 0.024);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.032, 0.022, 0.018, trim);
  f.rbox(f.b.s, -hu * 0.24, -hv * 0.36, hu * 0.24, -hv * 0.04, topY + 0.032, 0.058, shade(stone, 0.9), { top: roof });

  // Grand projecting Brooklyn front stoop on +u side descending cleanly to sidewalk
  const stoopU = hu * 0.36;
  const stV1 = Math.min(hv - 0.05, v1 + 0.19);
  f.rbox(f.b.s, stoopU - 0.08, v1 + 0.008, stoopU + 0.08, v1 + 0.09, Y0, 0.06, shade(stone, 0.92));
  f.rbox(f.b.s, stoopU - 0.08, v1 + 0.094, stoopU + 0.08, stV1, Y0, 0.032, shade(stone, 0.88));
  frontDoor(f, stoopU, v1, bodyY + 0.004, 0.058, 0.078, wc(rgb('#644636')));
  porchLantern(f, stoopU + 0.064, v1 + 0.02, bodyY + 0.074, activeLit);

  detail(f, () => {
    // Wrought-iron stoop balustrades, front areaway fence & vintage streetlamp
    f.rbox(f.b.m, stoopU - 0.082, v1 + 0.012, stoopU - 0.072, stV1, Y0 + 0.062, 0.024, iron);
    f.rbox(f.b.m, stoopU + 0.072, v1 + 0.012, stoopU + 0.082, stV1, Y0 + 0.062, 0.024, iron);
    fence(f, u0, v1 + 0.12, stoopU - 0.1, hv - 0.04, 0.038, iron, 0, Y0);
    if (!boarded) lampPost(f, u0 + 0.08, hv - 0.06, Y0, 0.088, activeLit > 0);
  });
  // roof garden on the brownstone: timber deck, herb boxes, flower tubs
  {
    const ry = topY + 0.029;
    groundRect(f, u0 + 0.05, hv * 0.02, u1 - 0.05, v1 - 0.05, wc(DECK_WOOD), 1, ry);
    cropBed(f, u0 + 0.08, hv * 0.08, u0 + 0.3, v1 - 0.09, wc(BED_SOIL), LEAF, 3, ry + 0.004);
    if (!boarded) for (const [pu, col] of [[0.3, ROSE], [0.55, DAISY]] as const) flowerPatch(f, pu * hu, v1 - 0.12, 0.05, col, BOX_HEDGE, ry + 0.004);
  }
}

/** 16. San Francisco Painted Victorian Row: twin contrasting pastel rowhouses with dual stacked bay windows & tall cornices. */
export function buildSfPaintedVictorianRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 691);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c6b8a0')), 0, Y0);
  const colA = wc(pick([rgb('#c4d8e2'), rgb('#e6c2b0'), rgb('#c8d8b8')], rr(1)));
  const colB = wc(pick([rgb('#e4d49c'), rgb('#d6bed8'), rgb('#b8d4c8')], rr(2)));
  const trim = wc(rgb('#f6f2e8'));
  const roof = wc(rgb('#806456'));
  const iron = wc(rgb('#485058'));

  const v0 = -hv * 0.72, v1 = hv * 0.44;
  const gap = 0.008;
  const twins: Array<[number, number, RGB, number]> = [
    [-hu * 0.88, -gap * 0.5, colA, seed + 13],
    [gap * 0.5, hu * 0.88, colB, seed + 47],
  ];

  for (const [idx, [tu0, tu1, wall, tSeed]] of twins.entries()) {
    const fl = idx === 0 ? 3 : 3;
    const baseH = 0.044;
    plinth(f, tu0, v0, tu1, v1, Y0, baseH, wc(rgb('#8c867c')), 0.002);
    const bodyY = Y0 + baseH + 0.004;
    const topY = windowedBlock(f, tu0, v0, tu1, v1, bodyY, fl, {
      wall,
      trim,
      roof,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
      entrance: false,
      blind: [0],
      winH: 0.05,
    }, tSeed);

    const wSpan = tu1 - tu0;
    const bayW = Math.min(0.22, wSpan * 0.54);
    const bayU = tu0 + wSpan * (idx === 0 ? 0.36 : 0.64);
    const doorU = tu0 + wSpan * (idx === 0 ? 0.78 : 0.22);
    // 2-storey projecting Italianate bay stack
    bayStack(f, bayU, v1 + 0.002, bodyY + FLOOR_H * 0.96, 2, FLOOR_H, bayW, Math.min(0.075, hv * 0.15), wall, trim, shade(wall, 0.82), activeLit, tSeed + 5, 0);
    // Ground-floor window beside door + elevated front stair
    windowRows(f, tu0 + 0.02, v0, tu1 - 0.02, v1, 0, [bodyY + 0.024], tSeed + 3, { lit: activeLit, winH: 0.046, bays: 1, sill: trim });
    const stV1 = Math.min(hv - 0.05, v1 + 0.15);
    f.rbox(f.b.s, doorU - 0.045, v1 + 0.006, doorU + 0.045, stV1, Y0, baseH, trim);
    frontDoor(f, doorU, v1, bodyY + 0.004, 0.042, 0.072, shade(wall, 0.58));

    // Tall ornate false-front Italianate parapet cornice + 3-sided rear/side parapets, glazed skylights & chimneys
    cornice(f, tu0, v0, tu1, v1, topY + 0.004, trim, 0.018, 0.022);
    const pY = topY + 0.03;
    // warm tar-and-gravel roof behind the false front
    groundRect(f, tu0 + 0.018, v0 + 0.018, tu1 - 0.018, v1 - 0.04, wc(rgb(idx === 0 ? '#b89c80' : '#a8907c')), 1, topY + 0.027);
    f.rbox(f.b.s, tu0, v1 - 0.026, tu1, v1, pY, idx === 0 ? 0.036 : 0.028, wall, { top: trim });
    const midU = (tu0 + tu1) * 0.5;
    if (idx === 0) {
      // Italianate triangular pediment crest crowning twin A
      f.gable(f.b.s, midU, pY + 0.038, v1 - 0.013, wSpan * 0.58, 0.02, 0.036, trim, false, 0.002);
    }
    const pH = 0.018;
    const pT = 0.012;
    f.rbox(f.b.s, tu0 + 0.004, v0 + 0.004, tu1 - 0.004, v0 + 0.004 + pT, pY, pH, shade(wall, 0.92), { top: trim });
    f.rbox(f.b.s, tu0 + 0.004, v0 + 0.005 + pT, tu0 + 0.004 + pT, v1 - 0.03, pY, pH, shade(wall, 0.92), { top: trim });
    f.rbox(f.b.s, tu1 - 0.004 - pT, v0 + 0.005 + pT, tu1 - 0.004, v1 - 0.03, pY, pH, shade(wall, 0.92), { top: trim });
    const skW = Math.min(0.11, wSpan * 0.38);
    const skV0 = (v0 + v1) * 0.5 - 0.02, skV1 = (v0 + v1) * 0.5 + 0.1;
    const skGlass = dayGlassTint(wc(rgb('#527c92')), WARM_LIT, activeLit > 0, 0.15);
    f.rbox(f.b.s, midU - skW * 0.5, skV0, midU + skW * 0.5, skV1, topY + 0.004, 0.016, trim);
    f.rbox(f.b.g, midU - skW * 0.42, skV0 + 0.008, midU + skW * 0.42, skV1 - 0.008, topY + 0.021, 0.01, skGlass, { e: activeLit > 0 ? 0.44 : 0 });
    const chU = idx === 0 ? tu0 + wSpan * 0.32 : tu1 - wSpan * 0.32;
    const chV = v0 + 0.075;
    f.box(f.b.s, chU, topY + 0.004, chV, 0.036, 0.068, 0.036, wc(rgb('#9b4d3c')));
    f.box(f.b.s, chU, topY + 0.074, chV, 0.044, 0.01, 0.044, trim);
    porchLantern(f, doorU, v1 + 0.02, bodyY + 0.078, activeLit);
  }

  detail(f, () => {
    // Decorative rooftop vent pipes & iron sidewalk border railing
    fence(f, -hu * 0.84, hv - 0.09, hu * 0.84, hv - 0.04, 0.032, iron, 0.24, Y0);
    emitFrontageProp(f, -hu * 0.62, hv - 0.07, Y0, 'planter', trim);
    emitFrontageProp(f, hu * 0.62, hv - 0.07, Y0, 'planter', trim);
  });
}

/** 17. Parisian Haussmann Corner Terrace: cut-limestone ashlar, continuous iron balconies & zinc-grey mansard roof. */
export function buildParisHaussmannTerrace(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 701);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bca2')), 0, Y0);
  const limestone = wc(pick([rgb('#ebe2cf'), rgb('#e4d9c4'), rgb('#efe7d6')], rr(1)));
  const trim = wc(rgb('#f5efe0'));
  const zinc = wc(rgb('#68849e'));
  const iron = wc(rgb('#4c5560'));

  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.74, v1 = hv * 0.56;
  const floors = lot.level >= 3 ? 4 : 3;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, floors, {
    wall: limestone,
    trim,
    roof: zinc,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.056,
    bayW: 0.13,
  }, seed);

  // Signature continuous Haussmann wrought-iron balconies (2nd floor & top cornice level)
  balconyRow(f, u0 + 0.03, u1 - 0.03, v1 + 0.004, Y0 + FLOOR_H * 1.02, 0.046, trim, iron, true, 0);
  if (floors >= 3) {
    balconyRow(f, u0 + 0.03, u1 - 0.03, v1 + 0.004, Y0 + FLOOR_H * (floors - 1) + 0.012, 0.048, trim, iron, true, 0);
  }

  // Arched Parisian carriageway porte-cochère entrance portal
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.046, Y0 + 0.006, Y0 + FLOOR_H * 0.86, wc(rgb('#3a6258')), 0, 0.009);
  porchLantern(f, 0.068, v1 + 0.018, Y0 + FLOOR_H * 0.76, activeLit);

  // Iconic Parisian zinc mansard roof with dormer windows & terracotta chimney pots
  cornice(f, u0, v0, u1, v1, topY + 0.004, trim, 0.022, 0.02);
  const manTop = mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.028, 0.11, zinc, activeLit, seed);
  // Solid brick chimney stacks rising cleanly above mansard
  f.box(f.b.s, u0 + 0.12, manTop + 0.002, (v0 + v1) * 0.5, 0.036, 0.058, 0.05, limestone);
  f.box(f.b.s, u1 - 0.12, manTop + 0.002, (v0 + v1) * 0.5, 0.036, 0.058, 0.05, limestone);

  detail(f, () => {
    // Terracotta Parisian chimney pots & sidewalk café bollards/lamp
    for (const cu of [u0 + 0.12, u1 - 0.12]) {
      f.cyl(f.b.s, cu, manTop + 0.062, (v0 + v1) * 0.5 - 0.012, 0.008, 0.022, wc(rgb('#b86446')), 6);
      f.cyl(f.b.s, cu, manTop + 0.062, (v0 + v1) * 0.5 + 0.012, 0.008, 0.022, wc(rgb('#b86446')), 6);
    }
    emitFrontageProp(f, -hu * 0.52, hv * 0.74, Y0, 'cafe', iron);
    if (!boarded) lampPost(f, hu * 0.68, hv * 0.78, Y0, 0.092, activeLit > 0);
  });
}

/** 18. Boston Bowfront Brick Rowhouse: deep Back Bay red brick with curved cylindrical bowfront & slate mansard. */
export function buildBostonBowfrontBrick(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 709);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bca68e')), 0, Y0);
  const brick = wc(pick([rgb('#9e4c3c'), rgb('#a85442'), rgb('#8e4234')], rr(1)));
  const limestone = wc(rgb('#e4dcc8'));
  const slate = wc(rgb('#665a6c'));
  const glass = dayGlassTint(wc(rgb('#4c6b7e')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.74, v1 = hv * 0.4;
  plinth(f, u0, v0, u1, v1, Y0, 0.044, wc(rgb('#8c857b')), 0.006);
  const bodyY = Y0 + 0.048;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, 3, {
    wall: brick,
    trim: limestone,
    roof: slate,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    blind: [0],
    winH: 0.05,
  }, seed);

  // Signature curved cylindrical Back Bay brick bowfront projecting on -u half of facade
  const bowR = Math.min(0.15, (u1 - u0) * 0.25);
  const bowU = u0 + bowR + 0.02;
  const bowV = v1 - 0.02;
  const bowH = topY - bodyY - 0.004;
  f.cyl(f.b.s, bowU, bodyY + 0.002, bowV, bowR, bowH, brick, 12, bowR, slate);
  // Limestone band rings & curved glazed window bands on bowfront
  for (let fl = 0; fl < 3; fl++) {
    const wy = bodyY + fl * FLOOR_H + 0.026;
    const isLit = activeLit > 0 && hash01(seed + fl * 17, 11, 565) < activeLit * 0.78;
    // Front curved glazing panels along bowfront arc
    for (const ang of [Math.PI * 0.34, Math.PI * 0.5, Math.PI * 0.66]) {
      const nu = Math.cos(ang), nv = Math.sin(ang);
      const cu = bowU + nu * (bowR + 0.003);
      const cv = bowV + nv * (bowR + 0.003);
      f.face(f.b.g, cu, cv, nu, nv, -0.026, 0.026, wy, wy + 0.048, isLit ? glass : wc(rgb('#4a6274')), isLit ? 0.56 : 0, 0.002);
    }
    f.cyl(f.b.s, bowU, wy - 0.006, bowV, bowR + 0.006, 0.006, limestone, 12);
  }

  // Right-side (+u) recessed brownstone steps, fanlight door & upper windows
  const doorU = hu * 0.44;
  windowRows(f, 0.06, v0, u1 - 0.02, v1, 0, rowYs(bodyY + FLOOR_H, 2), seed + 13, { lit: activeLit, winH: 0.05, bays: 1, sill: limestone });
  f.rbox(f.b.s, doorU - 0.068, v1 + 0.006, doorU + 0.068, Math.min(hv - 0.05, v1 + 0.14), Y0, 0.044, limestone);
  frontDoor(f, doorU, v1, bodyY + 0.004, 0.052, 0.074, wc(rgb('#3a5e50')));
  porchLantern(f, doorU + 0.058, v1 + 0.02, bodyY + 0.072, activeLit);

  // Slate mansard roof + brick end chimney
  cornice(f, u0, v0, u1, v1, topY + 0.004, limestone, 0.018, 0.018);
  const manTop = mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.026, 0.095, slate, activeLit, seed + 3);
  f.box(f.b.s, u1 - 0.09, manTop + 0.002, (v0 + v1) * 0.5, 0.04, 0.055, 0.04, brick);

  detail(f, () => {
    fence(f, u0, v1 + bowR + 0.01, doorU - 0.09, hv - 0.04, 0.036, wc(rgb('#485058')), 0, Y0);
    if (!boarded) lampPost(f, -hu * 0.68, hv - 0.06, Y0, 0.088, activeLit > 0);
  });
}

/** 19. Bruges Stepped-Brick Guild Row: twin narrow medieval Flemish brick houses with dramatic twin crow-stepped gables. */
export function buildBrugesSteppedGuildRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 719);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b09c82')), 0, Y0);
  const brickA = wc(pick([rgb('#a6523b'), rgb('#b87446'), rgb('#964636')], rr(1)));
  const brickB = wc(pick([rgb('#d4b884'), rgb('#c88b5a'), rgb('#b45c44')], rr(2)));
  const coping = wc(rgb('#ece3cf'));
  const roofA = wc(rgb('#a84d38'));
  const roofB = wc(rgb('#4e7666'));

  const v0 = -hv * 0.72, v1 = hv * 0.52;
  const gap = 0.008;
  const twins: Array<[number, number, RGB, RGB, number, number]> = [
    [-hu * 0.88, -gap * 0.5, brickA, roofA, 3, seed + 7],
    [gap * 0.5, hu * 0.88, brickB, roofB, 2, seed + 29],
  ];

  for (const [idx, [tu0, tu1, wall, rCol, fl, tSeed]] of twins.entries()) {
    const topY = windowedBlock(f, tu0, v0, tu1, v1, Y0, fl, {
      wall,
      trim: coping,
      roof: rCol,
      lit: activeLit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
      winH: 0.048,
      bayW: 0.14,
    }, tSeed);

    const gableH = Math.min(0.18, (tu1 - tu0) * 0.48);
    // Steep pitched roof tucked slightly behind stepped gable
    pitchedRoof(f, tu0 + 0.006, v0 + 0.01, tu1 - 0.006, v1 - 0.024, topY + 0.005, gableH, rCol, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.006,
      trim: coping,
      gableWall: wall,
      ridgeCap: false,
    });
    // Iconic Bruges Flemish crow-stepped gable crowning street facade
    steppedGable(f, tu0, tu1, v1, topY + 0.005, gableH, wall, coping, 4);

    // Arched medieval doorway & warm iron lantern
    const midU = (tu0 + tu1) * 0.5;
    archFace(f, f.b.s, midU, v1, 0, 1, 0, 0.032, Y0 + 0.006, Y0 + 0.074, wc(rgb('#644a38')), 0, 0.009);
    if (idx === 0) porchLantern(f, midU + 0.052, v1 + 0.016, Y0 + 0.07, activeLit);
  }

  detail(f, () => {
    // Cobblestone planters & wrought-iron guild sign bracket
    emitFrontageProp(f, -hu * 0.56, hv * 0.72, Y0, 'planter', coping);
    emitFrontageProp(f, hu * 0.56, hv * 0.72, Y0, 'planter', coping);
    if (!boarded) bench(f, 0, hv * 0.76, true, Y0);
  });
}

/** 20. Lisbon Azulejo Tile Rowhouse: glazed cobalt/turquoise/ochre ceramic tile facade, limestone quoins & red roof. */
export function buildLisbonAzulejoRowhouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 727);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cbc4b6')), 0, Y0);
  const azulejo = wc(pick([rgb('#6a9ec4'), rgb('#5aa6a6'), rgb('#e4c06c'), rgb('#d68472')], rr(1)));
  const limestone = wc(rgb('#f2ece0'));
  const tileRoof = wc(rgb('#be5c3c'));
  const iron = wc(rgb('#464e58'));

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.72, v1 = hv * 0.5;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: azulejo,
    trim: limestone,
    roof: tileRoof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.056,
    bayW: 0.14,
  }, seed);

  // Decorative white limestone corner pilasters & horizontal tile frieze bands
  const bodyH = topY - Y0 - 0.008;
  f.rbox(f.b.s, u0 - 0.008, v1 - 0.02, u0 + 0.026, v1 + 0.008, Y0 + 0.032, bodyH - 0.032, limestone);
  f.rbox(f.b.s, u1 - 0.026, v1 - 0.02, u1 + 0.008, v1 + 0.008, Y0 + 0.032, bodyH - 0.032, limestone);

  // Wrought-iron Lisbon Juliet balconies on 2nd & 3rd floors
  balconyRow(f, u0 + 0.06, u1 - 0.06, v1 + 0.004, Y0 + FLOOR_H * 1.02, 0.038, limestone, iron, true, 0);
  balconyRow(f, u0 + 0.06, u1 - 0.06, v1 + 0.004, Y0 + FLOOR_H * 2.02, 0.038, limestone, iron, true, 0);

  // Steep Lisbon red terracotta hipped roof with traditional eaves & dormers
  const roofH = Math.min(0.14, (v1 - v0) * 0.3);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.005, roofH, tileRoof, {
    kind: 'hip',
    overhang: 0.022,
    trim: limestone,
    dormers: 2,
    lit: activeLit,
    seed,
  });

  // Arched limestone street portal & warm lantern
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.036, Y0 + 0.006, Y0 + 0.082, wc(rgb('#3a5c4e')), 0, 0.009);
  porchLantern(f, 0.056, v1 + 0.018, Y0 + 0.078, activeLit);

  detail(f, () => {
    // Terracotta ceramic planters & tiled café table along cobblestone sidewalk
    emitFrontageProp(f, -hu * 0.56, hv * 0.72, Y0, 'planter', tileRoof);
    emitFrontageProp(f, hu * 0.56, hv * 0.72, Y0, 'cafe', limestone);
    if (!boarded) lampPost(f, -hu * 0.72, hv * 0.78, Y0, 0.088, activeLit > 0);
  });
}

/** 21. Copenhagen Pastel Canal Row: twin cheerful Nyhavn saffron & dusty-rose townhomes with steep red-tile roofs. */
export function buildCopenhagenPastelCanal(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 733);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bcae94')), 0, Y0);
  const colA = wc(pick([rgb('#e4b856'), rgb('#d67862'), rgb('#6e9cb2')], rr(1)));
  const colB = wc(pick([rgb('#c96858'), rgb('#7ca48e'), rgb('#e2c878')], rr(2)));
  const white = wc(rgb('#f4f2ec'));
  const roofCol = wc(rgb('#b0523a'));
  const granite = wc(rgb('#787a7e'));

  const v0 = -hv * 0.72, v1 = hv * 0.5;
  const gap = 0.008;
  const twins: Array<[number, number, RGB, number, number]> = [
    [-hu * 0.88, -gap * 0.5, colA, 3, seed + 11],
    [gap * 0.5, hu * 0.88, colB, 2, seed + 37],
  ];

  for (const [idx, [tu0, tu1, wall, fl, tSeed]] of twins.entries()) {
    plinth(f, tu0, v0, tu1, v1, Y0, 0.032, granite, 0.002);
    const bodyY = Y0 + 0.036;
    const topY = windowedBlock(f, tu0, v0, tu1, v1, bodyY, fl, {
      wall,
      trim: white,
      roof: roofCol,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
      entrance: false,
      winH: 0.052,
      bayW: 0.14,
    }, tSeed);

    const roofH = Math.min(0.14, (v1 - v0) * 0.34);
    pitchedRoof(f, tu0, v0, tu1, v1, topY + 0.005, roofH, roofCol, {
      kind: 'gable',
      ridgeU: true,
      overhang: 0.014,
      trim: white,
      gableWall: wall,
      dormers: 1,
      lit: activeLit,
      seed: tSeed,
    });

    // Raised granite entry steps & painted Nordic door
    const midU = (tu0 + tu1) * 0.5;
    f.rbox(f.b.s, midU - 0.048, v1 + 0.006, midU + 0.048, v1 + 0.08, Y0, 0.032, granite);
    frontDoor(f, midU, v1, bodyY + 0.004, 0.046, 0.072, wc(rgb('#3e6056')));
    if (idx === 0) porchLantern(f, midU + 0.048, v1 + 0.018, bodyY + 0.07, activeLit);
  }

  detail(f, () => {
    // Copenhagen sidewalk bikes & café tables
    emitFrontageProp(f, -hu * 0.52, hv * 0.74, Y0, 'rack', granite);
    emitFrontageProp(f, hu * 0.52, hv * 0.74, Y0, 'cafe', white);
    if (!boarded) lampPost(f, 0, hv * 0.8, Y0, 0.088, activeLit > 0);
  });
}

/** 22. Dublin Brick Fanlight Terrace: Georgian red brick, vibrant jewel-toned door crowned by semicircular fanlight arch. */
export function buildDublinBrickFanlight(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 739);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bfb098')), 0, Y0);
  const brick = wc(pick([rgb('#a44e3c'), rgb('#924436'), rgb('#b25a44')], rr(1)));
  const granite = wc(rgb('#d8d3c8'));
  const doorCol = wc(pick([rgb('#265a8c'), rgb('#286e4c'), rgb('#a82e34'), rgb('#c9942a')], rr(2)));
  const iron = wc(rgb('#4c5560'));
  const roof = wc(rgb('#5c7a8e'));

  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.72, v1 = hv * 0.46;
  plinth(f, u0, v0, u1, v1, Y0, 0.038, shade(granite, 0.86), 0.006);
  const bodyY = Y0 + 0.042;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, 3, {
    wall: brick,
    trim: granite,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.052,
    bayW: 0.14,
  }, seed);

  // Concealed Georgian parapet behind limestone cornice + twin brick end chimneys
  cornice(f, u0, v0, u1, v1, topY + 0.004, granite, 0.018, 0.018);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.026, 0.026, 0.018, brick);
  pitchedRoof(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, topY + 0.028, 0.072, roof, { kind: 'hip', overhang: 0.006, trim: granite });
  f.box(f.b.s, u0 + 0.09, topY + 0.03, (v0 + v1) * 0.5, 0.04, 0.09, 0.04, brick);
  f.box(f.b.s, u1 - 0.09, topY + 0.03, (v0 + v1) * 0.5, 0.04, 0.09, 0.04, brick);

  // Iconic Dublin Georgian door surround: fluted granite pilasters, vibrant door & glowing fanlight arch
  const doorU = hu * 0.24;
  f.rbox(f.b.s, doorU - 0.056, v1 + 0.008, doorU + 0.056, v1 + 0.12, Y0, 0.036, granite);
  f.rbox(f.b.s, doorU - 0.042, v1 + 0.007, doorU - 0.03, v1 + 0.015, bodyY + 0.002, 0.082, granite);
  f.rbox(f.b.s, doorU + 0.03, v1 + 0.007, doorU + 0.042, v1 + 0.015, bodyY + 0.002, 0.082, granite);
  frontDoor(f, doorU, v1, bodyY + 0.002, 0.054, 0.068, doorCol);
  const fanGlass = dayGlassTint(wc(rgb('#789cb0')), WARM_LIT, activeLit > 0, 0.15);
  archFace(f, f.b.g, doorU, v1, 0, 1, 0, 0.032, bodyY + 0.07, bodyY + 0.096, fanGlass, activeLit > 0 ? 0.62 : 0, 0.008);
  porchLantern(f, doorU - 0.06, v1 + 0.018, bodyY + 0.074, activeLit);

  detail(f, () => {
    // Georgian iron basement railing & brass-style streetlamp
    fence(f, u0, v1 + 0.14, doorU - 0.08, hv - 0.04, 0.038, iron, 0, Y0);
    if (!boarded) lampPost(f, -hu * 0.68, hv - 0.06, Y0, 0.09, activeLit > 0);
  });
}

/** 23. Tokyo Narrow Pencil-Lot Townhome: architectural concrete & cedar 3.5-storey infill with tucked carport & sky deck. */
export function buildTokyoPencilTownhome(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 743);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c0b8a4')), 0, Y0);
  const concrete = wc(rgb('#d2d4d6'));
  const cedar = wc(rgb('#b48252'));
  const steel = wc(rgb('#4a525c'));
  const glass = dayGlassTint(wc(rgb('#54829a')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.74, v1 = hv * 0.48;
  // Ground-floor recessed carport niche on -u side + vertical concrete entry core on +u
  const gH = FLOOR_H * 1.05;
  f.rbox(f.b.s, u0, v0, u1, v0 + (v1 - v0) * 0.56, Y0, gH, shade(concrete, 0.92));
  f.rbox(f.b.s, hu * 0.12, v0 + (v1 - v0) * 0.56 + 0.004, u1, v1, Y0, gH, cedar);
  f.box(f.b.m, u0 + 0.024, Y0, v1 - 0.024, 0.022, gH, 0.022, steel);
  frontDoor(f, hu * 0.42, v1, Y0 + 0.004, 0.052, 0.074, steel);

  // Upper 3-storey cantilevered architectural concrete & cedar box rising cleanly above carport
  const y2 = Y0 + gH + 0.004;
  const topY = windowedBlock(f, u0, v0, u1, v1, y2, 3, {
    wall: concrete,
    trim: steel,
    roof: wc(rgb('#aeb4ba')),
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    blind: [0],
    winH: 0.054,
  }, seed);

  // Staggered cantilevered glass-balcony micro-boxes & cedar soffits on street facade
  const wSpan = u1 - u0;
  f.face(f.b.g, 0, v1, 0, 1, -wSpan * 0.38, wSpan * 0.38, y2 + 0.018, y2 + FLOOR_H * 0.84, glass, activeLit > 0 ? 0.54 : 0, 0.004);
  balconyRow(f, u0 + 0.02, hu * 0.18, v1 + 0.004, y2 + FLOOR_H * 1.02, 0.052, concrete, glass, false, 0);
  f.face(f.b.g, -wSpan * 0.16, v1, 0, 1, -wSpan * 0.22, wSpan * 0.22, y2 + FLOOR_H * 1.24, y2 + FLOOR_H * 1.88, glass, activeLit > 0 ? 0.58 : 0, 0.004);
  balconyRow(f, -hu * 0.18, u1 - 0.02, v1 + 0.004, y2 + FLOOR_H * 2.02, 0.052, cedar, glass, false, 0);
  f.face(f.b.g, wSpan * 0.16, v1, 0, 1, -wSpan * 0.22, wSpan * 0.22, y2 + FLOOR_H * 2.24, y2 + FLOOR_H * 2.88, glass, activeLit > 0 ? 0.52 : 0, 0.004);

  // Rooftop cedar sky-terrace + penthouse stair cube
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.028, 0.016, concrete);
  f.rbox(f.b.s, u0 + 0.05, v0 + 0.05, hu * 0.18, v0 + (v1 - v0) * 0.45, topY + 0.006, 0.068, cedar, { top: steel });
  porchLantern(f, hu * 0.24, v1 + 0.018, Y0 + 0.074, activeLit);

  detail(f, () => {
    // Compact car parked inside ground-floor Tokyo carport + bike rack + rooftop deck
    if (!boarded) {
      car(f, -hu * 0.28, v1 - 0.04, false, wc(rgb('#e4e6ea')), Y0);
      emitFrontageProp(f, hu * 0.44, hv * 0.74, Y0, 'rack', steel);
    }
    roofDeck(f, u0 + 0.04, v0 + (v1 - v0) * 0.48, u1 - 0.04, v1 - 0.04, topY + 0.006, seed, { lit: activeLit, boarded });
  });
}

/** 24. Amsterdam Brick-and-Glass Canal Row: slender Dutch brick piers framing double-height glazing & zinc penthouse. */
export function buildAmsterdamBrickGlassRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 751);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b4a086')), 0, Y0);
  const brick = wc(pick([rgb('#8c4c3c'), rgb('#7c463a'), rgb('#9e5842')], rr(1)));
  const zinc = wc(rgb('#5a848a'));
  const trim = wc(rgb('#e6e2d8'));
  const glass = dayGlassTint(wc(rgb('#4d7a94')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.72, v1 = hv * 0.52;
  const bodyH = FLOOR_H * 3.15;

  // Main brick canal shell with recessed double-height street glazing
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, bodyH, brick, { top: zinc });
  windowsAround(f, u0, v0, u1, v1, rowYs(Y0, 3), seed, { lit: activeLit, winH: 0.054, sill: trim }, [1, 2, 3]);
  // Double-height street glass curtain wall inset between brick piers
  const gSpan = (u1 - u0) * 0.4;
  f.face(f.b.g, 0, v1, 0, 1, -gSpan, gSpan, Y0 + 0.02, Y0 + FLOOR_H * 1.9, glass, activeLit > 0 ? 0.54 : 0, 0.004);
  f.face(f.b.g, 0, v1, 0, 1, -gSpan, gSpan, Y0 + FLOOR_H * 2.1, Y0 + bodyH - 0.022, glass, activeLit > 0 ? 0.6 : 0, 0.004);
  // Crisp brick vertical piers & steel spandrel beam proud of glass
  for (const pu of [u0 + 0.04, 0, u1 - 0.04]) {
    f.box(f.b.s, pu, Y0 + 0.004, v1 + 0.01, 0.036, bodyH - 0.008, 0.016, brick);
  }
  f.rbox(f.b.m, u0 + 0.02, v1 + 0.005, u1 - 0.02, v1 + 0.016, Y0 + FLOOR_H * 1.94, 0.016, zinc);

  // Recessed modern zinc-clad pitched penthouse crown echoing classic canal gables
  const pentY = Y0 + bodyH + 0.005;
  const pu0 = u0 + 0.06, pu1 = u1 - 0.06, pv0 = v0 + 0.08, pv1 = v1 - 0.08;
  f.rbox(f.b.s, pu0, pv0, pu1, pv1, pentY, FLOOR_H * 0.9, zinc, { top: shade(zinc, 1.1) });
  f.face(f.b.g, 0, pv1, 0, 1, -(pu1 - pu0) * 0.36, (pu1 - pu0) * 0.36, pentY + 0.014, pentY + FLOOR_H * 0.78, glass, activeLit > 0 ? 0.56 : 0, 0.004);
  pitchedRoof(f, pu0, pv0, pu1, pv1, pentY + FLOOR_H * 0.9 + 0.005, 0.09, zinc, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.014,
    trim,
    gableWall: zinc,
  });

  // Canal-front warm entry lantern
  porchLantern(f, u0 + 0.04, v1 + 0.024, Y0 + 0.078, activeLit);

  detail(f, () => {
    // Dutch canal bike rack, planters & steel coping
    emitFrontageProp(f, -hu * 0.44, hv * 0.74, Y0, 'rack', zinc);
    emitFrontageProp(f, hu * 0.48, hv * 0.74, Y0, 'planter', brick);
    if (!boarded) lampPost(f, hu * 0.72, hv * 0.78, Y0, 0.09, activeLit > 0);
  });
}

// ============================================================================
// VILLAS (8 grand estates & signature residences)
// ============================================================================

/** 25. Palladian Pedimented Stone Villa: Renaissance limestone piano-nobile, 4-column temple portico & central cupola dome. */
export function buildPalladianPedimentedVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 757);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b964c')), 0);
  const stone = wc(pick([rgb('#ece3d0'), rgb('#e4d8c0'), rgb('#f0e9da')], rr(1)));
  const trim = wc(rgb('#f6f2e8'));
  const tile = wc(rgb('#bc6442'));
  const copper = wc(rgb('#6b9c8c'));

  // Formal gravel approach drive
  pad(f, -hu * 0.28, hv * 0.24, hu * 0.28, hv - 0.03, wc(rgb('#d6cbb4')), Y0, 0.006);

  // Rusticated piano-nobile base plinth + symmetrical Palladian square block
  const u0 = -hu * 0.76, u1 = hu * 0.76;
  const v0 = -hv * 0.72, v1 = hv * 0.2;
  plinth(f, u0, v0, u1, v1, Y0, 0.048, shade(stone, 0.88), 0.01);
  const bodyY = Y0 + 0.052;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, 2, {
    wall: stone,
    trim,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.052,
  }, seed);

  // Grand classical 4-column temple portico with triangular pediment projecting cleanly on +v
  const portDepth = Math.min(0.14, hv * 0.28);
  const portW = Math.min(0.36, (u1 - u0) * 0.5);
  portico(f, -portW * 0.5, portW * 0.5, v1 + portDepth, portDepth, Y0 + 0.004, FLOOR_H * 1.72, 4, trim, true, tile);

  // Terracotta hipped roof crowned by central Palladian drum & copper saucer dome
  const roofH = Math.min(0.12, (v1 - v0) * 0.28);
  const roofTop = pitchedRoof(f, u0, v0, u1, v1, topY + 0.005, roofH, tile, {
    kind: 'hip',
    overhang: 0.022,
    trim,
    ridgeCap: false,
  });
  const drumR = Math.min(0.12, hu * 0.22);
  const drumY = roofTop - 0.018;
  f.cyl(f.b.s, 0, drumY, (v0 + v1) * 0.5, drumR, 0.056, trim, 12);
  f.dome(f.b.s, 0, drumY + 0.058, (v0 + v1) * 0.5, drumR * 0.96, copper, 12, 4, 0.78);
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, drumY + 0.058 + drumR * 0.74, (v0 + v1) * 0.5, 0.014, 0.026, PORCH_GLOW, 6, 0.01, undefined, 2.85);
  } else {
    f.cyl(f.b.m, 0, drumY + 0.058 + drumR * 0.74, (v0 + v1) * 0.5, 0.014, 0.026, wc(rgb('#4c545e')), 6, 0.01);
  }
  porchLantern(f, portW * 0.32, v1 + portDepth + 0.008, bodyY + 0.068, activeLit);

  detail(f, () => {
    // Symmetrical Italian cypresses & formal boxwood parterres flanking approach
    for (const sgn of [-1, 1]) {
      f.rbox(f.b.s, sgn * hu * 0.38 - 0.05, hv * 0.44, sgn * hu * 0.38 + 0.05, hv * 0.72, Y0, 0.022, wc(rgb('#4b823c')));
      f.tree(sgn * hu * 0.66, hv * 0.58, 0.6, 0.2, true, Y0);
    }
    if (!boarded) {
      lampPost(f, -hu * 0.34, hv * 0.8, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.34, hv * 0.8, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 26. Andalusian Whitewashed Hacienda: U-shaped white stucco estate, central fountain courtyard, arcade & mirador tower. */
export function buildAndalusianHaciendaVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 761);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8c4a6')), 0, Y0);
  const stucco = wc(rgb('#f4efe4'));
  const tile = wc(rgb('#c4623e'));
  const wood = wc(rgb('#6b4428'));
  const trim = wc(rgb('#e6d9c2'));

  // Main rear 2-storey whitewashed stucco wing
  const u0 = -hu * 0.82, u1 = hu * 0.82;
  const v0 = -hv * 0.76, v1 = -hv * 0.06;
  const mainTop = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stucco,
    trim,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.048,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, mainTop + 0.005, Math.min(0.11, (v1 - v0) * 0.3), tile, {
    kind: 'hip',
    overhang: 0.02,
    trim: wood,
  });

  // Ground-floor arched veranda arcade facing central tiled courtyard
  const arcDepth = Math.min(0.085, hv * 0.17);
  arcadeFront(f, u0 + 0.08, u1 - 0.08, v1 + 0.004, Y0, FLOOR_H * 0.9, arcDepth, 4, stucco, tile);

  // Twin flanking 1-storey U-wings framing front courtyard
  const wingW = Math.min(0.22, hu * 0.38);
  const wv0 = v1 + 0.008, wv1 = hv * 0.58;
  for (const [wu0, wu1, wSeed] of [
    [u0, u0 + wingW, seed + 17],
    [u1 - wingW, u1, seed + 41],
  ] as const) {
    const wTop = windowedBlock(f, wu0, wv0, wu1, wv1, Y0, 1, {
      wall: stucco,
      trim,
      roof: tile,
      lit: activeLit,
      boarded,
      parapet: false,
      cornice: false,
      clutter: false,
      entrance: false,
      winH: 0.044,
    }, wSeed);
    pitchedRoof(f, wu0, wv0, wu1, wv1, wTop + 0.005, 0.068, tile, {
      kind: 'gable',
      ridgeU: false,
      overhang: 0.016,
      trim: wood,
      gableWall: stucco,
    });
  }

  // Signature corner Spanish mirador belvedere tower on +u rear corner
  const tw = Math.min(0.18, hu * 0.34);
  const tu0 = u1 - tw - 0.02, tu1 = u1 - 0.02;
  const tv0 = v0 + 0.02, tv1 = v0 + tw + 0.02;
  const twY = mainTop + 0.008;
  f.rbox(f.b.s, tu0, tv0, tu1, tv1, twY, FLOOR_H * 1.18, stucco, { top: tile });
  const towerGlass = dayGlassTint(wc(rgb('#4d7082')), WARM_LIT, activeLit > 0, 0.15);
  archFace(f, f.b.g, (tu0 + tu1) * 0.5, tv1, 0, 1, 0, tw * 0.24, twY + 0.028, twY + FLOOR_H * 0.96, towerGlass, activeLit > 0 ? 0.58 : 0, 0.004);
  pitchedRoof(f, tu0, tv0, tu1, tv1, twY + FLOOR_H * 1.18 + 0.005, 0.072, tile, { kind: 'hip', overhang: 0.018, trim: wood });

  // Central Andalusian courtyard fountain & warm entry lantern
  fountain(f, 0, hv * 0.32, Math.min(0.08, hu * 0.14), Y0 + 0.002, activeLit > 0, true);
  porchLantern(f, 0, v1 + arcDepth + 0.014, Y0 + FLOOR_H * 0.84, activeLit);

  detail(f, () => {
    // Low whitewashed courtyard entry wall + terracotta citrus planters + olive/cypress trees
    f.rbox(f.b.s, u0 + wingW + 0.01, hv * 0.66, -0.07, hv * 0.72, Y0, 0.044, stucco, { top: tile });
    f.rbox(f.b.s, 0.07, hv * 0.66, u1 - wingW - 0.01, hv * 0.72, Y0, 0.044, stucco, { top: tile });
    emitFrontageProp(f, -hu * 0.22, hv * 0.54, Y0, 'planter', tile);
    emitFrontageProp(f, hu * 0.22, hv * 0.54, Y0, 'planter', tile);
    f.tree(-hu * 0.68, hv * 0.72, 0.48, 0.28, false, Y0);
    f.tree(hu * 0.68, hv * 0.72, 0.48, 0.16, true, Y0);
  });
}

/** 27. Kyoto Tea-Garden Estate: layered Sukiya timber pavilions, charcoal slate roofs, engawa deck & glowing koi pond. */
export function buildKyotoTeaGardenEstate(lot: Lot): void {
  const { f, hu, hv, activeLit, wc, seed } = mkCtx(lot, 769);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5b8844')), 0);
  const plaster = wc(rgb('#eee6d6'));
  const cedar = wc(rgb('#785234'));
  const roof = wc(rgb('#56687c')); // lifted charcoal slate >= #464e58
  const trim = wc(rgb('#d6ccb6'));
  const glass = dayGlassTint(wc(rgb('#6e868c')), WARM_LIT, activeLit > 0, 0.15);

  // Main 2-storey rear timber residence with layered sweeping roofs
  const u0 = -hu * 0.78, u1 = hu * 0.26;
  const v0 = -hv * 0.74, v1 = hv * 0.06;
  const h1 = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, plaster, { top: roof });
  f.face(f.b.g, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + 0.016, Y0 + h1 - 0.016, glass, activeLit > 0 ? 0.56 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.022], seed, { lit: activeLit, winH: 0.046, sill: cedar }, [1, 2, 3]);
  // Lower wide eaves collar between 1st & 2nd floor
  f.rbox(f.b.s, u0 - 0.036, v0 - 0.03, u1 + 0.036, v1 + 0.036, Y0 + h1 + 0.004, 0.016, roof, { top: shade(roof, 1.1) });

  // Upper recessed 2nd-floor Kyoto belvedere storey
  const u20 = u0 + 0.06, u21 = u1 - 0.06, v20 = v0 + 0.06, v21 = v1 - 0.06;
  const y2 = Y0 + h1 + 0.024;
  f.rbox(f.b.s, u20, v20, u21, v21, y2, FLOOR_H * 0.96, plaster, { top: roof });
  windowsAround(f, u20, v20, u21, v21, [y2 + 0.02], seed + 13, { lit: activeLit, winH: 0.044, sill: cedar }, [0, 1, 2, 3]);
  pitchedRoof(f, u20, v20, u21, v21, y2 + FLOOR_H * 0.96 + 0.005, 0.11, roof, {
    kind: 'hip',
    overhang: 0.034,
    trim,
  });

  // Projecting +u tea-house pavilion extending over glowing koi pond
  const tu0 = u1 + 0.02, tu1 = hu * 0.82;
  const tv0 = -hv * 0.42, tv1 = hv * 0.24;
  f.rbox(f.b.s, tu0, tv0, tu1, tv1, Y0 + 0.018, FLOOR_H * 0.96, cedar, { top: roof });
  f.face(f.b.g, (tu0 + tu1) * 0.5, tv1, 0, 1, -(tu1 - tu0) * 0.36, (tu1 - tu0) * 0.36, Y0 + 0.032, Y0 + FLOOR_H * 0.92, glass, activeLit > 0 ? 0.6 : 0, 0.004);
  pitchedRoof(f, tu0, tv0, tu1, tv1, Y0 + 0.018 + FLOOR_H * 0.96 + 0.005, 0.085, roof, {
    kind: 'hip',
    overhang: 0.026,
    trim,
  });

  // Engawa wooden veranda + tranquil glowing koi pond (3.62 aqua)
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.006, u1 - 0.04, v1 + 0.075, Y0, 0.018, cedar);
  waterBasin(f, -hu * 0.16, hv * 0.28, hu * 0.76, hv * 0.74, Y0 + 0.002, wc(rgb('#8c867c')), activeLit);

  // Carved stone garden lantern (toro) glowing warmly beside koi pond
  f.cyl(f.b.s, -hu * 0.26, Y0, hv * 0.44, 0.018, 0.042, wc(rgb('#969086')), 6);
  porchLantern(f, -hu * 0.26, hv * 0.44, Y0 + 0.044, activeLit);
  f.cyl(f.b.s, -hu * 0.26, Y0 + 0.066, hv * 0.44, 0.028, 0.016, wc(rgb('#8c867c')), 6, 0.006);

  detail(f, () => {
    // Stepping stones, bamboo garden fence & maple/pine canopy
    for (let i = 0; i < 3; i++) {
      f.box(f.b.s, -hu * 0.46 + i * 0.04, Y0 + 0.002, hv * 0.34 + i * 0.11, 0.046, 0.008, 0.034, wc(rgb('#9a948a')));
    }
    fence(f, -hu + 0.04, hv * 0.76, hu - 0.04, hv - 0.04, 0.032, cedar, 0.16, Y0);
    f.tree(-hu * 0.64, hv * 0.46, 0.56, 0.38, true, Y0);
    f.dome(f.b.s, hu * 0.62, Y0 + 0.006, -hv * 0.56, 0.052, wc(rgb('#c85a44')), 7, 3, 0.9);
  });
}

/** 28. Hamptons Shingle Gambrel Estate: weathered cedar shingles, sweeping gambrel roof with dormers & white porch. */
export function buildHamptonsShingleGambrel(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 773);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#649646')), 0);
  const shingle = wc(pick([rgb('#9e9588'), rgb('#ada496'), rgb('#8f887d')], rr(1)));
  const white = wc(rgb('#f6f4ee'));
  const roof = wc(rgb('#8c7460'));
  const brick = wc(rgb('#9b4d3e'));

  // Gravel circular-style forecourt pad
  pad(f, -hu * 0.42, hv * 0.42, hu * 0.42, hv - 0.03, wc(rgb('#d8d2c6')), Y0, 0.006);

  // Grand 2-storey cedar-shingle estate body
  const u0 = -hu * 0.78, u1 = hu * 0.78;
  const v0 = -hv * 0.68, v1 = hv * 0.14;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: shingle,
    trim: white,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    cornice: false,
    clutter: false,
    entrance: false,
    winH: 0.05,
  }, seed);

  // Iconic Hamptons sweeping gambrel roof + twin white gabled front dormers
  const gambH = Math.min(0.2, (v1 - v0) * 0.46);
  const ridgeY = gambrelRoof(f, u0, v0, u1, v1, topY + 0.005, gambH, roof, shingle, 0.018);
  const dormGlass = dayGlassTint(wc(rgb('#4d6c80')), WARM_LIT, activeLit > 0, 0.15);
  for (const du of [-hu * 0.34, hu * 0.34]) {
    const dw = Math.min(0.11, (u1 - u0) * 0.18);
    f.rbox(f.b.s, du - dw * 0.5, v1 - 0.05, du + dw * 0.5, v1 + 0.018, topY + 0.028, 0.068, white, { top: roof });
    f.face(f.b.g, du, v1 + 0.018, 0, 1, -dw * 0.32, dw * 0.32, topY + 0.038, topY + 0.082, dormGlass, activeLit > 0 ? 0.56 : 0, 0.003);
    pitchedRoof(f, du - dw * 0.5, v1 - 0.05, du + dw * 0.5, v1 + 0.018, topY + 0.1, 0.036, roof, { kind: 'gable', ridgeU: false, overhang: 0.008, trim: white, gableWall: white });
  }

  // Deep full-width white columned wrap-around Hamptons veranda porch
  const pv1 = Math.min(hv * 0.38, v1 + 0.13);
  f.rbox(f.b.s, u0 - 0.02, v1 + 0.006, u1 + 0.02, pv1, Y0, 0.022, wc(rgb('#b8b0a4')));
  const pY = Y0 + 0.024;
  const colH = FLOOR_H * 0.94;
  for (let i = 0; i < 5; i++) {
    const cu = u0 + 0.02 + i * ((u1 - u0 - 0.04) / 4);
    f.cyl(f.b.s, cu, pY, pv1 - 0.018, 0.012, colH, white, 8);
  }
  f.rbox(f.b.s, u0 - 0.024, v1 + 0.004, u1 + 0.024, pv1 + 0.008, pY + colH + 0.002, 0.016, white, { top: roof });

  // Tall twin Hamptons red-brick chimneys rising cleanly outside detail()
  f.box(f.b.s, u0 + 0.09, topY + 0.02, (v0 + v1) * 0.5, 0.046, gambH + 0.075, 0.046, brick, { top: white });
  f.box(f.b.s, u1 - 0.09, topY + 0.02, (v0 + v1) * 0.5, 0.046, gambH + 0.075, 0.046, brick, { top: white });
  void ridgeY;

  frontDoor(f, 0, v1, pY, 0.06, 0.076, wc(rgb('#3a5e7c')));
  porchLantern(f, 0.062, v1 + 0.018, pY + 0.07, activeLit);

  detail(f, () => {
    // Classic Hamptons privet hedges flanking drive + white wicker bench & hydrangeas
    for (const sgn of [-1, 1]) {
      f.rbox(f.b.s, sgn * hu * 0.66 - 0.1, hv * 0.68, sgn * hu * 0.66 + 0.1, hv * 0.78, Y0, 0.042, wc(rgb('#427c38')));
      f.dome(f.b.s, sgn * hu * 0.48, Y0 + 0.004, hv * 0.44, 0.028, wc(rgb('#88a8dc')), 6, 3, 0.9);
    }
    f.tree(-hu * 0.66, hv * 0.5, 0.56, 0.15, false, Y0);
    if (!boarded) bench(f, -hu * 0.36, (v1 + pv1) * 0.5, true, pY);
  });
  if (!boarded) for (const k of [-1, 1]) flowerPatch(f, k * hu * 0.66, hv * 0.6, 0.052, k < 0 ? rgb('#8ca8e0') : DAISY, BOX_HEDGE);
}

/** 29. Lake Como Terraced Lakeside Villa: neoclassical ochre stucco manor on balustraded stone garden terrace. */
export function buildLakeComoLakesideVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 787);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5c8e48')), 0);
  const ochre = wc(pick([rgb('#e4c078'), rgb('#ddb268'), rgb('#e8cca0')], rr(1)));
  const stone = wc(rgb('#ece5d4'));
  const shutter = wc(rgb('#4c7058'));
  const tile = wc(rgb('#bc6242'));

  // Elevated grand Italian stone garden terrace stretching across front half of lot
  const terH = 0.054;
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.76, hu * 0.84, hv * 0.46, Y0, terH, shade(stone, 0.9), { top: stone });
  const tY = Y0 + terH + 0.004;
  // Balustrade parapet lining the front overlook terrace (with central staircase opening)
  f.rbox(f.b.s, -hu * 0.82, hv * 0.42, -0.09, hv * 0.456, tY, 0.026, stone);
  f.rbox(f.b.s, 0.09, hv * 0.42, hu * 0.82, hv * 0.456, tY, 0.026, stone);
  // Central grand stone staircase descending from terrace to front garden
  f.rbox(f.b.s, -0.088, hv * 0.464, 0.088, hv * 0.62, Y0, terH * 0.65, stone);
  f.rbox(f.b.s, -0.096, hv * 0.624, 0.096, hv * 0.76, Y0, terH * 0.32, shade(stone, 0.96));

  // Grand 2-storey Lake Como ochre stucco villa rising from upper terrace
  const u0 = -hu * 0.74, u1 = hu * 0.74;
  const v0 = -hv * 0.72, v1 = hv * 0.14;
  const topY = windowedBlock(f, u0, v0, u1, v1, tY, 2, {
    wall: ochre,
    trim: stone,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.054,
  }, seed);

  // Projecting central neoclassical stone portico loggia + upper balcony rail strictly clear of slab
  const logW = Math.min(0.32, (u1 - u0) * 0.46);
  const arcTop = arcadeFront(f, -logW * 0.5, logW * 0.5, v1 + 0.008, tY, FLOOR_H * 0.92, 0.075, 3, stone, stone);
  balconyRow(f, -logW * 0.46, logW * 0.46, v1 + 0.008, arcTop + 0.004, 0.068, stone, stone, false, 0);
  cornice(f, u0, v0, u1, v1, topY + 0.004, stone, 0.02, 0.02);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.028, Math.min(0.11, (v1 - v0) * 0.28), tile, {
    kind: 'hip',
    overhang: 0.022,
    trim: stone,
  });

  // Glowing front terrace urn lanterns & arched entry door
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.036, tY + 0.006, tY + 0.084, shutter, 0, 0.009);
  porchLantern(f, -0.095, hv * 0.44, tY + 0.03, activeLit);
  porchLantern(f, 0.095, hv * 0.44, tY + 0.03, activeLit);

  detail(f, () => {
    // Tall Italian cypresses & lakeside stone fountain basin
    for (const sgn of [-1, 1]) {
      f.tree(sgn * hu * 0.64, hv * 0.64, 0.62, 0.18, true, Y0);
      emitFrontageProp(f, sgn * hu * 0.46, hv * 0.34, tY, 'planter', stone);
    }
    if (!boarded) bench(f, -hu * 0.46, hv * 0.72, true, Y0);
  });
}

/** 30. Provençal Bastide Stone Manor: stately square golden-stone manor, dusty-blue shutters & vine-trellis pergola. */
export function buildProvencalBastideManor(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 797);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8ccb4')), 0, Y0);
  const stone = wc(pick([rgb('#e5d2a8'), rgb('#dcc69a'), rgb('#eadac0')], rr(1)));
  const trim = wc(rgb('#f4eee0'));
  const shutter = wc(pick([rgb('#688ca4'), rgb('#74968c'), rgb('#5c7c94')], rr(2)));
  const tile = wc(rgb('#c46c44'));
  const vine = wc(rgb('#548842'));

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.68, v1 = hv * 0.18;
  // Stately 2.5-storey square-plan Provençal Bastide manor
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stone,
    trim,
    roof: tile,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.052,
    bayW: 0.14,
  }, seed);

  // Double-row Roman clay tile cornice & gentle low-slope Provençal pyramid-hip roof
  cornice(f, u0, v0, u1, v1, topY + 0.004, trim, 0.022, 0.02);
  const roofH = Math.min(0.11, (v1 - v0) * 0.26);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.028, roofH, tile, {
    kind: 'hip',
    overhang: 0.024,
    trim,
  });
  // Twin symmetrical stone chimneys
  f.box(f.b.s, -hu * 0.34, topY + 0.03, (v0 + v1) * 0.5, 0.04, roofH + 0.06, 0.04, stone, { top: trim });
  f.box(f.b.s, hu * 0.34, topY + 0.03, (v0 + v1) * 0.5, 0.04, roofH + 0.06, 0.04, stone, { top: trim });

  // Wrought-iron & timber vine-draped Provençal front dining pergola spanning facade
  const pDepth = Math.min(0.15, hv * 0.3);
  const pH = FLOOR_H * 0.95;
  const iron = wc(rgb('#4a5458'));
  for (const pu of [u0 + 0.08, -hu * 0.2, hu * 0.2, u1 - 0.08]) {
    f.box(f.b.m, pu, Y0, v1 + pDepth, 0.012, pH, 0.012, iron);
  }
  f.rbox(f.b.s, u0 + 0.06, v1 + 0.012, u1 - 0.06, v1 + pDepth + 0.016, Y0 + pH + 0.002, 0.016, vine, { top: shade(vine, 1.1) });

  // Bastide entry door & warm sconce
  frontDoor(f, 0, v1, Y0 + 0.004, 0.058, 0.076, shutter);
  porchLantern(f, 0.066, v1 + 0.018, Y0 + 0.074, activeLit);

  detail(f, () => {
    // Dusty-blue Provençal shutter pairs on upper windows + formal courtyard fountain & cypresses
    for (const su of [-hu * 0.42, 0, hu * 0.42]) {
      f.rbox(f.b.s, su - 0.046, v1 + 0.005, su - 0.032, v1 + 0.011, Y0 + FLOOR_H + 0.026, 0.048, shutter);
      f.rbox(f.b.s, su + 0.032, v1 + 0.005, su + 0.046, v1 + 0.011, Y0 + FLOOR_H + 0.026, 0.048, shutter);
    }
    fountain(f, 0, Math.min(hv - 0.1, hv * 0.64), Math.min(0.065, hu * 0.12), Y0 + 0.002, activeLit > 0, true);
    f.tree(-hu * 0.66, hv * 0.62, 0.56, 0.22, true, Y0);
    f.tree(hu * 0.66, hv * 0.62, 0.56, 0.28, true, Y0);
  });
}

/** 31. Palm Springs Mid-Century Butterfly Villa: upturned V-shaped butterfly roof, breeze-block screen & turquoise pool. */
export function buildPalmSpringsButterflyVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 809);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#dfd2b8')), 0, Y0);
  const white = wc(rgb('#f4f2ec'));
  const accent = wc(pick([rgb('#48a4a8'), rgb('#e48c44'), rgb('#d8b24c')], rr(1)));
  const stone = wc(rgb('#b8a890'));
  const roofCol = wc(rgb('#e2ceac'));
  const glass = dayGlassTint(wc(rgb('#4c889e')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.8, u1 = hu * 0.8;
  const v0 = -hv * 0.72, v1 = hv * 0.1;
  const hCenter = FLOOR_H * 1.12;
  const hTip = FLOOR_H * 1.68;

  // Main mid-century living glass & desert-stone core
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, hCenter, white, { top: roofCol });
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, Y0 + 0.012, Y0 + hCenter - 0.012, glass, activeLit > 0 ? 0.58 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.056 }, [1, 2, 3]);

  // Glazed triangular clerestory cheeks (front +v & rear -v) + full-depth vertical flank quads beneath butterfly wings
  f.tri(f.b.g, [0, Y0 + hCenter + 0.002, v1], [u0, Y0 + hTip - 0.012, v1], [u0, Y0 + hCenter + 0.002, v1], glass, activeLit > 0 ? 0.56 : 0);
  f.tri(f.b.g, [0, Y0 + hCenter + 0.002, v1], [u1, Y0 + hCenter + 0.002, v1], [u1, Y0 + hTip - 0.012, v1], glass, activeLit > 0 ? 0.56 : 0);
  f.tri(f.b.g, [0, Y0 + hCenter + 0.002, v0], [u0, Y0 + hCenter + 0.002, v0], [u0, Y0 + hTip - 0.012, v0], glass, activeLit > 0 ? 0.56 : 0);
  f.tri(f.b.g, [0, Y0 + hCenter + 0.002, v0], [u1, Y0 + hTip - 0.012, v0], [u1, Y0 + hCenter + 0.002, v0], glass, activeLit > 0 ? 0.56 : 0);
  f.quad(f.b.s, [u0, Y0 + hCenter + 0.002, v0], [u0, Y0 + hCenter + 0.002, v1], [u0, Y0 + hTip - 0.012, v1], [u0, Y0 + hTip - 0.012, v0], white);
  f.quad(f.b.s, [u1, Y0 + hCenter + 0.002, v1], [u1, Y0 + hCenter + 0.002, v0], [u1, Y0 + hTip - 0.012, v0], [u1, Y0 + hTip - 0.012, v1], white);

  // Iconic soaring V-shaped butterfly roof wings sloping upward from center spine to +u and -u
  const ov = 0.04;
  f.quad(
    f.b.s,
    [u0 - ov, Y0 + hTip + 0.006, v1 + ov],
    [0, Y0 + hCenter + 0.01, v1 + ov],
    [0, Y0 + hCenter + 0.01, v0 - ov],
    [u0 - ov, Y0 + hTip + 0.006, v0 - ov],
    roofCol
  );
  f.quad(
    f.b.s,
    [0, Y0 + hCenter + 0.01, v1 + ov],
    [u1 + ov, Y0 + hTip + 0.006, v1 + ov],
    [u1 + ov, Y0 + hTip + 0.006, v0 - ov],
    [0, Y0 + hCenter + 0.01, v0 - ov],
    shade(roofCol, 0.94)
  );
  // Crisp front & rear fascia edge beams along the upturned butterfly wings
  emitStrut(f, f.b.s, [u0 - ov, Y0 + hTip + 0.002, v1 + ov], [0, Y0 + hCenter + 0.006, v1 + ov], 0.009, white);
  emitStrut(f, f.b.s, [0, Y0 + hCenter + 0.006, v1 + ov], [u1 + ov, Y0 + hTip + 0.002, v1 + ov], 0.009, white);
  emitStrut(f, f.b.s, [u0 - ov, Y0 + hTip + 0.002, v0 - ov], [0, Y0 + hCenter + 0.006, v0 - ov], 0.009, white);
  emitStrut(f, f.b.s, [0, Y0 + hCenter + 0.006, v0 - ov], [u1 + ov, Y0 + hTip + 0.002, v0 - ov], 0.009, white);

  // Desert stone fireplace slab wall rising through roof + mid-century turquoise swimming pool
  f.rbox(f.b.s, -hu * 0.26, -hv * 0.34, -hu * 0.14, -hv * 0.18, Y0, hTip + 0.09, stone);
  waterBasin(f, -hu * 0.12, hv * 0.24, hu * 0.74, hv * 0.72, Y0 + 0.004, white, activeLit);

  // Mid-century breeze-block privacy wing wall with 3 vertical piers on -u side + bright pop-color entry door
  f.rbox(f.b.s, u0, hv * 0.24, -hu * 0.34, hv * 0.28, Y0, 0.088, white, { top: accent });
  for (let i = 0; i < 3; i++) {
    const pu = u0 + 0.014 + i * ((-hu * 0.34 - u0 - 0.028) / 2);
    f.rbox(f.b.s, pu - 0.01, hv * 0.234, pu + 0.01, hv * 0.286, Y0 + 0.002, 0.09, shade(white, 0.96), { top: accent });
  }
  frontDoor(f, -hu * 0.44, v1, Y0 + 0.004, 0.056, 0.078, accent);
  porchLantern(f, -hu * 0.24, v1 + 0.02, Y0 + 0.082, activeLit);

  detail(f, () => {
    // Poolside mid-century loungers, umbrella & desert boulders
    if (!boarded) {
      f.rbox(f.b.s, -hu * 0.62, hv * 0.46, -hu * 0.32, hv * 0.56, Y0 + 0.004, 0.016, white, { top: accent });
      f.rbox(f.b.s, -hu * 0.62, hv * 0.62, -hu * 0.32, hv * 0.72, Y0 + 0.004, 0.016, white, { top: accent });
      f.cyl(f.b.m, -hu * 0.72, Y0, hv * 0.6, 0.006, 0.072, wc(rgb('#6b727a')), 6);
      f.cyl(f.b.s, -hu * 0.72, Y0 + 0.068, hv * 0.6, 0.055, 0.016, accent, 8, 0.006);
    }
    f.dome(f.b.s, hu * 0.68, Y0 + 0.004, hv * 0.82, 0.028, wc(rgb('#688a54')), 6, 3, 0.8);
  });
  // desert planting and stepping stones across the gravel
  stepStones(f, -hu * 0.44, v1 + 0.05, -hu * 0.44, hv - 0.04, 5, wc(rgb('#f2e8d4')), 0.03);
  if (!boarded) {
    for (let i = 0; i < 4; i++) shrub(f, -hu * 0.86 + i * 0.07, hv * 0.86, 0.026, wc(rgb('#7a9a5c')), 0.05 + (i % 2) * 0.025);
    flowerPatch(f, -hu * 0.2, hv * 0.84, 0.05, rgb('#e8623c'), rgb('#7a9a5c'));
  }
}

/** 32. Glass-Pavilion Infinity Hillside Estate: cantilevered travertine & brushed-steel slabs with infinity aqua pool. */
export function buildGlassPavilionHillsideEstate(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 811);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c2b298')), 0, Y0);
  const travertine = wc(rgb('#e6dcc8'));
  const steel = wc(rgb('#4d555f'));
  const teak = wc(rgb('#9b6d42'));
  const roofCol = wc(rgb('#c8b898'));
  const glass = dayGlassTint(wc(rgb('#4c849e')), WARM_LIT, activeLit > 0, 0.15);

  // Elevated travertine hillside plinth deck + cantilevered infinity-edge aqua lap pool on +v
  const plH = 0.058;
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.76, hu * 0.84, hv * 0.64, Y0, plH, travertine, { top: teak });
  const deckY = Y0 + plH + 0.004;
  waterBasin(f, -hu * 0.74, hv * 0.24, hu * 0.74, hv * 0.58, deckY, steel, activeLit);

  // Ground-level panoramic glass living pavilion with slim steel frame
  const u0 = -hu * 0.78, u1 = hu * 0.78;
  const v0 = -hv * 0.72, v1 = hv * 0.12;
  const h1 = FLOOR_H * 1.18;
  f.rbox(f.b.s, u0, v0, u1, v1, deckY, h1, shade(travertine, 0.94), { top: roofCol });
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, deckY + 0.01, deckY + h1 - 0.012, glass, activeLit > 0 ? 0.6 : 0, 0.004);
  windowsAround(f, u0, v0, u1, v1, [deckY + 0.022], seed, { lit: activeLit, winH: 0.062 }, [1, 2, 3]);

  // Dramatic floating cantilevered mid-slab
  const slab1Y = deckY + h1 + 0.004;
  f.rbox(f.b.s, u0 - 0.03, v0 - 0.02, u1 + 0.03, v1 + 0.08, slab1Y, 0.02, travertine, { top: roofCol });

  // Offset cantilevered 2nd-storey master suite box overhanging +u over the infinity pool
  const u20 = -hu * 0.42, u21 = hu * 0.82;
  const v20 = -hv * 0.64, v21 = hv * 0.22;
  const y2 = slab1Y + 0.024;
  const h2 = FLOOR_H * 1.12;
  f.rbox(f.b.s, u20, v20, u21, v21, y2, h2, travertine, { top: roofCol });
  f.face(f.b.g, (u20 + u21) * 0.5, v21, 0, 1, -(u21 - u20) * 0.42, (u21 - u20) * 0.42, y2 + 0.014, y2 + h2 - 0.014, glass, activeLit > 0 ? 0.58 : 0, 0.004);
  windowsAround(f, u20, v20, u21, v21, [y2 + 0.02], seed + 23, { lit: activeLit, winH: 0.056 }, [1, 2, 3]);
  // Crisp steel floating upper roof canopy + subtle architectural cool LED strip when powered
  const roof2Y = y2 + h2 + 0.004;
  f.rbox(f.b.m, u20 - 0.03, v20 - 0.02, u21 + 0.03, v21 + 0.04, roof2Y, 0.016, steel, { top: roofCol });
  if (activeLit > 0) {
    f.rbox(f.b.e, u20, v21 + 0.01, u21, v21 + 0.022, roof2Y - 0.008, 0.006, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, u20, v21 + 0.01, u21, v21 + 0.022, roof2Y - 0.008, 0.006, steel);
  }
  porchLantern(f, u0 + 0.06, v1 + 0.022, deckY + 0.084, activeLit);

  detail(f, () => {
    // Minimalist steel mullions, cantilevered terrace staircase & sculptural greenery
    for (const mu of [-hu * 0.36, 0, hu * 0.36]) {
      f.box(f.b.m, mu, deckY + 0.01, v1 + 0.008, 0.008, h1 - 0.022, 0.008, steel);
    }
    f.rbox(f.b.s, -hu * 0.72, hv * 0.644, -hu * 0.42, hv * 0.78, Y0, plH * 0.55, travertine);
    f.tree(-hu * 0.66, hv * 0.76, 0.52, 0.24, false, Y0);
    if (!boarded) bench(f, -hu * 0.56, hv * 0.14, true, slab1Y + 0.022);
  });
  // sedum roof on the floating canopy and hillside planting
  groundRect(f, u20 + 0.02, v20 + 0.02, u21 - 0.02, v21 - 0.02, wc(rgb('#7c9a50')), 1, roof2Y + 0.016);
  groundRect(f, u20 + 0.06, v20 + 0.06, (u20 + u21) * 0.5, v21 - 0.06, wc(rgb('#94ac58')), 3, roof2Y + 0.016);
  if (!boarded) for (let i = 0; i < 5; i++) shrub(f, -hu * 0.2 + i * 0.11, hv * 0.76, 0.032, wc(shade(LEAF, 0.9 + (i % 3) * 0.12)));
}

// ============================================================================
// APARTMENTS (8 distinct mid-rise & high-rise residential blocks)
// ============================================================================

/** 33. Milanese Loggia Terracotta Flats: warm Milanese terracotta-pink & travertine flats with stacked arched loggias. */
export function buildMilaneseLoggiaFlats(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 821);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8b89c')), 0, Y0);
  const terra = wc(pick([rgb('#d48e78'), rgb('#cf846e'), rgb('#dc9e82')], rr(1)));
  const trav = wc(rgb('#eee6d6'));
  const iron = wc(rgb('#4a525c'));
  const roof = wc(rgb('#a49e94'));
  const glass = dayGlassTint(wc(rgb('#4f7386')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.78, v1 = hv * 0.6;
  // Travertine stone ground-floor arcade plinth
  const gH = FLOOR_H * 1.15;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, trav, { top: roof });
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.054, Y0 + 0.008, Y0 + gH - 0.014, wc(rgb('#644d3c')), 0, 0.006);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.026], seed, { lit: activeLit, winH: 0.056, sill: trav }, [1, 2, 3]);

  // Upper 4-5 storey terracotta Novecento apartment mass
  const upFl = lot.level >= 3 ? 5 : 4;
  const yUp = Y0 + gH + 0.004;
  const topY = windowedBlock(f, u0, v0, u1, v1, yUp, upFl, {
    wall: terra,
    trim: trav,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    blind: [0],
    winH: 0.056,
  }, seed + 19);

  // Stacked travertine-framed recessed loggia balconies & arched French doors on front (+v)
  const wSpan = u1 - u0;
  for (let fl = 0; fl < upFl; fl++) {
    const fy = yUp + fl * FLOOR_H;
    balconyRow(f, u0 + 0.06, u1 - 0.06, v1 + 0.004, fy + 0.004, 0.05, trav, iron, true, 0);
    const cols = wSpan > 0.8 ? 3 : 2;
    for (let c = 0; c < cols; c++) {
      const cu = u0 + ((c + 0.5) / cols) * wSpan;
      const isLit = activeLit > 0 && hash01(seed + fl * 23 + c * 11, 7, 563) < activeLit * 0.78;
      archFace(
        f,
        f.b.g,
        cu,
        v1,
        0,
        1,
        0,
        Math.min(0.055, (wSpan / cols) * 0.3),
        fy + 0.016,
        fy + FLOOR_H - 0.014,
        isLit ? glass : wc(rgb('#4a6274')),
        isLit ? 0.56 : 0,
        0.004
      );
    }
  }

  // Classical travertine cornice, planted rooftop terrace & recessed penthouse loggia
  cornice(f, u0, v0, u1, v1, topY + 0.004, trav, 0.022, 0.02);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.028, 0.026, 0.018, trav);
  const pentY = topY + 0.03;
  f.rbox(f.b.s, u0 + 0.12, v0 + 0.1, u1 - 0.12, v0 + (v1 - v0) * 0.55, pentY, FLOOR_H * 0.92, trav, { top: wc(rgb('#b86848')) });
  windowsAround(f, u0 + 0.12, v0 + 0.1, u1 - 0.12, v0 + (v1 - v0) * 0.55, [pentY + 0.02], seed + 37, { lit: activeLit, winH: 0.044 }, [0, 1, 2, 3]);
  porchLantern(f, 0.072, v1 + 0.018, Y0 + gH - 0.024, activeLit);

  detail(f, () => {
    // Planted rooftop terrace deck & Milanese street bollards/lamp
    roofDeck(f, u0 + 0.06, v0 + (v1 - v0) * 0.58, u1 - 0.06, v1 - 0.06, pentY, seed + 5, { lit: activeLit, boarded });
    emitFrontageProp(f, -hu * 0.54, hv * 0.78, Y0, 'planter', trav);
    emitFrontageProp(f, hu * 0.54, hv * 0.78, Y0, 'planter', trav);
    if (!boarded) lampPost(f, -hu * 0.72, hv * 0.8, Y0, 0.092, activeLit > 0);
  });
}

/** 34. Barcelona Chamfered Eixample Block: iconic 45° octagonal-corner Catalan block, iron balconies & rooftop skylight. */
export function buildBarcelonaEixampleBlock(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 823);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c4baa8')), 0, Y0);
  const sandstone = wc(pick([rgb('#e4cca0'), rgb('#dcb886'), rgb('#e8d4b2'), rgb('#d8a882')], rr(1)));
  const trim = wc(rgb('#f4ece0'));
  const roof = wc(rgb('#c26846'));
  const iron = wc(rgb('#485058'));

  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.82, v1 = hv * 0.7;
  const chamfer = Math.min(0.18, (u1 - u0) * 0.22, (v1 - v0) * 0.22);
  const floors = lot.level >= 3 ? 6 : 5;

  // Signature Eixample octagonal chamfered-corner apartment block
  const topY = chamferedBlock(f, u0, v0, u1, v1, Y0, floors, chamfer, {
    wall: sandstone,
    trim,
    roof,
    lit: activeLit,
    boarded,
    shop: true,
    winH: 0.054,
    bayW: 0.14,
  }, seed);

  // Continuous Catalan wrought-iron balconies along main cardinal front & sides
  const balY = Y0 + FLOOR_H * 1.52;
  balconyRow(f, u0 + chamfer + 0.02, u1 - chamfer - 0.02, v1 + 0.004, balY, 0.044, trim, iron, true, 0);
  balconyRow(f, u0 + chamfer + 0.02, u1 - chamfer - 0.02, v1 + 0.004, balY + FLOOR_H * 2, 0.044, trim, iron, true, 0);

  // Articulated 5th-facade Eixample terracotta stepped crown & octagonal skylight atrium
  octRoofCrown(f, u0, v0, u1, v1, topY + 0.004, chamfer, roof, seed, activeLit);
  // Warm Catalan portal lantern & corner striped shop awning
  porchLantern(f, 0, v1 + 0.018, Y0 + FLOOR_H * 1.28, activeLit);

  detail(f, () => {
    stripedAwning(f, 0, u0 + chamfer + 0.04, u1 - chamfer - 0.04, v1 + 0.004, Y0 + FLOOR_H * 1.12, 0.055, wc(rgb('#c4543a')), trim);
    emitFrontageProp(f, -hu * 0.44, hv * 0.84, Y0, 'cafe', trim);
    emitFrontageProp(f, hu * 0.44, hv * 0.84, Y0, 'planter', roof);
    if (!boarded) lampPost(f, hu * 0.7, hv * 0.84, Y0, 0.092, activeLit > 0);
  });
}

/** 35. New York Pre-War Water-Tower Flats: warm-brown brick & limestone base, grand canopy & rooftop wooden water tower. */
export function buildNyPrewarWaterTowerFlats(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 827);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b4a68c')), 0, Y0);
  const brick = wc(pick([rgb('#9e5842'), rgb('#a8684c'), rgb('#8c4e3e'), rgb('#b47858')], rr(1)));
  const limestone = wc(rgb('#e6decb'));
  const roof = wc(rgb('#8c7860'));
  const awningCol = wc(pick([rgb('#386854'), rgb('#923e3e'), rgb('#3a5882')], rr(2)));

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.78, v1 = hv * 0.64;

  // Monumental 2-storey rusticated limestone Pre-War base
  const yBase = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: limestone,
    trim: shade(limestone, 0.9),
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.054,
  }, seed);

  // Upper 5-6 storey warm Pre-War brick shaft with limestone string course & cornice
  const upFl = lot.level >= 3 ? 6 : 4;
  const topY = windowedBlock(f, u0 + 0.015, v0 + 0.015, u1 - 0.015, v1 - 0.015, yBase + 0.004, upFl, {
    wall: brick,
    trim: limestone,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    piers: true,
    winH: 0.054,
  }, seed + 23);

  // Ornate Pre-War limestone roof cornice + brick parapet + elevator penthouse
  cornice(f, u0 + 0.015, v0 + 0.015, u1 - 0.015, v1 - 0.015, topY + 0.004, limestone, 0.024, 0.022);
  parapet(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, topY + 0.03, 0.028, 0.02, brick);
  f.rbox(f.b.s, -hu * 0.56, -hv * 0.44, -hu * 0.06, -hv * 0.04, topY + 0.03, 0.088, brick, { top: limestone });

  // Iconic New York cedar barrel rooftop water tower on steel legs (outside detail so skyline keeps it!)
  waterTank(f, hu * 0.34, -hv * 0.24, topY + 0.03, Math.min(1.15, hu * 1.45));

  // Grand doorman awning canopy extending toward sidewalk & glowing entrance sconces
  const canW = Math.min(0.16, (u1 - u0) * 0.24);
  const canV1 = Math.min(hv - 0.04, v1 + 0.14);
  f.rbox(f.b.s, -canW * 0.5, v1 + 0.006, canW * 0.5, canV1, Y0 + 0.082, 0.022, awningCol, { top: shade(awningCol, 1.15) });
  for (const pu of [-canW * 0.45, canW * 0.45]) {
    f.box(f.b.m, pu, Y0, canV1 - 0.012, 0.009, 0.082, 0.009, wc(rgb('#8c7a48')));
  }
  frontDoor(f, 0, v1, Y0 + 0.004, 0.068, 0.078, wc(rgb('#644d3c')));
  porchLantern(f, -canW * 0.62, v1 + 0.018, Y0 + 0.074, activeLit);
  porchLantern(f, canW * 0.62, v1 + 0.018, Y0 + 0.074, activeLit);

  detail(f, () => {
    // Rooftop brick chimneys, sidewalk planters & vintage NY streetlamps
    chimneyStack(f, -hu * 0.44, hv * 0.24, topY + 0.03, 0.075, brick, 0.036, false);
    emitFrontageProp(f, -hu * 0.52, hv * 0.8, Y0, 'planter', limestone);
    emitFrontageProp(f, hu * 0.52, hv * 0.8, Y0, 'planter', limestone);
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.82, Y0, 0.092, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.82, Y0, 0.092, activeLit > 0);
    }
  });
}

/** 36. Berlin Perimeter Plaster Block: U-shaped Altbau Gründerzeit block framing front garden court with twin bays. */
export function buildBerlinPerimeterPlaster(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 829);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#649048')), 0);
  const plaster = wc(pick([rgb('#e8dec8'), rgb('#c8d4be'), rgb('#e4cca4'), rgb('#d6c6ba')], rr(1)));
  const trim = wc(rgb('#f4efe4'));
  const roof = wc(rgb('#b85c3e'));
  const stone = wc(rgb('#9b958b'));

  const u0 = -hu * 0.88, u1 = hu * 0.88;
  const v0 = -hv * 0.78, v1 = hv * 0.62;
  const fl = lot.level >= 3 ? 5 : 4;

  // Rear main Altbau bar
  const barV1 = -hv * 0.06;
  const mainTop = windowedBlock(f, u0, v0, u1, barV1, Y0, fl, {
    wall: plaster,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.052,
  }, seed);
  pitchedRoof(f, u0, v0, u1, barV1, mainTop + 0.005, 0.12, roof, {
    kind: 'gable',
    ridgeU: true,
    overhang: 0.016,
    trim,
    dormers: 2,
    lit: activeLit,
    seed,
  });

  // Twin symmetrical projecting Altbau street wings framing a lush planted courtyard
  const wingW = Math.min(0.32, (u1 - u0) * 0.32);
  const wv0 = barV1 + 0.006;
  for (const [idx, [wu0, wu1]] of [
    [0, [u0, u0 + wingW]],
    [1, [u1 - wingW, u1]],
  ] as const) {
    const wTop = windowedBlock(f, wu0, wv0, wu1, v1, Y0, fl, {
      wall: shade(plaster, 0.97),
      trim,
      roof,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
      entrance: false,
      blind: [0],
      winH: 0.052,
    }, seed + (idx + 1) * 19);

    // Projecting Gründerzeit Erker (bay window stack) on front street face of each wing
    const bayW = Math.min(0.18, (wu1 - wu0) * 0.64);
    bayStack(f, (wu0 + wu1) * 0.5, v1 + 0.002, Y0 + FLOOR_H, Math.max(2, fl - 2), FLOOR_H, bayW, 0.056, plaster, trim, roof, activeLit, seed + idx * 17, 0);
    windowRows(f, wu0 + 0.02, wv0, wu1 - 0.02, v1, 0, [Y0 + 0.032], seed + idx * 7, { lit: activeLit, winH: 0.048, bays: 1, sill: trim });
    pitchedRoof(f, wu0, wv0, wu1, v1, wTop + 0.005, 0.1, roof, {
      kind: 'hip',
      overhang: 0.014,
      trim,
    });
  }

  // Central courtyard paved walk, arched portal & warm courtyard lantern
  pad(f, u0 + wingW + 0.02, barV1 + 0.016, u1 - wingW - 0.02, hv - 0.04, stone, Y0, 0.006);
  archFace(f, f.b.s, 0, barV1, 0, 1, 0, 0.042, Y0 + 0.008, Y0 + 0.088, wc(rgb('#644d3c')), 0, 0.009);
  porchLantern(f, 0.06, barV1 + 0.018, Y0 + 0.08, activeLit);

  detail(f, () => {
    // Courtyard birch tree, bike racks & streetlamp
    f.tree(0, hv * 0.34, 0.54, 0.24, false, Y0 + 0.008);
    emitFrontageProp(f, -hu * 0.56, hv * 0.78, Y0, 'rack', wc(rgb('#4d555e')));
    if (!boarded) lampPost(f, hu * 0.56, hv * 0.8, Y0, 0.09, activeLit > 0);
  });
}

/** 37. Singapore Tropical Sky-Breeze Tower: white modernist high-rise split by open planted sky-garden breezeway. */
export function buildSingaporeSkyBreezeTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 839);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#588e42')), 0);
  const white = wc(rgb('#f0efe9'));
  const tealTrim = wc(rgb('#4d7f7c'));
  const roofCol = wc(rgb('#b8c0c6'));
  const foliage = wc(rgb('#4d8d40'));
  const glass = dayGlassTint(wc(rgb('#4a869e')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.78, u1 = hu * 0.78;
  const v0 = -hv * 0.74, v1 = hv * 0.58;

  // Lower 4-storey tropical residential podium with deep white sun-breaker ledges
  const yMid = windowedBlock(f, u0, v0, u1, v1, Y0, 4, {
    wall: white,
    trim: tealTrim,
    roof: roofCol,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.058,
  }, seed);
  // Deep tropical shading balconies on front & back of lower tier
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1 + 0.004, Y0 + FLOOR_H * 2, 0.056, white, tealTrim, false, 0);
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1 + 0.004, Y0 + FLOOR_H * 3, 0.056, white, tealTrim, false, 0);

  // Dramatic open double-height Singapore sky-garden breezeway terrace splitting the tower!
  const skyY = yMid + 0.004;
  const skyH = FLOOR_H * 1.15;
  // Recessed central glazed elevator core + 4 perimeter pilotis columns
  const cu0 = u0 + (u1 - u0) * 0.28, cu1 = u1 - (u1 - u0) * 0.28;
  const cv0 = v0 + (v1 - v0) * 0.28, cv1 = v1 - (v1 - v0) * 0.28;
  f.rbox(f.b.g, cu0, cv0, cu1, cv1, skyY, skyH, glass, { top: roofCol, e: activeLit > 0 ? 0.54 : 0 });
  for (const pu of [u0 + 0.04, u1 - 0.04]) {
    for (const pv of [v0 + 0.04, v1 - 0.04]) {
      f.box(f.b.s, pu, skyY, pv, 0.032, skyH, 0.032, white);
    }
  }
  // Lush green planter troughs framing the open sky-breezeway
  f.rbox(f.b.s, u0 + 0.02, v1 - 0.06, u1 - 0.02, v1 - 0.01, skyY + 0.004, 0.026, white, { top: foliage });
  f.rbox(f.b.s, u0 + 0.02, v0 + 0.01, u1 - 0.02, v0 + 0.06, skyY + 0.004, 0.026, white, { top: foliage });
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.08, v1 - 0.03, u1 - 0.08, v1 - 0.012, skyY + skyH - 0.012, 0.008, PORCH_GLOW, { e: 2.82 });
  } else {
    f.rbox(f.b.m, u0 + 0.08, v1 - 0.03, u1 - 0.08, v1 - 0.012, skyY + skyH - 0.012, 0.008, wc(rgb('#4c545e')));
  }

  // Upper 4-5 storey sleek residential tower crowning the sky-breezeway
  const upFl = lot.level >= 3 ? 5 : 4;
  const yUp = skyY + skyH + 0.004;
  const topY = windowedBlock(f, u0, v0, u1, v1, yUp, upFl, {
    wall: white,
    trim: tealTrim,
    roof: roofCol,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.058,
  }, seed + 29);
  balconyRow(f, u0 + 0.04, u1 - 0.04, v1 + 0.004, yUp + FLOOR_H * 2, 0.056, white, tealTrim, false, 0);

  // Sculpted cantilevered tropical roof shade canopy + rooftop garden
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.016, white);
  f.rbox(f.b.s, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, topY + 0.006, 0.014, foliage);
  const canY = topY + 0.072;
  for (const pu of [u0 + 0.1, u1 - 0.1]) {
    for (const pv of [v0 + 0.1, v1 - 0.1]) {
      f.box(f.b.s, pu, topY + 0.022, pv, 0.02, 0.048, 0.02, white);
    }
  }
  f.rbox(f.b.s, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, canY, 0.016, white, { top: roofCol });

  // Ground entry reflection pool & warm lobby lantern
  waterBasin(f, -hu * 0.56, hv * 0.64, hu * 0.56, hv * 0.84, Y0 + 0.002, white, activeLit);
  porchLantern(f, 0, v1 + 0.02, Y0 + FLOOR_H * 0.88, activeLit);

  detail(f, () => {
    // Tropical canopy trees on sky-breezeway & ground garden
    for (const tu of [-hu * 0.44, hu * 0.44]) {
      f.dome(f.b.s, tu, skyY + 0.032, v1 - 0.035, 0.032, foliage, 6, 3, 0.9);
      f.tree(tu * 1.4, hv * 0.72, 0.52, 0.34, false, Y0);
    }
  });
  // timber sun deck and planting on the canopy roof
  {
    const ry = canY + 0.016;
    groundRect(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, wc(DECK_WOOD), 1, ry);
    cropBed(f, u0 + 0.07, v0 + 0.07, -0.04, v1 - 0.07, wc(rgb('#4f8a3c')), wc(rgb('#72ac4a')), 3, ry + 0.004);
    if (!boarded) for (const [pu, col] of [[0.34, ROSE], [0.62, MARIGOLD]] as const) flowerPatch(f, pu * hu, (v0 + v1) * 0.5, 0.055, col, LEAF, ry + 0.004);
  }
}

/** 38. Stockholm Pastel Courtyard Flats: warm Nordic ochre/coral stucco block, granite base, steep slate roof & birches. */
export function buildStockholmPastelCourtyard(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 853);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#62904a')), 0);
  const stucco = wc(pick([rgb('#e4b868'), rgb('#d8886e'), rgb('#e8cfa0'), rgb('#c8a282')], rr(1)));
  const granite = wc(rgb('#888a8e'));
  const trim = wc(rgb('#f4f0e6'));
  const slate = wc(rgb('#5c7e74')); // lifted >= #464e58

  const u0 = -hu * 0.86, u1 = hu * 0.86;
  const v0 = -hv * 0.76, v1 = hv * 0.52;
  // Nordic granite ground plinth
  plinth(f, u0, v0, u1, v1, Y0, 0.046, granite, 0.008);
  const bodyY = Y0 + 0.05;
  const fl = lot.level >= 3 ? 5 : 4;
  const topY = windowedBlock(f, u0, v0, u1, v1, bodyY, fl, {
    wall: stucco,
    trim,
    roof: slate,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.054,
    bayW: 0.14,
  }, seed);

  // 4 proud pale neoclassical pilasters, wrought-iron French balconies (floors 2 & 4) & stepped cornice
  for (const pu of [u0 + 0.045, -hu * 0.24, hu * 0.24, u1 - 0.045]) {
    f.rbox(f.b.s, pu - 0.012, v1 + 0.005, pu + 0.012, v1 + 0.014, bodyY + 0.002, topY - bodyY - 0.004, trim);
  }
  const flankBays: Array<[number, number]> = [
    [u0 + 0.065, -hu * 0.265],
    [hu * 0.265, u1 - 0.065],
  ];
  for (const [bu0, bu1] of flankBays) {
    balconyRow(f, bu0, bu1, v1 + 0.006, bodyY + FLOOR_H, 0.028, trim, slate, true, 0);
    balconyRow(f, bu0, bu1, v1 + 0.006, bodyY + FLOOR_H * 3, 0.028, trim, slate, true, 0);
  }
  balconyRow(f, -hu * 0.215, hu * 0.215, v1 + 0.006, bodyY + FLOOR_H * 3, 0.028, trim, slate, true, 0);
  cornice(f, u0, v0, u1, v1, topY + 0.004, trim, 0.022, 0.02);
  // Steep dark-slate Nordic hip-gable roof with crisp pale dormers & twin chimneys
  const roofH = Math.min(0.15, (v1 - v0) * 0.32);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.028, roofH, slate, {
    kind: 'hip',
    overhang: 0.02,
    trim,
    dormers: 3,
    lit: activeLit,
    seed,
  });
  f.box(f.b.s, -hu * 0.42, topY + 0.04, (v0 + v1) * 0.5, 0.042, roofH + 0.06, 0.042, shade(stucco, 0.9), { top: trim });
  f.box(f.b.s, hu * 0.42, topY + 0.04, (v0 + v1) * 0.5, 0.042, roofH + 0.06, 0.042, shade(stucco, 0.9), { top: trim });

  // Classical granite stoop, arched Nordic entry portal, pediment hood & warm copper lantern
  pad(f, -0.09, v1 + 0.012, 0.09, hv - 0.03, granite, Y0, 0.006);
  f.rbox(f.b.s, -0.082, v1 + 0.01, 0.082, v1 + 0.078, Y0 + 0.008, 0.04, granite);
  f.rbox(f.b.s, -0.072, v1 + 0.08, 0.072, v1 + 0.114, Y0 + 0.008, 0.02, shade(granite, 1.06));
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.044, bodyY + 0.004, bodyY + 0.086, wc(rgb('#3e6252')), 0, 0.009);
  f.rbox(f.b.s, -0.066, v1 + 0.006, 0.066, v1 + 0.046, bodyY + 0.088, 0.01, trim);
  f.gable(f.b.s, 0, bodyY + 0.1, v1 + 0.026, 0.128, 0.032, 0.026, trim, false, 0.002);
  porchLantern(f, 0.082, v1 + 0.018, bodyY + 0.08, activeLit);

  detail(f, () => {
    // Birch forecourt trees, Scandinavian wooden benches & bike rack
    f.tree(-hu * 0.62, hv * 0.72, 0.56, 0.24, false, Y0);
    f.tree(hu * 0.62, hv * 0.72, 0.54, 0.38, false, Y0);
    emitFrontageProp(f, -hu * 0.34, hv * 0.74, Y0, 'rack', slate);
    if (!boarded) bench(f, hu * 0.34, hv * 0.74, true, Y0);
  });
}

/** 39. Tokyo Modular Micro-Balcony Tower: sculptural staggered cantilevered concrete & cedar pods around central core. */
export function buildTokyoModularMicroTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 857);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c2b8a2')), 0, Y0);
  const concrete = wc(rgb('#d6d9dc'));
  const darkCore = wc(rgb('#525a64'));
  const cedar = wc(rgb('#b88654'));
  const glass = dayGlassTint(wc(rgb('#528098')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.7, v1 = hv * 0.54;
  const tiers = lot.level >= 3 ? 5 : 4;
  const tierH = FLOOR_H * 1.45;

  // Ground lobby podium with recessed glass & vertical steel core spine
  const gH = FLOOR_H * 1.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, gH, darkCore, { top: concrete });
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, Y0 + 0.014, Y0 + gH - 0.014, glass, activeLit > 0 ? 0.58 : 0, 0.004);
  porchLantern(f, 0, v1 + 0.02, Y0 + gH - 0.02, activeLit);

  // Staggered cantilevered Metabolist apartment modules stepping left/right & forward/back
  let curY = Y0 + gH + 0.004;
  const shiftU = Math.min(0.08, hu * 0.12);
  const shiftV = Math.min(0.05, hv * 0.08);
  for (let i = 0; i < tiers; i++) {
    const du = (i % 2 === 0 ? -1 : 1) * shiftU;
    const dv = (i % 3 === 0 ? 1 : -0.5) * shiftV;
    const mu0 = Math.max(-hu + 0.05, u0 + du);
    const mu1 = Math.min(hu - 0.05, u1 + du);
    const mv0 = Math.max(-hv + 0.05, v0 + dv);
    const mv1 = Math.min(hv - 0.08, v1 + dv);
    const podCol = i % 2 === 0 ? concrete : shade(concrete, 0.94);

    f.rbox(f.b.s, mu0, mv0, mu1, mv1, curY, tierH, podCol, { top: wc(rgb('#a08c70')) });
    // Sliding panoramic glass front & cedar-soffit micro-balcony ledge
    const isLit = activeLit > 0 && (i === 0 || hash01(seed + i * 29, 13, 571) < activeLit * 0.82);
    f.face(f.b.g, (mu0 + mu1) * 0.5, mv1, 0, 1, -(mu1 - mu0) * 0.4, (mu1 - mu0) * 0.4, curY + 0.024, curY + tierH - 0.018, isLit ? glass : wc(rgb('#4a6274')), isLit ? 0.56 : 0, 0.004);
    windowsAround(f, mu0, mv0, mu1, mv1, [curY + 0.032], seed + i * 17, { lit: activeLit, winH: 0.056 }, [1, 2, 3]);
    balconyRow(f, mu0 + 0.03, mu1 - 0.03, mv1 + 0.004, curY + 0.004, 0.044, cedar, darkCore, true, 0);
    curY += tierH + 0.004;
  }

  // Rooftop sculptural glass-and-steel lantern pavilion crowning the modular stack
  const capU0 = -hu * 0.36, capU1 = hu * 0.36;
  const capV0 = -hv * 0.36, capV1 = hv * 0.24;
  f.rbox(f.b.s, capU0, capV0, capU1, capV1, curY, 0.072, darkCore, { top: concrete });
  if (activeLit > 0) {
    f.rbox(f.b.e, capU0 + 0.03, capV1 + 0.004, capU1 - 0.03, capV1 + 0.016, curY + 0.042, 0.012, COOL_LED, { e: 3.88 });
  } else {
    f.rbox(f.b.m, capU0 + 0.03, capV1 + 0.004, capU1 - 0.03, capV1 + 0.016, curY + 0.042, 0.012, darkCore);
  }

  detail(f, () => {
    // Street-level compact urban bike rack, planters & vertical service fins
    emitFrontageProp(f, -hu * 0.48, hv * 0.78, Y0, 'rack', darkCore);
    emitFrontageProp(f, hu * 0.48, hv * 0.78, Y0, 'planter', cedar);
    if (!boarded) lampPost(f, hu * 0.7, hv * 0.8, Y0, 0.09, activeLit > 0);
  });
}

/** 40. Curved Ribbon-Balcony Waterfront Tower: sculpted cylindrical glass tower wrapped in sinuous white cantilevered slabs. */
export function buildCurvedRibbonWaterfrontTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 859);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c4bc')), 0, Y0);
  const white = wc(rgb('#f4f2ec'));
  const roofCol = wc(rgb('#bcc4cc'));
  const bronze = wc(rgb('#786c5a'));
  const glass = dayGlassTint(wc(rgb('#4c88a6')), COOL_LIT, activeLit > 0, 0.15);

  const cx = 0, cz = -hv * 0.04;
  const baseR = Math.min(hu * 0.72, hv * 0.68);
  const floors = lot.level >= 3 ? 8 : 6;
  const flH = FLOOR_H * 1.12;

  // Sculpted waterfront reflecting pool crescent & podium base
  waterBasin(f, -hu * 0.68, hv * 0.66, hu * 0.68, hv * 0.86, Y0 + 0.002, white, activeLit);
  f.cyl(f.b.s, cx, Y0, cz, baseR * 1.04, 0.028, wc(rgb('#ded8cc')), 16);

  // Stacked cylindrical glazed storeys wrapped in sinusoidal offset white ribbon-balcony halos
  let curY = Y0 + 0.032;
  for (let fl = 0; fl < floors; fl++) {
    const wave = Math.sin(fl * 0.95) * 0.024;
    const shiftU = Math.cos(fl * 0.8) * Math.min(0.028, hu * 0.04);
    const coreR = baseR * (0.76 - fl * 0.012);
    const slabR = Math.min(hu - 0.04 - Math.abs(shiftU), coreR + 0.075 + wave);
    const isLit = activeLit > 0 && (fl === 0 || hash01(seed + fl * 31, 19, 577) < activeLit * 0.84);

    // Cylindrical glass floor drum (opaque roof lid routed inside slab above)
    f.cyl(
      f.b.g,
      cx,
      curY,
      cz,
      coreR,
      flH - 0.024,
      isLit ? glass : wc(rgb('#3c5c70')),
      16,
      coreR,
      roofCol,
      isLit ? 0.56 : 0
    );
    // Flowing cantilevered white ribbon-balcony slab halo
    f.cyl(f.b.s, cx + shiftU, curY + flH - 0.022, cz, slabR, 0.02, white, 16, slabR, shade(white, 1.02));
    curY += flH + 0.002;
  }

  // Sculpted cantilevered penthouse crown halo, glowing/unlit LED rim, green sky-garden ring & glazed dome
  const crownR = baseR * 0.6;
  f.cyl(f.b.s, cx, curY + 0.004, cz, crownR, 0.068, bronze, 16, crownR, roofCol);
  f.cyl(f.b.s, cx, curY + 0.076, cz, crownR * 1.18, 0.018, white, 16, crownR * 1.18, roofCol);
  if (activeLit > 0) {
    f.cyl(f.b.e, cx, curY + 0.068, cz, crownR * 1.06, 0.006, COOL_LED, 16, crownR * 1.06, undefined, 3.88);
  } else {
    f.cyl(f.b.m, cx, curY + 0.068, cz, crownR * 1.06, 0.006, wc(rgb('#4c545e')), 16, crownR * 1.06);
  }
  const discTop = curY + 0.094;
  f.cyl(f.b.s, cx, discTop + 0.004, cz, crownR * 0.96, 0.012, wc(rgb('#4d8c42')), 16);
  f.cyl(f.b.m, cx, discTop + 0.018, cz, crownR * 0.56, 0.014, bronze, 12);
  const domeR = crownR * 0.52;
  const domeH = domeR * 0.85;
  const domeBaseY = discTop + 0.034;
  f.dome(f.b.g, cx, domeBaseY, cz, domeR, glass, 12, 4, 0.85, activeLit > 0 ? 0.52 : 0);
  f.cyl(f.b.m, cx, domeBaseY + domeH - 0.004, cz, 0.014, 0.016, bronze, 8, 0.006);
  porchLantern(f, 0, cz + baseR + 0.018, Y0 + 0.088, activeLit);

  detail(f, () => {
    // 6 curved bronze dome ribs + 6 vertical bronze tower mullions + ground lobby fins & waterfront trees
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const ca = Math.cos(a), sa = Math.sin(a);
      const p0: [number, number, number] = [cx + ca * (domeR + 0.003), domeBaseY + 0.002, cz + sa * (domeR + 0.003)];
      const p1: [number, number, number] = [cx + ca * (domeR * 0.72), domeBaseY + domeH * 0.72, cz + sa * (domeR * 0.72)];
      const p2: [number, number, number] = [cx + ca * 0.012, domeBaseY + domeH + 0.002, cz + sa * 0.012];
      emitStrut(f, f.b.m, p0, p1, 0.003, bronze);
      emitStrut(f, f.b.m, p1, p2, 0.003, bronze);
      const ma = a + 0.26;
      const mBotR = baseR * (0.76 - 0.012) + 0.006;
      const mTopR = baseR * (0.76 - (floors - 1) * 0.012) + 0.006;
      emitStrut(
        f,
        f.b.m,
        [cx + Math.cos(ma) * mBotR, Y0 + 0.032 + flH, cz + Math.sin(ma) * mBotR],
        [cx + Math.cos(ma) * mTopR, curY - 0.006, cz + Math.sin(ma) * mTopR],
        0.0035,
        bronze
      );
    }
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const fu = cx + Math.cos(a) * (baseR * 0.78);
      const fv = cz + Math.sin(a) * (baseR * 0.78);
      f.box(f.b.m, fu, Y0 + 0.034, fv, 0.009, flH - 0.028, 0.009, bronze);
    }
    f.tree(-hu * 0.68, hv * 0.42, 0.48, 0.22, false, Y0);
    f.tree(hu * 0.68, hv * 0.42, 0.48, 0.34, false, Y0);
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.74, hv * 0.78, Y0, 0.09, activeLit > 0);
    }
  });
}

// ============================================================================
// CATALOG EXPORT (40 distinct residential buildings)
// ============================================================================

export const RESIDENTIAL_EXPANSION_2_VARIANTS: readonly ResidentialExpansionEntry[] = [
  // Houses (14) — Age I: 6, Age II: 5, Age III: 3
  { id: 'storybook_half_timber', label: 'Storybook Half-Timber Cottage', style: 'Tudor Half-Timber', fn: dressed(buildStorybookHalfTimber, 'home'), structures: ['house'], minEra: 1 },
  { id: 'swiss_alpine_chalet', label: 'Swiss Log Balcony Chalet', style: 'Alpine Timber Chalet', fn: dressed(buildSwissAlpineChalet, 'home'), structures: ['house'], minEra: 1 },
  { id: 'provence_stone_farmhouse', label: 'Provence Lavender Stone Farmhouse', style: 'Provençal Mas', fn: dressed(buildProvenceStoneFarmhouse, 'home'), structures: ['house'], minEra: 1 },
  { id: 'korean_hanok_courtyard', label: 'Korean Hanok Tile-Courtyard House', style: 'Traditional Hanok', fn: dressed(buildKoreanHanokCourtyard, 'home'), structures: ['house'], minEra: 1 },
  { id: 'moroccan_riad_courtyard', label: 'Moroccan Riad Arch-Courtyard Home', style: 'Andalusian-Moorish Riad', fn: dressed(buildMoroccanRiadCourtyard, 'home'), structures: ['house'], minEra: 1 },
  { id: 'english_thatched_cob', label: 'English Thatched Cob Cottage', style: 'Devon Cob Vernacular', fn: dressed(buildEnglishThatchedCob, 'home'), structures: ['house'], minEra: 1 },
  { id: 'queenslander_veranda_house', label: 'Queenslander Timber Veranda House', style: 'Subtropical Veranda', fn: dressed(buildQueenslanderVerandaHouse, 'home'), structures: ['house'], minEra: 2 },
  { id: 'california_spanish_mission', label: 'California Spanish Mission Bungalow', style: 'Spanish Colonial Revival', fn: dressed(buildCaliforniaSpanishMission, 'home'), structures: ['house'], minEra: 2 },
  { id: 'prairie_horizontal_brick', label: 'Prairie Horizontal Brick Home', style: 'Prairie School', fn: dressed(buildPrairieHorizontalBrick, 'home'), structures: ['house'], minEra: 4 },
  { id: 'craftsman_tapered_bungalow', label: 'Craftsman Tapered-Pillar Bungalow', style: 'American Craftsman', fn: dressed(buildCraftsmanTaperedBungalow, 'home'), structures: ['house'], minEra: 3 },
  { id: 'painted_lady_victorian', label: 'Painted-Lady Bay-Window Victorian', style: 'Stick-Eastlake Victorian', fn: dressed(buildPaintedLadyVictorian, 'home'), structures: ['house'], minEra: 2 },
  { id: 'desert_rammed_earth_modern', label: 'Desert Rammed-Earth Modern', style: 'Desert Contemporary', fn: dressed(buildDesertRammedEarthModern, 'home'), structures: ['house'], minEra: 4 },
  { id: 'japanese_minimalist_cedar', label: 'Japanese Minimalist Cedar Cube', style: 'Contemporary Japanese', fn: dressed(buildJapaneseMinimalistCedar, 'home'), structures: ['house'], minEra: 4 },
  { id: 'nordic_black_glass_cabin', label: 'Nordic Black-Clad Glass Cabin', style: 'Nordic Contemporary', fn: dressed(buildNordicBlackGlassCabin, 'home'), structures: ['house'], minEra: 4 },

  // Townhouses (10) — Age I: 1, Age II: 7, Age III: 2
  { id: 'brooklyn_limestone_brownstone', label: 'Brooklyn Limestone Brownstone', style: 'New York Brownstone', fn: dressed(buildBrooklynLimestoneBrownstone, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'sf_painted_victorian_row', label: 'San Francisco Painted Victorian Row', style: 'Italianate Row', fn: dressed(buildSfPaintedVictorianRow, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'paris_haussmann_terrace', label: 'Parisian Haussmann Corner Terrace', style: 'Haussmannian Terrace', fn: dressed(buildParisHaussmannTerrace, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'boston_bowfront_brick', label: 'Boston Bowfront Brick Rowhouse', style: 'Back Bay Bowfront', fn: dressed(buildBostonBowfrontBrick, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'bruges_stepped_guild_row', label: 'Bruges Stepped-Brick Guild Row', style: 'Flemish Crow-Step', fn: dressed(buildBrugesSteppedGuildRow, 'home'), structures: ['townhouse'], minEra: 1 },
  { id: 'lisbon_azulejo_rowhouse', label: 'Lisbon Azulejo Tile Rowhouse', style: 'Portuguese Pombaline', fn: dressed(buildLisbonAzulejoRowhouse, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'copenhagen_pastel_canal', label: 'Copenhagen Pastel Canal Row', style: 'Nordic Nyhavn Row', fn: dressed(buildCopenhagenPastelCanal, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'dublin_brick_fanlight', label: 'Dublin Brick Fanlight Terrace', style: 'Irish Georgian', fn: dressed(buildDublinBrickFanlight, 'home'), structures: ['townhouse'], minEra: 2 },
  { id: 'tokyo_pencil_townhome', label: 'Tokyo Narrow Pencil-Lot Townhome', style: 'Japanese Urban Infill', fn: dressed(buildTokyoPencilTownhome, 'home'), structures: ['townhouse'], minEra: 4 },
  { id: 'amsterdam_brick_glass_row', label: 'Amsterdam Brick-and-Glass Canal Row', style: 'Dutch Contemporary Row', fn: dressed(buildAmsterdamBrickGlassRow, 'home'), structures: ['townhouse'], minEra: 4 },

  // Villas (8) — Age I: 3, Age II: 2, Age III: 3
  { id: 'palladian_pedimented_villa', label: 'Palladian Pedimented Stone Villa', style: 'Venetian Palladian', fn: dressed(buildPalladianPedimentedVilla, 'home'), structures: ['villa'], minEra: 1 },
  { id: 'andalusian_hacienda_villa', label: 'Andalusian Whitewashed Hacienda', style: 'Spanish Hacienda', fn: dressed(buildAndalusianHaciendaVilla, 'home'), structures: ['villa'], minEra: 1 },
  { id: 'kyoto_tea_garden_estate', label: 'Kyoto Tea-Garden Estate', style: 'Sukiya-Zukuri Estate', fn: dressed(buildKyotoTeaGardenEstate, 'home'), structures: ['villa'], minEra: 1 },
  { id: 'hamptons_shingle_gambrel', label: 'Hamptons Shingle Gambrel Estate', style: 'Shingle Style Estate', fn: dressed(buildHamptonsShingleGambrel, 'home'), structures: ['villa'], minEra: 2 },
  { id: 'lake_como_lakeside_villa', label: 'Lake Como Terraced Lakeside Villa', style: 'Italian Neoclassical', fn: dressed(buildLakeComoLakesideVilla, 'home'), structures: ['villa'], minEra: 2 },
  { id: 'provencal_bastide_manor', label: 'Provençal Bastide Stone Manor', style: 'French Bastide', fn: dressed(buildProvencalBastideManor, 'home'), structures: ['villa'], minEra: 2 },
  { id: 'palm_springs_butterfly_villa', label: 'Palm Springs Mid-Century Butterfly Villa', style: 'Desert Modernism', fn: dressed(buildPalmSpringsButterflyVilla, 'home'), structures: ['villa'], minEra: 4 },
  { id: 'glass_pavilion_hillside_estate', label: 'Glass-Pavilion Infinity Hillside Estate', style: 'Ultra-Modern Estate', fn: dressed(buildGlassPavilionHillsideEstate, 'home'), structures: ['villa'], minEra: 4 },

  // Apartments (8) — Age II: 3, Age III: 5
  { id: 'milanese_loggia_flats', label: 'Milanese Loggia Terracotta Flats', style: 'Novecento Milanese', fn: dressed(buildMilaneseLoggiaFlats, 'home'), structures: ['apartment'], minEra: 3 },
  { id: 'barcelona_eixample_block', label: 'Barcelona Chamfered Eixample Block', style: 'Catalan Eixample', fn: dressed(buildBarcelonaEixampleBlock, 'home'), structures: ['apartment'], minEra: 3 },
  { id: 'ny_prewar_water_tower_flats', label: 'New York Pre-War Water-Tower Flats', style: 'Classic Pre-War Brick', fn: dressed(buildNyPrewarWaterTowerFlats, 'home'), structures: ['apartment'], minEra: 4 },
  { id: 'berlin_perimeter_plaster', label: 'Berlin Perimeter Plaster Block', style: 'Altbau Gründerzeit', fn: dressed(buildBerlinPerimeterPlaster, 'home'), structures: ['apartment'], minEra: 3 },
  { id: 'singapore_sky_breeze_tower', label: 'Singapore Tropical Sky-Breeze Tower', style: 'Tropical High-Rise', fn: dressed(buildSingaporeSkyBreezeTower, 'home'), structures: ['apartment'], minEra: 4 },
  { id: 'stockholm_pastel_courtyard', label: 'Stockholm Pastel Courtyard Flats', style: 'Nordic Classicism', fn: dressed(buildStockholmPastelCourtyard, 'home'), structures: ['apartment'], minEra: 3 },
  { id: 'tokyo_modular_micro_tower', label: 'Tokyo Modular Micro-Balcony Tower', style: 'Metabolist Contemporary', fn: dressed(buildTokyoModularMicroTower, 'home'), structures: ['apartment'], minEra: 4 },
  { id: 'curved_ribbon_waterfront_tower', label: 'Curved Ribbon-Balcony Waterfront Tower', style: 'Sculptural Contemporary', fn: dressed(buildCurvedRibbonWaterfrontTower, 'home'), structures: ['apartment'], minEra: 4 },
];
