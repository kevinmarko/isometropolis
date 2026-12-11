/**
 * Civic & Transit Architectural Style Catalog (25 distinct 3D building styles).
 *
 * Adds rich multi-era architectural variety for the 5 everyday civic/transit anchors:
 *   - Schools (5 styles): Georgian Brick Academy, Victorian Slate Grammar, Mid-Century Courtyard,
 *     Nordic Timber Pavilion, Mediterranean Cloister
 *   - Hospitals (5 styles): Beaux-Arts Pavilion, Art Deco Medical Center, Alpine Sun-Terrace Sanatorium,
 *     Glass Atrium Medical Tower, Collegiate Brick Infirmary
 *   - Fire Stations (5 styles): Romanesque Brick Engine House, Art Deco Terracotta Fire Hall,
 *     Mid-Century Cantilevered Firehouse, Alpine Timber & Stone Brigade, Glass-Bay Civic Fire Station
 *   - Police Stations (5 styles): Beaux-Arts Precinct House, Edwardian Brick Constabulary,
 *     Art Deco Limestone HQ, Modernist Brise-Soleil Precinct, Nordic Brick & Timber Station
 *   - Train Stations (5 styles): Victorian Barrel-Vault Station, Beaux-Arts Union Depot,
 *     Art Deco Streamline Terminal, Alpine Timber Chalet Depot, Contemporary Glass-Canopy Hub
 *
 * All builders obey the renderer invariants:
 *   - Merged vertex-color batches only (f.b.s / f.b.g / f.b.m / f.b.e), zero per-building meshes.
 *   - Strict lot bounds [-hu + 0.02, hu - 0.02] x [-hv + 0.02, hv - 0.02], clean across 1x1..4x4.
 *   - Zero coplanar face overlaps (distinct Y stacking >= 0.004, proud facade reliefs, clutter: false).
 *   - Strict dark-lot zero-emissive (activeLit = boarded ? 0 : lot.lit; never emit e > 0 when 0).
 *   - Daytime glass stays sleek reflective f.b.g via dayGlassTint; steady accents at e = 2.65..2.90.
 *   - Reserved random salt band: 561–579.
 */
import type { DistrictArchTheme, StructureType, Tile } from '../../types.ts';
import type { BuildingRot } from '../../sim/stationAlignment.ts';
import { hasAdjacentElevatedRoad, resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { rgb, shade, type RGB } from '../geoKit.ts';
import { archFace } from './heroKit.ts';
import { emitElevatedSkybridgeStubs, emitLotRailSegment } from './industrial.ts';
import { blueLamps, hoop, isCivicVariantOverridden, ringBand } from './civicKit.ts';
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
  fence,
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
import { stratifiedIndex } from './spatialVariety.ts';

export interface CivicStyleEntry {
  id: string;
  label: string;
  style: string;
  fn: LotBuilder;
  structure: StructureType;
  minEra: number;
  maxEra?: number;
}

const ROAD_YELLOW = rgb('#d8ac2e');
const CHALK = rgb('#ece8da');
const FIRE_RED = rgb('#c2362a');
const PATROL_BLUE = rgb('#27487f');
const AMBULANCE_RED = rgb('#d23834');
const GLASS_COOL = rgb('#5b7e96');
const GLASS_TEAL = rgb('#4a838e');
const ZINC_ROOF = rgb('#5c6670');
const CEDAR = rgb('#b87c4b');
const OCHRE_STUCCO = rgb('#dfc28c');
const CREAM_TERRA = rgb('#e5d7be');
const BUFF_LIME = rgb('#d7c8a8');
const BRONZE = rgb('#7a6244');
const COBALT = rgb('#2f598f');
const AQUA_PANEL = rgb('#589ea6');
const TURF_ROOF = rgb('#789d4c');
const DARK_IRON = rgb('#484f58');
const WARM_GLOW = rgb('#ffd98a');

interface CCtx {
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

function mkC(lot: Lot, prime: number): CCtx {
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

/** Crisp 3D red cross emblem mounted on a wall plane (normal = +v). */
function redCrossBadge(c: CCtx, u: number, vWall: number, yMid: number, size: number): void {
  const r = size * 0.5;
  const arm = size * 0.17;
  const backW = size * 0.62;
  // White backing plate proud of wall, red cross slightly proud of backing plate (zero coplanar overlap)
  c.f.rbox(c.s, u - backW, vWall + 0.002, u + backW, vWall + 0.011, yMid - backW, backW * 2, c.wc(P.white));
  c.f.rbox(c.s, u - arm, vWall + 0.011, u + arm, vWall + 0.017, yMid - r, size, AMBULANCE_RED);
  c.f.rbox(c.s, u - r, vWall + 0.011, u - arm - 0.001, vWall + 0.017, yMid - arm, arm * 2, AMBULANCE_RED);
  c.f.rbox(c.s, u + arm + 0.001, vWall + 0.011, u + r, vWall + 0.017, yMid - arm, arm * 2, AMBULANCE_RED);
}

/** Emergency ambulance / hospital drop-off lane & parked ambulance prop. */
function hospitalEmergencyYard(c: CCtx, laneV0: number, laneV1: number, baseY: number): void {
  const { f, s, hu, on, boarded, wc } = c;
  const laneU0 = -hu + 0.08;
  const laneU1 = hu - 0.08;
  const yLane = baseY + 0.003;
  f.flat(s, laneU0, laneV0, laneU1, laneV1, yLane, wc(P.asphalt));
  // Crisp yellow emergency lane edge lines (stacked +0.002 above asphalt)
  f.flat(s, laneU0 + 0.01, laneV0 + 0.008, laneU1 - 0.01, laneV0 + 0.018, yLane + 0.002, ROAD_YELLOW);
  f.flat(s, laneU0 + 0.01, laneV1 - 0.018, laneU1 - 0.01, laneV1 - 0.008, yLane + 0.002, ROAD_YELLOW);
  if (!boarded) {
    // Parked white ambulance with red stripe & blue/red roof bar
    const au = Math.min(hu - 0.16, 0.14);
    const av = (laneV0 + laneV1) * 0.5;
    detail(f, () => {
      f.box(s, au, yLane + 0.004, av, 0.088, 0.036, 0.04, wc(P.white));
      f.box(s, au - 0.036, yLane + 0.004, av, 0.026, 0.026, 0.038, wc(P.white));
      f.box(s, au + 0.006, yLane + 0.019, av, 0.068, 0.007, 0.042, AMBULANCE_RED);
      if (on) {
        f.box(c.e, au - 0.028, yLane + 0.04, av - 0.008, 0.012, 0.008, 0.012, AMBULANCE_RED, { e: 2.75 });
        f.box(c.e, au - 0.028, yLane + 0.04, av + 0.008, 0.012, 0.008, 0.012, rgb('#5ca2ff'), { e: 2.75 });
      }
    });
  }
}

/** Fire engine parked on the concrete apron + yellow keep-clear stripes. */
function fireStationYard(c: CCtx, bays: readonly number[], bayHW: number, vFront: number): void {
  const { f, s, m, hu, hv, boarded, wc } = c;
  const aU = Math.max(-hu + 0.04, bays[0] - bayHW - 0.02);
  const bU = Math.min(hu - 0.04, bays[bays.length - 1] + bayHW + 0.02);
  const yApron = 0.010;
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
        // Fire engine parked on bay 0
        const eu = bays[0];
        const ev = Math.min(hv - 0.075, vFront + 0.078);
        f.box(s, eu, yApron + 0.003, ev, 0.044, 0.038, 0.088, FIRE_RED);
        f.box(m, eu, yApron + 0.041, ev - 0.006, 0.018, 0.008, 0.068, P.steel);
        f.box(s, eu, yApron + 0.028, ev + 0.036, 0.042, 0.014, 0.016, wc(P.white));
      });
    }
  }
}

/** Police patrol bays with white stall lines & parked black-and-white cruiser. */
function policePatrolYard(c: CCtx, vFront: number, plazaY: number): void {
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
        f.box(c.e, cu, yBay + 0.036, cv, 0.022, 0.007, 0.008, rgb('#6aa8ff'), { e: 2.75 });
      }
      if (bayN >= 3) {
        const cu2 = hu - 0.08 - span / (bayN * 2);
        car(f, cu2, cv, false, wc(P.white), yBay + 0.003);
      }
    }
  });
}

/** School playground court with painted boundary lines and basketball hoop. */
function schoolCourtYard(c: CCtx, u0: number, v0: number, u1: number, v1: number, baseY: number, courtCol: RGB): void {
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
  hoop(f, (u0 + u1) * 0.5, v0 + 0.022, yC, 1);
}

/** Clean rooftop helipad stacked cleanly above a flat roof (zero coplanar overlap). */
function rooftopHelipad(c: CCtx, u: number, v: number, roofY: number, r: number): void {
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

// ============================================================================
// SCHOOLS (5 architectural styles)
// ============================================================================

/** 1. Georgian Brick Academy: symmetrical red-brick wings, columned portico, white cupola & schoolyard court. */
function buildSchoolGeorgian(lot: Lot): void {
  const c = mkC(lot, 83);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.5;
  const brick = wc(P.bricks[0]), trim = wc(P.limestone[0]), roof = wc(P.slateDark);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, { wall: brick, trim, roof, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, roof, { kind: 'hip', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim });
  // Classical entry portico facing courtyard (+v)
  const portW = Math.min(0.26, (u1 - u0) * 0.36);
  portico(f, -portW * 0.5, portW * 0.5, v1, 0.068, py, FLOOR_H * 1.15, 4, trim, true, roof);
  // Octagonal white Georgian bell cupola with copper dome & finial
  const cupR = Math.min(0.07, (u1 - u0) * 0.1);
  const cupY = topY + 0.072;
  const midV = (v0 + v1) * 0.5;
  f.box(s, 0, cupY, midV, cupR * 2.1, 0.055, cupR * 2.1, trim);
  f.cyl(s, 0, cupY + 0.055, midV, cupR * 0.92, 0.072, trim, 8);
  if (on) f.cyl(c.e, 0, cupY + 0.072, midV, cupR * 0.98, 0.036, WARM_GLOW, 8, cupR * 0.98, undefined, 2.75);
  f.cyl(s, 0, cupY + 0.127, midV, cupR * 1.05, 0.055, wc(P.copper), 8, 0.006);
  f.cyl(m, 0, cupY + 0.182, midV, 0.004, 0.045, P.gold, 5, 0.001);

  schoolCourtYard(c, u0 + 0.04, v1 + 0.09, u1 - 0.04, hv - 0.07, py, rgb('#3f709c'));
  if (!boarded) {
    flagPole(f, -hu + 0.08, hv - 0.06, py, 0.18, lot.civCol);
    lampPost(f, hu - 0.08, hv - 0.06, py, 0.09, on);
  }
}

/** 2. Victorian Slate Grammar School: steep cross-gabled roofs, arched brick bays, central clock gable & iron fence. */
function buildSchoolVictorian(lot: Lot): void {
  const c = mkC(lot, 89);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(shade(P.paving, 0.9)), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.52;
  const brick = wc(rgb('#a64938')), stone = wc(CREAM_TERRA), slate = wc(P.slate);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, { wall: brick, trim: stone, roof: slate, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  ringBand(f, u0, v0, u1, v1, py + FLOOR_H - 0.006, 0.016, 0.006, stone);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.13, slate, { kind: 'gable', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: stone, gableWall: brick });
  // Projecting Victorian central clock pavilion
  const cw = Math.min(0.16, (u1 - u0) * 0.24);
  const cTop = windowedBlock(f, -cw, v1 + 0.002, cw, v1 + 0.068, py, 2, { wall: brick, trim: stone, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, blind: [2] }, seed + 17);
  pitchedRoof(f, -cw - 0.004, v1, cw + 0.004, v1 + 0.07, cTop, 0.105, slate, { kind: 'gable', ridgeU: false, overhang: 0.01, trim: stone, gableWall: stone });
  clockFace(f, 0, v1 + 0.072, 0, 1, cTop + 0.036, 0.026, on);

  // Grassy lawn strip + school court + wrought-iron front fence
  const yardV0 = v1 + 0.1;
  if (hv - 0.08 > yardV0 + 0.1) {
    lawn(f, u0 + 0.02, yardV0, -0.04, hv - 0.07, wc(P.lawn), py + 0.003);
    schoolCourtYard(c, 0.02, yardV0, u1 - 0.02, hv - 0.07, py, rgb('#4f8a52'));
  }
  detail(f, () => {
    fence(f, u0, hv - 0.04, u1, hv - 0.028, 0.038, wc(DARK_IRON), 0.14, py);
  });
  if (!boarded) {
    bench(f, -hu * 0.45, hv - 0.07, true, py);
    lampPost(f, -0.09, hv - 0.04, py, 0.088, on);
    lampPost(f, 0.09, hv - 0.04, py, 0.088, on);
  }
  f.box(s, 0, py, v1 + 0.074, cw * 0.9, 0.012, 0.024, stone);
}

/** 3. Mid-Century Courtyard School: flat cantilevered canopy, clerestory ribbon-window bars & aqua spandrel panels. */
function buildSchoolMidCentury(lot: Lot): void {
  const c = mkC(lot, 97);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.concrete[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const tanBrick = wc(rgb('#c8a77a')), white = wc(P.white), roofCol = wc(P.concrete[2]), teal = wc(AQUA_PANEL);
  const splitV = v0 + (v1 - v0) * 0.44;

  // Main rear 2-story classroom bar with flat cantilevered roof & rooftop clerestory skylights
  const topY = windowedBlock(f, u0, v0, u1, splitV, py, 2, { wall: tanBrick, trim: white, roof: roofCol, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  parapet(f, u0, v0, u1, splitV, topY, 0.016, 0.016, white);
  // Crisp teal architectural spandrel band between floors (clears windowedBlock floor band & windows)
  ringBand(f, u0, v0, u1, splitV, py + FLOOR_H - 0.018, 0.014, 0.014, teal);
  // Glazed clerestory roof monitors
  const monU = (u1 - u0) * 0.34;
  for (const su of [-monU * 0.65, monU * 0.65]) {
    f.box(s, su, topY + 0.004, (v0 + splitV) * 0.5, monU * 0.82, 0.036, (splitV - v0) * 0.34, white);
    const gl = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
    f.flat(c.g, su - monU * 0.36, (v0 + splitV) * 0.5 - (splitV - v0) * 0.13, su + monU * 0.36, (v0 + splitV) * 0.5 + (splitV - v0) * 0.13, topY + 0.042, gl, on ? 0.18 : 0);
  }
  // Single-story gym/arts wing on the left forming an L-courtyard
  const wingU1 = u0 + (u1 - u0) * 0.38;
  const wingV1 = v1 - 0.06;
  const wTop = windowedBlock(f, u0, splitV + 0.012, wingU1, wingV1, py, 1, { wall: white, trim: teal, roof: roofCol, bayW: 0.14, lit: activeLit, boarded, parapet: true, clutter: false }, seed + 11);
  // Cantilevered mid-century concrete breezeway canopy
  f.rbox(s, wingU1 + 0.002, splitV + 0.005, u1 - 0.04, splitV + 0.095, py + 0.105, 0.016, white);
  detail(f, () => {
    for (const pu of [wingU1 + 0.06, (wingU1 + u1) * 0.5, u1 - 0.08]) {
      f.cyl(m, pu, py, splitV + 0.075, 0.007, 0.105, P.steelDark, 6);
    }
    hvac(f, (u0 + wingU1) * 0.5, (splitV + wingV1) * 0.5, wTop + 0.004, 0.06, 0.05, 0.032);
  });

  schoolCourtYard(c, wingU1 + 0.04, splitV + 0.12, u1 - 0.02, v1 - 0.02, py, rgb('#c26840'));
  if (!boarded) {
    lampPost(f, u1 - 0.05, hv - 0.05, py, 0.09, on);
    flagPole(f, wingU1 + 0.04, hv - 0.05, py, 0.17, lot.civCol);
  }
}

/** 4. Nordic Timber Pavilion School: vertical cedar cladding, standing-seam zinc roofs, glazed skylights & birch courtyard. */
function buildSchoolNordic(lot: Lot): void {
  const c = mkC(lot, 101);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const wood = wc(CEDAR), stone = wc(P.limestone[0]), zinc = wc(ZINC_ROOF);
  const midU = (u0 + u1) * 0.5;
  const backV1 = v0 + (v1 - v0) * 0.5;

  // Twin pitched Nordic classroom pavilions linked by a glazed sky-lit atrium bridge
  const gap = 0.06;
  const topL = windowedBlock(f, u0, v0, midU - gap, backV1, py, 2, { wall: wood, trim: stone, roof: zinc, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  pitchedRoof(f, u0, v0, midU - gap, backV1, topL, 0.115, zinc, { kind: 'gable', ridgeU: false, overhang: 0.016, trim: stone, gableWall: wood });
  const topR = windowedBlock(f, midU + gap, v0, u1, backV1, py, 2, { wall: wood, trim: stone, roof: zinc, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed + 13);
  pitchedRoof(f, midU + gap, v0, u1, backV1, topR, 0.115, zinc, { kind: 'gable', ridgeU: false, overhang: 0.016, trim: stone, gableWall: wood });
  // Glazed timber-framed link hall between the two pavilions
  const linkGlass = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.15);
  f.rbox(c.g, midU - gap + 0.004, v0 + 0.03, midU + gap - 0.004, backV1 - 0.02, py, FLOOR_H * 1.45, linkGlass, { e: on ? 0.36 : 0 });
  f.rbox(s, midU - gap - 0.002, v0 + 0.024, midU + gap + 0.002, backV1 - 0.014, py + FLOOR_H * 1.45, 0.016, zinc);

  // Timber play deck + grassy reading lawn in front
  const yd0 = backV1 + 0.05;
  if (v1 - yd0 > 0.14) {
    lawn(f, u0 + 0.02, yd0, midU - 0.02, v1 - 0.02, wc(P.lawn), py + 0.003);
    f.rbox(s, midU + 0.02, yd0, u1 - 0.02, v1 - 0.02, py + 0.002, 0.012, wc(P.woodLight));
    detail(f, () => {
      // Wooden climbing frame & seating log
      const cu = (midU + u1) * 0.5, cv = (yd0 + v1) * 0.5;
      f.box(s, cu, py + 0.014, cv, 0.06, 0.058, 0.055, wood);
      f.gable(s, cu, py + 0.072, cv, 0.072, 0.065, 0.026, zinc, true, 0.006);
      bench(f, (u0 + midU) * 0.5, cv, true, py + 0.006);
    });
  }
  if (!boarded) {
    lampPost(f, -hu + 0.07, hv - 0.05, py, 0.09, on);
    lampPost(f, hu - 0.07, hv - 0.05, py, 0.09, on);
  }
}

/** 5. Mediterranean Cloister School: warm stucco courtyard arcade, terracotta hip roofs, bell-gable espadaña & tiled yard. */
function buildSchoolMediterranean(lot: Lot): void {
  const c = mkC(lot, 107);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(CREAM_TERRA), curb: wc(P.terracotta), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN;
  const stucco = wc(OCHRE_STUCCO), trim = wc(P.limestone[0]), tileRoof = wc(P.terracotta);
  const backV1 = v0 + (v1 - v0) * 0.48;

  const topY = windowedBlock(f, u0, v0, u1, backV1, py, 2, { wall: stucco, trim, roof: tileRoof, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  pitchedRoof(f, u0, v0, u1, backV1, topY, 0.098, tileRoof, { kind: 'hip', overhang: 0.02, trim });
  // Arched cloister verandah along front of main wing
  const arcV1 = backV1 + 0.065;
  const arcY = py + FLOOR_H * 0.92;
  f.rbox(s, u0 + 0.02, backV1 + 0.002, u1 - 0.02, arcV1, arcY, 0.022, tileRoof);
  const cols = Math.max(3, Math.round((u1 - u0) / 0.16));
  for (let i = 0; i <= cols; i++) {
    const cu = u0 + 0.03 + ((u1 - u0 - 0.06) * i) / cols;
    f.box(s, cu, py, arcV1 - 0.012, 0.018, FLOOR_H * 0.92, 0.018, trim);
  }
  // Iconic stepped Spanish bell-gable (espadaña) with bronze bell
  const bgU = u0 + (u1 - u0) * 0.28;
  f.box(s, bgU, topY + 0.02, backV1 - 0.02, 0.095, 0.12, 0.024, stucco);
  f.box(s, bgU, topY + 0.14, backV1 - 0.02, 0.062, 0.035, 0.024, trim);
  f.cyl(m, bgU, topY + 0.085, backV1 - 0.02, 0.016, 0.026, BRONZE, 8, 0.008);

  // Courtyard fountain & tiled play court
  if (v1 - arcV1 > 0.15) {
    fountain(f, -hu * 0.36, (arcV1 + v1) * 0.5, 0.075, py, on);
    schoolCourtYard(c, 0.02, arcV1 + 0.03, u1 - 0.02, v1 - 0.03, py, rgb('#c4844e'));
  }
  if (!boarded) {
    lampPost(f, u1 - 0.05, hv - 0.05, py, 0.085, on);
    bench(f, -hu * 0.36, hv - 0.06, true, py);
  }
}

// ============================================================================
// HOSPITALS (5 architectural styles)
// ============================================================================

/** 6. Beaux-Arts Pavilion Hospital: limestone wings, central copper-domed pavilion, mansard end-blocks & emergency drive. */
function buildHospitalBeauxArts(lot: Lot): void {
  const c = mkC(lot, 113);
  const { f, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.62;
  const wall = wc(P.limestone[0]), trim = wc(P.white), mansCol = wc(P.slateDark), domeCol = wc(P.copper);
  const span = u1 - u0;
  const wingW = span * 0.29;

  // Main central block + taller mansard corner pavilions
  const midTop = windowedBlock(f, u0 + wingW + 0.003, v0, u1 - wingW - 0.003, v1 - 0.02, py, 3, { wall, trim, roof: mansCol, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  mansard(f, u0 + wingW + 0.003, v0, u1 - wingW - 0.003, v1 - 0.02, midTop, 0.075, mansCol, activeLit, seed);
  for (const [wu0, wu1] of [[u0, u0 + wingW], [u1 - wingW, u1]] as Array<[number, number]>) {
    const wTop = windowedBlock(f, wu0, v0, wu1, v1, py, 3, { wall: shade(wall, 0.96), trim, roof: mansCol, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed + 19);
    mansard(f, wu0, v0, wu1, v1, wTop, 0.095, mansCol, activeLit, seed + 23);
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
  }
}

/** 7. Art Deco Medical Center: stepped buff-limestone setback tower, bronze spandrels, rooftop helipad & emergency bay. */
function buildHospitalArtDeco(lot: Lot): void {
  const c = mkC(lot, 127);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(BUFF_LIME), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.64;
  const lime = wc(BUFF_LIME), trim = wc(P.limestone[0]), bronze = wc(BRONZE), roofCol = wc(P.concrete[3]);

  // Stepped 2-floor Deco podium
  const pTop = windowedBlock(f, u0, v0, u1, v1, py, 2, { wall: lime, trim, roof: roofCol, bayW: 0.12, lit: activeLit, boarded, parapet: true, clutter: false }, seed);
  // Setback 3-floor central medical tower
  const inU = (u1 - u0) * 0.17, inV = (v1 - v0) * 0.14;
  const tTop = windowedBlock(f, u0 + inU, v0 + inV, u1 - inU, v1 - inV, pTop + 0.002, 3, { wall: shade(lime, 1.03), trim: bronze, roof: roofCol, bayW: 0.11, lit: activeLit, boarded, parapet: true, clutter: false }, seed + 23);
  // Vertical Art Deco limestone pilasters on front face
  detail(f, () => {
    const tu0 = u0 + inU, tu1 = u1 - inU;
    for (let i = 0; i <= 4; i++) {
      const pu = tu0 + ((tu1 - tu0) * i) / 4;
      f.box(s, pu, pTop + 0.004, v1 - inV + 0.006, 0.016, tTop - pTop - 0.004, 0.014, trim);
    }
  });
  // Stepped crown parapet + glowing Deco finial & helipad
  const cw = (u1 - u0 - inU * 2) * 0.55;
  f.rbox(s, -cw * 0.5, v0 + inV + 0.02, cw * 0.5, v0 + inV + 0.1, tTop + 0.002, 0.075, lime);
  f.rbox(m, -cw * 0.32, v0 + inV + 0.032, cw * 0.32, v0 + inV + 0.088, tTop + 0.077, 0.035, bronze);
  if (on) beacon(f, 0, v0 + inV + 0.06, tTop + 0.112, 0.05);
  rooftopHelipad(c, 0, (v0 + v1) * 0.5 + 0.02, tTop + 0.002, Math.min(0.11, (u1 - u0 - inU * 2) * 0.28));

  redCrossBadge(c, 0, v1, py + FLOOR_H * 1.4, 0.082);
  // Cantilevered bronze-edged ambulance drop-off canopy
  f.rbox(s, -0.14, v1 + 0.002, 0.14, v1 + 0.082, py + 0.095, 0.016, bronze, { top: trim });
  hospitalEmergencyYard(c, v1 + 0.06, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    lampPost(f, hu - 0.06, hv - 0.04, py, 0.09, on);
  }
}

/** 8. Alpine Sun-Terrace Sanatorium: crisp white cantilevered balconies, teal glazed stair core & framed healing garden. */
function buildHospitalSanatorium(lot: Lot): void {
  const c = mkC(lot, 131);
  const { f, s, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.white), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.6;
  const white = wc(P.white), copper = wc(P.copper), roofCol = wc(P.concrete[1]);
  const stairW = Math.min(0.15, (u1 - u0) * 0.22);

  // Main white modernist ward slab
  const topY = windowedBlock(f, u0, v0, u1 - stairW - 0.008, v1 - 0.04, py, 3, { wall: white, trim: copper, roof: roofCol, bayW: 0.12, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  // Cantilevered horizontal white sun balconies along front face (+v)
  for (let fl = 1; fl <= 2; fl++) {
    const by = py + fl * FLOOR_H;
    f.rbox(s, u0 + 0.01, v1 - 0.038, u1 - stairW - 0.012, v1 + 0.022, by - 0.006, 0.014, white);
    f.rbox(s, u0 + 0.01, v1 + 0.014, u1 - stairW - 0.012, v1 + 0.022, by + 0.008, 0.024, copper);
  }
  // Framed rooftop healing turf garden (bright white parapet separates green from terrain grass)
  const rgU0 = u0 + 0.02, rgU1 = u1 - stairW - 0.028, rgV0 = v0 + 0.02, rgV1 = v1 - 0.06;
  parapet(f, rgU0, rgV0, rgU1, rgV1, topY, 0.026, 0.018, white);
  f.flat(s, rgU0 + 0.02, rgV0 + 0.02, rgU1 - 0.02, rgV1 - 0.02, topY + 0.005, wc(TURF_ROOF));

  // Teal glazed vertical circulation tower on +u flank
  const stU0 = u1 - stairW;
  const glCol = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
  f.rbox(g, stU0, v0 + 0.01, u1, v1 - 0.01, py, FLOOR_H * 3.45, glCol, { e: on ? 0.18 : 0 });
  f.rbox(s, stU0 - 0.004, v0 + 0.006, u1 + 0.004, v1 - 0.006, py + FLOOR_H * 3.45, 0.018, white);
  redCrossBadge(c, (u0 + u1 - stairW) * 0.5, v1 + 0.022, py + FLOOR_H * 2.42, 0.076);

  hospitalEmergencyYard(c, v1 + 0.065, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    bench(f, hu - 0.12, v1 + 0.035, true, py);
  }
}

/** 9. Glass Atrium Medical Tower: reflective curtain-wall tower over cantilevered podium, crimson ER canopy & rooftop helipad. */
function buildHospitalGlass(lot: Lot): void {
  const c = mkC(lot, 137);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.steel), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.62;
  const white = wc(P.white), silver = wc(P.steel), roofCol = wc(P.concrete[2]);

  // 2-story clinical podium
  const pTop = windowedBlock(f, u0, v0, u1, v1, py, 2, { wall: white, trim: silver, roof: roofCol, bayW: 0.13, lit: activeLit, boarded, parapet: true, clutter: false }, seed);
  // Sleek blue-glass patient tower rising from rear/center of podium
  const tu0 = u0 + (u1 - u0) * 0.14, tu1 = u1 - (u1 - u0) * 0.14;
  const tv0 = v0 + 0.02, tv1 = v1 - (v1 - v0) * 0.16;
  const towerFloors = 4;
  const towerH = towerFloors * FLOOR_H;
  const glassBase = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(g, tu0, tv0, tu1, tv1, pTop + 0.002, towerH, glassBase, { e: on ? 0.17 : 0 });
  // Crisp white aluminum floor spandrel ribbons (interior floors only, cleanly below roof cap)
  for (let fl = 1; fl < towerFloors; fl++) {
    ringBand(f, tu0, tv0, tu1, tv1, pTop + fl * FLOOR_H - 0.012, 0.018, 0.006, white);
  }
  const tTop = pTop + 0.002 + towerH;
  f.rbox(s, tu0 - 0.01, tv0 - 0.01, tu1 + 0.01, tv1 + 0.01, tTop, 0.016, roofCol);
  // Rooftop helipad & aviation beacon
  rooftopHelipad(c, (tu0 + tu1) * 0.5, (tv0 + tv1) * 0.5, tTop + 0.016, Math.min(0.11, (tu1 - tu0) * 0.34));
  if (on) beacon(f, tu1 - 0.025, tv0 + 0.025, tTop + 0.016, 0.055);
  else f.cyl(m, tu1 - 0.025, tTop + 0.016, tv0 + 0.025, 0.004, 0.055, P.steelDark, 4);

  // Bold crimson emergency entrance overhang + Red Cross badge
  f.rbox(s, -0.17, v1 + 0.002, 0.17, v1 + 0.088, py + 0.095, 0.018, AMBULANCE_RED, { top: white });
  detail(f, () => {
    for (const pu of [-0.14, 0.14]) f.cyl(m, pu, py, v1 + 0.072, 0.008, 0.095, silver, 6);
  });
  redCrossBadge(c, 0, v1, py + FLOOR_H * 1.48, 0.082);
  hospitalEmergencyYard(c, v1 + 0.065, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.09, on);
    lampPost(f, hu - 0.06, hv - 0.04, py, 0.09, on);
  }
}

/** 10. Collegiate Brick Infirmary: gabled rust-brick wards, glazed solarium conservatory & herb garden courtyard. */
function buildHospitalBrickInfirmary(lot: Lot): void {
  const c = mkC(lot, 139);
  const { f, s, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN;
  const v1 = v0 + (hv - MARGIN) * 2 * 0.58;
  const brick = wc(P.bricks[0]), lime = wc(P.limestone[0]), roofCol = wc(lot.era <= 2 ? P.terracotta : P.slateDark);

  const mainU1 = u0 + (u1 - u0) * 0.68;
  const topY = windowedBlock(f, u0, v0, mainU1, v1, py, 2, { wall: brick, trim: lime, roof: roofCol, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  pitchedRoof(f, u0, v0, mainU1, v1, topY, 0.115, roofCol, { kind: 'gable', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: lime, gableWall: brick });
  // Glazed sunlit conservatory / solarium ward on +u side
  const solU0 = mainU1 + 0.008;
  const glCol = dayGlassTint(GLASS_TEAL, WARM_LIT, on, 0.15);
  f.rbox(s, solU0, v0 + 0.04, u1, v1 - 0.03, py, 0.045, brick);
  f.rbox(g, solU0 + 0.006, v0 + 0.046, u1 - 0.006, v1 - 0.036, py + 0.045, FLOOR_H * 1.1, glCol, { e: on ? 0.35 : 0 });
  pitchedRoof(f, solU0, v0 + 0.04, u1, v1 - 0.03, py + 0.045 + FLOOR_H * 1.1, 0.06, wc(P.copper), { kind: 'hip', overhang: 0.01, trim: lime });

  redCrossBadge(c, (u0 + mainU1) * 0.5, v1, py + FLOOR_H * 1.25, 0.082);
  hospitalEmergencyYard(c, v1 + 0.06, hv - 0.035, py);
  if (!boarded) {
    lampPost(f, u1 - 0.06, hv - 0.04, py, 0.085, on);
    lampPost(f, -hu + 0.06, hv - 0.04, py, 0.085, on);
  }
}

// ============================================================================
// FIRE STATIONS (5 architectural styles)
// ============================================================================

/** 11. Romanesque Brick Engine House: rust brick, arched stone engine portals, crenelated hose tower & brass crest. */
function buildFireRomanesque(lot: Lot): void {
  const c = mkC(lot, 149);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const brick = wc(rgb('#9b3f2f')), stone = wc(BUFF_LIME), slate = wc(P.slateDark);
  const twW = Math.min(0.21, (u1 - u0) * 0.28);
  const hallU1 = u1 - twW - 0.006;

  const topY = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, { wall: brick, trim: stone, roof: slate, bayW: 0.16, lit: activeLit, boarded, parapet: false, clutter: false, blind: [1] }, seed);
  pitchedRoof(f, u0, v0, hallU1, v1, topY, 0.115, slate, { kind: 'hip', overhang: 0.015, trim: stone });
  // Arched Romanesque sandstone apparatus portals
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.014, v1 - 0.002, gu + bayHW + 0.014, v1 + 0.015, 0.008, 0.15, stone);
    archFace(f, s, gu, v1 + 0.015, 0, 1, 0, bayHW, 0.008, 0.145, FIRE_RED, 0, 0.003);
  }
  // Crenelated sandstone-trimmed corner hose tower
  const tU0 = hallU1 + 0.008, tV1 = v0 + (v1 - v0) * 0.72;
  const tTop = windowedBlock(f, tU0, v0, u1, tV1, 0.008, 4, { wall: brick, trim: stone, roof: slate, lit: activeLit, boarded, parapet: false, clutter: false, blind: [3] }, seed + 19);
  cornice(f, tU0, v0, u1, tV1, tTop, stone, 0.014, 0.016);
  const tCU = (tU0 + u1) * 0.5, tCV = (v0 + tV1) * 0.5;
  if (on) beacon(f, tCU, tCV, tTop + 0.016, 0.045);
  else f.cyl(m, tCU, tTop + 0.016, tCV, 0.005, 0.045, P.steelDark, 5);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, on);
    detail(f, () => {
      f.box(m, (u0 + hallU1) * 0.5, 0.172, v1 + 0.012, 0.032, 0.032, 0.01, P.gold);
      if (on) f.box(c.e, bays[0] - bayHW - 0.01, 0.135, v1 + 0.018, 0.014, 0.018, 0.014, BEACON, { e: 2.8 });
    });
  }
}

/** 12. Art Deco Terracotta Fire Hall: cream terracotta, vermilion chevron frieze, stepped central hose pylon & brass bays. */
function buildFireArtDeco(lot: Lot): void {
  const c = mkC(lot, 151);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const terra = wc(CREAM_TERRA), red = wc(FIRE_RED), bronze = wc(BRONZE), roofCol = wc(P.concrete[2]);

  const topY = windowedBlock(f, u0, v0, u1, v1, 0.008, 2, { wall: terra, trim: bronze, roof: roofCol, bayW: 0.15, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  parapet(f, u0, v0, u1, v1, topY, 0.018, 0.016, terra);
  // Bold crimson Art Deco frieze band wrapping upper fire hall (clears windowedBlock top cornice)
  ringBand(f, u0, v0, u1, v1, topY - 0.038, 0.018, 0.014, red);
  // Stepped central hose & watch pylon rising cleanly from roof
  const pW = Math.min(0.18, (u1 - u0) * 0.26);
  const pTop = windowedBlock(f, -pW * 0.5, v0 + 0.02, pW * 0.5, v0 + Math.min(0.22, (v1 - v0) * 0.52), topY + 0.002, 2, { wall: terra, trim: red, roof: roofCol, lit: activeLit, boarded, parapet: true, clutter: false }, seed + 29);
  f.rbox(s, -pW * 0.34, v0 + 0.04, pW * 0.34, v0 + Math.min(0.18, (v1 - v0) * 0.44), pTop + 0.002, 0.055, red);
  if (on) beacon(f, 0, v0 + 0.09, pTop + 0.057, 0.045);
  else f.cyl(m, 0, pTop + 0.057, v0 + 0.09, 0.005, 0.045, P.steelDark, 5);

  const bays = [u0 + (u1 - u0) * 0.28, u0 + (u1 - u0) * 0.72];
  const bayHW = Math.min(0.11, (u1 - u0) * 0.18);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.012, v1 - 0.002, gu + bayHW + 0.012, v1 + 0.014, 0.008, 0.152, bronze);
    f.rbox(s, gu - bayHW, v1 + 0.012, gu + bayHW, v1 + 0.017, 0.008, 0.14, red);
  }
  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) {
    lampPost(f, -hu + 0.05, hv - 0.05, 0.008, 0.085, on);
    lampPost(f, hu - 0.05, hv - 0.05, 0.008, 0.085, on);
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
  const hTop = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, { wall: white, trim: red, roof: roofCol, bayW: 0.16, lit: activeLit, boarded, parapet: true, clutter: false, blind: [1] }, seed);
  // Wide cantilevered white fascia eyebrow above apparatus bays
  f.rbox(s, u0 - 0.008, v1 + 0.002, hallU1 + 0.008, v1 + 0.058, 0.158, 0.022, white, { top: red });
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW, v1 + 0.002, gu + bayHW, v1 + 0.012, 0.008, 0.145, red);
  }
  // Glazed 2-story watch office on +u
  const wU0 = hallU1 + 0.008;
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(s, wU0, v0, u1, v1, 0.008, 0.06, wc(P.concrete[1]));
  f.rbox(g, wU0 + 0.004, v0 + 0.004, u1 - 0.004, v1 - 0.004, 0.068, hTop - 0.068, glCol, { e: on ? 0.18 : 0 });
  f.rbox(s, wU0 - 0.004, v0 - 0.004, u1 + 0.004, v1 + 0.004, hTop, 0.018, white);
  // Slim steel-framed hose tower rising behind watch room
  const twU = (wU0 + u1) * 0.5, twV = v0 + 0.08;
  f.box(s, twU, hTop + 0.018, twV, 0.11, 0.24, 0.11, red);
  f.box(m, twU, hTop + 0.258, twV, 0.125, 0.014, 0.125, steel);
  if (on) beacon(f, twU, twV, hTop + 0.272, 0.042);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) lampPost(f, u1 - 0.04, hv - 0.05, 0.008, 0.085, on);
}

/** 14. Alpine Timber & Stone Brigade: dressed stone ground bays, timber upper quarters, overhanging chalet roof & belfry. */
function buildFireAlpine(lot: Lot): void {
  const c = mkC(lot, 163);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const stone = wc(P.limestone[2]), timber = wc(CEDAR), roofCol = wc(P.terracottaDark), red = wc(FIRE_RED);

  // Ground stone base + timber upper crew floor
  const gTop = windowedBlock(f, u0, v0, u1, v1, 0.008, 1, { wall: stone, trim: wc(P.limestone[0]), roof: roofCol, bayW: 0.16, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  const topY = windowedBlock(f, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, gTop, 1, { wall: timber, trim: wc(P.wood), roof: roofCol, bayW: 0.15, lit: activeLit, boarded, parapet: false, clutter: false }, seed + 17);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.12, roofCol, { kind: 'gable', overhang: 0.024, trim: wc(P.woodLight), gableWall: timber });
  // Wooden Alpine hose/bell belfry tower on -u corner
  const bU = u0 + 0.12, bV = v0 + 0.12;
  f.box(s, bU, topY + 0.02, bV, 0.11, 0.19, 0.11, timber);
  f.cyl(s, bU, topY + 0.21, bV, 0.082, 0.075, roofCol, 4, 0.006);
  if (on) beacon(f, bU, bV, topY + 0.285, 0.036);
  else f.cyl(m, bU, topY + 0.285, bV, 0.004, 0.036, P.steelDark, 4);

  const bays = [u0 + (u1 - u0) * 0.29, u0 + (u1 - u0) * 0.71];
  const bayHW = Math.min(0.105, (u1 - u0) * 0.18);
  for (const gu of bays) {
    f.rbox(s, gu - bayHW - 0.01, v1 - 0.002, gu + bayHW + 0.01, v1 + 0.012, 0.008, 0.145, wc(P.limestone[0]));
    f.rbox(s, gu - bayHW, v1 + 0.012, gu + bayHW, v1 + 0.016, 0.008, 0.135, red);
  }
  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) lampPost(f, hu - 0.05, hv - 0.05, 0.008, 0.085, on);
}

/** 15. Contemporary Glass-Bay Civic Fire Station: matte zinc & cedar cladding, glazed doors, red canopy & steel drill tower. */
function buildFireContemporary(lot: Lot): void {
  const c = mkC(lot, 167);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  pad(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, wc(P.asphalt));
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.11;
  const zinc = wc(ZINC_ROOF), cedar = wc(CEDAR), red = wc(FIRE_RED), roofCol = wc(P.concrete[2]);
  const twW = Math.min(0.19, (u1 - u0) * 0.24);
  const hallU1 = u1 - twW - 0.008;

  const topY = windowedBlock(f, u0, v0, hallU1, v1, 0.008, 2, { wall: zinc, trim: cedar, roof: roofCol, bayW: 0.15, lit: activeLit, boarded, parapet: true, clutter: false, blind: [1] }, seed);
  // Bold red cantilevered steel rain canopy over glazed apparatus doors
  f.rbox(s, u0 - 0.006, v1 + 0.002, hallU1 + 0.006, v1 + 0.062, 0.154, 0.018, red);
  const bays = [u0 + (hallU1 - u0) * 0.28, u0 + (hallU1 - u0) * 0.72];
  const bayHW = Math.min(0.105, (hallU1 - u0) * 0.19);
  const glCol = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.15);
  for (const gu of bays) {
    f.rbox(g, gu - bayHW, v1 + 0.002, gu + bayHW, v1 + 0.018, 0.008, 0.142, glCol, { e: on ? 0.20 : 0 });
  }
  // Articulated 5th-facade rooftop solar panels
  detail(f, () => {
    for (let i = 0; i < 2; i++) {
      const su = u0 + 0.1 + i * ((hallU1 - u0 - 0.2));
      f.box(g, su, topY + 0.006, (v0 + v1) * 0.5, 0.12, 0.012, 0.14, rgb('#365272'));
    }
  });
  // Sleek metal & red-striped drill tower
  const tU0 = hallU1 + 0.01, tV1 = v0 + (v1 - v0) * 0.74;
  const tH = FLOOR_H * 3.8;
  f.rbox(m, tU0, v0, u1, tV1, 0.008, tH, zinc);
  f.rbox(s, tU0 - 0.004, tV1 - 0.01, u1 + 0.004, tV1 + 0.006, 0.008 + tH * 0.65, 0.028, red);
  if (on) beacon(f, (tU0 + u1) * 0.5, (v0 + tV1) * 0.5, 0.008 + tH, 0.045);

  fireStationYard(c, bays, bayHW, v1);
  if (!boarded) lampPost(f, u0 + 0.04, hv - 0.05, 0.008, 0.085, on);
}

// ============================================================================
// POLICE STATIONS (5 architectural styles)
// ============================================================================

/** 16. Beaux-Arts Precinct House: rusticated limestone, colonnaded stone portico, copper hip roof, blue lamps & patrol bays. */
function buildPoliceBeauxArts(lot: Lot): void {
  const c = mkC(lot, 173);
  const { f, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const stone = wc(P.limestone[0]), base = wc(P.limestone[2]), roofCol = wc(P.copper);

  plinth(f, u0 - 0.006, v0 - 0.006, u1 + 0.006, v1 + 0.006, py, 0.042, base);
  const topY = windowedBlock(f, u0, v0, u1, v1, py + 0.042, 2, { wall: stone, trim: wc(P.white), roof: roofCol, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  cornice(f, u0, v0, u1, v1, topY, wc(P.white), 0.016, 0.016);
  pitchedRoof(f, u0, v0, u1, v1, topY + 0.016, 0.105, roofCol, { kind: 'hip', overhang: 0.015, trim: wc(P.white) });
  const pw = Math.min(0.24, (u1 - u0) * 0.36);
  portico(f, -pw * 0.5, pw * 0.5, v1, 0.068, py + 0.042, FLOOR_H * 1.1, 4, wc(P.white), true, roofCol);
  blueLamps(f, pw * 0.5 + 0.022, v1 + 0.03, py, on);
  policePatrolYard(c, v1 + 0.04, py);
  if (!boarded) flagPole(f, hu - 0.07, hv - 0.05, py, 0.18, lot.civCol);
}

/** 17. Edwardian Brick Constabulary: warm brick, cream stone banding, slate hipped roof with cupola & blue precinct lamps. */
function buildPoliceEdwardian(lot: Lot): void {
  const c = mkC(lot, 179);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(shade(P.paving, 0.9)), curb: wc(P.limestone[2]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const brick = wc(P.bricks[0]), stone = wc(CREAM_TERRA), slate = wc(P.slateDark);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 2, { wall: brick, trim: stone, roof: slate, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  ringBand(f, u0, v0, u1, v1, py + FLOOR_H - 0.008, 0.018, 0.006, stone);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.11, slate, { kind: 'hip', overhang: 0.016, dormers: 2, lit: activeLit, seed, trim: stone });
  // Copper cupola lantern crowning the hipped roof
  const midV = (v0 + v1) * 0.5;
  f.cyl(s, 0, topY + 0.088, midV, 0.055, 0.058, stone, 8);
  f.cyl(s, 0, topY + 0.146, midV, 0.062, 0.048, wc(P.copper), 8, 0.005);
  f.cyl(m, 0, topY + 0.194, midV, 0.004, 0.04, P.gold, 4, 0.001);
  // Arched stone entry porch
  f.rbox(s, -0.095, v1 - 0.002, 0.095, v1 + 0.042, py, FLOOR_H * 0.95, stone);
  archFace(f, s, 0, v1 + 0.042, 0, 1, 0, 0.052, py, py + FLOOR_H * 0.78, rgb('#2a313a'), 0, 0.003);
  blueLamps(f, 0.115, v1 + 0.025, py, on);
  policePatrolYard(c, v1 + 0.045, py);
}

/** 18. Art Deco Limestone HQ: fluted vertical pilasters, cobalt-and-bronze arched entrance, stepped parapet & comms mast. */
function buildPoliceArtDeco(lot: Lot): void {
  const c = mkC(lot, 181);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[2]), curb: wc(BUFF_LIME), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const lime = wc(BUFF_LIME), cobalt = wc(COBALT), bronze = wc(BRONZE), roofCol = wc(P.concrete[3]);

  const topY = windowedBlock(f, u0, v0, u1, v1, py, 3, { wall: lime, trim: bronze, roof: roofCol, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  parapet(f, u0, v0, u1, v1, topY, 0.018, 0.016, lime);
  ringBand(f, u0, v0, u1, v1, topY - 0.038, 0.018, 0.014, cobalt);
  // Stepped Deco center attic & radio comms tower
  const cw = (u1 - u0) * 0.44;
  f.rbox(s, -cw * 0.5, v0 + 0.03, cw * 0.5, v1 - 0.03, topY + 0.002, 0.075, shade(lime, 1.04));
  f.cyl(m, 0, topY + 0.077, (v0 + v1) * 0.5, 0.007, 0.15, P.steel, 6, 0.002);
  if (on) f.box(c.e, 0, topY + 0.227, (v0 + v1) * 0.5, 0.016, 0.016, 0.016, rgb('#6aa8ff'), { e: 2.8 });
  // Cobalt & bronze precinct entrance portal
  f.rbox(s, -0.1, v1 - 0.002, 0.1, v1 + 0.024, py, FLOOR_H * 1.05, cobalt);
  archFace(f, s, 0, v1 + 0.024, 0, 1, 0, 0.056, py, py + FLOOR_H * 0.85, bronze, 0, 0.003);
  blueLamps(f, 0.125, v1 + 0.022, py, on);
  policePatrolYard(c, v1 + 0.03, py);
}

/** 19. Modernist Brise-Soleil Precinct: concrete sun-screen fins, cobalt fascia, glazed lobby & rooftop comms array. */
function buildPoliceModernist(lot: Lot): void {
  const c = mkC(lot, 191);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.concrete[1]), curb: wc(P.steel), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const white = wc(P.white), cobalt = wc(COBALT), roofCol = wc(P.concrete[2]);

  // Glazed ground lobby + overhanging concrete upper precinct block
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(g, u0 + 0.02, v0 + 0.02, u1 - 0.02, v1 - 0.01, py, FLOOR_H, glCol, { e: on ? 0.18 : 0 });
  const topY = windowedBlock(f, u0, v0, u1, v1, py + FLOOR_H, 2, { wall: white, trim: cobalt, roof: roofCol, bayW: 0.13, lit: activeLit, boarded, parapet: true, clutter: false }, seed);
  // Crisp vertical concrete brise-soleil fins along upper facade
  detail(f, () => {
    const fins = Math.max(4, Math.round((u1 - u0) / 0.12));
    for (let i = 0; i <= fins; i++) {
      const fu = u0 + ((u1 - u0) * i) / fins;
      f.box(s, fu, py + FLOOR_H + 0.004, v1 + 0.01, 0.012, topY - (py + FLOOR_H) - 0.006, 0.018, white);
    }
    hvac(f, -hu * 0.25, (v0 + v1) * 0.5, topY + 0.004, 0.065, 0.055, 0.034);
  });
  // Cobalt-blue police fascia overhang & rooftop radar dish
  f.rbox(s, -0.15, v1 - 0.002, 0.15, v1 + 0.055, py + FLOOR_H - 0.018, 0.022, cobalt);
  f.cyl(m, hu * 0.25, topY + 0.004, (v0 + v1) * 0.5, 0.008, 0.12, P.steelDark, 6);
  f.cyl(s, hu * 0.25, topY + 0.1, (v0 + v1) * 0.5, 0.036, 0.012, white, 10);
  blueLamps(f, 0.17, v1 + 0.03, py, on);
  policePatrolYard(c, v1 + 0.045, py);
}

/** 20. Nordic Brick & Timber Station: ochre brick base, vertical cedar screen, zinc pitched roof & welcoming blue lamps. */
function buildPoliceNordic(lot: Lot): void {
  const c = mkC(lot, 193);
  const { f, s, g, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const py = groundPlaza(f, -hu + 0.02, -hv + 0.02, hu - 0.02, hv - 0.02, 0, { col: wc(P.paving), curb: wc(P.limestone[1]), h: 0.008 });
  const u0 = -hu + MARGIN, u1 = hu - MARGIN, v0 = -hv + MARGIN, v1 = hv - MARGIN - 0.13;
  const brick = wc(rgb('#c48c5a')), cedar = wc(CEDAR), zinc = wc(ZINC_ROOF), cobalt = wc(COBALT);

  const gTop = windowedBlock(f, u0, v0, u1, v1, py, 1, { wall: brick, trim: wc(P.white), roof: zinc, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  const topY = windowedBlock(f, u0 + 0.006, v0 + 0.006, u1 - 0.006, v1 - 0.006, gTop, 1, { wall: cedar, trim: cobalt, roof: zinc, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed + 13);
  pitchedRoof(f, u0, v0, u1, v1, topY, 0.105, zinc, { kind: 'gable', overhang: 0.018, trim: wc(P.white), gableWall: cedar });
  // Welcoming glazed community vestibule on front
  const glCol = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.15);
  f.rbox(g, -0.095, v1 + 0.002, 0.095, v1 + 0.044, py, FLOOR_H * 0.9, glCol, { e: on ? 0.34 : 0 });
  f.rbox(s, -0.105, v1, 0.105, v1 + 0.05, py + FLOOR_H * 0.9, 0.016, cobalt);
  blueLamps(f, 0.125, v1 + 0.028, py, on);
  policePatrolYard(c, v1 + 0.045, py);
}

// ============================================================================
// TRAIN STATIONS (5 architectural styles — ground-mode stations with exact v = 0 rail alignment)
// ============================================================================

function emitStationTrackAndPlatform(c: CCtx, platCol: RGB, edgeCol: RGB): { platV0: number; platV1: number; platMidV: number } {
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
  f.rbox(s, -hu + 0.04, platV0 + 0.006, hu - 0.04, platV0 + 0.02, 0.064, 0.003, edgeCol);
  return { platV0, platV1, platMidV: (platV0 + platV1) * 0.5 };
}

function finishTrainStation(lot: Lot): void {
  if (hasAdjacentElevatedRoad(lot.tiles, lot.tx, lot.ty, lot.w, lot.h)) {
    emitElevatedSkybridgeStubs(lot, { baseY: 0.008, towerAlign: 'pos' });
  }
}

/** 21. Victorian Barrel-Vault Station: arched iron-and-glass shed, red-brick headhouse & asymmetric copper clock tower. */
function buildTrainVictorianVault(lot: Lot): void {
  const c = mkC(lot, 197);
  const { f, s, g, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[1]), brick = wc(rgb('#a4483a')), slate = wc(P.slateDark), iron = wc(DARK_IRON);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, stone, ROAD_YELLOW);

  // Grand arched iron-and-glass platform barrel vault
  for (const pu of [-hu + 0.12, 0, hu - 0.12]) f.cyl(m, pu, 0.064, platMidV, 0.011, 0.125, iron, 6);
  const vaultGl = dayGlassTint(GLASS_COOL, WARM_LIT, on, 0.14);
  f.barrelU(g, -hu + 0.05, hu - 0.05, platV0 + 0.01, platV1 - 0.01, 0.188, 0.088, vaultGl, 10, on ? 0.34 : 0, iron);
  // Headhouse on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, { wall: brick, trim: stone, roof: slate, shop: true, awning: wc(P.copperDark), lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  pitchedRoof(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.105, slate, { kind: 'gable', overhang: 0.012, dormers: 2, lit: activeLit, seed, trim: stone, gableWall: brick });
  // Asymmetric Victorian clock tower on -u end (distinct centroid in all 4 rotations)
  const clkU = -hu + 0.18;
  const ctTop = windowedBlock(f, clkU - 0.075, hV0 - 0.008, clkU + 0.075, hV1 + 0.008, topY + 0.002, 2, { wall: brick, trim: stone, roof: wc(P.copper), lit: activeLit, boarded, parapet: false, clutter: false }, seed + 11);
  f.cyl(s, clkU, ctTop, (hV0 + hV1) * 0.5, 0.095, 0.095, wc(P.copper), 4, 0.006);
  clockFace(f, clkU, hV1 + 0.01, 0, 1, ctTop - 0.045, 0.03, on);
  clockFace(f, clkU, hV0 - 0.01, 0, -1, ctTop - 0.045, 0.03, on);
  if (!boarded) {
    bench(f, 0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  finishTrainStation(lot);
}

/** 22. Beaux-Arts Union Depot: monumental limestone concourse, mansard roof, gilded cresting & stone platform arcade. */
function buildTrainBeauxArts(lot: Lot): void {
  const c = mkC(lot, 199);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[0]), trim = wc(P.white), mansCol = wc(P.slateDark), copper = wc(P.copper);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.limestone[2]), ROAD_YELLOW);

  // Classical pitched canopy supported by limestone-clad steel piers
  for (const pu of [-hu + 0.13, 0, hu - 0.13]) {
    f.box(s, pu, 0.064, platMidV, 0.026, 0.12, 0.026, stone);
  }
  pitchedRoof(f, -hu + 0.05, platV0 + 0.01, hu - 0.05, platV1 - 0.01, 0.184, 0.062, copper, { kind: 'hip', overhang: 0.01, trim });
  // Monumental Beaux-Arts limestone concourse on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, { wall: stone, trim, roof: mansCol, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  mansard(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.095, mansCol, activeLit, seed);
  // Asymmetric copper dome & clock pediment at u = +0.12
  const dU = Math.min(hu - 0.18, 0.13);
  domeOnDrum(f, dU, (hV0 + hV1) * 0.5, topY + 0.095, 0.075, 0.048, trim, copper, true, activeLit);
  clockFace(f, dU, hV1 + 0.004, 0, 1, topY + 0.04, 0.028, on);
  detail(f, () => {
    f.cyl(m, dU, topY + 0.21, (hV0 + hV1) * 0.5, 0.004, 0.042, P.gold, 5, 0.001);
  });
  if (!boarded) {
    bench(f, -0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  finishTrainStation(lot);
}

/** 23. Art Deco Streamline Terminal: cream terracotta headhouse, bronze fins, stepped clock pylon & sleek curved canopy. */
function buildTrainArtDeco(lot: Lot): void {
  const c = mkC(lot, 211);
  const { f, s, m, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const terra = wc(CREAM_TERRA), bronze = wc(BRONZE), roofCol = wc(P.concrete[2]), teal = wc(AQUA_PANEL);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.concrete[1]), ROAD_YELLOW);

  // Sleek Streamline Moderne cantilevered concrete butterfly platform canopy
  for (const pu of [-hu + 0.15, hu - 0.15]) f.box(s, pu, 0.064, platMidV, 0.026, 0.122, 0.036, terra);
  f.rbox(s, -hu + 0.05, platV0 + 0.012, hu - 0.05, platV1 - 0.012, 0.186, 0.018, terra, { top: roofCol });
  f.rbox(s, -hu + 0.046, platV0 + 0.008, hu - 0.046, platV0 + 0.024, 0.188, 0.014, teal);
  // Terracotta & bronze concourse on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const topY = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 2, { wall: terra, trim: bronze, roof: roofCol, bayW: 0.13, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  parapet(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY, 0.018, 0.016, terra);
  ringBand(f, -hu + 0.055, hV0, hu - 0.055, hV1, topY - 0.038, 0.018, 0.014, teal);
  // Asymmetric Art Deco stepped clock pylon on -u
  const pU = -Math.min(hu - 0.16, 0.14);
  f.rbox(s, pU - 0.065, hV0 + 0.01, pU + 0.065, hV1 - 0.01, topY + 0.002, 0.14, terra);
  f.rbox(m, pU - 0.042, hV0 + 0.025, pU + 0.042, hV1 - 0.025, topY + 0.142, 0.055, bronze);
  clockFace(f, pU, hV1 - 0.008, 0, 1, topY + 0.088, 0.028, on);
  if (on) {
    // Glowing Deco station marquee
    f.box(c.e, 0.08, 0.12, hV1 + 0.012, 0.14, 0.022, 0.008, WARM_GLOW, { e: 2.8 });
  }
  if (!boarded) {
    bench(f, 0, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
  }
  finishTrainStation(lot);
}

/** 24. Alpine Timber Chalet Depot: stone plinth, timber-framed station with overhanging gable roof & timber platform shelter. */
function buildTrainAlpineChalet(lot: Lot): void {
  const c = mkC(lot, 223);
  const { f, s, hu, hv, activeLit, boarded, on, wc, seed } = c;
  const stone = wc(P.limestone[2]), cedar = wc(CEDAR), timber = wc(P.timber), roofCol = wc(P.terracottaDark);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, stone, ROAD_YELLOW);

  // Heavy timber-truss platform shelter
  for (const pu of [-hu + 0.14, 0, hu - 0.14]) f.box(s, pu, 0.064, platMidV, 0.022, 0.118, 0.022, timber);
  pitchedRoof(f, -hu + 0.05, platV0 + 0.01, hu - 0.05, platV1 - 0.01, 0.182, 0.068, roofCol, { kind: 'gable', overhang: 0.016, trim: wc(P.woodLight), gableWall: cedar });
  // Alpine chalet station house on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const gTop = windowedBlock(f, -hu + 0.055, hV0, hu - 0.055, hV1, 0.008, 1, { wall: stone, trim: timber, roof: roofCol, bayW: 0.15, lit: activeLit, boarded, parapet: false, clutter: false }, seed);
  const topY = windowedBlock(f, -hu + 0.062, hV0 + 0.006, hu - 0.062, hV1 - 0.006, gTop, 1, { wall: cedar, trim: wc(P.woodLight), roof: roofCol, bayW: 0.14, lit: activeLit, boarded, parapet: false, clutter: false }, seed + 17);
  pitchedRoof(f, -hu + 0.052, hV0, hu - 0.052, hV1, topY, 0.118, roofCol, { kind: 'gable', overhang: 0.024, dormers: 1, lit: activeLit, seed, trim: wc(P.woodLight), gableWall: cedar });
  // Asymmetric alpine bell-clock turret on +u end
  const tU = Math.min(hu - 0.16, 0.15);
  f.box(s, tU, topY + 0.02, (hV0 + hV1) * 0.5, 0.1, 0.11, 0.1, cedar);
  f.cyl(s, tU, topY + 0.13, (hV0 + hV1) * 0.5, 0.072, 0.065, roofCol, 4, 0.005);
  clockFace(f, tU, (hV0 + hV1) * 0.5 + 0.052, 0, 1, topY + 0.08, 0.024, on);
  if (!boarded) {
    bench(f, -0.12, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.082, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.082, on);
  }
  finishTrainStation(lot);
}

/** 25. Contemporary Glass-Canopy Hub: white-concrete concourse, cantilevered steel-and-glass wave canopy & departure totem. */
function buildTrainContemporaryHub(lot: Lot): void {
  const c = mkC(lot, 227);
  const { f, s, g, m, hu, hv, boarded, on, wc, seed } = c;
  const white = wc(P.white), silver = wc(P.steel), zinc = wc(ZINC_ROOF), teal = wc(AQUA_PANEL);
  const { platV0, platV1, platMidV } = emitStationTrackAndPlatform(c, wc(P.concrete[1]), ROAD_YELLOW);

  // Cantilevered steel-and-glass platform canopy with V-struts
  for (const pu of [-hu + 0.16, hu - 0.16]) {
    f.cyl(m, pu, 0.064, platMidV, 0.012, 0.13, silver, 6);
  }
  const canGl = dayGlassTint(GLASS_TEAL, COOL_LIT, on, 0.14);
  f.rbox(m, -hu + 0.045, platV0 + 0.01, hu - 0.045, platV1 - 0.01, 0.194, 0.012, silver);
  f.rbox(g, -hu + 0.06, platV0 + 0.022, hu - 0.06, platV1 - 0.022, 0.206, 0.014, canGl, { e: on ? 0.18 : 0 });
  // Sleek glazed contemporary concourse hall on -v
  const hV0 = -hv + 0.05, hV1 = -0.14;
  const glCol = dayGlassTint(GLASS_COOL, COOL_LIT, on, 0.14);
  f.rbox(g, -hu + 0.06, hV0 + 0.008, hu - 0.06, hV1 - 0.008, 0.008, FLOOR_H * 1.9, glCol, { e: on ? 0.18 : 0 });
  f.rbox(s, -hu + 0.045, hV0 - 0.004, hu - 0.045, hV1 + 0.004, 0.008 + FLOOR_H * 1.9, 0.022, white, { top: zinc });
  // Asymmetric iconic steel-and-teal transit portal arch on -u
  const aU = -Math.min(hu - 0.16, 0.15);
  f.rbox(s, aU - 0.08, hV0 - 0.012, aU + 0.08, hV1 + 0.012, 0.008 + FLOOR_H * 1.9 + 0.022, 0.085, teal);
  clockFace(f, aU, hV1 + 0.014, 0, 1, 0.008 + FLOOR_H * 1.9 + 0.062, 0.026, on);
  // Illuminated departure display totem on platform
  if (!boarded) {
    bench(f, 0.14, platMidV, true, 0.064);
    lampPost(f, -hu + 0.08, platMidV, 0.064, 0.085, on);
    lampPost(f, hu - 0.08, platMidV, 0.064, 0.085, on);
    detail(f, () => {
      f.box(m, -0.06, 0.064, platMidV, 0.016, 0.105, 0.016, silver);
      f.box(m, -0.06, 0.125, platMidV, 0.082, 0.036, 0.016, wc(DARK_IRON));
      if (on) f.box(c.e, -0.06, 0.13, platMidV + 0.009, 0.068, 0.024, 0.004, rgb('#7ed8ff'), { e: 2.8 });
    });
  }
  void seed;
  finishTrainStation(lot);
}

// ============================================================================
// CATALOG & SPATIALLY ANTI-CLUSTERED PICKER
// ============================================================================

export const CIVIC_STYLE_VARIANTS: readonly CivicStyleEntry[] = [
  // Schools (5)
  { id: 'school_georgian_academy', label: 'Georgian Brick Academy', style: 'Collegiate Georgian', fn: buildSchoolGeorgian, structure: 'school', minEra: 2 },
  { id: 'school_victorian_grammar', label: 'Victorian Slate Grammar School', style: 'Victorian Gothic', fn: buildSchoolVictorian, structure: 'school', minEra: 2 },
  { id: 'school_midcentury_courtyard', label: 'Mid-Century Courtyard School', style: 'Mid-Century Modern', fn: buildSchoolMidCentury, structure: 'school', minEra: 4 },
  { id: 'school_nordic_timber', label: 'Nordic Timber Pavilion School', style: 'Nordic Contemporary', fn: buildSchoolNordic, structure: 'school', minEra: 3 },
  { id: 'school_mediterranean_cloister', label: 'Mediterranean Cloister School', style: 'Spanish Colonial Revival', fn: buildSchoolMediterranean, structure: 'school', minEra: 1 },
  // Hospitals (5)
  { id: 'hospital_beaux_arts', label: 'Beaux-Arts Pavilion Hospital', style: 'Beaux-Arts', fn: buildHospitalBeauxArts, structure: 'hospital', minEra: 2 },
  { id: 'hospital_art_deco_tower', label: 'Art Deco Medical Center', style: 'Art Deco', fn: buildHospitalArtDeco, structure: 'hospital', minEra: 3 },
  { id: 'hospital_alpine_sanatorium', label: 'Alpine Sun-Terrace Sanatorium', style: 'Modernist Health', fn: buildHospitalSanatorium, structure: 'hospital', minEra: 3 },
  { id: 'hospital_glass_medical', label: 'Glass Atrium Medical Tower', style: 'Contemporary Glass', fn: buildHospitalGlass, structure: 'hospital', minEra: 4 },
  { id: 'hospital_brick_infirmary', label: 'Collegiate Brick Infirmary', style: 'Heritage Brick', fn: buildHospitalBrickInfirmary, structure: 'hospital', minEra: 1 },
  // Fire Stations (5)
  { id: 'fire_romanesque_house', label: 'Romanesque Brick Engine House', style: 'Romanesque Revival', fn: buildFireRomanesque, structure: 'fire_station', minEra: 2 },
  { id: 'fire_art_deco_hall', label: 'Art Deco Terracotta Fire Hall', style: 'Art Deco', fn: buildFireArtDeco, structure: 'fire_station', minEra: 3 },
  { id: 'fire_midcentury_station', label: 'Mid-Century Cantilevered Firehouse', style: 'Mid-Century Modern', fn: buildFireMidCentury, structure: 'fire_station', minEra: 4 },
  { id: 'fire_alpine_brigade', label: 'Alpine Timber & Stone Firehouse', style: 'Alpine Vernacular', fn: buildFireAlpine, structure: 'fire_station', minEra: 1 },
  { id: 'fire_contemporary_glass', label: 'Glass-Bay Civic Fire Station', style: 'Contemporary Civic', fn: buildFireContemporary, structure: 'fire_station', minEra: 4 },
  // Police Stations (5)
  { id: 'police_beaux_arts_precinct', label: 'Beaux-Arts Precinct House', style: 'Beaux-Arts', fn: buildPoliceBeauxArts, structure: 'police_station', minEra: 2 },
  { id: 'police_edwardian_constabulary', label: 'Edwardian Brick Constabulary', style: 'Edwardian Baroque', fn: buildPoliceEdwardian, structure: 'police_station', minEra: 2 },
  { id: 'police_art_deco_hq', label: 'Art Deco Limestone HQ', style: 'Art Deco', fn: buildPoliceArtDeco, structure: 'police_station', minEra: 3 },
  { id: 'police_modernist_precinct', label: 'Modernist Brise-Soleil Precinct', style: 'Mid-Century Modern', fn: buildPoliceModernist, structure: 'police_station', minEra: 4 },
  { id: 'police_nordic_station', label: 'Nordic Brick & Timber Station', style: 'Nordic Contemporary', fn: buildPoliceNordic, structure: 'police_station', minEra: 3 },
  // Train Stations (5)
  { id: 'train_victorian_vault', label: 'Victorian Barrel-Vault Station', style: 'Victorian Iron & Glass', fn: buildTrainVictorianVault, structure: 'train_station', minEra: 2 },
  { id: 'train_beaux_arts_union', label: 'Beaux-Arts Union Depot', style: 'Beaux-Arts', fn: buildTrainBeauxArts, structure: 'train_station', minEra: 2 },
  { id: 'train_art_deco_terminal', label: 'Art Deco Streamline Terminal', style: 'Streamline Moderne', fn: buildTrainArtDeco, structure: 'train_station', minEra: 3 },
  { id: 'train_alpine_chalet', label: 'Alpine Timber Chalet Depot', style: 'Alpine Railway', fn: buildTrainAlpineChalet, structure: 'train_station', minEra: 1 },
  { id: 'train_contemporary_hub', label: 'Contemporary Glass-Canopy Hub', style: 'Contemporary Transit', fn: buildTrainContemporaryHub, structure: 'train_station', minEra: 4 },
];

export const CIVIC_STYLE_TYPES = new Set<StructureType>([
  'school',
  'hospital',
  'fire_station',
  'police_station',
  'train_station',
]);

const BY_TYPE = new Map<StructureType, CivicStyleEntry[]>();
for (const entry of CIVIC_STYLE_VARIANTS) {
  const list = BY_TYPE.get(entry.structure);
  if (list) list.push(entry);
  else BY_TYPE.set(entry.structure, [entry]);
}

/**
 * Selects a civic/transit architectural style entry (or null to keep the base AD6 design).
 * Pure on `(st, tx, ty, era, theme, tiles, w, h, rot)` so renderer & Living Inspector stay 100% in sync.
 */
export function selectCivicStyleEntry(
  st: StructureType,
  tx: number,
  ty: number,
  era: number,
  theme: DistrictArchTheme,
  r: (salt: number) => number,
  tiles?: Tile[][],
  w = 1,
  h = 1,
  rot: BuildingRot = 0
): CivicStyleEntry | null {
  if (isCivicVariantOverridden()) return null;
  if (theme !== 'auto_era') return null;
  const all = BY_TYPE.get(st);
  if (!all) return null;
  // Elevated/dual-mode train stations keep the base viaduct station builder for exact rail deck alignment
  if (st === 'train_station' && tiles && resolveStationElevationMode(tiles, tx, ty, w, h, rot) !== 'ground') {
    return null;
  }
  const fits = all.filter((e) => era >= e.minEra && era <= (e.maxEra ?? 5));
  if (!fits.length) return null;
  // Share ~72% across our 5 new styles (leaving ~28% for the original classic AD6 designs so everything appears!)
  const share = Math.min(0.72, fits.length * 0.24);
  if (r(561) >= share) return null;
  const salt = 562 + st.length * 13 + st.charCodeAt(0) * 7;
  return fits[stratifiedIndex(tx, ty, fits.length, salt)];
}

/** Registry AD5_R8_PICKERS hook for civic & train station architectural variety. */
export function pickCivicStyleVariant(st: StructureType, lot: Lot): LotBuilder | null {
  const entry = selectCivicStyleEntry(
    st,
    lot.tx,
    lot.ty,
    lot.era,
    lot.theme ?? 'auto_era',
    lot.r,
    lot.tiles,
    lot.w,
    lot.h,
    lot.f.rot as BuildingRot
  );
  return entry ? entry.fn : null;
}

export function civicStyleSeedSalt(tx: number, ty: number): number {
  return hash01(tx, ty, 561);
}
