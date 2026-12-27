/**
 * 3D builders for Modular Seaports & Container Terminals (`sim/seaport.ts`):
 *  - `cargo_quay` (2×1): heavy concrete wharf apron, rubber fenders, mooring bollards, yellow crane rail, port masts
 *  - `gantry_crane` (1×1): towering STS portal frame + cantilevered seaward boom + cab + beacon (animated trolley in kineticInfra.ts)
 *  - `rail_transfer_yard` (2×2): dual freight rail spurs, wide-span RMG gantry frame, stacked ISO containers, dispatch office
 *  - `container_yard` (2×1): stratified multi-tier corrugated ISO container stacks, reach-stacker aisles, fence & light poles
 *  - `cruise_pier` (2×1): modern wave-curved glazed passenger pier, boarding gangways, palm planters, warm lights
 */
import { rgb, shade, type RGB } from '../geoKit.ts';
import { P, detail, farOnly, keepColours, localSides, orientedFrame, pad, railWorldSides, waterWorldSides, weatherCol, type Frame, type Lot } from './kit.ts';
import { stratifiedPick } from './spatialVariety.ts';

export type SeaportStructureType =
  | 'cargo_quay'
  | 'gantry_crane'
  | 'rail_transfer_yard'
  | 'container_yard'
  | 'cruise_pier';

const APRON = rgb('#9ea4ac');
const APRON_DECK = rgb('#b4bac2');
const CRANE_ORANGE = rgb('#e05b28');
const CRANE_BLUE = rgb('#1d5ca8');
const CRANE_YELLOW = rgb('#e8b228');
const FENDER_BLACK = rgb('#3c424a');
const RAIL_STEEL = rgb('#cbd5e1');
const GLASS_WATERFRONT = rgb('#74a8c8');
const PIER_WHITE = rgb('#e8ecf0');
const WARM_LIGHT = rgb('#ffe6a0');
const BEACON_RED = rgb('#ff3b30');

const CONTAINER_COLORS: readonly RGB[] = [
  rgb('#c23b2b'),
  rgb('#1d5fa8'),
  rgb('#2a7c5a'),
  rgb('#d97706'),
  rgb('#4b5563'),
  rgb('#0e7490'),
];

function orientToWaterOrLong(lot: Lot, preferWater: boolean): { f: Frame; hu: number; hv: number; active: boolean; wc: (c: RGB) => RGB } {
  let f = lot.f;
  let hu = lot.hu;
  let hv = lot.hv;
  if (preferWater) {
    const wWorld = waterWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h);
    const wLocal = localSides(wWorld, f.rot);
    const idx = wLocal.findIndex(Boolean);
    if (idx > 0) {
      const o = orientedFrame(lot, (f.rot + idx) % 4);
      f = o.f;
      hu = o.hu;
      hv = o.hv;
    }
  } else if (hu < hv) {
    const o = orientedFrame(lot, (f.rot + 1) % 4);
    f = o.f;
    hu = o.hu;
    hv = o.hv;
  }
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  return { f, hu, hv, active: lot.lit > 0 && !boarded, wc: (c: RGB) => weatherCol(lot, c) };
}

function emitIsoContainer(f: Frame, u: number, y: number, v: number, lenU: number, lenV: number, col: RGB, wc: (c: RGB) => RGB): void {
  const c = wc(col);
  f.box(f.b.s, u, y, v, lenU, 0.068, lenV, c, { top: shade(c, 1.08) });
}

const HAZARD = rgb('#f5c518');
const CRATE_WOOD = rgb('#b88a56');

/** Door end of a container on its +u face plus two top ribs, so stacks read as containers rather than blocks. Near-only. */
function containerTrim(f: Frame, u: number, y: number, v: number, lenU: number, lenV: number, col: RGB, ribs: boolean): void {
  const s = f.b.s;
  const end = u + lenU / 2;
  f.face(s, end, v, 1, 0, -lenV / 2 + 0.008, lenV / 2 - 0.008, y + 0.006, y + 0.06, shade(col, 0.7), 0, 0.0025);
  f.face(s, end, v, 1, 0, -0.002, 0.002, y + 0.006, y + 0.06, PIER_WHITE, 0, 0.005);
  if (ribs) for (const k of [-0.28, 0, 0.28]) f.box(s, u + k * lenU, y + 0.068, v, 0.012, 0.004, lenV - 0.008, shade(col, 0.82));
}

/** Small yard forklift with a lifted crate, facing +u (dir 1) or -u (dir -1). Near-only. */
function quayForklift(f: Frame, u: number, v: number, y: number, dir: 1 | -1, body: RGB): void {
  const s = f.b.s, m = f.b.m;
  f.box(s, u, y + 0.012, v, 0.062, 0.028, 0.038, body);
  f.box(s, u - dir * 0.012, y + 0.04, v, 0.03, 0.028, 0.032, rgb('#2d3138'), { top: body });
  for (const k of [-0.02, 0.02]) f.box(s, u + k, y, v, 0.018, 0.018, 0.046, FENDER_BLACK);
  f.box(m, u + dir * 0.036, y + 0.006, v, 0.008, 0.074, 0.028, P.steelDark);
  f.box(m, u + dir * 0.052, y + 0.018, v, 0.028, 0.006, 0.03, P.steelDark);
  f.box(s, u + dir * 0.054, y + 0.024, v, 0.03, 0.026, 0.03, CRATE_WOOD);
}

/** Short stack of crates and sacks on the apron. Near-only. */
function quayGoods(f: Frame, u: number, v: number, y: number, wc: (c: RGB) => RGB): void {
  const s = f.b.s;
  f.box(s, u, y, v, 0.06, 0.042, 0.052, wc(CRATE_WOOD));
  f.box(s, u + 0.058, y, v + 0.004, 0.046, 0.032, 0.046, wc(shade(CRATE_WOOD, 0.84)));
  f.box(s, u + 0.008, y + 0.042, v - 0.002, 0.036, 0.028, 0.034, wc(shade(CRATE_WOOD, 1.14)));
  f.cyl(s, u - 0.052, y, v + 0.012, 0.018, 0.03, wc(P.copperDark), 7);
}

export function buildCargoQuay(lot: Lot): void {
  const { f, hu, hv, active, wc } = orientToWaterOrLong(lot, true);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const y = 0.008;
  pad(f, -hu + 0.014, -hv + 0.014, hu - 0.014, hv - 0.014, wc(APRON), 0, y);

  // Heavy concrete quay apron deck (+v faces water, inset clear of coping)
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.028, y, 0.04, wc(APRON_DECK), { top: wc(APRON) });
  // Crane rail tracks & yellow hazard edge stripe along quay front
  f.box(m, 0, y + 0.042, hv - 0.12, hu * 1.84, 0.008, 0.022, RAIL_STEEL);
  f.box(m, 0, y + 0.042, hv - 0.36, hu * 1.84, 0.008, 0.022, RAIL_STEEL);
  f.box(s, 0, y + 0.041, hv - 0.05, hu * 1.86, 0.004, 0.032, wc(CRANE_YELLOW));

  detail(f, () => {
    // Rubber quay fenders + cast-iron mooring bollards along seaward edge
    for (let k = -2; k <= 2; k++) {
      const pu = k * (hu * 0.38);
      f.box(s, pu, y - 0.01, hv - 0.022, 0.07, 0.06, 0.03, FENDER_BLACK);
      f.cyl(m, pu, y + 0.042, hv - 0.06, 0.018, 0.04, FENDER_BLACK, 6);
    }
    // Ready-to-load staging containers at rear
    const c1 = stratifiedPick(CONTAINER_COLORS, lot.tx, lot.ty, 11);
    const c2 = stratifiedPick(CONTAINER_COLORS, lot.tx + 1, lot.ty, 12);
    emitIsoContainer(f, -hu * 0.42, y + 0.04, -hv * 0.45, 0.24, 0.09, c1, wc);
    emitIsoContainer(f, hu * 0.35, y + 0.04, -hv * 0.45, 0.24, 0.09, c2, wc);
    const top = y + 0.04;
    containerTrim(f, -hu * 0.42, top, -hv * 0.45, 0.24, 0.09, wc(c1), true);
    containerTrim(f, hu * 0.35, top, -hv * 0.45, 0.24, 0.09, wc(c2), false);
    const c3 = stratifiedPick(CONTAINER_COLORS, lot.tx + 2, lot.ty, 13);
    emitIsoContainer(f, hu * 0.33, top + 0.068, -hv * 0.45, 0.24, 0.09, c3, wc);
    containerTrim(f, hu * 0.33, top + 0.068, -hv * 0.45, 0.24, 0.09, wc(c3), true);
    // harbour office with its door and window, forklift, loose cargo and a mobile crane jib on the apron
    const ou = hu * 0.78, ov = -hv + 0.15;
    f.box(s, ou, top, ov, 0.17, 0.09, 0.13, wc(PIER_WHITE));
    f.box(s, ou, top + 0.09, ov, 0.19, 0.012, 0.15, wc(CRANE_BLUE));
    f.face(s, ou, ov + 0.065, 0, 1, -0.064, -0.028, top, top + 0.062, wc(CRANE_BLUE), 0, 0.0025);
    f.face(s, ou, ov + 0.065, 0, 1, -0.008, 0.062, top + 0.032, top + 0.066, wc(GLASS_WATERFRONT), 0, 0.0025);
    quayForklift(f, -hu * 0.08, -hv * 0.32, top, 1, wc(CRANE_YELLOW));
    quayGoods(f, -hu * 0.64, hv * 0.02, top, wc);
    quayGoods(f, hu * 0.56, hv * 0.04, top, wc);
    quayGoods(f, hu * 0.02, -hv * 0.66, top, wc);
    // hazard kerb blocks along the coping and safety rail posts at the back
    for (let k = -7; k <= 7; k++) f.box(s, k * hu * 0.125, y + 0.045, hv - 0.05, hu * 0.05, 0.004, 0.028, k % 2 ? FENDER_BLACK : HAZARD);
    for (let k = -4; k <= 4; k++) f.box(m, k * hu * 0.21, top, -hv + 0.042, 0.009, 0.038, 0.009, wc(P.steelDark));
    f.box(m, 0, top + 0.036, -hv + 0.042, hu * 1.69, 0.006, 0.006, wc(P.steelDark));
    // pedestal cargo crane slewed over the quay edge
    const cu = -hu * 0.3, cv = hv - 0.24;
    f.cyl(m, cu, top, cv, 0.042, 0.05, wc(P.steelDark), 8, 0.034);
    f.box(s, cu, top + 0.05, cv, 0.09, 0.05, 0.075, wc(CRANE_ORANGE));
    f.box(s, cu - 0.02, top + 0.1, cv, 0.04, 0.032, 0.05, wc(GLASS_WATERFRONT), { top: wc(CRANE_ORANGE) });
    f.quad(m, [cu + 0.035, top + 0.07, cv - 0.008], [cu + 0.3, top + 0.22, cv - 0.008], [cu + 0.3, top + 0.24, cv - 0.008], [cu + 0.035, top + 0.1, cv - 0.008], wc(CRANE_ORANGE));
    f.quad(m, [cu + 0.035, top + 0.1, cv + 0.008], [cu + 0.3, top + 0.24, cv + 0.008], [cu + 0.3, top + 0.22, cv + 0.008], [cu + 0.035, top + 0.07, cv + 0.008], wc(CRANE_ORANGE));
    f.quad(m, [cu + 0.035, top + 0.1, cv - 0.008], [cu + 0.3, top + 0.24, cv - 0.008], [cu + 0.3, top + 0.24, cv + 0.008], [cu + 0.035, top + 0.1, cv + 0.008], wc(shade(CRANE_ORANGE, 1.12)));
    f.box(m, cu + 0.296, top + 0.12, cv, 0.005, 0.11, 0.005, wc(P.steelDark));
    f.box(s, cu + 0.296, top + 0.096, cv, 0.05, 0.026, 0.038, wc(CRATE_WOOD));
  });

  // High-mast port floodlight tower
  const lx = -hu + 0.12;
  const lz = -hv + 0.12;
  f.cyl(m, lx, y + 0.04, lz, 0.016, 0.36, wc(P.steelDark), 6);
  f.box(m, lx, y + 0.4, lz, 0.065, 0.02, 0.045, wc(P.steel));
  if (active) {
    f.box(e, lx, y + 0.386, lz + 0.015, 0.052, 0.014, 0.018, WARM_LIGHT, { e: 2.6 });
  }
}

export function buildGantryCrane(lot: Lot): void {
  const { f, hu, hv, active, wc } = orientToWaterOrLong(lot, true);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const y = 0.008;
  pad(f, -hu, -hv, hu, hv, wc(APRON), 0, y);

  // Crane rail plinths
  f.box(m, 0, y, hv - 0.12, hu * 1.85, 0.014, 0.036, RAIL_STEEL);
  f.box(m, 0, y, -hv + 0.16, hu * 1.85, 0.014, 0.036, RAIL_STEEL);

  const craneCol = wc(CRANE_ORANGE);
  const legU = 0.26;
  const legVFront = hv - 0.12;
  const legVBack = -hv + 0.16;
  const topY = y + 0.62;

  // Four portal legs + sill bogies
  for (const su of [-legU, legU]) {
    f.box(m, su, y + 0.014, legVFront, 0.05, 0.04, 0.06, wc(CRANE_YELLOW));
    f.box(m, su, y + 0.014, legVBack, 0.05, 0.04, 0.06, wc(CRANE_YELLOW));
    f.box(s, su, y + 0.054, legVFront, 0.042, topY - y - 0.054, 0.042, craneCol);
    f.box(s, su, y + 0.054, legVBack, 0.042, topY - y - 0.054, 0.042, craneCol);
    // Horizontal crossbeam tie
    f.box(m, su, y + 0.34, (legVFront + legVBack) * 0.5, 0.034, 0.034, legVFront - legVBack, craneCol);
  }
  // Upper portal frame + cantilevered seaward boom (+v overhanging water)
  f.box(s, 0, topY, legVFront, legU * 2 + 0.08, 0.055, 0.055, craneCol);
  f.box(s, 0, topY, legVBack, legU * 2 + 0.08, 0.055, 0.055, craneCol);
  f.box(s, 0, topY + 0.055, 0.18, 0.12, 0.052, 1.38, craneCol, { top: shade(craneCol, 1.1) });

  // A-frame apex mast & stay cables
  const apexY = topY + 0.24;
  for (const su of [-0.045, 0.045]) {
    f.box(m, su, topY + 0.107, 0.0, 0.022, 0.14, 0.032, craneCol);
  }
  f.box(m, 0, apexY, 0.0, 0.12, 0.026, 0.04, craneCol);
  detail(f, () => {
    // Machinery house at rear + operator cab under boom
    f.box(s, 0, topY + 0.107, -0.32, 0.14, 0.085, 0.18, wc(PIER_WHITE));
    f.box(s, 0.09, topY - 0.04, 0.12, 0.06, 0.048, 0.075, wc(GLASS_WATERFRONT));
    // Stay ties from apex to boom tips
    f.box(m, 0, topY + 0.14, 0.36, 0.016, 0.012, 0.68, RAIL_STEEL);
    f.box(m, 0, topY + 0.14, -0.24, 0.016, 0.012, 0.48, RAIL_STEEL);
  });

  if (active) {
    f.box(e, 0, apexY + 0.028, 0, 0.028, 0.024, 0.028, BEACON_RED, { e: 2.8 });
    f.box(e, 0, topY + 0.042, 0.84, 0.04, 0.014, 0.03, WARM_LIGHT, { e: 2.6 });
  }
}

export function buildRailTransferYard(lot: Lot): void {
  const base = orientToWaterOrLong(lot, false);
  let { f, hu, hv } = base;
  const { active, wc } = base;
  const rWorld = railWorldSides(lot.tiles, lot.tx, lot.ty, lot.w, lot.h);
  const rLoc = localSides(rWorld, f.rot);
  // Rotate 90deg when rail spurs connect along v (N/S) instead of u (E/W)
  if ((rLoc[0] || rLoc[2]) && !rLoc[1] && !rLoc[3]) {
    const o = orientedFrame(lot, (f.rot + 1) % 4);
    f = o.f;
    hu = o.hu;
    hv = o.hv;
  }
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const y = 0.008;
  pad(f, -hu, -hv, hu, hv, wc(APRON), 0, y);

  // Concrete intermodal yard pad
  f.rbox(s, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, y, 0.024, wc(APRON_DECK));
  // Dual parallel rail spurs running along U
  for (const rv of [-0.36, -0.1]) {
    f.box(s, 0, y + 0.024, rv, hu * 1.9, 0.01, 0.14, wc(rgb('#6b635a')));
    f.box(m, 0, y + 0.034, rv - 0.04, hu * 1.9, 0.008, 0.014, RAIL_STEEL);
    f.box(m, 0, y + 0.034, rv + 0.04, hu * 1.9, 0.008, 0.014, RAIL_STEEL);
  }

  // Wide-span Rail-Mounted Gantry (RMG) bridge straddling both tracks + container lane
  const gCol = wc(CRANE_BLUE);
  const spanV0 = -0.52;
  const spanV1 = 0.42;
  const legH = 0.36;
  for (const gu of [-0.42, 0.42]) {
    f.box(s, gu, y + 0.024, spanV0, 0.045, legH, 0.045, gCol);
    f.box(s, gu, y + 0.024, spanV1, 0.045, legH, 0.045, gCol);
    f.box(s, gu, y + 0.024 + legH, (spanV0 + spanV1) * 0.5, 0.06, 0.055, spanV1 - spanV0 + 0.16, gCol);
  }
  f.box(s, 0, y + 0.024 + legH + 0.055, (spanV0 + spanV1) * 0.5, 0.98, 0.045, 0.08, wc(CRANE_YELLOW));

  // Container stacks in staging lane
  for (let i = 0; i < 3; i++) {
    const cu = -0.45 + i * 0.42;
    const cA = stratifiedPick(CONTAINER_COLORS, lot.tx + i, lot.ty, 21);
    const cB = stratifiedPick(CONTAINER_COLORS, lot.tx + i, lot.ty + 1, 22);
    emitIsoContainer(f, cu, y + 0.024, 0.28, 0.3, 0.1, cA, wc);
    if ((lot.tx + i) % 2 === 0) emitIsoContainer(f, cu, y + 0.094, 0.28, 0.3, 0.1, cB, wc);
  }

  // Dispatch office cabin at corner
  f.box(s, hu - 0.22, y + 0.024, hv - 0.18, 0.28, 0.12, 0.18, wc(PIER_WHITE), { top: wc(CRANE_BLUE) });
  if (active) {
    f.box(e, hu - 0.22, y + 0.084, hv - 0.088, 0.18, 0.04, 0.008, WARM_LIGHT, { e: 2.45 });
    f.box(e, 0, y + 0.024 + legH + 0.105, (spanV0 + spanV1) * 0.5, 0.032, 0.024, 0.032, BEACON_RED, { e: 2.65 });
  }
}

export function buildContainerYard(lot: Lot): void {
  const { f, hu, hv, active, wc } = orientToWaterOrLong(lot, false);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const y = 0.008;
  pad(f, -hu, -hv, hu, hv, wc(APRON), 0, y);

  f.rbox(s, -hu + 0.04, -hv + 0.04, hu - 0.04, hv - 0.04, y, 0.018, wc(APRON_DECK));
  // Stratified 2-to-3-high ISO shipping container stacks (near-LOD only; farOnly draws silhouette block)
  detail(f, () => {
    for (let row = 0; row < 2; row++) {
      const cv = row === 0 ? -0.18 : 0.16;
      for (let col = 0; col < 3; col++) {
        const cu = -hu * 0.6 + col * (hu * 0.6);
        const tiers = 1 + ((lot.tx + lot.ty + row * 3 + col) % 3);
        for (let t = 0; t < tiers; t++) {
          const colRGB = stratifiedPick(CONTAINER_COLORS, lot.tx + col, lot.ty + row + t, 31 + t);
          emitIsoContainer(f, cu, y + 0.018 + t * 0.07, cv, 0.34, 0.12, colRGB, wc);
          containerTrim(f, cu, y + 0.018 + t * 0.07, cv, 0.34, 0.12, wc(colRGB), false); // door ends only: many boxes
        }
      }
    }
    // painted stacking bays, reach stacker in the front aisle, gate hut with barrier and a boundary fence
    const top = y + 0.018;
    for (let k = -4; k <= 4; k++) f.flat(s, k * hu * 0.21 - 0.004, hv - 0.2, k * hu * 0.21 + 0.004, hv - 0.09, top + 0.0025, wc(HAZARD));
    const ru = -hu * 0.34, rv = hv - 0.14;
    f.box(s, ru, top + 0.012, rv, 0.13, 0.038, 0.062, wc(CRANE_ORANGE));
    f.box(s, ru - 0.035, top + 0.05, rv, 0.045, 0.04, 0.048, wc(GLASS_WATERFRONT), { top: wc(CRANE_ORANGE) });
    for (const k of [-0.045, 0.045]) f.box(s, ru + k, top, rv, 0.034, 0.03, 0.078, FENDER_BLACK);
    f.quad(m, [ru - 0.05, top + 0.09, rv + 0.012], [ru + 0.11, top + 0.15, rv + 0.012], [ru + 0.11, top + 0.172, rv + 0.012], [ru - 0.05, top + 0.112, rv + 0.012], wc(CRANE_ORANGE));
    f.quad(m, [ru - 0.05, top + 0.112, rv - 0.012], [ru + 0.11, top + 0.172, rv - 0.012], [ru + 0.11, top + 0.172, rv + 0.012], [ru - 0.05, top + 0.112, rv + 0.012], wc(shade(CRANE_ORANGE, 1.12)));
    f.box(m, ru + 0.112, top + 0.13, rv, 0.018, 0.024, 0.085, wc(P.steelDark));
    const gu = hu * 0.72, gv = hv - 0.14;
    f.box(s, gu, top, gv, 0.11, 0.085, 0.09, wc(PIER_WHITE));
    f.box(s, gu, top + 0.085, gv, 0.13, 0.012, 0.11, wc(CRANE_BLUE));
    f.face(s, gu, gv + 0.045, 0, 1, -0.035, 0.035, top + 0.032, top + 0.064, wc(GLASS_WATERFRONT), 0, 0.0025);
    for (let i = 0; i < 6; i++) f.box(m, gu - 0.1 - i * 0.036, top + 0.036, gv + 0.02, 0.036, 0.009, 0.009, i % 2 ? FENDER_BLACK : HAZARD);
    f.box(m, gu - 0.078, top, gv + 0.02, 0.016, 0.046, 0.016, wc(P.steelDark));
    quayForklift(f, hu * 0.3, hv - 0.11, top, -1, wc(CRANE_YELLOW));
    quayGoods(f, hu * 0.04, -hv + 0.11, top, wc);
    for (let k = -4; k <= 4; k++) f.box(m, k * hu * 0.23, top, -hv + 0.052, 0.008, 0.046, 0.008, wc(P.steelDark));
    f.box(m, 0, top + 0.04, -hv + 0.052, hu * 1.85, 0.005, 0.005, wc(P.steelDark));
    f.box(m, 0, top + 0.022, -hv + 0.052, hu * 1.85, 0.005, 0.005, wc(P.steelDark));
  });
  farOnly(f, () => {
    f.box(s, 0, y + 0.018, 0, hu * 1.5, 0.12, hv * 1.3, wc(CRANE_BLUE));
  });
  // Floodlight mast
  f.cyl(m, -hu + 0.1, y + 0.018, -hv + 0.1, 0.014, 0.28, wc(P.steelDark), 6);
  if (active) {
    f.box(e, -hu + 0.1, y + 0.298, -hv + 0.1, 0.042, 0.018, 0.042, WARM_LIGHT, { e: 2.55 });
  }
}

export function buildCruisePier(lot: Lot): void {
  const { f, hu, hv, active, wc } = orientToWaterOrLong(lot, true);
  const s = f.b.s;
  const m = f.b.m;
  const e = f.b.e;
  const y = 0.008;
  pad(f, -hu + 0.014, -hv + 0.014, hu - 0.014, hv - 0.014, wc(rgb('#d6d0c4')), 0, y);

  // Promenade pier deck + sea fenders (inset clear of coping)
  f.rbox(s, -hu + 0.03, -hv + 0.03, hu - 0.03, hv - 0.028, y, 0.036, wc(rgb('#e2ddd2')));
  // Sleek glazed passenger concourse with wave roof
  f.box(s, 0, y + 0.036, -0.08, hu * 1.56, 0.13, 0.38, wc(PIER_WHITE), { top: wc(rgb('#cbd5e1')) });
  f.box(s, 0, y + 0.042, 0.112, hu * 1.44, 0.095, 0.012, wc(GLASS_WATERFRONT));
  // Curved sculptural blue terminal canopy
  f.box(s, 0, y + 0.168, -0.04, hu * 1.68, 0.028, 0.46, wc(rgb('#0284c7')), { top: wc(rgb('#38bdf8')) });

  // Covered boarding gangway bridges extending toward water edge (+v)
  for (const gu of [-hu * 0.42, hu * 0.42]) {
    f.box(s, gu, y + 0.075, 0.24, 0.1, 0.06, 0.24, wc(PIER_WHITE), { top: wc(rgb('#93c5fd')) });
  }

  detail(f, () => {
    for (const pu of [-hu * 0.65, 0, hu * 0.65]) {
      f.box(s, pu, y + 0.036, -hv + 0.09, 0.08, 0.028, 0.08, wc(P.concrete[0]));
      f.cyl(s, pu, y + 0.064, -hv + 0.09, 0.042, 0.065, wc(P.hedge), 6);
    }
    for (const bu of [-hu * 0.6, -hu * 0.2, hu * 0.2, hu * 0.6]) {
      f.cyl(m, bu, y + 0.036, hv - 0.05, 0.015, 0.036, FENDER_BLACK, 6);
    }
  });

  if (active) {
    f.box(e, 0, y + 0.046, 0.118, hu * 1.38, 0.072, 0.008, WARM_LIGHT, { e: 2.42 });
    for (const lu of [-hu * 0.72, hu * 0.72]) {
      f.cyl(m, lu, y + 0.036, hv - 0.1, 0.01, 0.14, P.steelDark, 6);
      f.box(e, lu, y + 0.176, hv - 0.1, 0.028, 0.028, 0.028, WARM_LIGHT, { e: 2.55 });
    }
  }
}

export const SEAPORT_BUILDERS: Record<SeaportStructureType, (lot: Lot) => void> = {
  cargo_quay: keepColours(buildCargoQuay),
  gantry_crane: keepColours(buildGantryCrane),
  rail_transfer_yard: keepColours(buildRailTransferYard),
  container_yard: keepColours(buildContainerYard),
  cruise_pier: keepColours(buildCruisePier),
};
