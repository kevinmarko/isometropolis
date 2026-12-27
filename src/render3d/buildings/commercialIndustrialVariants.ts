/**
 * Commercial & Industrial Park, Company, Factory & Warehouse 3D Variant Catalog (36 distinct designs).
 *
 * Eliminates visual repetition across commercial strips, corporate business parks, showrooms,
 * data centers, factories, specialty plants, and fulfillment warehouses. Uses deterministic
 * 2D lattice stratification (`stratifiedIndex` in `spatialVariety.ts`) so adjacent lots never
 * repeat the same design and every style in the catalog shows up uniformly across zones.
 *
 * Art-direction compliance:
 *   - Merged vertex-color batches only (`f.b.s`, `f.b.g`, `f.b.m`, `f.b.e`); zero per-building meshes.
 *   - Zero coplanar face overlaps (`pad`/`rbox` strictly stacked with >= 0.004 clearance; `clutter: false`).
 *   - Strict dark-lot zero-emissive (`activeLit = boarded ? 0 : lot.lit`, never emit `e > 0` when 0).
 *   - Real `materials3d.ts` emissive bands: 0.12–0.228 office, 0.23–0.88 residential, 2.6–3.4 steady accents.
 *   - Fine props wrapped in `detail()`.
 */
import type { StructureType } from '../../types.ts';
import type { VisualDistrict } from './districtStyle.ts';
import { rgb, type RGB } from '../geoKit.ts';
import {
  FLOOR_H,
  car,
  cargoCrates,
  chimneyStack,
  container,
  cornice,
  detail,
  fence,
  flagPole,
  lampPost,
  mansard,
  pad,
  parapet,
  pick,
  pitchedRoof,
  plinth,
  shopfrontUnits,
  stripedAwning,
  waterTank,
  weatherCol,
  windowRows,
  windowedBlock,
  type Lot,
} from './kit.ts';
import { archFace } from './heroKit.ts';
import { lorry, propForklift, propPallet } from './industrial.ts';
import { dayGlassTint, WARM_LIT } from './world/shared.ts';
import { paint, panels, panes, roofBox, roofEdge, signBoard, stripes } from './civicKit.ts';
import {
  back,
  bikeRack,
  bins,
  bladeSign,
  bollards,
  cafeSet,
  course,
  downpipe,
  drums,
  flowerBed,
  framedWindows,
  front,
  left,
  menuBoard,
  palletStack,
  pilasters,
  right,
  rollerDoor,
  roofDuct,
  roofVents,
  sacks,
  seat,
  sideDoor,
  tub,
} from './tradeDressing.ts';
import type { LotBuilder } from './registry.ts';
import { COMMERCIAL_EXPANSION_VARIANTS } from './commercialExpansion.ts';
import { INDUSTRIAL_EXPANSION_VARIANTS } from './industrialExpansion.ts';
import { COM_SHOPS_FOOD_CATALOG } from './catalog/comShopsFood.ts';
import { COM_SHOPS_FOOD2_CATALOG } from './catalog/comShopsFood2.ts';
import { COM_RETAIL_BANKS_CATALOG } from './catalog/comRetailBanks.ts';
import { COM_RETAIL_BANKS2_CATALOG } from './catalog/comRetailBanks2.ts';
import { COM_OFFICES_CATALOG } from './catalog/comOffices.ts';
import { COM_OFFICES2_CATALOG } from './catalog/comOffices2.ts';
import { IND_HEAVY_CATALOG } from './catalog/indHeavy.ts';
import { IND_LOGISTICS_CATALOG } from './catalog/indLogistics.ts';
import { INDUSTRY2_CATALOG } from './catalog/industry2.ts';
import { mottled } from './catalog/mottleWindows.ts';
import { COM_VENUES2_CATALOG } from './catalog/comVenues2.ts';
import { COM_OFFICES3_CATALOG } from './catalog/comOffices3.ts';
import { IND_WORKS2_CATALOG } from './catalog/indWorks2.ts';
import { IND_DEPOTS2_CATALOG } from './catalog/indDepots2.ts';
import { registerCommercialIndustrialCatalog } from './catalogRegistry.ts';

interface BuildCtx {
  f: Lot['f'];
  hu: number;
  hv: number;
  boarded: boolean;
  activeLit: number;
  wc: (c: RGB) => RGB;
  seed: number;
}

function makeCtx(lot: Lot, prime: number): BuildCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return {
    f: lot.f,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit: boarded ? 0 : lot.lit,
    wc: (c: RGB) => weatherCol(lot, c),
    seed: lot.tx * prime + lot.ty * 37,
  };
}

const Y0 = 0.008;

// ============================================================================
// WAREHOUSES & LOGISTICS HUBS (8 distinct designs)
// ============================================================================

/** 1. Cold-Storage & Reefer Depot: insulated white ribbed hall, blue dock seals & rooftop condensers. */
export function buildColdStorageDepot(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 101);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#555d66')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.86, v1 = hv * 0.24;
  const h = FLOOR_H * 2.05;
  const iceWhite = wc(rgb('#e6eef4'));
  const coldBlue = wc(rgb('#2e7bb8'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, iceWhite, { top: wc(rgb('#c9d8e4')) });
  // Blue cold-chain header stripe + insulated reefer dock seals
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.012, Y0 + h - 0.044, 0.03, coldBlue);
  for (const du of [-hu * 0.5, 0, hu * 0.5]) {
    f.rbox(f.b.s, du - 0.08, v1 + 0.002, du + 0.08, v1 + 0.024, Y0, 0.11, coldBlue);
    f.face(f.b.s, du, v1 + 0.024, 0, 1, -0.055, 0.055, Y0 + 0.01, Y0 + 0.095, wc(rgb('#464e58')), 0, 0.004);
  }
  // Rooftop condenser bank + crisp perimeter parapet (5th-facade polish)
  const ry = Y0 + h + 0.005;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.024, 0.016, iceWhite);
  for (let i = 0; i < 4; i++) {
    const cu = u0 + 0.14 + i * ((u1 - u0 - 0.28) / 3);
    f.rbox(f.b.m, cu - 0.05, v0 + 0.12, cu + 0.05, v0 + 0.28, ry, 0.055, wc(rgb('#8896a4')));
  }
  if (activeLit > 0) {
    f.box(f.b.e, u0 + 0.08, Y0 + h + 0.02, v1, 0.024, 0.014, 0.024, rgb('#b8ecff'), { e: 2.9 });
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.5, v1 + 0.18, Y0, false, iceWhite, coldBlue);
      lorry(f, hu * 0.5, v1 + 0.18, Y0, false, coldBlue, iceWhite);
    }
  });
  roofEdge(f, u0 + 0.03, v0 + 0.03, u1 - 0.03, v1 - 0.03, ry + 0.002, 0.03, coldBlue);
  stripes(f, -hu * 0.8, hu * 0.8, v1 + 0.04, hv * 0.94, Y0 + 0.0025, 4, 0.012, wc(rgb('#e8c84a')));
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.17, 0.17, Y0 + h * 0.5, Y0 + h * 0.78, coldBlue, wc(rgb('#f4f8fb')), 5);

  // Insulated panel ribs, a staff door and office window on the flank, reefer pallets on the apron.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const rib = wc(rgb('#c3d0da'));
  pilasters(f, left(u0, mv), -half + 0.03, half - 0.03, Y0, Y0 + h - 0.05, 4, rib);
  pilasters(f, back(v0), u0 + 0.04, u1 - 0.04, Y0, Y0 + h - 0.05, 6, rib);
  sideDoor(f, right(u1, mv), half - 0.07, Y0, coldBlue, { canopy: coldBlue });
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.14, Y0 + 0.04, Y0 + 0.085, 2, activeLit, { frame: coldBlue, seed });
  downpipe(f, right(u1, mv), -half + 0.025, Y0, Y0 + h);
  downpipe(f, left(u0, mv), half - 0.015, Y0, Y0 + h);
  roofDuct(f, u0 + 0.12, v0 + 0.34, u1 - 0.12, v0 + 0.37, ry);
  if (!boarded) {
    palletStack(f, hu * 0.74, hv * 0.52, Y0, 2, wc(rgb('#d8e6ee')));
    bins(f, -hu * 0.86, hv * 0.44, Y0, 2);
    bollards(f, -hu * 0.26, -hu * 0.2, v1 + 0.04, Y0, 2);
    bollards(f, hu * 0.2, hu * 0.26, v1 + 0.04, Y0, 2);
  }
}

/** 2. Fulfillment Mega-Center: tilt-up concrete & terracotta banding, clerestory sorting monitor, solar PV. */
export function buildFulfillmentMegaCenter(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 103);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#50565c')), 0, Y0);
  const u0 = -hu * 0.9, u1 = hu * 0.9, v0 = -hv * 0.86, v1 = hv * 0.28;
  const h = FLOOR_H * 1.9;
  const wall = wc(rgb('#cfc9bf'));
  const bandCol = wc(pick([rgb('#c45b32'), rgb('#2b5c8a'), rgb('#3d7a5e')], lot.r(501)));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: wc(rgb('#a8997c')) });
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.04, 0.028, bandCol);
  // Clerestory sorting lantern running down center of roof
  const ry = Y0 + h + 0.004;
  f.rbox(f.b.s, u0 + 0.1, (v0 + v1) * 0.5 - 0.09, u1 - 0.1, (v0 + v1) * 0.5 + 0.09, ry, 0.055, wc(rgb('#dce2e8')));
  f.face(f.b.g, 0, (v0 + v1) * 0.5 + 0.09, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, ry + 0.01, ry + 0.045, wc(rgb('#78a4c2')), activeLit > 0 ? 0.2 : 0, 0.004);
  // Solar panel strips flanking the clerestory
  f.rbox(f.b.g, u0 + 0.08, v0 + 0.06, u1 - 0.08, (v0 + v1) * 0.5 - 0.14, ry + 0.004, 0.012, wc(rgb('#264266')));
  for (let i = 0; i < 4; i++) {
    const du = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 3);
    f.face(f.b.s, du, v1, 0, 1, -0.06, 0.06, Y0 + 0.01, Y0 + 0.095, wc(rgb('#464e58')), 0, 0.005);
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.34, v1 + 0.18, Y0, false, bandCol, wc(rgb('#dce2e8')));
      propPallet(f, hu * 0.58, hv * 0.68, Y0, wc(rgb('#c49658')));
      lampPost(f, -hu * 0.8, hv * 0.78, Y0, 0.11, activeLit > 0);
    }
  });
  stripes(f, -hu * 0.8, hu * 0.8, v1 + 0.03, hv * 0.9, Y0 + 0.0025, 5, 0.01, wc(rgb('#e6e2d8')));
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.18, 0.18, Y0 + h * 0.42, Y0 + h * 0.74, bandCol, wc(rgb('#fbf3e2')), 5);

  // Roll-up dock doors, tilt-up panel joints, a staff entrance with office windows and outbound parcels.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  for (let i = 0; i < 4; i++) {
    const du = u0 + 0.16 + i * ((u1 - u0 - 0.32) / 3);
    rollerDoor(f, front(v1), du, Y0, 0.11, 0.1, wc(rgb('#8c969e')), bandCol);
  }
  const joint = wc(rgb('#b2aa9c'));
  pilasters(f, left(u0, mv), -half + 0.025, half - 0.025, Y0, Y0 + h - 0.045, 4, joint);
  pilasters(f, back(v0), u0 + 0.03, u1 - 0.03, Y0, Y0 + h - 0.045, 6, joint);
  sideDoor(f, right(u1, mv), half - 0.065, Y0, bandCol);
  framedWindows(f, right(u1, mv), -half + 0.04, half - 0.13, Y0 + 0.03, Y0 + 0.07, 3, activeLit, { frame: bandCol, seed });
  downpipe(f, right(u1, mv), -half + 0.018, Y0, Y0 + h);
  if (!boarded) {
    palletStack(f, hu * 0.74, v1 + 0.08, Y0, 2, wc(rgb('#c49658')));
    bollards(f, -hu * 0.7, hu * 0.7, hv * 0.92, Y0, 4);
  }
}

/** 3. Urban Self-Storage Facility: 3-storey modern cube with bright roll-up bay doors & glass lobby. */
export function buildUrbanSelfStorage(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 107);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5c6066')), 0, Y0);
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.82, v1 = hv * 0.48;
  const h = FLOOR_H * 2.85;
  const shutterCol = wc(pick([rgb('#e07324'), rgb('#288894'), rgb('#c83b36')], lot.r(502)));
  const concrete = wc(rgb('#d2d6dc'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, concrete, { top: wc(rgb('#586068')) });
  // Upper-floor reflective display glass corridor with subtle shutter tint
  const corridorGlass = dayGlassTint(wc(rgb('#527c92')), shutterCol, activeLit > 0, 0.2);
  for (const rowY of [Y0 + FLOOR_H * 1.15, Y0 + FLOOR_H * 2.0]) {
    f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, rowY, rowY + 0.055, corridorGlass, activeLit > 0 ? 0.21 : 0, 0.005);
  }
  // Ground-floor row of colored roll-up bays + glazed corner leasing office with opaque metal roof cap
  for (let i = 0; i < 4; i++) {
    const du = u0 + 0.14 + i * ((u1 - u0 - 0.34) / 3);
    f.face(f.b.s, du, v1, 0, 1, -0.05, 0.05, Y0 + 0.01, Y0 + 0.09, shutterCol, 0, 0.005);
  }
  f.rbox(f.b.g, u1 - 0.22, v1 + 0.008, u1 - 0.02, v1 + 0.12, Y0, FLOOR_H * 1.05, wc(rgb('#5288a6')), {
    e: activeLit > 0 ? 0.2 : 0,
  });
  f.rbox(f.b.m, u1 - 0.23, v1 + 0.004, u1 - 0.01, v1 + 0.13, Y0 + FLOOR_H * 1.05 + 0.002, 0.016, concrete);
  f.rbox(f.b.s, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h + 0.003, 0.024, shutterCol, { top: wc(rgb('#c9bfa9')) });
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.42, hv * 0.72, true, wc(rgb('#dde2e8')), Y0);
      lampPost(f, hu * 0.72, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });
  roofEdge(f, u0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, Y0 + h + 0.0295, 0.03, shutterCol);
  roofBox(f, u1 - 0.17, v1 - 0.13, Y0 + h + 0.027, 0.13, 0.09, 0.045, wc(rgb('#e7e3da')));
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.2, 0.2, Y0 + h * 0.56, Y0 + h * 0.82, shutterCol, wc(rgb('#fff6ea')), 4);

  // Every unit door has its own frame; the flank gets unit hatches, windows and a fire door.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  for (let i = 0; i < 4; i++) {
    const du = u0 + 0.14 + i * ((u1 - u0 - 0.34) / 3);
    rollerDoor(f, front(v1 + 0.0015), du, Y0, 0.098, 0.088, shutterCol, wc(rgb('#eef0ee')));
  }
  for (const k of [-0.6, 0.6]) rollerDoor(f, right(u1, mv), k * half * 0.55, Y0, 0.085, 0.085, shutterCol, wc(rgb('#eef0ee')));
  framedWindows(f, right(u1, mv), -half + 0.04, half - 0.04, Y0 + FLOOR_H * 1.15, Y0 + FLOOR_H * 1.15 + 0.045, 4, activeLit, { frame: wc(rgb('#eef0ee')), seed });
  framedWindows(f, left(u0, mv), -half + 0.04, half - 0.04, Y0 + FLOOR_H * 1.15, Y0 + FLOOR_H * 1.15 + 0.045, 3, activeLit, { seed: seed + 1 });
  framedWindows(f, back(v0), u0 + 0.05, u1 - 0.05, Y0 + FLOOR_H * 1.15, Y0 + FLOOR_H * 1.15 + 0.045, 3, activeLit, { seed: seed + 2 });
  sideDoor(f, left(u0, mv), 0, Y0, shutterCol, { canopy: shutterCol });
  downpipe(f, right(u1, mv), half - 0.012, Y0, Y0 + h);
  if (!boarded) {
    palletStack(f, -hu * 0.78, v1 + 0.09, Y0, 2, wc(rgb('#c49658')));
    bollards(f, -hu * 0.6, hu * 0.4, hv * 0.92, Y0, 3, shutterCol);
  }
}

/** 4. Intermodal Container Yard & Freight Shed: stacked shipping containers, yellow gantry & dispatch booth. */
export function buildIntermodalFreightYard(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 109);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#585e64')), 0, Y0);
  const cCols = [rgb('#b83e32'), rgb('#2d689c'), rgb('#d68b24'), rgb('#2e7d5e')];
  // Stacked container rows on left & center (container takes u, y, v, alongU, col)
  container(f, -hu * 0.46, Y0, -hv * 0.42, true, wc(cCols[0]));
  container(f, -hu * 0.46, Y0 + 0.075, -hv * 0.42, true, wc(cCols[1]));
  container(f, -hu * 0.46, Y0, hv * 0.02, true, wc(cCols[2]));
  container(f, hu * 0.12, Y0, -hv * 0.42, true, wc(cCols[3]));
  container(f, hu * 0.12, Y0 + 0.075, -hv * 0.42, true, wc(cCols[0]));
  // Overhead yellow rubber-tired gantry crane spanning containers
  const craneY = Y0 + 0.23;
  const craneCol = wc(rgb('#e2a628'));
  for (const cu of [-hu * 0.76, hu * 0.44]) {
    f.box(f.b.m, cu, Y0, -hv * 0.42, 0.022, 0.23, 0.022, craneCol);
  }
  f.rbox(f.b.m, -hu * 0.78, -hv * 0.46, hu * 0.46, -hv * 0.38, craneY, 0.026, craneCol);
  // Dispatch office cabin on right front corner
  f.rbox(f.b.s, hu * 0.44, hv * 0.22, hu * 0.84, hv * 0.66, Y0, FLOOR_H * 1.15, wc(rgb('#cbd2d8')));
  f.face(f.b.g, hu * 0.64, hv * 0.66, 0, 1, -0.14, 0.14, Y0 + 0.04, Y0 + 0.1, wc(rgb('#5288a6')), activeLit > 0 ? 0.2 : 0, 0.005);
  if (activeLit > 0) {
    f.box(f.b.e, -hu * 0.76, craneY + 0.032, -hv * 0.42, 0.028, 0.016, 0.028, rgb('#fff2c4'), { e: 2.95 });
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.22, hv * 0.62, Y0, true, wc(rgb('#d8dde4')), wc(rgb('#2d689c')));
      propForklift(f, hu * 0.22, hv * 0.56, Y0, 1, craneCol);
    }
  });
  stripes(f, -hu * 0.78, hu * 0.32, hv * 0.3, hv * 0.32, Y0 + 0.0025, 5, 0.07, wc(rgb('#e8c84a')));
  paint(f, -hu * 0.8, hv * 0.84, hu * 0.36, hv * 0.87, Y0 + 0.0025, wc(rgb('#e8c84a')));
  detail(f, () => container(f, hu * 0.56, Y0, -hv * 0.36, false, wc(cCols[2])));

  // Dispatch cabin door and roof, container door bars, more boxes, drums and a perimeter fence.
  sideDoor(f, right(hu * 0.84, hv * 0.44), 0, Y0, wc(rgb('#2d689c')), { width: 0.044, height: 0.078 });
  framedWindows(f, back(hv * 0.22, hu * 0.64), -0.08, 0.08, Y0 + 0.04, Y0 + 0.09, 2, activeLit, { seed: 7 });
  roofVents(f, Y0 + FLOOR_H * 1.15, [[hu * 0.58, hv * 0.36]]);
  detail(f, () => {
    const bar = wc(rgb('#e8e4da'));
    for (const [cu, cv, top] of [[-hu * 0.46, -hv * 0.42, 2], [hu * 0.12, -hv * 0.42, 2], [-hu * 0.46, hv * 0.02, 1]]) {
      for (let k = 0; k < top; k++) {
        for (const du of [-0.06, 0, 0.06]) {
          f.face(f.b.s, cu + du, cv + 0.035, 0, 1, -0.003, 0.003, Y0 + 0.008 + k * 0.075, Y0 + 0.062 + k * 0.075, bar, 0, 0.004);
        }
      }
    }
  });
  if (!boarded) {
    detail(f, () => container(f, hu * 0.12, Y0, -hv * 0.74, true, wc(cCols[2])));
    drums(f, -hu * 0.82, hv * 0.44, Y0, 3, wc(rgb('#2d689c')));
    palletStack(f, hu * 0.56, -hv * 0.02, Y0, 2, wc(rgb('#c49658')));
    bollards(f, -hu * 0.8, hu * 0.3, hv * 0.93, Y0, 4);
  }
}

/** 5. Timber & Building-Supply Lumberyard Warehouse: open-front cantilever racks & timber bunks. */
export function buildTimberSupplyWarehouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 113);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#787268')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = -hv * 0.08;
  const h = FLOOR_H * 1.75;
  const woodWall = wc(rgb('#a47148'));
  const roofCol = wc(rgb('#5d806a'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, woodWall);
  pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, Y0 + h, 0.1, roofCol, { kind: 'gable', overhang: 0.015 });
  // Open-sided cantilever lumber canopy on front-left
  const canU0 = -hu * 0.84, canU1 = hu * 0.14, canV0 = hv * 0.16, canV1 = hv * 0.62;
  for (const pu of [canU0 + 0.06, (canU0 + canU1) * 0.5, canU1 - 0.06]) {
    f.box(f.b.m, pu, Y0, (canV0 + canV1) * 0.5, 0.018, 0.14, 0.018, wc(rgb('#4e5860')));
  }
  f.rbox(f.b.s, canU0, canV0, canU1, canV1, Y0 + 0.142, 0.016, roofCol);
  // Stacked pale-pine lumber bunks under canopy
  f.rbox(f.b.s, canU0 + 0.04, canV0 + 0.04, canU1 - 0.04, canV1 - 0.04, Y0, 0.065, wc(rgb('#d6b27c')));
  // Retail hardware counter cabin on front-right
  f.rbox(f.b.s, hu * 0.26, hv * 0.14, hu * 0.84, hv * 0.66, Y0, FLOOR_H * 1.25, wc(rgb('#d8d0c0')));
  f.face(f.b.g, hu * 0.55, hv * 0.66, 0, 1, -0.18, 0.18, Y0 + 0.025, Y0 + 0.11, wc(rgb('#528098')), activeLit > 0 ? 0.2 : 0, 0.005);
  detail(f, () => {
    if (!boarded) {
      propForklift(f, -hu * 0.1, hv * 0.74, Y0, -1, wc(rgb('#e2a628')));
      lampPost(f, hu * 0.76, hv * 0.78, Y0, 0.11, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.13, 0.13, Y0 + h * 0.42, Y0 + h * 0.72, wc(rgb('#6b482f')), wc(rgb('#f1e4c8')), 4);
  stripes(f, canU0 + 0.05, canU1 - 0.05, canV0 + 0.05, canV1 - 0.05, Y0 + 0.0675, 4, 0.016, wc(rgb('#a8824f')));

  // Sawn-board cladding, a yard door, log stack and plank racks say "timber merchant".
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const batten = wc(rgb('#8a5a36'));
  pilasters(f, left(u0, mv), -half + 0.02, half - 0.02, Y0, Y0 + h - 0.01, 6, batten, 0.012, 0.008);
  pilasters(f, back(v0), u0 + 0.03, u1 - 0.03, Y0, Y0 + h - 0.01, 10, batten, 0.012, 0.008);
  framedWindows(f, back(v0 - 0.008), u0 + 0.1, u1 - 0.1, Y0 + h * 0.45, Y0 + h * 0.72, 3, activeLit, { frame: wc(rgb('#e8dcc4')), seed: 11 });
  rollerDoor(f, front(v1), -hu * 0.34, Y0, 0.16, 0.12, wc(rgb('#6f7a70')), batten);
  sideDoor(f, front(v1), hu * 0.06, Y0, roofCol, { canopy: roofCol });
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  sideDoor(f, front(hv * 0.66, hu * 0.72), 0, Y0, batten, { width: 0.042, height: 0.085 });
  detail(f, () => {
    // Round logs stacked end-on beside the shed
    for (const [dv, yy] of [[-0.025, 0], [0.025, 0], [0, 0.04]]) {
      f.hcylU(f.b.s, hu * 0.02, hu * 0.2, hv * 0.04 + dv, Y0 + 0.024 + yy, 0.023, wc(rgb('#9c6c42')), 6);
    }
  });
  if (!boarded) {
    palletStack(f, -hu * 0.72, hv * 0.76, Y0, 2, wc(rgb('#d6b27c')));
    bins(f, hu * 0.36, hv * 0.76, Y0, 1);
  }
}

/** 6. Bulk Grain & Silo Storage Terminal: twin corrugated steel silos, auger bridge & truck weighbridge. */
export function buildSiloStorageTerminal(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 127);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#62666c')), 0, Y0);
  const siloCol = wc(rgb('#dcd6c6'));
  const coneCol = wc(rgb('#a8604a'));
  // Twin tall galvanized silos at rear
  for (const su of [-hu * 0.42, hu * 0.06]) {
    f.cyl(f.b.m, su, Y0, -hv * 0.34, 0.19, 0.34, siloCol, 12);
    f.cyl(f.b.m, su, Y0 + 0.34, -hv * 0.34, 0.195, 0.08, coneCol, 12, 0.02);
  }
  // Overhead auger headhouse bridge connecting silos
  f.rbox(f.b.m, -hu * 0.48, -hv * 0.4, hu * 0.12, -hv * 0.28, Y0 + 0.42, 0.035, wc(rgb('#4d5864')));
  // Side intake shed + loading chute
  f.rbox(f.b.s, hu * 0.32, -hv * 0.66, hu * 0.84, hv * 0.26, Y0, FLOOR_H * 1.5, wc(rgb('#8c96a0')));
  pitchedRoof(f, hu * 0.31, -hv * 0.67, hu * 0.85, hv * 0.27, Y0 + FLOOR_H * 1.5, 0.06, wc(rgb('#9c5443')), { kind: 'gable' });
  // Weighbridge scale pad on front apron
  f.rbox(f.b.m, -hu * 0.56, hv * 0.32, hu * 0.24, hv * 0.64, Y0, 0.01, wc(rgb('#3e464e')));
  if (activeLit > 0) {
    f.box(f.b.e, -hu * 0.18, Y0 + 0.46, -hv * 0.34, 0.028, 0.02, 0.028, rgb('#ffd98c'), { e: 2.9 });
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.16, hv * 0.48, Y0 + 0.012, true, wc(rgb('#c84c36')), wc(rgb('#dce2e8')));
      lampPost(f, hu * 0.72, hv * 0.74, Y0, 0.11, activeLit > 0);
    }
  });
  stripes(f, -hu * 0.54, hu * 0.22, hv * 0.33, hv * 0.36, Y0 + 0.0125, 6, 0.04, wc(rgb('#e8c84a')));
  panes(f, hu * 0.84, -hv * 0.2, 1, 0, -0.18, 0.18, Y0 + FLOOR_H * 0.55, Y0 + FLOOR_H * 1.0, 3, wc(rgb('#5c88a4')), activeLit > 0 ? 0.2 : 0);

  // Silo hoop bands and caged ladders, a shed door and roller door, sacks by the intake.
  detail(f, () => {
    for (const su of [-hu * 0.42, hu * 0.06]) {
      for (const yy of [0.11, 0.23]) f.cyl(f.b.m, su, Y0 + yy, -hv * 0.34, 0.194, 0.008, wc(rgb('#a8a294')), 10);
      const lv = -hv * 0.34 + 0.197;
      for (const du of [-0.016, 0.016]) f.face(f.b.s, su + du, lv, 0, 1, -0.003, 0.003, Y0, Y0 + 0.34, wc(rgb('#4d5864')), 0, 0.001);
      for (let i = 0; i < 6; i++) f.face(f.b.s, su, lv, 0, 1, -0.016, 0.016, Y0 + 0.035 + i * 0.05, Y0 + 0.04 + i * 0.05, wc(rgb('#4d5864')), 0, 0.0045);
    }
  });
  rollerDoor(f, front(hv * 0.26), hu * 0.58, Y0, 0.13, 0.1, wc(rgb('#c84c36')), wc(rgb('#dce2e8')));
  framedWindows(f, back(-hv * 0.66, hu * 0.58), -0.1, 0.1, Y0 + 0.06, Y0 + 0.11, 2, activeLit, { seed: 5 });
  sideDoor(f, right(hu * 0.84, -hv * 0.2), -0.17, Y0, wc(rgb('#4d5864')), { canopy: wc(rgb('#9c5443')) });
  downpipe(f, right(hu * 0.84, -hv * 0.2), 0.22, Y0, Y0 + FLOOR_H * 1.5);
  if (!boarded) {
    sacks(f, hu * 0.4, hv * 0.38, Y0, 5, wc(rgb('#d2b47a')));
    drums(f, -hu * 0.8, hv * 0.44, Y0, 3, wc(rgb('#3c6a54')));
    bollards(f, -hu * 0.7, hu * 0.3, hv * 0.9, Y0, 5);
  }
}

/** 7. Automated High-Bay Robotic Warehouse: tall sleek dark-slate rack cube + glazed AGV control bridge. */
export function buildRoboticHighBayWarehouse(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 131);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#4e545c')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.84, v1 = hv * 0.16;
  const tallH = FLOOR_H * 3.35;
  const slate = wc(rgb('#4f7189'));
  const silver = wc(rgb('#ccd4dc'));
  const amber = rgb('#f2b63d');
  // Tall windowless automated rack tower
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, tallH, slate, { top: wc(rgb('#9fb0bb')) });
  // Crisp silver vertical ribs
  for (let i = 0; i < 5; i++) {
    const ru = u0 + 0.1 + i * ((u1 - u0 - 0.2) / 4);
    f.box(f.b.m, ru, Y0 + 0.02, v1 + 0.01, 0.016, tallH - 0.04, 0.016, silver);
  }
  // Low glazed automated dispatch podium in front
  f.rbox(f.b.g, u0 + 0.08, v1 + 0.018, u1 - 0.08, hv * 0.56, Y0, FLOOR_H * 1.15, wc(rgb('#427894')), {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.m, u0 + 0.06, v1 + 0.014, u1 - 0.06, hv * 0.58, Y0 + FLOOR_H * 1.15 + 0.004, 0.018, silver);
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.06, v1 + 0.012, u1 - 0.06, v1 + 0.022, Y0 + tallH - 0.036, 0.014, amber, { e: 2.95 });
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.34, hv * 0.74, Y0, false, silver, wc(rgb('#2f6ca4')));
      lorry(f, hu * 0.34, hv * 0.74, Y0, false, wc(rgb('#2f6ca4')), silver);
    }
  });
  roofEdge(f, u0, v0, u1, v1, Y0 + tallH + 0.002, 0.03, wc(amber));
  roofBox(f, u0 + 0.2, v0 + 0.14, Y0 + tallH, 0.16, 0.1, 0.035, silver);
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.18, 0.18, Y0 + tallH * 0.68, Y0 + tallH * 0.82, silver, wc(rgb('#2f6ca4')), 4);

  // Rack-level service bands, louvred plant vents, a staff door and parked guided carts.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  for (const k of [0.46]) {
    course(f, left(u0, mv), -half, half, Y0 + tallH * k, 0.01, silver);
    course(f, back(v0), u0, u1, Y0 + tallH * k, 0.01, silver);
    course(f, right(u1, mv), -half, half, Y0 + tallH * k, 0.01, silver);
  }
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.13, Y0 + 0.04, Y0 + 0.085, 3, activeLit, { frame: silver, seed: 13 });
  sideDoor(f, right(u1, mv), half - 0.065, Y0, wc(amber), { canopy: silver });
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + tallH * 0.82, Y0 + tallH * 0.9, 3, activeLit, { frame: silver, seed: 14 });
  downpipe(f, back(v0), u1 - 0.012, Y0, Y0 + tallH, silver);
  downpipe(f, left(u0, mv), -half + 0.012, Y0, Y0 + tallH, silver);
  roofDuct(f, u0 + 0.14, v1 - 0.12, u1 - 0.24, v1 - 0.08, Y0 + tallH);
  if (!boarded) {
    palletStack(f, -hu * 0.76, hv * 0.62, Y0, 2, wc(rgb('#c49658')));
    bollards(f, -hu * 0.7, hu * 0.7, hv * 0.92, Y0, 3);
  }
}

/** 8. Heritage Brick Parcel Depot: arched red-brick freight shed with iron canopy & gabled clock tower. */
export function buildBrickParcelDepot(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 137);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#746c64')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.36;
  const h = FLOOR_H * 2.1;
  const brick = wc(rgb('#9b4b3a'));
  const trim = wc(rgb('#dfd4c0'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  cornice(f, u0, v0, u1, v1, Y0 + h, trim, 0.014, 0.018);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h + 0.018, 0.11, wc(rgb('#5f8377')), { kind: 'gable' });
  // Arched brick parcel portals along front + iron rain canopy
  for (const du of [-hu * 0.44, 0, hu * 0.44]) {
    archFace(f, f.b.s, du, v1, 0, 1, 0, 0.08, Y0 + 0.01, Y0 + 0.12, wc(rgb('#484644')), 0, 0.006, 6);
  }
  f.rbox(f.b.m, u0 + 0.04, v1 + 0.008, u1 - 0.04, v1 + 0.09, Y0 + 0.135, 0.012, wc(rgb('#3e464e')));
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + FLOOR_H * 1.25], seed, {
    bays: 5,
    winH: 0.055,
    wFrac: 0.56,
    lit: activeLit,
    office: true,
    sill: trim,
  });
  detail(f, () => {
    if (!boarded) {
      cargoCrates(f, -hu * 0.56, hv * 0.66, Y0, seed, { count: 2, scale: 0.85, barrels: true });
      lorry(f, hu * 0.32, hv * 0.68, Y0, true, wc(rgb('#2e644d')), wc(rgb('#dfd4c0')));
      lampPost(f, -hu * 0.78, hv * 0.74, Y0, 0.11, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.16, 0.16, Y0 + h * 0.5, Y0 + h * 0.74, wc(rgb('#2e4c3c')), trim, 5);

  // Brick piers, side and back windows, a depot clock and sorted parcel sacks under the canopy.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const pier = wc(rgb('#86392c'));
  pilasters(f, left(u0, mv), -half + 0.015, half - 0.015, Y0, Y0 + h, 4, pier, 0.024);
  pilasters(f, back(v0), u0 + 0.015, u1 - 0.015, Y0, Y0 + h, 6, pier, 0.024);
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + h * 0.54, Y0 + h * 0.8, 3, activeLit, { frame: trim, seed: seed + 3 });
  framedWindows(f, back(v0), u0 + 0.06, u1 - 0.06, Y0 + h * 0.54, Y0 + h * 0.8, 5, activeLit, { frame: trim, seed: seed + 4 });
  sideDoor(f, right(u1, mv), half - 0.08, Y0, wc(rgb('#2e4c3c')), { canopy: wc(rgb('#3e464e')) });
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.15, Y0 + 0.035, Y0 + 0.085, 3, activeLit, { frame: trim, seed: seed + 5 });
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  if (!boarded) {
    sacks(f, -hu * 0.12, v1 + 0.08, Y0, 5, wc(rgb('#c9a468')));
    bikeRack(f, -hu * 0.24, hv * 0.82, Y0);
    bins(f, hu * 0.74, hv * 0.72, Y0, 2);
  }
}

// ============================================================================
// FACTORIES, PLANTS & WORKSHOPS (14 distinct designs)
// ============================================================================

/** 9. Bottling & Beverage Plant: stainless tank row, glazed bottling gallery & loading awning. */
export function buildBottlingPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 139);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#586068')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.28, v0 = -hv * 0.82, v1 = hv * 0.44;
  const h = FLOOR_H * 2.1;
  const wall = wc(rgb('#dde2e6'));
  const brand = wc(pick([rgb('#c23b32'), rgb('#2b74a8'), rgb('#2f855a')], lot.r(503)));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall, { top: wc(rgb('#b8ac94')) });
  // Wide glazed bottling-line display window
  f.face(f.b.g, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, Y0 + 0.04, Y0 + h * 0.72, wc(rgb('#6296b4')), activeLit > 0 ? 0.2 : 0, 0.005);
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.012, Y0 + h - 0.036, 0.024, brand);
  // Stainless liquid holding tanks on east yard
  for (const tv of [-hv * 0.5, -hv * 0.1, hv * 0.26]) {
    f.cyl(f.b.m, hu * 0.58, Y0, tv, 0.095, 0.24, wc(rgb('#c8d2dc')), 10);
    f.dome(f.b.m, hu * 0.58, Y0 + 0.24, tv, 0.095, wall, 10, 4, 0.65);
  }
  detail(f, () => {
    if (!boarded) {
      lorry(f, -hu * 0.26, hv * 0.72, Y0, true, brand, wall);
      propPallet(f, hu * 0.54, hv * 0.68, Y0, wc(rgb('#c49658')));
      lampPost(f, -hu * 0.78, hv * 0.78, Y0, 0.11, activeLit > 0);
    }
  });
  const ry = Y0 + h + 0.003;
  roofEdge(f, u0, v0, u1, v1, ry, 0.03, brand);
  panels(f, u0 + 0.08, v0 + 0.1, u1 - 0.08, v0 + 0.22, ry, 3, wc(rgb('#6d93aa')), 0.4);
  roofBox(f, u0 + 0.18, v1 - 0.18, Y0 + h, 0.14, 0.1, 0.045, wall);
  signBoard(f, (u0 + u1) / 2, v1 + 0.012, 0, 1, -0.17, 0.17, Y0 + h * 0.76, Y0 + h * 0.92, brand, wall, 5, 0.004);

  // Flank windows, loading door, tank pipework and crated bottles.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + h * 0.63, Y0 + h * 0.86, 4, activeLit, { frame: brand, seed: 21 });
  framedWindows(f, back(v0), u0 + 0.06, u1 - 0.06, Y0 + h * 0.63, Y0 + h * 0.86, 4, activeLit, { frame: brand, seed: 22 });
  rollerDoor(f, left(u0, mv), half * 0.4, Y0, 0.12, 0.095, wc(rgb('#8c969e')));
  sideDoor(f, back(v0), (u0 + u1) / 2, Y0, brand, { canopy: brand });
  downpipe(f, left(u0, mv), -half + 0.015, Y0, Y0 + h);
  downpipe(f, back(v0), u1 - 0.015, Y0, Y0 + h);
  pilasters(f, front(v1), u0 + 0.012, u1 - 0.012, Y0, Y0 + h - 0.04, 2, wc(rgb('#b9c2ca')), 0.022);
  detail(f, () => {
    f.hcylV(f.b.m, -hv * 0.5, hv * 0.26, hu * 0.58, Y0 + 0.315, 0.011, brand, 6);
    for (const tv of [-hv * 0.5, -hv * 0.1, hv * 0.26]) f.cyl(f.b.m, hu * 0.58, Y0 + 0.14, tv, 0.099, 0.01, wc(rgb('#8c98a4')), 10);
    f.hcylU(f.b.m, u1, hu * 0.5, -hv * 0.1, Y0 + 0.12, 0.012, brand, 6);
  });
  if (!boarded) {
    palletStack(f, hu * 0.72, hv * 0.62, Y0, 3, wc(rgb('#4f9c6a')));
    palletStack(f, hu * 0.36, hv * 0.72, Y0, 2, brand);
    bollards(f, u0 + 0.04, u1 - 0.04, v1 + 0.05, Y0, 4);
  }
}

/** 10. Precision Robotics & CNC Plant: charcoal steel + safety-yellow crane portal & clerestory monitor. */
export function buildRoboticsCncPlant(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 149);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#4d535a')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.82, v1 = hv * 0.34;
  const h = FLOOR_H * 2.2;
  const steel = wc(rgb('#6d8294'));
  const yellow = wc(rgb('#e2ad28'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, steel, { top: wc(rgb('#9aa6ae')) });
  // Bold safety-yellow portal frame around central robotics bay
  f.rbox(f.b.s, -hu * 0.38, v1 + 0.004, hu * 0.38, v1 + 0.028, Y0 + h * 0.74, 0.032, yellow);
  for (const pu of [-hu * 0.38, hu * 0.34]) {
    f.rbox(f.b.s, pu, v1 + 0.004, pu + 0.04, v1 + 0.028, Y0, h * 0.74, yellow);
  }
  f.face(f.b.g, 0, v1, 0, 1, -hu * 0.3, hu * 0.3, Y0 + 0.02, Y0 + h * 0.7, wc(rgb('#5286a6')), activeLit > 0 ? 0.2 : 0, 0.005);
  // Clerestory monitor
  const ry = Y0 + h + 0.004;
  f.rbox(f.b.m, u0 + 0.12, -hv * 0.42, u1 - 0.12, -hv * 0.04, ry, 0.06, wc(rgb('#7c8894')));
  if (activeLit > 0) {
    f.box(f.b.e, 0, ry + 0.064, -hv * 0.23, 0.04, 0.014, 0.04, rgb('#ffe38a'), { e: 2.85 });
  }
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.56, hv * 0.68, true, yellow, Y0);
      propForklift(f, hu * 0.46, hv * 0.68, Y0, 1, yellow);
    }
  });
  panels(f, u0 + 0.1, hv * 0.04, u1 - 0.1, v1 - 0.06, ry, 3, wc(rgb('#56809c')), 0.35);
  roofEdge(f, u0, v0, u1, v1, ry, 0.028, yellow);
  stripes(f, -hu * 0.34, hu * 0.34, v1 + 0.04, v1 + 0.1, Y0 + 0.0025, 4, 0.034, yellow);
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.16, 0.16, Y0 + h * 0.56, Y0 + h * 0.78, wc(rgb('#2c3846')), yellow, 4);

  // Corrugated steel ribs, clerestory glazing, a staff door and machine stock in the yard.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const rib = wc(rgb('#5b6e7e'));
  pilasters(f, left(u0, mv), -half + 0.025, half - 0.025, Y0, Y0 + h - 0.01, 6, rib);
  pilasters(f, back(v0), u0 + 0.03, u1 - 0.03, Y0, Y0 + h - 0.01, 8, rib);
  framedWindows(f, front(v1), -hu * 0.8, -hu * 0.42, Y0 + h * 0.62, Y0 + h * 0.84, 2, activeLit, { frame: yellow, seed: 31 });
  framedWindows(f, front(v1), hu * 0.42, hu * 0.8, Y0 + h * 0.62, Y0 + h * 0.84, 2, activeLit, { frame: yellow, seed: 32 });
  sideDoor(f, front(v1), -hu * 0.62, Y0, yellow, { canopy: yellow });
  rollerDoor(f, front(v1), hu * 0.62, Y0, 0.12, 0.095, wc(rgb('#8c969e')), yellow);
  sideDoor(f, right(u1, mv), half - 0.07, Y0, yellow);
  framedWindows(f, right(u1, mv), -half + 0.04, half - 0.14, Y0 + 0.04, Y0 + 0.085, 3, activeLit, { seed: 33 });
  downpipe(f, right(u1, mv), -half + 0.015, Y0, Y0 + h);
  framedWindows(f, front(-hv * 0.04), u0 + 0.14, u1 - 0.14, Y0 + h + 0.012, Y0 + h + 0.048, 4, activeLit, { frame: wc(rgb('#d8dee4')), seed: 34 });
  if (!boarded) {
    palletStack(f, -hu * 0.2, hv * 0.72, Y0, 2, wc(rgb('#8c98a4')));
    bollards(f, -hu * 0.42, hu * 0.3, hv * 0.9, Y0, 3, yellow);
  }
}

/** 11. Printworks & Packaging Hall: brick daylight press hall with sawtooth roof bays & paper-roll dock. */
export function buildPrintworksHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 151);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#62605c')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = hv * 0.32;
  const h = FLOOR_H * 1.95;
  const brick = wc(rgb('#a45a44'));
  const trim = wc(rgb('#e0d8cc'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick, { top: wc(rgb('#a89a80')) });
  // 3 sawtooth skylight ridges across the roof
  const ry = Y0 + h + 0.004;
  const bays = 3;
  const dv = (v1 - v0 - 0.08) / bays;
  for (let i = 0; i < bays; i++) {
    const bv0 = v0 + 0.04 + i * dv;
    const bv1 = bv0 + dv - 0.02;
    f.rbox(f.b.s, u0 + 0.04, bv0, u1 - 0.04, bv1, ry, 0.055, wc(rgb('#a0624c')));
    f.face(f.b.g, 0, bv1, 0, 1, -(u1 - u0) * 0.44, (u1 - u0) * 0.44, ry + 0.008, ry + 0.048, wc(rgb('#86b4ce')), activeLit > 0 ? 0.19 : 0, 0.004);
  }
  windowRows(f, u0, v0, u1, v1, 0, [Y0 + 0.04, Y0 + FLOOR_H * 1.1], seed, {
    bays: 5,
    winH: 0.06,
    wFrac: 0.68,
    lit: activeLit,
    office: true,
    sill: trim,
  });
  detail(f, () => {
    if (!boarded) {
      // Giant white paper rolls staged on dock apron
      for (const pu of [-hu * 0.46, -hu * 0.28]) {
        f.cyl(f.b.s, pu, Y0, hv * 0.64, 0.048, 0.072, wc(rgb('#ebe6dc')), 10);
      }
      lorry(f, hu * 0.38, hv * 0.66, Y0, true, wc(rgb('#3a6e8c')), trim);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.18, 0.18, Y0 + h * 0.46, Y0 + h * 0.72, wc(rgb('#2f5570')), trim, 5);

  // Brick piers and tall windows on every side, a goods door and more paper on pallets.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const pier = wc(rgb('#8c4636'));
  pilasters(f, front(v1), u0 + 0.014, u1 - 0.014, Y0, Y0 + h, 6, pier, 0.022);
  pilasters(f, back(v0), u0 + 0.014, u1 - 0.014, Y0, Y0 + h, 6, pier, 0.022);
  framedWindows(f, back(v0), u0 + 0.06, u1 - 0.06, Y0 + 0.05, Y0 + 0.14, 3, activeLit, { frame: trim, seed: seed + 3 });
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + 0.05, Y0 + 0.14, 3, activeLit, { frame: trim, seed: seed + 4 });
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.15, Y0 + 0.03, Y0 + 0.08, 3, activeLit, { frame: trim, seed: seed + 5 });
  sideDoor(f, right(u1, mv), half - 0.08, Y0, wc(rgb('#2f5570')), { canopy: trim });
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  downpipe(f, left(u0, mv), half - 0.012, Y0, Y0 + h);
  chimneyStack(f, u1 - 0.07, v0 + 0.06, Y0 + h, 0.06, wc(rgb('#8c4636')), 0.034);
  if (!boarded) {
    palletStack(f, -hu * 0.74, hv * 0.62, Y0, 3, wc(rgb('#ebe6dc')));
    bins(f, hu * 0.7, hv * 0.52, Y0, 2);
  }
}

/** 12. Chemical & Polymer Blending Works: twin spherical + vertical pressure vessels, pipe rack & control block. */
export function buildChemicalBlendingWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 157);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#525860')), 0, Y0);
  const steel = wc(rgb('#c4ccd4'));
  const tankWhite = wc(rgb('#e6eaee'));
  const pipeOrange = wc(rgb('#d97a2b'));
  // Rear control & lab block
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.84, hu * 0.84, -hv * 0.22, Y0, FLOOR_H * 1.9, wc(rgb('#b9ae99')), { top: wc(rgb('#8d9ba3')) });
  f.face(f.b.g, 0, -hv * 0.22, 0, 1, -hu * 0.56, hu * 0.56, Y0 + FLOOR_H * 0.9, Y0 + FLOOR_H * 1.55, wc(rgb('#5c90ac')), activeLit > 0 ? 0.2 : 0, 0.005);
  // Spherical Hortonsphere storage vessel on left + tall distillation column on right
  f.cyl(f.b.m, -hu * 0.44, Y0, hv * 0.24, 0.028, 0.11, wc(rgb('#525a62')), 8);
  f.ellipsoid(f.b.s, -hu * 0.44, Y0 + 0.19, hv * 0.24, 0.145, 0.145, 0.145, tankWhite, 10, 6);
  f.cyl(f.b.m, hu * 0.44, Y0, hv * 0.14, 0.068, 0.38, steel, 10);
  f.dome(f.b.m, hu * 0.44, Y0 + 0.38, hv * 0.14, 0.068, tankWhite, 10, 4, 0.65);
  // Overhead orange process pipe linking sphere, column & control block
  f.hcylU(f.b.m, -hu * 0.44, hu * 0.44, hv * 0.18, Y0 + 0.26, 0.018, pipeOrange, 8);
  if (activeLit > 0) {
    f.box(f.b.e, hu * 0.44, Y0 + 0.44, hv * 0.14, 0.024, 0.018, 0.024, rgb('#ff7c4d'), { e: 2.95 });
  }
  detail(f, () => {
    if (!boarded) {
      fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.036, wc(rgb('#464e56')), 0.26, Y0);
      lampPost(f, 0, hv * 0.72, Y0, 0.11, activeLit > 0);
    }
  });
  roofEdge(f, -hu * 0.84, -hv * 0.84, hu * 0.84, -hv * 0.22, Y0 + FLOOR_H * 1.9 + 0.002, 0.03, pipeOrange);
  panels(f, -hu * 0.66, -hv * 0.66, hu * 0.1, -hv * 0.42, Y0 + FLOOR_H * 1.9 + 0.002, 3, wc(rgb('#5e86a0')), 0.4);
  stripes(f, -hu * 0.62, -hu * 0.26, hv * 0.52, hv * 0.55, Y0 + 0.0025, 4, 0.05, wc(rgb('#e8c84a')));

  // Lab windows round the block, a safety door, drum store, valve wheels and a hazard kerb round the tanks.
  framedWindows(f, back(-hv * 0.84), -hu * 0.7, hu * 0.7, Y0 + 0.11, Y0 + 0.165, 6, activeLit, { seed: 41 });
  framedWindows(f, right(hu * 0.84, -hv * 0.53), -0.11, 0.11, Y0 + 0.11, Y0 + 0.165, 2, activeLit, { seed: 42 });
  framedWindows(f, left(-hu * 0.84, -hv * 0.53), -0.11, 0.11, Y0 + 0.11, Y0 + 0.165, 2, activeLit, { seed: 43 });
  framedWindows(f, front(-hv * 0.22), -hu * 0.76, hu * 0.76, Y0 + 0.02, Y0 + 0.07, 6, activeLit, { frame: pipeOrange, seed: 44 });
  sideDoor(f, right(hu * 0.84, -hv * 0.53), 0.1, Y0, pipeOrange, { canopy: pipeOrange });
  detail(f, () => {
    for (const du of [-0.06, 0.06]) f.box(f.b.m, -hu * 0.44 + du, Y0, hv * 0.24, 0.012, 0.19, 0.012, wc(rgb('#525a62')));
    for (const yy of [0.12, 0.24]) f.cyl(f.b.m, hu * 0.44, Y0 + yy, hv * 0.14, 0.072, 0.008, wc(rgb('#8c98a4')), 10);
    f.hcylV(f.b.m, -hv * 0.22, hv * 0.18, 0, Y0 + 0.26, 0.012, pipeOrange, 6);
    f.box(f.b.m, 0, Y0, hv * 0.18, 0.016, 0.242, 0.016, wc(rgb('#525a62')));
  });
  if (!boarded) {
    drums(f, -hu * 0.12, hv * 0.44, Y0, 3, wc(rgb('#2b74a8')));
    drums(f, hu * 0.68, hv * 0.48, Y0, 3, wc(rgb('#d9a024')));
    bollards(f, hu * 0.2, hu * 0.68, hv * 0.34, Y0, 4);
  }
}

/** 13. Steel Fabrication & Foundry Annex: heavy corrugated monitor hall with outdoor steel-beam rack. */
export function buildSteelFabAnnex(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 163);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#505256')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.42, v0 = -hv * 0.84, v1 = hv * 0.44;
  const h = FLOOR_H * 2.25;
  const iron = wc(rgb('#76858f'));
  const rust = wc(rgb('#ac6340'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, iron);
  pitchedRoof(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, Y0 + h, 0.09, rust, { kind: 'gable' });
  // Tall steel smelter chimney on rear-left
  chimneyStack(f, u0 + 0.12, v0 + 0.12, Y0 + h, 0.26, wc(rgb('#787f88')), 0.048, !boarded && activeLit > 0);
  // High bay glazing + roll-up gate
  f.face(f.b.g, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, Y0 + h * 0.58, Y0 + h * 0.88, wc(rgb('#88aec4')), activeLit > 0 ? 0.2 : 0, 0.005);
  f.face(f.b.s, (u0 + u1) * 0.5, v1, 0, 1, -0.1, 0.1, Y0 + 0.01, Y0 + 0.13, wc(rgb('#464e58')), 0, 0.005);
  // Outdoor steel I-beam & coil yard on east side
  for (const bv of [-hv * 0.46, -hv * 0.1, hv * 0.26]) {
    f.rbox(f.b.m, hu * 0.5, bv - 0.06, hu * 0.84, bv + 0.06, Y0, 0.042, wc(rgb('#8c96a0')));
  }
  detail(f, () => {
    if (!boarded) {
      propForklift(f, hu * 0.62, hv * 0.64, Y0, -1, wc(rgb('#e2a628')));
      lampPost(f, -hu * 0.72, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.16, 0.16, Y0 + h * 0.54, Y0 + h * 0.74, wc(rgb('#38414a')), wc(rgb('#f0c060')), 4);
  stripes(f, hu * 0.5, hu * 0.86, hv * 0.44, hv * 0.47, Y0 + 0.0025, 3, 0.07, wc(rgb('#e8c84a')));

  // Corrugated ribs, crane-bay windows, a fabricator's door, coil and gas-bottle storage.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const rib = wc(rgb('#627079'));
  pilasters(f, left(u0, mv), -half + 0.02, half - 0.02, Y0, Y0 + h - 0.01, 6, rib);
  pilasters(f, back(v0), u0 + 0.02, u1 - 0.02, Y0, Y0 + h - 0.01, 6, rib);
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.05, Y0 + h * 0.2, Y0 + h * 0.42, 4, activeLit, { seed: 51 });
  framedWindows(f, left(u0 - 0.011, mv), -half + 0.06, half - 0.06, Y0 + h * 0.56, Y0 + h * 0.76, 4, activeLit, { seed: 52 });
  rollerDoor(f, front(v1 + 0.0015), (u0 + u1) * 0.5, Y0, 0.2, 0.13, wc(rgb('#8c96a0')), rust);
  sideDoor(f, front(v1), u1 - 0.06, Y0, rust, { canopy: rust });
  downpipe(f, front(v1), u0 + 0.02, Y0, Y0 + h);
  detail(f, () => {
    // Steel coils and a jib crane in the stock yard
    for (const du of [hu * 0.56, hu * 0.72]) f.hcylV(f.b.m, -hv * 0.56, -hv * 0.4, du, Y0 + 0.072, 0.03, wc(rgb('#a8b2bc')), 8);
    f.box(f.b.m, hu * 0.86, Y0, hv * 0.44, 0.018, 0.22, 0.018, wc(rgb('#e2a628')));
    f.box(f.b.m, hu * 0.68, Y0 + 0.206, hv * 0.44, 0.2, 0.014, 0.014, wc(rgb('#e2a628')));
    f.box(f.b.m, hu * 0.58, Y0 + 0.14, hv * 0.44, 0.004, 0.066, 0.004, wc(rgb('#363c42')));
  });
  if (!boarded) {
    drums(f, -hu * 0.34, hv * 0.66, Y0, 3, wc(rgb('#8c2f2a')));
    palletStack(f, -hu * 0.1, hv * 0.72, Y0, 1, wc(rgb('#8c96a0')));
  }
}

/** 14. Solar & Battery Gigafactory: sleek white ribbed clean-energy mega-hall + rooftop PV array + glazed lobby. */
export function buildSolarGigafactory(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 167);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#58626c')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.26;
  const h = FLOOR_H * 2.15;
  const white = wc(rgb('#e9eef3'));
  const red = wc(rgb('#cc3d38'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, white, { top: wc(rgb('#5e6874')) });
  // Bold red clean-energy stripe across upper facade
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.014, Y0 + h - 0.042, 0.026, red);
  // Full-roof dark blue PV solar array
  const ry = Y0 + h + 0.005;
  for (let i = 0; i < 3; i++) {
    const pv0 = v0 + 0.06 + i * ((v1 - v0 - 0.12) / 3);
    f.rbox(f.b.g, u0 + 0.06, pv0, u1 - 0.06, pv0 + 0.14, ry, 0.014, wc(rgb('#24436a')));
  }
  // Curved/stepped glazed front visitors & engineering gallery
  f.rbox(f.b.g, -hu * 0.56, v1 + 0.018, hu * 0.56, hv * 0.58, Y0, FLOOR_H * 1.2, wc(rgb('#487fa0')), {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.m, -hu * 0.6, v1 + 0.014, hu * 0.6, hv * 0.6, Y0 + FLOOR_H * 1.2 + 0.004, 0.018, white);
  if (activeLit > 0) {
    f.face(f.b.e, 0, hv * 0.6, 0, 1, -0.16, 0.16, Y0 + FLOOR_H * 1.2 + 0.006, Y0 + FLOOR_H * 1.2 + 0.018, rgb('#90e6ff'), 2.9, 0.004);
  }
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.44, hv * 0.76, true, white, Y0);
      car(f, hu * 0.44, hv * 0.76, true, red, Y0);
    }
  });
  for (let i = 0; i < 3; i++) {
    const pv0 = v0 + 0.06 + i * ((v1 - v0 - 0.12) / 3);
    stripes(f, u0 + 0.14, u1 - 0.14, pv0 + 0.008, pv0 + 0.132, ry + 0.0165, 3, 0.008, wc(rgb('#8fb0d0')));
  }

  // Panel joints, staff door and windows, battery racks and EV charge points.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const joint = wc(rgb('#c4ccd4'));
  pilasters(f, back(v0), u0 + 0.03, u1 - 0.03, Y0, Y0 + h - 0.045, 8, joint);
  pilasters(f, left(u0, mv), -half + 0.025, half - 0.025, Y0, Y0 + h - 0.045, 5, joint);
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.05, Y0 + h * 0.48, Y0 + h * 0.68, 4, activeLit, { frame: red, seed: 61 });
  sideDoor(f, right(u1, mv), half - 0.07, Y0, red, { canopy: red });
  framedWindows(f, front(v1), -hu * 0.84, hu * 0.84, Y0 + h * 0.64, Y0 + h * 0.76, 6, activeLit, { frame: joint, seed: 63 });
  rollerDoor(f, front(v1), hu * 0.72, Y0, 0.11, 0.095, wc(rgb('#8c969e')));
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  if (!boarded) {
    detail(f, () => {
      for (const su of [-hu * 0.82, -hu * 0.7]) {
        f.box(f.b.s, su, Y0, hv * 0.56, 0.044, 0.07, 0.08, wc(rgb('#e9eef3')));
        f.box(f.b.s, su, Y0 + 0.07, hv * 0.56, 0.048, 0.012, 0.084, red);
      }
    });
  }
}

/** 15. Artisan Roastery & Food Innovation Hall (`food_plant` variant): warm brick + copper roaster stack & café front. */
export function buildRoasteryFoodHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 173);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#786c5e')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.38;
  const h = FLOOR_H * 2.05;
  const brick = wc(rgb('#a85842'));
  const copper = wc(rgb('#b86f42'));
  const cream = wc(rgb('#ebe1cf'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.1, wc(rgb('#5f8a7a')), { kind: 'gable' });
  // Gleaming copper roaster flue stack + aroma plume
  chimneyStack(f, hu * 0.48, -hv * 0.46, Y0 + h, 0.22, copper, 0.048, !boarded && activeLit > 0);
  // Tasting bar shopfront & striped awning along front
  shopfrontUnits(f, u0 + 0.06, u1 - 0.06, v1, Y0, FLOOR_H * 1.1, seed, {
    units: 3,
    lit: activeLit,
    boarded,
    awnings: false,
  });
  stripedAwning(f, 0, u0 + 0.08, u1 - 0.08, v1 + 0.008, Y0 + FLOOR_H * 0.92, 0.065, copper, cream, 0.026);
  detail(f, () => {
    if (!boarded) {
      cargoCrates(f, -hu * 0.56, hv * 0.68, Y0, seed, { count: 2, scale: 0.78, barrels: true });
      lampPost(f, hu * 0.72, hv * 0.74, Y0, 0.11, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.16, 0.16, Y0 + h * 0.52, Y0 + h * 0.76, wc(rgb('#3d2c22')), cream, 4);

  // Coffee-works windows, a delivery door, sacks of beans and tasting tables out front.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const pier = wc(rgb('#8e4734'));
  pilasters(f, back(v0), u0 + 0.015, u1 - 0.015, Y0, Y0 + h, 5, pier, 0.024);
  pilasters(f, left(u0, mv), -half + 0.015, half - 0.015, Y0, Y0 + h, 4, pier, 0.024);
  framedWindows(f, front(v1), u0 + 0.08, u1 - 0.08, Y0 + h * 0.62, Y0 + h * 0.84, 5, activeLit, { frame: cream, seed: seed + 3 });
  framedWindows(f, back(v0), u0 + 0.07, u1 - 0.07, Y0 + h * 0.5, Y0 + h * 0.76, 4, activeLit, { frame: cream, seed: seed + 4 });
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + h * 0.66, Y0 + h * 0.86, 3, activeLit, { frame: cream, seed: seed + 5 });
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.14, Y0 + 0.035, Y0 + 0.09, 3, activeLit, { frame: cream, seed: seed + 6 });
  sideDoor(f, right(u1, mv), half - 0.07, Y0, copper, { canopy: copper });
  rollerDoor(f, left(u0, mv), half * 0.45, Y0, 0.11, 0.095, wc(rgb('#5f8a7a')));
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  if (!boarded) {
    sacks(f, -hu * 0.34, v1 + 0.085, Y0, 5, wc(rgb('#b89460')));
    cafeSet(f, hu * 0.08, hv * 0.72, Y0, cream, copper, wc(rgb('#5f8a7a')));
    cafeSet(f, hu * 0.42, hv * 0.72, Y0, cream, copper, copper);
    menuBoard(f, -hu * 0.14, hv * 0.74, Y0);
  }
}

/** 16. Microbrewery Tap-Works (`brewery` variant): arched brick brewhouse + outdoor malt silo & copper vents. */
export function buildMicrobreweryTapWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 179);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b635b')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.36, v0 = -hv * 0.82, v1 = hv * 0.4;
  const h = FLOOR_H * 2.25;
  const brick = wc(rgb('#a95540'));
  const copper = wc(rgb('#c47c42'));
  const cream = wc(rgb('#e6dac4'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, brick);
  pitchedRoof(f, u0, v0, u1, v1, Y0 + h, 0.1, wc(rgb('#56707a')), { kind: 'gable' });
  // Tall arched brewhouse windows (smoked glass by day, warm night schedule)
  for (const au of [u0 + (u1 - u0) * 0.28, u0 + (u1 - u0) * 0.72]) {
    archFace(f, f.b.g, au, v1, 0, 1, 0, 0.085, Y0 + 0.05, Y0 + h * 0.76, dayGlassTint(wc(rgb('#4d5860')), WARM_LIT, activeLit > 0, 0.15), activeLit > 0 ? 0.2 : 0, 0.006, 6);
  }
  // Copper kettle roof domes & outdoor galvanized malt silo on east side
  f.dome(f.b.m, (u0 + u1) * 0.5, Y0 + h + 0.08, 0, 0.08, copper, 8, 4, 0.75);
  f.cyl(f.b.m, hu * 0.62, Y0, -hv * 0.28, 0.12, 0.3, wc(rgb('#c8d0d8')), 10);
  f.cyl(f.b.m, hu * 0.62, Y0 + 0.3, -hv * 0.28, 0.125, 0.06, wc(rgb('#9aa4ae')), 10, 0.015);
  detail(f, () => {
    if (!boarded) {
      cargoCrates(f, hu * 0.58, hv * 0.42, Y0, seed, { count: 2, scale: 0.8, barrels: true });
      lampPost(f, -hu * 0.72, hv * 0.72, Y0, 0.11, activeLit > 0);
      f.rbox(f.b.s, -hu * 0.44, hv * 0.56, hu * 0.16, hv * 0.66, Y0, 0.025, cream);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.14, 0.14, Y0 + h * 0.48, Y0 + h * 0.7, wc(rgb('#2f4a3a')), cream, 4);

  // Brewhouse piers and windows, taproom door, hop barrels and a beer garden by the silo.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const pier = wc(rgb('#8c4232'));
  pilasters(f, front(v1), u0 + 0.014, u1 - 0.014, Y0, Y0 + h, 2, pier, 0.024); // no middle pier: the taproom door is there
  pilasters(f, left(u0, mv), -half + 0.015, half - 0.015, Y0, Y0 + h, 4, pier, 0.024);
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + h * 0.45, Y0 + h * 0.72, 3, activeLit, { frame: cream, seed: seed + 2 });
  framedWindows(f, back(v0), u0 + 0.07, u1 - 0.07, Y0 + h * 0.45, Y0 + h * 0.72, 3, activeLit, { frame: cream, seed: seed + 3 });
  framedWindows(f, right(u1, mv), -half + 0.06, half - 0.16, Y0 + 0.035, Y0 + 0.09, 2, activeLit, { frame: cream, seed: seed + 4 });
  sideDoor(f, right(u1, mv), half - 0.08, Y0, wc(rgb('#2f4a3a')), { canopy: copper });
  sideDoor(f, front(v1 + 0.006), (u0 + u1) / 2, Y0, wc(rgb('#2f4a3a')), { canopy: copper });
  bladeSign(f, front(v1), u1 - 0.028, Y0 + h * 0.5, wc(rgb('#2f4a3a')), rgb('#e6b84a'));
  downpipe(f, back(v0), u0 + 0.012, Y0, Y0 + h);
  detail(f, () => {
    f.hcylU(f.b.m, u1, hu * 0.62, -hv * 0.28, Y0 + 0.2, 0.012, copper, 6);
    for (const yy of [0.15]) f.cyl(f.b.m, hu * 0.62, Y0 + yy, -hv * 0.28, 0.124, 0.008, wc(rgb('#8c98a4')), 10);
  });
  if (!boarded) {
    drums(f, u0 + 0.04, hv * 0.52, Y0, 3, wc(rgb('#8c5c34')));
    cafeSet(f, -hu * 0.34, hv * 0.8, Y0, wc(rgb('#a87242')), wc(rgb('#8c5c34')), wc(rgb('#2f4a3a')));
    menuBoard(f, hu * 0.4, hv * 0.74, Y0);
  }
}

/** 17. Timber & Prefab Modular Mill (`furniture_mill` variant): exposed glulam timber hall + dust cyclone silo. */
export function buildTimberPrefabMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 181);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#72695c')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.34, v0 = -hv * 0.82, v1 = hv * 0.36;
  const h = FLOOR_H * 1.95;
  const cedar = wc(rgb('#b57c4a'));
  const roofGreen = wc(rgb('#3e6858'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cedar);
  pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, Y0 + h, 0.11, roofGreen, { kind: 'gable', overhang: 0.018 });
  // Tall clerestory strip along front
  f.face(f.b.g, (u0 + u1) * 0.5, v1, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + h * 0.55, Y0 + h * 0.85, wc(rgb('#7ca6bf')), activeLit > 0 ? 0.2 : 0, 0.005);
  // Metal sawdust cyclone silo on east yard
  f.cyl(f.b.m, hu * 0.62, Y0 + 0.08, -hv * 0.32, 0.1, 0.24, wc(rgb('#adb6be')), 10);
  f.cyl(f.b.m, hu * 0.62, Y0, -hv * 0.32, 0.03, 0.08, wc(rgb('#586068')), 8, 0.1);
  // Lumber stacks on east front yard
  f.rbox(f.b.s, hu * 0.44, hv * 0.04, hu * 0.84, hv * 0.46, Y0, 0.068, wc(rgb('#d8b680')));
  detail(f, () => {
    if (!boarded) {
      propForklift(f, -hu * 0.2, hv * 0.66, Y0, 1, wc(rgb('#e2a628')));
      lampPost(f, hu * 0.74, hv * 0.74, Y0, 0.11, activeLit > 0);
    }
  });
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.14, 0.14, Y0 + h * 0.34, Y0 + h * 0.62, wc(rgb('#3e2d20')), wc(rgb('#f1e4c8')), 4);
  stripes(f, hu * 0.46, hu * 0.82, hv * 0.07, hv * 0.43, Y0 + 0.0705, 3, 0.018, wc(rgb('#a8824f')));

  // Glulam posts, a wide panel door, stacked roof trusses waiting for delivery and a log pile.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  const glulam = wc(rgb('#e0b074'));
  pilasters(f, front(v1), u0 + 0.012, u1 - 0.012, Y0, Y0 + h, 4, glulam, 0.022);
  pilasters(f, left(u0, mv), -half + 0.015, half - 0.015, Y0, Y0 + h, 4, glulam, 0.022);
  pilasters(f, back(v0), u0 + 0.015, u1 - 0.015, Y0, Y0 + h, 4, glulam, 0.022);
  rollerDoor(f, front(v1), u0 + (u1 - u0) * 0.33, Y0, 0.16, 0.1, roofGreen, glulam);
  sideDoor(f, front(v1), u1 - 0.07, Y0, roofGreen, { canopy: roofGreen });
  framedWindows(f, left(u0, mv), -half + 0.06, half - 0.06, Y0 + h * 0.45, Y0 + h * 0.74, 3, activeLit, { frame: glulam, seed: 71 });
  framedWindows(f, back(v0), u0 + 0.07, u1 - 0.07, Y0 + h * 0.45, Y0 + h * 0.74, 2, activeLit, { frame: glulam, seed: 72 });
  detail(f, () => {
    f.hcylU(f.b.m, u1 - 0.02, hu * 0.62, -hv * 0.32, Y0 + 0.24, 0.022, wc(rgb('#8c98a4')), 6);
    for (const du of [-0.07, 0.07]) f.box(f.b.m, hu * 0.62 + du, Y0, -hv * 0.32, 0.012, 0.09, 0.012, wc(rgb('#586068')));
    for (const [dv, yy] of [[-0.025, 0], [0.025, 0], [0, 0.04]]) {
      f.hcylU(f.b.s, -hu * 0.82, -hu * 0.46, hv * 0.62 + dv, Y0 + 0.024 + yy, 0.023, wc(rgb('#9c6c42')), 6);
    }
  });
  if (!boarded) {
    palletStack(f, hu * 0.16, hv * 0.72, Y0, 2, wc(rgb('#d8b680')));
  }
}

/** 18. Fashion Garment & Dye Atelier (`textile_plant` variant): 3-storey loft brick works + rooftop water tower. */
export function buildGarmentAtelierMill(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 191);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#64605c')), 0, Y0);
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, v1 = hv * 0.44;
  const brick = wc(rgb('#944b3c'));
  const trim = wc(rgb('#dfd6c8'));
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 3, {
    wall: brick,
    trim,
    roof: wc(rgb('#50565e')),
    win: wc(rgb('#5884a0')),
    bayW: 0.13,
    wFrac: 0.68,
    piers: true,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Signature rooftop timber water tank + freight hoist gable
  waterTank(f, u1 - 0.18, v0 + 0.18, topY + 0.004);
  f.rbox(f.b.s, -0.12, v1 - 0.08, 0.12, v1 + 0.01, topY + 0.004, 0.07, brick, { top: trim });
  stripedAwning(f, 0, u0 + 0.1, u1 - 0.1, v1 + 0.008, Y0 + FLOOR_H * 0.88, 0.06, wc(rgb('#2c5e7c')), trim, 0.024);
  detail(f, () => {
    if (!boarded) {
      lorry(f, 0, hv * 0.74, Y0, true, wc(rgb('#d8dde2')), wc(rgb('#2c5e7c')));
      lampPost(f, -hu * 0.76, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });

  // Loading door and staff door, fire stairs down the flank and bolts of cloth on rails out front.
  sideDoor(f, right(u1 + 0.012), -v1 + 0.08, Y0, wc(rgb('#2c5e7c')), { canopy: trim });
  detail(f, () => {
    const iron = wc(rgb('#2f353b'));
    for (let k = 1; k <= 2; k++) {
      const y = Y0 + FLOOR_H * k;
      f.box(f.b.m, u1 + 0.028, y, -hv * 0.2, 0.034, 0.006, 0.16, iron);
      f.box(f.b.m, u1 + 0.043, y + 0.006, -hv * 0.2, 0.004, 0.028, 0.16, iron);
      // Ladder flight to the floor below
      for (let i = 0; i < 5; i++) f.box(f.b.m, u1 + 0.028, y - FLOOR_H + 0.012 + i * 0.019, -hv * 0.02 - i * 0.02, 0.026, 0.004, 0.018, iron);
    }
  });
  if (!boarded) {
    detail(f, () => {
      // Dye-works rail with hanging lengths of cloth
      for (const du of [-hu * 0.62, -hu * 0.22]) f.box(f.b.m, du, Y0, hv * 0.72, 0.008, 0.07, 0.008, wc(rgb('#4a5058')));
      f.box(f.b.m, -hu * 0.42, Y0 + 0.07, hv * 0.72, hu * 0.42, 0.006, 0.008, wc(rgb('#4a5058')));
      const cloth = [rgb('#c84a5e'), rgb('#e0a83a'), rgb('#3a8c8c'), rgb('#7c5ab0'), rgb('#e8e2d4')];
      for (let i = 0; i < 5; i++) f.box(f.b.s, -hu * 0.58 + i * hu * 0.08, Y0 + 0.02, hv * 0.72, 0.026, 0.05, 0.012, wc(cloth[i]));
    });
    palletStack(f, hu * 0.58, hv * 0.72, Y0, 2, wc(rgb('#7c5ab0')));
    bins(f, hu * 0.24, hv * 0.76, Y0, 2);
  }
}

/** 19. Semiconductor Cleanroom Fab (`electronics_plant` variant): stepped white-silver wafer fab + twin scrubbers. */
export function buildSemiconductorFab(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 193);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5a646e')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.32;
  const subH = FLOOR_H * 1.15;
  const fabH = FLOOR_H * 1.55;
  const silver = wc(rgb('#d6dfe6'));
  const white = wc(rgb('#eef3f7'));
  const teal = wc(rgb('#348fa0'));
  // Sub-fab plinth + cleanroom upper bay
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, subH, wc(rgb('#8da3b2')));
  f.rbox(f.b.s, u0 + 0.05, v0 + 0.05, u1 - 0.05, v1 - 0.05, Y0 + subH + 0.003, fabH, white, { top: silver });
  // Ribbon glass corridor on front of cleanroom
  f.face(f.b.g, 0, v1 - 0.05, 0, 1, -(u1 - u0) * 0.4, (u1 - u0) * 0.4, Y0 + subH + 0.03, Y0 + subH + fabH * 0.72, wc(rgb('#528ea8')), activeLit > 0 ? 0.2 : 0, 0.005);
  // Twin cleanroom exhaust scrubber towers on roof
  const ry = Y0 + subH + fabH + 0.006;
  for (const su of [-hu * 0.46, hu * 0.46]) {
    f.cyl(f.b.m, su, ry, v0 + 0.2, 0.07, 0.18, silver, 10);
    f.dome(f.b.m, su, ry + 0.18, v0 + 0.2, 0.07, teal, 10, 4, 0.65);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, u0 + 0.08, v1 - 0.044, u1 - 0.08, v1 - 0.032, Y0 + subH + fabH - 0.025, 0.014, rgb('#70e8f5'), { e: 3.85 });
  }
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.42, hv * 0.68, true, white, Y0);
      car(f, hu * 0.42, hv * 0.68, true, teal, Y0);
    }
  });
  panels(f, u0 + 0.14, -hv * 0.12, u1 - 0.14, v1 - 0.12, ry, 5, wc(rgb('#8fc3d2')), 0.4);
  roofBox(f, 0, v0 + 0.2, ry - 0.006, 0.14, 0.11, 0.05, silver);
  signBoard(f, u1 - 0.05, (v0 + v1) / 2, 1, 0, -0.16, 0.16, Y0 + subH + fabH * 0.4, Y0 + subH + fabH * 0.68, teal, white, 4);

  // Clean-air louvres, airlock entrance, bulk gas tanks and pipework.
  const louvre = wc(rgb('#6f8494'));
  framedWindows(f, right(u1, (v0 + v1) / 2), -0.18, 0.18, Y0 + 0.03, Y0 + 0.08, 4, activeLit, { frame: white, seed: 81 });
  framedWindows(f, back(v0), u0 + 0.08, u1 - 0.08, Y0 + 0.03, Y0 + 0.08, 6, activeLit, { frame: white, seed: 83 });
  pilasters(f, front(v1), u0 + 0.02, u0 + 0.24, Y0 + 0.02, Y0 + subH - 0.012, 8, louvre, 0.012);
  pilasters(f, front(v1), u1 - 0.24, u1 - 0.02, Y0 + 0.02, Y0 + subH - 0.012, 8, louvre, 0.012);
  sideDoor(f, front(v1), 0, Y0, teal, { width: 0.09, height: 0.085, canopy: white });
  roofDuct(f, -hu * 0.3, v0 + 0.19, -hu * 0.18, v0 + 0.22, ry);
  roofDuct(f, hu * 0.18, v0 + 0.19, hu * 0.3, v0 + 0.22, ry);
  if (!boarded) {
    detail(f, () => {
      for (const tu of [-hu * 0.82, -hu * 0.68]) {
        f.cyl(f.b.m, tu, Y0, hv * 0.52, 0.028, 0.1, white, 8);
        f.dome(f.b.m, tu, Y0 + 0.1, hv * 0.52, 0.028, teal, 8, 3, 0.7);
      }
      f.hcylV(f.b.m, v1 - 0.008, hv * 0.52, -hu * 0.75, Y0 + 0.06, 0.008, teal, 6);
    });
    bollards(f, -hu * 0.2, hu * 0.2, v1 + 0.07, Y0, 4, teal);
  }
}

/** 20. Auto Stamping & Press Works (`auto_plant` variant): arched steel truss vault + test apron. */
export function buildAutoStampingWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 197);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#4d535a')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.28;
  const h = FLOOR_H * 1.9;
  const wall = wc(rgb('#8593a0'));
  const roof = wc(rgb('#adbac4'));
  const red = wc(rgb('#c84434'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, wall);
  // Wide curved barrel-vault truss roof
  f.barrelV(f.b.m, u0 + 0.02, u1 - 0.02, v0 + 0.02, v1 - 0.02, Y0 + h + 0.003, 0.12, roof, 10, 0, red);
  // Wide press-bay roll-up doors + upper glazing
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.42, (u1 - u0) * 0.42, Y0 + h * 0.62, Y0 + h * 0.88, wc(rgb('#78a6c2')), activeLit > 0 ? 0.2 : 0, 0.005);
  for (const du of [-hu * 0.46, hu * 0.46]) {
    f.face(f.b.s, du, v1, 0, 1, -0.1, 0.1, Y0 + 0.01, Y0 + 0.12, wc(rgb('#464e58')), 0, 0.005);
  }
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.48, hv * 0.64, true, red, Y0);
      car(f, 0, hv * 0.64, true, wc(rgb('#dce2e8')), Y0);
      car(f, hu * 0.48, hv * 0.64, true, wc(rgb('#2e6ca4')), Y0);
      lampPost(f, -hu * 0.8, hv * 0.78, Y0, 0.12, activeLit > 0);
    }
  });
  stripes(f, -hu * 0.72, hu * 0.72, hv * 0.52, hv * 0.76, Y0 + 0.0025, 5, 0.01, wc(rgb('#e6e2d8')));
  signBoard(f, u1, (v0 + v1) / 2, 1, 0, -0.18, 0.18, Y0 + h * 0.42, Y0 + h * 0.76, red, wc(rgb('#f6f0e6')), 5);

  // Framed press-bay doors, corrugated ribs, side windows and stacked body panels in the yard.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  for (const du of [-hu * 0.46, hu * 0.46]) rollerDoor(f, front(v1 + 0.0015), du, Y0, 0.2, 0.115, wc(rgb('#5c6670')), red);
  const rib = wc(rgb('#6f7c88'));
  pilasters(f, front(v1), -hu * 0.14, hu * 0.14, Y0, Y0 + h * 0.56, 4, rib);
  pilasters(f, back(v0), u0 + 0.02, u1 - 0.02, Y0, Y0 + h - 0.008, 9, rib);
  pilasters(f, left(u0, mv), -half + 0.02, half - 0.02, Y0, Y0 + h - 0.008, 5, rib);
  framedWindows(f, right(u1, mv), -half + 0.04, half - 0.13, Y0 + 0.03, Y0 + 0.07, 3, activeLit, { frame: red, seed: 91 });
  sideDoor(f, right(u1, mv), half - 0.065, Y0, red, { canopy: red });
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  if (!boarded) {
    palletStack(f, -hu * 0.82, v1 + 0.08, Y0, 3, wc(rgb('#a8b2bc')));
    bollards(f, -hu * 0.2, hu * 0.2, v1 + 0.05, Y0, 3);
  }
}

/** 21. Biotech Glasshouse & Clean Lab (`pharma_lab` variant): white lab pavilion + attached botanical research greenhouse. */
export function buildBiotechGlasshouseLab(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 199);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9668')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.82, hu * 0.84, hv * 0.8, Y0, 0.006, wc(rgb('#d4d8dc')));
  const y1 = Y0 + 0.006;
  const white = wc(rgb('#eef2f6'));
  const greenAccent = wc(rgb('#2e8c6a'));
  // Left 2-storey white lab wing
  windowedBlock(f, -hu * 0.8, -hv * 0.74, 0.0, hv * 0.46, y1, 2, {
    wall: white,
    trim: greenAccent,
    roof: wc(rgb('#5c6670')),
    win: wc(rgb('#528ea6')),
    bayW: 0.14,
    wFrac: 0.7,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Right curved glass research greenhouse with lush greenery visible inside
  const gU0 = 0.06, gU1 = hu * 0.8, gV0 = -hv * 0.68, gV1 = hv * 0.42;
  f.rbox(f.b.s, gU0, gV0, gU1, gV1, y1, 0.045, white);
  f.rbox(f.b.g, gU0 + 0.02, gV0 + 0.02, gU1 - 0.02, gV1 - 0.02, y1 + 0.046, 0.11, wc(rgb('#88c8d8')), {
    e: activeLit > 0 ? 0.22 : 0,
  });
  f.barrelV(f.b.g, gU0 + 0.02, gU1 - 0.02, gV0 + 0.02, gV1 - 0.02, y1 + 0.158, 0.07, wc(rgb('#9ad4e4')), 8, activeLit > 0 ? 0.2 : 0, white);
  detail(f, () => {
    if (!boarded) {
      car(f, -hu * 0.36, hv * 0.66, true, white, y1);
      lampPost(f, hu * 0.66, hv * 0.68, y1, 0.11, activeLit > 0);
    }
  });

  // Planting seen along the greenhouse, glazing bars, a lab entrance and trial beds outside.
  sideDoor(f, front(hv * 0.46), -hu * 0.4, y1, greenAccent, { width: 0.07, canopy: greenAccent });
  detail(f, () => {
    const bar = white;
    for (let k = 0; k <= 4; k++) {
      const rv = gV0 + 0.024 + (k / 4) * (gV1 - gV0 - 0.048);
      f.box(f.b.m, gU1 - 0.016, y1 + 0.046, rv, 0.008, 0.11, 0.008, bar);
    }
    for (let k = 0; k <= 3; k++) {
      const ru = gU0 + 0.024 + (k / 3) * (gU1 - gU0 - 0.048);
      f.box(f.b.m, ru, y1 + 0.046, gV1 - 0.016, 0.008, 0.11, 0.008, bar);
    }
  });
  flowerBed(f, gU0 + 0.02, hv * 0.52, gU1, hv * 0.6, y1, seed);
  flowerBed(f, gU0 + 0.02, hv * 0.66, gU1, hv * 0.74, y1, seed + 7);
  if (!boarded) {
    bikeRack(f, -hu * 0.66, hv * 0.66, y1, greenAccent);
    drums(f, -0.01, hv * 0.62, y1, 2, wc(rgb('#2b74a8')));
  }
}

/** 22. Aerospace & Composite Hangar Works (`factory` / `auto_plant` variant): wide curved hangar + control loft. */
export function buildAerospaceHangarWorks(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 211);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#5a6068')), 0, Y0);
  const u0 = -hu * 0.88, u1 = hu * 0.88, v0 = -hv * 0.84, v1 = hv * 0.28;
  const h = FLOOR_H * 1.65;
  const silver = wc(rgb('#cfd6de'));
  const navy = wc(rgb('#2d4d73'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, silver);
  f.barrelV(f.b.m, u0, u1, v0, v1, Y0 + h + 0.003, 0.16, wc(rgb('#aeb8c4')), 12, 0, navy);
  // Giant sliding hangar door in navy blue
  f.face(f.b.s, 0, v1, 0, 1, -(u1 - u0) * 0.38, (u1 - u0) * 0.38, Y0 + 0.01, Y0 + h * 0.88, navy, 0, 0.006);
  // Side glass control loft with opaque metal roof cap
  f.rbox(f.b.g, u1 - 0.22, v1 + 0.015, u1 - 0.02, hv * 0.56, Y0, FLOOR_H * 1.15, wc(rgb('#4d80a0')), {
    e: activeLit > 0 ? 0.2 : 0,
  });
  f.rbox(f.b.m, u1 - 0.23, v1 + 0.01, u1 - 0.01, hv * 0.57, Y0 + FLOOR_H * 1.15 + 0.002, 0.016, silver);
  if (activeLit > 0) {
    f.box(f.b.e, 0, Y0 + h + 0.168, v1 - 0.04, 0.036, 0.016, 0.024, rgb('#ff5c5c'), { e: 3.92 });
  }
  detail(f, () => {
    if (!boarded) {
      lampPost(f, -hu * 0.78, hv * 0.76, Y0, 0.12, activeLit > 0);
      lampPost(f, hu * 0.78, hv * 0.76, Y0, 0.12, activeLit > 0);
    }
  });
  paint(f, -0.012, v1 + 0.03, 0.012, hv * 0.92, Y0 + 0.0025, wc(rgb('#e8c84a')));
  paint(f, -hu * 0.3, hv * 0.88, hu * 0.3, hv * 0.905, Y0 + 0.005, wc(rgb('#e8c84a')));
  for (let i = -2; i <= 2; i++) panes(f, i * (u1 - u0) * 0.14, v1, 0, 1, -0.012, 0.012, Y0 + h * 0.14, Y0 + h * 0.74, 1, wc(rgb('#7fa3bd')), 0, 0.009);

  // Hangar door leaves, side workshop windows, ground-support gear and a wing section on trestles.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  pilasters(f, front(v1 + 0.006), -hu * 0.62, hu * 0.62, Y0 + 0.01, Y0 + h * 0.86, 4, wc(rgb('#8fa6c2')), 0.008, 0.006);
  framedWindows(f, right(u1, mv), -half + 0.04, half * 0.35 - 0.06, Y0 + h * 0.5, Y0 + h * 0.76, 2, activeLit, { frame: navy, seed: 95 });
  framedWindows(f, left(u0, mv), -half * 0.35 + 0.06, half - 0.04, Y0 + h * 0.5, Y0 + h * 0.76, 2, activeLit, { frame: navy, seed: 96 });
  sideDoor(f, right(u1, mv), half * 0.35, Y0, navy, { canopy: navy });
  sideDoor(f, left(u0, mv), -half * 0.35, Y0, navy, { canopy: navy });
  pilasters(f, back(v0), u0 + 0.02, u1 - 0.02, Y0, Y0 + h - 0.008, 8, wc(rgb('#aeb8c4')));
  downpipe(f, right(u1, mv), -half + 0.012, Y0, Y0 + h);
  if (!boarded) {
    detail(f, () => {
      const wing = wc(rgb('#e6eaee'));
      for (const tu of [-hu * 0.62, -hu * 0.28]) f.box(f.b.m, tu, Y0, hv * 0.58, 0.012, 0.034, 0.05, wc(rgb('#e2a628')));
      f.box(f.b.s, -hu * 0.45, Y0 + 0.034, hv * 0.58, hu * 0.56, 0.012, 0.06, wing);
      f.box(f.b.s, -hu * 0.71, Y0 + 0.046, hv * 0.58, 0.03, 0.03, 0.008, navy);
    });
    drums(f, hu * 0.16, hv * 0.66, Y0, 3, navy);
  }
}

// ============================================================================
// COMMERCIAL PARKS, COMPANIES & RETAIL (14 distinct designs)
// ============================================================================

/** 23. Glass-Atrium Tech Campus HQ (`business_park` / `office_tower` variant): twin glazed bars linked by skybridge. */
export function buildGlassAtriumCampus(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 223);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9260')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.84, Y0, 0.006, wc(rgb('#cbc6bc')));
  const y1 = Y0 + 0.006;
  const wall = wc(rgb('#dce2e8'));
  const glass = wc(rgb('#487f9e'));
  const fl = Math.min(3, 1 + lot.level);
  // Twin flanking 2–3 storey glazed bars + perimeter parapets, skylights & rooftop HVAC penthouses
  const topL = windowedBlock(f, -hu * 0.82, -hv * 0.74, -hu * 0.16, hv * 0.54, y1, fl, {
    wall,
    trim: wc(rgb('#eef2f6')),
    roof: wc(rgb('#525b64')),
    win: glass,
    bayW: 0.13,
    wFrac: 0.76,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  const topR = windowedBlock(f, hu * 0.16, -hv * 0.74, hu * 0.82, hv * 0.54, y1, fl, {
    wall,
    trim: wc(rgb('#eef2f6')),
    roof: wc(rgb('#525b64')),
    win: glass,
    bayW: 0.13,
    wFrac: 0.76,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed + 29);
  for (const [bu0, bu1, ty] of [[-hu * 0.82, -hu * 0.16, topL], [hu * 0.16, hu * 0.82, topR]]) {
    parapet(f, bu0 + 0.01, -hv * 0.73, bu1 - 0.01, hv * 0.53, ty + 0.004, 0.018, 0.014, wc(rgb('#eef2f6')));
    const bm = (bu0 + bu1) * 0.5;
    const bw = (bu1 - bu0) * 0.42;
    f.rbox(f.b.g, bm - bw * 0.5, -hv * 0.14, bm + bw * 0.5, hv * 0.36, ty + 0.006, 0.02, glass, { e: activeLit > 0 ? 2.48 : 0 });
    f.rbox(f.b.s, bm - bw * 0.5, -hv * 0.62, bm + bw * 0.5, -hv * 0.24, ty + 0.006, 0.044, wc(rgb('#6b747e')), { top: wall });
  }
  // Elevated glazed skybridge connecting both bars above courtyard + cantilevered entry canopy below
  f.rbox(f.b.g, -hu * 0.155, -hv * 0.24, hu * 0.155, hv * 0.08, y1 + FLOOR_H * 1.05, FLOOR_H * 0.9, glass, {
    e: activeLit > 0 ? 2.48 : 0,
  });
  f.rbox(f.b.m, -hu * 0.155, -hv * 0.25, hu * 0.155, hv * 0.09, y1 + FLOOR_H * 1.96, 0.016, wall);
  f.rbox(f.b.m, -hu * 0.14, hv * 0.08, hu * 0.14, hv * 0.22, y1 + FLOOR_H * 0.88, 0.012, wc(rgb('#eef2f6')));
  // Courtyard reflecting pool under skybridge + backlit corporate monument sign
  f.rbox(f.b.g, -hu * 0.12, hv * 0.24, hu * 0.12, hv * 0.58, y1 + 0.004, 0.006, rgb('#3cb4d0'), {
    e: activeLit > 0 ? 3.55 : 0,
  });
  f.rbox(f.b.s, -hu * 0.5, hv * 0.66, -hu * 0.22, hv * 0.72, y1, 0.048, wc(rgb('#3c4650')));
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.36, hv * 0.72, 0, 1, -hu * 0.1, hu * 0.1, y1 + 0.016, y1 + 0.036, rgb('#86e0f7'), 2.85, 0.004);
  }
  detail(f, () => {
    if (!boarded) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.3, y1, hv * 0.64, 0.04, 0.022, 0.04, wall);
        f.box(f.b.s, sgn * hu * 0.3, y1 + 0.022, hv * 0.64, 0.03, 0.016, 0.03, wc(rgb('#467a3e')));
      }
      lampPost(f, -hu * 0.56, hv * 0.74, y1, 0.11, activeLit > 0);
      lampPost(f, hu * 0.56, hv * 0.74, y1, 0.11, activeLit > 0);
    }
  });

  // Entrance doors in both bars, courtyard benches and beds, bike racks by the drive.
  sideDoor(f, front(hv * 0.54), -hu * 0.49, y1, wc(rgb('#3c5a70')), { width: 0.075, canopy: wall });
  sideDoor(f, front(hv * 0.54), hu * 0.49, y1, wc(rgb('#3c5a70')), { width: 0.075, canopy: wall });
  flowerBed(f, -hu * 0.78, hv * 0.76, -hu * 0.62, hv * 0.82, y1, seed);
  flowerBed(f, hu * 0.14, hv * 0.72, hu * 0.46, hv * 0.79, y1, seed + 5);
  if (!boarded) {
    seat(f, -hu * 0.04, hv * 0.68, y1);
    bikeRack(f, hu * 0.7, hv * 0.66, y1);
    tub(f, -hu * 0.18, hv * 0.58, y1);
    tub(f, hu * 0.18, hv * 0.58, y1);
  }
}

/** 24. Brick-and-Timber Flex Office Park (`business_park` variant): warm red brick & cedar corporate suites. */
export function buildBrickTimberFlexPark(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 227);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b8f5c')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.84, Y0, 0.006, wc(rgb('#c4beb2')));
  const y1 = Y0 + 0.006;
  const brick = wc(rgb('#a45642'));
  const cedar = wc(rgb('#b8804e'));
  const trim = wc(rgb('#e6dfd2'));
  const topY = windowedBlock(f, -hu * 0.82, -hv * 0.76, hu * 0.82, hv * 0.34, y1, 2, {
    wall: brick,
    trim,
    roof: wc(rgb('#4d555e')),
    win: wc(rgb('#4d7b96')),
    bayW: 0.14,
    wFrac: 0.66,
    office: true,
    piers: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Cedar-clad timber entry portico + cantilevered steel canopy + open slatted rooftop timber pergola + HVAC enclosure
  f.rbox(f.b.s, -hu * 0.28, hv * 0.345, hu * 0.28, hv * 0.56, y1, FLOOR_H * 1.15, cedar);
  f.face(f.b.g, 0, hv * 0.56, 0, 1, -hu * 0.2, hu * 0.2, y1 + 0.015, y1 + FLOOR_H * 1.0, wc(rgb('#588ca8')), activeLit > 0 ? 0.2 : 0, 0.005);
  f.rbox(f.b.m, -hu * 0.32, hv * 0.54, hu * 0.32, hv * 0.62, y1 + FLOOR_H * 1.05, 0.012, wc(rgb('#4d555e')));
  // Rooftop screened HVAC enclosure at rear + open slatted cedar pergola terrace in front
  f.rbox(f.b.s, -hu * 0.56, -hv * 0.64, -hu * 0.04, -hv * 0.24, topY + 0.004, 0.048, wc(rgb('#6b747e')), { top: trim });
  const pgY = topY + 0.004;
  for (const pu of [hu * 0.08, hu * 0.58]) {
    for (const pv of [-hv * 0.56, hv * 0.12]) f.box(f.b.s, pu, pgY, pv, 0.014, 0.056, 0.014, cedar);
  }
  for (let k = 0; k < 4; k++) {
    const pv = -hv * 0.56 + (k / 3) * (hv * 0.68);
    f.rbox(f.b.s, hu * 0.05, pv - 0.008, hu * 0.61, pv + 0.008, pgY + 0.056, 0.008, cedar);
  }
  // Monument sign by front drive
  f.rbox(f.b.s, -hu * 0.42, hv * 0.72, -hu * 0.14, hv * 0.78, y1, 0.044, wc(rgb('#3c4650')));
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.28, hv * 0.78, 0, 1, -hu * 0.1, hu * 0.1, y1 + 0.014, y1 + 0.032, rgb('#ffe09c'), 2.85, 0.004);
  }
  detail(f, () => {
    if (!boarded) {
      for (const mu of [-hu * 0.1, hu * 0.1]) f.box(f.b.m, mu, y1 + 0.015, hv * 0.565, 0.008, FLOOR_H * 0.96, 0.008, wc(rgb('#4d555e')));
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.36, y1, hv * 0.52, 0.044, 0.022, 0.044, trim);
        f.box(f.b.s, sgn * hu * 0.36, y1 + 0.022, hv * 0.52, 0.034, 0.016, 0.034, wc(rgb('#467a3e')));
      }
      car(f, -hu * 0.54, hv * 0.68, true, wc(rgb('#dce2e8')), y1);
      car(f, hu * 0.54, hv * 0.68, true, wc(rgb('#3c688c')), y1);
      lampPost(f, 0, hv * 0.76, y1, 0.11, activeLit > 0);
    }
  });

  // Planting along the frontage, a company board on the flank and benches and bikes for staff.
  flowerBed(f, -hu * 0.8, hv * 0.37, -hu * 0.38, hv * 0.43, y1, seed);
  flowerBed(f, hu * 0.46, hv * 0.37, hu * 0.8, hv * 0.43, y1, seed + 9);
  bladeSign(f, right(hu * 0.82, -hv * 0.21), -0.18, y1 + FLOOR_H * 0.95, cedar, trim);
  sideDoor(f, back(-hv * 0.76), 0, y1, cedar, { canopy: wc(rgb('#4d555e')) });
  downpipe(f, right(hu * 0.82, -hv * 0.21), 0.255, y1, topY);
  downpipe(f, left(-hu * 0.82, -hv * 0.21), -0.255, y1, topY);
  if (!boarded) {
    seat(f, hu * 0.28, hv * 0.72, y1);
    bikeRack(f, -hu * 0.74, hv * 0.62, y1);
    bins(f, hu * 0.68, -hv * 0.8, y1, 2);
    tub(f, -hu * 0.08, hv * 0.66, y1);
    tub(f, hu * 0.12, hv * 0.66, y1);
  }
}

/** 25. Mid-Century Concrete Research Park (`business_park` / `office_tower` variant): louvered pavilion on piloti. */
export function buildMidCenturyResearchPark(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 229);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b905f')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.84, Y0, 0.006, wc(rgb('#cfc9be')));
  const y1 = Y0 + 0.006;
  const conc = wc(rgb('#dad5ca'));
  const teal = wc(rgb('#3e7884'));
  // Recessed glass ground lobby + white structural piloti columns
  const podH = FLOOR_H * 1.05;
  f.rbox(f.b.g, -hu * 0.58, -hv * 0.54, hu * 0.58, hv * 0.22, y1, podH, teal, { e: activeLit > 0 ? 0.19 : 0 });
  for (const pu of [-hu * 0.76, -hu * 0.26, hu * 0.26, hu * 0.76]) {
    f.cyl(f.b.s, pu, y1, hv * 0.34, 0.022, podH, conc, 8);
    f.cyl(f.b.s, pu, y1, -hv * 0.72, 0.022, podH, conc, 8);
  }
  // Hovering 2-storey cantilevered upper research volume
  const upTop = windowedBlock(f, -hu * 0.8, -hv * 0.76, hu * 0.8, hv * 0.38, y1 + podH + 0.004, 2, {
    wall: conc,
    trim: wc(rgb('#ece8df')),
    roof: wc(rgb('#525b64')),
    win: teal,
    bayW: 0.13,
    wFrac: 0.74,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Sculptural barrel-vaulted rooftop auditorium pavilion + perimeter parapet coping + flanking HVAC screen
  parapet(f, -hu * 0.78, -hv * 0.74, hu * 0.78, hv * 0.36, upTop + 0.004, 0.018, 0.014, wc(rgb('#ece8df')));
  f.barrelV(f.b.s, -hu * 0.38, hu * 0.38, -hv * 0.42, hv * 0.08, upTop + 0.005, 0.08, conc, 10, 0, teal);
  f.rbox(f.b.s, -hu * 0.68, -hv * 0.62, -hu * 0.46, -hv * 0.28, upTop + 0.005, 0.042, wc(rgb('#6b747e')), { top: conc });
  // Entry canopy over recessed glass ground lobby + front reflecting pool (bright steady aqua 3.55!)
  f.rbox(f.b.m, -hu * 0.28, hv * 0.22, hu * 0.28, hv * 0.36, y1 + podH * 0.82, 0.012, wc(rgb('#ece8df')));
  f.rbox(f.b.g, -hu * 0.52, hv * 0.52, hu * 0.52, hv * 0.74, y1 + 0.004, 0.006, rgb('#3cb6d2'), {
    e: activeLit > 0 ? 3.55 : 0,
  });
  detail(f, () => {
    // Signature vertical concrete/aluminum brise-soleil louvers on +v & +u upper research facades
    const finN = Math.max(5, Math.round((hu * 1.4) / 0.16));
    for (let i = 0; i < finN; i++) {
      const fu = -hu * 0.7 + (i / Math.max(1, finN - 1)) * (hu * 1.4);
      f.box(f.b.s, fu, y1 + podH + 0.02, hv * 0.388, 0.01, upTop - (y1 + podH) - 0.04, 0.016, wc(rgb('#ece8df')));
    }
    const sideN = Math.max(4, Math.round((hv * 1.0) / 0.18));
    for (let i = 0; i < sideN; i++) {
      const fv = -hv * 0.66 + (i / Math.max(1, sideN - 1)) * (hv * 0.94);
      f.box(f.b.s, hu * 0.808, y1 + podH + 0.02, fv, 0.016, upTop - (y1 + podH) - 0.04, 0.01, wc(rgb('#ece8df')));
    }
    if (!boarded) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.66, y1, hv * 0.62, 0.048, 0.022, 0.048, conc);
        f.box(f.b.s, sgn * hu * 0.66, y1 + 0.022, hv * 0.62, 0.036, 0.018, 0.036, wc(rgb('#467a3e')));
      }
      flagPole(f, hu * 0.7, hv * 0.74, y1, 0.19, lot.civCol);
    }
  });

  // Planted beds round the pool, a lobby door and benches under the overhang.
  sideDoor(f, front(hv * 0.22), 0, y1, teal, { width: 0.08, height: podH * 0.78, frame: conc });
  flowerBed(f, -hu * 0.76, hv * 0.52, -hu * 0.58, hv * 0.58, y1, seed);
  flowerBed(f, -hu * 0.52, hv * 0.76, hu * 0.52, hv * 0.82, y1, seed + 3);
  if (!boarded) {
    seat(f, -hu * 0.38, hv * 0.42, y1);
    seat(f, hu * 0.38, hv * 0.42, y1);
    bikeRack(f, hu * 0.7, hv * 0.46, y1, teal);
  }
}

/** 26. Terraced Green-Roof Startup Hub (`business_park` variant): stepped mass-timber hub with framed sky-garden. */
export function buildTerracedStartupHub(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 233);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#6b9260')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.84, hu * 0.86, hv * 0.84, Y0, 0.006, wc(rgb('#d2ccc0')));
  const y1 = Y0 + 0.006;
  const timber = wc(rgb('#c49662'));
  const white = wc(rgb('#eef0ec'));
  const glass = wc(rgb('#4d849e'));
  // Broad base tier
  const t1 = windowedBlock(f, -hu * 0.82, -hv * 0.78, hu * 0.82, hv * 0.52, y1, 1, {
    wall: timber,
    trim: white,
    roof: wc(rgb('#58626a')),
    win: glass,
    bayW: 0.14,
    wFrac: 0.74,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Crisp white-parapet green terrace on front half of base roof (inset strictly inside parapet walls)
  const tpU0 = -hu * 0.78, tpU1 = hu * 0.78, tpV0 = hv * 0.06, tpV1 = hv * 0.48;
  parapet(f, tpU0, tpV0, tpU1, tpV1, t1 + 0.004, 0.02, 0.014, white);
  f.rbox(f.b.s, tpU0 + 0.02, tpV0 + 0.02, tpU1 - 0.02, tpV1 - 0.02, t1 + 0.005, 0.008, wc(rgb('#588c52')));
  // Stepped upper 2-storey timber studio volume on rear half
  const t2 = windowedBlock(f, -hu * 0.76, -hv * 0.74, hu * 0.76, hv * 0.02, t1 + 0.004, 2, {
    wall: timber,
    trim: white,
    roof: wc(rgb('#58626a')),
    win: glass,
    bayW: 0.14,
    wFrac: 0.76,
    office: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed + 17);
  // Solar canopy pergola + HVAC screen on upper roof + cantilevered entry canopy & monument sign
  f.rbox(f.b.g, -hu * 0.58, -hv * 0.56, hu * 0.18, -hv * 0.14, t2 + 0.036, 0.012, wc(rgb('#26456c')));
  for (const pu of [-hu * 0.52, hu * 0.12]) {
    f.box(f.b.m, pu, t2 + 0.004, -hv * 0.35, 0.016, 0.032, 0.016, white);
  }
  f.rbox(f.b.s, hu * 0.26, -hv * 0.54, hu * 0.62, -hv * 0.16, t2 + 0.004, 0.042, wc(rgb('#6b747e')), { top: white });
  f.rbox(f.b.m, -hu * 0.24, hv * 0.522, hu * 0.24, hv * 0.62, y1 + FLOOR_H * 0.88, 0.012, timber);
  f.rbox(f.b.s, -hu * 0.48, hv * 0.7, -hu * 0.2, hv * 0.76, y1, 0.044, wc(rgb('#3c4650')));
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.34, hv * 0.76, 0, 1, -hu * 0.1, hu * 0.1, y1 + 0.014, y1 + 0.032, rgb('#ffe09c'), 2.85, 0.004);
  }
  detail(f, () => {
    if (!boarded) {
      // Glass guardrails, evergreen planters & café tables on the framed green sky-terrace
      f.rbox(f.b.g, tpU0 + 0.02, tpV1 - 0.012, tpU1 - 0.02, tpV1 - 0.004, t1 + 0.026, 0.02, glass);
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.56, t1 + 0.013, hv * 0.28, 0.048, 0.024, 0.048, timber, { top: wc(rgb('#467a3e')) });
        f.cyl(f.b.s, sgn * hu * 0.24, t1 + 0.013, hv * 0.26, 0.026, 0.022, white, 6);
        f.cyl(f.b.m, sgn * hu * 0.24, t1 + 0.035, hv * 0.26, 0.004, 0.042, wc(rgb('#525b64')), 4);
        f.cyl(f.b.s, sgn * hu * 0.24, t1 + 0.073, hv * 0.26, 0.046, 0.016, sgn < 0 ? timber : white, 6, 0.004);
      }
      lampPost(f, -hu * 0.66, hv * 0.74, y1, 0.11, activeLit > 0);
      lampPost(f, hu * 0.66, hv * 0.74, y1, 0.11, activeLit > 0);
    }
  });

  // Front door under the canopy, planting at the entrance, bikes and bins for the tenants.
  sideDoor(f, front(hv * 0.52), 0, y1, wc(rgb('#3c5a70')), { width: 0.07, height: 0.082, frame: white });
  flowerBed(f, -hu * 0.78, hv * 0.57, -hu * 0.34, hv * 0.63, y1, seed);
  flowerBed(f, hu * 0.34, hv * 0.57, hu * 0.78, hv * 0.63, y1, seed + 11);
  if (!boarded) {
    bikeRack(f, hu * 0.14, hv * 0.72, y1);
    seat(f, hu * 0.42, hv * 0.72, y1);
    bins(f, hu * 0.64, -hv * 0.81, y1, 2);
    roofVents(f, t2 + 0.004, [[hu * 0.68, -hv * 0.62], [hu * 0.68, -hv * 0.1]]);
  }
}

/** 27. Auto & EV Dealership Rotunda (`showroom` variant): sweeping glass cylinder rotunda + forecourt cars. */
export function buildAutoEvShowroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 239);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#525860')), 0, Y0);
  f.rbox(f.b.s, -hu * 0.88, hv * 0.16, hu * 0.88, hv * 0.86, Y0, 0.005, wc(rgb('#cbc8c0')));
  const y1 = Y0 + 0.005;
  const silver = wc(rgb('#dce2e8'));
  const blue = wc(rgb('#2b6cb0'));
  const glass = wc(rgb('#5c92b0'));
  // Rear service wing with parapet coping, rooftop HVAC screen & side service-bay roll-up doors
  const srvH = FLOOR_H * 1.8;
  f.rbox(f.b.s, -hu * 0.84, -hv * 0.82, hu * 0.84, -hv * 0.12, Y0, srvH, wc(rgb('#626b74')));
  parapet(f, -hu * 0.83, -hv * 0.81, hu * 0.83, -hv * 0.13, Y0 + srvH + 0.004, 0.018, 0.014, silver);
  f.rbox(f.b.s, -hu * 0.44, -hv * 0.68, hu * 0.44, -hv * 0.32, Y0 + srvH + 0.004, 0.04, wc(rgb('#7c8690')), { top: silver });
  for (const [edge, nu] of [[hu * 0.84, 1 as const], [-hu * 0.84, -1 as const]]) {
    f.face(f.b.s, edge, -hv * 0.47, nu, 0, -hv * 0.18, hv * 0.18, Y0 + 0.01, Y0 + FLOOR_H * 1.05, wc(rgb('#2c3238')), 0, 0.005);
  }
  // Signature circular glazed showroom rotunda protruding forward + sculptural roof ring + entry portal hood
  const rR = Math.min(hu, hv) * 0.52;
  const rH = FLOOR_H * 2.15;
  f.cyl(f.b.s, 0, Y0, hv * 0.08, rR * 0.94, 0.018, wc(rgb('#e6e2d8')), 14);
  f.cyl(f.b.g, 0, Y0 + 0.019, hv * 0.08, rR, rH, glass, 14, rR, undefined, activeLit > 0 ? 0.2 : 0);
  f.cyl(f.b.m, 0, Y0 + 0.019 + rH + 0.003, hv * 0.08, rR + 0.035, 0.028, silver, 14);
  f.dome(f.b.g, 0, Y0 + 0.019 + rH + 0.033, hv * 0.08, rR * 0.65, wc(rgb('#88bcd6')), 12, 4, 0.35);
  f.rbox(f.b.m, -0.09, hv * 0.08 + rR - 0.01, 0.09, hv * 0.08 + rR + 0.06, Y0 + FLOOR_H * 1.1, 0.014, blue);
  if (activeLit > 0) {
    f.cyl(f.b.e, 0, Y0 + 0.019 + rH + 0.032, hv * 0.08, rR * 0.85, 0.012, rgb('#82e0ff'), 12, rR * 0.85, undefined, 3.75);
  }
  // Forecourt EV dealership brand pylon sign (core light)
  f.rbox(f.b.s, hu * 0.68, hv * 0.66, hu * 0.78, hv * 0.74, y1, 0.22, wc(rgb('#3c4650')), { top: blue });
  if (activeLit > 0) {
    f.face(f.b.e, hu * 0.73, hv * 0.74, 0, 1, -0.035, 0.035, y1 + 0.11, y1 + 0.2, rgb('#fff2c4'), 2.88, 0.004);
  }
  detail(f, () => {
    // Radial aluminum mullions around rotunda + EV charging bollards on forecourt
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      f.box(f.b.m, Math.cos(a) * (rR + 0.004), Y0 + 0.02, hv * 0.08 + Math.sin(a) * (rR + 0.004), 0.009, rH, 0.009, silver);
    }
    if (!boarded) {
      for (const bu of [-hu * 0.26, hu * 0.26]) {
        f.box(f.b.m, bu, y1, hv * 0.8, 0.016, 0.044, 0.016, blue);
      }
      car(f, -hu * 0.52, hv * 0.66, true, blue, y1);
      car(f, 0, hv * 0.68, true, silver, y1);
      car(f, hu * 0.52, hv * 0.66, true, wc(rgb('#c83c34')), y1);
      lampPost(f, -hu * 0.78, hv * 0.76, y1, 0.11, activeLit > 0);
    }
  });

  // Service-bay shutters framed, workshop windows, tyre stacks and sales flags.
  framedWindows(f, back(-hv * 0.82), -hu * 0.72, hu * 0.72, Y0 + 0.07, Y0 + 0.14, 6, activeLit, { frame: silver, seed: 101 });
  for (const w of [right(hu * 0.84, -hv * 0.47), left(-hu * 0.84, -hv * 0.47)]) {
    rollerDoor(f, w, 0, Y0, hv * 0.34, FLOOR_H * 1.0, wc(rgb('#8c969e')), blue);
  }
  if (!boarded) {
    detail(f, () => {
      for (const [tu, tv] of [[-hu * 0.76, -hv * 0.02], [-hu * 0.64, -hv * 0.02], [-hu * 0.7, hv * 0.08]]) {
        for (let k = 0; k < 3; k++) f.cyl(f.b.s, tu, Y0 + k * 0.016, tv, 0.024, 0.012, wc(rgb('#2a2e32')), 8);
      }
    });
    flagPole(f, -hu * 0.84, hv * 0.46, y1, 0.17, blue);
    flagPole(f, hu * 0.84, hv * 0.34, y1, 0.17, blue);
    tub(f, -0.13, hv * 0.08 + rR + 0.07, y1);
    tub(f, 0.13, hv * 0.08 + rR + 0.07, y1);
  }
}

/** 28. Nordic Design & Furniture Showroom (`showroom` variant): bold blue-and-amber gallery cube + glazed atrium. */
export function buildNordicDesignShowroom(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 241);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#585e66')), 0, Y0);
  const u0 = -hu * 0.86, u1 = hu * 0.86, v0 = -hv * 0.84, v1 = hv * 0.42;
  const h = FLOOR_H * 2.25;
  const blue = wc(rgb('#265b9c'));
  const gold = wc(rgb('#e4b42c'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, blue, { top: wc(rgb('#4d5866')) });
  // 5th-facade parapet coping, twin rooftop skylight strips & solar PV bank
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, Y0 + h + 0.004, 0.02, 0.016, gold);
  for (const sv of [v0 + (v1 - v0) * 0.3, v0 + (v1 - v0) * 0.65]) {
    f.rbox(f.b.g, u0 + 0.1, sv - 0.04, u1 - 0.1, sv + 0.04, Y0 + h + 0.006, 0.022, wc(rgb('#6296b4')), { e: activeLit > 0 ? 2.48 : 0 });
  }
  f.rbox(f.b.g, u0 + 0.12, v1 - 0.16, u1 - 0.12, v1 - 0.06, Y0 + h + 0.006, 0.012, wc(rgb('#264266')));
  // Bold golden fascia band + recessed double-height entrance glass bay
  f.rbox(f.b.s, u0, v1 + 0.002, u1, v1 + 0.016, Y0 + h - 0.052, 0.036, gold);
  f.rbox(f.b.g, -hu * 0.46, v1 + 0.004, hu * 0.46, v1 + 0.11, Y0, FLOOR_H * 1.45, wc(rgb('#6296b4')), {
    e: activeLit > 0 ? 0.2 : 0,
  });
  f.rbox(f.b.s, -hu * 0.5, v1 + 0.002, hu * 0.5, v1 + 0.13, Y0 + FLOOR_H * 1.45 + 0.003, 0.02, gold);
  if (activeLit > 0) {
    f.face(f.b.e, 0, v1 + 0.017, 0, 1, -0.22, 0.22, Y0 + h - 0.048, Y0 + h - 0.022, rgb('#ffe994'), 2.85, 0.004);
  }
  detail(f, () => {
    // Glass vestibule mullions + framed entry door + forecourt planters & bollards
    for (const mu of [-hu * 0.3, -hu * 0.1, hu * 0.1, hu * 0.3]) {
      f.box(f.b.m, mu, Y0, v1 + 0.114, 0.009, FLOOR_H * 1.44, 0.008, wc(rgb('#dce2e8')));
    }
    if (!boarded) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.62, Y0, v1 + 0.08, 0.044, 0.022, 0.044, wc(rgb('#dce2e8')));
        f.box(f.b.s, sgn * hu * 0.62, Y0 + 0.022, v1 + 0.08, 0.034, 0.016, 0.034, wc(rgb('#467a3e')));
      }
      for (const bu of [-hu * 0.16, 0, hu * 0.16]) f.cyl(f.b.m, bu, Y0, v1 + 0.15, 0.008, 0.03, gold, 6);
      car(f, -hu * 0.48, hv * 0.74, true, wc(rgb('#dce2e8')), Y0);
      car(f, hu * 0.48, hv * 0.74, true, gold, Y0);
      flagPole(f, -hu * 0.76, hv * 0.72, Y0, 0.2, gold);
    }
  });

  // Display windows either side of the atrium, staff door at the back and flat-pack trolleys.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  framedWindows(f, front(v1), -hu * 0.84, -hu * 0.52, Y0 + 0.03, Y0 + 0.13, 2, activeLit, { frame: gold, seed: 105 });
  framedWindows(f, front(v1), hu * 0.52, hu * 0.84, Y0 + 0.03, Y0 + 0.13, 2, activeLit, { frame: gold, seed: 106 });
  framedWindows(f, right(u1, mv), -half + 0.05, half - 0.05, Y0 + 0.045, Y0 + 0.11, 4, activeLit, { frame: gold, seed: 107 });
  framedWindows(f, left(u0, mv), -half + 0.05, half - 0.05, Y0 + h * 0.55, Y0 + h * 0.78, 4, activeLit, { frame: gold, seed: 108 });
  sideDoor(f, back(v0), -hu * 0.4, Y0, gold, { canopy: gold });
  rollerDoor(f, back(v0), hu * 0.34, Y0, 0.16, 0.11, wc(rgb('#dce2e8')), gold);
  pilasters(f, left(u0, mv), -half + 0.012, half - 0.012, Y0, Y0 + h - 0.05, 3, wc(rgb('#1f4a80')), 0.022);
  if (!boarded) {
    palletStack(f, hu * 0.78, v1 + 0.07, Y0, 2, wc(rgb('#c49658')));
    bikeRack(f, -hu * 0.2, hv * 0.82, Y0, gold);
  }
}

/** 29. Garden & Hardware Retail Park Center (`showroom` / `emporium` variant): brick store + glass nursery greenhouse. */
export function buildGardenHardwareCenter(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 251);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#62605a')), 0, Y0);
  const brick = wc(rgb('#a85a40'));
  const green = wc(rgb('#2f784c'));
  // Left brick hardware warehouse hall + parapet coping, skylights & core illuminated fascia sign
  const hwH = FLOOR_H * 1.9;
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.82, hu * 0.18, hv * 0.42, Y0, hwH, brick, { top: wc(rgb('#585e64')) });
  parapet(f, -hu * 0.85, -hv * 0.81, hu * 0.17, hv * 0.41, Y0 + hwH + 0.004, 0.018, 0.014, wc(rgb('#d8d0c0')));
  f.rbox(f.b.g, -hu * 0.62, -hv * 0.54, -hu * 0.06, hv * 0.12, Y0 + hwH + 0.006, 0.022, wc(rgb('#78a8c0')), { e: activeLit > 0 ? 2.48 : 0 });
  f.rbox(f.b.s, -hu * 0.86, hv * 0.422, hu * 0.18, hv * 0.436, Y0 + hwH - 0.044, 0.032, green);
  if (activeLit > 0) {
    f.face(f.b.e, -hu * 0.34, hv * 0.437, 0, 1, -hu * 0.32, hu * 0.32, Y0 + hwH - 0.04, Y0 + hwH - 0.016, rgb('#ffe8a0'), 2.88, 0.004);
  }
  shopfrontUnits(f, -hu * 0.8, hu * 0.12, hv * 0.42, Y0, FLOOR_H * 1.15, seed, {
    units: 3,
    lit: activeLit,
    boarded,
    awnings: false,
  });
  // Right attached glass garden-center nursery with structural greenhouse ribs
  const gU0 = hu * 0.22, gU1 = hu * 0.86, gV0 = -hv * 0.74, gV1 = hv * 0.44;
  f.rbox(f.b.s, gU0, gV0, gU1, gV1, Y0, 0.04, wc(rgb('#d8d4cc')));
  f.rbox(f.b.g, gU0 + 0.02, gV0 + 0.02, gU1 - 0.02, gV1 - 0.02, Y0 + 0.041, 0.11, wc(rgb('#8ac4d4')), {
    e: activeLit > 0 ? 2.45 : 0,
  });
  pitchedRoof(f, gU0 + 0.01, gV0 + 0.01, gU1 - 0.01, gV1 - 0.01, Y0 + 0.152, 0.065, wc(rgb('#a4d4e2')), { kind: 'gable' });
  detail(f, () => {
    for (let k = 0; k < 4; k++) {
      const rv = gV0 + 0.06 + (k / 3) * (gV1 - gV0 - 0.12);
      f.box(f.b.m, gU1 - 0.016, Y0 + 0.041, rv, 0.009, 0.11, 0.009, wc(rgb('#e6eae8')));
    }
    if (!boarded) {
      // Raised wooden flower display racks + colorful blooms on front apron
      f.rbox(f.b.s, hu * 0.26, hv * 0.56, hu * 0.76, hv * 0.74, Y0, 0.024, wc(rgb('#8a623c')));
      f.rbox(f.b.s, hu * 0.28, hv * 0.58, hu * 0.5, hv * 0.72, Y0 + 0.024, 0.014, wc(rgb('#d65a72')));
      f.rbox(f.b.s, hu * 0.53, hv * 0.58, hu * 0.74, hv * 0.72, Y0 + 0.024, 0.014, wc(rgb('#e6bf42')));
      car(f, -hu * 0.42, hv * 0.72, true, wc(rgb('#dce2e8')), Y0);
      lampPost(f, -hu * 0.8, hv * 0.76, Y0, 0.11, activeLit > 0);
    }
  });

  // Trade-counter door, potted stock, compost sacks and a timber rack along the warehouse flank.
  framedWindows(f, left(-hu * 0.86, -hv * 0.2), -0.2, 0.2, Y0 + 0.135, Y0 + 0.182, 4, activeLit, { frame: green, seed: 111 });
  framedWindows(f, back(-hv * 0.82, -hu * 0.34), -0.2, 0.2, Y0 + 0.135, Y0 + 0.182, 4, activeLit, { frame: green, seed: 112 });
  rollerDoor(f, back(-hv * 0.82, -hu * 0.34), 0, Y0, 0.16, 0.08, wc(rgb('#8c969e')), green);
  sideDoor(f, left(-hu * 0.86, -hv * 0.2), 0.14, Y0, green, { canopy: green });
  downpipe(f, left(-hu * 0.86, -hv * 0.2), -0.25, Y0, Y0 + hwH);
  if (!boarded) {
    for (let i = 0; i < 4; i++) tub(f, -hu * 0.22 + i * 0.05, hv * 0.56, Y0, wc(rgb('#a9653f')), i % 2 ? wc(rgb('#5fa04a')) : wc(rgb('#3f7a3c')));
    sacks(f, -hu * 0.18, hv * 0.74, Y0, 5, wc(rgb('#8c7a5a')));
    palletStack(f, hu * 0.84, hv * 0.62, Y0, 2, wc(rgb('#b85a40')));
  }
}

/** 30. Tier-IV Hyperscale Data Center (`data_center` variant): twin silver server halls + cooling tower bank. */
export function buildHyperscaleDataCenter(lot: Lot): void {
  const { f, hu, hv, activeLit, wc } = makeCtx(lot, 257);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#505862')), 0, Y0);
  const silver = wc(rgb('#cdd6e0'));
  const slate = wc(rgb('#7b8c99'));
  const h = FLOOR_H * 2.1;
  // Twin parallel server modules separated by service alley + perimeter parapets
  f.rbox(f.b.s, -hu * 0.86, -hv * 0.82, -hu * 0.08, hv * 0.36, Y0, h, silver, { top: slate });
  f.rbox(f.b.s, hu * 0.08, -hv * 0.82, hu * 0.86, hv * 0.36, Y0, h, silver, { top: slate });
  parapet(f, -hu * 0.85, -hv * 0.81, -hu * 0.09, hv * 0.35, Y0 + h + 0.004, 0.018, 0.014, silver);
  parapet(f, hu * 0.09, -hv * 0.81, hu * 0.85, hv * 0.35, Y0 + h + 0.004, 0.018, 0.014, silver);
  // Linking glass operations corridor across front + cantilevered entry canopy
  f.rbox(f.b.g, -hu * 0.54, hv * 0.38, hu * 0.54, hv * 0.66, Y0, FLOOR_H * 1.1, wc(rgb('#3e7894')), {
    e: activeLit > 0 ? 0.19 : 0,
  });
  f.rbox(f.b.m, -hu * 0.28, hv * 0.65, hu * 0.28, hv * 0.73, Y0 + FLOOR_H * 0.88, 0.012, silver);
  // External cooling towers along rear roof
  const ry = Y0 + h + 0.004;
  for (const cu of [-hu * 0.62, -hu * 0.32, hu * 0.32, hu * 0.62]) {
    f.cyl(f.b.m, cu, ry, -hv * 0.46, 0.058, 0.075, wc(rgb('#8c98a4')), 8);
  }
  if (activeLit > 0) {
    f.rbox(f.b.e, -hu * 0.82, hv * 0.364, -hu * 0.12, hv * 0.376, Y0 + h - 0.032, 0.014, rgb('#50e2ff'), { e: 3.85 });
    f.rbox(f.b.e, hu * 0.12, hv * 0.364, hu * 0.82, hv * 0.376, Y0 + h - 0.032, 0.014, rgb('#50e2ff'), { e: 3.85 });
  }
  detail(f, () => {
    for (let k = 0; k < 3; k++) {
      const rv = -hv * 0.64 + (k / 2) * (hv * 0.8);
      f.box(f.b.m, -hu * 0.87, Y0 + 0.02, rv, 0.014, h - 0.05, 0.018, slate);
      f.box(f.b.m, hu * 0.87, Y0 + 0.02, rv, 0.014, h - 0.05, 0.018, slate);
    }
    fence(f, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, 0.036, slate, 0.26, Y0);
  });
  for (const cu of [-hu * 0.47, hu * 0.47]) {
    panels(f, cu - hu * 0.3, hv * 0.02, cu + hu * 0.3, hv * 0.24, ry, 3, wc(rgb('#5f93b0')), 0.3);
  }
  signBoard(f, hu * 0.86, -hv * 0.23, 1, 0, -0.14, 0.14, Y0 + h * 0.42, Y0 + h * 0.66, wc(rgb('#1f6f8a')), silver, 4);

  // Security door with card post, louvred end walls and backup generators behind.
  sideDoor(f, front(hv * 0.66), hu * 0.4, Y0, wc(rgb('#2f404c')), { width: 0.046, height: 0.085, frame: silver });
  pilasters(f, back(-hv * 0.82), -hu * 0.78, -hu * 0.16, Y0 + 0.02, Y0 + h * 0.6, 7, slate, 0.016, 0.008);
  pilasters(f, back(-hv * 0.82), hu * 0.16, hu * 0.78, Y0 + 0.02, Y0 + h * 0.6, 7, slate, 0.016, 0.008);
  detail(f, () => {
    for (const gu of [-hu * 0.66, hu * 0.66]) {
      f.box(f.b.s, gu, Y0, hv * 0.6, 0.12, 0.07, 0.085, silver, { top: slate });
      for (const du of [-0.028, 0.028]) f.cyl(f.b.m, gu + du, Y0 + 0.07, hv * 0.6, 0.02, 0.012, wc(rgb('#3e464e')), 8);
      f.cyl(f.b.m, gu - 0.05, Y0 + 0.07, hv * 0.6 - 0.02, 0.008, 0.045, wc(rgb('#586068')), 6);
    }
    f.box(f.b.m, hu * 0.56, Y0, hv * 0.72, 0.012, 0.042, 0.012, wc(rgb('#586068')));
  });
  bollards(f, -hu * 0.34, hu * 0.34, hv * 0.8, Y0, 5, wc(rgb('#d9a024')));
}

/** 31. Cloud & Telecom Exchange Tower (`data_center` / `office_tower` variant): finned concrete tower + microwave dishes. */
export function buildCloudTelecomExchange(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc } = makeCtx(lot, 263);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#586068')), 0, Y0);
  const u0 = -hu * 0.72, u1 = hu * 0.72, v0 = -hv * 0.72, v1 = hv * 0.56;
  const h = FLOOR_H * (3.6 + Math.min(2, lot.level) * 0.7);
  const conc = wc(rgb('#d9cbb0'));
  const fin = wc(rgb('#4d5864'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, conc, { top: fin });
  // Vertical architectural fins + recessed glass slits
  for (let i = 0; i < 4; i++) {
    const fu = u0 + 0.08 + i * ((u1 - u0 - 0.16) / 3);
    f.box(f.b.s, fu, Y0 + 0.04, v1 + 0.014, 0.024, h - 0.08, 0.022, fin);
  }
  f.face(f.b.g, 0, v1, 0, 1, -(u1 - u0) * 0.36, (u1 - u0) * 0.36, Y0 + 0.06, Y0 + h * 0.82, wc(rgb('#447894')), activeLit > 0 ? 0.19 : 0, 0.005);
  // Rooftop parapet coping, telecom mast + dual microwave horn dishes + bright steady red aviation beacon
  const ry = Y0 + h + 0.004;
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, ry, 0.02, 0.014, conc);
  f.rbox(f.b.m, -0.14, -0.14, 0.14, 0.14, ry, 0.08, fin);
  f.cyl(f.b.m, 0, ry + 0.08, 0, 0.016, 0.24, wc(rgb('#b8c2cc')), 6);
  if (activeLit > 0) {
    f.box(f.b.e, 0, ry + 0.325, 0, 0.024, 0.02, 0.024, rgb('#ff5454'), { e: 3.92 });
  }
  detail(f, () => {
    // Wrap architectural fins onto +u/-u side walls + cantilevered entry canopy
    for (let i = 0; i < 3; i++) {
      const fv = v0 + 0.08 + (i / 2) * (v1 - v0 - 0.16);
      f.box(f.b.s, u0 - 0.014, Y0 + 0.04, fv, 0.02, h - 0.08, 0.022, fin);
      f.box(f.b.s, u1 + 0.014, Y0 + 0.04, fv, 0.02, h - 0.08, 0.022, fin);
    }
    f.rbox(f.b.m, -hu * 0.26, v1 + 0.004, hu * 0.26, v1 + 0.075, Y0 + FLOOR_H * 0.92, 0.012, fin);
    if (!boarded) {
      f.cyl(f.b.s, -0.09, ry + 0.08, 0.09, 0.012, 0.04, wc(rgb('#eef2f6')), 8, 0.055);
      f.cyl(f.b.s, 0.09, ry + 0.08, -0.09, 0.012, 0.04, wc(rgb('#eef2f6')), 8, 0.055);
    }
  });
  for (let k = 0; k < 4; k++) {
    const y = Y0 + 0.08 + k * ((h - 0.16) / 4);
    panes(f, u1, (v0 + v1) / 2, 1, 0, -(v1 - v0) * 0.34, (v1 - v0) * 0.34, y, y + 0.05, 2, wc(rgb('#4f80a0')), activeLit > 0 ? 0.19 : 0);
  }

  // Secure entrance, louvred plant floor, cable risers and a fenced generator.
  sideDoor(f, front(v1 + 0.004), 0, Y0, fin, { width: 0.07, height: 0.085, frame: wc(rgb('#eef2f6')) });
  course(f, back(v0), u0, u1, Y0 + h - 0.085, 0.01, fin);
  course(f, back(v0), u0, u1, Y0 + h - 0.06, 0.01, fin);
  course(f, back(v0), u0, u1, Y0 + h - 0.035, 0.01, fin);
  pilasters(f, back(v0), u0 + 0.05, u0 + 0.09, Y0, Y0 + h - 0.1, 3, wc(rgb('#8c969e')), 0.008, 0.008);
  if (!boarded) {
    detail(f, () => {
      f.box(f.b.s, -hu * 0.66, Y0, hv * 0.76, 0.11, 0.06, 0.07, wc(rgb('#cdd6e0')), { top: fin });
      f.cyl(f.b.m, -hu * 0.7, Y0 + 0.06, hv * 0.76, 0.01, 0.04, fin, 6);
    });
    detail(f, () => fence(f, -hu * 0.86, hv * 0.66, -hu * 0.46, hv * 0.88, 0.036, fin, 0, Y0));
    bollards(f, hu * 0.2, hu * 0.66, hv * 0.76, Y0, 4);
  }
}

/** 32. Corner Patisserie & Sidewalk Bakery (`bistro` variant): warm limestone, curved bay & terracotta awning. */
export function buildCornerPatisserie(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 269);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8bda8')), 0, Y0);
  const u0 = -hu * 0.82, u1 = hu * 0.82, v0 = -hv * 0.8, v1 = hv * 0.32;
  const wall = wc(rgb('#e6d9c2'));
  const trim = wc(rgb('#f2eadb'));
  const terra = wc(rgb('#c4563c'));
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall,
    trim,
    roof: wc(rgb('#4d5762')),
    win: wc(rgb('#5a6a78')),
    bayW: 0.16,
    wFrac: 0.62,
    shop: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  mansard(f, u0, v0, u1, v1, topY, 0.1, wc(rgb('#4d5a68')), activeLit, seed);
  chimneyStack(f, u1 - 0.08, v0 + 0.08, topY + 0.06, 0.08, wc(rgb('#a44c3c')), 0.032);
  stripedAwning(f, 0, u0 + 0.06, u1 - 0.06, v1 + 0.008, Y0 + FLOOR_H * 0.9, 0.075, terra, trim, 0.028);
  // Core illuminated patisserie fascia signboard above awning
  f.rbox(f.b.s, -hu * 0.36, v1 + 0.004, hu * 0.36, v1 + 0.018, Y0 + FLOOR_H * 1.12, 0.028, wc(rgb('#3a2e28')));
  if (activeLit > 0) {
    f.face(f.b.e, 0, v1 + 0.019, 0, 1, -hu * 0.3, hu * 0.3, Y0 + FLOOR_H * 1.15, Y0 + FLOOR_H * 1.32, rgb('#ffe6a0'), 2.9, 0.004);
  }
  detail(f, () => {
    if (!boarded) {
      // Wrought-iron 2F Juliet balcony rail + slender-stemmed café tables, parasols, menu board & planters
      f.rbox(f.b.m, u0 + 0.06, v1 + 0.012, u1 - 0.06, v1 + 0.032, Y0 + FLOOR_H * 1.5, 0.005, wc(rgb('#363c42')));
      f.rbox(f.b.m, u0 + 0.06, v1 + 0.028, u1 - 0.06, v1 + 0.032, Y0 + FLOOR_H * 1.5 + 0.005, 0.02, wc(rgb('#363c42')));
      for (const pu of [-hu * 0.36, hu * 0.36]) {
        f.cyl(f.b.m, pu, Y0, hv * 0.62, 0.007, 0.026, wc(rgb('#363c42')), 6);
        f.cyl(f.b.s, pu, Y0 + 0.026, hv * 0.62, 0.036, 0.006, trim, 8);
        f.cyl(f.b.m, pu, Y0 + 0.032, hv * 0.62, 0.004, 0.042, wc(rgb('#363c42')), 4);
        f.cyl(f.b.s, pu, Y0 + 0.068, hv * 0.62, 0.062, 0.018, terra, 8, 0.006);
      }
      f.box(f.b.s, 0, Y0, hv * 0.72, 0.024, 0.034, 0.014, wc(rgb('#5a3d28')));
      f.cyl(f.b.s, hu * 0.72, Y0, hv * 0.74, 0.022, 0.022, terra, 6);
      f.dome(f.b.s, hu * 0.72, Y0 + 0.022, hv * 0.74, 0.022, wc(rgb('#467a3e')), 6, 2, 0.9);
      lampPost(f, -hu * 0.74, hv * 0.74, Y0, 0.1, activeLit > 0);
    }
  });

  // Side shop window, delivery door, hanging sign, flower boxes and bread crates.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  sideDoor(f, right(u1 + 0.012, mv), half - 0.07, Y0, wc(rgb('#5a3d28')), { canopy: terra });
  sideDoor(f, back(v0 - 0.012), -hu * 0.4, Y0, wc(rgb('#5a3d28')), { canopy: terra });
  bladeSign(f, front(v1), u1 - 0.03, Y0 + FLOOR_H * 1.45, terra, trim);
  downpipe(f, left(u0 - 0.012, mv), half - 0.02, Y0, topY);
  downpipe(f, back(v0 - 0.012), u1 - 0.02, Y0, topY);
  if (!boarded) {
    flowerBed(f, u0 + 0.02, v1 + 0.02, -hu * 0.38, v1 + 0.055, Y0, seed, terra);
    flowerBed(f, hu * 0.38, v1 + 0.02, u1 - 0.02, v1 + 0.055, Y0, seed + 3, terra);
    palletStack(f, u1 + 0.036, v0 + 0.14, Y0, 2, wc(rgb('#d8a25a')));
    bins(f, -hu * 0.1, v0 - 0.045, Y0, 2);
  }
}

/** 33. Artisan Deli & Organic Market (`grocer` variant): timber-frame clerestory hall + produce awning & crates. */
export function buildArtisanDeliMarket(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 271);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c2b8a4')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.8, v1 = hv * 0.32;
  const h = FLOOR_H * 1.55;
  const cream = wc(rgb('#eae2d0'));
  const green = wc(rgb('#2f784c'));
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, cream);
  pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, Y0 + h, 0.11, green, { kind: 'gable', overhang: 0.016, gableWall: cream });
  // Wrap ground-floor market windows onto +u, -u, and -v so zero walls stay blank
  for (const side of [1, 2, 3] as const) {
    windowRows(f, u0, v0, u1, v1, side, [Y0 + 0.034], seed + side * 13, {
      bays: 3,
      winH: 0.056,
      wFrac: 0.56,
      lit: activeLit,
      warm: true,
      noFloors: true,
      sill: green,
    });
  }
  shopfrontUnits(f, u0 + 0.06, u1 - 0.06, v1, Y0, FLOOR_H * 1.05, seed, {
    units: 3,
    lit: activeLit,
    boarded,
    awnings: false,
  });
  stripedAwning(f, 0, u0 + 0.08, u1 - 0.08, v1 + 0.008, Y0 + FLOOR_H * 0.92, 0.08, green, cream, 0.028);
  // Core illuminated gable market signboard
  f.rbox(f.b.s, -hu * 0.34, v1 + 0.004, hu * 0.34, v1 + 0.018, Y0 + h - 0.034, 0.028, green);
  if (activeLit > 0) {
    f.face(f.b.e, 0, v1 + 0.019, 0, 1, -hu * 0.28, hu * 0.28, Y0 + h - 0.03, Y0 + h - 0.01, rgb('#ffe8a0'), 2.88, 0.004);
  }
  detail(f, () => {
    // Timber awning support posts + hanging warm lanterns + colorful tiered produce stands
    for (const pu of [u0 + 0.1, u1 - 0.1]) {
      f.box(f.b.s, pu, Y0, v1 + 0.082, 0.01, FLOOR_H * 0.9, 0.01, wc(rgb('#6b482f')));
    }
    if (!boarded) {
      if (activeLit > 0) {
        for (const lu of [-hu * 0.24, hu * 0.24]) f.box(f.b.e, lu, Y0 + FLOOR_H * 0.84, v1 + 0.052, 0.014, 0.014, 0.014, rgb('#ffe090'), { e: 2.88 });
      }
      for (const [pu, col] of [[-hu * 0.22, rgb('#c84432')], [0, rgb('#e0b034')], [hu * 0.22, rgb('#54903c')]] as const) {
        f.box(f.b.s, pu, Y0, hv * 0.62, 0.072, 0.024, 0.042, wc(rgb('#8c623a')), { top: wc(col) });
      }
      cargoCrates(f, -hu * 0.56, hv * 0.64, Y0, seed, { count: 2, scale: 0.68, barrels: false });
      cargoCrates(f, hu * 0.56, hv * 0.64, Y0, seed + 5, { count: 2, scale: 0.68, barrels: false });
      lampPost(f, hu * 0.76, hv * 0.74, Y0, 0.1, activeLit > 0);
    }
  });

  // Delivery door, bins and crates out back, a menu board and hanging sign at the front.
  const mv = (v0 + v1) / 2, half = (v1 - v0) / 2;
  sideDoor(f, back(v0), hu * 0.62, Y0, green, { canopy: green });
  bladeSign(f, right(u1, mv), -half + 0.04, Y0 + h * 0.56, green, cream);
  downpipe(f, right(u1, mv), half - 0.015, Y0, Y0 + h);
  downpipe(f, left(u0, mv), -half + 0.015, Y0, Y0 + h);
  chimneyStack(f, u0 + 0.1, v0 + 0.1, Y0 + h + 0.02, 0.1, wc(rgb('#a44c3c')), 0.03);
  if (!boarded) {
    bins(f, -hu * 0.5, v0 - 0.05, Y0, 2);
    sacks(f, hu * 0.02, v0 - 0.05, Y0, 3);
    menuBoard(f, -hu * 0.36, hv * 0.8, Y0);
    cafeSet(f, hu * 0.3, hv * 0.8, Y0, cream, green);
    flowerBed(f, -hu * 0.9, hv * 0.46, -hu * 0.8, hv * 0.8, Y0, seed);
  }
}

/** 34. Biergarten & Timber Beer Hall (`taproom` variant): steep timber-gable hall + festoon-lit pergola yard. */
export function buildBiergartenHall(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 277);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#b8ab96')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.12;
  const h = FLOOR_H * 1.8;
  const plaster = wc(rgb('#e4d8c0'));
  const timber = wc(rgb('#6b482f'));
  plinth(f, u0, v0, u1, v1, Y0, 0.026, wc(rgb('#9a9286')), 0.005);
  f.rbox(f.b.s, u0, v0, u1, v1, Y0, h, plaster);
  pitchedRoof(f, u0 - 0.02, v0 - 0.02, u1 + 0.02, v1 + 0.02, Y0 + h, 0.14, wc(rgb('#8c4030')), { kind: 'gable', overhang: 0.02, gableWall: plaster });
  chimneyStack(f, u1 - 0.08, v0 + 0.08, Y0 + h + 0.04, 0.09, wc(rgb('#8c4030')), 0.032);
  for (const side of [0, 1, 2, 3] as const) {
    windowRows(f, u0, v0, u1, v1, side, [Y0 + 0.04, Y0 + FLOOR_H * 1.05], seed + side * 7, {
      bays: side === 0 || side === 2 ? 4 : 3,
      winH: 0.052,
      wFrac: 0.56,
      lit: activeLit,
      warm: true,
      sill: timber,
    });
  }
  // Open slatted timber beer-garden pergola + warm steady festoon lights
  for (const pu of [-hu * 0.68, 0, hu * 0.68]) {
    f.box(f.b.s, pu, Y0, hv * 0.72, 0.02, 0.11, 0.02, timber);
    f.rbox(f.b.s, pu - 0.008, hv * 0.14, pu + 0.008, hv * 0.74, Y0 + 0.11, 0.01, timber);
  }
  for (let k = 0; k < 4; k++) {
    const rv = hv * 0.22 + (k / 3) * (hv * 0.5);
    f.rbox(f.b.s, -hu * 0.72, rv - 0.008, hu * 0.72, rv + 0.008, Y0 + 0.12, 0.009, timber);
  }
  if (activeLit > 0) {
    for (const lu of [-hu * 0.44, 0, hu * 0.44]) {
      f.box(f.b.e, lu, Y0 + 0.1, hv * 0.68, 0.02, 0.016, 0.02, rgb('#ffe08c'), { e: 2.85 });
    }
  }
  detail(f, () => {
    if (!boarded) {
      // Perimeter beer-garden timber fence + full picnic tables with benches + oak kegs + pub bracket sign
      fence(f, -hu * 0.84, hv * 0.14, hu * 0.84, hv * 0.86, 0.032, timber, hu * 0.44, Y0);
      for (const tu of [-hu * 0.34, hu * 0.34]) {
        f.box(f.b.s, tu, Y0, hv * 0.48, 0.12, 0.028, 0.052, wc(rgb('#a87242')));
        f.box(f.b.s, tu, Y0, hv * 0.41, 0.11, 0.016, 0.018, wc(rgb('#8c5c34')));
        f.box(f.b.s, tu, Y0, hv * 0.55, 0.11, 0.016, 0.018, wc(rgb('#8c5c34')));
      }
      cargoCrates(f, -hu * 0.72, hv * 0.34, Y0, seed, { count: 2, scale: 0.62, barrels: true });
      f.box(f.b.m, u1 + 0.018, Y0 + FLOOR_H * 1.1, v1 - 0.03, 0.036, 0.006, 0.006, wc(rgb('#363c42')));
      f.box(f.b.s, u1 + 0.024, Y0 + FLOOR_H * 0.84, v1 - 0.03, 0.026, 0.024, 0.006, wc(rgb('#caa042')));
    }
  });

  // Half-timbering, the hall door, a menu board, flower tubs and green parasols in the garden.
  detail(f, () => {
    for (const bu of [u0 + 0.012, -hu * 0.42, 0, hu * 0.42, u1 - 0.012]) {
      f.face(f.b.s, bu, v1, 0, 1, -0.006, 0.006, Y0 + 0.028, Y0 + h, timber, 0, 0.012);
    }
    f.face(f.b.s, 0, v1, 0, 1, u0, u1, Y0 + FLOOR_H * 0.86, Y0 + FLOOR_H * 0.96, timber, 0, 0.0155);
  });
  sideDoor(f, front(v1 + 0.012), -hu * 0.2, Y0, timber, { width: 0.06, height: 0.084 });
  sideDoor(f, back(v0), hu * 0.3, Y0, timber, { canopy: wc(rgb('#8c4030')) });
  bladeSign(f, front(v1), u0 + 0.04, Y0 + FLOOR_H * 1.3, timber, rgb('#e6b84a'));
  if (!boarded) {
    menuBoard(f, hu * 0.1, hv * 0.9, Y0);
    tub(f, -hu * 0.8, hv * 0.9, Y0);
    tub(f, hu * 0.8, hv * 0.9, Y0);
    drums(f, hu * 0.52, v0 - 0.05, Y0, 3, wc(rgb('#8c5c34')));
    detail(f, () => {
      for (const tu of [-hu * 0.34, hu * 0.34]) {
        f.box(f.b.m, tu, Y0 + 0.028, hv * 0.48, 0.006, 0.11, 0.006, wc(rgb('#4a5058')));
        f.cyl(f.b.s, tu, Y0 + 0.136, hv * 0.48, 0.07, 0.026, wc(rgb('#2f6b4f')), 8, 0.004);
      }
    });
  }
}

/** 35. Art-Deco Speakeasy & Rooftop Lounge (`cocktail_bar` variant): fluted limestone, brass marquee & roof pergola. */
export function buildDecoRooftopLounge(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 281);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#625e5a')), 0, Y0);
  const u0 = -hu * 0.8, u1 = hu * 0.8, v0 = -hv * 0.78, v1 = hv * 0.46;
  const stone = wc(rgb('#d8ccb8'));
  const brass = wc(rgb('#caa042'));
  const velvet = wc(rgb('#6e2b42'));
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0, 2, {
    wall: stone,
    trim: brass,
    roof: wc(rgb('#464a52')),
    win: wc(rgb('#4a5464')),
    bayW: 0.15,
    wFrac: 0.58,
    piers: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Brass entrance marquee + warm glow soffit + vertical Deco neon blade sign
  f.rbox(f.b.m, -hu * 0.38, v1 + 0.008, hu * 0.38, v1 + 0.11, Y0 + FLOOR_H * 0.96, 0.022, brass);
  if (activeLit > 0) {
    f.face(f.b.e, 0, v1 + 0.11, 0, 1, -hu * 0.32, hu * 0.32, Y0 + FLOOR_H * 0.965, Y0 + FLOOR_H * 0.985, rgb('#ffbe78'), 2.85, 0.004);
  }
  f.box(f.b.m, hu * 0.52, Y0 + FLOOR_H * 1.1, v1 + 0.024, 0.018, FLOOR_H * 1.05, 0.036, velvet, { top: brass });
  if (activeLit > 0) {
    f.box(f.b.e, hu * 0.52, Y0 + FLOOR_H * 1.16, v1 + 0.026, 0.022, FLOOR_H * 0.88, 0.026, rgb('#ff74b8'), { e: 3.88 });
  }
  // Rooftop teak deck + velvet-and-brass sky lounge pergola + illuminated sky-bar counter
  parapet(f, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.02, topY + 0.004, 0.022, 0.016, brass);
  f.rbox(f.b.s, u0 + 0.04, v0 + 0.04, u1 - 0.04, v1 - 0.04, topY + 0.004, 0.006, wc(rgb('#8c6240')));
  f.rbox(f.b.s, -hu * 0.46, -hv * 0.38, hu * 0.46, hv * 0.12, topY + 0.075, 0.014, velvet);
  for (const pu of [-hu * 0.42, hu * 0.42]) {
    f.box(f.b.m, pu, topY + 0.01, -hv * 0.34, 0.016, 0.065, 0.016, brass);
    f.box(f.b.m, pu, topY + 0.01, hv * 0.08, 0.016, 0.065, 0.016, brass);
  }
  if (activeLit > 0) {
    f.box(f.b.e, 0, topY + 0.06, -hv * 0.13, 0.05, 0.014, 0.05, rgb('#ffdca0'), { e: 2.8 });
  }
  detail(f, () => {
    if (!boarded) {
      // Rooftop illuminated sky-bar counter, velvet banquettes, planters + street velvet-rope stanchions & Deco lamps
      f.rbox(f.b.s, -hu * 0.28, -hv * 0.28, hu * 0.28, -hv * 0.18, topY + 0.01, 0.032, velvet, { top: brass });
      if (activeLit > 0) f.face(f.b.e, 0, -hv * 0.18, 0, 1, -hu * 0.24, hu * 0.24, topY + 0.014, topY + 0.034, rgb('#ffd88a'), 2.86, 0.003);
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.26, topY + 0.01, hv * 0.02, 0.08, 0.024, 0.04, velvet);
        f.box(f.b.s, sgn * (u1 - 0.1), topY + 0.01, v1 - 0.1, 0.044, 0.022, 0.044, stone, { top: wc(rgb('#467a3e')) });
        f.cyl(f.b.m, sgn * hu * 0.24, Y0, hv * 0.72, 0.008, 0.04, brass, 6);
        lampPost(f, sgn * hu * 0.64, hv * 0.74, Y0, 0.11, activeLit > 0);
      }
    }
  });

  // Door under the marquee, red carpet with rope posts, stage door and crates behind.
  sideDoor(f, front(v1 + 0.012), 0, Y0, velvet, { width: 0.075, height: 0.084, frame: brass });
  sideDoor(f, back(v0 - 0.012), -hu * 0.4, Y0, velvet);
  detail(f, () => {
    f.flat(f.b.s, -hu * 0.2, v1 + 0.04, hu * 0.2, hv * 0.9, Y0 + 0.003, velvet);
    for (const sgn of [-1, 1]) {
      for (const cv of [v1 + 0.08, v1 + 0.16]) {
        f.cyl(f.b.m, sgn * hu * 0.24, Y0, cv, 0.006, 0.04, brass, 6);
        f.cyl(f.b.m, sgn * hu * 0.24, Y0 + 0.04, cv, 0.009, 0.008, brass, 6, 0.003);
      }
      f.box(f.b.s, sgn * hu * 0.24, Y0 + 0.032, v1 + 0.12, 0.006, 0.006, 0.08, velvet);
    }
  });
  if (!boarded) {
    tub(f, -hu * 0.4, v1 + 0.07, Y0);
    tub(f, hu * 0.4, v1 + 0.07, Y0);
    drums(f, hu * 0.34, v0 - 0.06, Y0, 3, wc(rgb('#8c5c34')));
    bins(f, -hu * 0.1, v0 - 0.06, Y0, 2);
  }
}

/** 36. Glass-Domed Galleria & Flagship Store (`boutique_arcade` / `department_store` variant): arched arcade + central dome. */
export function buildDomedGalleriaStore(lot: Lot): void {
  const { f, hu, hv, boarded, activeLit, wc, seed } = makeCtx(lot, 283);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(rgb('#c8c0b2')), 0, Y0);
  const u0 = -hu * 0.84, u1 = hu * 0.84, v0 = -hv * 0.82, v1 = hv * 0.48;
  const stone = wc(rgb('#e2d8c5'));
  const trim = wc(rgb('#f0e8da'));
  plinth(f, u0, v0, u1, v1, Y0, 0.028, wc(rgb('#aba294')), 0.006);
  const topY = windowedBlock(f, u0, v0, u1, v1, Y0 + 0.028, Math.min(4, 2 + lot.level), {
    wall: stone,
    trim,
    roof: wc(rgb('#525a64')),
    win: wc(rgb('#567e98')),
    bayW: 0.14,
    wFrac: 0.64,
    shop: true,
    piers: true,
    lit: activeLit,
    boarded,
    clutter: false,
  }, seed);
  // Belt cornice + rooftop perimeter parapet + 4 corner cupolas + central glass-and-iron skylight dome with lit lantern
  cornice(f, u0, v0, u1, v1, Y0 + 0.028 + FLOOR_H * 1.48, trim, 0.014, 0.018);
  parapet(f, u0 + 0.01, v0 + 0.01, u1 - 0.01, v1 - 0.01, topY + 0.004, 0.024, 0.018, trim);
  const dR = Math.min(u1 - u0, v1 - v0) * 0.28;
  const domeV = -hv * 0.16;
  f.cyl(f.b.s, 0, topY + 0.004, domeV, dR * 1.08, 0.036, trim, 12);
  f.dome(f.b.g, 0, topY + 0.041, domeV, dR, wc(rgb('#7eb4cc')), 12, 5, 0.85);
  const lantY = topY + 0.041 + dR * 0.85 - 0.01;
  f.cyl(f.b.g, 0, lantY, domeV, dR * 0.24, 0.044, wc(rgb('#546674')), 8, dR * 0.24, undefined, activeLit > 0 ? 2.88 : 0);
  f.cyl(f.b.m, 0, lantY + 0.044, domeV, dR * 0.28, 0.032, wc(rgb('#4d5860')), 8, 0.006);
  // Flanking striped retail awnings + grand arched central entrance portal cleanly proud of shopfront
  const awCol = wc(rgb('#2f5d6b'));
  if (!boarded && u1 - 0.18 > 0.14) {
    stripedAwning(f, 0, u0 + 0.04, -0.16, v1 + 0.008, Y0 + FLOOR_H * 1.02, 0.06, awCol, trim, 0.022);
    stripedAwning(f, 0, 0.16, u1 - 0.04, v1 + 0.008, Y0 + FLOOR_H * 1.02, 0.06, awCol, trim, 0.022);
  }
  archFace(f, f.b.g, 0, v1, 0, 1, 0, 0.12, Y0 + 0.036, Y0 + FLOOR_H * 1.35, wc(rgb('#546c7c')), activeLit > 0 ? 2.75 : 0, 0.012, 8);
  detail(f, () => {
    // 4 corner rooftop finials + forecourt stone planters
    for (const [cu, cv] of [[u0 + 0.06, v0 + 0.06], [u1 - 0.06, v0 + 0.06], [u0 + 0.06, v1 - 0.06], [u1 - 0.06, v1 - 0.06]]) {
      f.cyl(f.b.s, cu, topY + 0.028, cv, 0.026, 0.042, trim, 6, 0.006);
    }
    if (!boarded) {
      for (const sgn of [-1, 1]) {
        f.box(f.b.s, sgn * hu * 0.34, Y0, hv * 0.72, 0.044, 0.024, 0.044, trim);
        f.box(f.b.s, sgn * hu * 0.34, Y0 + 0.024, hv * 0.72, 0.034, 0.018, 0.034, wc(rgb('#467a3e')));
      }
      lampPost(f, -hu * 0.68, hv * 0.72, Y0, 0.11, activeLit > 0);
      lampPost(f, hu * 0.68, hv * 0.72, Y0, 0.11, activeLit > 0);
    }
  });

  // Banners between the windows, goods entrance at the back and benches and planting on the forecourt.
  const mv = (v0 + v1) / 2;
  detail(f, () => {
    for (const bu of [-hu * 0.56, hu * 0.56]) {
      f.box(f.b.s, bu, Y0 + FLOOR_H * 1.7, v1 + 0.02, 0.044, 0.1, 0.006, awCol);
      f.box(f.b.s, bu, Y0 + FLOOR_H * 1.7 + 0.1, v1 + 0.02, 0.054, 0.008, 0.01, trim);
      f.face(f.b.s, bu, v1 + 0.023, 0, 1, -0.012, 0.012, Y0 + FLOOR_H * 1.7 + 0.04, Y0 + FLOOR_H * 1.7 + 0.07, trim, 0, 0.004);
    }
  });
  rollerDoor(f, back(v0 - 0.012), -hu * 0.3, Y0, 0.14, 0.095, wc(rgb('#8c969e')), trim);
  sideDoor(f, back(v0 - 0.012), hu * 0.34, Y0, awCol, { canopy: awCol });
  downpipe(f, left(u0 - 0.012, mv), (v1 - v0) / 2 - 0.02, Y0, topY);
  downpipe(f, right(u1 + 0.012, mv), -(v1 - v0) / 2 + 0.02, Y0, topY);
  if (!boarded) {
    seat(f, -hu * 0.16, hv * 0.78, Y0);
    seat(f, hu * 0.16, hv * 0.78, Y0);
    flowerBed(f, -hu * 0.9, hv * 0.62, -hu * 0.82, hv * 0.9, Y0, seed);
    flowerBed(f, hu * 0.82, hv * 0.62, hu * 0.9, hv * 0.9, Y0, seed + 4);
  }
}

// ============================================================================
// CATALOG EXPORT & SPATIALLY ANTI-CLUSTERED PICKER (Salts 501–539)
// ============================================================================

export interface ComIndVariantEntry {
  name: string;
  label?: string;
  style?: string;
  fn: LotBuilder;
  structures: readonly StructureType[];
  minEra: number;
}

export const COMMERCIAL_INDUSTRIAL_VARIANTS: readonly ComIndVariantEntry[] = [
  // Warehouses & logistics hubs (8)
  { name: 'coldStorageDepot', fn: buildColdStorageDepot, structures: ['warehouse', 'logistics_hub'], minEra: 3 },
  { name: 'fulfillmentMegaCenter', fn: buildFulfillmentMegaCenter, structures: ['warehouse', 'logistics_hub'], minEra: 3 },
  { name: 'urbanSelfStorage', fn: buildUrbanSelfStorage, structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'intermodalFreightYard', fn: buildIntermodalFreightYard, structures: ['warehouse', 'logistics_hub', 'freight_depot'], minEra: 3 },
  { name: 'timberSupplyWarehouse', fn: buildTimberSupplyWarehouse, structures: ['warehouse', 'logistics_hub', 'furniture_mill'], minEra: 2 },
  { name: 'siloStorageTerminal', fn: buildSiloStorageTerminal, structures: ['warehouse', 'logistics_hub', 'granary'], minEra: 3 },
  { name: 'roboticHighBayWarehouse', fn: buildRoboticHighBayWarehouse, structures: ['warehouse', 'logistics_hub'], minEra: 4 },
  { name: 'brickParcelDepot', fn: buildBrickParcelDepot, structures: ['warehouse', 'logistics_hub'], minEra: 2 },
  // Factories, plants & workshops (14)
  { name: 'bottlingPlant', fn: buildBottlingPlant, structures: ['factory', 'food_plant', 'brewery'], minEra: 3 },
  { name: 'roboticsCncPlant', fn: buildRoboticsCncPlant, structures: ['factory', 'electronics_plant', 'auto_plant', 'workshop'], minEra: 4 },
  { name: 'printworksHall', fn: buildPrintworksHall, structures: ['factory', 'workshop'], minEra: 3 },
  { name: 'chemicalBlendingWorks', fn: buildChemicalBlendingWorks, structures: ['factory', 'pharma_lab'], minEra: 3 },
  { name: 'steelFabAnnex', fn: buildSteelFabAnnex, structures: ['factory', 'auto_plant', 'workshop'], minEra: 3 },
  { name: 'solarGigafactory', fn: buildSolarGigafactory, structures: ['factory', 'electronics_plant', 'auto_plant'], minEra: 4 },
  { name: 'roasteryFoodHall', fn: buildRoasteryFoodHall, structures: ['food_plant', 'bistro'], minEra: 2 },
  { name: 'microbreweryTapWorks', fn: buildMicrobreweryTapWorks, structures: ['brewery', 'taproom'], minEra: 2 },
  { name: 'timberPrefabMill', fn: buildTimberPrefabMill, structures: ['furniture_mill', 'workshop'], minEra: 2 },
  { name: 'garmentAtelierMill', fn: buildGarmentAtelierMill, structures: ['textile_plant', 'factory'], minEra: 2 },
  { name: 'semiconductorFab', fn: buildSemiconductorFab, structures: ['electronics_plant', 'pharma_lab'], minEra: 4 },
  { name: 'autoStampingWorks', fn: buildAutoStampingWorks, structures: ['auto_plant', 'factory'], minEra: 3 },
  { name: 'biotechGlasshouseLab', fn: buildBiotechGlasshouseLab, structures: ['pharma_lab', 'electronics_plant'], minEra: 4 },
  { name: 'aerospaceHangarWorks', fn: buildAerospaceHangarWorks, structures: ['auto_plant', 'factory'], minEra: 4 },
  // Commercial parks, companies & retail (14)
  { name: 'glassAtriumCampus', fn: buildGlassAtriumCampus, structures: ['business_park', 'office_tower'], minEra: 3 },
  { name: 'brickTimberFlexPark', fn: buildBrickTimberFlexPark, structures: ['business_park'], minEra: 2 },
  { name: 'midCenturyResearchPark', fn: buildMidCenturyResearchPark, structures: ['business_park', 'data_center'], minEra: 3 },
  { name: 'terracedStartupHub', fn: buildTerracedStartupHub, structures: ['business_park', 'data_center'], minEra: 4 },
  { name: 'autoEvShowroom', fn: buildAutoEvShowroom, structures: ['showroom'], minEra: 3 },
  { name: 'nordicDesignShowroom', fn: buildNordicDesignShowroom, structures: ['showroom', 'department_store'], minEra: 3 },
  { name: 'gardenHardwareCenter', fn: buildGardenHardwareCenter, structures: ['showroom', 'emporium'], minEra: 3 },
  { name: 'hyperscaleDataCenter', fn: buildHyperscaleDataCenter, structures: ['data_center'], minEra: 4 },
  { name: 'cloudTelecomExchange', fn: buildCloudTelecomExchange, structures: ['data_center', 'office_tower'], minEra: 4 },
  { name: 'cornerPatisserie', fn: buildCornerPatisserie, structures: ['bistro'], minEra: 2 },
  { name: 'artisanDeliMarket', fn: buildArtisanDeliMarket, structures: ['grocer', 'market'], minEra: 2 },
  { name: 'biergartenHall', fn: buildBiergartenHall, structures: ['taproom', 'tavern'], minEra: 2 },
  { name: 'decoRooftopLounge', fn: buildDecoRooftopLounge, structures: ['cocktail_bar'], minEra: 3 },
  { name: 'domedGalleriaStore', fn: buildDomedGalleriaStore, structures: ['boutique_arcade', 'department_store', 'emporium'], minEra: 2 },
  // Expanded commercial & industrial catalogs (+30 commercial, +30 industrial = 96 total)
  ...COMMERCIAL_EXPANSION_VARIANTS,
  ...INDUSTRIAL_EXPANSION_VARIANTS,
  // 700-design catalog wave: 3 commercial + 2 industrial catalogs of 35
  ...mottled(COM_SHOPS_FOOD_CATALOG),
  ...mottled(COM_RETAIL_BANKS_CATALOG),
  ...mottled(COM_OFFICES_CATALOG),
  ...mottled(IND_HEAVY_CATALOG),
  ...mottled(IND_LOGISTICS_CATALOG),
  ...mottled(COM_SHOPS_FOOD2_CATALOG),
  ...mottled(COM_RETAIL_BANKS2_CATALOG),
  ...mottled(COM_OFFICES2_CATALOG),
  ...mottled(INDUSTRY2_CATALOG),
  // Pride & 400 buildings wave (docs/features/pride-and-400-buildings.md)
  ...mottled(COM_VENUES2_CATALOG),
  ...mottled(COM_OFFICES3_CATALOG),
  ...mottled(IND_WORKS2_CATALOG),
  ...mottled(IND_DEPOTS2_CATALOG),
];

const BY_STRUCT = new Map<StructureType, ComIndVariantEntry[]>();
for (const entry of COMMERCIAL_INDUSTRIAL_VARIANTS) {
  for (const st of entry.structures) {
    const list = BY_STRUCT.get(st);
    if (list) list.push(entry);
    else BY_STRUCT.set(st, [entry]);
  }
}

export const COMMERCIAL_INDUSTRIAL_VARIANT_TYPES: ReadonlySet<StructureType> = new Set(BY_STRUCT.keys());

/** Freight depots and granaries are industrial plots wherever they stand, so old town does not restyle them. */
const DISTRICT_FREE_GUARD = new Set<StructureType>(['freight_depot', 'granary']);

/**
 * The commercial and industrial designs that fit a lot (`cityMix.ts` draws one). Old town keeps its own look, and a
 * painted district keeps its theme's towers, so neither gets these (except the two plot types above).
 */
export function eligibleCommercialIndustrial(st: StructureType, era: number, d: VisualDistrict, theme: string): ComIndVariantEntry[] {
  if (d === 'oldtown' && !DISTRICT_FREE_GUARD.has(st)) return [];
  if (st === 'office_tower' && theme !== 'auto_era') return [];
  return (BY_STRUCT.get(st) ?? []).filter((e) => era >= e.minEra);
}
registerCommercialIndustrialCatalog('catalog-commercial', COMMERCIAL_INDUSTRIAL_VARIANTS);
