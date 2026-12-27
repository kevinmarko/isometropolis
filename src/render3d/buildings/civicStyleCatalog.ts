/**
 * Civic & Transit Architectural Style Catalog (30 distinct 3D building styles).
 *
 * Adds rich multi-era architectural variety for the 5 everyday civic/transit anchors:
 *   - Schools (6 styles): Georgian Brick Academy, Victorian Slate Grammar, Mid-Century Courtyard,
 *     Nordic Timber Pavilion, Mediterranean Cloister, Japanese Timber & Courtyard Academy
 *   - Hospitals (6 styles): Beaux-Arts Pavilion, Art Deco Medical Center, Alpine Sun-Terrace Sanatorium,
 *     Glass Atrium Medical Tower, Collegiate Brick Infirmary, Nordic Biophilic Healing Pavilion
 *   - Fire Stations (6 styles): Romanesque Brick Engine House, Art Deco Terracotta Fire Hall,
 *     Mid-Century Cantilevered Firehouse, Alpine Timber & Stone Brigade, Glass-Bay Civic Fire Station,
 *     Dutch Step-Gable Brick Firehouse
 *   - Police Stations (6 styles): Beaux-Arts Precinct House, Edwardian Brick Constabulary,
 *     Art Deco Limestone HQ, Modernist Brise-Soleil Precinct, Nordic Brick & Timber Station,
 *     Mediterranean Archway Constabulary
 *   - Train Stations (6 styles): Victorian Barrel-Vault Station, Beaux-Arts Union Depot,
 *     Art Deco Streamline Terminal, Alpine Timber Chalet Depot, Contemporary Glass-Canopy Hub,
 *     Mid-Century Folded-Plate Terminal
 *
 * All builders obey the renderer invariants:
 *   - Merged vertex-color batches only (f.b.s / f.b.g / f.b.m / f.b.e), zero per-building meshes.
 *   - Strict lot bounds [-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02], clean across 1x1..4x4.
 *   - Zero coplanar face overlaps (distinct Y stacking >= 0.003, proud facade reliefs, clutter: false).
 *   - Strict dark-lot zero-emissive (activeLit = boarded ? 0 : lot.lit; never emit e > 0 when 0).
 *   - Daytime glass stays sleek reflective f.b.g via dayGlassTint(..., on, 0.14);
 *     emissive bands: 0.15..0.22 cool civic/office glazing, 0.34..0.68 warm interiors,
 *     2.65..2.90 steady lamps/clocks/marquees/sconces (never 0.90..2.0 on building windows).
 *   - Dark materials lifted >= #464e58 with crisp light trim contrast.
 *   - Unified 2D stratified lattice slot allocation across both base AD6 and catalog styles.
 *   - Reserved random salt band: 561–579.
 */
import type { DistrictArchTheme, StructureType } from '../../types.ts';
import { hasAdjacentElevatedRoad } from '../../sim/stationAlignment.ts';
import { rgb, shade, type RGB } from '../geoKit.ts';
import { archFace } from './heroKit.ts';
import { emitElevatedSkybridgeStubs, emitLotRailSegment } from './industrial.ts';
import {
  blueLamps, chimneyPot, emblemSign, fireBell, hoop, hoseCoil, hoseReel, ringBand, roofLantern, sandpit, signBoard,
  skylight, stretcher, swingSet, wallEmblem,
} from './civicKit.ts';
import {
  BEACON,
  FLOOR_H,
  MARGIN,
  P,
  beacon,
  bench,
  car,
  clockFace,
  cornice,
  detail,
  domeOnDrum,
  flagPole,
  fountain,
  groundPlaza,
  hash01,
  hvac,
  lampPost,
  lawn,
  mansard,
  pad,
  parapet,
  pitchedRoof,
  plinth,
  portico,
  weatherCol,
  windowedBlock,
  type Lot,
} from './kit.ts';
import { dayGlassTint, WARM_LIT, COOL_LIT } from './world/shared.ts';
import type { LotBuilder } from './registry.ts';
import { isNightlifeVenue } from '../../sim/nightlife.ts';
import { CIVIC_SERVICES_CATALOG } from './catalog/civicServices.ts';
import { CIVIC_SERVICES2_CATALOG } from './catalog/civicServices2.ts';
import { CIVIC_CULTURE_TRANSIT_CATALOG } from './catalog/civicCultureTransit.ts';
import { CIVIC_CULTURE_TRANSIT2_CATALOG } from './catalog/civicCultureTransit2.ts';
import { mottled } from './catalog/mottleWindows.ts';
import { CIVIC_LEARNING2_CATALOG } from './catalog/civicLearning2.ts';
import { CIVIC_TOWN2_CATALOG } from './catalog/civicTown2.ts';
import { NIGHT_VENUES2_CATALOG } from './catalog/nightVenues2.ts';
import { PRIDE_VENUES_CATALOG } from './catalog/prideVenues.ts';
import { registerCivicStyleCatalog } from './catalogRegistry.ts';

export interface CivicStyleEntry {
  id: string;
  label: string;
  style: string;
  fn: LotBuilder;
  structure: StructureType;
  minEra: number;
  maxEra?: number;
}

export const ROAD_YELLOW = rgb('#d8ac2e');
export const CHALK = rgb('#ece8da');
export const FIRE_RED = rgb('#c2362a');
export const PATROL_BLUE = rgb('#27487f');
export const AMBULANCE_RED = rgb('#d23834');
export const GLASS_COOL = rgb('#5b7e96');
export const GLASS_TEAL = rgb('#4a838e');
const ZINC_ROOF = rgb('#6d8a90');
const SLATE_LIFT = rgb('#5f6d82');
const MEMBRANE_DARK = rgb('#77716a');
const SOLAR_BLUE = rgb('#465e7a');
const CEDAR = rgb('#b87c4b');
const OCHRE_STUCCO = rgb('#dfc28c');
const CREAM_TERRA = rgb('#e5d7be');
const BUFF_LIME = rgb('#d7c8a8');
const BRONZE = rgb('#826849');
const COBALT = rgb('#2f598f');
const AQUA_PANEL = rgb('#589ea6');
const TURF_ROOF = rgb('#789d4c');
export const DARK_IRON = rgb('#484f58');
export const DOOR_DARK = rgb('#4b545e');
export const WARM_GLOW = rgb('#ffd98a');
export const SIGNAL_GREEN = rgb('#64e888');
const LUGGAGE_TAN = rgb('#b87844');
const LUGGAGE_NAVY = rgb('#3a5c88');

export interface CCtx {
  lot: Lot;
  f: Lot['f'];
  s: Lot['f']['b']['s'];
  e: Lot['f']['b']['e'];
  g: Lot['f']['b']['g'];
  m: Lot['f']['b']['m'];
  hu: number;
  hv: number;
  boarded: boolean;
  activeLit: number;
  on: boolean;
  wc: (c: RGB) => RGB;
  seed: number;
}

export function mkC(lot: Lot, prime: number): CCtx {
  const boarded = lot.abandoned || lot.damaged || lot.scorched;
  const activeLit = boarded ? 0 : lot.lit;
  return {
    lot,
    f: lot.f,
    s: lot.f.b.s,
    e: lot.f.b.e,
    g: lot.f.b.g,
    m: lot.f.b.m,
    hu: lot.hu,
    hv: lot.hv,
    boarded,
    activeLit,
    on: activeLit > 0,
    wc: (c: RGB) => weatherCol(lot, c),
    seed: lot.tx * prime + lot.ty * 37,
  };
}

// ============================================================================
// SHARED ARCHITECTURAL & LIVED-IN YARD HELPERS
// ============================================================================

/**
 * Articulated 5th-facade flat roof: crisp perimeter parapet + recessed dark membrane
 * stacked cleanly above windowedBlock's roof plane (zero coplanar overlap).
 */
export function recessedRoofMembrane(
  c: CCtx,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  roofY: number,
  parapetH: number,
  parapetTh: number,
  parapetCol: RGB,
  membraneCol: RGB = MEMBRANE_DARK
): void {
  const { f, s, wc } = c;
  parapet(f, u0, v0, u1, v1, roofY, parapetH, parapetTh, parapetCol);
  const inU0 = u0 + parapetTh + 0.003;
  const inU1 = u1 - parapetTh - 0.003;
  const inV0 = v0 + parapetTh + 0.003;
  const inV1 = v1 - parapetTh - 0.003;
  if (inU1 > inU0 + 0.02 && inV1 > inV0 + 0.02) {
    f.flat(s, inU0, inV0, inU1, inV1, roofY + 0.0032, wc(membraneCol));
  }
}

/** Mechanical penthouse / elevator bulkhead with coping cap and proud louver grill. */
export function roofPenthouse(
  c: CCtx,
  u: number,
  v: number,
  baseY: number,
  su: number,
  sv: number,
  h: number,
  wallCol: RGB,
  capCol: RGB
): void {
  const { f, s, m, wc } = c;
  f.box(s, u, baseY, v, su, h, sv, wallCol);
  f.box(s, u, baseY + h, v, su + 0.012, 0.008, sv + 0.012, capCol);
  detail(f, () => {
    f.box(m, u, baseY + h * 0.28, v + sv * 0.5 + 0.003, su * 0.56, h * 0.44, 0.005, wc(DARK_IRON));
  });
}

/** Traditional masonry chimney with projecting stone cap and twin clay pots. */
export function roofChimney(c: CCtx, u: number, v: number, baseY: number, w: number, h: number, brickCol: RGB, capCol: RGB): void {
  const { f, s, wc } = c;
  f.box(s, u, baseY, v, w, h, w, brickCol);
  f.box(s, u, baseY + h, v, w + 0.01, 0.01, w + 0.01, capCol);
  detail(f, () => {
    const potR = Math.max(0.004, w * 0.16);
    const off = w * 0.22;
    f.cyl(s, u - off, baseY + h + 0.01, v, potR, 0.016, wc(P.terracotta), 6, potR * 0.85);
    f.cyl(s, u + off, baseY + h + 0.01, v, potR, 0.016, wc(P.terracotta), 6, potR * 0.85);
  });
}

/** Framed rooftop skylight monitor with dayGlassTint glazing. */
export function roofSkylight(
  c: CCtx,
  u: number,
  v: number,
  baseY: number,
  su: number,
  sv: number,
  h: number,
  frameCol: RGB,
  glassBase: RGB,
  litTint: RGB,
  emisWhenOn: number
): void {
  const { f, s, g, on } = c;
  const curbH = Math.max(0.012, h * 0.45);
  f.box(s, u, baseY, v, su, curbH, sv, frameCol);
  const gl = dayGlassTint(glassBase, litTint, on, 0.14);
  f.box(g, u, baseY + curbH, v, Math.max(0.016, su - 0.014), h - curbH, Math.max(0.016, sv - 0.014), gl, { e: on ? emisWhenOn : 0 });
  detail(f, () => {
    // Crisp transverse skylight mullion bars
    const ribs = Math.max(2, Math.round(su / 0.065));
    for (let i = 1; i < ribs; i++) {
      const ru = u - su * 0.5 + (su * i) / ribs;
      f.box(s, ru, baseY + h + 0.001, v, 0.005, 0.004, Math.max(0.016, sv - 0.01), frameCol);
    }
  });
}

/** Historic pitched-roof ridge louver ventilator. */
export function roofVentilator(c: CCtx, u: number, v: number, baseY: number, bodyCol: RGB, capCol: RGB): void {
  detail(c.f, () => {
    c.f.box(c.s, u, baseY, v, 0.042, 0.032, 0.042, bodyCol);
    c.f.cyl(c.s, u, baseY + 0.032, v, 0.034, 0.026, capCol, 4, 0.004);
  });
}

/** Alternating stone corner quoins on historic facades (near-only detail, clears plinth & cornice). */
export function cornerQuoins(
  c: CCtx,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  yBottom: number,
  yTop: number,
  col: RGB,
  skipYMin = -1,
  skipYMax = -1
): void {
  if (yTop - yBottom < 0.05) return;
  detail(c.f, () => {
    const qH = 0.022;
    const step = 0.038;
    const corners: Array<[number, number]> = [
      [u0, v0],
      [u1, v0],
      [u0, v1],
      [u1, v1],
    ];
    for (let y = yBottom; y + qH <= yTop; y += step) {
      if (skipYMin >= 0 && y + qH > skipYMin - 0.004 && y < skipYMax + 0.004) continue;
      for (const [cu, cv] of corners) {
        const su = cu === u0 ? -1 : 1;
        const sv = cv === v0 ? -1 : 1;
        const pu0 = su < 0 ? cu - 0.007 : cu - 0.012;
        const pu1 = su < 0 ? cu + 0.012 : cu + 0.007;
        const pv0 = sv < 0 ? cv - 0.007 : cv - 0.012;
        const pv1 = sv < 0 ? cv + 0.012 : cv + 0.007;
        c.f.rbox(c.s, pu0, pv0, pu1, pv1, y, qH, col);
      }
    }
  });
}

/** Two-riser stone entry stairs projecting proud of vWall (+v). */
export function frontSteps(c: CCtx, u0: number, u1: number, vWall: number, depth: number, baseY: number, col: RGB): void {
  const { f, s } = c;
  f.rbox(s, u0 - 0.012, vWall + 0.002, u1 + 0.012, vWall + depth, baseY + 0.002, 0.012, shade(col, 0.92));
  f.rbox(s, u0 - 0.004, vWall + 0.002, u1 + 0.004, vWall + depth * 0.56, baseY + 0.014, 0.012, col);
}

/** Compact brushed-steel civic bicycle rack (near-only detail). */
export function bikeRack(c: CCtx, u: number, v: number, baseY: number): void {
  detail(c.f, () => {
    const { f, m, wc } = c;
    f.box(m, u, baseY + 0.002, v, 0.068, 0.004, 0.022, wc(DARK_IRON));
    for (const du of [-0.022, 0, 0.022]) {
      f.box(m, u + du, baseY + 0.006, v - 0.007, 0.004, 0.018, 0.004, P.steel);
      f.box(m, u + du, baseY + 0.006, v + 0.007, 0.004, 0.018, 0.004, P.steel);
      f.box(m, u + du, baseY + 0.024, v, 0.004, 0.004, 0.018, P.steel);
    }
  });
}

/** Sculpted architectural stone/timber planter box with green shrub (near-only detail). */
export function planterBox(c: CCtx, u: number, v: number, baseY: number, su: number, sv: number, boxCol: RGB): void {
  detail(c.f, () => {
    const { f, s, wc } = c;
    f.box(s, u, baseY + 0.002, v, su, 0.02, sv, boxCol, { top: shade(boxCol, 1.06) });
    const r = Math.min(su, sv) * 0.36;
    f.dome(s, u, baseY + 0.022, v, r, wc(P.hedge), 6, 3, 1.15);
  });
}

/** Classic street-curb fire hydrant (near-only detail). */
export function fireHydrant(c: CCtx, u: number, v: number, baseY: number): void {
  detail(c.f, () => {
    const { f, s, m } = c;
    f.cyl(s, u, baseY + 0.002, v, 0.009, 0.026, FIRE_RED, 6);
    f.cyl(m, u, baseY + 0.028, v, 0.011, 0.006, P.steel, 6, 0.004);
    f.box(m, u, baseY + 0.018, v, 0.024, 0.005, 0.006, P.steel);
  });
}

/** Row of crisp architectural security bollards (near-only detail). */
export function securityBollards(c: CCtx, u0: number, u1: number, v: number, baseY: number, count: number, col: RGB): void {
  if (count < 2 || u1 <= u0 + 0.05) return;
  detail(c.f, () => {
    for (let i = 0; i < count; i++) {
      const bu = u0 + ((u1 - u0) * i) / (count - 1);
      c.f.cyl(c.m, bu, baseY + 0.002, v, 0.005, 0.026, col, 6);
      c.f.cyl(c.s, bu, baseY + 0.028, v, 0.0055, 0.004, P.white, 6);
    }
  });
}

/** Flanking architectural wall sconces above/beside fire apparatus bays (steady e = 2.80 when lit). */
export function baySconces(c: CCtx, bays: readonly number[], bayHW: number, vWall: number, ySconce: number): void {
  detail(c.f, () => {
    const { f, s, m, e, on, wc } = c;
    const pts = [bays[0] - bayHW - 0.016, (bays[0] + bays[bays.length - 1]) * 0.5, bays[bays.length - 1] + bayHW + 0.016];
    for (const su of pts) {
      f.box(m, su, ySconce - 0.004, vWall + 0.018, 0.012, 0.008, 0.012, wc(DARK_IRON));
      if (on) {
        f.box(e, su, ySconce + 0.004, vWall + 0.019, 0.012, 0.016, 0.012, BEACON, { e: 2.8 });
      } else {
        f.box(s, su, ySconce + 0.004, vWall + 0.019, 0.012, 0.016, 0.012, wc(rgb('#785050')));
      }
    }
  });
}

/** Crisp 3D red cross emblem mounted on a wall plane (normal = +v). */
export function redCrossBadge(c: CCtx, u: number, vWall: number, yMid: number, size: number): void {
  const r = size * 0.5;
  const arm = size * 0.17;
  const backW = size * 0.62;
  // White backing plate clears windowedBlock's 0.012 string course; red cross proud of backing plate (zero coplanar overlap)
  c.f.rbox(c.s, u - backW, vWall + 0.013, u + backW, vWall + 0.020, yMid - backW, backW * 2, c.wc(P.white));
  c.f.rbox(c.s, u - arm, vWall + 0.020, u + arm, vWall + 0.026, yMid - r, size, AMBULANCE_RED);
  c.f.rbox(c.s, u - r, vWall + 0.020, u - arm - 0.001, vWall + 0.026, yMid - arm, arm * 2, AMBULANCE_RED);
  c.f.rbox(c.s, u + arm + 0.001, vWall + 0.020, u + r, vWall + 0.026, yMid - arm, arm * 2, AMBULANCE_RED);
}

/** Emergency ambulance / hospital drop-off lane & parked ambulance prop. */
export function hospitalEmergencyYard(c: CCtx, laneV0: number, laneV1: number, baseY: number): void {
  const { f, s, hu, on, boarded, wc } = c;
  const laneU0 = -hu + 0.08;
  const laneU1 = hu - 0.08;
  const yLane = baseY + 0.003;
  f.flat(s, laneU0, laneV0, laneU1, laneV1, yLane, wc(P.asphalt));
  // Crisp yellow emergency lane edge lines (stacked +0.002 above asphalt)
  f.flat(s, laneU0 + 0.01, laneV0 + 0.008, laneU1 - 0.01, laneV0 + 0.018, yLane + 0.002, ROAD_YELLOW);
  f.flat(s, laneU0 + 0.01, laneV1 - 0.018, laneU1 - 0.01, laneV1 - 0.008, yLane + 0.002, ROAD_YELLOW);
  detail(f, () => {
    // Zebra crossing from the doors, an emergency sign and a waiting stretcher
    if (laneV1 - laneV0 > 0.16) {
      for (let i = 0; i < 4; i++) f.flat(s, -0.085 + i * 0.034, laneV0 + 0.03, -0.067 + i * 0.034, laneV0 + 0.1, yLane + 0.002, CHALK);
    }
    if (boarded) return;
    emblemSign(f, -hu + 0.11, laneV0 + 0.022, yLane, 'medical', 0.022);
    stretcher(f, -hu + 0.24, laneV0 + 0.04, yLane);
  });
  if (!boarded) {
    // Parked white ambulance with red stripe, windshield & blue/red roof bar
    const au = Math.min(hu - 0.16, 0.14);
    const av = (laneV0 + laneV1) * 0.5;
    detail(f, () => {
      f.box(s, au, yLane + 0.004, av, 0.088, 0.036, 0.04, wc(P.white));
      f.box(s, au - 0.036, yLane + 0.004, av, 0.026, 0.026, 0.038, wc(P.white));
      f.box(c.g, au - 0.047, yLane + 0.016, av, 0.005, 0.012, 0.032, GLASS_COOL);
      f.box(s, au + 0.006, yLane + 0.019, av, 0.068, 0.007, 0.042, AMBULANCE_RED);
      if (on) {
        f.box(c.e, au - 0.028, yLane + 0.04, av - 0.008, 0.012, 0.008, 0.012, AMBULANCE_RED, { e: 2.75 });
        f.box(c.e, au - 0.028, yLane + 0.04, av + 0.008, 0.012, 0.008, 0.012, rgb('#5ca2ff'), { e: 2.75 });
      }
    });
  }
}

/** Fire engine parked on the concrete apron + yellow keep-clear stripes + hydrant. */
export function fireStationYard(c: CCtx, bays: readonly number[], bayHW: number, vFront: number): void {
  const { f, s, m, hu, hv, boarded, on, wc } = c;
  const aU = Math.max(-hu + 0.04, bays[0] - bayHW - 0.02);
  const bU = Math.min(hu - 0.04, bays[bays.length - 1] + bayHW + 0.02);
  const yApron = 0.013; // above the plaza deck (0.011), or the apron is hidden under it
  if (hv - 0.028 > vFront + 0.025) {
    f.flat(s, aU, vFront + 0.018, bU, hv - 0.026, yApron, wc(P.concrete[1]));
    // Yellow keep-clear dashes along street curb
    const nDash = Math.max(4, Math.round((bU - aU) / 0.07));
    const step = (bU - aU) / nDash;
    for (let i = 0; i < nDash; i += 2) {
      f.flat(s, aU + i * step, hv - 0.046, aU + (i + 1) * step, hv - 0.029, yApron + 0.002, ROAD_YELLOW);
    }
    if (!boarded) {
      detail(f, () => {
        // Bay guide lines
        for (const gu of bays) {
          for (const side of [-1, 1]) {
            const lu = gu + side * (bayHW + 0.004);
            f.flat(s, lu - 0.003, vFront + 0.022, lu + 0.003, hv - 0.052, yApron + 0.002, ROAD_YELLOW);
          }
        }
        // Fire engine parked on bay 0 with ladder rack, cab glass & steady roof beacon
        const eu = bays[0];
        const ev = Math.min(hv - 0.078, vFront + 0.076);
        f.box(s, eu, yApron + 0.003, ev, 0.044, 0.038, 0.088, FIRE_RED);
        f.box(m, eu, yApron + 0.041, ev - 0.008, 0.02, 0.008, 0.068, P.steel);
        f.box(s, eu, yApron + 0.028, ev + 0.036, 0.042, 0.014, 0.016, wc(P.white));
        f.box(c.g, eu, yApron + 0.026, ev + 0.045, 0.034, 0.012, 0.004, GLASS_COOL);
        if (on) {
          f.box(c.e, eu, yApron + 0.041, ev + 0.032, 0.026, 0.007, 0.008, BEACON, { e: 2.8 });
        }
      });
      detail(f, () => {
        // Turnout bell by the doors, a hose reel on the second bay and the brigade's sign on the forecourt
        const last = bays.length - 1;
        const midU = last > 0 ? (bays[0] + bays[1]) / 2 : bays[0] + bayHW + 0.02;
        fireBell(f, midU, vFront + 0.036, yApron);
        if (last > 0 && hv - vFront > 0.1) {
          hoseReel(f, bays[last] - 0.02, vFront + 0.052, yApron);
          hoseCoil(f, bays[last] + 0.032, vFront + 0.064, yApron, 0.02);
        }
        if (hv - vFront > 0.13) emblemSign(f, midU, hv - 0.072, yApron, 'fire', 0.022);
      });
      // Street-side fire hydrant near apron edge
      const hydU = bU + 0.028 <= hu - 0.04 ? bU + 0.024 : Math.max(-hu + 0.045, aU - 0.024);
      fireHydrant(c, hydU, hv - 0.046, 0.008);
    }
  }
}

/** Police patrol bays with white stall lines, bollards & parked black-and-white cruisers. */
export function policePatrolYard(c: CCtx, vFront: number, plazaY: number): void {
  const { f, s, hu, hv, boarded, on, wc } = c;
  if (hv - 0.035 <= vFront + 0.06) return;
  const yBay = plazaY + 0.003;
  f.flat(s, -hu + 0.06, vFront + 0.025, hu - 0.06, hv - 0.032, yBay, wc(P.asphalt));
  const bayN = Math.max(2, Math.min(4, Math.round((hu * 2 - 0.16) / 0.22)));
  const span = hu * 2 - 0.16;
  detail(f, () => {
    for (let i = 0; i <= bayN; i++) {
      const lu = -hu + 0.08 + (span * i) / bayN;
      f.flat(s, lu - 0.003, vFront + 0.032, lu + 0.003, hv - 0.04, yBay + 0.002, CHALK);
    }
    if (!boarded) {
      const cu = -hu + 0.08 + span / (bayN * 2);
      const cv = (vFront + 0.032 + hv - 0.04) * 0.5;
      car(f, cu, cv, false, PATROL_BLUE, yBay + 0.003);
      if (on) {
        f.box(c.e, cu - 0.006, yBay + 0.036, cv, 0.01, 0.007, 0.008, rgb('#6aa8ff'), { e: 2.75 });
        f.box(c.e, cu + 0.006, yBay + 0.036, cv, 0.01, 0.007, 0.008, AMBULANCE_RED, { e: 2.75 });
      }
      if (bayN >= 3) {
        const cu2 = hu - 0.08 - span / (bayN * 2);
        car(f, cu2, cv, false, wc(P.white), yBay + 0.003);
        emblemSign(f, -hu + 0.08 + (span * 1.5) / bayN, hv - 0.068, yBay + 0.002, 'police', 0.022);
        for (let i = 0; i < 2; i++) f.cyl(s, -hu + 0.08 + (span * (2.3 + i * 0.4)) / bayN, yBay + 0.004, hv - 0.085, 0.009, 0.026, rgb('#e8702a'), 5, 0.001);
      }
    }
  });
}

/** School playground court with painted boundary lines, center line, hopscotch grid & basketball hoop. */
export function schoolCourtYard(c: CCtx, u0: number, v0: number, u1: number, v1: number, baseY: number, courtCol: RGB): void {
  const { f, s, wc } = c;
  if (u1 - u0 < 0.18 || v1 - v0 < 0.12) return;
  const yC = baseY + 0.003;
  f.flat(s, u0, v0, u1, v1, yC, wc(courtCol));
  const lw = 0.006;
  const yL = yC + 0.002;
  f.flat(s, u0 + 0.015, v0 + 0.015, u1 - 0.015, v0 + 0.015 + lw, yL, CHALK);
  f.flat(s, u0 + 0.015, v1 - 0.015 - lw, u1 - 0.015, v1 - 0.015, yL, CHALK);
  f.flat(s, u0 + 0.015, v0 + 0.015 + lw + 0.001, u0 + 0.015 + lw, v1 - 0.015 - lw - 0.001, yL, CHALK);
  f.flat(s, u1 - 0.015 - lw, v0 + 0.015 + lw + 0.001, u1 - 0.015, v1 - 0.015 - lw - 0.001, yL, CHALK);
  detail(f, () => {
    // Center court dividing line (strictly between outer chalk lines)
    const midU = (u0 + u1) * 0.5;
    if (v1 - v0 > 0.14) {
      f.flat(s, midU - 0.0025, v0 + 0.025, midU + 0.0025, v1 - 0.025, yL, CHALK);
    }
    // Hopscotch chalk squares on left court corner
    if (u1 - u0 > 0.28 && v1 - v0 > 0.16) {
      const hu0 = u0 + 0.036;
      const hv0 = (v0 + v1) * 0.5 - 0.02;
      for (let k = 0; k < 3; k++) {
        const su = hu0 + k * 0.024;
        f.flat(s, su, hv0, su + 0.016, hv0 + 0.016, yL, ROAD_YELLOW);
      }
    }
  });
  hoop(f, (u0 + u1) * 0.5, v0 + 0.022, yC, 1);
  if (!c.boarded && u1 - u0 >= 0.44 && v1 - v0 >= 0.17) {
    swingSet(f, u1 - 0.082, v0 + 0.052, yC + 0.001);
    sandpit(f, u1 - 0.07, v1 - 0.05, yC + 0.001, 0.08, 0.058);
  }
}

/** Clean rooftop helipad stacked cleanly above a flat roof (zero coplanar overlap). */
export function rooftopHelipad(c: CCtx, u: number, v: number, roofY: number, r: number): void {
  const { f, s, wc } = c;
  f.cyl(s, u, roofY + 0.004, v, r, 0.01, wc(P.asphalt), 16);
  f.cyl(s, u, roofY + 0.014, v, r * 0.84, 0.003, ROAD_YELLOW, 16);
  f.cyl(s, u, roofY + 0.017, v, r * 0.72, 0.003, wc(P.asphalt), 16);
  const hs = r * 0.44;
  const hw = r * 0.13;
  f.rbox(s, u - hs, v - hs, u - hs + hw, v + hs, roofY + 0.020, 0.003, CHALK);
  f.rbox(s, u + hs - hw, v - hs, u + hs, v + hs, roofY + 0.020, 0.003, CHALK);
  f.rbox(s, u - hs + hw + 0.001, v - hw * 0.5, u + hs - hw - 0.001, v + hw * 0.5, roofY + 0.020, 0.003, CHALK);
}

/** Lived-in train platform furniture: safety railings, signal mast, departure sign & traveler luggage. */
export function stationPlatformDetails(
  c: CCtx,
  platV0: number,
  platV1: number,
  platMidV: number,
  railCol: RGB,
  accentCol: RGB,
  benchU: number
): void {
  const { f, s, m, e, hu, on, boarded, wc } = c;
  const platY = 0.064;
  detail(f, () => {
    // Back-edge platform safety railing (with central pedestrian opening)
    const rV = platV1 - 0.012;
    const span = hu - 0.06;
    if (span > 0.16) {
      for (const [ru0, ru1] of [[-span, -0.08], [0.08, span]] as Array<[number, number]>) {
        if (ru1 - ru0 > 0.06) {
          f.rbox(m, ru0, rV - 0.003, ru1, rV + 0.003, platY + 0.028, 0.005, railCol);
          for (const pu of [ru0 + 0.006, (ru0 + ru1) * 0.5, ru1 - 0.006]) {
            f.box(m, pu, platY, rV, 0.005, 0.028, 0.005, railCol);
          }
        }
      }
    }
    if (!boarded) {
      // Trackside railway signal mast on +u platform end (clear of yellow safety strip)
      const sigU = hu - 0.06;
      const sigV = platV0 + 0.028;
      f.cyl(m, sigU, platY, sigV, 0.0045, 0.105, wc(DARK_IRON), 6);
      f.box(m, sigU, platY + 0.072, sigV, 0.016, 0.036, 0.012, wc(DARK_IRON));
      if (on) {
        f.box(e, sigU - 0.009, platY + 0.092, sigV, 0.004, 0.01, 0.008, SIGNAL_GREEN, { e: 2.75 });
      } else {
        f.box(s, sigU - 0.009, platY + 0.092, sigV, 0.004, 0.01, 0.008, wc(rgb('#52685a')));
      }
      // Station name / timetable sign mounted on slender posts
      const signU = benchU > 0 ? Math.max(-hu + 0.14, -0.14) : Math.min(hu - 0.14, 0.14);
      f.box(m, signU - 0.026, platY, rV - 0.016, 0.004, 0.044, 0.004, railCol);
      f.box(m, signU + 0.026, platY, rV - 0.016, 0.004, 0.044, 0.004, railCol);
      f.box(s, signU, platY + 0.036, rV - 0.016, 0.064, 0.024, 0.007, accentCol);
      if (on) {
        f.box(e, signU, platY + 0.04, rV - 0.021, 0.052, 0.014, 0.003, WARM_GLOW, { e: 2.72 });
      }
      // Platform clock and a litter bin
      const clkU = -hu + 0.085;
      f.box(m, clkU, platY, rV - 0.022, 0.006, 0.07, 0.006, wc(DARK_IRON));
      clockFace(f, clkU, rV - 0.019, 0, 1, platY + 0.092, 0.021, on);
      f.cyl(s, hu - 0.11, platY, rV - 0.024, 0.01, 0.024, wc(DARK_IRON), 6);
      // Pair of small traveler suitcases beside the platform bench
      const lugU = benchU + (benchU >= 0 ? 0.044 : -0.044);
      if (Math.abs(lugU) < hu - 0.08) {
        f.box(s, lugU, platY, platMidV, 0.018, 0.016, 0.01, wc(LUGGAGE_TAN));
        f.box(s, lugU + (benchU >= 0 ? 0.015 : -0.015), platY, platMidV + 0.006, 0.012, 0.02, 0.012, wc(LUGGAGE_NAVY));
      }
    }
  });
}

// ============================================================================
// SCHOOLS (5 architectural styles)
// ============================================================================

/** 1. Georgian Brick Academy: symmetrical red-brick wings, columned portico, white cupola, twin chimneys & schoolyard court. */
function buildSchoolGeorgian(lot: Lot): void {
  const c = mkC(lot, 83);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.5;
  const brick = wc(P.bricks[0]), trim = wc(P.limestone[0]), roof = wc(SLATE_LIFT);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, {
    wall: brick,
    trim,
    roof,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  ringBand(f, u0, v0, u1, v1, py + FLOOR_H - 0.008, 0.016, 0.008, trim);
  cornerQuoins(c, u0, v0, u1, v1, py + 0.036, topY - 0.058, trim, py + FLOOR_H - 0.01, py + FLOOR_H + 0.01);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, roof, { kind: 'hip', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim });
  // Twin symmetrical Georgian brick chimneys flanking the hipped roof
  const midV = (v0 + v1) * 0.5;
  const chimOff = (u1 - u0) * 0.34;
  roofChimney(c, -chimOff, midV, topY + 0.035, 0.032, 0.092, brick, trim);
  roofChimney(c, chimOff, midV, topY + 0.035, 0.032, 0.092, brick, trim);

  // Classical entry portico facing courtyard (+v)
  const portW = Math.min(0.26, (u1 - u0) * 0.36);
  portico(f, -portW * 0.5, portW * 0.5, v1, 0.068, py, FLOOR_H * 1.15, 4, trim, true, roof);
  // Octagonal white Georgian bell cupola with copper dome & gilded finial
  const cupR = Math.min(0.07, (u1 - u0) * 0.1);
  const cupY = topY + 0.072;
  f.box(s, 0, cupY, midV, cupR * 2.1, 0.055, cupR * 2.1, trim);
  f.cyl(s, 0, cupY + 0.055, midV, cupR * 0.92, 0.072, trim, 8);
  if (on) f.cyl(c.e, 0, cupY + 0.072, midV, cupR * 0.98, 0.036, WARM_GLOW, 8, cupR * 0.98, undefined, 2.75);
  f.cyl(s, 0, cupY + 0.127, midV, cupR * 1.05, 0.055, wc(P.copper), 8, 0.006);
  f.cyl(m, 0, cupY + 0.182, midV, 0.004, 0.045, P.gold, 5, 0.001);

  schoolCourtYard(c, u0 + 0.04, v1 + 0.09, u1 - 0.04, hv - 0.07, py, rgb('#3f709c'));
  if (!boarded) {
    flagPole(f, -hu + 0.08, hv - 0.06, py, 0.18, lot.civCol);
    lampPost(f, hu - 0.08, hv - 0.06, py, 0.09, on);
    planterBox(c, -portW * 0.5 - 0.036, v1 + 0.038, py, 0.036, 0.036, trim);
    planterBox(c, portW * 0.5 + 0.036, v1 + 0.038, py, 0.036, 0.036, trim);
    bikeRack(c, u1 - 0.07, v1 + 0.042, py);
    bench(f, u0 + 0.07, v1 + 0.046, true, py);
  }
}

/** 2. Victorian Slate Grammar School: steep cross-gabled roofs, arched brick bays, central clock gable & wrought-iron fence. */
function buildSchoolVictorian(lot: Lot): void {
  const c = mkC(lot, 89);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(shade(P.paving, 0.9)), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.52;
  const brick = wc(rgb('#a64938')), stone = wc(CREAM_TERRA), slate = wc(SLATE_LIFT), iron = wc(DARK_IRON);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, {
    wall: brick,
    trim: stone,
    roof: slate,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  ringBand(f, u0, v0, u1, v1, py + FLOOR_H - 0.008, 0.016, 0.008, stone);
  cornerQuoins(c, u0, v0, u1, v1, py + 0.036, topY - 0.058, stone, py + FLOOR_H - 0.01, py + FLOOR_H + 0.01);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.13, slate, { kind: 'gable', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: stone, gableWall: brick });
  // Victorian brick chimneys + ridge louver ventilator
  const midV = (v0 + v1) * 0.5;
  roofChimney(c, u0 + 0.09, midV - 0.02, topY + 0.048, 0.03, 0.105, brick, stone);
  roofChimney(c, u1 - 0.09, midV - 0.02, topY + 0.048, 0.03, 0.105, brick, stone);
  roofVentilator(c, 0, midV, topY + 0.118, stone, wc(P.copper));

  // Projecting Victorian central clock pavilion with arched stone doorway & steps
  const cw = Math.min(0.16, (u1 - u0) * 0.24);
  const cTop = windowedBlock(f, -cw, v1 + 0.002, cw, v1 + 0.068, py, 2, {
    wall: brick,
    trim: stone,
    roof: slate,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    blind: [2],
    entrance: false,
  }, seed + 17);
  pitchedRoof(f, -cw - 0.004, v1, cw + 0.004, v1 + 0.07, cTop, 0.105, slate, { kind: 'gable', ridgeU: false, overhang: 0.01, trim: stone, gableWall: stone });
  clockFace(f, 0, v1 + 0.072, 0, 1, cTop + 0.036, 0.026, on);
  archFace(f, s, 0, v1 + 0.069, 0, 1, 0, Math.min(0.044, cw * 0.42), py + 0.022, py + FLOOR_H * 0.82, wc(DOOR_DARK), 0, 0.003);
  frontSteps(c, -cw * 0.55, cw * 0.55, v1 + 0.068, 0.032, py, stone);

  // Grassy lawn strip + school court + masonry-pier wrought-iron front fence
  const yardV0 = v1 + 0.108;
  if (hv - 0.08 > yardV0 + 0.1) {
    lawn(f, u0 + 0.02, yardV0, -0.04, hv - 0.07, wc(P.lawn), py + 0.003);
    schoolCourtYard(c, 0.02, yardV0, u1 - 0.02, hv - 0.07, py, rgb('#4f8a52'));
  }
  detail(f, () => {
    const fV = hv - 0.036;
    const gateHW = 0.075;
    for (const [fu0, fu1] of [[u0, -gateHW], [gateHW, u1]] as Array<[number, number]>) {
      if (fu1 - fu0 > 0.05) {
        f.rbox(s, fu0, fV - 0.008, fu1, fV + 0.008, py, 0.014, stone);
        f.rbox(m, fu0 + 0.008, fV - 0.003, fu1 - 0.008, fV + 0.003, py + 0.036, 0.005, iron);
        const pickets = Math.max(3, Math.round((fu1 - fu0) / 0.045));
        for (let i = 0; i <= pickets; i++) {
          const pu = fu0 + 0.008 + ((fu1 - fu0 - 0.016) * i) / pickets;
          f.box(m, pu, py + 0.014, fV, 0.004, 0.022, 0.004, iron);
        }
      }
    }
    // Stone gate piers flanking central entry
    for (const gu of [-gateHW - 0.01, gateHW + 0.01]) {
      f.box(s, gu, py, fV, 0.022, 0.054, 0.022, stone);
      f.box(s, gu, py + 0.054, fV, 0.028, 0.008, 0.028, shade(stone, 1.06));
    }
  });
  if (!boarded) {
    bench(f, -hu * 0.45, hv - 0.07, true, py);
    lampPost(f, -0.1, hv - 0.048, py, 0.088, on);
    lampPost(f, 0.1, hv - 0.048, py, 0.088, on);
    bikeRack(c, u0 + 0.07, v1 + 0.042, py);
  }
}

/** 3. Mid-Century Courtyard School: flat cantilevered canopy, clerestory monitors, aqua spandrel panels & recessed roofs. */
function buildSchoolMidCentury(lot: Lot): void {
  const c = mkC(lot, 97);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.concrete[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const tanBrick = wc(rgb('#c8a77a')), white = wc(P.white), roofCol = wc(P.concrete[2]), teal = wc(AQUA_PANEL);
  const splitV = v0 + (v1 - v0) * 0.44;

  // Main rear 2-story classroom bar with cool civic lighting, recessed dark membrane & clerestory monitors
  const topY = windowedBlock(f, u0, v0, u1, splitV, py, 2, {
    wall: tanBrick,
    trim: white,
    roof: roofCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, splitV, topY, 0.018, 0.018, white, rgb('#7a9a5a'));
  // Crisp teal architectural spandrel band between floors (clears windowedBlock windows cleanly)
  ringBand(f, u0, v0, u1, splitV, py + FLOOR_H - 0.016, 0.016, 0.012, teal);
  // Twin glazed clerestory roof monitors stacked above recessed roof membrane
  const monU = (u1 - u0) * 0.34;
  for (const su of [-monU * 0.65, monU * 0.65]) {
    roofSkylight(c, su, (v0 + splitV) * 0.5, topY + 0.006, monU * 0.82, (splitV - v0) * 0.36, 0.044, white, GLASS_TEAL, COOL_LIT, 0.19);
  }
  // Single-story gym/arts wing on the left forming an L-courtyard
  const wingU1 = u0 + (u1 - u0) * 0.38;
  const wingV1 = v1 - 0.06;
  const wTop = windowedBlock(f, u0, splitV + 0.012, wingU1, wingV1, py, 1, {
    wall: white,
    trim: teal,
    roof: roofCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed + 11);
  recessedRoofMembrane(c, u0, splitV + 0.012, wingU1, wingV1, wTop, 0.016, 0.016, teal, rgb('#c0805a'));
  // Cantilevered mid-century concrete breezeway canopy with slim steel columns & teal fascia edge
  f.rbox(s, wingU1 + 0.002, splitV + 0.005, u1 - 0.04, splitV + 0.095, py + 0.105, 0.016, white);
  f.rbox(s, wingU1 + 0.002, splitV + 0.095, u1 - 0.04, splitV + 0.102, py + 0.107, 0.012, teal);
  detail(f, () => {
    for (const pu of [wingU1 + 0.06, (wingU1 + u1) * 0.5, u1 - 0.08]) {
      f.cyl(m, pu, py, splitV + 0.075, 0.007, 0.105, P.steelDark, 6);
    }
    hvac(f, (u0 + wingU1) * 0.5, (splitV + wingV1) * 0.5, wTop + 0.006, 0.06, 0.05, 0.032);
  });

  schoolCourtYard(c, wingU1 + 0.04, splitV + 0.12, u1 - 0.02, v1 - 0.02, py, rgb('#c26840'));
  if (!boarded) {
    lampPost(f, u1 - 0.05, hv - 0.05, py, 0.09, on);
    flagPole(f, wingU1 + 0.04, hv - 0.05, py, 0.17, lot.civCol);
    bikeRack(c, (wingU1 + u1) * 0.5, splitV + 0.052, py);
    planterBox(c, wingU1 + 0.022, wingV1 - 0.04, py, 0.032, 0.048, white);
    bench(f, (u0 + wingU1) * 0.5, hv - 0.055, true, py);
  }
}

/** 4. Nordic Timber Pavilion School: vertical cedar cladding, standing-seam zinc roofs, glazed skylight bridge & birch deck. */
function buildSchoolNordic(lot: Lot): void {
  const c = mkC(lot, 101);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const wood = wc(CEDAR), stone = wc(P.limestone[0]), zinc = wc(ZINC_ROOF), pale = wc(P.white);
  const midU = (u0 + u1) * 0.5;
  const backV1 = v0 + (v1 - v0) * 0.5;

  // Twin pitched Nordic classroom pavilions linked by a glazed sky-lit atrium bridge
  const gap = 0.06;
  const topL = windowedBlock(f, u0, v0, midU - gap, backV1, py, 2, {
    wall: wood,
    trim: pale,
    roof: zinc,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, midU - gap, backV1, topL, 0.115, zinc, { kind: 'gable', ridgeU: false, overhang: 0.018, trim: pale, gableWall: wood });
  const topR = windowedBlock(f, midU + gap, v0, u1, backV1, py, 2, {
    wall: wood,
    trim: pale,
    roof: zinc,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed + 13);
  pitchedRoof(f, midU + gap, v0, u1, backV1, topR, 0.115, zinc, { kind: 'gable', ridgeU: false, overhang: 0.018, trim: pale, gableWall: wood });

  // Vertical Nordic cedar architectural batten fins on front gable walls (near-only detail)
  detail(f, () => {
    for (const [pu0, pu1] of [[u0, midU - gap], [midU + gap, u1]] as Array<[number, number]>) {
      for (const bu of [pu0 + 0.014, pu1 - 0.014]) {
        f.box(s, bu, py + 0.032, backV1 + 0.006, 0.01, topL - py - 0.088, 0.008, shade(wood, 0.86));
      }
    }
  });

  // Glazed timber-framed link hall between the two pavilions + rooftop skylight lantern
  const linkGlass = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  const linkH = FLOOR_H * 1.45;
  f.rbox(c.g, midU - gap + 0.004, v0 + 0.03, midU + gap - 0.004, backV1 - 0.02, py, linkH, linkGlass, { e: on ? 0.36 : 0 });
  f.rbox(s, midU - gap - 0.002, v0 + 0.024, midU + gap + 0.002, backV1 - 0.014, py + linkH, 0.016, zinc);
  roofSkylight(c, midU, (v0 + backV1) * 0.5, py + linkH + 0.016, gap * 1.35, (backV1 - v0) * 0.48, 0.026, pale, GLASS_COOL, WARM_LIT, 0.36);

  // Timber play deck + pergola + grassy reading lawn in front
  const yd0 = backV1 + 0.05;
  if (v1 - yd0 > 0.14) {
    lawn(f, u0 + 0.02, yd0, midU - 0.02, v1 - 0.02, wc(P.lawn), py + 0.003);
    f.rbox(s, midU + 0.02, yd0, u1 - 0.02, v1 - 0.02, py + 0.002, 0.012, wc(P.woodLight));
    detail(f, () => {
      // Wooden climbing frame & seating benches
      const cu = (midU + u1) * 0.5, cv = (yd0 + v1) * 0.5;
      f.box(s, cu, py + 0.014, cv, 0.06, 0.058, 0.055, wood);
      f.gable(s, cu, py + 0.072, cv, 0.072, 0.065, 0.026, zinc, true, 0.006);
      bench(f, (u0 + midU) * 0.5, cv - 0.02, true, py + 0.008);
      bench(f, (u0 + midU) * 0.5, cv + 0.032, true, py + 0.008);
    });
  }
  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
    lampPost(f, hu - 0.07, hv - 0.05, py, 0.09, on);
    bikeRack(c, midU, backV1 + 0.024, py);
    planterBox(c, u0 + 0.05, backV1 + 0.024, py, 0.036, 0.03, stone);
  }
}

/** 5. Mediterranean Cloister School: warm stucco courtyard arcade, terracotta hip roofs, bell-gable espadaña & fountain yard. */
function buildSchoolMediterranean(lot: Lot): void {
  const c = mkC(lot, 107);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(CREAM_TERRA), curb: wc(P.terracotta), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const stucco = wc(OCHRE_STUCCO), trim = wc(P.limestone[0]), tileRoof = wc(P.terracotta);
  const backV1 = v0 + (v1 - v0) * 0.48;

  const topY = windowedBlock(f, u0, v0, u1, backV1, py, 2, {
    wall: stucco,
    trim,
    roof: tileRoof,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  pitchedRoof(f, u0, v0, u1, backV1, topY, 0.098, tileRoof, { kind: 'hip', overhang: 0.02, trim });
  // Stucco terracotta-capped chimney balancing the espadaña on +u side
  roofChimney(c, u1 - (u1 - u0) * 0.24, (v0 + backV1) * 0.5, topY + 0.032, 0.032, 0.085, stucco, tileRoof);

  // Arched cloister verandah along front of main wing
  const arcV1 = backV1 + 0.065;
  const arcY = py + FLOOR_H * 0.92;
  f.rbox(s, u0 + 0.02, backV1 + 0.002, u1 - 0.02, arcV1, arcY, 0.022, tileRoof);
  const cols = Math.max(3, Math.round((u1 - u0) / 0.16));
  for (let i = 0; i <= cols; i++) {
    const cu = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / cols;
    f.box(s, cu, py, arcV1 - 0.012, 0.018, FLOOR_H * 0.92, 0.018, trim);
  }
  // Cloister arcade lintel spandrel bar + arched entry portal inside cloister
  detail(f, () => {
    f.rbox(s, u0 + 0.03, arcV1 - 0.016, u1 - 0.03, arcV1 - 0.006, arcY - 0.016, 0.016, stucco);
    archFace(f, s, 0, backV1 + 0.002, 0, 1, 0, 0.038, py, py + FLOOR_H * 0.72, wc(DOOR_DARK), 0, 0.003);
  });

  // Iconic stepped Spanish bell-gable (espadaña) with bronze bell & finial cross
  const bgU = u0 + (u1 - u0) * 0.28;
  f.box(s, bgU, topY + 0.02, backV1 - 0.02, 0.095, 0.12, 0.024, stucco);
  f.box(s, bgU, topY + 0.14, backV1 - 0.02, 0.062, 0.035, 0.024, trim);
  f.cyl(m, bgU, topY + 0.085, backV1 - 0.02, 0.016, 0.026, BRONZE, 8, 0.008);
  detail(f, () => {
    f.box(m, bgU, topY + 0.175, backV1 - 0.02, 0.005, 0.028, 0.005, BRONZE);
    f.box(m, bgU, topY + 0.19, backV1 - 0.02, 0.018, 0.005, 0.005, BRONZE);
  });

  // Courtyard fountain (staticJet = true so jet shows in live renderer too) & tiled play court
  if (v1 - arcV1 > 0.15) {
    fountain(f, -hu * 0.36, (arcV1 + v1) * 0.5, 0.075, py, on, true);
    schoolCourtYard(c, 0.02, arcV1 + 0.03, u1 - 0.02, v1 - 0.03, py, rgb('#c4844e'));
  }
  if (!boarded) {
    lampPost(f, u1 - 0.05, hv - 0.05, py, 0.085, on);
    bench(f, -hu * 0.36, hv - 0.058, true, py);
    planterBox(c, u0 + 0.045, arcV1 + 0.026, py, 0.036, 0.036, tileRoof);
    bikeRack(c, -0.06, hv - 0.055, py);
  }
}

// ============================================================================
// HOSPITALS (5 architectural styles)
// ============================================================================

/** 6. Beaux-Arts Pavilion Hospital: limestone wings, central copper-domed pavilion, mansard end-blocks & emergency drive. */
function buildHospitalBeauxArts(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 113);
  const { f, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.62;
  const wall = wc(P.limestone[0]), trim = wc(P.white), mansCol = wc(SLATE_LIFT), domeCol = wc(P.copper);
  const span = u1 - u0;
  const wingW = span * 0.29;

  // Main central block + taller mansard corner pavilions
  const midTop = windowedBlock(f, u0 + wingW + 0.003, v0, u1 - wingW - 0.003, v1 - 0.02, py, 3, {
    wall,
    trim,
    roof: mansCol,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  mansard(f, u0 + wingW + 0.003, v0, u1 - wingW - 0.003, v1 - 0.02, midTop, 0.075, mansCol, activeLit, seed);
  for (const [wu0, wu1] of [[u0, u0 + wingW], [u1 - wingW, u1]] as Array<[number, number]>) {
    const wTop = windowedBlock(f, wu0, v0, wu1, v1, py, 3, {
      wall: shade(wall, 0.96),
      trim,
      roof: mansCol,
      bayW: 0.13,
      lit: activeLit,
      boarded,
      parapet: false,
      clutter: false,
      entrance: false,
    }, seed + 19);
    const mTop = mansard(f, wu0, v0, wu1, v1, wTop, 0.095, mansCol, activeLit, seed + 23);
    cornerQuoins(c, wu0, v0, wu1, v1, py + 0.036, wTop - 0.058, trim);
    roofChimney(c, (wu0 + wu1) * 0.5, v0 + 0.07, mTop - 0.005, 0.03, 0.055, wall, trim);
    detail(f, () => {
      // Beaux-Arts gilded mansard ridge cresting rail
      f.rbox(m, wu0 + 0.04, (v0 + v1) * 0.5 - 0.004, wu1 - 0.04, (v0 + v1) * 0.5 + 0.004, mTop + 0.002, 0.012, P.gold);
    });
  }
  // Central copper dome on drum
  domeOnDrum(f, 0, (v0 + v1) * 0.5, midTop + 0.075, Math.min(0.11, span * 0.14), 0.065, trim, domeCol, true, activeLit);
  redCrossBadge(c, 0, v1 - 0.02, py + FLOOR_H * 2.1, 0.088);
  // Porte-cochère ambulance drop-off canopy
  const canW = Math.min(0.24, span * 0.3);
  portico(f, -canW * 0.5, canW * 0.5, v1 - 0.02, 0.08, py, FLOOR_H * 0.95, 4, trim, true, domeCol);

  hospitalEmergencyYard(c, v1 + 0.075, hv - 0.04, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    lampPost(f, hu - 0.06, hv - 0.04, py, 0.09, on);
    planterBox(c, -canW * 0.5 - 0.034, v1 + 0.032, py, 0.036, 0.036, trim);
    planterBox(c, canW * 0.5 + 0.034, v1 + 0.032, py, 0.036, 0.036, trim);
    securityBollards(c, -hu + 0.12, hu - 0.12, v1 + 0.064, py, 4, wc(DARK_IRON));
  }
}

/** 7. Art Deco Medical Center: stepped buff-limestone setback tower, bronze spandrels, rooftop helipad & emergency bay. */
function buildHospitalArtDeco(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 127);
  const { f, s, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(BUFF_LIME), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.64;
  const lime = wc(BUFF_LIME), trim = wc(P.limestone[0]), bronze = wc(BRONZE), roofCol = wc(P.concrete[3]);

  // Stepped 2-floor Deco podium (cool medical glazing)
  const pTop = windowedBlock(f, u0, v0, u1, v1, py, 2, {
    wall: lime,
    trim,
    roof: roofCol,
    bayW: 0.12,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, v1, pTop, 0.018, 0.018, trim, rgb('#a9795a'));
  // Setback 3-floor central medical tower
  const inU = (u1 - u0) * 0.17, inV = (v1 - v0) * 0.14;
  const tu0 = u0 + inU, tu1 = u1 - inU, tv0 = v0 + inV, tv1 = v1 - inV;
  const tTop = windowedBlock(f, tu0, tv0, tu1, tv1, pTop + 0.006, 3, {
    wall: shade(lime, 1.03),
    trim: bronze,
    roof: roofCol,
    bayW: 0.11,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed + 23);
  recessedRoofMembrane(c, tu0, tv0, tu1, tv1, tTop, 0.018, 0.016, trim, rgb('#8f7a66'));

  // Vertical Art Deco limestone pilasters on front & side faces of tower
  detail(f, () => {
    for (let i = 0; i <= 4; i++) {
      const pu = tu0 + ((tu1 - tu0) * i) / 4;
      f.box(s, pu, pTop + 0.01, tv1 + 0.007, 0.016, tTop - pTop - 0.012, 0.014, trim);
    }
    for (let i = 1; i <= 2; i++) {
      const pv = tv0 + ((tv1 - tv0) * i) / 3;
      f.box(s, tu0 - 0.007, pTop + 0.01, pv, 0.014, tTop - pTop - 0.012, 0.016, trim);
      f.box(s, tu1 + 0.007, pTop + 0.01, pv, 0.014, tTop - pTop - 0.012, 0.016, trim);
    }
  });
  // Stepped Deco mechanical crown + bronze finial & helipad (stacked above recessed membrane)
  const cw = (tu1 - tu0) * 0.55;
  f.rbox(s, -cw * 0.5, tv0 + 0.022, cw * 0.5, tv0 + 0.095, tTop + 0.006, 0.075, lime);
  f.rbox(m, -cw * 0.32, tv0 + 0.032, cw * 0.32, tv0 + 0.084, tTop + 0.081, 0.035, bronze);
  if (on) beacon(f, 0, tv0 + 0.058, tTop + 0.116, 0.05);
  else f.cyl(m, 0, tTop + 0.116, tv0 + 0.058, 0.004, 0.05, P.steelDark, 4);
  rooftopHelipad(c, 0, (v0 + v1) * 0.5 + 0.024, tTop + 0.006, Math.min(0.105, (tu1 - tu0) * 0.27));

  redCrossBadge(c, 0, v1, py + FLOOR_H * 1.4, 0.082);
  // Cantilevered bronze-edged ambulance drop-off canopy + steady night soffit accent
  f.rbox(s, -0.14, v1 + 0.002, 0.14, v1 + 0.082, py + 0.095, 0.016, bronze, { top: trim });
  if (on) {
    f.rbox(e, -0.12, v1 + 0.082, 0.12, v1 + 0.086, py + 0.099, 0.008, WARM_GLOW, { e: 2.75 });
  }
  hospitalEmergencyYard(c, v1 + 0.06, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    lampPost(f, hu - 0.06, hv - 0.04, py, 0.09, on);
    planterBox(c, -0.19, v1 + 0.028, py, 0.038, 0.034, lime);
    planterBox(c, 0.19, v1 + 0.028, py, 0.038, 0.034, lime);
  }
}

/** 8. Alpine Sun-Terrace Sanatorium: crisp white cantilevered balconies, teal glazed stair core & framed healing roof garden. */
function buildHospitalSanatorium(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 131);
  const { f, s, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.white), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.6;
  const white = wc(P.white), copper = wc(P.copper), roofCol = wc(P.concrete[1]);
  const stairW = Math.min(0.15, (u1 - u0) * 0.22);

  // Main white modernist ward slab
  const wardU1 = u1 - stairW - 0.008;
  const topY = windowedBlock(f, u0, v0, wardU1, v1 - 0.04, py, 3, {
    wall: white,
    trim: copper,
    roof: roofCol,
    bayW: 0.12,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed);
  // Cantilevered horizontal white sun balconies along front face (+v)
  for (let fl = 1; fl <= 2; fl++) {
    const by = py + fl * FLOOR_H;
    f.rbox(s, u0 + 0.01, v1 - 0.038, wardU1 - 0.004, v1 + 0.022, by - 0.006, 0.014, white);
    f.rbox(s, u0 + 0.01, v1 + 0.014, wardU1 - 0.004, v1 + 0.022, by + 0.008, 0.024, copper);
  }
  // Crisp bright white parapet framing the rooftop healing turf garden + timber walkway & shrubs
  const rgU0 = u0 + 0.012, rgU1 = wardU1 - 0.012, rgV0 = v0 + 0.012, rgV1 = v1 - 0.052;
  parapet(f, rgU0, rgV0, rgU1, rgV1, topY, 0.028, 0.02, white);
  f.flat(s, rgU0 + 0.022, rgV0 + 0.022, rgU1 - 0.022, rgV1 - 0.022, topY + 0.005, wc(TURF_ROOF));
  detail(f, () => {
    const midU = (rgU0 + rgU1) * 0.5;
    const midV = (rgV0 + rgV1) * 0.5;
    // Timber healing terrace path & sculpted evergreens on roof garden
    f.rbox(s, midU - 0.022, rgV0 + 0.028, midU + 0.022, rgV1 - 0.028, topY + 0.008, 0.006, wc(P.woodLight));
    if (rgU1 - rgU0 > 0.24) {
      f.dome(s, rgU0 + 0.068, topY + 0.007, midV, 0.026, wc(P.hedge), 6, 3, 1.1);
      f.dome(s, rgU1 - 0.068, topY + 0.007, midV, 0.026, wc(P.hedge), 6, 3, 1.1);
    }
  });

  // Teal glazed vertical circulation tower on +u flank with crisp white mullions & elevator cap
  const stU0 = u1 - stairW;
  const glCol = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
  const stH = FLOOR_H * 3.45;
  f.rbox(g, stU0, v0 + 0.01, u1, v1 - 0.01, py, stH, glCol, { e: on ? 0.18 : 0 });
  detail(f, () => {
    for (let fl = 1; fl <= 3; fl++) {
      ringBand(f, stU0, v0 + 0.01, u1, v1 - 0.01, py + fl * FLOOR_H - 0.006, 0.012, 0.004, white);
    }
  });
  f.rbox(s, stU0 - 0.004, v0 + 0.006, u1 + 0.004, v1 - 0.006, py + stH, 0.018, white);
  roofPenthouse(c, (stU0 + u1) * 0.5, (v0 + v1) * 0.5, py + stH + 0.018, stairW * 0.65, (v1 - v0) * 0.48, 0.032, white, copper);

  // Clean white emergency entry canopy + Red Cross badge
  f.rbox(s, u0 + 0.06, v1 - 0.036, wardU1 - 0.06, v1 + 0.036, py + 0.092, 0.014, white, { top: copper });
  redCrossBadge(c, (u0 + wardU1) * 0.5, v1 + 0.022, py + FLOOR_H * 2.42, 0.076);

  hospitalEmergencyYard(c, v1 + 0.065, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    bench(f, hu - 0.12, v1 + 0.035, true, py);
    planterBox(c, u0 + 0.03, v1 + 0.028, py, 0.036, 0.032, white);
  }
}

/** 9. Glass Atrium Medical Tower: reflective curtain-wall tower over cantilevered podium, crimson ER canopy & rooftop helipad. */
function buildHospitalGlass(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 137);
  const { f, s, g, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.steel), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.62;
  const white = wc(P.white), silver = wc(P.steel), roofCol = wc(P.concrete[2]);

  // 2-story clinical podium with recessed membrane roof
  const pTop = windowedBlock(f, u0, v0, u1, v1, py, 2, {
    wall: white,
    trim: silver,
    roof: roofCol,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, v1, pTop, 0.018, 0.018, silver, rgb('#6f8f58'));

  // Sleek blue-glass patient tower rising from rear/center of podium
  const tu0 = u0 + (u1 - u0) * 0.14, tu1 = u1 - (u1 - u0) * 0.14;
  const tv0 = v0 + 0.022, tv1 = v1 - (v1 - v0) * 0.16;
  const towerFloors = 4;
  const towerH = towerFloors * FLOOR_H;
  const glassBase = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(g, tu0, tv0, tu1, tv1, pTop + 0.006, towerH, glassBase, { e: on ? 0.17 : 0 });
  // Crisp white aluminum floor spandrel ribbons & fine vertical curtain-wall mullions
  for (let fl = 1; fl < towerFloors; fl++) {
    ringBand(f, tu0, tv0, tu1, tv1, pTop + 0.004 + fl * FLOOR_H - 0.01, 0.016, 0.006, white);
  }
  detail(f, () => {
    const mCount = Math.max(3, Math.round((tu1 - tu0) / 0.11));
    for (let i = 1; i < mCount; i++) {
      const mu = tu0 + ((tu1 - tu0) * i) / mCount;
      f.box(m, mu, pTop + 0.01, tv1 + 0.004, 0.006, towerH - 0.012, 0.006, silver);
      f.box(m, mu, pTop + 0.01, tv0 - 0.004, 0.006, towerH - 0.012, 0.006, silver);
    }
    // Clinical HVAC chillers on front podium terrace (clear of tower)
    if (v1 - tv1 > 0.08) {
      hvac(f, u0 + 0.09, (tv1 + v1) * 0.5, pTop + 0.006, 0.055, 0.042, 0.028);
      hvac(f, u1 - 0.09, (tv1 + v1) * 0.5, pTop + 0.006, 0.055, 0.042, 0.028);
    }
  });

  const tTop = pTop + 0.006 + towerH;
  f.rbox(s, tu0 - 0.01, tv0 - 0.01, tu1 + 0.01, tv1 + 0.01, tTop, 0.016, white);
  recessedRoofMembrane(c, tu0 - 0.01, tv0 - 0.01, tu1 + 0.01, tv1 + 0.01, tTop + 0.016, 0.016, 0.014, white, rgb('#7d8f9e'));
  // Rooftop helipad & aviation beacon (stacked above tower recessed membrane)
  rooftopHelipad(c, (tu0 + tu1) * 0.5, (tv0 + tv1) * 0.5, tTop + 0.022, Math.min(0.105, (tu1 - tu0) * 0.32));
  if (on) beacon(f, tu1 - 0.025, tv0 + 0.025, tTop + 0.022, 0.055);
  else f.cyl(m, tu1 - 0.025, tTop + 0.022, tv0 + 0.025, 0.004, 0.055, P.steelDark, 4);

  // Bold crimson emergency entrance overhang + steady illuminated ER fascia + Red Cross badge
  f.rbox(s, -0.17, v1 + 0.002, 0.17, v1 + 0.088, py + 0.095, 0.018, AMBULANCE_RED, { top: white });
  if (on) {
    f.rbox(e, -0.13, v1 + 0.088, 0.13, v1 + 0.092, py + 0.099, 0.009, rgb('#ffdede'), { e: 2.8 });
  }
  detail(f, () => {
    for (const pu of [-0.14, 0.14]) f.cyl(m, pu, py, v1 + 0.072, 0.008, 0.095, silver, 6);
  });
  redCrossBadge(c, 0, v1, py + FLOOR_H * 1.48, 0.082);
  hospitalEmergencyYard(c, v1 + 0.065, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    lampPost(f, hu - 0.06, hv - 0.04, py, 0.09, on);
    securityBollards(c, -0.16, 0.16, v1 + 0.052, py, 4, silver);
    planterBox(c, -0.22, v1 + 0.028, py, 0.036, 0.032, white);
    planterBox(c, 0.22, v1 + 0.028, py, 0.036, 0.032, white);
  }
}

/** 10. Collegiate Brick Infirmary: gabled rust-brick wards, glazed solarium conservatory & herb garden courtyard. */
function buildHospitalBrickInfirmary(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 139);
  const { f, s, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.58;
  const brick = wc(P.bricks[0]), lime = wc(P.limestone[0]), roofCol = wc(lot.era <= 2 ? P.terracotta : SLATE_LIFT);

  const mainU1 = u0 + (u1 - u0) * 0.68;
  const topY = windowedBlock(f, u0, v0, mainU1, v1, py, 2, {
    wall: brick,
    trim: lime,
    roof: roofCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  cornerQuoins(c, u0, v0, mainU1, v1, py + 0.036, topY - 0.058, lime);
  pitchedRoof(f, u0, v0, mainU1, v1, topY, 0.115, roofCol, { kind: 'gable', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: lime, gableWall: brick });
  // Collegiate brick chimney & ridge ventilator
  roofChimney(c, u0 + 0.08, (v0 + v1) * 0.5 - 0.02, topY + 0.042, 0.03, 0.095, brick, lime);
  roofVentilator(c, (u0 + mainU1) * 0.5, (v0 + v1) * 0.5, topY + 0.105, lime, wc(P.copper));

  // Stone entry hood & steps below Red Cross badge
  const midMainU = (u0 + mainU1) * 0.5;
  f.rbox(s, midMainU - 0.068, v1 + 0.002, midMainU + 0.068, v1 + 0.042, py + 0.095, 0.015, lime);
  frontSteps(c, midMainU - 0.055, midMainU + 0.055, v1, 0.036, py, lime);

  // Glazed sunlit conservatory / solarium ward on +u side with crisp white mullions
  const solU0 = mainU1 + 0.008;
  const glCol = dayGlassTint(GLASS_TEAL, WARM_LIT, on, 0.14);
  const solH = FLOOR_H * 1.1;
  f.rbox(s, solU0, v0 + 0.04, u1, v1 - 0.03, py, 0.045, brick);
  f.rbox(g, solU0 + 0.006, v0 + 0.046, u1 - 0.006, v1 - 0.036, py + 0.045, solH, glCol, { e: on ? 0.35 : 0 });
  detail(f, () => {
    const solMidU = (solU0 + u1) * 0.5;
    f.box(s, solMidU, py + 0.045, v1 - 0.034, 0.008, solH, 0.008, lime);
    f.box(s, u1 - 0.004, py + 0.045, (v0 + v1) * 0.5, 0.008, solH, 0.008, lime);
  });
  pitchedRoof(f, solU0, v0 + 0.04, u1, v1 - 0.03, py + 0.045 + solH, 0.06, wc(P.copper), { kind: 'hip', overhang: 0.01, trim: lime });

  redCrossBadge(c, midMainU, v1, py + FLOOR_H * 1.32, 0.082);
  hospitalEmergencyYard(c, v1 + 0.06, hv - 0.035, py);
  if (!boarded) {
    // Night read: a lit casualty door under the stone hood and a lit ward window pair on each floor either side of
    // it, so the infirmary never goes fully dark when the shader's random window schedule leaves its brick quiet.
    // Residential window band (0.23-0.88); proud of the wall face by 0.0075 or more to stay clear of the window rows.
    const warm = dayGlassTint(GLASS_TEAL, WARM_LIT, on, 0.15);
    f.rbox(g, midMainU - 0.026, v1 + 0.0085, midMainU + 0.026, v1 + 0.0135, py + 0.012, 0.074, warm, { e: on ? 0.55 : 0 });
    for (const du of [-0.14, 0.14]) {
      for (const fl of [0.38, 1.38]) {
        f.rbox(g, midMainU + du - 0.025, v1 + 0.0085, midMainU + du + 0.025, v1 + 0.0135, py + FLOOR_H * fl, 0.05, warm, { e: on ? 0.5 : 0 });
      }
    }
    lampPost(f, u1 - 0.06, hv - 0.04, py, 0.085, on);
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.085, on);
    planterBox(c, midMainU - 0.095, v1 + 0.028, py, 0.036, 0.032, brick);
    planterBox(c, midMainU + 0.095, v1 + 0.028, py, 0.036, 0.032, brick);
  }
}

// ============================================================================
// FIRE STATIONS (5 architectural styles)
// ============================================================================

/**
 * Raised coping cap strips sitting cleanly atop a parapet wall (inset from outer & inner parapet skins
 * and split at corners so no two faces are ever coplanar or overlapping).
 */
function parapetCopingStrips(
  c: CCtx,
  u0: number,
  v0: number,
  u1: number,
  v1: number,
  baseY: number,
  parapetTh: number,
  h: number,
  col: RGB
): void {
  const { f, s } = c;
  const inset = 0.002;
  const capW = parapetTh - inset * 2;
  if (capW <= 0.004 || u1 - u0 <= parapetTh * 3 || v1 - v0 <= parapetTh * 3) return;
  const cu = (u0 + u1) * 0.5;
  const cv = (v0 + v1) * 0.5;
  const nsLen = u1 - u0 - inset * 2;
  f.box(s, cu, baseY, v0 + parapetTh * 0.5, nsLen, h, capW, col);
  f.box(s, cu, baseY, v1 - parapetTh * 0.5, nsLen, h, capW, col);
  const ewLen = v1 - v0 - parapetTh * 2 - 0.002;
  if (ewLen > 0.01) {
    f.box(s, u0 + parapetTh * 0.5, baseY, cv, capW, h, ewLen, col);
    f.box(s, u1 - parapetTh * 0.5, baseY, cv, capW, h, ewLen, col);
  }
}

/** Non-emissive matte rooftop skylight / hose-drying monitor seated on a concrete curb. */
function roofMonitorHatch(
  c: CCtx,
  u: number,
  v: number,
  baseY: number,
  su: number,
  sv: number,
  h: number,
  curbCol: RGB,
  frameCol: RGB,
  glassCol: RGB
): void {
  const { f, s, m } = c;
  const curbH = 0.008;
  f.box(s, u, baseY, v, su, curbH, sv, curbCol);
  const bodyU = Math.max(0.02, su - 0.014);
  const bodyV = Math.max(0.02, sv - 0.014);
  f.box(m, u, baseY + curbH, v, bodyU, h, bodyV, frameCol);
  f.box(s, u, baseY + curbH + h, v, Math.max(0.012, bodyU - 0.01), 0.005, Math.max(0.012, bodyV - 0.01), glassCol);
  detail(f, () => {
    const ribs = Math.max(2, Math.round(bodyU / 0.055));
    for (let i = 1; i < ribs; i++) {
      const ru = u - bodyU * 0.5 + (bodyU * i) / ribs;
      f.box(m, ru, baseY + curbH + h + 0.005, v, 0.004, 0.004, Math.max(0.016, bodyV - 0.006), frameCol);
    }
  });
}

/** Roof HVAC unit seated cleanly on a concrete curb (non-emissive matte metal/concrete). */
function roofHvacCurbed(c: CCtx, u: number, v: number, baseY: number, su: number, sv: number, h: number, curbCol: RGB): void {
  const curbH = 0.007;
  c.f.box(c.s, u, baseY, v, su + 0.014, curbH, sv + 0.014, curbCol);
  hvac(c.f, u, v, baseY + curbH, su, sv, h);
}

/** Slim non-emissive rooftop radio antenna mast with dual crossbars (near-only detail). */
function roofRadioMast(c: CCtx, u: number, v: number, baseY: number, h = 0.085, col: RGB = P.steel): void {
  detail(c.f, () => {
    const { f, m, s } = c;
    f.box(s, u, baseY, v, 0.022, 0.008, 0.022, c.wc(DARK_IRON));
    f.cyl(m, u, baseY + 0.008, v, 0.0035, h, col, 5, 0.0015);
    f.box(m, u, baseY + 0.008 + h * 0.62, v, 0.028, 0.003, 0.003, col);
    f.box(m, u, baseY + 0.008 + h * 0.8, v, 0.018, 0.003, 0.003, col);
  });
}

/** 11. Romanesque Brick Engine House: rust brick, arched stone engine portals, crenelated hose tower & brass crest. */
function buildFireRomanesque(lot: Lot): void {
  const c = mkC(lot, 149);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const brick = wc(rgb('#9b3f2f')), stone = wc(BUFF_LIME), slate = wc(SLATE_LIFT);
  const twW = Math.min(0.21, (u1 - u0) * 0.28);
  const hallU1 = u1 - twW - 0.006;

  const topY = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, {
    wall: brick,
    trim: stone,
    roof: slate,
    bayW: 0.16,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    blind: [1],
    entrance: false,
  }, seed);
  cornerQuoins(c, u0, v0, hallU1, v1, 0.044, topY - 0.058, stone);
  pitchedRoof(f, u0, v0, hallU1, v1, topY, 0.115, slate, { kind: 'hip', overhang: 0.015, trim: stone });
  roofChimney(c, u0 + 0.08, v0 + 0.09, topY + 0.036, 0.032, 0.088, brick, stone);

  // Arched Romanesque sandstone apparatus portals
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.014, v1 - 0.002, gu + bayHW + 0.014, v1 + 0.015, 0.008, 0.15, stone);
    archFace(f, s, gu, v1 + 0.015, 0, 1, 0, bayHW, 0.008, 0.145, FIRE_RED, 0, 0.003);
  }
  // Crenelated sandstone-trimmed corner hose tower
  const tU0 = hallU1 + 0.008, tV1 = v0 + (v1 - v0) * 0.72;
  const tTop = windowedBlock(f, tU0, v0, u1, tV1, 0.008, 4, {
    wall: brick,
    trim: stone,
    roof: slate,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    blind: [3],
    entrance: false,
  }, seed + 19);
  cornice(f, tU0, v0, u1, tV1, tTop, stone, 0.014, 0.016);
  // Battlement crenelations crowning the hose tower
  const tCU = (tU0 + u1) * 0.5, tCV = (v0 + tV1) * 0.5;
  f.flat(s, tU0 + 0.012, v0 + 0.012, u1 - 0.012, tV1 - 0.012, tTop + 0.018, wc(MEMBRANE_DARK));
  for (const [mu, mv] of [
    [tU0 + 0.012, v0 + 0.012],
    [u1 - 0.012, v0 + 0.012],
    [tU0 + 0.012, tV1 - 0.012],
    [u1 - 0.012, tV1 - 0.012],
  ]) {
    f.box(s, mu, tTop + 0.018, mv, 0.024, 0.024, 0.024, stone);
  }
  // Sandstone parapet coping rails strictly between the 4 corner merlons + hose-drying hatch & radio mast
  const railU = u1 - tU0 - 0.056;
  const railV = tV1 - v0 - 0.056;
  if (railU > 0.02) {
    f.box(s, tCU, tTop + 0.018, v0 + 0.012, railU, 0.01, 0.012, stone);
    f.box(s, tCU, tTop + 0.018, tV1 - 0.012, railU, 0.01, 0.012, stone);
  }
  if (railV > 0.02) {
    f.box(s, tU0 + 0.012, tTop + 0.018, tCV, 0.012, 0.01, railV, stone);
    f.box(s, u1 - 0.012, tTop + 0.018, tCV, 0.012, 0.01, railV, stone);
  }
  roofMonitorHatch(c, tCU, v0 + 0.095, tTop + 0.018, 0.078, 0.078, 0.018, stone, wc(DARK_IRON), wc(SLATE_LIFT));
  if (tV1 - v0 > 0.85) {
    roofHvacCurbed(c, tCU, v0 + (tV1 - v0) * 0.3, tTop + 0.018, 0.056, 0.052, 0.022, wc(P.concrete[1]));
  }
  roofRadioMast(c, tCU, tV1 - 0.085, tTop + 0.018, 0.078);
  if (on) beacon(f, tCU, tCV, tTop + 0.02, 0.048);
  else f.cyl(m, tCU, tTop + 0.02, tCV, 0.005, 0.048, P.steelDark, 5);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, on);
    flagPole(f, u1 - 0.045, v1 - 0.01, 0.008, 0.17, lot.civCol);
    baySconces(c, bays, bayHW, v1, 0.135);
    detail(f, () => {
      f.box(m, (u0 + hallU1) * 0.5, 0.172, v1 + 0.012, 0.032, 0.032, 0.01, P.gold);
    });
  }
}

/** 12. Art Deco Terracotta Fire Hall: cream terracotta, vermilion chevron frieze, stepped central hose pylon & bronze bays. */
function buildFireArtDeco(lot: Lot): void {
  const c = mkC(lot, 151);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const terra = wc(CREAM_TERRA), red = wc(FIRE_RED), bronze = wc(BRONZE), roofCol = wc(P.concrete[2]);

  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, {
    wall: terra,
    trim: bronze,
    roof: roofCol,
    bayW: 0.15,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, v1, topY, 0.018, 0.018, terra, rgb('#b5654c'));
  parapetCopingStrips(c, u0, v0, u1, v1, topY + 0.018, 0.018, 0.007, bronze);
  // Bold crimson Art Deco frieze band wrapping upper fire hall (clears windowedBlock top cornice)
  ringBand(f, u0, v0, u1, v1, topY - 0.038, 0.018, 0.014, red);
  // Stepped central hose & watch pylon rising cleanly above recessed membrane
  const pW = Math.min(0.18, (u1 - u0) * 0.26);
  const pV1 = v0 + Math.min(0.22, (v1 - v0) * 0.52);
  const pTop = windowedBlock(f, -pW * 0.5, v0 + 0.022, pW * 0.5, pV1, topY + 0.006, 2, {
    wall: terra,
    trim: red,
    roof: roofCol,
    lit: activeLit,
    boarded,
    parapet: true,
    clutter: false,
    entrance: false,
  }, seed + 29);
  f.rbox(s, -pW * 0.34, v0 + 0.04, pW * 0.34, v0 + Math.min(0.18, (v1 - v0) * 0.44), pTop + 0.004, 0.055, red);
  if (on) beacon(f, 0, v0 + 0.09, pTop + 0.059, 0.045);
  else f.cyl(m, 0, pTop + 0.059, v0 + 0.09, 0.005, 0.045, P.steelDark, 5);
  // Articulated flat-roof details: centered monitor hatch, rear-left access penthouse, curbed HVAC & radio mast
  const hallSpanU = u1 - u0;
  const hallSpanV = v1 - v0;
  roofMonitorHatch(c, 0, (pV1 + v1) * 0.5, topY + 0.006, Math.min(0.22, hallSpanU * 0.28), 0.11, 0.022, wc(P.concrete[1]), bronze, wc(SLATE_LIFT));
  roofPenthouse(c, u0 + hallSpanU * 0.22, v0 + hallSpanV * 0.22, topY + 0.006, 0.1, 0.088, 0.044, terra, bronze);
  if (hallSpanU > 0.5) {
    const midV = (v0 + v1) * 0.5;
    roofHvacCurbed(c, u0 + 0.09, midV, topY + 0.006, 0.05, 0.042, 0.026, wc(P.concrete[1]));
    roofHvacCurbed(c, u1 - 0.09, midV, topY + 0.006, 0.05, 0.042, 0.026, wc(P.concrete[1]));
  }
  if (hallSpanU > 1.2) {
    roofHvacCurbed(c, u0 + hallSpanU * 0.24, v1 - hallSpanV * 0.22, topY + 0.006, 0.068, 0.056, 0.03, wc(P.concrete[1]));
    roofHvacCurbed(c, u1 - hallSpanU * 0.24, v1 - hallSpanV * 0.22, topY + 0.006, 0.068, 0.056, 0.03, wc(P.concrete[1]));
  }
  roofRadioMast(c, u1 - 0.14, v0 + 0.14, topY + 0.006, 0.09);

  const bays = [u0 + (u1 - u0) * 0.28, u0 + (u1 - u0) * 0.72];
  const bayHW = Math.min(0.11, (u1 - u0) * 0.18);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.012, v1 - 0.002, gu + bayHW + 0.012, v1 + 0.014, 0.008, 0.152, bronze);
    f.rbox(s, gu - bayHW, v1 + 0.012, gu + bayHW, v1 + 0.017, 0.008, 0.14, red);
  }
  detail(f, () => {
    // Fluted bronze Art Deco piers & center brass medallion
    for (const pu of [u0 + 0.016, 0, u1 - 0.016]) {
      f.box(s, pu, 0.165, v1 + 0.006, 0.014, topY - 0.21, 0.01, bronze);
    }
    f.box(m, 0, 0.172, v1 + 0.014, 0.028, 0.028, 0.008, P.gold);
  });
  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, -hu + 0.05, hv - 0.05, 0.008, 0.085, on);
    lampPost(f, hu - 0.05, hv - 0.05, 0.008, 0.085, on);
    baySconces(c, bays, bayHW, v1, 0.136);
    flagPole(f, -hu + 0.06, v1 + 0.02, 0.008, 0.17, lot.civCol);
  }
}

/** 13. Mid-Century Cantilevered Firehouse: white horizontal fascia, bold red steel bay headers, glass watch room & steel tower. */
function buildFireMidCentury(lot: Lot): void {
  const c = mkC(lot, 157);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const white = wc(P.white), red = wc(FIRE_RED), steel = wc(P.steelDark), roofCol = wc(P.concrete[2]);

  // Low horizontal engine bay hall (left 72%) + glazed corner watch room (right 28%)
  const watchW = (u1 - u0) * 0.28;
  const hallU1 = u1 - watchW - 0.006;
  const hTop = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, {
    wall: white,
    trim: red,
    roof: roofCol,
    bayW: 0.16,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    blind: [1],
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, hallU1, v1, hTop, 0.016, 0.016, white, rgb('#9c7a66'));
  parapetCopingStrips(c, u0, v0, hallU1, v1, hTop + 0.016, 0.016, 0.007, red);
  // Wide cantilevered white fascia eyebrow above apparatus bays
  f.rbox(s, u0 - 0.008, v1 + 0.002, hallU1 + 0.008, v1 + 0.058, 0.158, 0.022, white, { top: red });
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.008, v1 + 0.002, gu + bayHW + 0.008, v1 + 0.011, 0.008, 0.15, steel);
    f.rbox(s, gu - bayHW, v1 + 0.011, gu + bayHW, v1 + 0.016, 0.008, 0.142, red);
  }
  // Articulated flat hall roof: curbed HVAC, access penthouse & hose-drying skylight monitor
  const hallSpanU = hallU1 - u0;
  const hallSpanV = v1 - v0;
  const hallMidU = (u0 + hallU1) * 0.5;
  const hallMidV = (v0 + v1) * 0.5;
  roofHvacCurbed(c, hallMidU, hallMidV, hTop + 0.006, 0.068, 0.052, 0.03, wc(P.concrete[1]));
  roofPenthouse(c, u0 + hallSpanU * 0.27, v0 + hallSpanV * 0.24, hTop + 0.006, 0.11, 0.092, 0.044, white, red);
  roofMonitorHatch(c, hallMidU, v1 - hallSpanV * 0.24, hTop + 0.006, Math.min(0.24, hallSpanU * 0.42), 0.105, 0.02, wc(P.concrete[1]), steel, wc(SLATE_LIFT));
  if (hallSpanU > 0.9) {
    roofHvacCurbed(c, hallU1 - hallSpanU * 0.25, v0 + hallSpanV * 0.24, hTop + 0.006, 0.068, 0.052, 0.028, wc(P.concrete[1]));
  }
  // Glazed 2-story watch office on +u with aluminum horizontal mullions
  const wU0 = hallU1 + 0.008;
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(s, wU0, v0, u1, v1, 0.008, 0.06, wc(P.concrete[1]));
  f.rbox(g, wU0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, 0.068, hTop - 0.068, glCol, { e: on ? 0.18 : 0 });
  f.rbox(s, wU0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, hTop, 0.018, white);
  detail(f, () => {
    ringBand(f, wU0 + 0.002, v0 + 0.002, u1 - 0.002, v1 - 0.002, 0.068 + FLOOR_H * 0.72, 0.012, 0.004, P.steel);
  });
  // Slim steel-framed hose tower rising behind watch room with catwalk bands
  const twU = (wU0 + u1) * 0.5, twV = v0 + 0.08;
  // Articulated watch-room flat roof clear of the rear steel hose tower
  const wMemV0 = v0 + 0.175;
  if (v1 - 0.018 > wMemV0 + 0.08 && u1 - wU0 > 0.1) {
    f.flat(s, wU0 + 0.018, wMemV0, u1 - 0.018, v1 - 0.018, hTop + 0.021, wc(MEMBRANE_DARK));
    f.box(s, wU0 + 0.008, hTop + 0.018, (v0 + 0.008 + v1 - 0.016) * 0.5, 0.01, 0.009, v1 - v0 - 0.024, steel);
    f.box(s, u1 - 0.008, hTop + 0.018, (v0 + 0.008 + v1 - 0.016) * 0.5, 0.01, 0.009, v1 - v0 - 0.024, steel);
    f.box(s, twU, hTop + 0.018, v1 - 0.008, u1 - wU0 - 0.032, 0.009, 0.01, steel);
    roofMonitorHatch(c, twU, (wMemV0 + v1 - 0.018) * 0.5, hTop + 0.021, 0.068, 0.068, 0.016, wc(P.concrete[1]), steel, wc(SLATE_LIFT));
    roofRadioMast(c, twU, v1 - 0.075, hTop + 0.021, 0.08);
  }
  f.box(s, twU, hTop + 0.018, twV, 0.11, 0.24, 0.11, red);
  detail(f, () => {
    f.box(m, twU, hTop + 0.11, twV, 0.122, 0.008, 0.122, P.steel);
    f.box(m, twU, hTop + 0.19, twV, 0.122, 0.008, 0.122, P.steel);
  });
  f.box(m, twU, hTop + 0.258, twV, 0.125, 0.014, 0.125, steel);
  if (on) beacon(f, twU, twV, hTop + 0.272, 0.042);
  else f.cyl(m, twU, hTop + 0.272, twV, 0.004, 0.042, steel, 4);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, on);
    baySconces(c, bays, bayHW, v1, 0.132);
    flagPole(f, u1 - 0.045, v1 + 0.024, 0.008, 0.17, lot.civCol);
  }
}

/** 14. Alpine Timber & Stone Brigade: dressed stone ground bays, timber upper quarters, overhanging chalet roof & belfry. */
function buildFireAlpine(lot: Lot): void {
  const c = mkC(lot, 163);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const stone = wc(P.limestone[2]), timber = wc(CEDAR), roofCol = wc(P.terracottaDark), red = wc(FIRE_RED), lightWood = wc(P.woodLight);

  // Ground stone base + timber upper crew floor
  const gTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, {
    wall: stone,
    trim: wc(P.limestone[0]),
    roof: roofCol,
    bayW: 0.16,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  const topY = windowedBlock(f, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, gTop, 1, {
    wall: timber,
    trim: wc(P.wood),
    roof: roofCol,
    bayW: 0.15,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed + 17);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roofCol, { kind: 'gable', overhang: 0.024, trim: lightWood, gableWall: timber });
  // Chalet stone chimney on +u roof slope
  roofChimney(c, u1 - 0.1, (v0 + v1) * 0.5, topY + 0.04, 0.032, 0.095, stone, wc(P.limestone[0]));

  // Wooden Alpine hose/bell belfry tower on -u corner with hanging bronze bell
  const bU = u0 + 0.12, bV = v0 + 0.12;
  f.box(s, bU, topY + 0.02, bV, 0.11, 0.14, 0.11, timber);
  f.box(s, bU, topY + 0.16, bV, 0.122, 0.01, 0.122, lightWood);
  // Open belfry lantern level with corner posts & bronze fire bell
  for (const [du, dv] of [[-0.044, -0.044], [0.044, -0.044], [-0.044, 0.044], [0.044, 0.044]]) {
    f.box(s, bU + du, topY + 0.17, bV + dv, 0.012, 0.042, 0.012, timber);
  }
  detail(f, () => {
    f.cyl(m, bU, topY + 0.178, bV, 0.018, 0.024, BRONZE, 8, 0.008);
    // Chalet timber upper crew-quarters balcony rail across +v
    f.rbox(s, u0 + 0.03, v1 - 0.004, u1 - 0.03, v1 + 0.026, gTop + 0.004, 0.01, lightWood);
    f.rbox(s, u0 + 0.03, v1 + 0.02, u1 - 0.03, v1 + 0.026, gTop + 0.014, 0.022, timber);
  });
  f.cyl(s, bU, topY + 0.212, bV, 0.084, 0.075, roofCol, 4, 0.006);
  if (on) beacon(f, bU, bV, topY + 0.287, 0.036);
  else f.cyl(m, bU, topY + 0.287, bV, 0.004, 0.036, P.steelDark, 4);

  const bays = [u0 + (u1 - u0) * 0.29, u0 + (u1 - u0) * 0.71];
  const bayHW = Math.min(0.105, (u1 - u0) * 0.18);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.01, v1 - 0.002, gu + bayHW + 0.01, v1 + 0.012, 0.008, 0.145, wc(P.limestone[0]));
    f.rbox(s, gu - bayHW, v1 + 0.012, gu + bayHW, v1 + 0.016, 0.008, 0.135, red);
  }
  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, hu - 0.05, hv - 0.05, 0.008, 0.085, on);
    baySconces(c, bays, bayHW, v1, 0.132);
  }
}

/** 15. Contemporary Glass-Bay Civic Fire Station: matte zinc & cedar cladding, glazed sectional doors, red canopy & drill tower. */
function buildFireContemporary(lot: Lot): void {
  const c = mkC(lot, 167);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const zinc = wc(ZINC_ROOF), cedar = wc(CEDAR), red = wc(FIRE_RED), roofCol = wc(P.concrete[2]), iron = wc(DARK_IRON);
  const twW = Math.min(0.19, (u1 - u0) * 0.24);
  const hallU1 = u1 - twW - 0.008;

  const topY = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, {
    wall: zinc,
    trim: cedar,
    roof: roofCol,
    bayW: 0.15,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    blind: [1],
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, hallU1, v1, topY, 0.018, 0.016, cedar, rgb('#6f8f56'));
  parapetCopingStrips(c, u0, v0, hallU1, v1, topY + 0.018, 0.016, 0.007, iron);
  // Bold red cantilevered steel rain canopy over glazed sectional apparatus doors
  f.rbox(s, u0 - 0.006, v1 + 0.002, hallU1 + 0.006, v1 + 0.062, 0.154, 0.018, red);
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  const glCol = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  for (const gu of bays) {
    f.rbox(m, gu - bayHW - 0.007, v1 + 0.002, gu + bayHW + 0.007, v1 + 0.011, 0.008, 0.146, iron);
    f.rbox(g, gu - bayHW, v1 + 0.011, gu + bayHW, v1 + 0.019, 0.008, 0.14, glCol, { e: on ? 0.20 : 0 });
    detail(f, () => {
      // Horizontal sectional fire-door aluminum muntins
      for (const dy of [0.044, 0.082, 0.118]) {
        f.rbox(m, gu - bayHW, v1 + 0.019, gu + bayHW, v1 + 0.023, dy, 0.005, P.steel);
      }
    });
  }
  // Articulated 5th-facade rooftop photovoltaic solar panels with silver frames & non-emissive plant/hatch
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      const su = u0 + 0.1 + i * (hallU1 - u0 - 0.2);
      f.box(m, su, topY + 0.006, (v0 + v1) * 0.5, 0.132, 0.008, 0.152, P.steel);
      f.box(g, su, topY + 0.014, (v0 + v1) * 0.5, 0.12, 0.006, 0.14, wc(SOLAR_BLUE));
    }
  });
  const hallSpanU = hallU1 - u0;
  const hallSpanV = v1 - v0;
  const hallMidU = (u0 + hallU1) * 0.5;
  const hallMidV = (v0 + v1) * 0.5;
  roofPenthouse(c, hallMidU, v1 - hallSpanV * 0.21, topY + 0.006, 0.13, 0.095, 0.044, zinc, iron);
  roofHvacCurbed(c, hallMidU, v0 + hallSpanV * 0.21, topY + 0.006, 0.068, 0.056, 0.028, wc(P.concrete[1]));
  roofMonitorHatch(c, hallMidU, hallMidV, topY + 0.006, Math.max(0.08, Math.min(0.16, hallSpanU - 0.5)), 0.1, 0.018, wc(P.concrete[1]), iron, wc(SLATE_LIFT));
  roofRadioMast(c, hallU1 - 0.075, v0 + 0.075, topY + 0.006, 0.088);
  // Sleek metal & red-striped drill tower with exterior training landings
  const tU0 = hallU1 + 0.01, tV1 = v0 + (v1 - v0) * 0.74;
  const tH = FLOOR_H * 3.8;
  f.rbox(m, tU0, v0, u1, tV1, 0.008, tH, zinc);
  f.rbox(s, tU0 - 0.004, tV1 - 0.01, u1 + 0.004, tV1 + 0.008, 0.008 + tH * 0.65, 0.028, red);
  detail(f, () => {
    for (const frac of [0.32, 0.52, 0.82]) {
      f.rbox(m, tU0 - 0.006, tV1, u1 + 0.006, tV1 + 0.016, 0.008 + tH * frac, 0.007, P.steel);
    }
  });
  parapetCopingStrips(c, tU0 + 0.002, v0 + 0.002, u1 - 0.002, tV1 - 0.002, 0.008 + tH, 0.012, 0.007, iron);
  roofMonitorHatch(c, (tU0 + u1) * 0.5, v0 + 0.075, 0.008 + tH, 0.062, 0.062, 0.016, wc(P.concrete[1]), iron, wc(SLATE_LIFT));
  if (on) beacon(f, (tU0 + u1) * 0.5, (v0 + tV1) * 0.5, 0.008 + tH, 0.045);
  else f.cyl(m, (tU0 + u1) * 0.5, 0.008 + tH, (v0 + tV1) * 0.5, 0.004, 0.045, iron, 4);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, u0 + 0.04, hv - 0.05, 0.008, 0.085, on);
    baySconces(c, bays, bayHW, v1, 0.132);
    flagPole(f, u1 - 0.05, v1 + 0.022, 0.008, 0.17, lot.civCol);
  }
}

// ============================================================================
// POLICE STATIONS (5 architectural styles)
// ============================================================================

/** 16. Beaux-Arts Precinct House: rusticated limestone, colonnaded stone portico, copper hip roof, skylights & blue lamps. */
function buildPoliceBeauxArts(lot: Lot): void {
  const c = mkC(lot, 173);
  const { f, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const stone = wc(P.limestone[0]), base = wc(P.limestone[2]), roofCol = wc(P.copper), trim = wc(P.white);

  plinth(f, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, py, 0.042, base);
  const topY = windowedBlock(f, u0, v0, u1, v1, py + 0.042, 2, {
    wall: stone,
    trim,
    roof: roofCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  cornerQuoins(c, u0, v0, u1, v1, py + 0.078, topY - 0.058, trim);
  cornice(f, u0, v0, u1, v1, topY, trim, 0.016, 0.016);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.016, 0.105, roofCol, { kind: 'hip', overhang: 0.015, trim });
  // Classical copper skylight monitor & twin stone chimneys
  const midV = (v0 + v1) * 0.5;
  roofSkylight(c, 0, midV, topY + 0.098, Math.min(0.18, (u1 - u0) * 0.34), Math.min(0.11, (v1 - v0) * 0.24), 0.036, trim, GLASS_COOL, WARM_LIT, 0.36);
  roofChimney(c, u0 + 0.1, midV, topY + 0.052, 0.03, 0.088, stone, trim);
  roofChimney(c, u1 - 0.1, midV, topY + 0.052, 0.03, 0.088, stone, trim);

  const pw = Math.min(0.24, (u1 - u0) * 0.36);
  portico(f, -pw * 0.5, pw * 0.5, v1, 0.068, py + 0.042, FLOOR_H * 1.1, 4, trim, true, roofCol);
  blueLamps(f, pw * 0.5 + 0.022, v1 + 0.03, py, on);
  detail(f, () => {
    // Force crest in the pediment and the name across the entablature
    const ey = py + 0.042 + 0.035 + FLOOR_H * 1.1;
    signBoard(f, 0, v1 + 0.005, 0, 1, -pw * 0.46, pw * 0.46, ey + 0.006, ey + 0.035, wc(PATROL_BLUE), CHALK, 6, 0.003);
    wallEmblem(f, 0, v1 + 0.014, 0, 1, 0, ey + 0.04 + pw * 0.074, pw * 0.066, 'police', 0.004);
    chimneyPot(f, 0, v0 + 0.11, topY + 0.04, 0.07, stone, trim);
  });
  policePatrolYard(c, v1 + 0.04, py);
  if (!boarded) {
    flagPole(f, hu - 0.07, hv - 0.05, py, 0.18, lot.civCol);
    planterBox(c, -pw * 0.5 - 0.055, v1 + 0.028, py, 0.034, 0.032, trim);
    planterBox(c, pw * 0.5 + 0.055, v1 + 0.028, py, 0.034, 0.032, trim);
    securityBollards(c, -hu + 0.1, hu - 0.1, v1 + 0.055, py, 4, wc(DARK_IRON));
    bikeRack(c, -hu + 0.09, v1 + 0.028, py);
  }
}

/** 17. Edwardian Brick Constabulary: warm brick, cream stone banding, slate hipped roof with cupola & blue precinct lamps. */
function buildPoliceEdwardian(lot: Lot): void {
  const c = mkC(lot, 179);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(shade(P.paving, 0.9)), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const brick = wc(P.bricks[0]), stone = wc(CREAM_TERRA), slate = wc(SLATE_LIFT);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, {
    wall: brick,
    trim: stone,
    roof: slate,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  ringBand(f, u0, v0, u1, v1, py + FLOOR_H - 0.008, 0.018, 0.008, stone);
  cornerQuoins(c, u0, v0, u1, v1, py + 0.036, topY - 0.058, stone, py + FLOOR_H - 0.01, py + FLOOR_H + 0.012);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, slate, { kind: 'hip', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: stone });
  // Copper cupola lantern (glowing softly when lit) + twin brick chimneys
  const midV = (v0 + v1) * 0.5;
  roofChimney(c, u0 + 0.09, midV, topY + 0.044, 0.03, 0.095, brick, stone);
  roofChimney(c, u1 - 0.09, midV, topY + 0.044, 0.03, 0.095, brick, stone);
  f.cyl(s, 0, topY + 0.088, midV, 0.055, 0.058, stone, 8);
  if (on) f.cyl(c.e, 0, topY + 0.102, midV, 0.059, 0.028, WARM_GLOW, 8, 0.059, undefined, 2.75);
  f.cyl(s, 0, topY + 0.146, midV, 0.062, 0.048, wc(P.copper), 8, 0.005);
  f.cyl(m, 0, topY + 0.194, midV, 0.004, 0.04, P.gold, 4, 0.001);

  // Arched stone entry porch with lifted iron-slate door & stone steps
  f.rbox(s, -0.095, v1 - 0.002, 0.095, v1 + 0.042, py, FLOOR_H * 0.95, stone);
  archFace(f, s, 0, v1 + 0.042, 0, 1, 0, 0.052, py + 0.016, py + FLOOR_H * 0.8, wc(DOOR_DARK), 0, 0.003);
  frontSteps(c, -0.075, 0.075, v1 + 0.042, 0.024, py, stone);
  blueLamps(f, 0.115, v1 + 0.025, py, on);
  detail(f, () => wallEmblem(f, 0, v1, 0, 1, 0, py + FLOOR_H * 1.38, 0.034, 'police', 0.022));
  policePatrolYard(c, v1 + 0.045, py);
  if (!boarded) {
    planterBox(c, -0.155, v1 + 0.024, py, 0.032, 0.03, stone);
    planterBox(c, 0.155, v1 + 0.024, py, 0.032, 0.03, stone);
    bikeRack(c, hu - 0.1, v1 + 0.024, py);
  }
}

/** 18. Art Deco Limestone HQ: fluted vertical pilasters, cobalt-and-bronze arched entrance, stepped parapet & comms mast. */
function buildPoliceArtDeco(lot: Lot): void {
  const c = mkC(lot, 181);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(BUFF_LIME), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const lime = wc(BUFF_LIME), cobalt = wc(COBALT), bronze = wc(BRONZE), roofCol = wc(P.concrete[3]);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 3, {
    wall: lime,
    trim: bronze,
    roof: roofCol,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, v1, topY, 0.018, 0.018, lime, rgb('#a8785a'));
  ringBand(f, u0, v0, u1, v1, topY - 0.038, 0.018, 0.014, cobalt);
  // Fluted vertical Art Deco pilasters on front & flanks + rooftop HVAC
  detail(f, () => {
    for (let i = 0; i <= 4; i++) {
      const pu = u0 + 0.016 + ((u1 - u0 - 0.032) * i) / 4;
      f.box(s, pu, py + 0.032, v1 + 0.007, 0.014, topY - py - 0.078, 0.012, shade(lime, 1.05));
    }
    if (u1 - u0 > 0.5) {
      hvac(f, u0 + 0.08, (v0 + v1) * 0.5, topY + 0.006, 0.052, 0.044, 0.028);
      hvac(f, u1 - 0.08, (v0 + v1) * 0.5, topY + 0.006, 0.052, 0.044, 0.028);
    }
  });
  // Stepped Deco center attic & radio comms tower (stacked above recessed membrane)
  const cw = (u1 - u0) * 0.44;
  f.rbox(s, -cw * 0.5, v0 + 0.03, cw * 0.5, v1 - 0.03, topY + 0.006, 0.075, shade(lime, 1.04));
  f.rbox(m, -cw * 0.34, v0 + 0.045, cw * 0.34, v1 - 0.045, topY + 0.081, 0.016, bronze);
  f.cyl(m, 0, topY + 0.097, (v0 + v1) * 0.5, 0.007, 0.145, P.steel, 6, 0.002);
  if (on) f.box(c.e, 0, topY + 0.242, (v0 + v1) * 0.5, 0.016, 0.016, 0.016, rgb('#6aa8ff'), { e: 2.8 });
  // Cobalt & bronze precinct entrance portal + steps
  f.rbox(s, -0.1, v1 - 0.002, 0.1, v1 + 0.026, py, FLOOR_H * 1.05, cobalt);
  f.rbox(m, -0.07, v1 + 0.002, 0.07, v1 + 0.03, py + FLOOR_H * 1.05, 0.018, bronze);
  archFace(f, s, 0, v1 + 0.026, 0, 1, 0, 0.056, py + 0.012, py + FLOOR_H * 0.85, bronze, 0, 0.003);
  frontSteps(c, -0.08, 0.08, v1 + 0.026, 0.022, py, lime);
  blueLamps(f, 0.125, v1 + 0.022, py, on);
  detail(f, () => wallEmblem(f, 0, v1, 0, 1, 0, py + FLOOR_H * 1.05 + 0.064, 0.036, 'police', 0.026));
  policePatrolYard(c, v1 + 0.036, py);
  if (!boarded) {
    flagPole(f, -hu + 0.07, hv - 0.05, py, 0.18, lot.civCol);
    securityBollards(c, -hu + 0.12, hu - 0.12, v1 + 0.05, py, 4, wc(DARK_IRON));
  }
}

/** 19. Modernist Brise-Soleil Precinct: concrete sun-screen fins, cobalt fascia, glazed lobby & rooftop comms array. */
function buildPoliceModernist(lot: Lot): void {
  const c = mkC(lot, 191);
  const { f, s, g, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.steel), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const white = wc(P.white), cobalt = wc(COBALT), roofCol = wc(P.concrete[2]), iron = wc(DARK_IRON);

  // Glazed ground lobby with structural dark steel mullions + overhanging concrete upper precinct block
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(g, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.01, py, FLOOR_H, glCol, { e: on ? 0.18 : 0 });
  const topY = windowedBlock(f, u0, v0, u1, v1, py + FLOOR_H, 2, {
    wall: white,
    trim: cobalt,
    roof: roofCol,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, u0, v0, u1, v1, topY, 0.018, 0.018, white, rgb('#5d7fa8'));

  // Crisp vertical concrete brise-soleil fins along upper facade + ground lobby posts + HVAC
  detail(f, () => {
    const fins = Math.max(4, Math.round((u1 - u0) / 0.12));
    for (let i = 0; i <= fins; i++) {
      const fu = u0 + ((u1 - u0) * i) / fins;
      f.box(s, fu, py + FLOOR_H + 0.004, v1 + 0.01, 0.012, topY - (py + FLOOR_H) - 0.006, 0.018, white);
    }
    for (const lu of [u0 + 0.024, (u0 + u1) * 0.5 - 0.12, (u0 + u1) * 0.5 + 0.12, u1 - 0.024]) {
      f.box(m, lu, py, v1 - 0.006, 0.01, FLOOR_H, 0.01, iron);
    }
    hvac(f, -hu * 0.28, (v0 + v1) * 0.5, topY + 0.006, 0.065, 0.055, 0.034);
  });
  // Rooftop stair/comms penthouse + radar dish (stacked above recessed membrane)
  roofPenthouse(c, 0, v0 + 0.09, topY + 0.006, Math.min(0.14, (u1 - u0) * 0.24), 0.09, 0.048, white, cobalt);
  f.cyl(m, hu * 0.26, topY + 0.006, (v0 + v1) * 0.5, 0.008, 0.12, P.steelDark, 6);
  f.cyl(s, hu * 0.26, topY + 0.102, (v0 + v1) * 0.5, 0.036, 0.012, white, 10);

  // Cobalt-blue police fascia overhang + steady illuminated civic sign bar
  f.rbox(s, -0.15, v1 - 0.002, 0.15, v1 + 0.055, py + FLOOR_H - 0.018, 0.022, cobalt);
  if (on) {
    f.rbox(e, -0.11, v1 + 0.055, 0.11, v1 + 0.059, py + FLOOR_H - 0.013, 0.011, rgb('#b8dcff'), { e: 2.75 });
  }
  blueLamps(f, 0.17, v1 + 0.03, py, on);
  detail(f, () => {
    // Force crest over the fascia and a solar array on the flat roof
    wallEmblem(f, 0, v1 + 0.02, 0, 1, 0, py + FLOOR_H + 0.05, 0.034, 'police', 0.006);
    for (const du of [-0.19, -0.11]) f.box(f.b.g, du, topY + 0.008, v1 - 0.13, 0.064, 0.012, 0.11, rgb('#465e7a'));
  });
  policePatrolYard(c, v1 + 0.045, py);
  if (!boarded) {
    securityBollards(c, -0.16, 0.16, v1 + 0.058, py, 4, P.steel);
    bikeRack(c, -hu + 0.09, v1 + 0.028, py);
    planterBox(c, hu - 0.09, v1 + 0.028, py, 0.036, 0.032, white);
  }
}

/** 20. Nordic Brick & Timber Station: ochre brick base, vertical cedar screen, zinc pitched roof & welcoming glazed vestibule. */
function buildPoliceNordic(lot: Lot): void {
  const c = mkC(lot, 193);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const brick = wc(rgb('#c48c5a')), cedar = wc(CEDAR), zinc = wc(ZINC_ROOF), cobalt = wc(COBALT), white = wc(P.white);

  const gTop = windowedBlock(f, u0, v0, u1, v1, py, 1, {
    wall: brick,
    trim: white,
    roof: zinc,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  const topY = windowedBlock(f, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, gTop, 1, {
    wall: cedar,
    trim: cobalt,
    roof: zinc,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed + 13);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, zinc, { kind: 'gable', overhang: 0.018, trim: white, gableWall: cedar });
  // Crisp Nordic ridge skylight & small zinc exhaust stack
  roofSkylight(c, 0, (v0 + v1) * 0.5, topY + 0.082, Math.min(0.18, (u1 - u0) * 0.34), 0.068, 0.028, white, GLASS_COOL, WARM_LIT, 0.34);
  detail(f, () => {
    f.cyl(m, u1 - 0.09, topY + 0.055, v0 + 0.09, 0.012, 0.065, P.steel, 6);
  });

  // Welcoming glazed community vestibule on front with slim steel mullions
  const glCol = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  f.rbox(g, -0.095, v1 + 0.002, 0.095, v1 + 0.044, py, FLOOR_H * 0.9, glCol, { e: on ? 0.34 : 0 });
  f.rbox(s, -0.105, v1, 0.105, v1 + 0.05, py + FLOOR_H * 0.9, 0.016, cobalt);
  detail(f, () => {
    for (const mu of [-0.045, 0.045]) {
      f.box(m, mu, py, v1 + 0.046, 0.006, FLOOR_H * 0.9, 0.006, wc(DARK_IRON));
    }
  });
  blueLamps(f, 0.125, v1 + 0.028, py, on);
  detail(f, () => {
    // Force crest over the vestibule, a ventilation lantern on the ridge and a chimney on each slope end
    wallEmblem(f, 0, v1, 0, 1, 0, py + FLOOR_H * 1.45, 0.034, 'police', 0.022);
    roofLantern(f, -(u1 - u0) * 0.3, (v0 + v1) * 0.5, topY + 0.075, 0.026, cedar, zinc, 0.034);
    chimneyPot(f, u0 + 0.1, v1 - 0.12, topY + 0.02, 0.075, brick, white);
    skylight(f, u1 - 0.12, v0 + 0.08, topY + 0.022, 0.07, 0.05, white);
  });
  policePatrolYard(c, v1 + 0.045, py);
  if (!boarded) {
    bikeRack(c, -hu + 0.09, v1 + 0.026, py);
    planterBox(c, hu - 0.09, v1 + 0.026, py, 0.036, 0.032, cedar);
    securityBollards(c, -0.11, 0.11, v1 + 0.056, py, 3, wc(DARK_IRON));
  }
}

// ============================================================================
// TRAIN STATIONS (5 architectural styles — ground-mode stations with exact v = 0 rail alignment)
// ============================================================================

export function emitStationTrackAndPlatform(c: CCtx, platCol: RGB, edgeCol: RGB): { platV0: number; platV1: number; platMidV: number } {
  const { f, s, hu, hv, wc } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);
  emitLotRailSegment(f, -hu, 0, hu, 0, 0.008, {
    ballastCol: wc(P.gravel),
    tieCol: wc(P.timber),
    ballastHalfW: 0.112,
  });
  const platV0 = 0.13;
  const platV1 = hv - 0.04;
  f.rbox(s, -hu + 0.03, platV0, hu - 0.03, platV1, 0.008, 0.056, platCol);
  // Crisp overhanging platform coping lip strictly in front of platV0 (no coplanar overlap with slab top at 0.064)
  f.rbox(s, -hu + 0.03, platV0 - 0.006, hu - 0.03, platV0, 0.055, 0.007, shade(platCol, 1.08));
  f.rbox(s, -hu + 0.04, platV0 + 0.007, hu - 0.04, platV0 + 0.02, 0.064, 0.003, edgeCol);
  return { platV0, platV1, platMidV: (platV0 + platV1) * 0.5 };
}

export function finishTrainStation(lot: Lot): void {
  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) {
    emitElevatedSkybridgeStubs(lot, { baseY: 0.008, towerAlign: 'pos' });
  }
}

/** 21. Victorian Barrel-Vault Station: arched iron-and-glass shed, red-brick headhouse & asymmetric copper clock tower. */
function buildTrainVictorianVault(lot: Lot): void {
  const c = mkC(lot, 197);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[1]), brick = wc(rgb('#a4483a')), slate = wc(SLATE_LIFT), iron = wc(DARK_IRON), copper = wc(P.copper);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, stone, ROAD_YELLOW);

  // Grand arched iron-and-glass platform barrel vault with exposed iron ribs & ridge cap
  for (const pu of [-hu + 0.12, 0, hu - 0.12]) f.cyl(m, pu, 0.064, platMidV, 0.011, 0.125, iron, 6);
  const vaultGl = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  f.barrelU(g, -hu + 0.05, hu - 0.05, platV0 + 0.01, platV1 - 0.01, 0.188, 0.088, vaultGl, 10, on ? 0.34 : 0, iron);
  detail(f, () => {
    f.rbox(m, -hu + 0.048, platMidV - 0.008, hu - 0.048, platMidV + 0.008, 0.277, 0.008, iron);
    for (const pu of [-hu + 0.12, 0, hu - 0.12]) {
      f.box(m, pu, 0.182, platMidV, 0.016, 0.008, platV1 - platV0 - 0.024, iron);
    }
  });

  // Headhouse on -v (no shop:true so ground-floor windows stay outside neon-flicker band!)
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, {
    wall: brick,
    trim: stone,
    roof: slate,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  cornerQuoins(c, -hu + 0.055, hV0, hu - 0.055, hV1, 0.044, topY - 0.058, stone);
  pitchedRoof(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.105, slate, { kind: 'gable', overhang: 0.012, dormers: 2, lit: activeLit, seed, trim: stone, gableWall: brick });
  // Trackside copper awning canopy + arched Victorian ticket-hall portal
  f.rbox(s, -hu + 0.09, hV1 + 0.002, hu - 0.09, hV1 + 0.036, 0.106, 0.014, wc(P.copperDark), { top: copper });
  archFace(f, s, 0.08, hV1 + 0.002, 0, 1, 0, 0.042, 0.016, 0.096, wc(DOOR_DARK), 0, 0.003);
  roofChimney(c, hu - 0.13, (hV0 + hV1) * 0.5, topY + 0.04, 0.03, 0.09, brick, stone);

  // Asymmetric Victorian clock tower on -u end (distinct centroid in all 4 rotations)
  const clkU = -hu + 0.18;
  const ctTop = windowedBlock(f, clkU - 0.075, hV0 - 0.008, clkU + 0.075, hV1 + 0.008, topY + 0.002, 2, {
    wall: brick,
    trim: stone,
    roof: copper,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed + 11);
  f.cyl(s, clkU, ctTop, (hV0 + hV1) * 0.5, 0.095, 0.095, copper, 4, 0.006);
  f.cyl(m, clkU, ctTop + 0.095, (hV0 + hV1) * 0.5, 0.004, 0.04, P.gold, 5, 0.001);
  clockFace(f, clkU, hV1 + 0.01, 0, 1, ctTop - 0.045, 0.03, on);
  clockFace(f, clkU, hV0 - 0.01, 0, -1, ctTop - 0.045, 0.03, on);

  if (!boarded) {
    bench(f, 0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, iron, brick, 0.12);
  finishTrainStation(lot);
}

/** 22. Beaux-Arts Union Depot: monumental limestone concourse, mansard roof, gilded cresting & stone platform arcade. */
function buildTrainBeauxArts(lot: Lot): void {
  const c = mkC(lot, 199);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[0]), trim = wc(P.white), mansCol = wc(SLATE_LIFT), copper = wc(P.copper);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.limestone[2]), ROAD_YELLOW);

  // Classical pitched canopy supported by limestone-clad steel piers
  for (const pu of [-hu + 0.13, 0, hu - 0.13]) {
    f.box(s, pu, 0.064, platMidV, 0.026, 0.12, 0.026, stone);
    detail(f, () => f.box(s, pu, 0.174, platMidV, 0.036, 0.01, 0.036, trim));
  }
  pitchedRoof(f, -hu + 0.05, platV0 + 0.01, hu - 0.05, platV1 - 0.01, 0.184, 0.062, copper, { kind: 'hip', overhang: 0.01, trim });
  // Glazed Beaux-Arts platform canopy ridge skylight
  const platGl = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  f.rbox(c.g, -hu + 0.13, platMidV - 0.024, hu - 0.13, platMidV + 0.024, 0.248, 0.016, platGl, { e: on ? 0.34 : 0 });

  // Monumental Beaux-Arts limestone concourse on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, {
    wall: stone,
    trim,
    roof: mansCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  cornerQuoins(c, -hu + 0.055, hV0, hu - 0.055, hV1, 0.044, topY - 0.058, trim);
  const mTop = mansard(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.095, mansCol, activeLit, seed);
  roofChimney(c, -hu + 0.13, (hV0 + hV1) * 0.5, mTop - 0.004, 0.03, 0.06, stone, trim);

  // Asymmetric copper dome & sculpted stone clock pediment at u = +0.13
  const dU = Math.min(hu - 0.18, 0.13);
  domeOnDrum(f, dU, (hV0 + hV1) * 0.5, mTop, 0.075, 0.048, trim, copper, true, activeLit);
  f.box(s, dU, topY + 0.006, hV1 - 0.008, 0.088, 0.068, 0.022, trim);
  clockFace(f, dU, hV1 + 0.005, 0, 1, topY + 0.04, 0.028, on);
  // Classical arched concourse portal on trackside face
  archFace(f, s, dU, hV1 + 0.002, 0, 1, 0, 0.048, 0.016, 0.105, wc(DOOR_DARK), 0, 0.003);
  detail(f, () => {
    f.cyl(m, dU, topY + 0.21, (hV0 + hV1) * 0.5, 0.004, 0.042, P.gold, 5, 0.001);
    f.rbox(m, -hu + 0.12, (hV0 + hV1) * 0.5 - 0.004, dU - 0.095, (hV0 + hV1) * 0.5 + 0.004, mTop + 0.002, 0.012, P.gold);
  });

  if (!boarded) {
    bench(f, -0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, wc(DARK_IRON), stone, -0.12);
  finishTrainStation(lot);
}

/** 23. Art Deco Streamline Terminal: cream terracotta headhouse, bronze fins, stepped clock pylon & sleek curved canopy. */
function buildTrainArtDeco(lot: Lot): void {
  const c = mkC(lot, 211);
  const { f, s, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const terra = wc(CREAM_TERRA), bronze = wc(BRONZE), roofCol = wc(P.concrete[2]), teal = wc(AQUA_PANEL);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.concrete[1]), ROAD_YELLOW);

  // Sleek Streamline Moderne cantilevered concrete butterfly platform canopy
  for (const pu of [-hu + 0.15, hu - 0.15]) f.box(s, pu, 0.064, platMidV, 0.026, 0.122, 0.036, terra);
  f.rbox(s, -hu + 0.05, platV0 + 0.012, hu - 0.05, platV1 - 0.012, 0.186, 0.018, terra, { top: roofCol });
  f.rbox(s, -hu + 0.046, platV0 + 0.006, hu - 0.046, platV0 + 0.014, 0.188, 0.014, teal);
  // Streamline glazed skylight ribbon running along platform canopy
  const decoPlatGl = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
  f.rbox(c.g, -hu + 0.1, platMidV - 0.028, hu - 0.1, platMidV + 0.028, 0.208, 0.014, decoPlatGl, { e: on ? 0.18 : 0 });
  // Terracotta & bronze concourse on -v with recessed membrane roof & streamline skylight
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, {
    wall: terra,
    trim: bronze,
    roof: roofCol,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
    office: true,
  }, seed);
  recessedRoofMembrane(c, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.018, 0.016, terra, rgb('#a4684e'));
  ringBand(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY - 0.038, 0.018, 0.014, teal);

  // Asymmetric Art Deco stepped clock pylon on -u (distinct centroid in all 4 rotations)
  const pU = -Math.min(hu - 0.16, 0.14);
  f.rbox(s, pU - 0.065, hV0 + 0.016, pU + 0.065, hV1 - 0.016, topY + 0.006, 0.14, terra);
  f.rbox(m, pU - 0.042, hV0 + 0.028, pU + 0.042, hV1 - 0.028, topY + 0.146, 0.055, bronze);
  clockFace(f, pU, hV1 - 0.014, 0, 1, topY + 0.092, 0.028, on);
  // Streamline rooftop skylight on +u half of concourse
  if (hu >= 0.48) {
    roofSkylight(c, Math.min(hu - 0.18, 0.14), (hV0 + hV1) * 0.5, topY + 0.006, 0.16, Math.max(0.08, (hV1 - hV0) * 0.42), 0.032, terra, GLASS_TEAL, COOL_LIT, 0.19);
  }
  detail(f, () => {
    // Bronze streamline vertical fins on the pylon
    for (const du of [-0.046, 0.046]) {
      f.box(m, pU + du, topY + 0.02, hV1 - 0.012, 0.008, 0.115, 0.008, bronze);
    }
  });
  if (on) {
    // Glowing steady Deco station marquee & pylon accent fin
    f.box(e, 0.08, 0.12, hV1 + 0.012, 0.14, 0.022, 0.008, WARM_GLOW, { e: 2.8 });
    f.box(e, pU, topY + 0.201, (hV0 + hV1) * 0.5, 0.014, 0.024, 0.014, WARM_GLOW, { e: 2.8 });
  }
  if (!boarded) {
    bench(f, 0, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, P.steel, teal, 0);
  finishTrainStation(lot);
}

/** 24. Alpine Timber Chalet Depot: stone plinth, timber-framed station with overhanging gable roof & timber platform shelter. */
function buildTrainAlpineChalet(lot: Lot): void {
  const c = mkC(lot, 223);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[2]), cedar = wc(CEDAR), timber = wc(P.timber), roofCol = wc(P.terracottaDark), lightWood = wc(P.woodLight);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, stone, ROAD_YELLOW);

  // Heavy timber-truss platform shelter with decorative timber brackets
  for (const pu of [-hu + 0.14, 0, hu - 0.14]) {
    f.box(s, pu, 0.064, platMidV, 0.022, 0.118, 0.022, timber);
    detail(f, () => {
      f.box(s, pu, 0.164, platMidV, 0.054, 0.014, 0.014, lightWood);
    });
  }
  pitchedRoof(f, -hu + 0.05, platV0 + 0.01, hu - 0.05, platV1 - 0.01, 0.182, 0.068, roofCol, { kind: 'gable', overhang: 0.016, trim: lightWood, gableWall: cedar });
  // Alpine platform ridge lantern skylight
  const alpPlatGl = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  f.rbox(c.g, -hu + 0.14, platMidV - 0.022, hu - 0.14, platMidV + 0.022, 0.252, 0.014, alpPlatGl, { e: on ? 0.34 : 0 });

  // Alpine chalet station house on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const gTop = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 1, {
    wall: stone,
    trim: timber,
    roof: roofCol,
    bayW: 0.15,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed);
  const topY = windowedBlock(f, -hu + 0.062, hV0 + 0.006, hu - 0.062, hV1 - 0.006, gTop, 1, {
    wall: cedar,
    trim: lightWood,
    roof: roofCol,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    entrance: false,
  }, seed + 17);
  pitchedRoof(f, -hu + 0.052, hV0, hu - 0.052, hV1, topY, 0.118, roofCol, { kind: 'gable', overhang: 0.024, dormers: 1, lit: activeLit, seed, trim: lightWood, gableWall: cedar });
  // Stone chimney on -u end balancing the bell-clock turret
  roofChimney(c, -hu + 0.14, (hV0 + hV1) * 0.5, topY + 0.04, 0.03, 0.092, stone, wc(P.limestone[0]));
  // Trackside alpine wooden balcony railing & flowerbox accent
  detail(f, () => {
    f.rbox(s, -hu + 0.09, hV1 - 0.004, hu - 0.09, hV1 + 0.022, gTop + 0.004, 0.01, lightWood);
    f.rbox(s, -hu + 0.09, hV1 + 0.016, hu - 0.09, hV1 + 0.022, gTop + 0.014, 0.022, timber);
  });

  // Asymmetric alpine bell-clock turret on +u end (distinct centroid in all 4 rotations)
  const tU = Math.min(hu - 0.16, 0.15);
  f.box(s, tU, topY + 0.02, (hV0 + hV1) * 0.5, 0.1, 0.11, 0.1, cedar);
  f.cyl(s, tU, topY + 0.13, (hV0 + hV1) * 0.5, 0.072, 0.065, roofCol, 4, 0.005);
  f.cyl(m, tU, topY + 0.195, (hV0 + hV1) * 0.5, 0.004, 0.036, P.gold, 5, 0.001);
  clockFace(f, tU, (hV0 + hV1) * 0.5 + 0.052, 0, 1, topY + 0.08, 0.024, on);
  if (!boarded) {
    bench(f, -0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.082, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.082, on);
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, timber, cedar, -0.12);
  finishTrainStation(lot);
}

/** 25. Contemporary Glass-Canopy Hub: white-concrete concourse, cantilevered steel-and-glass canopy & departure totem. */
function buildTrainContemporaryHub(lot: Lot): void {
  const c = mkC(lot, 227);
  const { f, s, g, m, e, hu, hv, boarded, on, wc, seed } = c;
  const white = wc(P.white), silver = wc(P.steel), zinc = wc(ZINC_ROOF), teal = wc(AQUA_PANEL), iron = wc(DARK_IRON);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.concrete[1]), ROAD_YELLOW);

  // Cantilevered steel-and-glass platform canopy with structural ribs
  for (const pu of [-hu + 0.16, hu - 0.16]) {
    f.cyl(m, pu, 0.064, platMidV, 0.012, 0.13, silver, 6);
  }
  const canGl = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
  f.rbox(m, -hu + 0.045, platV0 + 0.01, hu - 0.045, platV1 - 0.01, 0.194, 0.012, silver);
  f.rbox(g, -hu + 0.06, platV0 + 0.022, hu - 0.06, platV1 - 0.022, 0.206, 0.014, canGl, { e: on ? 0.18 : 0 });
  detail(f, () => {
    const ribs = Math.max(3, Math.round((hu * 2 - 0.16) / 0.2));
    for (let i = 0; i <= ribs; i++) {
      const ru = -hu + 0.08 + ((hu * 2 - 0.16) * i) / ribs;
      f.rbox(m, ru - 0.004, platV0 + 0.014, ru + 0.004, platV1 - 0.014, 0.221, 0.005, silver);
    }
  });

  // Sleek glazed contemporary concourse hall on -v with structural curtain-wall mullions
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  const hallH = FLOOR_H * 1.9;
  f.rbox(g, -hu + 0.06, hV0 + 0.008, hu - 0.06, hV1 - 0.008, 0.008, hallH, glCol, { e: on ? 0.18 : 0 });
  detail(f, () => {
    const cols = Math.max(3, Math.round((hu * 2 - 0.16) / 0.18));
    for (let i = 0; i <= cols; i++) {
      const mu = -hu + 0.068 + ((hu * 2 - 0.136) * i) / cols;
      f.box(m, mu, 0.008, hV1 - 0.004, 0.008, hallH, 0.008, silver);
      f.box(m, mu, 0.008, hV0 + 0.004, 0.008, hallH, 0.008, silver);
    }
  });
  const roofY = 0.008 + hallH;
  f.rbox(s, -hu + 0.045, hV0 - 0.004, hu - 0.045, hV1 + 0.004, roofY, 0.022, white, { top: zinc });
  recessedRoofMembrane(c, -hu + 0.045, hV0 - 0.004, hu - 0.045, hV1 + 0.004, roofY + 0.022, 0.014, 0.014, white, rgb('#678f96'));

  // Asymmetric iconic steel-and-teal transit portal arch on -u (distinct centroid in all 4 rotations)
  const aU = -Math.min(hu - 0.16, 0.15);
  f.rbox(s, aU - 0.08, hV0 - 0.012, aU + 0.08, hV1 + 0.012, roofY + 0.028, 0.085, teal);
  if (on) {
    f.rbox(e, aU - 0.072, hV1 + 0.012, aU + 0.072, hV1 + 0.016, roofY + 0.095, 0.01, rgb('#9ae6ff'), { e: 2.75 });
  }
  clockFace(f, aU, hV1 + 0.014, 0, 1, roofY + 0.062, 0.026, on);
  // Rooftop glass atrium skylight on +u half of concourse
  if (hu >= 0.48) {
    roofSkylight(c, Math.min(hu - 0.17, 0.15), (hV0 + hV1) * 0.5, roofY + 0.028, 0.15, Math.max(0.08, (hV1 - hV0) * 0.42), 0.032, silver, GLASS_TEAL, COOL_LIT, 0.18);
  }

  // Illuminated departure display totem + platform details
  if (!boarded) {
    bench(f, 0.14, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
    detail(f, () => {
      f.box(m, -0.06, 0.064, platMidV, 0.016, 0.105, 0.016, silver);
      f.box(m, -0.06, 0.125, platMidV, 0.082, 0.036, 0.016, iron);
      if (on) f.box(e, -0.06, 0.13, platMidV + 0.009, 0.068, 0.024, 0.004, rgb('#7ed8ff'), { e: 2.8 });
    });
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, silver, teal, 0.14);
  void seed;
  finishTrainStation(lot);
}

/** 26. Japanese Timber & Courtyard Academy: cedar timber-frame eaves, plaster walls, engawa veranda, stone toro lanterns & cherry-blossom courtyard. */
function buildSchoolJapanese(lot: Lot): void {
  const c = mkC(lot, 223);
  const { f, s, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const plaster = wc(rgb('#f0eadb')), cedar = wc(CEDAR), slate = wc(SLATE_LIFT), stone = wc(P.limestone[1]);
  const blossom = wc(rgb('#f0a8b8')), warmLit = wc(WARM_GLOW), gold = wc(P.gold);
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.gravel), curb: stone, h: 0.008 });
  // Front lawn + school playground court along +v (spaced cleanly to leave a landscaped engawa forecourt)
  const courtV0 = Math.max(0.12, hv * 0.24);
  const courtV1 = hv - 0.05;
  if (courtV1 - courtV0 > 0.13) {
    schoolCourtYard(c, -hu + 0.06, courtV0, hu - 0.06, courtV1, py, rgb('#789464'));
  }
  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.06, v1 = courtV0 - 0.14;
  const spanU = u1 - u0, spanV = Math.max(0.22, v1 - v0);
  const midU = (u0 + u1) * 0.5, midV = (v0 + v1) * 0.5;
  plinth(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, py, 0.024, stone);
  const baseY = py + 0.024;
  const roofY = windowedBlock(f, u0, v0, u1, v1, baseY, 2, {
    wall: plaster,
    trim: cedar,
    roof: slate,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  // Signature warm cedar timber posts + engawa wooden veranda deck cleanly proud of stone plinth
  const pentY = baseY + FLOOR_H * 0.96;
  f.rbox(s, u0 - 0.015, v1 + 0.013, u1 + 0.015, v1 + 0.052, py + 0.004, 0.018, cedar);
  // Stepped granite veranda entry stones (kutsu-nugi-ishi) leading out from central karahafu entry
  f.rbox(s, midU - 0.064, v1 + 0.053, midU + 0.064, v1 + 0.080, py + 0.003, 0.012, stone);
  f.rbox(s, midU - 0.048, v1 + 0.083, midU + 0.048, v1 + 0.108, py + 0.003, 0.007, shade(stone, 1.06));
  detail(f, () => {
    const posts = Math.max(3, Math.round(spanU / 0.14));
    for (let i = 0; i <= posts; i++) {
      const pu = u0 + (spanU * i) / posts;
      f.box(s, pu, py + 0.022, v1 + 0.044, 0.01, pentY - (py + 0.022), 0.01, cedar);
    }
    // Lower veranda pent roof canopy (strictly between ground and 2nd floor windows)
    f.rbox(s, u0 - 0.02, v1 + 0.006, u1 + 0.02, v1 + 0.058, pentY, 0.014, slate, { top: shade(slate, 1.12) });
  });
  // Overhanging Japanese hipped-gable roof with pale cedar eave soffit fascia
  const hipH = Math.min(0.16, spanV * 0.42);
  f.rbox(s, u0 - 0.03, v0 - 0.03, u1 + 0.03, v1 + 0.03, roofY, 0.016, cedar);
  pitchedRoof(f, u0 - 0.032, v0 - 0.032, u1 + 0.032, v1 + 0.032, roofY + 0.016, hipH, slate, { kind: 'hip', overhang: 0 });
  // Crisp white ridge beam + sculpted upturned onigawara end-caps & gilded shachihoko ridge finials
  const ridgeY = roofY + 0.016 + hipH;
  const ridgeLen = Math.max(0.16, Math.min(spanU * 0.48, Math.abs(spanU - spanV) + 0.06));
  f.box(s, midU, ridgeY, midV, ridgeLen, 0.014, 0.016, wc(P.white));
  f.cyl(m, midU, ridgeY + 0.014, midV, 0.011, 0.012, gold, 6, 0.005);
  for (const side of [-1, 1]) {
    const ru = midU + side * (ridgeLen * 0.5 + 0.009);
    f.box(s, ru, ridgeY - 0.004, midV, 0.022, 0.026, 0.026, slate);
    f.box(m, ru, ridgeY + 0.022, midV, 0.012, 0.015, 0.012, gold);
    f.cyl(m, ru + side * 0.005, ridgeY + 0.037, midV, 0.007, 0.014, gold, 6, 0.002);
  }
  // Central entrance karahafu gable porch + cedar columns & warm hanging paper lantern
  const pW = Math.min(0.15, spanU * 0.28);
  const porchY = baseY + FLOOR_H * 1.14;
  f.box(s, midU, porchY, v1 + 0.056, pW + 0.026, 0.012, 0.044, cedar);
  f.gable(s, midU, porchY + 0.012, v1 + 0.056, pW + 0.034, 0.050, 0.034, slate, false, 0.006);
  detail(f, () => {
    for (const side of [-1, 1]) {
      f.box(s, midU + side * (pW * 0.5 + 0.006), py + 0.003, v1 + 0.064, 0.011, porchY - (py + 0.003), 0.011, cedar);
    }
    f.box(s, midU, porchY + 0.046, v1 + 0.056, 0.012, 0.010, 0.048, wc(P.white));
  });
  if (on) {
    f.box(e, midU, baseY + FLOOR_H * 0.78, v1 + 0.056, 0.024, 0.022, 0.02, warmLit, { e: 2.75 });
  } else {
    f.box(s, midU, baseY + FLOOR_H * 0.78, v1 + 0.056, 0.022, 0.020, 0.018, plaster);
  }
  // Courtyard stone planter with flowering cherry-blossom tree & traditional sculpted stone toro lantern(s)
  if (!boarded && hu >= 0.42) {
    const cu = -hu + 0.11, cv = v1 + 0.092;
    f.cyl(s, cu, py + 0.003, cv, 0.036, 0.02, stone, 8);
    f.cyl(s, cu, py + 0.023, cv, 0.009, 0.072, cedar, 5);
    f.cyl(s, cu, py + 0.086, cv, 0.044, 0.034, blossom, 8, 0.028);
    f.cyl(s, cu + 0.016, py + 0.106, cv - 0.01, 0.03, 0.026, shade(blossom, 1.08), 7, 0.012);
    // Traditional Japanese stone toro courtyard lantern(s) flanking the stepped veranda entry
    const toroUs = hu >= 0.7 ? [midU - pW * 0.5 - 0.09, midU + pW * 0.5 + 0.09] : [midU + pW * 0.5 + 0.085];
    for (const tu of toroUs) {
      const tv = v1 + 0.092;
      f.cyl(s, tu, py + 0.003, tv, 0.021, 0.010, stone, 6);
      f.cyl(s, tu, py + 0.013, tv, 0.011, 0.038, shade(stone, 0.94), 6, 0.009);
      f.cyl(s, tu, py + 0.051, tv, 0.019, 0.008, stone, 6);
      if (on) {
        f.box(e, tu, py + 0.059, tv, 0.018, 0.020, 0.018, warmLit, { e: 2.75 });
      } else {
        f.box(s, tu, py + 0.059, tv, 0.016, 0.020, 0.016, plaster);
      }
      f.cyl(s, tu, py + 0.079, tv, 0.030, 0.020, stone, 6, 0.006);
      detail(f, () => {
        f.cyl(s, tu, py + 0.099, tv, 0.007, 0.010, shade(stone, 1.08), 6, 0.002);
      });
    }
    flagPole(f, hu - 0.075, v1 + 0.092, py, 0.16, lot.civCol);
    bikeRack(c, hu - 0.165, v1 + 0.092, py);
  }
}

/** 27. Nordic Biophilic Healing Pavilion Hospital: cedar fins, warm glass conservatory atrium, lush healing roof garden, skylight monitor & helipad. */
function buildHospitalNordic(lot: Lot): void {
  lot.f.plain = true;
  const c = mkC(lot, 227);
  const { f, s, g, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const lime = wc(BUFF_LIME), white = wc(P.white), cedar = wc(CEDAR), turf = wc(TURF_ROOF);
  const shrubA = wc(P.hedge), shrubB = wc(rgb('#4d8842'));
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const laneV0 = hv - 0.15, laneV1 = hv - 0.04;
  hospitalEmergencyYard(c, laneV0, laneV1, py);

  const u0 = -hu + 0.07, u1 = hu - 0.07, v0 = -hv + 0.06, v1 = Math.min(0.18, laneV0 - 0.05);
  const spanU = u1 - u0;
  const midU = (u0 + u1) * 0.5;
  plinth(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, py, 0.02, wc(P.limestone[2]));
  const baseY = py + 0.02;

  // Lower biophilic clinic podium spanning full width with framed green healing roof terrace
  const podTop = windowedBlock(f, u0, v0, u1, v1, baseY, 2, {
    wall: lime,
    trim: white,
    roof: white,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  const podH = podTop - baseY;
  // Framed crisp white parapet + lush planted green healing roof garden on the +u terrace half
  const splitU = u0 + spanU * 0.54;
  parapet(f, splitU + 0.008, v0, u1, v1, podTop, 0.018, 0.014, white);
  f.flat(s, splitU + 0.024, v0 + 0.016, u1 - 0.016, v1 - 0.016, podTop + 0.004, turf);
  const terU0 = splitU + 0.028, terU1 = u1 - 0.020;
  const terSpanU = terU1 - terU0;
  const tu = (terU0 + terU1) * 0.5;
  const tv = (v0 + v1) * 0.5;
  // Cedar boardwalk path & lush planted shrub clusters visible across zoom levels
  f.rbox(s, tu - 0.028, v0 + 0.036, tu + 0.028, v1 - 0.036, podTop + 0.006, 0.006, cedar);
  const shrubOffU = Math.min(0.095, terSpanU * 0.28);
  const shrubOffV = Math.min(0.16, (v1 - v0) * 0.27);
  for (const su of [-1, 1]) {
    for (const sv of [-1, 1]) {
      const pu = tu + su * shrubOffU;
      const pv = tv + sv * shrubOffV;
      const col = (su + sv === 0) ? shrubA : shrubB;
      f.dome(s, pu, podTop + 0.006, pv, 0.032, col, 6, 3, 1.15);
      detail(f, () => {
        f.dome(s, pu - su * 0.02, podTop + 0.006, pv - sv * 0.022, 0.020, shade(col, 1.12), 5, 3, 1.1);
      });
    }
  }
  // Open cedar healing pergola + terrace bollard lantern + south cedar shading fins
  detail(f, () => {
    const pgHW = Math.min(0.075, terSpanU * 0.28);
    const pgHV = Math.min(0.075, (v1 - v0) * 0.14);
    for (const du of [-pgHW, pgHW]) {
      for (const dv of [-pgHV, pgHV]) {
        f.box(s, tu + du, podTop + 0.012, tv + dv, 0.009, 0.064, 0.009, cedar);
      }
    }
    for (let i = 0; i < 4; i++) {
      const sv = tv - pgHV + (pgHV * 2 * i) / 3;
      f.box(s, tu, podTop + 0.076, sv, pgHW * 2 + 0.024, 0.008, 0.009, cedar);
    }
    f.box(s, tu, podTop + 0.012, tv, pgHW * 1.1, 0.016, 0.024, wc(P.woodLight));
    // Warm terrace lantern bollard on south edge of healing garden
    f.cyl(m, tu, podTop + 0.012, v1 - 0.052, 0.006, 0.024, wc(DARK_IRON), 6);
    if (on) {
      f.cyl(e, tu, podTop + 0.036, v1 - 0.052, 0.007, 0.012, WARM_GLOW, 6, 0.007, undefined, 2.75);
    } else {
      f.cyl(m, tu, podTop + 0.036, v1 - 0.052, 0.007, 0.010, P.steel, 6);
    }
    // Warm cedar vertical sun-shading fins along the south podium facade
    const fins = Math.max(4, Math.round(spanU / 0.11));
    for (let i = 1; i < fins; i++) {
      const fu = u0 + (spanU * i) / fins;
      f.box(s, fu, baseY + 0.012, v1 + 0.005, 0.008, podH - 0.024, 0.01, cedar);
    }
  });

  // Upper sleek Nordic ward tower on the -u half with crisp skylight monitor & rooftop helipad
  const towU0 = u0 + 0.01, towU1 = splitU - 0.006, towV0 = v0 + 0.01, towV1 = v1 - 0.01;
  const towMidU = (towU0 + towU1) * 0.5;
  const towSpanU = towU1 - towU0;
  const towTop = windowedBlock(f, towU0, towV0, towU1, towV1, podTop + 0.004, 2, {
    wall: white,
    trim: cedar,
    roof: wc(ZINC_ROOF),
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
    office: true,
  }, seed + 17);
  const towH = towTop - (podTop + 0.004);
  recessedRoofMembrane(c, towU0, towV0, towU1, towV1, towTop, 0.016, 0.014, white);
  const padR = Math.min(0.10, (towSpanU - 0.08) * 0.42, (towV1 - towV0 - 0.08) * 0.34);
  const padV = towV1 - 0.048 - padR;
  if (padR >= 0.045) {
    rooftopHelipad(c, towMidU, padV, towTop + 0.004, padR);
  }
  // Crisp glazed skylight monitor on north (-v) half of ward tower roof cleanly clear of helipad
  const skyMaxV = padV - padR - 0.032;
  const skyAvailV = skyMaxV - (towV0 + 0.034);
  if (skyAvailV >= 0.075) {
    const skySU = Math.min(0.28, towSpanU * 0.64);
    const skySV = Math.min(0.115, skyAvailV * 0.72);
    const skyV = towV0 + 0.034 + skyAvailV * 0.5;
    roofSkylight(c, towMidU, skyV, towTop + 0.006, skySU, skySV, 0.040, white, GLASS_TEAL, COOL_LIT, 0.20);
    f.box(s, towMidU, towTop + 0.046, skyV, skySU - 0.008, 0.007, 0.012, cedar);
  }

  // Sunlit warm-glowing glazed conservatory entrance atrium & illuminated red-cross medical crest
  const atU0 = midU - Math.min(0.14, spanU * 0.19);
  const atU1 = midU + Math.min(0.14, spanU * 0.19);
  const glCol = dayGlassTint(GLASS_TEAL, WARM_LIT, on, 0.15);
  const atH = FLOOR_H * 1.15;
  f.rbox(g, atU0, v1 + 0.004, atU1, v1 + 0.042, baseY, atH, glCol, { e: on ? 0.38 : 0 });
  f.rbox(s, atU0 - 0.012, v1 + 0.002, atU1 + 0.012, v1 + 0.062, baseY + atH, 0.018, white, { top: cedar });
  detail(f, () => {
    // Crisp vertical cedar conservatory mullions proud of glass + warm entrance sconces
    for (const mu of [atU0 + 0.006, midU - 0.045, midU + 0.045, atU1 - 0.006]) {
      f.box(s, mu, baseY + 0.004, v1 + 0.045, 0.007, atH - 0.008, 0.006, cedar);
    }
    f.box(s, midU, baseY + atH * 0.56, v1 + 0.045, atU1 - atU0 - 0.008, 0.006, 0.006, cedar);
    for (const side of [-1, 1]) {
      const lu = midU + side * 0.068;
      if (on) {
        f.box(e, lu, baseY + atH * 0.72, v1 + 0.049, 0.011, 0.014, 0.008, WARM_GLOW, { e: 2.75 });
      } else {
        f.box(m, lu, baseY + atH * 0.72, v1 + 0.049, 0.011, 0.014, 0.008, wc(DARK_IRON));
      }
    }
  });
  if (on) {
    f.rbox(e, atU0 + 0.006, v1 + 0.056, atU1 - 0.006, v1 + 0.064, baseY + atH + 0.004, 0.008, WARM_GLOW, { e: 2.75 });
  }
  // Crisp white-backed Red Cross emblem that glows steadily at night (zero emissive when dark!)
  const crossSize = Math.min(0.082, towSpanU * 0.24);
  const cr = crossSize * 0.5, arm = crossSize * 0.17, backW = crossSize * 0.62;
  const crossY = podTop + towH * 0.56;
  f.rbox(s, towMidU - backW, towV1 + 0.013, towMidU + backW, towV1 + 0.020, crossY - backW, backW * 2, white);
  const crossBat = on ? e : s;
  const crossOpt = on ? { e: 2.75 } : {};
  f.rbox(crossBat, towMidU - arm, towV1 + 0.020, towMidU + arm, towV1 + 0.027, crossY - cr, crossSize, AMBULANCE_RED, crossOpt);
  f.rbox(crossBat, towMidU - cr, towV1 + 0.020, towMidU - arm - 0.001, towV1 + 0.027, crossY - arm, arm * 2, AMBULANCE_RED, crossOpt);
  f.rbox(crossBat, towMidU + arm + 0.001, towV1 + 0.020, towMidU + cr, towV1 + 0.027, crossY - arm, arm * 2, AMBULANCE_RED, crossOpt);
  if (!boarded) {
    planterBox(c, atU0 - 0.036, v1 + 0.034, py, 0.036, 0.032, cedar);
    planterBox(c, atU1 + 0.036, v1 + 0.034, py, 0.036, 0.032, cedar);
    lampPost(f, u0 + 0.04, v1 + 0.045, py, 0.09, on);
    lampPost(f, u1 - 0.04, v1 + 0.045, py, 0.09, on);
  }
}

/** 28. Dutch Step-Gable Brick Firehouse: stepped brick gable with white keystone trim, chimney, arched bay lintels & open brass-bell turret. */
function buildFireDutchGable(lot: Lot): void {
  const c = mkC(lot, 229);
  const { f, s, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const brick = wc(rgb('#a44234')), white = wc(P.white), slate = wc(SLATE_LIFT), gold = wc(P.gold);
  const stoneKey = wc(P.limestone[0]);
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.paving), 0, 0.008);
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.07, v1 = Math.min(0.14, hv - 0.2);
  const spanU = u1 - u0;
  const midU = (u0 + u1) * 0.5;
  const bayCount = spanU >= 0.58 ? 2 : 1;
  const bayHW = Math.min(0.09, spanU / (bayCount * 3.1));
  const bays = bayCount === 2 ? [midU - spanU * 0.24, midU + spanU * 0.24] : [midU];

  plinth(f, u0 - 0.01, v0 - 0.01, u1 + 0.01, v1 + 0.01, 0.008, 0.022, wc(P.limestone[2]));
  const baseY = 0.03;
  const roofY = windowedBlock(f, u0, v0, u1, v1, baseY, 2, {
    wall: brick,
    trim: white,
    roof: slate,
    bayW: 0.13,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  const wallH = roofY - baseY;
  // Twin red apparatus bay doors crowned with proud stepped white arch lintels & projecting keystones
  for (const bu of bays) {
    f.rbox(s, bu - bayHW - 0.012, v1 + 0.002, bu + bayHW + 0.012, v1 + 0.014, baseY, FLOOR_H * 0.88, white);
    f.rbox(s, bu - bayHW, v1 + 0.014, bu + bayHW, v1 + 0.022, baseY, FLOOR_H * 0.88, FIRE_RED);
    // Proud stepped limestone arch lintel & central keystone over bay door
    f.rbox(s, bu - bayHW - 0.016, v1 + 0.014, bu + bayHW + 0.016, v1 + 0.025, baseY + FLOOR_H * 0.88, 0.014, white);
    f.rbox(s, bu - bayHW * 0.68, v1 + 0.014, bu + bayHW * 0.68, v1 + 0.024, baseY + FLOOR_H * 0.88 + 0.014, 0.012, stoneKey);
    f.rbox(s, bu - 0.013, v1 + 0.025, bu + 0.013, v1 + 0.031, baseY + FLOOR_H * 0.88 - 0.002, 0.030, white);
    detail(f, () => {
      // Glazed upper bay transom panes
      const glCol = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
      f.rbox(c.g, bu - bayHW + 0.012, v1 + 0.022, bu + bayHW - 0.012, v1 + 0.026, baseY + FLOOR_H * 0.56, FLOOR_H * 0.22, glCol, { e: on ? 0.36 : 0 });
    });
  }
  baySconces(c, bays, bayHW, v1 + 0.016, baseY + FLOOR_H * 0.65);

  // Steeply pitched slate roof + balancing brick chimney stack on +u slope
  const roofH = Math.min(0.18, spanU * 0.26);
  pitchedRoof(f, u0 + 0.01, v0, u1 - 0.01, v1 - 0.02, roofY, roofH, slate, { kind: 'gable', ridgeU: false, overhang: 0.01 });
  roofChimney(c, u1 - 0.085, (v0 + v1) * 0.5 - 0.03, roofY + 0.036, 0.034, 0.125, brick, white);

  // Signature 4-tier stepped Dutch brick gable on +v with white stone coping, step finials & pediment keystone crown
  const steps = 4;
  const sh = (roofH + 0.04) / steps;
  let topSw = spanU;
  for (let i = 0; i < steps; i++) {
    const frac = i / steps;
    const sw = spanU * (1 - frac * 0.72);
    topSw = sw;
    const sy = roofY + i * sh;
    f.box(s, midU, sy, v1 - 0.01, sw, sh, 0.026, brick);
    f.box(s, midU, sy + sh, v1 - 0.01, sw + 0.014, 0.007, 0.032, white);
    detail(f, () => {
      for (const side of [-1, 1]) {
        const fu = midU + side * (sw * 0.5 - 0.004);
        f.box(s, fu, sy + sh + 0.007, v1 - 0.01, 0.016, 0.012, 0.022, stoneKey);
      }
    });
  }
  const peakY = roofY + steps * sh + 0.007;
  f.box(s, midU, peakY, v1 - 0.01, topSw * 0.62, 0.018, 0.034, white);
  f.box(s, midU, peakY + 0.004, v1 + 0.009, 0.018, 0.022, 0.007, stoneKey);
  f.cyl(m, midU, peakY + 0.018, v1 - 0.01, 0.010, 0.010, gold, 6);
  f.cyl(m, midU, peakY + 0.028, v1 - 0.01, 0.004, 0.024, gold, 5, 0.001);
  // White stone oculus medallion surround & clock face on the gable
  f.box(s, midU, roofY + roofH * 0.52 - 0.03, v1 + 0.005, 0.056, 0.06, 0.004, white);
  clockFace(f, midU, v1 + 0.008, 0, 1, roofY + roofH * 0.52, 0.024, on);

  // Corner hose-drying turret on -u / -v with open arched belfry & gleaming cast-brass fire bell inside
  const tu = u0 + 0.065, tv = v0 + 0.065;
  const turH = wallH + roofH + 0.14;
  const belfryBaseY = baseY + turH - 0.058;
  f.box(s, tu, baseY, tv, 0.105, belfryBaseY - baseY, 0.105, brick);
  f.box(s, tu, belfryBaseY, tv, 0.118, 0.010, 0.118, white);
  // Open 4-pier belfry chamber housing the gleaming brass fire bell
  for (const [du, dv] of [[-0.04, -0.04], [0.04, -0.04], [-0.04, 0.04], [0.04, 0.04]]) {
    f.box(s, tu + du, belfryBaseY + 0.010, tv + dv, 0.020, 0.048, 0.020, brick);
  }
  f.box(m, tu, belfryBaseY + 0.048, tv, 0.064, 0.007, 0.010, wc(DARK_IRON));
  f.cyl(m, tu, belfryBaseY + 0.020, tv, 0.022, 0.026, gold, 10, 0.009);
  detail(f, () => {
    f.cyl(m, tu, belfryBaseY + 0.013, tv, 0.006, 0.007, shade(gold, 0.85), 6);
  });
  if (on) {
    f.box(e, tu, belfryBaseY + 0.052, tv, 0.024, 0.005, 0.024, WARM_GLOW, { e: 2.75 });
  }
  f.box(s, tu, baseY + turH, tv, 0.122, 0.012, 0.122, white);
  f.cyl(s, tu, baseY + turH + 0.012, tv, 0.058, 0.078, slate, 4, 0.006);
  f.cyl(m, tu, baseY + turH + 0.090, tv, 0.008, 0.032, gold, 6, 0.002);
  if (on) {
    f.box(e, tu, belfryBaseY - 0.028, tv + 0.055, 0.024, 0.022, 0.008, BEACON, { e: 2.85 });
  }
  if (!boarded) {
    fireStationYard(c, bays, bayHW, v1 + 0.024);
  }
}

/** 29. Mediterranean Archway Constabulary: warm travertine arcade, terracotta parapet tiles, framed arched doorway, watch cupola & courtyard planters. */
function buildPoliceMediterranean(lot: Lot): void {
  const c = mkC(lot, 233);
  const { f, s, m, e, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const trav = wc(CREAM_TERRA), terra = wc(P.terracotta), iron = wc(DARK_IRON), white = wc(P.white);
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + 0.08, u1 = hu - 0.08, v0 = -hv + 0.07, v1 = Math.min(0.12, hv - 0.22);
  const spanU = u1 - u0, spanV = Math.max(0.22, v1 - v0);
  const midU = (u0 + u1) * 0.5, midV = (v0 + v1) * 0.5;
  plinth(f, u0 - 0.012, v0 - 0.012, u1 + 0.012, v1 + 0.012, py, 0.024, wc(P.limestone[2]));
  const baseY = py + 0.024;
  const roofY = windowedBlock(f, u0, v0, u1, v1, baseY, 2, {
    wall: trav,
    trim: white,
    roof: terra,
    bayW: 0.14,
    lit: activeLit,
    boarded,
    parapet: false,
    clutter: false,
    bands: false,
    entrance: false,
  }, seed);
  // Framed arched doorway recess centered inside the ground-floor loggia
  f.rbox(s, midU - 0.056, v1 + 0.002, midU + 0.056, v1 + 0.014, baseY, FLOOR_H * 0.92, white);
  archFace(f, s, midU, v1 + 0.014, 0, 1, 0, 0.036, baseY + 0.004, baseY + FLOOR_H * 0.80, wc(DOOR_DARK), 0, 0.003);
  f.rbox(s, midU - 0.046, v1 + 0.014, midU + 0.046, v1 + 0.020, baseY + FLOOR_H * 0.84, 0.010, terra);
  detail(f, () => {
    if (on) {
      f.box(e, midU, baseY + FLOOR_H * 0.86, v1 + 0.026, 0.014, 0.014, 0.010, WARM_GLOW, { e: 2.75 });
    } else {
      f.box(m, midU, baseY + FLOOR_H * 0.86, v1 + 0.026, 0.014, 0.014, 0.010, iron);
    }
  });
  // Ground-floor arched stone loggia arcade projecting cleanly along +v with terracotta tile lip
  const arcDepth = 0.044;
  const arcH = FLOOR_H * 1.02;
  const nArc = Math.max(3, Math.round(spanU / 0.16));
  for (let i = 0; i <= nArc; i++) {
    const au = u0 + (spanU * i) / nArc;
    f.box(s, au, baseY, v1 + arcDepth * 0.5, 0.018, arcH, arcDepth, white);
  }
  f.rbox(s, u0 - 0.01, v1, u1 + 0.01, v1 + arcDepth + 0.012, baseY + arcH, 0.014, white);
  // Terracotta parapet accent tile coping along loggia eave & arched arcade spandrels
  f.rbox(s, u0 - 0.012, v1 + arcDepth + 0.004, u1 + 0.012, v1 + arcDepth + 0.020, baseY + arcH + 0.014, 0.010, terra);
  detail(f, () => {
    for (let i = 0; i < nArc; i++) {
      const bayMid = u0 + (spanU * (i + 0.5)) / nArc;
      f.box(s, bayMid, baseY + arcH - 0.018, v1 + arcDepth - 0.004, (spanU / nArc) - 0.018, 0.018, 0.012, trav);
      f.box(s, bayMid, baseY + arcH - 0.016, v1 + arcDepth + 0.005, 0.014, 0.016, 0.005, white);
    }
    // Wrought-iron balcony railing atop the loggia (cleanly above terracotta lip at baseY + arcH + 0.024)
    const railBase = baseY + arcH + 0.024;
    f.box(m, midU, railBase + 0.020, v1 + arcDepth + 0.010, spanU * 0.92, 0.006, 0.006, iron);
    for (let i = 0; i <= nArc * 2; i++) {
      const bu = u0 + 0.02 + ((spanU - 0.04) * i) / (nArc * 2);
      f.box(m, bu, railBase, v1 + arcDepth + 0.010, 0.004, 0.020, 0.004, iron);
    }
  });
  // Crisp cornice + terracotta parapet tile accents + hipped roof, stucco chimney & watch cupola
  f.rbox(s, u0 - 0.020, v0 - 0.020, u1 + 0.020, v1 + 0.020, roofY, 0.010, white);
  detail(f, () => {
    // Terracotta parapet accent tile crenellations along the front & rear eave cornice
    const tileN = Math.max(4, Math.round(spanU / 0.12));
    for (let i = 0; i <= tileN; i++) {
      const tu = u0 - 0.010 + ((spanU + 0.020) * i) / tileN;
      f.box(s, tu, roofY + 0.010, v1 + 0.016, 0.024, 0.012, 0.014, terra);
      f.box(s, tu, roofY + 0.010, v0 - 0.016, 0.024, 0.012, 0.014, terra);
    }
  });
  const roofH = Math.min(0.15, spanV * 0.42);
  pitchedRoof(f, u0 - 0.022, v0 - 0.022, u1 + 0.022, v1 + 0.022, roofY + 0.010, roofH, terra, { kind: 'hip', overhang: 0 });
  roofChimney(c, u0 + 0.11, midV, roofY + 0.044, 0.032, 0.088, trav, terra);
  const cupY = roofY + 0.010 + roofH * 0.72;
  f.box(s, midU, cupY, midV, 0.115, 0.088, 0.115, white);
  f.box(s, midU, cupY + 0.088, midV, 0.126, 0.008, 0.126, terra);
  f.cyl(s, midU, cupY + 0.096, midV, 0.072, 0.056, terra, 4, 0.006);
  clockFace(f, midU, midV + 0.059, 0, 1, cupY + 0.046, 0.024, on);
  if (on) {
    f.box(e, midU, cupY + 0.152, midV, 0.022, 0.022, 0.022, rgb('#5ca8ff'), { e: 2.8 });
  } else {
    f.box(m, midU, cupY + 0.152, midV, 0.018, 0.018, 0.018, iron);
  }
  frontSteps(c, midU - 0.058, midU + 0.058, v1 + arcDepth + 0.012, 0.022, py, white);
  blueLamps(f, Math.min(0.14, spanU * 0.24), v1 + arcDepth + 0.018, py, on);
  policePatrolYard(c, v1 + arcDepth + 0.036, py);
  if (!boarded) {
    const planOff = Math.min(0.22, spanU * 0.34);
    planterBox(c, midU - planOff, v1 + arcDepth + 0.030, py, 0.042, 0.034, terra);
    planterBox(c, midU + planOff, v1 + arcDepth + 0.030, py, 0.042, 0.034, terra);
    lampPost(f, -hu + 0.065, hv - 0.05, py, 0.092, on);
    lampPost(f, hu - 0.065, hv - 0.05, py, 0.092, on);
    securityBollards(c, -0.11, 0.11, v1 + arcDepth + 0.046, py, 3, iron);
    flagPole(f, hu - 0.09, v1 + arcDepth + 0.024, py, 0.16, lot.civCol);
  }
}

/** 30. Mid-Century Folded-Plate Terminal: zig-zag pleated concrete roof with crisp fascia trim, visible clerestory glazing, schedule board & asymmetric clock fin. */
function buildTrainMidCenturyFolded(lot: Lot): void {
  const c = mkC(lot, 239);
  const { f, s, g, m, e, hu, hv, boarded, on, wc } = c;
  const conc = wc(rgb('#e4e0d5')), concDark = wc(rgb('#b8b3a6')), white = wc(P.white), teal = wc(AQUA_PANEL), iron = wc(DARK_IRON);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, conc, ROAD_YELLOW);

  // Continuous glazed mid-century concourse hall on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const spanU = hu * 2 - 0.12;
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  const hallH = FLOOR_H * 1.85;
  f.rbox(g, -hu + 0.06, hV0 + 0.008, hu - 0.06, hV1 - 0.008, 0.008, hallH, glCol, { e: on ? 0.19 : 0 });
  detail(f, () => {
    const mullions = Math.max(4, Math.round(spanU / 0.16));
    for (let i = 0; i <= mullions; i++) {
      const mu = -hu + 0.068 + ((spanU - 0.016) * i) / mullions;
      f.box(m, mu, 0.008, hV1 - 0.004, 0.008, hallH, 0.008, iron);
      f.box(m, mu, 0.008, hV0 + 0.004, 0.008, hallH, 0.008, iron);
    }
  });
  // Iconic zig-zag pleated folded-plate concrete canopy roof + crisp eave fascia edge highlight & proud clerestory glazing
  const roofBase = 0.008 + hallH;
  const pleats = Math.max(4, Math.min(8, Math.round(spanU / 0.18)));
  const pW = (spanU + 0.04) / pleats;
  // Crisp bright-white concrete eave fascia edge highlight wrapping front & rear of folded canopy
  f.rbox(s, -hu + 0.036, hV1 + 0.016, hu - 0.036, hV1 + 0.023, roofBase - 0.010, 0.012, white);
  f.rbox(s, -hu + 0.036, hV0 - 0.017, hu - 0.036, hV0 - 0.010, roofBase - 0.010, 0.012, white);
  for (let i = 0; i < pleats; i++) {
    const pu0 = -hu + 0.04 + i * pW;
    const pu1 = pu0 + pW - 0.004;
    const midP = (pu0 + pu1) * 0.5;
    // Alternating stepped concrete gable folds for dramatic mid-century silhouette
    pitchedRoof(f, pu0, hV0 - 0.01, pu1, hV1 + 0.016, roofBase, 0.056, i % 2 === 0 ? conc : shade(conc, 0.95), { kind: 'gable', ridgeU: false, overhang: 0 });
    // Crisp white folded-plate ridge-crest highlight bar along each peak
    f.rbox(s, midP - 0.005, hV0 - 0.012, midP + 0.005, hV1 + 0.018, roofBase + 0.056, 0.007, white);
    // Clerestory glass fill strictly PROUD of both front (+v) and rear (-v) concrete fold faces (zero occlusion/overlap!)
    detail(f, () => {
      f.box(g, midP, roofBase + 0.004, hV1 + 0.0195, pW * 0.62, 0.022, 0.004, glCol, { e: on ? 0.21 : 0 });
      f.box(g, midP, roofBase + 0.004, hV0 - 0.0135, pW * 0.62, 0.022, 0.004, glCol, { e: on ? 0.21 : 0 });
    });
  }

  // Cantilevered folded-edge platform canopy + bright fascia edge highlight + framed glass ridge skylight (keeps transitAd9 glazing < 0.30!)
  const canY = 0.064 + FLOOR_H * 1.24;
  f.rbox(s, -hu + 0.04, platV0 + 0.01, hu - 0.04, platV1 - 0.01, canY, 0.018, conc, { top: concDark });
  f.rbox(s, -hu + 0.036, platV0 + 0.004, hu - 0.036, platV0 + 0.010, canY + 0.002, 0.016, white);
  f.rbox(s, -hu + 0.036, platV1 - 0.010, hu - 0.036, platV1 - 0.004, canY + 0.002, 0.016, teal);
  if (on) {
    f.rbox(e, -hu + 0.08, platV0 + 0.012, hu - 0.08, platV0 + 0.018, canY - 0.006, 0.005, rgb('#9beaff'), { e: 2.75 });
  }
  f.rbox(g, -hu + 0.08, platMidV - 0.036, hu - 0.08, platMidV + 0.036, canY + 0.018, 0.018, dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14), { e: on ? 0.20 : 0 });
  const colN = Math.max(2, Math.round((hu * 2 - 0.2) / 0.34));
  detail(f, () => {
    for (let i = 0; i <= colN; i++) {
      const cu = -hu + 0.1 + ((hu * 2 - 0.2) * i) / colN;
      f.box(m, cu, 0.064, platMidV, 0.018, canY - 0.064, 0.018, iron);
    }
    // Crisp transverse white glazing ribs framing the canopy skylight
    const skyRibs = Math.max(3, Math.round((hu * 2 - 0.2) / 0.22));
    for (let i = 0; i <= skyRibs; i++) {
      const ru = -hu + 0.10 + ((hu * 2 - 0.20) * i) / skyRibs;
      f.rbox(s, ru - 0.005, platMidV - 0.038, ru + 0.005, platMidV + 0.038, canY + 0.037, 0.005, white);
    }
  });

  // Asymmetric sculptural mid-century concrete clock fin & turquoise transit totem on -u (distinct centroid in all 4 rotations)
  const finU = -Math.min(hu - 0.12, 0.16);
  const finMidV = (hV0 + hV1) * 0.5;
  const finTop = 0.008 + hallH + 0.165;
  f.box(s, finU, 0.008, finMidV, 0.048, hallH + 0.165, Math.max(0.14, (hV1 - hV0) * 0.72), conc);
  f.box(s, finU, 0.008 + hallH + 0.045, hV1 + 0.018, 0.064, 0.11, 0.02, teal);
  f.box(s, finU, 0.008 + hallH + 0.072, hV1 + 0.029, 0.056, 0.062, 0.003, white);
  clockFace(f, finU, hV1 + 0.032, 0, 1, 0.008 + hallH + 0.103, 0.025, on);
  f.cyl(m, finU, finTop + 0.010, finMidV, 0.006, 0.042, P.steel, 6, 0.002);
  if (on) {
    f.box(e, finU, finTop, finMidV, 0.056, 0.01, 0.04, rgb('#8be8ff'), { e: 2.8 });
    f.box(e, finU, finTop + 0.052, finMidV, 0.014, 0.014, 0.014, rgb('#8be8ff'), { e: 2.82 });
  } else {
    f.box(s, finU, finTop, finMidV, 0.056, 0.01, 0.04, white);
  }
  if (!boarded) {
    // Dedicated mid-century backlit departure schedule board centered in a clear left canopy bay
    const boardBay = colN >= 4 ? 1 : 0;
    const boardU = -hu + 0.1 + (boardBay + 0.5) * ((hu * 2 - 0.2) / colN);
    detail(f, () => {
      for (const du of [-0.034, 0.034]) {
        f.box(m, boardU + du, 0.064, platMidV, 0.007, 0.088, 0.007, iron);
      }
      f.box(s, boardU, 0.104, platMidV, 0.088, 0.044, 0.016, iron);
      f.box(s, boardU, 0.148, platMidV, 0.096, 0.008, 0.022, teal);
      if (on) {
        f.box(e, boardU, 0.110, platMidV + 0.010, 0.072, 0.030, 0.004, rgb('#8be8ff'), { e: 2.8 });
        f.box(e, boardU, 0.110, platMidV - 0.010, 0.072, 0.030, 0.004, rgb('#8be8ff'), { e: 2.8 });
      } else {
        f.box(s, boardU, 0.110, platMidV + 0.010, 0.072, 0.030, 0.004, wc(SLATE_LIFT));
        f.box(s, boardU, 0.110, platMidV - 0.010, 0.072, 0.030, 0.004, wc(SLATE_LIFT));
      }
    });
    bench(f, 0.14, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  stationPlatformDetails(c, platV0, platV1, platMidV, concDark, teal, 0.14);
  finishTrainStation(lot);
}

// ============================================================================
// CATALOG & SPATIALLY ANTI-CLUSTERED PICKER
// ============================================================================

/**
 * The helpers above (mkC, the yard / platform / roof helpers and palette constants) are exported for the civic catalogs in
 * catalog/. Those files import this module while this module imports them, so they may use these only inside builder
 * functions, never at their module top level.
 */
export const CIVIC_STYLE_VARIANTS: readonly CivicStyleEntry[] = [
  // Schools (6)
  { id: 'school_georgian_academy', label: 'Georgian Brick Academy', style: 'Collegiate Georgian', fn: buildSchoolGeorgian, structure: 'school', minEra: 2 },
  { id: 'school_victorian_grammar', label: 'Victorian Slate Grammar School', style: 'Victorian Gothic', fn: buildSchoolVictorian, structure: 'school', minEra: 2 },
  { id: 'school_midcentury_courtyard', label: 'Mid-Century Courtyard School', style: 'Mid-Century Modern', fn: buildSchoolMidCentury, structure: 'school', minEra: 4 },
  { id: 'school_nordic_timber', label: 'Nordic Timber Pavilion School', style: 'Nordic Contemporary', fn: buildSchoolNordic, structure: 'school', minEra: 3 },
  { id: 'school_mediterranean_cloister', label: 'Mediterranean Cloister School', style: 'Spanish Colonial Revival', fn: buildSchoolMediterranean, structure: 'school', minEra: 1 },
  { id: 'school_japanese_academy', label: 'Japanese Timber & Courtyard Academy', style: 'Japanese Timber', fn: buildSchoolJapanese, structure: 'school', minEra: 1 },
  // Hospitals (6)
  { id: 'hospital_beaux_arts', label: 'Beaux-Arts Pavilion Hospital', style: 'Beaux-Arts', fn: buildHospitalBeauxArts, structure: 'hospital', minEra: 2 },
  { id: 'hospital_art_deco_tower', label: 'Art Deco Medical Center', style: 'Art Deco', fn: buildHospitalArtDeco, structure: 'hospital', minEra: 3 },
  { id: 'hospital_alpine_sanatorium', label: 'Alpine Sun-Terrace Sanatorium', style: 'Modernist Health', fn: buildHospitalSanatorium, structure: 'hospital', minEra: 3 },
  { id: 'hospital_glass_medical', label: 'Glass Atrium Medical Tower', style: 'Contemporary Glass', fn: buildHospitalGlass, structure: 'hospital', minEra: 4 },
  { id: 'hospital_brick_infirmary', label: 'Collegiate Brick Infirmary', style: 'Heritage Brick', fn: buildHospitalBrickInfirmary, structure: 'hospital', minEra: 1 },
  { id: 'hospital_nordic_pavilion', label: 'Nordic Biophilic Healing Pavilion', style: 'Nordic Biophilic', fn: buildHospitalNordic, structure: 'hospital', minEra: 3 },
  // Fire Stations (6)
  { id: 'fire_romanesque_house', label: 'Romanesque Brick Engine House', style: 'Romanesque Revival', fn: buildFireRomanesque, structure: 'fire_station', minEra: 2 },
  { id: 'fire_art_deco_hall', label: 'Art Deco Terracotta Fire Hall', style: 'Art Deco', fn: buildFireArtDeco, structure: 'fire_station', minEra: 3 },
  { id: 'fire_midcentury_station', label: 'Mid-Century Cantilevered Firehouse', style: 'Mid-Century Modern', fn: buildFireMidCentury, structure: 'fire_station', minEra: 4 },
  { id: 'fire_alpine_brigade', label: 'Alpine Timber & Stone Firehouse', style: 'Alpine Vernacular', fn: buildFireAlpine, structure: 'fire_station', minEra: 1 },
  { id: 'fire_contemporary_glass', label: 'Glass-Bay Civic Fire Station', style: 'Contemporary Civic', fn: buildFireContemporary, structure: 'fire_station', minEra: 4 },
  { id: 'fire_dutch_gable', label: 'Dutch Step-Gable Brick Firehouse', style: 'Dutch Revival', fn: buildFireDutchGable, structure: 'fire_station', minEra: 2 },
  // Police Stations (6)
  { id: 'police_beaux_arts_precinct', label: 'Beaux-Arts Precinct House', style: 'Beaux-Arts', fn: buildPoliceBeauxArts, structure: 'police_station', minEra: 2 },
  { id: 'police_edwardian_constabulary', label: 'Edwardian Brick Constabulary', style: 'Edwardian Baroque', fn: buildPoliceEdwardian, structure: 'police_station', minEra: 2 },
  { id: 'police_art_deco_hq', label: 'Art Deco Limestone HQ', style: 'Art Deco', fn: buildPoliceArtDeco, structure: 'police_station', minEra: 3 },
  { id: 'police_modernist_precinct', label: 'Modernist Brise-Soleil Precinct', style: 'Mid-Century Modern', fn: buildPoliceModernist, structure: 'police_station', minEra: 4 },
  { id: 'police_nordic_station', label: 'Nordic Brick & Timber Station', style: 'Nordic Contemporary', fn: buildPoliceNordic, structure: 'police_station', minEra: 3 },
  { id: 'police_mediterranean_precinct', label: 'Mediterranean Archway Constabulary', style: 'Mediterranean Revival', fn: buildPoliceMediterranean, structure: 'police_station', minEra: 1 },
  // Train Stations (6)
  { id: 'train_victorian_vault', label: 'Victorian Barrel-Vault Station', style: 'Victorian Iron & Glass', fn: buildTrainVictorianVault, structure: 'train_station', minEra: 2 },
  { id: 'train_beaux_arts_union', label: 'Beaux-Arts Union Depot', style: 'Beaux-Arts', fn: buildTrainBeauxArts, structure: 'train_station', minEra: 2 },
  { id: 'train_art_deco_terminal', label: 'Art Deco Streamline Terminal', style: 'Streamline Moderne', fn: buildTrainArtDeco, structure: 'train_station', minEra: 3 },
  { id: 'train_alpine_chalet', label: 'Alpine Timber Chalet Depot', style: 'Alpine Railway', fn: buildTrainAlpineChalet, structure: 'train_station', minEra: 1 },
  { id: 'train_contemporary_hub', label: 'Contemporary Glass-Canopy Hub', style: 'Contemporary Transit', fn: buildTrainContemporaryHub, structure: 'train_station', minEra: 4 },
  { id: 'train_midcentury_folded', label: 'Mid-Century Folded-Plate Terminal', style: 'Mid-Century Modern', fn: buildTrainMidCenturyFolded, structure: 'train_station', minEra: 3 },
  // 700-design catalog wave: civic services and culture/transit catalogs of 35
  ...mottled(CIVIC_SERVICES_CATALOG),
  ...mottled(CIVIC_CULTURE_TRANSIT_CATALOG),
  ...mottled(CIVIC_SERVICES2_CATALOG),
  ...mottled(CIVIC_CULTURE_TRANSIT2_CATALOG),
  // Pride & 400 buildings wave (docs/features/pride-and-400-buildings.md)
  ...mottled(CIVIC_LEARNING2_CATALOG),
  ...mottled(CIVIC_TOWN2_CATALOG),
  ...mottled(NIGHT_VENUES2_CATALOG),
  ...mottled(PRIDE_VENUES_CATALOG),
];

export const CIVIC_STYLE_TYPES = new Set<StructureType>([
  'school',
  'hospital',
  'fire_station',
  'police_station',
  'train_station',
  // First civic style variants for these three (700-design catalog wave)
  'library',
  'courthouse',
  'post_office',
  // First style variants for these (Pride & 400 buildings wave)
  'high_school',
  'academy',
  'university',
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'pool_hall',
  'card_room',
  'nightclub',
  'gay_bar',
  'loft_apartments',
  'gallery_loft',
  'craft_market',
]);

/** Types with two or three base designs of their own; `cityMix.ts` gives them that many shares of the draw. */
export const CIVIC_BASE_SLOTS: Partial<Record<StructureType, number>> = { fire_station: 3, school: 2, hospital: 2, police_station: 2 };

const BY_TYPE = new Map<StructureType, CivicStyleEntry[]>();
for (const entry of CIVIC_STYLE_VARIANTS) {
  const list = BY_TYPE.get(entry.structure);
  if (list) list.push(entry);
  else BY_TYPE.set(entry.structure, [entry]);
}

/** The civic, transit and night-venue designs that fit a lot (`cityMix.ts` draws one). */
export function fittingCivicStyles(st: StructureType, era: number, theme: DistrictArchTheme): CivicStyleEntry[] {
  // No painted district theme has night venues of its own, so there they keep varying instead of all sharing one look.
  if (theme !== 'auto_era' && !isNightlifeVenue(st)) return [];
  return (BY_TYPE.get(st) ?? []).filter((e) => era >= e.minEra && era <= (e.maxEra ?? 5));
}

export function civicStyleSeedSalt(tx: number, ty: number): number {
  return hash01(tx, ty, 561);
}
registerCivicStyleCatalog('catalog-civic', CIVIC_STYLE_VARIANTS);
