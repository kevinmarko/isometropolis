/**
 * Residential Architecture Expansion Catalog (30 distinct 3D residential buildings).
 *
 * Covers single-family houses (11), urban townhouses (7), estates & villas (6), and
 * mid/high-rise apartment blocks (6) across style eras 2–5. Uses deterministic 2D lattice
 * anti-clustering (`stratifiedIndex` in `spatialVariety.ts`) so adjacent residential lots
 * never repeat the same design and every building stays aligned with the Living Inspector.
 *
 * Art-direction & renderer invariants (Art Director audited):
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`); zero per-building meshes.
 *   - Strict lot bounds (`[-hu + 0.02, hu - 0.02]` × `[-hv + 0.02, hv - 0.02]`), clean across 1x1..4x4 lots.
 *   - Zero coplanar face overlaps (`COPLANAR_STRICT = 2e-5`): distinct Y stacking (>= 0.004) and `clutter: false`.
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`, never emit `e > 0` when 0).
 *   - Daytime glass stays sleek reflective `f.b.g` via `dayGlassTint(base, WARM_LIT, on, 0.15)`; never baked yellow.
 *   - Residential emissive bands: 0.35–0.68 windows, 2.75–2.90 warm lanterns, 3.62 self-colored aqua pools.
 *   - Dark roofs/ironwork lifted >= #464e58 with crisp light eave/trim contrast; 5th-facade rooftops articulated.
 *   - Reserved random salt band: 541–559.
 */
import type { StructureType } from '../../types.ts';
import { effectiveDesignSeed } from '../../sim/designSeed.ts';
import { seededXY } from './designSeed.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { rgb, shade, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  balconyRow,
  bench,
  car,
  chimneyStack,
  cornice,
  cornerTurret,
  detail,
  emitFrontageProp,
  fence,
  fountain,
  gambrelRoof,
  hash01,
  lampPost,
  lawn,
  mansard,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  portico,
  steppedGable,
  stripedAwning,
  weatherCol,
  windowRows,
  windowedBlock,
  windowsAround,
  type Lot,
} from './kit.ts';
import { dayGlassTint, WARM_LIT, emitStrut } from './world/shared.ts';
import { archFace } from './heroKit.ts';
import type { LotBuilder } from './registry.ts';
import { stratifiedIndex } from './spatialVariety.ts';
import { cropBed, flowerPatch, groundPath, groundRect, shrub, stepStones } from './homeVariants.ts';
import { RESIDENTIAL_EXPANSION_2_VARIANTS } from './residentialExpansion2.ts';
import { RES_HOUSES_CATALOG } from './catalog/resHouses.ts';
import { RES_HOUSES2_CATALOG } from './catalog/resHouses2.ts';
import { RES_TOWNHOUSES_CATALOG } from './catalog/resTownhouses.ts';
import { RES_TOWNHOUSES2_CATALOG } from './catalog/resTownhouses2.ts';
import { RES_VILLAS_CATALOG } from './catalog/resVillas.ts';
import { RES_VILLAS2_CATALOG } from './catalog/resVillas2.ts';
import { RES_APARTMENTS_CATALOG } from './catalog/resApartments.ts';
import { RES_APARTMENTS2_CATALOG } from './catalog/resApartments2.ts';
import { mottled } from './catalog/mottleWindows.ts';
import { HOMES2_CATALOG } from './catalog/homes2.ts';
import { HOMES3_CATALOG } from './catalog/homes3.ts';

export interface ResidentialExpansionEntry {
  id: string;
  label: string;
  style: string;
  fn: LotBuilder;
  structures: readonly StructureType[];
  minEra: number;
  maxEra?: number;
}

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
const TURF_ROOF = rgb('#7a9e4c');
const ROSE = rgb('#e0607a');
const MARIGOLD = rgb('#f2c03c');
const LAVENDER = rgb('#a48ad8');
const DAISY = rgb('#f6f2e6');
const LEAF = rgb('#57903c');
const BOX_HEDGE = rgb('#3f7c35');

function mkCtx(lot: Lot, prime: number): RCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const seed = lot.tx * prime + lot.ty * 41;
  return {
    lot,
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed,
    rr: (k: number) => hash01(seed + k * 19, k * 31 + 7, 549),
  };
}

/** Emits a small steady architectural porch/lantern light (never flickers; dark when unpowered). */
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

// ============================================================================
// HOUSES (10 distinct single-family & neighborhood residences)
// ============================================================================

/** 1. Cape Cod Shingle Cottage: steep pitched roof with dormers, cedar clapboard, brick center chimney & picket yard. */
export function buildCapeCodCottage(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 107);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b944c')), 0);
  // Front stone walk (strictly above lawn at Y0 + 0.004)
  pad(f, -0.055, hv * 0.16, 0.055, hv - 0.03, wc(rgb('#b8b0a2')), Y0, 0.004);

  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const v0 = -hv * 0.68, v1 = hv * 0.24;
  const wall = wc(pick([rgb('#e8e4da'), rgb('#c8c2b4'), rgb('#b8c6ce'), rgb('#d6c6a8')], rr(1)));
  const trim = wc(rgb('#f4f1ea'));
  const roof = wc(pick([rgb('#8a5a44'), rgb('#5c7288'), rgb('#7b6a58')], rr(3)));
  const doorCol = wc(pick([rgb('#8c2d2d'), rgb('#386854'), rgb('#3a5a82')], rr(2)));

  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    winH: 0.044,
  }, seed);
  // Steep Cape Cod gable roof with dormers
  const roofH = Math.min(0.18, (v1 - v0) * 0.42);
  pitchedRoof(f, u0, v0, u1, v1, topY, roofH, roof, {
    kind: 'gable',
    overhang: 0.02,
    lit: activeLit,
    seed,
    trim,
    dormers: 2,
    chimney: true,
  });
  frontDoor(f, 0, v1, Y0 + 0.006, 0.056, 0.072, doorCol);
  porchLantern(f, 0.052, v1 + 0.014, Y0 + 0.068, activeLit);

  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.36, hu - 0.04, hv - 0.04, 0.036, trim, 0.14, Y0);
    f.tree(-hu * 0.66, hv * 0.56, 0.68, 0.18, false, Y0);
    if (!boarded) bench(f, hu * 0.5, hv * 0.54, true, Y0);
  });
  // cottage garden inside the picket fence
  if (!boarded) {
    for (const k of [-1, 1]) {
      flowerPatch(f, k * hu * 0.42, v1 + 0.05, 0.055, k < 0 ? ROSE : MARIGOLD, LEAF);
      shrub(f, k * 0.11, v1 + 0.045, 0.028, wc(BOX_HEDGE));
    }
    cropBed(f, hu * 0.24, hv * 0.46, hu * 0.72, hv * 0.72, wc(rgb('#7a5838')), LEAF, 3);
  }
}

/** 2. Alpine A-Frame Chalet: dramatic steep triangular timber roof, glazed gable prow, upper balcony & hearth chimney. */
export function buildAFrameChalet(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, rr } = mkCtx(lot, 109);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5c8246')), 0);
  const u0 = -hu * 0.7, u1 = hu * 0.7;
  const v0 = -hv * 0.68, v1 = hv * 0.28;
  const baseH = 0.045;
  const timber = wc(pick([rgb('#725036'), rgb('#845c3a'), rgb('#644730')], rr(1)));
  const roofCol = wc(pick([rgb('#4f7494'), rgb('#9a5038'), rgb('#4e7c58')], rr(2)));
  const deckCol = wc(rgb('#a47c52'));
  const trimCol = wc(rgb('#e6dfd0'));

  // Stone foundation plinth + front timber deck
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, baseH, wc(rgb('#7e7870')));
  f.rbox(f.b.s, u0 + 0.04, v1 + 0.004, u1 - 0.04, hv * 0.54, Y0, 0.028, deckCol);

  // Steep A-frame prism running along V (front/back glazed gables)
  const apexH = Math.min(0.36, (u1 - u0) * 0.54);
  const aY = Y0 + baseH + 0.002;
  const cu = (u0 + u1) * 0.5;
  // Left & right steep roof slopes (outward normals: -U/+Y and +U/+Y) + crisp ridge beam & bargeboards
  f.quad(f.b.s, [u0 - 0.025, aY, v0 - 0.02], [u0 - 0.025, aY, v1 + 0.02], [cu, aY + apexH, v1 + 0.02], [cu, aY + apexH, v0 - 0.02], roofCol);
  f.quad(f.b.s, [u1 + 0.025, aY, v1 + 0.02], [u1 + 0.025, aY, v0 - 0.02], [cu, aY + apexH, v0 - 0.02], [cu, aY + apexH, v1 + 0.02], shade(roofCol, 0.92));
  f.rbox(f.b.s, cu - 0.016, v0 - 0.024, cu + 0.016, v1 + 0.024, aY + apexH - 0.004, 0.018, trimCol);
  const bargeTopY = aY + apexH * (1 - 0.012 / (cu - (u0 - 0.025)));
  for (const bv of [v1 + 0.022, v0 - 0.022]) {
    emitStrut(f, f.b.s, [u0 - 0.025, aY + 0.002, bv], [cu - 0.012, bargeTopY, bv], 0.005, trimCol);
    emitStrut(f, f.b.s, [u1 + 0.025, aY + 0.002, bv], [cu + 0.012, bargeTopY, bv], 0.005, trimCol);
  }
  // Front & back timber gable walls
  f.tri(f.b.s, [u0, aY, v1], [u1, aY, v1], [cu, aY + apexH, v1], timber);
  f.tri(f.b.s, [u1, aY, v0], [u0, aY, v0], [cu, aY + apexH, v0], shade(timber, 0.92));

  // Sleek reflective daytime glass in f.b.g (warm glow at night via uNight shader)
  const winW = (u1 - u0) * 0.54;
  const gCol = dayGlassTint(wc(rgb('#536e82')), WARM_LIT, activeLit > 0, 0.15);
  const gEmis = activeLit > 0 ? 0.52 : 0;
  f.face(f.b.g, cu, v1, 0, 1, -winW * 0.5, winW * 0.5, aY + 0.015, aY + apexH * 0.44, gCol, gEmis, 0.005);
  f.face(f.b.g, cu, v1, 0, 1, -winW * 0.28, winW * 0.28, aY + apexH * 0.5, aY + apexH * 0.78, gCol, gEmis, 0.005);
  // Rear (-v) chalet loft glazing so both elevations feel lived-in
  f.face(f.b.g, cu, v0, 0, -1, -winW * 0.36, winW * 0.36, aY + 0.02, aY + apexH * 0.4, gCol, gEmis, 0.005);
  // Crisp horizontal transom, cantilevered timber loft balcony & vertical timber mullions proud of glazing
  f.rbox(f.b.s, cu - winW * 0.52, v1 + 0.004, cu + winW * 0.52, v1 + 0.016, aY + apexH * 0.45, 0.016, trimCol);
  balconyRow(f, cu - winW * 0.36, cu + winW * 0.36, v1 + 0.018, aY + apexH * 0.45 + 0.002, 0.054, deckCol, timber, false, 0);
  for (const mu of [-winW * 0.22, 0, winW * 0.22]) {
    f.rbox(f.b.s, cu + mu - 0.006, v1 + 0.006, cu + mu + 0.006, v1 + 0.014, aY + 0.016, apexH * 0.425, trimCol);
  }
  f.rbox(f.b.s, cu - 0.006, v1 + 0.006, cu + 0.006, v1 + 0.014, aY + apexH * 0.49, apexH * 0.28, trimCol);
  // Stone fireplace chimney on +u flank
  chimneyStack(f, u1 - 0.08, (v0 + v1) * 0.5, aY + apexH * 0.35, apexH * 0.72, wc(rgb('#78726a')), 0.036, !boarded && activeLit > 0);
  porchLantern(f, cu - winW * 0.48, v1 + 0.02, aY + 0.06, activeLit);

  detail(f, () => {
    // Timber deck railings (left/right & split front rail with center entry steps)
    const deckTop = Y0 + 0.03;
    const dU0 = u0 + 0.045, dU1 = u1 - 0.045, dV1 = hv * 0.535;
    f.rbox(f.b.s, dU0, dV1 - 0.01, cu - 0.075, dV1, deckTop + 0.022, 0.008, timber);
    f.rbox(f.b.s, cu + 0.075, dV1 - 0.01, dU1, dV1, deckTop + 0.022, 0.008, timber);
    for (const pu of [dU0 + 0.006, cu - 0.08, cu + 0.08, dU1 - 0.006]) {
      f.box(f.b.s, pu, deckTop, dV1 - 0.005, 0.01, 0.024, 0.01, timber);
    }
    // Entry steps down to lawn + stacked firewood rack beside deck
    f.rbox(f.b.s, cu - 0.068, hv * 0.544, cu + 0.068, hv * 0.59, Y0 + 0.014, 0.012, deckCol);
    f.rbox(f.b.s, cu - 0.068, hv * 0.592, cu + 0.068, hv * 0.635, Y0, 0.012, deckCol);
    f.rbox(f.b.s, u0 + 0.05, v1 + 0.03, u0 + 0.13, v1 + 0.085, deckTop, 0.024, wc(rgb('#8c623d')));
    f.tree(-hu * 0.72, hv * 0.62, 0.72, 0.22, true, Y0);
    f.tree(hu * 0.72, hv * 0.58, 0.66, 0.2, true, Y0);
    f.tree(-hu * 0.72, -hv * 0.62, 0.62, 0.19, true, Y0);
    if (!boarded) bench(f, cu + winW * 0.24, hv * 0.42, true, deckTop);
  });
}

/** 3. New England Saltbox House: asymmetric cat-slide roof sweeping low in rear, clapboard walls, central stack. */
export function buildSaltboxColonial(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 113);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6f9650')), 0);
  const u0 = -hu * 0.72, u1 = hu * 0.72;
  const vFront = hv * 0.3, vMid = -hv * 0.14, vBack = -hv * 0.68;
  const wall = wc(pick([rgb('#dcd5c4'), rgb('#b8c2be'), rgb('#c9a679'), rgb('#d6c6b2')], rr(1)));
  const trim = wc(rgb('#f2eee4'));
  const roof = wc(rgb('#88503c'));

  // 2-storey front block + 1-storey rear lean-to (separated cleanly so inner faces never z-fight)
  const frontTop = windowedBlock(f, u0, vMid + 0.012, u1, vFront, Y0, 2, {
    wall,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  const backTop = Y0 + FLOOR_H;
  f.rbox(f.b.s, u0, vBack, u1, vMid + 0.01, Y0, FLOOR_H, wall, { top: roof });
  windowRows(f, u0, vBack, u1, vMid + 0.01, 2, [Y0 + 0.026], seed + 19, { lit: activeLit, winH: 0.04 });

  // Asymmetric saltbox roof slopes meeting at ridge above front block + crisp white ridge beam
  const ridgeV = (vMid + vFront) * 0.5;
  const ridgeY = frontTop + 0.11;
  f.quad(f.b.s, [u0 - 0.018, frontTop + 0.004, vFront + 0.018], [u1 + 0.018, frontTop + 0.004, vFront + 0.018], [u1 + 0.018, ridgeY, ridgeV], [u0 - 0.018, ridgeY, ridgeV], roof);
  f.quad(f.b.s, [u1 + 0.018, backTop + 0.004, vBack - 0.018], [u0 - 0.018, backTop + 0.004, vBack - 0.018], [u0 - 0.018, ridgeY, ridgeV], [u1 + 0.018, ridgeY, ridgeV], shade(roof, 0.92));
  f.rbox(f.b.s, u0 - 0.02, ridgeV - 0.012, u1 + 0.02, ridgeV + 0.012, ridgeY - 0.004, 0.014, trim);
  // Left & right gable end triangles (slightly inset from wall plane to avoid z-fighting)
  f.tri(f.b.s, [u0 + 0.004, frontTop + 0.003, vFront], [u0 + 0.004, ridgeY, ridgeV], [u0 + 0.004, frontTop + 0.003, vMid + 0.012], wall);
  f.tri(f.b.s, [u0 + 0.004, backTop + 0.003, vBack], [u0 + 0.004, frontTop + 0.003, vMid + 0.012], [u0 + 0.004, ridgeY, ridgeV], wall);
  f.tri(f.b.s, [u1 - 0.004, frontTop + 0.003, vMid + 0.012], [u1 - 0.004, ridgeY, ridgeV], [u1 - 0.004, frontTop + 0.003, vFront], shade(wall, 0.94));
  f.tri(f.b.s, [u1 - 0.004, ridgeY, ridgeV], [u1 - 0.004, frontTop + 0.003, vMid + 0.012], [u1 - 0.004, backTop + 0.003, vBack], shade(wall, 0.94));

  // Central colonial brick chimney (core shaft visible at far zoom)
  f.box(f.b.s, 0, ridgeY - 0.01, ridgeV, 0.044, 0.095, 0.044, wc(rgb('#8c4938')));
  chimneyStack(f, 0, ridgeV, ridgeY + 0.05, 0.045, wc(rgb('#8c4938')), 0.032, !boarded && activeLit > 0);
  frontDoor(f, 0, vFront, Y0 + 0.004, 0.056, 0.072, wc(rgb('#446054')));
  porchLantern(f, 0.056, vFront + 0.014, Y0 + 0.068, activeLit);

  detail(f, () => {
    pad(f, -0.05, vFront + 0.01, 0.05, hv - 0.03, wc(rgb('#aba395')), Y0, 0.004);
    f.tree(hu * 0.66, hv * 0.62, 0.65, 0.18, false, Y0);
  });
  // flagged walk, herb beds and a flower border
  stepStones(f, 0, vFront + 0.03, 0, hv - 0.04, 6, wc(rgb('#cfc7b6')), 0.026);
  if (!boarded) {
    cropBed(f, -hu * 0.74, hv * 0.46, -hu * 0.2, hv * 0.8, wc(rgb('#7a5838')), LEAF, 4);
    for (const k of [-1, 1]) flowerPatch(f, k * hu * 0.45, vFront + 0.05, 0.05, k < 0 ? LAVENDER : ROSE, LEAF);
    for (let i = 0; i < 3; i++) shrub(f, hu * (0.3 + i * 0.18), hv * 0.82, 0.026, wc(BOX_HEDGE));
  }
}

/** 4. Santa Fe Adobe Casita: warm ochre stepped parapet stucco, protruding timber vigas, turquoise portal & courtyard wall. */
export function buildAdobePuebloHome(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 127);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8b08a')), 0, Y0);
  const adobe = wc(pick([rgb('#cc8f60'), rgb('#d6a272'), rgb('#bf7e52'), rgb('#d1986a')], rr(1)));
  const adobeTop = shade(adobe, 0.88);
  const turq = wc(rgb('#2b8c8e'));
  const timber = wc(rgb('#6b482e'));

  // Main stepped adobe volume + higher rear studio tier
  const u0 = -hu * 0.74, u1 = hu * 0.74;
  const v0 = -hv * 0.7, v1 = hv * 0.18;
  const h1 = FLOOR_H * 1.15;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, adobe, { top: adobeTop });
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h1 + 0.004, 0.026, 0.018, adobe);

  // Upper stepped second-level studio room + tapered kiva chimney
  const su0 = -hu * 0.56, su1 = hu * 0.24, sv0 = v0 + 0.04, sv1 = v0 + (v1 - v0) * 0.56;
  const h2 = FLOOR_H * 0.92;
  const y2 = Y0 + h1 + 0.004;
  f.rbox(f.b.s, su0, sv0, su1, sv1, y2, h2, adobe, { top: adobeTop });
  parapet(f, su0 + 0.01, sv0 + 0.01, su1 - 0.01, sv1 - 0.01, y2 + h2 + 0.004, 0.022, 0.015, adobe);
  f.cyl(f.b.s, su0 + 0.08, y2 + h2 + 0.004, sv0 + 0.08, 0.036, 0.068, adobe, 8, 0.022);

  // Recessed warm windows on front & flanks
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.026], seed, { lit: activeLit, winH: 0.046 }, [0, 1, 3]);
  windowsAround(f, su0, sv0, su1, sv1, [y2 + 0.02], seed + 19, { lit: activeLit, winH: 0.042 }, [0, 1, 3]);
  // Turquoise door + shaded wooden portal porch
  frontDoor(f, 0, v1, Y0 + 0.004, 0.058, 0.074, turq);
  f.rbox(f.b.s, -hu * 0.44, v1 + 0.004, hu * 0.44, v1 + 0.14, Y0 + h1 * 0.74, 0.016, timber);
  for (const pu of [-hu * 0.4, hu * 0.4]) {
    f.box(f.b.s, pu, Y0, v1 + 0.12, 0.02, h1 * 0.74, 0.02, timber);
  }
  porchLantern(f, 0.06, v1 + 0.018, Y0 + 0.068, activeLit);

  // Timber shade ramada on +u lower roof terrace + diagonal pueblo ladder to upper studio
  const ramU0 = su1 + 0.04, ramU1 = u1 - 0.045;
  const ramV0 = v0 + 0.06, ramV1 = v1 - 0.06;
  const ramH = 0.064;
  for (const pu of [ramU0 + 0.008, ramU1 - 0.008]) {
    for (const pv of [ramV0 + 0.008, ramV1 - 0.008]) {
      f.box(f.b.s, pu, y2, pv, 0.012, ramH, 0.012, timber);
    }
  }
  f.rbox(f.b.s, ramU0, ramV0 + 0.002, ramU0 + 0.014, ramV1 - 0.002, y2 + ramH + 0.001, 0.01, timber);
  f.rbox(f.b.s, ramU1 - 0.014, ramV0 + 0.002, ramU1, ramV1 - 0.002, y2 + ramH + 0.001, 0.01, timber);
  for (let i = 0; i < 4; i++) {
    const lv = ramV0 + 0.018 + i * ((ramV1 - ramV0 - 0.036) / 3);
    f.rbox(f.b.s, ramU0 - 0.008, lv - 0.007, ramU1 + 0.008, lv + 0.007, y2 + ramH + 0.013, 0.008, shade(timber, 1.12));
  }
  const ladU = su1 - 0.05;
  for (const du of [-0.014, 0.014]) {
    emitStrut(f, f.b.s, [ladU + du, y2 + 0.004, sv1 + 0.062], [ladU + du, y2 + h2 + 0.042, sv1 + 0.012], 0.004, timber);
  }

  // Protruding timber viga beams, ladder rungs, terracotta planters & courtyard adobe wall
  detail(f, () => {
    for (let i = 0; i < 5; i++) {
      const vu = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 4);
      f.box(f.b.s, vu, Y0 + h1 - 0.018, v1 + 0.016, 0.016, 0.016, 0.032, timber);
    }
    for (let r = 1; r <= 4; r++) {
      const t = r / 5;
      const ry = y2 + 0.004 + t * (h2 + 0.028);
      const rv = sv1 + 0.062 - t * 0.048;
      emitStrut(f, f.b.s, [ladU - 0.014, ry, rv], [ladU + 0.014, ry, rv], 0.0028, shade(timber, 1.1));
    }
    const terraPot = wc(rgb('#b85c3a'));
    emitFrontageProp(f, -hu * 0.28, v1 + 0.08, Y0, 'planter', terraPot);
    emitFrontageProp(f, hu * 0.28, v1 + 0.08, Y0, 'planter', terraPot);
    fence(f, -hu * 0.78, v1 + 0.18, hu * 0.78, hv - 0.05, 0.044, adobe, 0.18, Y0);
    if (!boarded) bench(f, -hu * 0.5, hv * 0.56, true, Y0);
  });
  // flagstones to the portal, desert planting inside the adobe wall
  stepStones(f, 0, v1 + 0.04, 0, hv - 0.06, 5, wc(rgb('#dcc8a0')), 0.028);
  if (!boarded) {
    for (const k of [-1, 1]) flowerPatch(f, k * hu * 0.55, hv * 0.62, 0.05, rgb('#d8583c'), rgb('#7f9a5a'));
    shrub(f, hu * 0.3, hv * 0.72, 0.03, wc(rgb('#6f9268')), 0.07);
  }
}

/** 5. Kyoto Timber Machiya: dark cedar lattice facade, overlapping tiled eaves (hisashi), stone lantern & pebble court. */
export function buildJapaneseMachiya(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 131);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bfb49c')), 0, Y0);
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.74, v1 = hv * 0.42;
  const cedar = wc(rgb('#5e4a3b'));
  const plaster = wc(rgb('#e8e2d4'));
  const tile = wc(rgb('#586c80'));
  const eaveTrim = wc(rgb('#d8d0be'));

  const h1 = FLOOR_H * 0.96;
  const h2 = FLOOR_H * 0.88;
  // Ground cedar timber level + upper white plaster level
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, cedar);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0 + h1 + 0.002, h2, plaster, { top: tile });

  // Secondary lower pent-roof eaves (hisashi) projecting over street front
  f.quad(f.b.s, [u0 - 0.015, Y0 + h1 - 0.015, v1 + 0.08], [u1 + 0.015, Y0 + h1 - 0.015, v1 + 0.08], [u1 + 0.015, Y0 + h1 + 0.018, v1 + 0.004], [u0 - 0.015, Y0 + h1 + 0.018, v1 + 0.004], tile);
  // Main sweeping kawara gable roof with crisp pale eave/ridge contrast
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h1 + h2 + 0.004, 0.11, tile, { kind: 'gable', overhang: 0.032, trim: eaveTrim });
  f.rbox(f.b.s, u0 - 0.03, (v0 + v1) * 0.5 - 0.012, u1 + 0.03, (v0 + v1) * 0.5 + 0.012, Y0 + h1 + h2 + 0.11, 0.016, eaveTrim);

  // Subtle shoji paper screen in f.b.g (off-white by day, warm amber glow at night)
  const shojiCol = dayGlassTint(wc(rgb('#d4cbb8')), WARM_LIT, activeLit > 0, 0.15);
  const shojiEmis = activeLit > 0 ? 0.56 : 0;
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, Y0 + 0.014, Y0 + h1 - 0.018, shojiCol, shojiEmis, 0.004);
  windowsAround(f, u0, v0, u1, v1, [Y0 + h1 + 0.022], seed, { lit: activeLit, winH: 0.042 }, [0, 1, 3]);
  // Warm entry noren lantern
  porchLantern(f, -hu * 0.5, v1 + 0.045, Y0 + h1 - 0.04, activeLit);

  detail(f, () => {
    // Vertical cedar koshi lattice slats proud of shoji
    for (let i = 0; i < 6; i++) {
      const lu = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 5);
      f.box(f.b.s, lu, Y0 + 0.008, v1 + 0.01, 0.008, h1 - 0.022, 0.008, cedar);
    }
    // Stone garden lantern (tōrō) & maple shrub
    f.cyl(f.b.s, hu * 0.58, Y0, hv * 0.68, 0.018, 0.055, wc(rgb('#88847c')), 6);
    f.tree(-hu * 0.6, hv * 0.68, 0.52, 0.15, false, Y0);
  });
  // moss garden with raked gravel and stepping stones
  groundRect(f, -hu + 0.07, v1 + 0.1, -hu * 0.2, hv - 0.06, wc(rgb('#6f8f4a')), 1);
  groundRect(f, hu * 0.22, v1 + 0.1, hu - 0.07, hv - 0.06, wc(rgb('#e0d8c0')), 1);
  for (let i = 0; i < 3; i++) groundRect(f, hu * 0.24, v1 + 0.13 + i * 0.075, hu - 0.09, v1 + 0.145 + i * 0.075, wc(rgb('#cbc0a4')), 3);
  stepStones(f, 0, v1 + 0.09, 0, hv - 0.03, 5, wc(rgb('#8c8a82')), 0.028);
  if (!boarded) for (let i = 0; i < 3; i++) shrub(f, -hu * (0.34 + i * 0.16), hv * (0.6 + (i % 2) * 0.16), 0.028, wc(shade(BOX_HEDGE, 0.95 + i * 0.1)));
}

/** 6. Nordic Grass-Roof Cabin: red-ochre timber walls, crisp white trim, lush turf roof & firewood veranda. */
export function buildNordicSodCottage(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 137);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5d8645')), 0);
  const u0 = -hu * 0.72, u1 = hu * 0.72, v0 = -hv * 0.62, v1 = hv * 0.22;
  const falu = wc(pick([rgb('#9e362c'), rgb('#c48c32'), rgb('#3d5a73'), rgb('#536b54')], rr(1)));
  const trim = wc(rgb('#f2efe8'));

  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: falu,
    trim,
    roof: TURF_ROOF,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  // Warm olive-meadow sod gable roof framed by crisp birch-white bargeboards & ridge beam
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, wc(TURF_ROOF), { kind: 'gable', overhang: 0.026, trim });
  f.rbox(f.b.s, u0 - 0.026, (v0 + v1) * 0.5 - 0.012, u1 + 0.026, (v0 + v1) * 0.5 + 0.012, topY + 0.106, 0.016, trim);
  chimneyStack(f, -hu * 0.35, (v0 + v1) * 0.5, topY + 0.06, 0.08, wc(rgb('#6b6862')), 0.026, !boarded && activeLit > 0);
  // Timber veranda porch with birch-white posts & sloped shelter hood
  const porchU0 = u0 + 0.06, porchU1 = u1 - 0.06, porchV1 = v1 + 0.16;
  const timberCol = wc(rgb('#8f6842'));
  f.rbox(f.b.s, porchU0, v1 + 0.004, porchU1, porchV1, Y0, 0.02, wc(rgb('#9b744c')));
  f.quad(
    f.b.s,
    [porchU0 - 0.01, topY - 0.032, porchV1 + 0.018],
    [porchU1 + 0.01, topY - 0.032, porchV1 + 0.018],
    [porchU1 + 0.01, topY - 0.004, v1 + 0.004],
    [porchU0 - 0.01, topY - 0.004, v1 + 0.004],
    wc(TURF_ROOF)
  );
  f.rbox(f.b.s, porchU0 - 0.012, porchV1 + 0.004, porchU1 + 0.012, porchV1 + 0.02, topY - 0.04, 0.01, trim);
  for (const pu of [porchU0 + 0.016, -0.07, 0.07, porchU1 - 0.016]) {
    f.box(f.b.s, pu, Y0 + 0.022, porchV1 - 0.01, 0.013, topY - Y0 - 0.062, 0.013, trim);
  }
  // Birch-white window shutter accents flanking front windows
  for (const su of [u0 + 0.1, u1 - 0.1]) {
    f.rbox(f.b.s, su - 0.012, v1 + 0.005, su + 0.012, v1 + 0.012, Y0 + 0.026, 0.044, trim);
  }
  frontDoor(f, 0, v1, Y0 + 0.022, 0.056, 0.072, trim);
  porchLantern(f, 0.06, v1 + 0.018, Y0 + 0.078, activeLit);

  detail(f, () => {
    // Veranda railings, entry step, firewood rack & wildflower meadow tufts on sod roof
    f.rbox(f.b.s, porchU0 + 0.014, porchV1 - 0.016, -0.072, porchV1 - 0.006, Y0 + 0.046, 0.008, trim);
    f.rbox(f.b.s, 0.072, porchV1 - 0.016, porchU1 - 0.014, porchV1 - 0.006, Y0 + 0.046, 0.008, trim);
    f.rbox(f.b.s, -0.062, porchV1 + 0.004, 0.062, porchV1 + 0.046, Y0, 0.012, timberCol);
    f.rbox(f.b.s, porchU0 + 0.026, v1 + 0.024, porchU0 + 0.1, v1 + 0.07, Y0 + 0.022, 0.026, wc(rgb('#7e5735')));
    for (const [tu, tv, c] of [
      [-hu * 0.25, v0 + (v1 - v0) * 0.28, wc(rgb('#c8a846'))],
      [hu * 0.22, v0 + (v1 - v0) * 0.72, wc(rgb('#88ab58'))],
      [hu * 0.38, v0 + (v1 - v0) * 0.34, wc(rgb('#d89c62'))],
    ] as const) {
      f.box(f.b.s, tu, topY + 0.062, tv, 0.036, 0.014, 0.028, c);
    }
    f.tree(-hu * 0.68, hv * 0.62, 0.66, 0.21, true, Y0);
    f.tree(hu * 0.66, -hv * 0.62, 0.6, 0.19, true, Y0);
    if (!boarded) bench(f, hu * 0.35, v1 + 0.09, true, Y0 + 0.022);
  });
  // worn path to the steps, meadow flowers in the yard
  groundPath(f, 0, porchV1 + 0.05, 0, hv - 0.03, 0.08, wc(rgb('#c4b08a')));
  if (!boarded) {
    for (const [pu, pv, col] of [[-0.42, 0.7, DAISY], [0.4, 0.74, MARIGOLD], [-0.16, 0.82, LAVENDER], [0.82, 0.18, DAISY]] as const) flowerPatch(f, pu * hu, pv * hv, 0.05, col, LEAF);
  }
}

/** 7. Queen Anne Turret House: pastel clapboard, wrap-around veranda, octagonal corner witch-hat turret. */
export function buildVictorianQueenAnne(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 139);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#68944a')), 0);
  const u0 = -hu * 0.7, u1 = hu * 0.72, v0 = -hv * 0.68, v1 = hv * 0.28;
  const wall = wc(pick([rgb('#d4a6b4'), rgb('#9ab8ae'), rgb('#dec48c'), rgb('#a4b4cf'), rgb('#c9a490')], rr(1)));
  const trim = wc(rgb('#f4efe4'));
  const roof = wc(rgb('#7c4a5c'));

  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roof, { kind: 'hip', overhang: 0.02, trim });
  f.box(f.b.s, -hu * 0.42, topY + 0.04, (v0 + v1) * 0.5, 0.036, 0.11, 0.036, wc(rgb('#964b3a')));
  // Signature corner witch-hat octagonal turret at (+u, +v) corner
  cornerTurret(f, u1 - 0.04, v1 - 0.04, Y0, topY - Y0 + 0.06, Math.min(0.11, hu * 0.22), wall, trim, roof, activeLit, seed + 23, true);
  // Front wrap veranda
  f.rbox(f.b.s, u0, v1 + 0.004, u1 - 0.12, v1 + 0.14, Y0, 0.02, wc(rgb('#8c7056')));
  f.rbox(f.b.s, u0 - 0.01, v1 + 0.004, u1 - 0.11, v1 + 0.15, Y0 + FLOOR_H * 0.94, 0.014, roof);
  porchLantern(f, -hu * 0.18, v1 + 0.02, Y0 + FLOOR_H * 0.78, activeLit);

  detail(f, () => {
    for (const pu of [u0 + 0.03, (u0 + u1 - 0.14) * 0.5, u1 - 0.14]) {
      f.box(f.b.s, pu, Y0 + 0.02, v1 + 0.12, 0.014, FLOOR_H * 0.92, 0.014, trim);
    }
    fence(f, -hu + 0.04, hv * 0.44, hu - 0.04, hv - 0.04, 0.034, trim, 0.16, Y0);
  });
  // front walk and rose borders along the veranda
  groundPath(f, -hu * 0.18, v1 + 0.15, 0, hv - 0.04, 0.08, wc(rgb('#cfc2ac')));
  if (!boarded) {
    for (const k of [-1, 1]) {
      flowerPatch(f, k * hu * 0.5 - 0.04, v1 + 0.2, 0.055, k < 0 ? ROSE : DAISY, LEAF);
      shrub(f, k * hu * 0.78, hv * 0.62, 0.034, wc(BOX_HEDGE));
    }
  }
}

/** 8. Mid-Century Split-Level Home: staggered two-height low-pitch roofs, clerestory ribbon windows & carport. */
export function buildMidCenturySplitLevel(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 149);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9650')), 0);
  const cream = wc(rgb('#ebe6da'));
  const cedar = wc(rgb('#9b6b43'));
  const accent = wc(pick([rgb('#d46a44'), rgb('#3a8a88'), rgb('#d8a63c'), rgb('#4c749e')], rr(1)));
  const roof = wc(rgb('#8a7a68'));

  // Left 2-level split wing + crisp white fascia rim + framed skylight
  const lu0 = -hu * 0.8, lu1 = hu * 0.06, lv0 = -hv * 0.68, lv1 = hv * 0.24;
  const hLeft = FLOOR_H * 1.65;
  f.rbox(f.b.s, lu0, lv0, lu1, lv1, Y0, hLeft, cream, { top: roof });
  f.rbox(f.b.s, lu0 - 0.025, lv0 - 0.025, lu1 + 0.025, lv1 + 0.025, Y0 + hLeft + 0.002, 0.016, cream, { top: roof });
  f.rbox(f.b.g, lu0 + 0.1, lv0 + 0.14, lu1 - 0.12, lv1 - 0.14, Y0 + hLeft + 0.02, 0.016, dayGlassTint(wc(rgb('#588096')), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.42 : 0 });
  windowsAround(f, lu0, lv0, lu1, lv1, [Y0 + 0.026, Y0 + FLOOR_H * 0.96], seed, { lit: activeLit, winH: 0.04 }, [0, 2, 3]);

  // Right lower living wing + stone hearth chimney rising through split seam
  const ru0 = hu * 0.08, ru1 = hu * 0.82, rv0 = -hv * 0.56, rv1 = hv * 0.36;
  const hRight = FLOOR_H * 1.05;
  f.rbox(f.b.s, ru0, rv0, ru1, rv1, Y0, hRight, cedar, { top: roof });
  f.rbox(f.b.s, ru0 - 0.02, rv0 - 0.02, ru1 + 0.02, rv1 + 0.02, Y0 + hRight + 0.002, 0.014, cream, { top: roof });
  f.box(f.b.s, hu * 0.07, Y0 + hRight + 0.018, -hv * 0.22, 0.052, hLeft - hRight + 0.09, 0.068, wc(rgb('#888278')));
  windowsAround(f, ru0, rv0, ru1, rv1, [Y0 + 0.024], seed + 13, { lit: activeLit, winH: 0.046 }, [0, 1, 2]);
  frontDoor(f, (lu0 + lu1) * 0.5, lv1, Y0 + 0.004, 0.056, 0.072, accent);
  porchLantern(f, lu1 - 0.06, lv1 + 0.016, Y0 + 0.068, activeLit);

  // Cantilevered Mid-Century cream-fascia carport over driveway on slim steel pipe columns
  const cpV0 = rv1 + 0.024, cpV1 = hv * 0.78;
  f.rbox(f.b.s, ru0 - 0.01, cpV0, ru1 + 0.02, cpV1, Y0 + hRight - 0.012, 0.014, cream, { top: roof });
  for (const pu of [ru0 + 0.03, ru1 - 0.03]) {
    f.cyl(f.b.m, pu, Y0 + 0.004, cpV1 - 0.03, 0.008, hRight - 0.018, wc(rgb('#5c646d')), 6);
  }

  // Driveway pad + parked vintage sedan
  pad(f, ru0 + 0.02, rv1 + 0.01, ru1 - 0.02, hv - 0.03, wc(rgb('#a8a59e')), Y0, 0.004);
  detail(f, () => {
    // Aluminum skylight curb & muntins + retro breeze-block privacy screen flanking entry
    const skY = Y0 + hLeft + 0.037;
    f.rbox(f.b.m, (lu0 + lu1) * 0.5 - 0.006, lv0 + 0.14, (lu0 + lu1) * 0.5 + 0.006, lv1 - 0.14, skY, 0.006, wc(rgb('#b8c0c8')));
    f.rbox(f.b.s, lu0 + 0.04, lv1 + 0.06, lu0 + 0.14, lv1 + 0.078, Y0, 0.068, cream);
    if (!boarded) car(f, (ru0 + ru1) * 0.5, hv * 0.62, false, accent, Y0 + 0.004);
    f.tree(-hu * 0.64, hv * 0.62, 0.6, 0.16, false, Y0);
  });
  // flagstones to the door and a planted rock bed
  stepStones(f, (lu0 + lu1) * 0.5, lv1 + 0.11, (lu0 + lu1) * 0.5, hv - 0.04, 4, wc(rgb('#dcd4c2')), 0.03);
  if (!boarded) {
    for (let i = 0; i < 3; i++) shrub(f, -hu * 0.78 + i * 0.07, lv1 + 0.06, 0.028, wc(shade(BOX_HEDGE, 0.9 + i * 0.12)));
    flowerPatch(f, -hu * 0.22, hv * 0.7, 0.06, MARIGOLD, LEAF);
  }
}

/** 9. Coastal Veranda Beach House: elevated timber pilings, breezy turquoise siding, wrap sun deck & tin hip roof. */
export function buildCoastalStiltBungalow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 151);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8c89e')), 0, Y0);
  const u0 = -hu * 0.74, u1 = hu * 0.74, v0 = -hv * 0.66, v1 = hv * 0.34;
  const deckY = Y0 + 0.088;
  const timber = wc(rgb('#8c6b48'));
  const wall = wc(pick([rgb('#8ec4c8'), rgb('#f0ece2'), rgb('#a4c8d8'), rgb('#e8d4a6')], rr(1)));
  const trim = wc(rgb('#f6f4ee'));
  const roof = wc(rgb('#6e808c'));

  // Elevated pilings
  for (const pu of [u0 + 0.05, 0, u1 - 0.05]) {
    for (const pv of [v0 + 0.05, v1 - 0.05]) {
      f.box(f.b.s, pu, Y0, pv, 0.024, deckY - Y0, 0.024, timber);
    }
  }
  // Elevated wrap-around veranda deck
  f.rbox(f.b.s, u0, v0, u1, v1, deckY, 0.016, wc(rgb('#b8946a')));
  // Raised breezy living box + standing-seam hip roof
  const topY = windowedBlock(f, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.12, deckY + 0.018, 1, {
    wall,
    trim,
    roof,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, topY, 0.1, roof, { kind: 'hip', overhang: 0.03, trim });
  // Coastal ridge cupola vent
  f.rbox(f.b.s, -0.045, -hv * 0.22, 0.045, -hv * 0.12, topY + 0.088, 0.036, trim);
  f.hip(f.b.s, 0, topY + 0.126, -hv * 0.17, 0.11, 0.11, 0.03, roof);
  porchLantern(f, 0, v1 - 0.1, deckY + 0.08, activeLit);

  detail(f, () => {
    // Entry deck stairs & palm-style coastal shrubs
    for (let s = 0; s < 3; s++) {
      f.rbox(f.b.s, -0.08, v1 + 0.01 + s * 0.045, 0.08, v1 + 0.05 + s * 0.045, deckY - (s + 1) * 0.026, 0.014, timber);
    }
    if (!boarded) bench(f, -hu * 0.36, v1 - 0.05, true, deckY + 0.018);
    f.tree(-hu * 0.68, hv * 0.68, 0.56, 0.16, false, Y0);
    f.tree(hu * 0.68, hv * 0.66, 0.52, 0.15, false, Y0);
  });
  // boardwalk to the steps, dune grass and beach towels
  groundPath(f, 0, v1 + 0.15, 0, hv - 0.03, 0.09, wc(rgb('#bd9a6c')));
  if (!boarded) {
    for (let i = 0; i < 6; i++) shrub(f, (i % 2 ? 1 : -1) * (hu - 0.09 - (i % 3) * 0.04), -hv * 0.5 + i * hv * 0.2, 0.022, wc(rgb('#a4ac5c')), 0.055);
    groundRect(f, -hu * 0.51, hv * 0.62, -hu * 0.43, hv * 0.84, wc(rgb('#d8583c')), 2);
    groundRect(f, hu * 0.38, hv * 0.62, hu * 0.46, hv * 0.84, wc(rgb('#2f8aa0')), 2);
  }
}

/** 10. Modern Courtyard Atrium Home: minimalist limestone-and-cedar U-pavilion wrapping a lit reflecting pool. */
export function buildCourtyardAtriumHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 157);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d2c4a6')), 0, Y0);
  const stone = wc(rgb('#e6e0d4'));
  const cedar = wc(rgb('#8c613c'));
  const darkRoof = wc(rgb('#a2907a'));

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.66;
  const hMain = FLOOR_H * 1.3;
  const backV1 = v0 + (v1 - v0) * 0.42;
  const wingW = (u1 - u0) * 0.28;
  // Back bar + two flanking U-wings around open central courtyard, each with crisp stone parapets
  f.rbox(f.b.s, u0, v0, u1, backV1, Y0, hMain, stone, { top: darkRoof });
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, backV1 - 0.01, Y0 + hMain + 0.004, 0.022, 0.014, stone);
  f.rbox(f.b.g, -hu * 0.32, v0 + 0.08, hu * 0.32, backV1 - 0.08, Y0 + hMain + 0.004, 0.018, dayGlassTint(wc(rgb('#58849a')), WARM_LIT, activeLit > 0, 0.15), { e: activeLit > 0 ? 0.42 : 0 });

  f.rbox(f.b.s, u0, backV1 + 0.004, u0 + wingW, v1, Y0, FLOOR_H * 1.05, cedar, { top: darkRoof });
  parapet(f, u0 + 0.01, backV1 + 0.014, u0 + wingW - 0.01, v1 - 0.01, Y0 + FLOOR_H * 1.05 + 0.004, 0.018, 0.012, stone);
  f.rbox(f.b.s, u1 - wingW, backV1 + 0.004, u1, v1, Y0, FLOOR_H * 1.05, stone, { top: darkRoof });
  parapet(f, u1 - wingW + 0.01, backV1 + 0.014, u1 - 0.01, v1 - 0.01, Y0 + FLOOR_H * 1.05 + 0.004, 0.018, 0.012, stone);

  // Glazed courtyard walls facing inward, outer flanks & rear clerestory on all 3 U-wings
  windowsAround(f, u0, v0, u1, backV1, [Y0 + 0.026], seed, { lit: activeLit, winH: 0.058 }, [0, 1, 2, 3]);
  windowsAround(f, u0, backV1 + 0.004, u0 + wingW, v1, [Y0 + 0.024], seed + 7, { lit: activeLit, winH: 0.048 }, [0, 1, 3]);
  windowsAround(f, u1 - wingW, backV1 + 0.004, u1, v1, [Y0 + 0.024], seed + 17, { lit: activeLit, winH: 0.048 }, [0, 1, 3]);
  // Slatted cedar pergola bridging courtyard U-wings above entry court
  const pergY = Y0 + FLOOR_H * 1.01;
  for (let i = 0; i < 4; i++) {
    const pv = backV1 + 0.08 + i * ((v1 - backV1 - 0.16) / 3);
    f.rbox(f.b.s, u0 + wingW - 0.01, pv - 0.009, u1 - wingW + 0.01, pv + 0.009, pergY, 0.012, cedar);
  }
  // Self-colored turquoise aqua reflecting pool (emissive 3.62 = hue-preserving 62% glow)
  const pu0 = u0 + (u1 - u0) * 0.34, pu1 = u1 - (u1 - u0) * 0.34;
  const pv0 = v0 + (v1 - v0) * 0.5, pv1 = v1 - 0.08;
  f.rbox(f.b.g, pu0, pv0, pu1, pv1, Y0 + 0.003, 0.008, POOL_WATER, { e: activeLit > 0 ? 3.62 : 0 });
  porchLantern(f, 0, v0 + (v1 - v0) * 0.43, Y0 + hMain - 0.03, activeLit);

  detail(f, () => {
    // Bronze skylight muntin bars + cedar brise-soleil privacy fins + architectural planters
    const bronze = wc(rgb('#786348'));
    f.rbox(f.b.m, -0.006, v0 + 0.08, 0.006, backV1 - 0.08, Y0 + hMain + 0.023, 0.006, bronze);
    f.rbox(f.b.m, -hu * 0.32, (v0 + backV1) * 0.5 - 0.006, hu * 0.32, (v0 + backV1) * 0.5 + 0.006, Y0 + hMain + 0.023, 0.006, bronze);
    for (let i = 0; i < 3; i++) {
      const fu = u1 - wingW + 0.03 + i * ((wingW - 0.06) / 2);
      f.box(f.b.s, fu, Y0 + 0.01, v1 + 0.012, 0.009, FLOOR_H * 0.9, 0.016, cedar);
    }
    emitFrontageProp(f, -hu * 0.48, hv * 0.78, Y0, 'planter', stone);
    emitFrontageProp(f, hu * 0.48, hv * 0.78, Y0, 'planter', stone);
    f.tree(0, pv0 - 0.02, 0.42, 0.13, false, Y0);
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv - 0.06, Y0, 0.08, activeLit > 0);
      lampPost(f, hu * 0.72, hv - 0.06, Y0, 0.08, activeLit > 0);
    }
  });
  // planted borders beside the pool and a flagged entry
  groundRect(f, u0 + wingW + 0.012, pv0, pu0 - 0.02, pv1, wc(rgb('#6c9648')), 1);
  groundRect(f, pu1 + 0.02, pv0, u1 - wingW - 0.012, pv1, wc(rgb('#6c9648')), 1);
  stepStones(f, 0, v1, 0, hv - 0.03, 4, wc(rgb('#efe8d8')), 0.03);
}

// ============================================================================
// TOWNHOUSES (6 distinct urban rowhouses & duplexes)
// ============================================================================

/** 11. Amsterdam Neck-Gable Canal House: narrow paired brick facades with white stepped/neck gables & hoisting beam. */
export function buildAmsterdamCanalHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 163);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b09c86')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.76, v1 = hv * 0.62;
  const midU = (u0 + u1) * 0.5;
  const brickA = wc(pick([rgb('#984836'), rgb('#685248'), rgb('#8c543e'), rgb('#4c6054')], rr(1)));
  const brickB = wc(pick([rgb('#7e493c'), rgb('#505e56'), rgb('#a45842'), rgb('#62524c')], rr(2)));
  const trim = wc(rgb('#f0ebe0'));
  const roof = wc(rgb('#934c3c'));

  const topA = windowedBlock(f, u0, v0, midU - 0.006, v1, Y0, 3, {
    wall: brickA, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  const topB = windowedBlock(f, midU + 0.006, v0, u1, v1, Y0, 3, {
    wall: brickB, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed + 29);

  // Classic Dutch stepped front gables with white stone coping
  steppedGable(f, u0, midU - 0.006, v1, topA + 0.002, 0.11, brickA, trim, 4);
  steppedGable(f, midU + 0.006, u1, v1, topB + 0.002, 0.13, brickB, trim, 4);
  // Gable roofs running front-to-back (ridgeU: false) terminating cleanly behind the stepped gables
  pitchedRoof(f, u0 + 0.01, v0 + 0.01, midU - 0.016, v1 - 0.024, topA + 0.006, 0.088, roof, {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.008,
    trim,
    gableWall: brickA,
    ridgeCap: false,
  });
  pitchedRoof(f, midU + 0.016, v0 + 0.01, u1 - 0.01, v1 - 0.024, topB + 0.006, 0.1, shade(roof, 0.92), {
    kind: 'gable',
    ridgeU: false,
    overhang: 0.008,
    trim,
    gableWall: brickB,
    ridgeCap: false,
  });
  // Twin stepped stone stoops, paneled front doors & arched attic loading shutters
  const cA = (u0 + midU - 0.006) * 0.5;
  const cB = (midU + 0.006 + u1) * 0.5;
  const stoopCol = wc(rgb('#d6cfc0'));
  const doorCol = wc(rgb('#385c4e'));
  const shutCol = wc(rgb('#465864'));
  for (const [cu, topG] of [
    [cA, topA],
    [cB, topB],
  ] as const) {
    f.rbox(f.b.s, cu - 0.048, v1 + 0.004, cu + 0.048, v1 + 0.068, Y0, 0.024, stoopCol);
    f.rbox(f.b.s, cu - 0.042, v1 + 0.069, cu + 0.042, v1 + 0.102, Y0, 0.012, shade(stoopCol, 0.94));
    frontDoor(f, cu, v1, Y0 + 0.025, 0.046, 0.068, doorCol);
    archFace(f, f.b.s, cu, v1 + 0.004, 0, 1, 0, 0.024, topG + 0.014, topG + 0.062, shutCol, 0, 0.006);
  }
  porchLantern(f, midU, v1 + 0.018, Y0 + 0.08, activeLit);

  detail(f, () => {
    // Hoisting beams projecting from gable peaks & canal-side bicycle rack
    f.box(f.b.s, (u0 + midU) * 0.5, topA + 0.095, v1 + 0.032, 0.012, 0.012, 0.05, trim);
    f.box(f.b.s, (midU + u1) * 0.5, topB + 0.11, v1 + 0.032, 0.012, 0.012, 0.05, trim);
    emitFrontageProp(f, midU, hv - 0.06, Y0, 'rack', wc(rgb('#4a535e')));
    if (!boarded) lampPost(f, u0 + 0.06, hv - 0.06, Y0, 0.085, activeLit > 0);
  });
  // brick canal-side paving bands and tulip tubs
  groundRect(f, -hu + 0.03, hv - 0.1, hu - 0.03, hv - 0.075, wc(rgb('#8c5a48')), 1);
  if (!boarded) for (const [cu, col] of [[cA, ROSE], [cB, MARIGOLD]] as const) flowerPatch(f, cu + 0.085, v1 + 0.05, 0.035, col, LEAF);
}

/** 12. Georgian Cream Stucco Terrace: classical symmetrical cream bays, iron balconies & mansard attic. */
export function buildLondonGeorgianTerrace(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 167);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bcb09a')), 0, Y0);
  const u0 = -hu * 0.9, u1 = hu * 0.9, v0 = -hv * 0.72, v1 = hv * 0.56;
  const cream = wc(rgb('#ece4d0'));
  const rusticated = wc(rgb('#d8ceba'));
  const slate = wc(rgb('#56708a'));
  const iron = wc(rgb('#48505a'));

  plinth(f, u0, v0, u1, v1, Y0, 0.034, rusticated);
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0 + 0.036, 3, {
    wall: cream, trim: wc(rgb('#f6f2e8')), roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, wc(rgb('#f4efe4')), 0.018, 0.016);
  mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.02, 0.085, slate, activeLit, seed + 11);
  // warm leaded roof flat above the mansard
  groundRect(f, u0 + 0.06, v0 + 0.06, u1 - 0.06, v1 - 0.06, wc(rgb('#a8967c')), 1, topY + 0.105);
  // Paired Georgian end-wall chimneys on mansard flanks
  f.box(f.b.s, u0 + 0.07, topY + 0.06, (v0 + v1) * 0.5, 0.038, 0.095, 0.056, wc(rgb('#a45a44')));
  f.box(f.b.s, u1 - 0.07, topY + 0.06, (v0 + v1) * 0.5, 0.038, 0.095, 0.056, wc(rgb('#a45a44')));
  // Classical pillared door portico projecting cleanly forward + paneled door, glazed fanlight & roof rail
  const portTop = portico(f, -0.1, 0.1, v1 + 0.084, 0.08, Y0 + 0.004, FLOOR_H * 0.96, 2, cream, false);
  frontDoor(f, 0, v1, Y0 + 0.04, 0.056, 0.064, wc(rgb('#3a5248')));
  const fanCol = dayGlassTint(wc(rgb('#527a90')), WARM_LIT, activeLit > 0, 0.15);
  archFace(f, f.b.g, 0, v1, 0, 1, 0, 0.028, Y0 + 0.106, Y0 + 0.134, fanCol, activeLit > 0 ? 0.52 : 0, 0.008);
  // Wrought-iron portico roof balcony rail + flanking first-floor iron balconies
  f.rbox(f.b.m, -0.106, v1 + 0.082, 0.106, v1 + 0.088, portTop + 0.002, 0.022, iron);
  f.rbox(f.b.m, -0.106, v1 + 0.006, -0.1, v1 + 0.081, portTop + 0.002, 0.022, iron);
  f.rbox(f.b.m, 0.1, v1 + 0.006, 0.106, v1 + 0.081, portTop + 0.002, 0.022, iron);
  balconyRow(f, u0 + 0.08, -0.118, v1, Y0 + 0.036 + FLOOR_H, 0.036, rusticated, iron, true, 0);
  balconyRow(f, 0.118, u1 - 0.08, v1, Y0 + 0.036 + FLOOR_H, 0.036, rusticated, iron, true, 0);
  porchLantern(f, 0, v1 + 0.075, Y0 + FLOOR_H * 0.86, activeLit);

  detail(f, () => {
    // Paired terracotta chimney pots atop both brick stacks
    const potCol = wc(rgb('#c26b48'));
    for (const cu of [u0 + 0.07, u1 - 0.07]) {
      f.cyl(f.b.s, cu, topY + 0.157, (v0 + v1) * 0.5 - 0.013, 0.008, 0.022, potCol, 6);
      f.cyl(f.b.s, cu, topY + 0.157, (v0 + v1) * 0.5 + 0.013, 0.008, 0.022, potCol, 6);
    }
    fence(f, u0, v1 + 0.12, u1, hv - 0.04, 0.038, iron, 0.16, Y0);
    if (!boarded) lampPost(f, hu * 0.76, hv - 0.06, Y0, 0.085, activeLit > 0);
  });
  // chequered entry walk and clipped bay trees behind the railings
  stepStones(f, 0, v1 + 0.13, 0, hv - 0.02, 4, wc(rgb('#f0ead8')), 0.04);
  if (!boarded) for (const k of [-1, 1]) for (const d of [0.34, 0.6]) shrub(f, k * hu * d, v1 + 0.16, 0.028, wc(BOX_HEDGE), 0.06);
}

/** 13. Charleston Piazza Rowhouse: pastel stucco narrow house with double-tier side veranda piazzas & tin hip roof. */
export function buildCharlestonSingleHouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 173);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9452')), 0);
  const pastel = wc(pick([rgb('#e8c4c0'), rgb('#c8dfcf'), rgb('#f0dfb0'), rgb('#c4d4e4'), rgb('#e8cfb4')], rr(1)));
  const trim = wc(rgb('#f5f2ea'));
  const tin = wc(rgb('#a8503e'));

  // Main narrow tall body on -u side + double-tiered side piazza veranda on +u side
  const u0 = -hu * 0.8, uMid = hu * 0.24, u1 = hu * 0.72;
  const v0 = -hv * 0.74, v1 = hv * 0.54;
  const topY = windowedBlock(f, u0, v0, uMid, v1, Y0, 2, {
    wall: pastel, trim, roof: tin, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  cornice(f, u0, v0, uMid, v1, topY - 0.014, trim, 0.012, 0.012);
  pitchedRoof(f, u0, v0, uMid, v1, topY, 0.095, tin, { kind: 'hip', overhang: 0.02, trim });
  f.box(f.b.s, (u0 + uMid) * 0.5, topY + 0.04, (v0 + v1) * 0.5, 0.034, 0.095, 0.034, wc(rgb('#9c4c3a')));

  // Charleston-green louvered shutter accents on front gable wall
  const shutterCol = wc(rgb('#385a4a'));
  for (const level of [0, 1]) {
    const sy = Y0 + 0.024 + level * FLOOR_H;
    for (const su of [u0 + 0.06, uMid - 0.06]) {
      f.rbox(f.b.s, su - 0.01, v1 + 0.005, su + 0.01, v1 + 0.012, sy, 0.044, shutterCol);
    }
  }

  // Two-tier side piazza decks, slender columns & pedimented street-piazza entry arch
  for (const level of [0, 1]) {
    const py = Y0 + level * FLOOR_H;
    f.rbox(f.b.s, uMid + 0.004, v0 + 0.04, u1, v1 - 0.04, py, 0.016, wc(rgb('#d8d2c6')));
    for (let i = 0; i < 4; i++) {
      const pv = v0 + 0.08 + i * ((v1 - v0 - 0.16) / 3);
      f.box(f.b.s, u1 - 0.024, py + 0.016, pv, 0.014, FLOOR_H - 0.018, 0.014, trim);
    }
  }
  f.rbox(f.b.s, uMid + 0.004, v0 + 0.03, u1 + 0.015, v1 - 0.03, topY - 0.012, 0.016, tin);
  // Signature Charleston street-facing piazza screen wall with pedimented entry door
  f.rbox(f.b.s, uMid + 0.008, v1 - 0.042, u1 - 0.004, v1 - 0.026, Y0 + 0.018, FLOOR_H - 0.024, pastel);
  f.rbox(f.b.s, uMid + 0.006, v1 - 0.046, u1 - 0.002, v1 - 0.02, Y0 + FLOOR_H - 0.003, 0.012, trim);
  frontDoor(f, (uMid + u1) * 0.5, v1 - 0.026, Y0 + 0.018, 0.052, 0.072, shutterCol);
  porchLantern(f, (uMid + u1) * 0.5, v1 - 0.008, Y0 + 0.08, activeLit);

  detail(f, () => {
    // Two-tier white Charleston piazza balustrade rails + street entry steps
    for (const level of [0, 1]) {
      const ry = Y0 + level * FLOOR_H + 0.036;
      f.rbox(f.b.s, u1 - 0.028, v0 + 0.06, u1 - 0.016, v1 - 0.05, ry, 0.008, trim);
      f.rbox(f.b.s, u1 - 0.026, v0 + 0.06, u1 - 0.018, v1 - 0.05, ry - 0.014, 0.006, trim);
    }
    f.rbox(f.b.s, (uMid + u1) * 0.5 - 0.045, v1 - 0.02, (uMid + u1) * 0.5 + 0.045, v1 + 0.025, Y0, 0.012, wc(rgb('#d8d2c6')));
    f.tree(hu * 0.56, hv * 0.72, 0.54, 0.16, false, Y0);
    if (!boarded) bench(f, -hu * 0.3, hv * 0.72, true, Y0);
  });
  // brick garden walk with azaleas
  groundPath(f, (uMid + u1) * 0.5, v1 + 0.02, (uMid + u1) * 0.5, hv - 0.03, 0.08, wc(rgb('#b0705a')));
  if (!boarded) for (const [pu, col] of [[-0.62, ROSE], [-0.3, DAISY], [0.04, ROSE]] as const) flowerPatch(f, pu * hu, v1 + 0.06, 0.05, col, BOX_HEDGE);
}

/** 14. Montreal Spiral-Stair Duplex: red brick triplex row with curving exterior iron stairs & bracket cornice. */
export function buildMontrealDuplexStair(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 179);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b4a894')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.74, v1 = hv * 0.42;
  const brick = wc(pick([rgb('#964234'), rgb('#864438'), rgb('#a8543a'), rgb('#7a5044')], rr(1)));
  const trim = wc(rgb('#d8d0c2'));
  const iron = wc(rgb('#48525e'));

  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: brick, trim, roof: wc(rgb('#8f8272')), lit: activeLit, boarded, parapet: true, clutter: false,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, wc(rgb('#a8927a')), 0.024, 0.024);
  // 5th-facade stair bulkhead & twin brick chimneys
  f.rbox(f.b.s, -hu * 0.24, -hv * 0.42, hu * 0.24, -hv * 0.08, topY + 0.004, 0.068, brick, { top: iron });
  f.box(f.b.s, -hu * 0.56, topY + 0.004, -hv * 0.3, 0.034, 0.075, 0.034, brick);
  f.box(f.b.s, hu * 0.56, topY + 0.004, -hv * 0.3, 0.034, 0.075, 0.034, brick);

  // Stacked balconies with pale slabs & lifted iron rails + exterior iron staircase
  balconyRow(f, u0 + 0.08, u1 - 0.08, v1, Y0 + FLOOR_H, 0.055, trim, iron, true, 0);
  balconyRow(f, u0 + 0.08, u1 - 0.08, v1, Y0 + FLOOR_H * 2, 0.048, trim, iron, true, 0);
  for (let s = 0; s < 5; s++) {
    const sy = Y0 + 0.015 + s * (FLOOR_H / 5);
    const sv = hv * 0.78 - s * 0.065;
    const su = 0.06 + Math.sin(s * 0.6) * 0.045;
    f.rbox(f.b.m, su - 0.045, sv - 0.026, su + 0.045, sv + 0.026, sy, 0.012, iron);
  }
  porchLantern(f, -hu * 0.42, v1 + 0.024, Y0 + FLOOR_H * 0.85, activeLit);

  detail(f, () => {
    if (!boarded) lampPost(f, -hu * 0.76, hv - 0.06, Y0, 0.085, activeLit > 0);
  });
  // little front gardens either side of the stair
  for (const k of [-1, 1]) groundRect(f, k < 0 ? u0 : 0.2, v1 + 0.05, k < 0 ? -0.16 : u1, hv - 0.09, wc(rgb('#6c9648')), 1);
  if (!boarded) {
    for (const [pu, col] of [[-0.66, ROSE], [-0.38, MARIGOLD], [0.46, LAVENDER], [0.72, ROSE]] as const) flowerPatch(f, pu * hu, v1 + 0.14, 0.045, col, BOX_HEDGE);
  }
  // tar-beach roof: a timber deck, a parasol-red mat and herb boxes
  groundRect(f, -hu * 0.62, hv * 0.02, hu * 0.1, v1 - 0.08, wc(rgb('#b4895a')), 1, topY + 0.028);
  groundRect(f, -hu * 0.46, hv * 0.08, -hu * 0.22, v1 - 0.14, wc(rgb('#c8503c')), 3, topY + 0.028);
  cropBed(f, hu * 0.24, hv * 0.04, hu * 0.7, v1 - 0.1, wc(rgb('#8c6642')), LEAF, 3, topY + 0.028);
}

/** 15. Scandinavian Gable Townhouses: rhythmic charcoal-and-pine steep gable townhomes with tall vertical glazing. */
export function buildScandiTimberRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 181);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8b4aa')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.72, v1 = hv * 0.48;
  const gap = 0.024;
  const wUnit = (u1 - u0 - gap * 2) / 3;
  const cols = [wc(rgb('#e0d8c8')), wc(rgb('#d29c5c')), wc(rgb('#b85440'))];
  const roofs = [wc(rgb('#9a4638')), wc(rgb('#4a6c80')), wc(rgb('#5a7458'))];
  const trimCol = wc(rgb('#e6dfd2'));

  const doorAccents = [wc(rgb('#c85a3a')), wc(rgb('#2e6c64')), wc(rgb('#c49038'))];
  const metalCol = wc(rgb('#485058'));
  const deckTimber = wc(rgb('#b48858'));

  for (let i = 0; i < 3; i++) {
    const xu0 = u0 + i * (wUnit + gap);
    const xu1 = xu0 + wUnit;
    const xmid = (xu0 + xu1) * 0.5;
    const fl = i === 1 ? 3 : 2;
    const topY = windowedBlock(f, xu0, v0, xu1, v1, Y0, fl, {
      wall: cols[i], trim: trimCol, roof: roofs[i], lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
    }, seed + i * 17);
    pitchedRoof(f, xu0, v0, xu1, v1, topY, 0.095, roofs[i], { kind: 'gable', overhang: 0.006, trim: trimCol });
    // Distinct Scandinavian accent front door + cantilevered dark-metal rain canopy
    frontDoor(f, xmid, v1, Y0 + 0.016, 0.044, 0.068, doorAccents[i]);
    f.rbox(f.b.m, xmid - 0.04, v1 + 0.006, xmid + 0.04, v1 + 0.058, Y0 + 0.088, 0.008, metalCol);
    // Second-floor Juliet balcony on taller central townhome
    if (i === 1) {
      balconyRow(f, xu0 + 0.03, xu1 - 0.03, v1, Y0 + FLOOR_H, 0.034, trimCol, metalCol, true, 0);
    }
    // Private pine front entry deck + cedar privacy divider
    f.rbox(f.b.s, xu0 + 0.016, v1 + 0.004, xu1 - 0.016, v1 + 0.14, Y0, 0.014, deckTimber);
    if (i > 0) {
      f.rbox(f.b.s, xu0 - gap * 0.5 - 0.005, v1 + 0.008, xu0 - gap * 0.5 + 0.005, v1 + 0.132, Y0 + 0.016, 0.044, wc(rgb('#8c6642')));
    }
  }
  porchLantern(f, 0, v1 + 0.024, Y0 + 0.068, activeLit);

  detail(f, () => {
    // Sleek Nordic black wood-stove roof flues + courtyard bike rack
    for (let i = 0; i < 3; i++) {
      const xu0 = u0 + i * (wUnit + gap);
      const xmid = xu0 + wUnit * 0.5;
      const flueY = Y0 + (i === 1 ? 3 : 2) * FLOOR_H + 0.065;
      f.cyl(f.b.m, xmid + 0.03, flueY, (v0 + v1) * 0.5 - 0.04, 0.01, 0.062, metalCol, 6);
    }
    emitFrontageProp(f, hu * 0.14, hv * 0.76, Y0, 'rack', metalCol);
    f.tree(-hu * 0.72, hv * 0.74, 0.48, 0.15, true, Y0);
    if (!boarded) bench(f, hu * 0.56, hv * 0.74, true, Y0);
  });
  // planters and birch shrubs between the decks and the street
  if (!boarded) {
    for (let i = 0; i < 3; i++) flowerPatch(f, u0 + i * (wUnit + gap) + wUnit * 0.5, v1 + 0.19, 0.045, [MARIGOLD, DAISY, ROSE][i], LEAF);
    for (const k of [-1, 1]) shrub(f, k * hu * 0.3, hv * 0.78, 0.03, wc(LEAF));
  }
}

/** 16. Cobblestone Mews Carriage Homes: converted brick coach-houses with arched carriage bays & attic dormers. */
export function buildMewsCarriageRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 191);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#ac9c86')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.72, v1 = hv * 0.48;
  const brick = wc(pick([rgb('#a45a44'), rgb('#c8b698'), rgb('#8f523e')], rr(1)));
  const doorCol = wc(pick([rgb('#2a5c46'), rgb('#3a5e8a'), rgb('#8c2e32')], rr(2)));
  const slate = wc(rgb('#7e564c'));

  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: brick, trim: wc(rgb('#ece4d4')), roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.1, slate, { kind: 'gable', overhang: 0.018, dormers: 2, lit: activeLit, seed, trim: wc(rgb('#ece4d4')) });
  f.box(f.b.s, 0, topY + 0.06, (v0 + v1) * 0.5, 0.036, 0.08, 0.036, brick);
  // Twin arched carriage bays on ground floor
  for (const cu of [-hu * 0.4, hu * 0.4]) {
    archFace(f, f.b.s, cu, v1, 0, 1, 0, 0.07, Y0 + 0.004, Y0 + FLOOR_H * 0.82, doorCol, 0, 0.005);
  }
  porchLantern(f, 0, v1 + 0.016, Y0 + FLOOR_H * 0.86, activeLit);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.78, hv - 0.06, Y0, 0.08, activeLit > 0);
      car(f, hu * 0.36, hv * 0.72, true, wc(rgb('#3d5a73')), Y0);
    }
  });
  // cobbled mews lane with a flower barrel by each arch
  for (let i = 0; i < 9; i++) groundRect(f, -hu + 0.1 + i * ((2 * hu - 0.24) / 8), v1 + 0.05 + (i % 2) * 0.05, -hu + 0.135 + i * ((2 * hu - 0.24) / 8), v1 + 0.085 + (i % 2) * 0.05, wc(rgb('#968874')), 2);
  if (!boarded) for (const k of [-1, 1]) flowerPatch(f, k * hu * 0.66, v1 + 0.035, 0.035, k < 0 ? ROSE : MARIGOLD, BOX_HEDGE);
}

// ============================================================================
// VILLAS & ESTATES (5 distinct grand residences)
// ============================================================================

/** 17. Tuscan Loggia Hilltop Villa: ochre stone estate, arched loggia, terracotta hip roof, belvedere tower & cypresses. */
export function buildTuscanCypressVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 193);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#78944c')), 0);
  const ochre = wc(rgb('#dbb47c'));
  const trim = wc(rgb('#f0e4cc'));
  const terra = wc(rgb('#b85636'));

  const u0 = -hu * 0.78, u1 = hu * 0.62, v0 = -hv * 0.68, v1 = hv * 0.26;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: ochre, trim, roof: terra, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.09, terra, { kind: 'hip', overhang: 0.026, trim });

  // Tall Tuscan belvedere / dovecote tower on +u side
  const tu0 = u1 - 0.04, tu1 = hu * 0.82, tv0 = v0 + 0.04, tv1 = v0 + (v1 - v0) * 0.56;
  const tTop = windowedBlock(f, tu0, tv0, tu1, tv1, Y0, 3, {
    wall: ochre, trim, roof: terra, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed + 19);
  pitchedRoof(f, tu0, tv0, tu1, tv1, tTop, 0.068, terra, { kind: 'hip', overhang: 0.02, trim });

  // Front arched loggia terrace
  f.rbox(f.b.s, u0 + 0.06, v1 + 0.004, u1 - 0.06, v1 + 0.14, Y0, 0.018, wc(rgb('#ccb898')));
  for (let i = 0; i < 3; i++) {
    const au = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 2);
    archFace(f, f.b.s, au, v1 + 0.004, 0, 1, 0, 0.05, Y0 + 0.018, Y0 + 0.018 + FLOOR_H * 0.8, wc(rgb('#5e4f42')), 0, 0.005);
  }
  porchLantern(f, (u0 + u1) * 0.5, v1 + 0.022, Y0 + FLOOR_H * 0.82, activeLit);

  detail(f, () => {
    // Tall slender Italian cypress trees flanking gravel drive
    pad(f, -0.08, v1 + 0.15, 0.08, hv - 0.03, wc(rgb('#cbbda4')), Y0, 0.004);
    for (const cu of [-hu * 0.56, -hu * 0.24, hu * 0.24, hu * 0.58]) {
      f.tree(cu, hv * 0.66, 0.42, 0.26, true, Y0);
    }
    if (!boarded) fountain(f, 0, hv * 0.52, 0.075, Y0 + 0.005, activeLit > 0);
  });
}

/** 18. Loire Slate-Roof Château: limestone corps-de-logis flanked by twin steep conical-roof pavilions & parterre court. */
export function buildFrenchChateauManor(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 197);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bfa8')), 0, Y0);
  const lime = wc(rgb('#ebe4d4'));
  const trim = wc(rgb('#f6f2e8'));
  const slate = wc(rgb('#546c8c'));

  const u0 = -hu * 0.72, u1 = hu * 0.72, v0 = -hv * 0.68, v1 = hv * 0.18;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: lime, trim, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false,
  }, seed);
  mansard(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.002, 0.11, slate, activeLit, seed + 17);
  // Twin limestone château chimneys on mansard crown
  f.box(f.b.s, -hu * 0.34, topY + 0.08, (v0 + v1) * 0.5, 0.036, 0.09, 0.046, lime);
  f.box(f.b.s, hu * 0.34, topY + 0.08, (v0 + v1) * 0.5, 0.036, 0.09, 0.046, lime);
  // Twin corner chateau turrets with steep slate cones
  const tr = Math.min(0.11, hu * 0.2);
  cornerTurret(f, u0 + 0.02, v1 - 0.02, Y0, topY - Y0 + 0.08, tr, lime, trim, slate, activeLit, seed + 23, true);
  cornerTurret(f, u1 - 0.02, v1 - 0.02, Y0, topY - Y0 + 0.08, tr, lime, trim, slate, activeLit, seed + 31, true);
  porchLantern(f, 0, v1 + 0.02, Y0 + 0.085, activeLit);

  detail(f, () => {
    // Formal hedged parterre forecourt + fountain
    lawn(f, -hu * 0.76, hv * 0.34, -0.14, hv - 0.06, wc(rgb('#588442')), Y0 + 0.004);
    lawn(f, 0.14, hv * 0.34, hu * 0.76, hv - 0.06, wc(rgb('#588442')), Y0 + 0.004);
    if (!boarded) fountain(f, 0, hv * 0.56, 0.08, Y0 + 0.004, activeLit > 0);
  });
  if (!boarded) for (const k of [-1, 1]) {
    flowerPatch(f, k * hu * 0.34, hv * 0.52, 0.05, k < 0 ? ROSE : LAVENDER, BOX_HEDGE, Y0 + 0.012);
    flowerPatch(f, k * hu * 0.58, hv * 0.72, 0.045, MARIGOLD, BOX_HEDGE, Y0 + 0.012);
  }
}

/** 19. Balinese Resort Courtyard Villa: twin tiered dark-shingle pavilions around a glowing lap pool & lava-stone wall. */
export function buildBaliTropicalPavilion(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 199);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#568c44')), 0);
  const lava = wc(rgb('#68645e'));
  const teak = wc(rgb('#825838'));
  const thatch = wc(rgb('#68523e'));
  const bamboo = wc(rgb('#c8a872'));

  // Main rear double-tiered pavilion
  const u0 = -hu * 0.78, u1 = hu * 0.78, v0 = -hv * 0.74, v1 = -hv * 0.04;
  const top1 = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: teak, trim: lava, roof: thatch, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  // Bamboo eave trim + two-tier stacked tropical hip roof + carved peak finial
  f.rbox(f.b.s, u0 - 0.025, v0 - 0.025, u1 + 0.025, v1 + 0.025, top1 - 0.008, 0.012, bamboo);
  f.hip(f.b.s, 0, top1 + 0.006, (v0 + v1) * 0.5, (u1 - u0) * 1.06, (v1 - v0) * 1.06, 0.072, thatch);
  f.hip(f.b.s, 0, top1 + 0.076, (v0 + v1) * 0.5, (u1 - u0) * 0.62, (v1 - v0) * 0.62, 0.068, shade(thatch, 0.92));
  f.cyl(f.b.s, 0, top1 + 0.144, (v0 + v1) * 0.5, 0.014, 0.028, bamboo, 6, 0.004);

  // Side bale gazebo pavilion on -u front + glowing turquoise lap pool on +u front
  const gu0 = -hu * 0.74, gu1 = -hu * 0.14, gv0 = hv * 0.14, gv1 = hv * 0.66;
  f.rbox(f.b.s, gu0, gv0, gu1, gv1, Y0, 0.022, lava);
  for (const pu of [gu0 + 0.03, gu1 - 0.03]) {
    for (const pv of [gv0 + 0.03, gv1 - 0.03]) {
      f.box(f.b.s, pu, Y0 + 0.022, pv, 0.018, 0.095, 0.018, teak);
    }
  }
  f.hip(f.b.s, (gu0 + gu1) * 0.5, Y0 + 0.118, (gv0 + gv1) * 0.5, (gu1 - gu0) * 1.08, (gv1 - gv0) * 1.08, 0.07, thatch);

  // Self-colored turquoise aqua lap pool (emissive 3.62 = hue-preserving aqua glow)
  f.rbox(f.b.s, hu * 0.04, hv * 0.12, hu * 0.76, hv * 0.7, Y0, 0.01, wc(rgb('#c8c2b6')));
  f.rbox(f.b.g, hu * 0.08, hv * 0.16, hu * 0.72, hv * 0.66, Y0 + 0.011, 0.008, POOL_WATER, { e: activeLit > 0 ? 3.62 : 0 });
  porchLantern(f, (gu0 + gu1) * 0.5, (gv0 + gv1) * 0.5, Y0 + 0.1, activeLit);

  detail(f, () => {
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.045, lava, 0.22, Y0);
    f.tree(-hu * 0.74, hv * 0.76, 0.56, 0.17, false, Y0);
    f.tree(hu * 0.74, -hv * 0.74, 0.52, 0.16, false, Y0);
  });
}

/** 20. Cantilevered Glass Cliff Villa: white-concrete upper box cantilevered over dark stone plinth & infinity pool. */
export function buildCantileverCliffVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 211);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b0a48e')), 0, Y0);
  const slate = wc(rgb('#6c5c50'));
  const white = wc(rgb('#eef0f2'));
  const glass = wc(rgb('#527f96'));

  // Lower dark basalt podium shifted to -u
  const h1 = FLOOR_H * 1.2;
  f.rbox(f.b.s, -hu * 0.8, -hv * 0.74, hu * 0.22, hv * 0.24, Y0, h1, slate);
  windowsAround(f, -hu * 0.8, -hv * 0.74, hu * 0.22, hv * 0.24, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.05 }, [0, 3]);

  // Dramatic cantilevered white upper living volume spanning across to +hu * 0.84
  const y2 = Y0 + h1 + 0.004;
  const h2 = FLOOR_H * 1.28;
  f.rbox(f.b.s, -hu * 0.62, -hv * 0.58, hu * 0.84, hv * 0.44, y2, h2, white, { top: wc(rgb('#c8cdd2')) });
  // Panoramic reflective glass in f.b.g (subtle dayGlassTint by day, warm glow at night)
  const gCol = dayGlassTint(glass, WARM_LIT, activeLit > 0, 0.15);
  const gEmis = activeLit > 0 ? 0.54 : 0;
  f.face(f.b.g, hu * 0.11, hv * 0.44, 0, 1, -hu * 0.64, hu * 0.64, y2 + 0.018, y2 + h2 - 0.018, gCol, gEmis, 0.005);
  f.face(f.b.g, hu * 0.84, -hv * 0.07, 1, 0, -hv * 0.44, hv * 0.44, y2 + 0.018, y2 + h2 - 0.018, gCol, gEmis, 0.005);
  // Roof parapet + grounded sky pergola with 4 support posts
  parapet(f, -hu * 0.61, -hv * 0.57, hu * 0.83, hv * 0.43, y2 + h2 + 0.004, 0.022, 0.014, white);
  const pergCol = wc(rgb('#8c6844'));
  for (const px of [-hu * 0.46, hu * 0.6]) {
    for (const pz of [-hv * 0.44, hv * 0.3]) {
      f.box(f.b.s, px, y2 + h2 + 0.004, pz, 0.016, 0.064, 0.016, pergCol);
    }
  }

  // Self-colored turquoise infinity pool tucked underneath the cantilever on +u/+v terrace
  f.rbox(f.b.g, hu * 0.26, -hv * 0.2, hu * 0.82, hv * 0.76, Y0 + 0.004, 0.01, POOL_WATER, { e: activeLit > 0 ? 3.62 : 0 });
  porchLantern(f, -hu * 0.2, hv * 0.46, y2 + 0.03, activeLit);

  detail(f, () => {
    for (let i = 0; i < 4; i++) {
      const pu = -hu * 0.48 + i * (hu * 0.36);
      f.rbox(f.b.s, pu - 0.014, -hv * 0.46, pu + 0.014, hv * 0.32, y2 + h2 + 0.068, 0.012, pergCol);
    }
    if (!boarded) car(f, -hu * 0.48, hv * 0.62, false, wc(rgb('#d8dde2')), Y0);
  });
  // timber deck boards and boulder planting
  stepStones(f, -hu * 0.2, hv * 0.3, -hu * 0.2, hv - 0.03, 5, wc(rgb('#d8d0bc')), 0.034);
  if (!boarded) for (let i = 0; i < 4; i++) shrub(f, -hu * 0.86 + i * 0.075, hv * 0.82, 0.03, wc(shade(BOX_HEDGE, 0.9 + (i % 2) * 0.2)));
}

/** 21. Arts & Crafts Half-Timber Manor: sweeping clay-tile roof, projecting stone bay windows & clustered brick chimneys. */
export function buildEnglishArtsCraftsManor(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 223);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5b8842')), 0);
  const stone = wc(rgb('#c4baa6'));
  const cream = wc(rgb('#eee6d2'));
  const clay = wc(rgb('#9c4a32'));
  const timber = wc(rgb('#624732'));

  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.68, v1 = hv * 0.22;
  // Stone ground storey + cream upper timber-framed storey (no floating 2nd-floor entrance!)
  const y1 = windowedBlock(f, u0, v0, u1, v1, Y0, 1, {
    wall: stone, trim: timber, roof: clay, lit: activeLit, boarded, parapet: false, clutter: false,
  }, seed);
  const y2 = windowedBlock(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, y1 + 0.002, 1, {
    wall: cream, trim: timber, roof: clay, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed + 17);
  // Sweeping clay-tile gambrel/gable roof + projecting glazed stone bay window
  gambrelRoof(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, y2 + 0.002, 0.13, clay, cream, 0.022);
  // Twin tall clustered Tudor brick chimneys (core shaft visible at far zoom)
  f.box(f.b.s, -hu * 0.6, y2 + 0.04, (v0 + v1) * 0.5, 0.04, 0.14, 0.04, wc(rgb('#8c4030')));
  f.box(f.b.s, hu * 0.6, y2 + 0.04, (v0 + v1) * 0.5, 0.04, 0.14, 0.04, wc(rgb('#8c4030')));
  chimneyStack(f, -hu * 0.6, (v0 + v1) * 0.5, y2 + 0.15, 0.04, wc(rgb('#8c4030')), 0.032, !boarded && activeLit > 0);
  chimneyStack(f, hu * 0.6, (v0 + v1) * 0.5, y2 + 0.15, 0.04, wc(rgb('#8c4030')), 0.032, !boarded && activeLit > 0);
  // Projecting glazed stone bay window on front
  f.rbox(f.b.s, -hu * 0.56, v1 + 0.006, -hu * 0.14, v1 + 0.11, Y0, FLOOR_H * 1.02, stone, { top: clay });
  windowRows(f, -hu * 0.56, v1 + 0.006, -hu * 0.14, v1 + 0.11, 0, [Y0 + 0.024], seed + 41, { lit: activeLit, winH: 0.048 });
  porchLantern(f, hu * 0.24, v1 + 0.022, Y0 + 0.074, activeLit);

  detail(f, () => {
    fence(f, -hu + 0.04, hv * 0.44, hu - 0.04, hv - 0.04, 0.042, wc(rgb('#3e6b34')), 0.2, Y0);
    f.tree(hu * 0.66, hv * 0.64, 0.62, 0.19, false, Y0);
  });
}

// ============================================================================
// APARTMENTS (5 distinct mid-rise & high-rise multi-family residential blocks)
// ============================================================================

/** 22. Viennese Gemeindebau Courtyard: monumental warm terracotta perimeter block with arched courtyard portal. */
export function buildViennaCourtyardBlock(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 227);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#bcb09a')), 0, Y0);
  const stucco = wc(pick([rgb('#cf7c5e'), rgb('#d8a66e'), rgb('#c98c72'), rgb('#d8be8c')], rr(1)));
  const trim = wc(rgb('#efe6d4'));
  const roof = wc(rgb('#8e4432'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.82, v1 = hv * 0.72;
  const fl = lot.level >= 3 ? 6 : 4;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, fl, {
    wall: stucco, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, trim, 0.018, 0.018);
  pitchedRoof(f, u0 + 0.015, v0 + 0.015, u1 - 0.015, v1 - 0.015, topY + 0.022, 0.095, roof, { kind: 'hip', overhang: 0.008, trim });
  f.box(f.b.s, -hu * 0.48, topY + 0.06, (v0 + v1) * 0.5, 0.034, 0.08, 0.034, trim);
  f.box(f.b.s, hu * 0.48, topY + 0.06, (v0 + v1) * 0.5, 0.034, 0.08, 0.034, trim);

  // Grand recessed arched courtyard entrance portal proud of window plane
  archFace(f, f.b.s, 0, v1, 0, 1, 0, 0.1, Y0 + 0.004, Y0 + FLOOR_H * 1.15, wc(rgb('#585048')), 0, 0.01);
  // Central stepped architectural cresting cleanly inset above cornice
  f.rbox(f.b.s, -0.14, v1 - 0.08, 0.14, v1 - 0.02, topY + 0.026, 0.09, stucco, { top: trim });
  porchLantern(f, 0, v1 + 0.018, Y0 + FLOOR_H * 1.24, activeLit);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.74, hv - 0.06, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.74, hv - 0.06, Y0, 0.09, activeLit > 0);
    }
  });
}

/** 23. Stepped Concrete Terrace Flats: ziggurat-stepped concrete & timber balcony tiers with planted sky-terraces. */
export function buildBrutalistTerraceFlats(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 229);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8ac96')), 0, Y0);
  const conc = wc(rgb('#cbbfa8'));
  const timber = wc(rgb('#a8704a'));
  const planter = wc(rgb('#558442'));

  const tiers = lot.level >= 3 ? 5 : 4;
  let y = Y0;
  for (let t = 0; t < tiers; t++) {
    const insetU = t * (hu * 0.08);
    const vFront = hv * (0.7 - t * 0.16);
    const vBack = -hv * (0.82 - t * 0.04);
    const tu0 = -hu * 0.86 + insetU, tu1 = hu * 0.86 - insetU;
    const h = FLOOR_H * 1.15;
    f.rbox(f.b.s, tu0, vBack, tu1, vFront, y, h, t % 2 === 0 ? conc : shade(conc, 0.94), { top: wc(rgb('#a89478')) });
    // Continuous warm cedar terrace balustrade & greenery on each step
    f.rbox(f.b.s, tu0 + 0.01, vFront + 0.004, tu1 - 0.01, vFront + 0.036, y + 0.004, 0.028, timber);
    windowsAround(f, tu0, vBack, tu1, vFront, [y + 0.034], seed + t * 23, { lit: activeLit, winH: 0.048 });
    if (t > 0) {
      // Planted terrace bed resting cleanly on previous tier's exposed roof step
      f.rbox(f.b.s, tu0 + 0.03, vFront + 0.042, tu1 - 0.03, vFront + 0.11, y + 0.004, 0.02, planter);
    }
    y += h + 0.003;
  }
  // Rooftop perimeter parapet + mechanical penthouse
  const topInsetU = (tiers - 1) * (hu * 0.08);
  const topVFront = hv * (0.7 - (tiers - 1) * 0.16);
  const topVBack = -hv * (0.82 - (tiers - 1) * 0.04);
  parapet(f, -hu * 0.85 + topInsetU, topVBack + 0.01, hu * 0.85 - topInsetU, topVFront - 0.01, y + 0.002, 0.022, 0.014, conc);
  f.rbox(f.b.s, -hu * 0.28, -hv * 0.56, hu * 0.28, -hv * 0.22, y + 0.002, 0.06, conc, { top: wc(rgb('#8a7a64')) });
  porchLantern(f, 0, hv * 0.72, Y0 + 0.08, activeLit);

  detail(f, () => {
    if (!boarded) bench(f, -hu * 0.45, hv * 0.84, true, Y0);
    f.tree(hu * 0.68, hv * 0.82, 0.5, 0.15, false, Y0);
  });
  // flower boxes on the entry level and a paved walk
  stepStones(f, 0, hv * 0.76, 0, hv - 0.02, 3, wc(rgb('#e2dac6')), 0.05);
  if (!boarded) for (const [pu, col] of [[-0.66, ROSE], [-0.24, MARIGOLD], [0.34, LAVENDER]] as const) flowerPatch(f, pu * hu, hv * 0.79, 0.04, col, BOX_HEDGE);
}

/** 24. Riviera Arch-Balcony Apartments: coral & cream mid-rise with recessed arched balconies, striped shades & roof pergola. */
export function buildMediterraneanBalconyFlats(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 233);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bda8')), 0, Y0);
  const wall = wc(pick([rgb('#e4a88a'), rgb('#ebd8b0'), rgb('#e8ba9c'), rgb('#dce4d4')], rr(1)));
  const trim = wc(rgb('#f5efe4'));
  const awA = wc(pick([rgb('#2b6b8e'), rgb('#b84434'), rgb('#2e7a56')], rr(2)));
  const roof = wc(rgb('#c46844'));

  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.76, v1 = hv * 0.62;
  const fl = lot.level >= 3 ? 5 : 4;
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, fl, {
    wall, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.028, 0.016, trim);

  // Stacked balconies + cheerful striped Riviera sun awnings
  for (let k = 1; k < fl; k++) {
    const by = Y0 + k * FLOOR_H;
    balconyRow(f, u0 + 0.08, u1 - 0.08, v1, by, 0.044, trim, wc(rgb('#48525e')), true, 0);
  }
  stripedAwning(f, 0, u0 + 0.06, u1 - 0.06, v1, Y0 + FLOOR_H * 0.94, 0.065, awA, trim, 0.022);
  // Rooftop open-slat Mediterranean timber pergola over terracotta sun terrace
  for (const pu of [u0 + 0.14, u1 - 0.14]) {
    for (const pv of [v0 + 0.14, v1 - 0.14]) {
      f.box(f.b.s, pu, topY + 0.004, pv, 0.018, 0.075, 0.018, wc(rgb('#8c623d')));
    }
  }
  for (let i = 0; i < 4; i++) {
    const bv = v0 + 0.14 + i * ((v1 - v0 - 0.28) / 3);
    f.rbox(f.b.s, u0 + 0.12, bv - 0.016, u1 - 0.12, bv + 0.016, topY + 0.08, 0.014, wc(rgb('#a4764c')));
  }
  porchLantern(f, 0, v1 + 0.02, Y0 + FLOOR_H * 0.78, activeLit);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.8, 0.46, 0.14, false, Y0);
    f.tree(hu * 0.72, hv * 0.8, 0.46, 0.14, false, Y0);
  });
}

/** 25. Cross-Laminated Timber Mid-Rise: warm glulam-framed mid-rise with staggered timber loggias & solar greenhouse crown. */
export function buildNordicMassTimberTower(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 239);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c6b99e')), 0, Y0);
  const pine = wc(rgb('#e0b478'));
  const charcoal = wc(rgb('#76604c'));
  const glass = dayGlassTint(wc(rgb('#5a869c')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.78, v1 = hv * 0.64;
  const fl = lot.level >= 3 ? 6 : 4;
  // Ground retail/lobby plinth
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, FLOOR_H, charcoal);
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + 0.02], seed, { lit: activeLit, winH: 0.052 });

  // Upper CLT mass-timber residential shaft (entrance: false prevents floating 2nd-floor door!)
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0 + FLOOR_H + 0.002, fl - 1, {
    wall: pine, trim: charcoal, roof: charcoal, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed + 17);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.016, pine);
  for (let k = 1; k < fl; k++) {
    const sideShift = k % 2 === 0 ? -hu * 0.24 : hu * 0.24;
    f.rbox(f.b.s, sideShift - hu * 0.34, v1 + 0.004, sideShift + hu * 0.34, v1 + 0.05, Y0 + k * FLOOR_H + 0.002, 0.032, charcoal);
  }
  // Rooftop glass solar greenhouse conservatory with opaque timber ridge frame
  const ghY = topY + 0.005;
  f.rbox(f.b.g, -hu * 0.44, -hv * 0.42, hu * 0.44, hv * 0.28, ghY, 0.088, glass, { e: activeLit > 0 ? 0.48 : 0 });
  f.prismU(f.b.s, -hu * 0.45, hu * 0.45, -hv * 0.43, hv * 0.29, ghY + 0.09, 0.052, wc(rgb('#5f8c74')), pine);
  f.rbox(f.b.s, -hu * 0.46, -hv * 0.08, hu * 0.46, -hv * 0.05, ghY + 0.138, 0.014, pine);
  porchLantern(f, 0, v1 + 0.016, Y0 + FLOOR_H * 0.85, activeLit);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.8, 0.5, 0.16, true, Y0);
    if (!boarded) bench(f, hu * 0.48, hv * 0.8, true, Y0);
  });
}

/** 26. Biophilic Sky-Garden Tower: sculpted white high-rise with double-height vegetated sky-balcony pockets & glass crown. */
export function buildBioTowerApartments(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 241);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#cfc4aa')), 0, Y0);
  const white = wc(rgb('#eff2f5'));
  const glass = wc(rgb('#53849c'));
  const leaf = wc(rgb('#4d8842'));

  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.78, v1 = hv * 0.68;
  const fl = lot.level >= 3 ? 8 : 5;
  let y = Y0;
  for (let k = 0; k < fl; k++) {
    const taper = k >= fl - 2 ? (k - (fl - 3)) * 0.045 : 0;
    const xu0 = u0 + taper, xu1 = u1 - taper;
    const xv0 = v0 + taper, xv1 = v1 - taper;
    const h = FLOOR_H * 1.05;
    // Crisp white floor slab rim
    f.rbox(f.b.s, xu0 - 0.016, xv0 - 0.016, xu1 + 0.016, xv1 + 0.016, y, 0.018, white);
    // Glazed curtain residential core
    const bodyY = y + 0.02;
    const bodyH = h - 0.022;
    f.rbox(f.b.s, xu0, xv0, xu1, xv1, bodyY, bodyH, white, { top: wc(rgb('#d6dce2')) });
    windowsAround(f, xu0, xv0, xu1, xv1, [bodyY + 0.012], seed + k * 31, { lit: activeLit, winH: bodyH - 0.02 });
    // Alternating vegetated sky-balcony planter boxes framed with crisp white parapets
    if (k >= 1 && k < fl - 1) {
      const pu = k % 2 === 0 ? xu0 + 0.14 : xu1 - 0.14;
      f.rbox(f.b.s, pu - 0.11, xv1 + 0.004, pu + 0.11, xv1 + 0.056, y + 0.018, 0.024, white);
      f.rbox(f.b.s, pu - 0.09, xv1 + 0.014, pu + 0.09, xv1 + 0.046, y + 0.044, 0.022, leaf);
    }
    y += h + 0.002;
  }
  // Crystalline rooftop sky-conservatory in f.b.g with opaque white overhang roof cap in f.b.s
  const crownU0 = u0 + 0.14, crownU1 = u1 - 0.14, crownV0 = v0 + 0.14, crownV1 = v1 - 0.14;
  parapet(f, crownU0, crownV0, crownU1, crownV1, y + 0.004, 0.024, 0.016, white);
  const crownGlass = dayGlassTint(glass, WARM_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.g, crownU0 + 0.05, crownV0 + 0.05, crownU1 - 0.05, crownV1 - 0.05, y + 0.004, 0.095, crownGlass, { e: activeLit > 0 ? 0.5 : 0 });
  f.rbox(f.b.s, crownU0 + 0.03, crownV0 + 0.03, crownU1 - 0.03, crownV1 - 0.03, y + 0.101, 0.018, white);
  porchLantern(f, 0, v1 + 0.024, Y0 + 0.075, activeLit);

  detail(f, () => {
    f.tree(-hu * 0.72, hv * 0.82, 0.48, 0.16, false, Y0);
    f.tree(hu * 0.72, hv * 0.82, 0.48, 0.16, false, Y0);
    if (!boarded) lampPost(f, 0, hv - 0.05, Y0, 0.09, activeLit > 0);
  });
  // sedum and blossom on the crown roof
  {
    const ry = y + 0.119;
    groundRect(f, crownU0 + 0.055, crownV0 + 0.055, crownU1 - 0.055, crownV1 - 0.055, leaf, 1, ry);
    if (!boarded) for (const [pu, col] of [[-0.3, MARIGOLD], [0.28, ROSE]] as const) flowerPatch(f, pu * hu, (crownV0 + crownV1) * 0.5, 0.05, col, LEAF, ry);
  }
}

/** 27. Pacific Northwest Cedar Pavilion: deep overhanging shed roofs, exposed glulam beams & river-stone hearth. */
export function buildPacificNorthwestModern(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 243);
  lawn(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#527c44')), 0);
  const cedar = wc(rgb('#9b6b42'));
  const stone = wc(rgb('#848078'));
  const roof = wc(rgb('#54745e'));
  const glass = dayGlassTint(wc(rgb('#547e94')), WARM_LIT, activeLit > 0, 0.15);

  const u0 = -hu * 0.76, u1 = hu * 0.76, v0 = -hv * 0.68, v1 = hv * 0.26;
  const hBack = FLOOR_H * 1.12;
  const hFront = FLOOR_H * 1.58;
  // Main cedar-and-glass woodland wing + front clerestory wall tucked strictly beneath opaque shed roof
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, hBack, cedar, { top: roof });
  // Vertical front clerestory glass + dark-steel vertical mullions & opaque side gable cheeks strictly beneath roof slope
  const steelCol = wc(rgb('#485058'));
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, Y0 + hBack + 0.004, Y0 + hFront - 0.012, glass, activeLit > 0 ? 0.52 : 0, 0.004);
  for (const mu of [-(u1 - u0) * 0.22, 0, (u1 - u0) * 0.22]) {
    f.rbox(f.b.m, mu - 0.006, v1 + 0.006, mu + 0.006, v1 + 0.014, Y0 + hBack + 0.004, hFront - hBack - 0.016, steelCol);
  }
  f.tri(f.b.s, [u0, Y0 + hBack + 0.002, v0], [u0, Y0 + hBack + 0.002, v1], [u0, Y0 + hFront - 0.006, v1], cedar);
  f.tri(f.b.s, [u1, Y0 + hBack + 0.002, v1], [u1, Y0 + hBack + 0.002, v0], [u1, Y0 + hFront - 0.006, v1], shade(cedar, 0.92));
  // Thick opaque overhanging shed roof plane (outward +Y/-V normal), standing-seam steel ribs & cedar fascia accents
  const rV0 = v0 - 0.03, rV1 = v1 + 0.08;
  const rY0 = Y0 + hBack + 0.008, rY1 = Y0 + hFront + 0.016;
  f.quad(f.b.s, [u1 + 0.04, rY0, rV0], [u0 - 0.04, rY0, rV0], [u0 - 0.04, rY1, rV1], [u1 + 0.04, rY1, rV1], roof);
  const ribT0 = 0.02, ribT1 = 0.98;
  const ribV0 = rV0 + (rV1 - rV0) * ribT0, ribV1 = rV0 + (rV1 - rV0) * ribT1;
  const ribY0 = rY0 + (rY1 - rY0) * ribT0 + 0.008, ribY1 = rY0 + (rY1 - rY0) * ribT1 + 0.008;
  for (let i = 0; i < 5; i++) {
    const su = u0 + 0.14 + i * ((u1 - u0 - 0.16) / 4);
    emitStrut(f, f.b.m, [su, ribY0, ribV0], [su, ribY1, ribV1], 0.0035, steelCol);
  }
  f.rbox(f.b.s, u0 - 0.04, v1 + 0.06, u1 + 0.04, v1 + 0.084, Y0 + hFront - 0.004, 0.02, cedar);
  f.rbox(f.b.s, u0 - 0.036, v0 - 0.036, u1 + 0.036, v0 - 0.022, Y0 + hBack - 0.008, 0.014, shade(cedar, 0.9));
  for (const rakeU of [u0 - 0.048, u1 + 0.048]) {
    emitStrut(f, f.b.s, [rakeU, rY0 - 0.012, rV0 + 0.004], [rakeU, rY1 - 0.012, rV1 - 0.004], 0.006, cedar);
  }
  for (let i = 0; i < 5; i++) {
    const ru = u0 + 0.02 + i * ((u1 - u0 - 0.04) / 4);
    f.rbox(f.b.s, ru - 0.009, v1 + 0.016, ru + 0.009, v1 + 0.072, Y0 + hFront - 0.022, 0.014, shade(cedar, 0.85));
  }
  // River-stone fireplace hearth tower with slate rain cap rising cleanly through roof on -u side
  f.rbox(f.b.s, u0 - 0.02, -hv * 0.34, u0 + 0.12, -hv * 0.14, Y0, hFront + 0.12, stone);
  f.rbox(f.b.m, u0 - 0.026, -hv * 0.348, u0 + 0.126, -hv * 0.132, Y0 + hFront + 0.122, 0.012, steelCol);
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.024], seed, { lit: activeLit, winH: 0.05 }, [0, 1, 2, 3]);
  // Cedar entry deck & warm sconce
  f.rbox(f.b.s, u0 + 0.14, v1 + 0.004, u1 - 0.14, v1 + 0.16, Y0, 0.018, wc(rgb('#8c623d')));
  porchLantern(f, hu * 0.36, v1 + 0.02, Y0 + 0.082, activeLit);

  detail(f, () => {
    // Stepped timber deck stairs & woodland planters
    f.rbox(f.b.s, -0.075, v1 + 0.164, 0.075, v1 + 0.205, Y0, 0.01, wc(rgb('#8c623d')));
    emitFrontageProp(f, u0 + 0.18, v1 + 0.12, Y0 + 0.02, 'planter', stone);
    emitFrontageProp(f, u1 - 0.18, v1 + 0.12, Y0 + 0.02, 'planter', stone);
    f.tree(-hu * 0.7, hv * 0.64, 0.68, 0.23, true, Y0);
    f.tree(hu * 0.7, hv * 0.6, 0.62, 0.21, true, Y0);
    if (!boarded) bench(f, 0, v1 + 0.1, true, Y0 + 0.02);
  });
  // gravel walk and ferns among the firs
  groundPath(f, 0, v1 + 0.205, 0, hv - 0.02, 0.1, wc(rgb('#c0b498')));
  if (!boarded) for (let i = 0; i < 6; i++) shrub(f, (i < 3 ? -1 : 1) * (hu * 0.22 + (i % 3) * 0.075), hv * 0.66 + (i % 2) * 0.05, 0.03, wc(shade(rgb('#5f9a48'), 0.9 + (i % 3) * 0.12)), 0.035);
}

/** 28. Savannah Iron-Stoop Rowhouse: warm brick & tabby stucco twin facades with elevated double-branch garden stoops. */
export function buildSavannahFederalRow(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed, rr } = mkCtx(lot, 247);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b4aa9a')), 0, Y0);
  const brick = wc(pick([rgb('#b26c56'), rgb('#c8b698'), rgb('#a86452'), rgb('#d6c6a8')], rr(1)));
  const trim = wc(rgb('#f2ece0'));
  const iron = wc(rgb('#4a535e'));
  const roof = wc(rgb('#5f8c7c'));

  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.72, v1 = hv * 0.44;
  // Raised rusticated basement plinth
  plinth(f, u0, v0, u1, v1, Y0, 0.044, wc(rgb('#8e867c')));
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0 + 0.046, 3, {
    wall: brick, trim, roof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  cornice(f, u0, v0, u1, v1, topY + 0.002, trim, 0.018, 0.018);
  pitchedRoof(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.022, 0.088, roof, { kind: 'gable', overhang: 0.014, dormers: 2, lit: activeLit, seed, trim });
  f.box(f.b.s, u0 + 0.06, topY + 0.06, (v0 + v1) * 0.5, 0.034, 0.08, 0.034, brick);
  f.box(f.b.s, u1 - 0.06, topY + 0.06, (v0 + v1) * 0.5, 0.034, 0.08, 0.034, brick);
  // Elevated central Savannah stone stoop + twin side stair landings
  f.rbox(f.b.s, -0.11, v1 + 0.004, 0.11, v1 + 0.14, Y0, 0.056, wc(rgb('#d8d0c0')));
  f.rbox(f.b.s, -0.22, v1 + 0.05, -0.112, v1 + 0.14, Y0, 0.032, wc(rgb('#cfc6b4')));
  f.rbox(f.b.s, 0.112, v1 + 0.05, 0.22, v1 + 0.14, Y0, 0.032, wc(rgb('#cfc6b4')));
  frontDoor(f, 0, v1, Y0 + 0.058, 0.06, 0.078, wc(rgb('#2a5844')));
  porchLantern(f, 0.07, v1 + 0.022, Y0 + 0.12, activeLit);

  detail(f, () => {
    fence(f, u0, v1 + 0.18, u1, hv - 0.04, 0.04, iron, 0.24, Y0);
    if (!boarded) lampPost(f, -hu * 0.74, hv - 0.06, Y0, 0.085, activeLit > 0);
  });
  // garden beds either side of the stoop
  if (!boarded) for (const k of [-1, 1]) {
    flowerPatch(f, k * hu * 0.45, v1 + 0.09, 0.055, k < 0 ? ROSE : DAISY, BOX_HEDGE);
    flowerPatch(f, k * hu * 0.7, v1 + 0.09, 0.045, LAVENDER, BOX_HEDGE);
  }
}

/** 29. Malibu Curved-Glass Ocean Villa: stepped white stucco decks, curved lounge glass bay & turquoise lap pool. */
export function buildMalibuOceanModernVilla(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 249);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#d8cbb0')), 0, Y0);
  const stucco = wc(rgb('#f2eee6'));
  const teak = wc(rgb('#a4764a'));
  const glass = dayGlassTint(wc(rgb('#548ca4')), WARM_LIT, activeLit > 0, 0.15);

  // Rear 2-storey white coastal wing with 4-sided windows & grounded rooftop teak sun-pergola
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.76, v1 = hv * 0.12;
  const h1 = FLOOR_H * 2.1;
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h1, stucco, { top: wc(rgb('#c8ced4')) });
  windowsAround(f, u0, v0, u1, v1, [Y0 + 0.03, Y0 + FLOOR_H * 1.05], seed, { lit: activeLit, winH: 0.05 }, [0, 1, 2, 3]);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h1 + 0.004, 0.024, 0.016, stucco);
  // Grounded rooftop teak sun-pergola (4 posts + 5 slatted cross-beams)
  const pergBaseY = Y0 + h1 + 0.004;
  for (const px of [u0 + 0.18, u1 - 0.18]) {
    for (const pz of [v0 + 0.14, v1 - 0.14]) {
      f.box(f.b.s, px, pergBaseY, pz, 0.016, 0.064, 0.016, teak);
    }
  }
  for (let i = 0; i < 5; i++) {
    const bu = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 4);
    f.rbox(f.b.s, bu - 0.012, v0 + 0.12, bu + 0.012, v1 - 0.12, pergBaseY + 0.066, 0.012, shade(teak, 1.08));
  }
  // Cantilevered 2nd-floor +u ocean-view balcony overlooking pool
  balconyRow(f, hu * 0.08, u1 - 0.06, v1, Y0 + FLOOR_H * 1.02, 0.056, stucco, wc(rgb('#52606c')), true, 0);

  // Curved panoramic glass ocean-lounge drum projecting from -u front (capped cleanly in teak)
  const dr = Math.min(0.18, hu * 0.34);
  const drumU = -hu * 0.34, drumV = v1 + 0.04;
  f.cyl(f.b.g, drumU, Y0, drumV, dr, FLOOR_H * 1.25, glass, 12, dr, stucco, activeLit > 0 ? 0.5 : 0);
  f.cyl(f.b.s, drumU, Y0 + FLOOR_H * 1.25 + 0.002, drumV, dr + 0.025, 0.018, teak, 12);
  // Teak sun deck + self-colored glowing turquoise oceanfront pool (3.62) on +u terrace
  f.rbox(f.b.s, hu * 0.02, v1 + 0.04, hu * 0.82, hv * 0.74, Y0, 0.012, teak);
  f.rbox(f.b.g, hu * 0.08, v1 + 0.1, hu * 0.76, hv * 0.68, Y0 + 0.014, 0.008, POOL_WATER, { e: activeLit > 0 ? 3.62 : 0 });
  porchLantern(f, drumU, v1 + dr + 0.05, Y0 + FLOOR_H * 1.15, activeLit);

  detail(f, () => {
    // 6 slender bronze mullions hugging the curved glass drum + poolside loungers
    const mullionCol = wc(rgb('#5a544a'));
    for (let i = 0; i < 6; i++) {
      const ang = -Math.PI * 0.15 + (i / 5) * Math.PI * 1.3;
      const mu = drumU + Math.cos(ang) * (dr + 0.004);
      const mv = drumV + Math.sin(ang) * (dr + 0.004);
      f.box(f.b.m, mu, Y0 + 0.004, mv, 0.008, FLOOR_H * 1.24, 0.008, mullionCol);
    }
    if (!boarded) {
      f.rbox(f.b.s, hu * 0.14, hv * 0.76, hu * 0.28, hv * 0.84, Y0 + 0.004, 0.014, stucco);
      f.rbox(f.b.s, hu * 0.36, hv * 0.76, hu * 0.5, hv * 0.84, Y0 + 0.004, 0.014, stucco);
      bench(f, drumU, hv * 0.68, true, Y0);
    }
    f.tree(-hu * 0.72, hv * 0.68, 0.56, 0.18, false, Y0);
  });
}

/** 30. Art Deco Twin-Crown Apartments: limestone & buff-brick base splitting into twin setback residential towers. */
export function buildDecoTwinTowerApartments(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = mkCtx(lot, 253);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#9b958c')), 0, Y0);
  const buff = wc(rgb('#dfd2b8'));
  const lime = wc(rgb('#ede5d4'));
  const bronze = wc(rgb('#9b7a46'));
  const darkRoof = wc(rgb('#4d535c'));

  // Monumental 3-storey limestone podium base
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.8, v1 = hv * 0.68;
  const yBase = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: lime, trim: bronze, roof: darkRoof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
  }, seed);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, yBase + 0.004, 0.024, 0.016, bronze);
  // Proud Art Deco bronze vertical speed-fins & grand arched bronze entrance portal
  for (const fu of [-hu * 0.72, -hu * 0.24, hu * 0.24, hu * 0.72]) {
    f.rbox(f.b.m, fu - 0.007, v1 + 0.007, fu + 0.007, v1 + 0.017, Y0 + 0.004, yBase - Y0 - 0.058, bronze);
  }
  const portalGlass = dayGlassTint(wc(rgb('#527a92')), WARM_LIT, activeLit > 0, 0.15);
  f.rbox(f.b.m, -0.088, v1 + 0.007, 0.088, v1 + 0.016, Y0 + 0.004, FLOOR_H * 1.05, bronze);
  archFace(f, f.b.g, 0, v1 + 0.016, 0, 1, 0, 0.068, Y0 + 0.006, Y0 + FLOOR_H * 0.98, portalGlass, activeLit > 0 ? 0.56 : 0, 0.004);

  // Twin symmetrical setback Art Deco residential towers rising from podium
  const towerFl = lot.level >= 3 ? 5 : 3;
  const tw = (u1 - u0) * 0.38;
  // Framed sky-terrace skylight monitor on central podium saddle between the twin towers
  const saddleHalf = Math.max(0.026, (u1 - u0) * 0.5 - 0.04 - tw - 0.014);
  f.rbox(f.b.m, -saddleHalf, v0 + 0.14, saddleHalf, v1 - 0.14, yBase + 0.005, 0.016, bronze);
  f.rbox(f.b.g, -saddleHalf + 0.008, v0 + 0.15, saddleHalf - 0.008, v1 - 0.15, yBase + 0.022, 0.018, portalGlass, { e: activeLit > 0 ? 0.48 : 0 });
  f.rbox(f.b.m, -0.006, v0 + 0.148, 0.006, v1 - 0.148, yBase + 0.042, 0.008, bronze);

  for (const [idx, tu0] of [
    [0, u0 + 0.04],
    [1, u1 - 0.04 - tw],
  ] as const) {
    const tu1 = tu0 + tw;
    const tyTop = windowedBlock(f, tu0, v0 + 0.06, tu1, v1 - 0.06, yBase + 0.005, towerFl, {
      wall: buff, trim: bronze, roof: darkRoof, lit: activeLit, boarded, parapet: false, clutter: false, entrance: false,
    }, seed + (idx + 1) * 31);
    for (const fu of [tu0 + tw * 0.22, tu1 - tw * 0.22]) {
      f.rbox(f.b.m, fu - 0.006, v1 - 0.053, fu + 0.006, v1 - 0.044, yBase + 0.008, tyTop - yBase - 0.062, bronze);
    }
    const cu = (tu0 + tu1) * 0.5, cv = (v0 + v1) * 0.5;
    // Stepped bronze pyramidal lantern crowns (with dark-metal fallback when unlit)
    f.rbox(f.b.s, tu0 + 0.03, v0 + 0.1, tu1 - 0.03, v1 - 0.1, tyTop + 0.004, 0.048, lime, { top: bronze });
    f.hip(f.b.m, cu, tyTop + 0.054, cv, tw * 0.72, (v1 - v0 - 0.2) * 0.82, 0.072, bronze);
    if (activeLit > 0) {
      f.cyl(f.b.e, cu, tyTop + 0.126, cv, 0.018, 0.026, PORCH_GLOW, 6, 0.012, undefined, 2.85);
    } else {
      f.cyl(f.b.m, cu, tyTop + 0.126, cv, 0.018, 0.026, darkRoof, 6, 0.012);
    }
  }
  porchLantern(f, 0, v1 + 0.02, Y0 + FLOOR_H * 1.12, activeLit);

  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.72, hv * 0.82, Y0, 0.09, activeLit > 0);
      lampPost(f, hu * 0.72, hv * 0.82, Y0, 0.09, activeLit > 0);
    }
  });
}

// ============================================================================
// CATALOG EXPORT, SPATIALLY ANTI-CLUSTERED PICKER & LIVING INSPECTOR LOOKUP
// ============================================================================

export const RESIDENTIAL_EXPANSION_VARIANTS: readonly ResidentialExpansionEntry[] = [
  // Houses (11) — calibrated across Age I (era 1), Age II (eras 2-3), and Age III (eras 4-5)
  { id: 'cape_cod_cottage', label: 'Cape Cod Shingle Cottage', style: 'New England Coastal', fn: buildCapeCodCottage, structures: ['house'], minEra: 1 },
  { id: 'a_frame_chalet', label: 'Alpine A-Frame Chalet', style: 'Mountain Modern', fn: buildAFrameChalet, structures: ['house'], minEra: 4 },
  { id: 'saltbox_colonial', label: 'New England Saltbox House', style: 'Colonial Timber', fn: buildSaltboxColonial, structures: ['house'], minEra: 1 },
  { id: 'adobe_pueblo_home', label: 'Santa Fe Adobe Casita', style: 'Southwestern Pueblo', fn: buildAdobePuebloHome, structures: ['house'], minEra: 1 },
  { id: 'japanese_machiya', label: 'Kyoto Timber Machiya', style: 'Traditional Machiya', fn: buildJapaneseMachiya, structures: ['house'], minEra: 1 },
  { id: 'nordic_sod_cottage', label: 'Nordic Grass-Roof Cabin', style: 'Scandinavian Folk', fn: buildNordicSodCottage, structures: ['house'], minEra: 1 },
  { id: 'victorian_queen_anne', label: 'Queen Anne Turret House', style: 'Victorian Revival', fn: buildVictorianQueenAnne, structures: ['house'], minEra: 2 },
  { id: 'mid_century_split_level', label: 'Mid-Century Split-Level Home', style: 'Mid-Century Modern', fn: buildMidCenturySplitLevel, structures: ['house'], minEra: 4 },
  { id: 'coastal_stilt_bungalow', label: 'Coastal Veranda Beach House', style: 'Coastal Vernacular', fn: buildCoastalStiltBungalow, structures: ['house'], minEra: 2 },
  { id: 'courtyard_atrium_house', label: 'Modern Courtyard Atrium Home', style: 'Contemporary Minimalist', fn: buildCourtyardAtriumHouse, structures: ['house'], minEra: 4 },
  // Townhouses (7)
  { id: 'amsterdam_canal_house', label: 'Amsterdam Neck-Gable Canal House', style: 'Dutch Canal Row', fn: buildAmsterdamCanalHouse, structures: ['townhouse'], minEra: 1 },
  { id: 'london_georgian_terrace', label: 'Georgian Cream Stucco Terrace', style: 'Georgian Townhouse', fn: buildLondonGeorgianTerrace, structures: ['townhouse'], minEra: 2 },
  { id: 'charleston_single_house', label: 'Charleston Piazza Rowhouse', style: 'Southern Piazza', fn: buildCharlestonSingleHouse, structures: ['townhouse'], minEra: 2 },
  { id: 'montreal_duplex_stair', label: 'Montreal Spiral-Stair Duplex', style: 'Québécois Triplex', fn: buildMontrealDuplexStair, structures: ['townhouse'], minEra: 3 },
  { id: 'scandi_timber_row', label: 'Scandinavian Gable Townhouses', style: 'Nordic Modern Row', fn: buildScandiTimberRow, structures: ['townhouse'], minEra: 4 },
  { id: 'mews_carriage_row', label: 'Cobblestone Mews Carriage Homes', style: 'Heritage Mews', fn: buildMewsCarriageRow, structures: ['townhouse'], minEra: 2 },
  // Villas (6)
  { id: 'tuscan_cypress_villa', label: 'Tuscan Loggia Hilltop Villa', style: 'Italian Renaissance Villa', fn: buildTuscanCypressVilla, structures: ['villa'], minEra: 1 },
  { id: 'french_chateau_manor', label: 'Loire Slate-Roof Château', style: 'French Château', fn: buildFrenchChateauManor, structures: ['villa'], minEra: 2 },
  { id: 'bali_tropical_pavilion', label: 'Balinese Resort Courtyard Villa', style: 'Tropical Pavilion', fn: buildBaliTropicalPavilion, structures: ['villa'], minEra: 2 },
  { id: 'cantilever_cliff_villa', label: 'Cantilevered Glass Cliff Villa', style: 'Modernist Estate', fn: buildCantileverCliffVilla, structures: ['villa'], minEra: 4 },
  { id: 'english_arts_crafts_manor', label: 'Arts & Crafts Half-Timber Manor', style: 'English Manor', fn: buildEnglishArtsCraftsManor, structures: ['villa'], minEra: 2 },
  // Apartments (6)
  { id: 'vienna_courtyard_block', label: 'Viennese Gemeindebau Courtyard', style: 'Central European Block', fn: buildViennaCourtyardBlock, structures: ['apartment'], minEra: 3 },
  { id: 'brutalist_terrace_flats', label: 'Stepped Concrete Terrace Flats', style: 'Terraced Modernist', fn: buildBrutalistTerraceFlats, structures: ['apartment'], minEra: 4 },
  { id: 'mediterranean_balcony_flats', label: 'Riviera Arch-Balcony Apartments', style: 'Mediterranean Mid-Rise', fn: buildMediterraneanBalconyFlats, structures: ['apartment'], minEra: 3 },
  { id: 'nordic_mass_timber_tower', label: 'Cross-Laminated Timber Mid-Rise', style: 'Nordic Mass Timber', fn: buildNordicMassTimberTower, structures: ['apartment'], minEra: 4 },
  { id: 'bio_tower_apartments', label: 'Biophilic Sky-Garden Tower', style: 'Biophilic High-Rise', fn: buildBioTowerApartments, structures: ['apartment'], minEra: 4 },
  // +4 Expansion additions (reaching 30 Residential)
  { id: 'pacific_northwest_modern', label: 'Pacific Northwest Cedar Pavilion', style: 'Northwest Modern', fn: buildPacificNorthwestModern, structures: ['house'], minEra: 4 },
  { id: 'savannah_federal_row', label: 'Savannah Iron-Stoop Rowhouse', style: 'Federal Rowhouse', fn: buildSavannahFederalRow, structures: ['townhouse'], minEra: 2 },
  { id: 'malibu_ocean_modern_villa', label: 'Malibu Curved-Glass Ocean Villa', style: 'Coastal Modernist', fn: buildMalibuOceanModernVilla, structures: ['villa'], minEra: 4 },
  { id: 'deco_twin_tower_apartments', label: 'Art Deco Twin-Crown Apartments', style: 'Pre-War Twin Tower', fn: buildDecoTwinTowerApartments, structures: ['apartment'], minEra: 4 },
  // +40 Expansion Wave 2 (reaching 70 Residential)
  ...RESIDENTIAL_EXPANSION_2_VARIANTS,
  // 700-design catalog wave: 35 each of houses, townhouses, villas and apartments
  ...RES_HOUSES_CATALOG,
  ...RES_TOWNHOUSES_CATALOG,
  ...RES_VILLAS_CATALOG,
  ...RES_APARTMENTS_CATALOG,
  ...mottled(RES_HOUSES2_CATALOG),
  ...mottled(RES_TOWNHOUSES2_CATALOG),
  ...mottled(RES_VILLAS2_CATALOG),
  ...mottled(RES_APARTMENTS2_CATALOG),
  // Pride & 400 buildings wave (docs/features/pride-and-400-buildings.md)
  ...HOMES2_CATALOG,
  ...HOMES3_CATALOG,
];

const BY_STRUCT = new Map<StructureType, ResidentialExpansionEntry[]>();
for (const entry of RESIDENTIAL_EXPANSION_VARIANTS) {
  for (const st of entry.structures) {
    const list = BY_STRUCT.get(st);
    if (list) list.push(entry);
    else BY_STRUCT.set(st, [entry]);
  }
}

export function selectResidentialExpansionEntry(
  st: StructureType,
  tx: number,
  ty: number,
  era: number,
  d: VisualDistrict,
  theme: string,
  r: (salt: number) => number
): ResidentialExpansionEntry | null {
  if (theme !== 'auto_era' || d === 'oldtown') return null;
  const all = BY_STRUCT.get(st);
  if (!all || all.length === 0) return null;
  const eligible = all.filter((e) => era >= e.minEra && era <= (e.maxEra ?? 5));
  if (eligible.length === 0) return null;
  // Calibrated share across all 3 ages so new games show vernacular expansion homes right away
  // while leaving ~52%+ for tribal/heritage homeVariants, SC3K classics, World Styles & modular bases.
  // Combine gate + variant selection in one stratified lattice (`totalSlots`) on real tile coords so
  // every building in the 70-design catalog gets guaranteed uniform coverage with zero coin-flip dropout.
  const share = era <= 1 ? 0.36 : era <= 2 ? 0.42 : 0.48;
  const salt = 543 + st.length * 19 + st.charCodeAt(0) * 7;
  const k = r(541);
  if (Math.abs(k - hash01(tx, ty, 541)) > 1e-9) {
    if (k >= share) return null;
    return eligible[stratifiedIndex(tx, ty, eligible.length, salt)];
  }
  const totalSlots = Math.max(eligible.length, Math.round(eligible.length / share));
  const slot = stratifiedIndex(tx, ty, totalSlots, salt);
  return slot < eligible.length ? eligible[slot] : null;
}

/**
 * Picks a residential expansion variant using deterministic 2D lattice anti-clustering.
 * Runs in AD5_R8_PICKERS after `pickHomeVariant` and `pickSc3kVariant`, before `pickOrganicWorldStyleVariant`.
 */
export function pickResidentialExpansionVariant(
  st: StructureType,
  lot: Lot,
  d: VisualDistrict
): LotBuilder | null {
  const [dx, dy] = seededXY(lot.tx, lot.ty, effectiveDesignSeed(lot.t), lot.w, lot.h);
  return selectResidentialExpansionEntry(st, dx, dy, lot.era, d, lot.theme ?? 'auto_era', lot.r)?.fn ?? null;
}
