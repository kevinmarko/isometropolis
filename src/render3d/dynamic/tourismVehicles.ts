/**
 * Tourism 3D Vehicles & Animations (Agent 4):
 *  - `regional_jet`: 24° swept twin-jet regional airliner (`L = 0.62, span = 0.56, H = 0.17, minY = 0`)
 *  - `widebody_airliner`: Twin-aisle widebody with upturned livery winglets & big turbofans (`L = 1.12, span = 1.04, H = 0.28, minY = 0`)
 *  - `cruise_ship`: Tiered 4-deck ocean liner with teak lido pool, glass sky-dome & raked whale-tail funnel
 *    (`L = 1.56, W = 0.44`, rendered at `scale = 1.75` -> world `2.73 x 0.77 x 0.68`, `minY = -0.02`)
 *  - `tour_bus`: Open-top double-decker sightseeing coach in Heritage Crimson & Tour Gold with 7 seated upper-deck tourists
 *    (`L = 0.248, W = 0.078, H = 0.124`, rendered at `scale = 1.35` -> world `0.335 x 0.105 x 0.168`, `minY = 0`)
 *
 * Uses 4 dedicated zero-idle-cost `InstancedMesh` pools sharing `getDynamicVehicleMaterial()` and
 * `getDynamicDepthMaterial()` without modifying `ARCHETYPE_IDS` (83) or `materials3d.ts`.
 * Every per-frame update is allocation-free and sets `mesh.count = 0; mesh.visible = false` when idle.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { isMultiTilePrimary, getMultiTileSize } from '../../sim/constants.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { MAP_SIZE, type Tile } from '../../types.ts';
import { WATER_Y, hash01, isWaterTile } from '../coords3d.ts';
import { type RGB, type V3, rgb, shade } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import {
  CRUISE_TERMINAL_LAYOUT,
  INTL_AIRPORT_LAYOUT,
  REGIONAL_AIRPORT_LAYOUT,
  type AirportLayoutSpec,
} from '../buildings/tourismLayout.ts';
import { lotDirToWorld, resolveRideLotFrame, type RideLotFrame } from '../buildings/ridePaths.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { clamp } from './paths.ts';
import { isNavigableWaterForVessel } from './transit.ts';
import type { DynamicEmitter } from './types.ts';
import { LIVING_WORLD_RESCAN, RescanGate, type RescanFrameBudget } from './kineticInfra.ts';
import { computeAirShadow } from './contactShadows.ts';
import { nightLightLevel } from './vehicleLights.ts';

/* ========================================================================================== */
/* Constants & Shared Palette                                                                 */
/* ========================================================================================== */

export const AIRPORT_FLIGHT_CYCLE_SEC = 72.0;
export const CRUISE_SHIP_RENDER_SCALE = 1.75;
export const TOUR_BUS_RENDER_SCALE = 1.35;
export const TOUR_BUS_DEFAULT_HEX = 0xc42636;

export const TOURISM_VEHICLE_CAPS = {
  regionalJet: 32,
  widebody: 32,
  cruiseShip: 16,
  tourBus: 64,
} as const;

/** Minimum seconds between airport / cruise-terminal rescans of the same world (shared gate, kineticInfra.ts). */
export const AIRPORT_RESCAN_SEC = LIVING_WORLD_RESCAN.minIntervalSec;
const AIRLINE_LIVERIES = [0x1d4ed8, 0xc42636, 0x0f766e, 0xd97706, 0x4338ca, 0x0284c7] as const;
const CRUISE_LIVERIES = [0x1d4ed8, 0xc42636, 0x0f766e, 0xd97706, 0x6d28d9] as const;

const WHITE = rgb('#ffffff');
const AIR_WHITE = rgb('#eef1f4');
const AIR_BELLY = rgb('#cfd6de');
const AIR_WING = rgb('#d6dce2');
const AIR_WING_BOT = rgb('#bcc5cf');
const AIR_NACELLE = rgb('#5c6570');
const AIR_LIP = rgb('#cfd6dc');
const AIR_CORE = rgb('#353b42');
const GLASS_DARK = rgb('#243648');
const LANDING_LIGHT = rgb('#fff8e6');
const TAIL_WASH = rgb('#fff5dc');
const NAV_RED = rgb('#ff2828');
const NAV_GREEN = rgb('#22e558');
const STROBE_RED = rgb('#ff2424');
const STROBE_WHITE = rgb('#ffffff');

const CRUISE_WHITE = rgb('#f2f0ea');
const CRUISE_BOOT = rgb('#b8382f');
const CRUISE_NAVY = rgb('#2f496b');
const CRUISE_TEAK = rgb('#a87b4f');
const CRUISE_POOL = rgb('#36a4b8');
const CRUISE_DOME = rgb('#88c8e2');
const CRUISE_CAP = rgb('#474e58');
const CRUISE_LIFEBOAT = rgb('#e86a24');
const CRUISE_FUNNEL_WASH = rgb('#fff2d6');

const BUS_GOLD = rgb('#e0b038');
const BUS_CREAM = rgb('#f5efe0');
const BUS_CHASSIS = rgb('#262b33');
const BUS_TIRE = rgb('#1d2127');
const BUS_HUB = rgb('#aeb6c1');
const BUS_DECK = rgb('#5c636e');
const BUS_SEAT = rgb('#2f496b');
const BUS_SIGN = rgb('#ffe58f');
const BUS_HL = rgb('#fff4d6');
const BUS_TL = rgb('#ff2424');

const TOURIST_COATS: readonly RGB[] = [
  rgb('#f06a4b'),
  rgb('#4aa3df'),
  rgb('#f2be36'),
  rgb('#48b884'),
  rgb('#9c7ad8'),
  rgb('#e46c8e'),
  rgb('#2f9e9a'),
];
const TOURIST_SKINS: readonly RGB[] = [
  rgb('#f2caa0'),
  rgb('#dfa97b'),
  rgb('#c5885c'),
  rgb('#f5d5b3'),
];
const TOURIST_HAIR: readonly RGB[] = [
  rgb('#3b281d'),
  rgb('#c99a4a'),
  rgb('#6e3f22'),
  rgb('#242226'),
  rgb('#d9534f'),
];

/* ========================================================================================== */
/* Pure Geometry Helpers                                                                      */
/* ========================================================================================== */

/** Lofted symmetric fuselage tube along Z (nose at +Z, tail at -Z) with distinct upper/belly colors. */
function addLoftedFuselage(
  b: VehicleGeoBuilder,
  stations: ReadonlyArray<{ z: number; rx: number; ry: number; cy: number }>,
  upperCol: RGB,
  bellyCol: RGB,
  segs = 10
): void {
  const ring = (st: { z: number; rx: number; ry: number; cy: number }): V3[] => {
    const pts: V3[] = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * st.rx, st.cy + Math.sin(a) * st.ry, st.z]);
    }
    return pts;
  };

  let prev = ring(stations[0]);
  for (let s = 1; s < stations.length; s++) {
    const curr = ring(stations[s]);
    const stA = stations[s - 1];
    const stB = stations[s];
    for (let i = 0; i < segs; i++) {
      const j = (i + 1) % segs;
      const midAngle = ((i + 0.5) / segs) * Math.PI * 2;
      const isBelly = Math.sin(midAngle) < -0.15;
      const col = isBelly ? bellyCol : i % 2 === 0 ? upperCol : shade(upperCol, 0.96);
      // Outward CCW winding when z increases from prev to curr
      if (stA.rx < 0.002 && stA.ry < 0.002) {
        b.tri([0, stA.cy, stA.z], curr[j], curr[i], col);
      } else if (stB.rx < 0.002 && stB.ry < 0.002) {
        b.tri(prev[i], prev[j], [0, stB.cy, stB.z], col);
      } else {
        b.quad(prev[i], prev[j], curr[j], curr[i], col);
      }
    }
    prev = curr;
  }
}

/** Extruded swept airfoil/wing panel for one side (`side = +1` port/+X, `-1` starboard/-X). */
function addSweptWingPanel(
  b: VehicleGeoBuilder,
  side: 1 | -1,
  rootX: number,
  rootZFront: number,
  rootZBack: number,
  rootY: number,
  rootThick: number,
  tipX: number,
  tipZFront: number,
  tipZBack: number,
  tipY: number,
  tipThick: number,
  topCol: RGB,
  botCol: RGB,
  t = 0
): void {
  const rx = side * rootX;
  const tx = side * tipX;
  const rft: V3 = [rx, rootY + rootThick * 0.5, rootZFront];
  const rbt: V3 = [rx, rootY + rootThick * 0.5, rootZBack];
  const rfb: V3 = [rx, rootY - rootThick * 0.5, rootZFront];
  const rbb: V3 = [rx, rootY - rootThick * 0.5, rootZBack];
  const tft: V3 = [tx, tipY + tipThick * 0.5, tipZFront];
  const tbt: V3 = [tx, tipY + tipThick * 0.5, tipZBack];
  const tfb: V3 = [tx, tipY - tipThick * 0.5, tipZFront];
  const tbb: V3 = [tx, tipY - tipThick * 0.5, tipZBack];

  if (side > 0) {
    // Top (+Y)
    b.quad(rft, tft, tbt, rbt, topCol, 0, t);
    // Bottom (-Y)
    b.quad(rfb, rbb, tbb, tfb, botCol, 0, t);
    // Leading edge (+Z)
    b.quad(rfb, tfb, tft, rft, shade(topCol, 0.94), 0, t);
    // Trailing edge (-Z)
    b.quad(rbt, tbt, tbb, rbb, shade(botCol, 0.9), 0, t);
    // Tip cap (+X)
    b.quad(tfb, tbb, tbt, tft, topCol, 0, t);
  } else {
    // Mirrored winding so normals still face outward
    b.quad(rft, rbt, tbt, tft, topCol, 0, t);
    b.quad(rfb, tfb, tbb, rbb, botCol, 0, t);
    b.quad(rfb, rft, tft, tfb, shade(topCol, 0.94), 0, t);
    b.quad(rbt, rbb, tbb, tbt, shade(botCol, 0.9), 0, t);
    b.quad(tfb, tft, tbt, tbb, topCol, 0, t);
  }
}

/** Swept vertical tailfin centered at X = 0, rising from yBot to yTop. */
function addVerticalFin(
  b: VehicleGeoBuilder,
  yBot: number,
  yTop: number,
  zBotFront: number,
  zBotBack: number,
  zTopFront: number,
  zTopBack: number,
  thickBot: number,
  thickTop: number,
  col: RGB,
  t = 1,
  e = 0
): void {
  const hb = thickBot * 0.5;
  const ht = thickTop * 0.5;
  const bfl: V3 = [hb, yBot, zBotFront];
  const bbl: V3 = [hb, yBot, zBotBack];
  const tfl: V3 = [ht, yTop, zTopFront];
  const tbl: V3 = [ht, yTop, zTopBack];
  const bfr: V3 = [-hb, yBot, zBotFront];
  const bbr: V3 = [-hb, yBot, zBotBack];
  const tfr: V3 = [-ht, yTop, zTopFront];
  const tbr: V3 = [-ht, yTop, zTopBack];

  // Port (+X) & Starboard (-X) faces (outward CCW normals)
  b.quad(bfl, bbl, tbl, tfl, col, e, t);
  b.quad(bbr, bfr, tfr, tbr, shade(col, 0.94), e, t);
  // Leading edge (+Z)
  b.quad(bfr, bfl, tfl, tfr, shade(col, 0.96), e, t);
  // Trailing edge (-Z)
  b.quad(bbl, bbr, tbr, tbl, shade(col, 0.88), e, t);
  // Top cap (+Y)
  b.quad(tfl, tbl, tbr, tfr, shade(col, 1.04), e, t);
}

/** Horizontal engine nacelle along Z (intake at +Z, exhaust at -Z). */
function addTurbofanNacelle(
  b: VehicleGeoBuilder,
  cx: number,
  cy: number,
  zFront: number,
  zBack: number,
  rOuter: number,
  cowlCol: RGB,
  lipCol: RGB,
  coreCol: RGB,
  segs = 8
): void {
  const zLip = zFront - (zFront - zBack) * 0.18;
  const rRear = rOuter * 0.84;
  const rCore = rOuter * 0.68;

  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const c0 = Math.cos(a0), s0 = Math.sin(a0);
    const c1 = Math.cos(a1), s1 = Math.sin(a1);
    const f0: V3 = [cx + c0 * rOuter, cy + s0 * rOuter, zFront];
    const f1: V3 = [cx + c1 * rOuter, cy + s1 * rOuter, zFront];
    const l0: V3 = [cx + c0 * rOuter, cy + s0 * rOuter, zLip];
    const l1: V3 = [cx + c1 * rOuter, cy + s1 * rOuter, zLip];
    const r0: V3 = [cx + c0 * rRear, cy + s0 * rRear, zBack];
    const r1: V3 = [cx + c1 * rRear, cy + s1 * rRear, zBack];

    // Intake lip ring (outward CCW normals)
    b.quad(l0, l1, f1, f0, lipCol);
    // Main cowling body
    b.quad(r0, r1, l1, l0, i % 2 === 0 ? cowlCol : shade(cowlCol, 0.92));
    // Front fan core disc (+Z outward)
    b.tri([cx, cy, zFront - 0.002], [cx + c0 * rCore, cy + s0 * rCore, zFront], [cx + c1 * rCore, cy + s1 * rCore, zFront], coreCol);
    // Exhaust core (-Z outward)
    b.tri([cx, cy, zBack - 0.006], r1, r0, shade(coreCol, 0.85));
  }
}

/* ========================================================================================== */
/* 1. Regional Jet Geometry (`L = 0.62, wingspan = 0.56, H = 0.17, minY >= 0`)                */
/* ========================================================================================== */

export function buildRegionalJetGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();

  // Compact tricycle landing gear resting flush at y = 0.000
  b.box(0, 0.006, 0.21, 0.008, 0.022, 0.008, AIR_CORE);
  b.wheelX(0, 0.007, 0.21, 0.007, 0.008, BUS_TIRE, 6);
  for (const side of [-1, 1] as const) {
    b.box(side * 0.048, 0.007, -0.02, 0.008, 0.024, 0.008, AIR_CORE);
    b.wheelX(side * 0.048, 0.008, -0.02, 0.008, 0.010, BUS_TIRE, 6);
  }

  // Tapered crisp white fuselage (`z = -0.31..+0.31`, total L = 0.62)
  addLoftedFuselage(
    b,
    [
      { z: -0.31, rx: 0.001, ry: 0.001, cy: 0.068 },
      { z: -0.25, rx: 0.014, ry: 0.016, cy: 0.064 },
      { z: -0.16, rx: 0.032, ry: 0.033, cy: 0.056 },
      { z: 0.17, rx: 0.034, ry: 0.034, cy: 0.056 },
      { z: 0.25, rx: 0.023, ry: 0.023, cy: 0.052 },
      { z: 0.31, rx: 0.001, ry: 0.001, cy: 0.046 },
    ],
    AIR_WHITE,
    AIR_BELLY,
    10
  );

  // Subtle airline cheatline stripe (aTint = 1) along flanks
  b.box(0, 0.048, 0.0, 0.070, 0.007, 0.34, WHITE, { t: 1 });

  // Wraparound cockpit glass (`e = 0.55`) & glowing cabin window strips (`e = 0.82`)
  b.taperedBox(0, 0.056, 0.222, 0.054, 0.054, 0.038, 0.032, 0.017, -0.006, GLASS_DARK, { e: 0.55 });
  b.box(0, 0.060, 0.008, 0.071, 0.009, 0.30, GLASS_DARK, { e: 0.82 });

  // 24° swept main wings (`x = ±0.275`, total span = 0.56 with wingtip lights/winglets)
  for (const side of [-1, 1] as const) {
    addSweptWingPanel(
      b,
      side,
      0.028, 0.068, -0.056, 0.039, 0.014,
      0.272, -0.042, -0.098, 0.053, 0.006,
      AIR_WING, AIR_WING_BOT
    );
    // Upturned livery wingtips (`aTint = 1`)
    b.box(side * 0.275, 0.053, -0.074, 0.006, 0.022, 0.044, WHITE, { t: 1 });
    // Twin underwing nacelles (`#5c6570` / `#cfd6dc` lip / `#353b42` core)
    b.box(side * 0.102, 0.034, 0.008, 0.008, 0.014, 0.052, AIR_WING_BOT);
    addTurbofanNacelle(b, side * 0.102, 0.028, 0.052, -0.022, 0.016, AIR_NACELLE, AIR_LIP, AIR_CORE, 8);
    // Horizontal tail stabilizers
    addSweptWingPanel(
      b,
      side,
      0.010, -0.210, -0.278, 0.069, 0.007,
      0.108, -0.258, -0.296, 0.076, 0.004,
      AIR_WING, AIR_WING_BOT
    );
  }

  // Swept vertical tailfin (`aTint = 1` airline livery, top at H = 0.17)
  addVerticalFin(b, 0.072, 0.170, -0.172, -0.296, -0.262, -0.308, 0.012, 0.005, WHITE, 1, 0);

  // Nose & wing-root landing lights (`#fff8e6`, `e = 2.65`)
  b.box(0, 0.020, 0.228, 0.010, 0.009, 0.010, LANDING_LIGHT, { e: 2.65 });
  b.box(-0.052, 0.039, 0.058, 0.012, 0.009, 0.010, LANDING_LIGHT, { e: 2.65 });
  b.box(0.052, 0.039, 0.058, 0.012, 0.009, 0.010, LANDING_LIGHT, { e: 2.65 });

  // Port (+X) red & Starboard (-X) green nav lights (`e = 2.35`)
  b.box(0.278, 0.054, -0.048, 0.008, 0.008, 0.010, NAV_RED, { e: 2.35 });
  b.box(-0.278, 0.054, -0.048, 0.008, 0.008, 0.010, NAV_GREEN, { e: 2.35 });

  // Dorsal red anti-collision strobe (`e = 3.20`) & antiphase white wingtip strobes (`e = 3.95`)
  b.box(0, 0.089, 0.020, 0.009, 0.009, 0.011, STROBE_RED, { e: 3.20 });
  b.box(0.278, 0.054, -0.092, 0.008, 0.008, 0.010, STROBE_WHITE, { e: 3.95 });
  b.box(-0.278, 0.054, -0.092, 0.008, 0.008, 0.010, STROBE_WHITE, { e: 3.95 });

  return b.toGeometry();
}

/* ========================================================================================== */
/* 2. Widebody Airliner Geometry (`L = 1.12, wingspan = 1.04, H = 0.28, minY >= 0`)           */
/* ========================================================================================== */

export function buildWidebodyAirlinerGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();

  // Heavy twin-bogie landing gear resting flush at y = 0.000
  b.box(0, 0.008, 0.39, 0.012, 0.032, 0.012, AIR_CORE);
  b.wheelX(-0.008, 0.010, 0.39, 0.010, 0.008, BUS_TIRE, 6);
  b.wheelX(0.008, 0.010, 0.39, 0.010, 0.008, BUS_TIRE, 6);
  for (const side of [-1, 1] as const) {
    b.box(side * 0.088, 0.010, -0.03, 0.014, 0.036, 0.014, AIR_CORE);
    for (const wz of [-0.046, -0.014]) {
      b.wheelX(side * 0.088, 0.012, wz, 0.012, 0.018, BUS_TIRE, 6);
    }
  }

  // Sleek twin-aisle widebody fuselage (`z = -0.56..+0.56`, total L = 1.12)
  addLoftedFuselage(
    b,
    [
      { z: -0.56, rx: 0.001, ry: 0.001, cy: 0.112 },
      { z: -0.45, rx: 0.025, ry: 0.028, cy: 0.104 },
      { z: -0.30, rx: 0.056, ry: 0.057, cy: 0.092 },
      { z: 0.30, rx: 0.059, ry: 0.058, cy: 0.092 },
      { z: 0.44, rx: 0.042, ry: 0.042, cy: 0.084 },
      { z: 0.52, rx: 0.020, ry: 0.019, cy: 0.075 },
      { z: 0.56, rx: 0.001, ry: 0.001, cy: 0.070 },
    ],
    AIR_WHITE,
    AIR_BELLY,
    12
  );

  // Bold airline livery cheatline band (`aTint = 1`)
  b.box(0, 0.076, -0.01, 0.121, 0.012, 0.64, WHITE, { t: 1 });

  // Sculpted wraparound cockpit brow (`e = 0.55`) & 3 segmented cabin window rows (`e = 0.82`)
  b.taperedBox(0, 0.092, 0.432, 0.088, 0.084, 0.062, 0.050, 0.026, -0.012, GLASS_DARK, { e: 0.55 });
  b.box(0, 0.100, 0.21, 0.122, 0.013, 0.22, GLASS_DARK, { e: 0.82 });
  b.box(0, 0.100, -0.03, 0.122, 0.013, 0.20, GLASS_DARK, { e: 0.82 });
  b.box(0, 0.100, -0.26, 0.114, 0.013, 0.18, GLASS_DARK, { e: 0.82 });

  // Swept widebody wings + upturned livery winglets (`x = ±0.52`, span = 1.04)
  for (const side of [-1, 1] as const) {
    addSweptWingPanel(
      b,
      side,
      0.050, 0.140, -0.118, 0.062, 0.024,
      0.506, -0.118, -0.214, 0.092, 0.009,
      AIR_WING, AIR_WING_BOT
    );
    // Upturned sharklet winglets (`aTint = 1`)
    addSweptWingPanel(
      b,
      side,
      0.504, -0.120, -0.212, 0.094, 0.008,
      0.520, -0.168, -0.226, 0.148, 0.005,
      WHITE, WHITE, 1
    );
    // Twin large high-bypass underwing turbofans (`#cfd6dc` lip, `#353b42` core)
    b.box(side * 0.195, 0.058, 0.024, 0.014, 0.022, 0.092, AIR_WING_BOT);
    addTurbofanNacelle(b, side * 0.195, 0.044, 0.108, -0.032, 0.031, AIR_WHITE, AIR_LIP, AIR_CORE, 10);
    // Horizontal stabilizers
    addSweptWingPanel(
      b,
      side,
      0.018, -0.370, -0.500, 0.106, 0.012,
      0.206, -0.470, -0.542, 0.122, 0.006,
      AIR_WING, AIR_WING_BOT
    );
  }

  // Tall livery swept tailfin (`aTint = 1`, H = 0.28) + subtle glowing tail logo wash (`e = 1.85`)
  addVerticalFin(b, 0.118, 0.280, -0.326, -0.532, -0.478, -0.556, 0.020, 0.008, WHITE, 1, 0);
  // Tail wash floodlight strip on stabilizer root + tail logo highlight (`e = 1.85`)
  b.box(0, 0.188, -0.466, 0.021, 0.034, 0.056, TAIL_WASH, { e: 1.85, t: 1 });
  b.box(-0.026, 0.118, -0.438, 0.012, 0.006, 0.022, TAIL_WASH, { e: 1.85 });
  b.box(0.026, 0.118, -0.438, 0.012, 0.006, 0.022, TAIL_WASH, { e: 1.85 });

  // Landing lights (`#fff8e6`, `e = 2.65`)
  b.box(0, 0.032, 0.415, 0.016, 0.012, 0.014, LANDING_LIGHT, { e: 2.65 });
  b.box(-0.088, 0.062, 0.126, 0.020, 0.012, 0.014, LANDING_LIGHT, { e: 2.65 });
  b.box(0.088, 0.062, 0.126, 0.020, 0.012, 0.014, LANDING_LIGHT, { e: 2.65 });

  // Port (+X) red & Starboard (-X) green wingtip nav lights (`e = 2.35`)
  b.box(0.512, 0.094, -0.122, 0.012, 0.010, 0.014, NAV_RED, { e: 2.35 });
  b.box(-0.512, 0.094, -0.122, 0.012, 0.010, 0.014, NAV_GREEN, { e: 2.35 });

  // Antiphase strobes: dorsal/belly red beacons (`e = 3.20`) & white wingtip/tail strobes (`e = 3.95`)
  b.box(0, 0.150, 0.050, 0.013, 0.011, 0.014, STROBE_RED, { e: 3.20 });
  b.box(0, 0.033, 0.020, 0.012, 0.010, 0.014, STROBE_RED, { e: 3.20 });
  b.box(0.514, 0.094, -0.205, 0.012, 0.010, 0.014, STROBE_WHITE, { e: 3.95 });
  b.box(-0.514, 0.094, -0.205, 0.012, 0.010, 0.014, STROBE_WHITE, { e: 3.95 });
  b.box(0, 0.112, -0.558, 0.010, 0.010, 0.012, STROBE_WHITE, { e: 3.95 });

  return b.toGeometry();
}

/* ========================================================================================== */
/* 3. Ocean Cruise Ship Geometry (`L = 1.56, W = 0.44, minY = -0.02`, rendered @ 1.75x)       */
/* ========================================================================================== */

export function buildCruiseShipGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 1.56;
  const W = 0.44;

  // Sculpted 3-tier nautical hull (accounting for shipHull 1.08 flare so outer beam === 0.44)
  b.shipHull(L, W * 0.89, -0.02, 0.024, 0.90, 0.84, CRUISE_BOOT, CRUISE_NAVY);
  b.shipHull(L * 0.995, W * 0.91, 0.024, 0.062, 0.92, 0.86, CRUISE_NAVY, CRUISE_TEAK);
  b.shipHull(L * 0.99, W * 0.925, 0.062, 0.108, 0.92, 0.88, CRUISE_WHITE, CRUISE_TEAK);

  // Signature cruise-line hull sheer stripe (`aTint = 1`) along mid-hull flanks
  b.box(0, 0.060, -0.06, W * 0.975, 0.013, L * 0.68, WHITE, { t: 1 });

  // Orange lifeboat row tucked neatly along port & starboard promenade decks
  for (const side of [-1, 1] as const) {
    for (let i = 0; i < 4; i++) {
      b.box(side * (W * 0.44), 0.104, -0.34 + i * 0.21, 0.024, 0.018, 0.125, CRUISE_LIFEBOAT);
    }
  }

  // 4 stepped balcony decks (`y = 0.108..0.272`) with dark-glazed cabin ribbons (`e = 0.85` warm hotel-at-sea!)
  const decks: ReadonlyArray<{ y: number; w: number; len: number; zc: number }> = [
    { y: 0.108, w: W * 0.84, len: 1.08, zc: -0.06 },
    { y: 0.149, w: W * 0.81, len: 1.02, zc: -0.04 },
    { y: 0.190, w: W * 0.78, len: 0.95, zc: -0.02 },
    { y: 0.231, w: W * 0.74, len: 0.88, zc: 0.00 },
  ];
  for (let d = 0; d < decks.length; d++) {
    const dk = decks[d];
    // Recessed warm-glowing stateroom window band (`e = 0.85`)
    b.box(0, dk.y + 0.008, dk.zc, dk.w * 0.95, 0.025, dk.len * 0.94, GLASS_DARK, { e: 0.85 });
    // Crisp white stepped balcony deck slab & parapet overhang
    b.box(0, dk.y, dk.zc, dk.w, 0.009, dk.len, CRUISE_WHITE);
    b.box(0, dk.y + 0.032, dk.zc, dk.w * 1.01, 0.009, dk.len * 1.005, CRUISE_WHITE);
    // Vertical balcony dividers for unmistakable architectural texture
    for (let p = -3; p <= 3; p++) {
      b.box(0, dk.y + 0.009, dk.zc + p * (dk.len * 0.13), dk.w * 1.005, 0.023, 0.010, shade(CRUISE_WHITE, 0.94));
    }
  }

  // Panoramic navigation bridge wing (`e = 0.75`) cantilevered wider than cabin superstructure
  b.box(0, 0.238, 0.45, W * 0.78, 0.038, 0.13, CRUISE_WHITE);
  b.box(0, 0.250, 0.46, W * 1.02, 0.022, 0.062, CRUISE_WHITE);
  b.box(0, 0.254, 0.474, W * 1.00, 0.014, 0.046, GLASS_DARK, { e: 0.75 });

  // Aft teak lido terrace (`y = 0.272`), turquoise swimming pool (`e = 1.55`), & glass sky-dome (`e = 0.90`)
  b.box(0, 0.272, -0.02, W * 0.72, 0.008, 0.86, CRUISE_TEAK);
  // White pool deck rim + glowing turquoise pool basin
  b.box(0, 0.278, -0.02, 0.17, 0.006, 0.30, CRUISE_WHITE);
  b.box(0, 0.281, -0.02, 0.14, 0.005, 0.255, CRUISE_POOL, { e: 1.55 });
  // Aft jacuzzi spa
  b.box(0, 0.279, -0.24, 0.09, 0.006, 0.085, CRUISE_WHITE);
  b.box(0, 0.282, -0.24, 0.07, 0.005, 0.062, CRUISE_POOL, { e: 1.55 });
  // Faceted glass sky-dome lounge forward of the pool (`e = 0.90`)
  b.taperedBox(0, 0.278, 0.26, 0.21, 0.18, 0.135, 0.11, 0.046, -0.01, CRUISE_DOME, { e: 0.90 });
  b.box(0, 0.324, 0.25, 0.125, 0.006, 0.10, CRUISE_WHITE);

  // Raked signature whale-tail funnel (`aTint = 1`, `#474e58` cap, funnel wash `e = 1.75`)
  b.taperedBox(0, 0.278, -0.34, 0.11, 0.15, 0.078, 0.10, 0.088, -0.032, WHITE, { t: 1 });
  // Signature flared whale-tail side wings
  b.taperedBox(0, 0.344, -0.37, 0.09, 0.075, 0.21, 0.052, 0.024, -0.014, WHITE, { t: 1 });
  b.box(0, 0.368, -0.382, 0.214, 0.014, 0.056, CRUISE_CAP);
  // Subtle funnel wash light strips (`e = 1.75`)
  b.box(0, 0.312, -0.354, 0.102, 0.018, 0.082, CRUISE_FUNNEL_WASH, { e: 1.75 });

  // Foremast, radar bar & navigation lights (`2.20..2.30`)
  b.cylinderY(0, 0.276, 0.42, 0.011, 0.007, 0.108, CRUISE_WHITE, 6);
  b.box(0, 0.348, 0.42, 0.082, 0.007, 0.010, CRUISE_WHITE);
  b.box(0, 0.384, 0.42, 0.014, 0.012, 0.014, BUS_HL, { e: 2.30 });
  b.box(0, 0.112, L * 0.47, 0.014, 0.012, 0.014, BUS_HL, { e: 2.20 });
  // Port (+X) red & Starboard (-X) green bridge-wing nav lights
  b.box(W * 0.512, 0.262, 0.46, 0.011, 0.012, 0.014, NAV_RED, { e: 2.30 });
  b.box(-W * 0.512, 0.262, 0.46, 0.011, 0.012, 0.014, NAV_GREEN, { e: 2.30 });

  return b.toGeometry();
}

/* ========================================================================================== */
/* 4. Open-Top Double-Decker Tour Bus (`L = 0.248, W = 0.078, H = 0.124, minY = 0`)           */
/* ========================================================================================== */

export function buildTourBusGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const L = 0.248;
  const W = 0.078;

  // Underbody chassis & 4 wheels resting cleanly at minY = 0.000
  b.box(0, 0.009, 0, W * 0.90, 0.008, L * 0.95, BUS_CHASSIS);
  const wx = W * 0.46;
  const r = 0.013;
  for (const wz of [L * 0.31, -L * 0.31]) {
    b.wheelX(-wx, r, wz, r, 0.009, BUS_TIRE);
    b.wheelX(wx, r, wz, r, 0.009, BUS_TIRE);
    b.wheelX(-wx - 0.0052, r, wz, r * 0.5, 0.002, BUS_HUB, 6);
    b.wheelX(wx + 0.0052, r, wz, r * 0.5, 0.002, BUS_HUB, 6);
  }

  // Lower deck shell (`aTint = 1` defaulting to Heritage Crimson `#c42636`)
  b.box(0, 0.015, 0, W, 0.059, L, WHITE, { t: 1 });
  // Tour Gold `#e0b038` waist stripe wrapping sides & front
  b.box(0, 0.037, 0, W + 0.0025, 0.007, L + 0.001, BUS_GOLD);
  // Glowing lower cabin windows (`e = 0.95`) + front lower windscreen
  b.box(0, 0.047, -0.006, W + 0.0015, 0.021, L * 0.84, GLASS_DARK, { e: 0.95 });
  b.box(0, 0.046, L * 0.482, W * 0.86, 0.021, 0.010, GLASS_DARK, { e: 0.95 });
  // Gold glowing front destination sign (`#ffe58f`, `e = 1.95`)
  b.box(0, 0.068, L * 0.496, W * 0.58, 0.007, 0.005, BUS_SIGN, { e: 1.95 });
  // Headlights (`2.30`) & taillights (`2.00`)
  const lx = W * 0.34;
  b.box(-lx, 0.022, L * 0.5 + 0.001, W * 0.22, 0.009, 0.006, BUS_HL, { e: 2.30 });
  b.box(lx, 0.022, L * 0.5 + 0.001, W * 0.22, 0.009, 0.006, BUS_HL, { e: 2.30 });
  b.box(-lx, 0.022, -L * 0.5 - 0.001, W * 0.22, 0.009, 0.006, BUS_TL, { e: 2.00 });
  b.box(lx, 0.022, -L * 0.5 - 0.001, W * 0.22, 0.009, 0.006, BUS_TL, { e: 2.00 });

  // Upper deck floor slab (`y = 0.074..0.078`)
  b.box(0, 0.074, 0, W * 0.96, 0.004, L * 0.98, BUS_DECK);

  // Forward 28% cream/crimson canopy + panoramic windscreen (`z = +0.055..+0.123`)
  const canopyLen = L * 0.28; // 0.0694
  const canopyCz = L * 0.5 - canopyLen * 0.5 - 0.001;
  // Upper forward side walls + panoramic windscreen (`e = 0.70`)
  b.box(-W * 0.47, 0.078, canopyCz, 0.005, 0.036, canopyLen, WHITE, { t: 1 });
  b.box(W * 0.47, 0.078, canopyCz, 0.005, 0.036, canopyLen, WHITE, { t: 1 });
  b.taperedBox(0, 0.079, L * 0.452, W * 0.88, 0.020, W * 0.84, 0.012, 0.034, -0.006, GLASS_DARK, { e: 0.70 });
  // Crimson canopy brow + cream roof cap (top = 0.124)
  b.box(0, 0.113, canopyCz, W * 0.99, 0.005, canopyLen + 0.002, WHITE, { t: 1 });
  b.box(0, 0.118, canopyCz - 0.002, W * 0.94, 0.006, canopyLen - 0.002, BUS_CREAM);

  // Rear 72% open-air deck (`z = -0.122..+0.055`): crimson parapets + gold safety handrail
  const openLen = L * 0.71;
  const openCz = -L * 0.5 + openLen * 0.5 + 0.001;
  b.box(-W * 0.475, 0.076, openCz, 0.005, 0.021, openLen, WHITE, { t: 1 });
  b.box(W * 0.475, 0.076, openCz, 0.005, 0.021, openLen, WHITE, { t: 1 });
  b.box(0, 0.076, -L * 0.5 + 0.003, W * 0.96, 0.021, 0.005, WHITE, { t: 1 });
  // Tour Gold safety handrail elevated 3mm above parapet top on stanchions (zero coplanar overlap!)
  b.box(-W * 0.475, 0.100, openCz, 0.004, 0.0035, openLen, BUS_GOLD);
  b.box(W * 0.475, 0.100, openCz, 0.004, 0.0035, openLen, BUS_GOLD);
  b.box(0, 0.100, -L * 0.5 + 0.003, W * 0.96, 0.0035, 0.004, BUS_GOLD);
  for (const sz of [-0.105, -0.050, 0.005, 0.050]) {
    b.box(-W * 0.475, 0.097, sz, 0.003, 0.004, 0.003, BUS_GOLD);
    b.box(W * 0.475, 0.097, sz, 0.003, 0.004, 0.003, BUS_GOLD);
  }

  // 4 upper-deck bench rows + 7 colorful miniature seated tourists (0 extra draw calls!)
  const seatZs = [-0.096, -0.054, -0.012, 0.030];
  for (let row = 0; row < seatZs.length; row++) {
    const rz = seatZs[row];
    for (const side of [-1, 1] as const) {
      // Seat cushion + backrest
      b.box(side * 0.020, 0.078, rz, 0.024, 0.006, 0.014, BUS_SEAT);
      b.box(side * 0.020, 0.084, rz - 0.005, 0.024, 0.012, 0.004, shade(BUS_SEAT, 1.12));
    }
  }
  const touristSeats: ReadonlyArray<readonly [number, number]> = [
    [-0.020, -0.095],
    [0.020, -0.095],
    [-0.020, -0.053],
    [0.020, -0.053],
    [-0.020, -0.011],
    [0.020, -0.011],
    [0.020, 0.031],
  ];
  for (let i = 0; i < touristSeats.length; i++) {
    const [tx, tz] = touristSeats[i];
    const coat = TOURIST_COATS[i % TOURIST_COATS.length];
    const skin = TOURIST_SKINS[i % TOURIST_SKINS.length];
    const hair = TOURIST_HAIR[i % TOURIST_HAIR.length];
    // Seated torso (holiday jacket) + warm skin head + hair/sunhat cap
    b.box(tx, 0.085, tz + 0.001, 0.015, 0.016, 0.010, coat);
    b.box(tx, 0.101, tz + 0.002, 0.011, 0.011, 0.010, skin);
    b.box(tx, 0.111, tz + 0.001, 0.0125, 0.0045, 0.0115, hair);
  }

  return b.toGeometry();
}

/* ========================================================================================== */
/* Pure Deterministic 42s Airliner Flight State Machine                                       */
/* ========================================================================================== */

export type AirportFlightPhase =
  | 'apron_lineup'
  | 'takeoff_roll'
  | 'climb_turnout'
  | 'overflight_arc'
  | 'final_approach'
  | 'rollout_taxi';

export interface AirportFlightSample {
  phase: AirportFlightPhase;
  /** Local airport coordinates `(u, y, v)` relative to `RideLotFrame`. */
  u: number;
  y: number;
  v: number;
  /** Local horizontal tangent `(du, dv)` (unit length). */
  du: number;
  dv: number;
  /** Nose pitch in radians (`+` = nose up, `-` = nose down). */
  pitchRad: number;
  /** Banking roll in radians (`-` = port wing down in left turn). */
  rollRad: number;
  /** True when landing lights / approach strobes should emit bright `LightDotPool` glows. */
  landingLightsOn: boolean;
  /** True when airborne (off runway surface). */
  airborne: boolean;
}

function smoothstep01(t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
}

const DEG2RAD = Math.PI / 180;
const PITCH_TAKEOFF = 14 * DEG2RAD;
const ROLL_BANK = 18 * DEG2RAD;
const APPROACH_SLOPE = Math.tan(8 * DEG2RAD);
const PITCH_APPROACH = -8 * DEG2RAD;

/**
 * Pure deterministic 42s flight loop in airport-local `(u, y, v)` coordinates.
 * Seamless C0 closed loop from terminal apron gate -> runway lineup -> takeoff acceleration &
 * +14° rotation -> ±18° banking turnout to cruise altitude (`+2.6` regional / `+3.4` widebody) ->
 * scenic overflight downwind & base turn -> shallow 8° final approach & touchdown flare ->
 * rollout & taxiway return to apron gate.
 */
export function sampleAirportFlightPhase(
  timeSec: number,
  layout: AirportLayoutSpec,
  isWidebody: boolean,
  out?: AirportFlightSample
): AirportFlightSample {
  const cycT = ((timeSec % AIRPORT_FLIGHT_CYCLE_SEC) + AIRPORT_FLIGHT_CYCLE_SEC) % AIRPORT_FLIGHT_CYCLE_SEC;
  const t = cycT * (42.0 / AIRPORT_FLIGHT_CYCLE_SEC);
  const runV = layout.runwayV;
  const apronV = layout.apronV;
  const halfU = layout.runwayHalfU;
  const runY = layout.runwayY;

  const gateU = halfU * 0.22;
  const startU = -halfU + (isWidebody ? 0.42 : 0.28);
  const liftoffU = halfU - (isWidebody ? 0.36 : 0.24);
  const climbExitU = liftoffU + (isWidebody ? 2.1 : 1.6);
  const climbExitY = runY + (isWidebody ? 0.62 : 0.48);
  const cruiseAlt = runY + (isWidebody ? 3.4 : 2.6);
  const turnR = isWidebody ? 5.6 : 4.2;
  const approachEntryU = startU - (isWidebody ? 4.4 : 3.4);
  const touchdownU = -halfU + (isWidebody ? 0.62 : 0.38);
  const rolloutEndU = halfU - (isWidebody ? 0.45 : 0.30);
  const approachEntryY = runY + (touchdownU - approachEntryU) * APPROACH_SLOPE;

  let phase: AirportFlightPhase;
  let u = gateU;
  let y = runY;
  let v = apronV;
  let du = -1;
  let dv = 0;
  let pitchRad = 0;
  let rollRad = 0;
  let landingLightsOn = false;
  let airborne = false;

  if (t < 5.0) {
    // Phase 1 (0..5s): Apron taxi & runway threshold lineup
    phase = 'apron_lineup';
    if (t < 2.8) {
      const p = smoothstep01(t / 2.8);
      u = gateU + (startU - gateU) * p;
      v = apronV;
      du = -1;
      dv = 0;
    } else {
      // Smooth 180° left U-turn from apron (startU, apronV, heading -U) onto runway (startU, runV, heading +U)
      const q = (t - 2.8) / 2.2;
      const th = q * Math.PI;
      const midV = (apronV + runV) * 0.5;
      const rV = (apronV - runV) * 0.5;
      const rU = Math.min(0.42, rV * 1.15);
      u = startU - Math.sin(th) * rU;
      v = midV + Math.cos(th) * rV;
      du = -Math.cos(th) * rU;
      dv = -Math.sin(th) * rV;
    }
    landingLightsOn = t >= 4.2;
  } else if (t < 11.0) {
    // Phase 2 (5..11s): Takeoff acceleration along runway centerline & +14° rotation
    phase = 'takeoff_roll';
    const p = (t - 5.0) / 6.0;
    u = startU + (climbExitU - startU) * Math.pow(p, 1.85);
    v = runV;
    du = 1;
    dv = 0;
    if (p >= 0.58) {
      const rotP = (p - 0.58) / 0.42;
      const s = smoothstep01(rotP);
      pitchRad = PITCH_TAKEOFF * s;
      y = runY + (climbExitY - runY) * rotP * rotP;
      airborne = rotP > 0.08;
    }
    landingLightsOn = true;
  } else if (t < 18.0) {
    // Phase 3 (11..18s): Initial climb & -18° banking 180° turnout to cruise altitude
    phase = 'climb_turnout';
    const q = (t - 11.0) / 7.0;
    const th = Math.PI * q;
    u = climbExitU + Math.sin(th) * turnR;
    v = runV - turnR * (1 - Math.cos(th));
    du = Math.cos(th);
    dv = -Math.sin(th);
    const s = smoothstep01(q);
    y = climbExitY + (cruiseAlt - climbExitY) * s;
    pitchRad = PITCH_TAKEOFF * (1 - s);
    rollRad = -ROLL_BANK * Math.sin(th);
    airborne = true;
    landingLightsOn = q < 0.25;
  } else if (t < 29.0) {
    // Phase 4 (18..29s): Scenic overflight downwind & banking base-to-final alignment arc
    phase = 'overflight_arc';
    airborne = true;
    if (t < 23.0) {
      const q = (t - 18.0) / 5.0;
      u = climbExitU + (approachEntryU - climbExitU) * q;
      v = runV - 2 * turnR;
      y = cruiseAlt;
      du = -1;
      dv = 0;
      pitchRad = 0;
      rollRad = 0;
    } else {
      const q = (t - 23.0) / 6.0;
      const th = Math.PI * q;
      u = approachEntryU - Math.sin(th) * turnR;
      v = runV - turnR * (1 + Math.cos(th));
      du = -Math.cos(th);
      dv = Math.sin(th);
      const s = smoothstep01(q);
      y = cruiseAlt + (approachEntryY - cruiseAlt) * s;
      pitchRad = PITCH_APPROACH * s;
      rollRad = -ROLL_BANK * Math.sin(th);
      landingLightsOn = q > 0.72;
    }
  } else if (t < 36.0) {
    // Phase 5 (29..36s): Shallow 8° final approach along runway centerline & touchdown flare
    phase = 'final_approach';
    const p = (t - 29.0) / 7.0;
    u = approachEntryU + (touchdownU - approachEntryU) * p;
    v = runV;
    du = 1;
    dv = 0;
    const linY = runY + (touchdownU - u) * APPROACH_SLOPE;
    if (p < 0.80) {
      y = linY;
      pitchRad = PITCH_APPROACH;
    } else {
      const fp = (p - 0.80) / 0.20;
      // Gentle nose-up touchdown flare tapering smoothly to level at wheels-down
      const flareArch = Math.sin(fp * Math.PI);
      y = Math.max(runY, linY + flareArch * 0.024 * (1 - fp));
      pitchRad = PITCH_APPROACH * (1 - smoothstep01(fp)) + 4.5 * DEG2RAD * flareArch;
    }
    airborne = p < 0.98;
    landingLightsOn = true;
  } else {
    // Phase 6 (36..42s): Decelerating rollout & taxiway return to terminal apron gate
    phase = 'rollout_taxi';
    if (t < 39.4) {
      const p = (t - 36.0) / 3.4;
      const decel = 1 - (1 - p) * (1 - p);
      u = touchdownU + (rolloutEndU - touchdownU) * decel;
      v = runV;
      du = 1;
      dv = 0;
      landingLightsOn = p < 0.55;
    } else {
      // Smooth taxiway curve from runway exit (rolloutEndU, runV) back to terminal gate (gateU, apronV)
      const q = (t - 39.4) / 2.6;
      if (q < 0.52) {
        const th = (q / 0.52) * Math.PI;
        const midV = (runV + apronV) * 0.5;
        const rV = (apronV - runV) * 0.5;
        const rU = Math.min(0.42, rV * 1.15);
        u = rolloutEndU + Math.sin(th) * rU;
        v = midV - Math.cos(th) * rV;
        du = Math.cos(th) * rU;
        dv = Math.sin(th) * rV;
      } else {
        const gp = smoothstep01((q - 0.52) / 0.48);
        u = rolloutEndU + (gateU - rolloutEndU) * gp;
        v = apronV;
        du = -1;
        dv = 0;
      }
    }
  }

  const dLen = Math.hypot(du, dv) || 1;
  du /= dLen;
  dv /= dLen;

  const res = out ?? {
    phase,
    u,
    y,
    v,
    du,
    dv,
    pitchRad,
    rollRad,
    landingLightsOn,
    airborne,
  };
  res.phase = phase;
  res.u = u;
  res.y = y;
  res.v = v;
  res.du = du;
  res.dv = dv;
  res.pitchRad = pitchRad;
  res.rollRad = rollRad;
  res.landingLightsOn = landingLightsOn;
  res.airborne = airborne;
  return res;
}

/* ========================================================================================== */
/* TourismVehicles3D Class (4 Dedicated InstancedMesh Pools)                                  */
/* ========================================================================================== */

interface CachedAirportSite {
  tx: number;
  ty: number;
  isIntl: boolean;
  frame: RideLotFrame;
  layout: AirportLayoutSpec;
  seed: number;
  operating: boolean;
}

interface CachedCruiseTerminal {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
}

/** Resolves a coastal Cruise Terminal's water-facing normal (+V) matching `tourismTransport.ts` `pickCruiseRot`. */
function resolveCruiseTerminalFrame(tiles: Tile[][], t: Tile, ox: number, oy: number): CachedCruiseTerminal {
  const sz = getMultiTileSize(t);
  const w = sz.w;
  const h = sz.h;
  const cx = ox + w * 0.5;
  const cz = oy + h * 0.5;
  const edgeHasWater = (s: number): boolean => {
    if (s === 0) {
      for (let dx = 0; dx < w; dx++) if (isWaterTile(tiles[oy + h]?.[ox + dx])) return true;
      return false;
    }
    if (s === 1) {
      for (let dy = 0; dy < h; dy++) if (isWaterTile(tiles[oy + dy]?.[ox + w])) return true;
      return false;
    }
    if (s === 2) {
      for (let dx = 0; dx < w; dx++) if (isWaterTile(tiles[oy - 1]?.[ox + dx])) return true;
      return false;
    }
    for (let dy = 0; dy < h; dy++) if (isWaterTile(tiles[oy + dy]?.[ox - 1])) return true;
    return false;
  };
  let rot: number;
  if (t.buildingRot !== undefined) {
    rot = ((t.buildingRot % 4) + 4) % 4;
  } else {
    const order = w >= h ? [0, 2, 1, 3] : [1, 3, 0, 2];
    rot = resolveRideLotFrame(tiles, t, ox, oy).rot;
    for (let i = 0; i < order.length; i++) {
      if (edgeHasWater(order[i])) {
        rot = order[i];
        break;
      }
    }
  }
  const V = [[0, 1], [1, 0], [0, -1], [-1, 0]][rot];
  const U = [[1, 0], [0, -1], [-1, 0], [0, 1]][rot];
  return { cx, cz, ux: U[0], uz: U[1], vx: V[0], vz: V[1] };
}

interface CruiseTrack {
  hx: number;
  hz: number;
  lastX: number;
  lastZ: number;
  lastAnimPhase: number;
  speed: number;
  berthAlpha: number;
  lastSeenStamp: number;
}

export interface TourismVehiclesActiveCounts {
  regionalJets: number;
  widebodies: number;
  cruiseShips: number;
  tourBuses: number;
}

function isAirportOperating(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.buildProgress < 80) return false;
  if (t.powered === false || t.missingUtility === 'power') return false;
  if (isAbandonedLook(t)) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if (t.onFire > 0) return false;
  return true;
}

interface PoolEntry {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  cap: number;
  count: number;
}

function createVehiclePool(
  parent: THREE.Group,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  depthMat: THREE.MeshDepthMaterial,
  cap: number,
  castShadow: boolean
): PoolEntry {
  const swingAttr = new THREE.InstancedBufferAttribute(new Float32Array(cap), 1);
  swingAttr.setUsage(THREE.StaticDrawUsage);
  geo.setAttribute('aSwing', swingAttr);

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  if (castShadow) mesh.customDepthMaterial = depthMat;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);
  return { mesh, geo, cap, count: 0 };
}

export class TourismVehicles3D {
  public readonly group = new THREE.Group();
  private readonly regionalJetPool: PoolEntry;
  private readonly widebodyPool: PoolEntry;
  private readonly cruiseShipPool: PoolEntry;
  private readonly tourBusPool: PoolEntry;
  private readonly allPools: readonly PoolEntry[];

  private airports: CachedAirportSite[] = [];
  private cruiseTerminals: CachedCruiseTerminal[] = [];
  /**
   * Rescan scheduling: structure edits only (an airport's `buildProgress` / power / damage are re-read live every
   * frame by `syncAirportOperatingFlags`, so construction-progress marks never need a rescan), 2.5 s throttle,
   * `deferRebuild` and the shared per-frame token.
   */
  public readonly rescanGate = new RescanGate(100, AIRPORT_RESCAN_SEC);
  private readonly cruiseTracks = new Map<number, CruiseTrack>();
  private frameStamp = 0;
  private disposed = false;

  // Pre-allocated scratch math (zero per-frame heap allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _basis = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _fwd = new THREE.Vector3();
  private readonly _right0 = new THREE.Vector3();
  private readonly _up0 = new THREE.Vector3();
  private readonly _right = new THREE.Vector3();
  private readonly _up = new THREE.Vector3();
  private readonly _worldUp = new THREE.Vector3(0, 1, 0);
  private readonly _flight: AirportFlightSample = {
    phase: 'apron_lineup',
    u: 0,
    y: 0,
    v: 0,
    du: 1,
    dv: 0,
    pitchRad: 0,
    rollRad: 0,
    landingLightsOn: false,
    airborne: false,
  };

  private emitterRef: DynamicEmitter | null = null;

  constructor(root: THREE.Group) {
    this.group.name = 'tourism-vehicles-3d';
    root.add(this.group);

    const mat = getDynamicVehicleMaterial();
    const depthMat = getDynamicDepthMaterial();

    // Airborne aircraft pools disable shadow casting so the dynamic shadow map stays fast!
    this.regionalJetPool = createVehiclePool(
      this.group,
      'tourism-regional-jets',
      buildRegionalJetGeo(),
      mat,
      depthMat,
      TOURISM_VEHICLE_CAPS.regionalJet,
      false
    );
    this.widebodyPool = createVehiclePool(
      this.group,
      'tourism-widebody-airliners',
      buildWidebodyAirlinerGeo(),
      mat,
      depthMat,
      TOURISM_VEHICLE_CAPS.widebody,
      false
    );
    this.cruiseShipPool = createVehiclePool(
      this.group,
      'tourism-cruise-ships',
      buildCruiseShipGeo(),
      mat,
      depthMat,
      TOURISM_VEHICLE_CAPS.cruiseShip,
      true
    );
    this.tourBusPool = createVehiclePool(
      this.group,
      'tourism-tour-buses',
      buildTourBusGeo(),
      mat,
      depthMat,
      TOURISM_VEHICLE_CAPS.tourBus,
      true
    );

    this.allPools = [this.regionalJetPool, this.widebodyPool, this.cruiseShipPool, this.tourBusPool];
  }

  public invalidate(): void {
    this.rescanGate.invalidate();
    this.airports.length = 0;
    this.cruiseTerminals.length = 0;
    this.cruiseTracks.clear();
  }

  /** Reset per-frame instance write cursors before `TransitManager.update` submits tour buses. */
  public beginFrame(emitter?: DynamicEmitter): void {
    this.emitterRef = emitter ?? null;
    this.regionalJetPool.count = 0;
    this.widebodyPool.count = 0;
    this.cruiseShipPool.count = 0;
    this.tourBusPool.count = 0;
  }

  /** Submit a single double-decker Tour Bus from `TransitManager` (reusing 100% of road spline physics). */
  public emitTourBus(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    tintHex = TOUR_BUS_DEFAULT_HEX
  ): void {
    const pool = this.tourBusPool;
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;

    const yaw = Math.atan2(dx, dz);
    const horiz = Math.hypot(dx, dz) || 1;
    const pitch = -Math.atan2(dy, horiz);

    this._pos.set(x, y, z);
    this._euler.set(pitch, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(TOUR_BUS_RENDER_SCALE, TOUR_BUS_RENDER_SCALE, TOUR_BUS_RENDER_SCALE);
    this._mat.compose(this._pos, this._quat, this._scale);

    pool.mesh.setMatrixAt(idx, this._mat);
    pool.mesh.setColorAt(idx, this._col.setHex(Number.isFinite(tintHex) ? tintHex : TOUR_BUS_DEFAULT_HEX));
    this.emitterRef?.emitContactShadow?.(x, y + 0.009, z, dx, dy, dz, 0.22, 0.54, 0.46);
  }

  public getActiveCounts(): TourismVehiclesActiveCounts {
    return {
      regionalJets: this.regionalJetPool.count,
      widebodies: this.widebodyPool.count,
      cruiseShips: this.cruiseShipPool.count,
      tourBuses: this.tourBusPool.count,
    };
  }

  private rescanAirportsIfNeeded(
    state: WorldState,
    timeSec: number,
    deferRebuild: boolean,
    budget?: RescanFrameBudget | null
  ): void {
    if (!this.rescanGate.check(state, timeSec, deferRebuild, budget)) {
      this.syncAirportOperatingFlags(state.tiles);
      return;
    }

    this.airports.length = 0;
    this.cruiseTerminals.length = 0;

    const tiles = state.tiles;
    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      if (!row) continue;
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (!t) continue;
        const st = t.structure;
        // Cheap structure test first: isMultiTilePrimary on all 83k tiles dominated the scan
        if (st !== 'cruise_terminal' && st !== 'regional_airport' && st !== 'international_airport') continue;
        if (!isMultiTilePrimary(t)) continue;
        if (t.structure === 'cruise_terminal') {
          this.cruiseTerminals.push(resolveCruiseTerminalFrame(tiles, t, x, y));
          continue;
        }
        if (t.structure !== 'regional_airport' && t.structure !== 'international_airport') continue;
        const isIntl = t.structure === 'international_airport';
        this.airports.push({
          tx: x,
          ty: y,
          isIntl,
          frame: resolveRideLotFrame(tiles, t, x, y),
          layout: isIntl ? INTL_AIRPORT_LAYOUT : REGIONAL_AIRPORT_LAYOUT,
          seed: hash01(x, y, 811),
          operating: isAirportOperating(t),
        });
      }
    }
  }

  private syncAirportOperatingFlags(tiles: Tile[][]): void {
    for (let i = 0; i < this.airports.length; i++) {
      const ap = this.airports[i];
      ap.operating = isAirportOperating(tiles[ap.ty]?.[ap.tx]);
    }
  }

  private updateAirports(
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    if (this.airports.length === 0) return;
    const airportCullR = cullR + 18;
    const airportCullR2 = airportCullR * airportCullR;

    for (let i = 0; i < this.airports.length; i++) {
      const ap = this.airports[i];
      if (!ap.operating) continue;
      const dxC = ap.frame.cx - targetX;
      const dzC = ap.frame.cz - targetZ;
      if (dxC * dxC + dzC * dzC > airportCullR2) continue;

      const slots = ap.isIntl ? 3 : 2;
      const pool = ap.isIntl ? this.widebodyPool : this.regionalJetPool;
      const fr = ap.frame;

      for (let s = 0; s < slots; s++) {
        if (pool.count >= pool.cap) break;
        const slotTime = timeSec + (ap.seed + s / slots) * AIRPORT_FLIGHT_CYCLE_SEC;
        const fl = sampleAirportFlightPhase(slotTime, ap.layout, ap.isIntl, this._flight);

        const wx = fr.cx + fl.u * fr.Ux + fl.v * fr.Vx;
        const wy = fr.y0 + fl.y;
        const wz = fr.cz + fl.u * fr.Uz + fl.v * fr.Vz;

        const cp = Math.cos(fl.pitchRad);
        const sp = Math.sin(fl.pitchRad);
        const wF = lotDirToWorld(fr, fl.du * cp, sp, fl.dv * cp);
        this._fwd.set(wF[0], wF[1], wF[2]).normalize();
        this._right0.crossVectors(this._worldUp, this._fwd);
        if (this._right0.lengthSq() < 1e-8) {
          this._right0.set(1, 0, 0);
        } else {
          this._right0.normalize();
        }
        this._up0.crossVectors(this._fwd, this._right0).normalize();

        const cb = Math.cos(fl.rollRad);
        const sb = Math.sin(fl.rollRad);
        this._right.set(
          this._right0.x * cb + this._up0.x * sb,
          this._right0.y * cb + this._up0.y * sb,
          this._right0.z * cb + this._up0.z * sb
        );
        this._up.set(
          -this._right0.x * sb + this._up0.x * cb,
          -this._right0.y * sb + this._up0.y * cb,
          -this._right0.z * sb + this._up0.z * cb
        );

        this._basis.makeBasis(this._right, this._up, this._fwd);
        this._quat.setFromRotationMatrix(this._basis);
        this._pos.set(wx, wy, wz);
        this._scale.set(1, 1, 1);
        this._mat.compose(this._pos, this._quat, this._scale);

        const idx = pool.count++;
        pool.mesh.setMatrixAt(idx, this._mat);
        const livery = AIRLINE_LIVERIES[(i * 3 + s) % AIRLINE_LIVERIES.length];
        pool.mesh.setColorAt(idx, this._col.setHex(livery));
        const sh = computeAirShadow(wy - fr.y0, ap.isIntl ? 0.56 : 0.36, ap.isIntl ? 0.72 : 0.48, 0.34);
        emitter.emitContactShadow?.(wx, fr.y0 + 0.014, wz, this._fwd.x, 0, this._fwd.z, sh.w, sh.l, sh.alpha);

        // Emit landing light & strobe dots into LightDotPool when near runway / approach
        if (fl.landingLightsOn) {
          const noseDist = ap.isIntl ? 0.44 : 0.24;
          const gain = 1.15 + 1.35 * nightFactor;
          emitter.emitLight(
            wx + this._fwd.x * noseDist,
            wy + 0.03 + this._fwd.y * noseDist,
            wz + this._fwd.z * noseDist,
            2.3 * gain,
            2.15 * gain,
            1.75 * gain,
            ap.isIntl ? 0.088 : 0.068
          );
        }
        if (fl.airborne && nightFactor > 0.15) {
          const strobePhase = (timeSec * 1.4 + s * 0.37 + ap.seed) % 1;
          if (strobePhase < 0.14) {
            const wingHalf = ap.isIntl ? 0.51 : 0.275;
            const g = 2.4 * nightFactor;
            emitter.emitLight(
              wx + this._right.x * wingHalf,
              wy + 0.06 + this._right.y * wingHalf,
              wz + this._right.z * wingHalf,
              g,
              g,
              g * 1.08,
              0.055
            );
            emitter.emitLight(
              wx - this._right.x * wingHalf,
              wy + 0.06 - this._right.y * wingHalf,
              wz - this._right.z * wingHalf,
              g,
              g,
              g * 1.08,
              0.055
            );
          }
        }
      }
    }
  }

  private updateCruiseShips(
    state: WorldState,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    seaRiseY = 0
  ): void {
    const units = state.units;
    const tiles = state.tiles;
    const stepDt = clamp(dt, 0, 0.1);
    const cullR2 = (cullR + 4) * (cullR + 4);
    const lightLevel = nightLightLevel(nightFactor);
    const stamp = ++this.frameStamp;
    const pool = this.cruiseShipPool;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.role !== 'cruise_ship' || u.hp <= 0) continue;

      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      let track = this.cruiseTracks.get(u.id);
      if (!track) {
        let ix = u.tx - u.x;
        let iz = u.ty - u.y;
        const il = Math.hypot(ix, iz);
        if (il > 0.01) {
          ix /= il;
          iz /= il;
        } else {
          ix = 1;
          iz = 0;
        }
        const initialSpeed = u.state !== 'idle' && distToTarget > 0.05 ? 0.65 : 0;
        track = {
          hx: ix,
          hz: iz,
          lastX: u.x,
          lastZ: u.y,
          lastAnimPhase: u.animPhase,
          speed: initialSpeed,
          berthAlpha: initialSpeed <= 0.08 ? 1 : 0,
          lastSeenStamp: stamp,
        };
        this.cruiseTracks.set(u.id, track);
      } else {
        track.lastSeenStamp = stamp;
        const mdx = u.x - track.lastX;
        const mdz = u.y - track.lastZ;
        const mLen = Math.hypot(mdx, mdz);
        let targetHx = track.hx;
        let targetHz = track.hz;
        if (mLen > 0.0015) {
          targetHx = mdx / mLen;
          targetHz = mdz / mLen;
        } else if (distToTarget > 0.05) {
          targetHx = (u.tx - u.x) / distToTarget;
          targetHz = (u.ty - u.y) / distToTarget;
        }
        const blend = clamp(stepDt * 5.0, 0.06, 0.28);
        track.hx += (targetHx - track.hx) * blend;
        track.hz += (targetHz - track.hz) * blend;
        const hl = Math.hypot(track.hx, track.hz) || 1;
        track.hx /= hl;
        track.hz /= hl;

        if (mLen > 0.0004 && stepDt > 1e-4) {
          const instSpeed = mLen / stepDt;
          track.speed += (instSpeed - track.speed) * 0.35;
        } else if (u.state === 'idle' || distToTarget <= 0.05) {
          track.speed = 0;
        } else if (u.animPhase !== track.lastAnimPhase) {
          track.speed = Math.max(0, track.speed - stepDt * 1.5);
        }

        track.lastX = u.x;
        track.lastZ = u.y;
        track.lastAnimPhase = u.animPhase;
      }

      const ddx = u.x - targetX;
      const ddz = u.y - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      const tx = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
      if (!isWaterTile(tiles[ty]?.[tx])) continue;
      if (pool.count >= pool.cap) continue;

      // Smooth deepwater berth alignment when berthed near a coastal Cruise Terminal:
      // nudge seaward along the terminal's water-facing normal toward CRUISE_TERMINAL_LAYOUT.berthShipV (2.30)
      // so the hull floats cleanly in deep blue harbor water beside the extended pier (pierOuterV = 1.82).
      let renderX = u.x;
      let renderZ = u.y;
      let renderHx = track.hx;
      let renderHz = track.hz;
      let nearCt: CachedCruiseTerminal | null = null;
      let bestCtD2 = 16.0; // within 4.0 tiles of terminal center
      for (let c = 0; c < this.cruiseTerminals.length; c++) {
        const ct = this.cruiseTerminals[c];
        const cdx = u.x - ct.cx;
        const cdz = u.y - ct.cz;
        const d2 = cdx * cdx + cdz * cdz;
        if (d2 < bestCtD2) {
          bestCtD2 = d2;
          nearCt = ct;
        }
      }
      const targetBerthAlpha =
        nearCt !== null && track.speed < 0.14 ? clamp(1 - track.speed / 0.14, 0, 1) : 0;
      track.berthAlpha += (targetBerthAlpha - track.berthAlpha) * clamp(stepDt * 4.5, 0.08, 0.35);

      if (nearCt !== null && track.berthAlpha > 0.01) {
        const relX = u.x - nearCt.cx;
        const relZ = u.y - nearCt.cz;
        const uOff = relX * nearCt.ux + relZ * nearCt.uz;
        const vOff = relX * nearCt.vx + relZ * nearCt.vz;
        if (vOff > 0.25) {
          const targetV = Math.max(vOff, CRUISE_TERMINAL_LAYOUT.berthShipV);
          const candX = nearCt.cx + uOff * nearCt.ux + targetV * nearCt.vx;
          const candZ = nearCt.cz + uOff * nearCt.uz + targetV * nearCt.vz;
          if (isNavigableWaterForVessel(tiles, candX, candZ)) {
            renderX = u.x + (candX - u.x) * track.berthAlpha;
            renderZ = u.y + (candZ - u.y) * track.berthAlpha;
            // Align hull broadside cleanly parallel to the pier quay (±U) while berthed
            const dotU = track.hx * nearCt.ux + track.hz * nearCt.uz;
            const sgn = dotU < 0 ? -1 : 1;
            const berthHx = nearCt.ux * sgn;
            const berthHz = nearCt.uz * sgn;
            renderHx = track.hx + (berthHx - track.hx) * track.berthAlpha;
            renderHz = track.hz + (berthHz - track.hz) * track.berthAlpha;
            const rLen = Math.hypot(renderHx, renderHz) || 1;
            renderHx /= rLen;
            renderHz /= rLen;
          }
        }
      }

      const waterSurfaceY = WATER_Y + seaRiseY;
      const wy = waterSurfaceY + Math.sin(timeSec * 1.4 + u.id) * 0.006;
      const yaw = Math.atan2(renderHx, renderHz);
      this._pos.set(renderX, wy, renderZ);
      this._euler.set(0, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);
      this._scale.set(CRUISE_SHIP_RENDER_SCALE, CRUISE_SHIP_RENDER_SCALE, CRUISE_SHIP_RENDER_SCALE);
      this._mat.compose(this._pos, this._quat, this._scale);

      const idx = pool.count++;
      pool.mesh.setMatrixAt(idx, this._mat);
      const livery = CRUISE_LIVERIES[u.id % CRUISE_LIVERIES.length];
      pool.mesh.setColorAt(idx, this._col.setHex(livery));
      emitter.emitContactShadow?.(renderX, waterSurfaceY + 0.006, renderZ, renderHx, 0, renderHz, 0.94, 2.85, 0.35);

      // Smooth night navigation lights, foremast, funnel wash & lido pool glow
      if (lightLevel > 0.01) {
        const sc = CRUISE_SHIP_RENDER_SCALE;
        const stX = -renderHz;
        const stZ = renderHx;
        // Foremast white + bow white
        emitter.emitLight?.(renderX + renderHx * 0.42 * sc, wy + 0.384 * sc, renderZ + renderHz * 0.42 * sc, 1.5 * lightLevel, 1.45 * lightLevel, 1.2 * lightLevel, 0.029);
        emitter.emitLight?.(renderX + renderHx * 0.73 * sc, wy + 0.112 * sc, renderZ + renderHz * 0.73 * sc, 1.45 * lightLevel, 1.4 * lightLevel, 1.1 * lightLevel, 0.025);
        // Port (+X = renderHz, -renderHx) red & Starboard (-X = -renderHz, renderHx) green bridge-wing lights
        emitter.emitLight?.(renderX + renderHx * 0.46 * sc - stX * 0.225 * sc, wy + 0.262 * sc, renderZ + renderHz * 0.46 * sc - stZ * 0.225 * sc, 1.5 * lightLevel, 0.22 * lightLevel, 0.18 * lightLevel, 0.026);
        emitter.emitLight?.(renderX + renderHx * 0.46 * sc + stX * 0.225 * sc, wy + 0.262 * sc, renderZ + renderHz * 0.46 * sc + stZ * 0.225 * sc, 0.22 * lightLevel, 1.45 * lightLevel, 0.48 * lightLevel, 0.026);
        // Funnel wash + lido pool glow
        emitter.emitLight?.(renderX - renderHx * 0.35 * sc, wy + 0.315 * sc, renderZ - renderHz * 0.35 * sc, 1.45 * lightLevel, 1.05 * lightLevel, 0.45 * lightLevel, 0.030);
        emitter.emitLight?.(renderX - renderHx * 0.02 * sc, wy + 0.285 * sc, renderZ - renderHz * 0.02 * sc, 0.32 * lightLevel, 1.15 * lightLevel, 1.35 * lightLevel, 0.028);
      }

      // Grand Kelvin V-wake strictly while moving in navigable water; completely suppressed when berthed!
      if (track.speed > 0.08) {
        const speedFactor = clamp((track.speed - 0.08) / 0.55, 0.25, 1.0);
        const bowOffset = 0.42;
        const wakeX = renderX + renderHx * bowOffset;
        const wakeZ = renderZ + renderHz * bowOffset;
        if (isNavigableWaterForVessel(tiles, wakeX, wakeZ)) {
          emitter.emitWake(wakeX, wakeZ, renderHx, renderHz, 2.05, 0.92, 0.96 * speedFactor, waterSurfaceY);
        }
      }
    }

    if (this.cruiseTracks.size > units.length + 8 || stamp % 120 === 0) {
      for (const [id, tr] of this.cruiseTracks) {
        if (tr.lastSeenStamp !== stamp) this.cruiseTracks.delete(id);
      }
    }
  }

  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    deferRebuild = false,
    budget?: RescanFrameBudget | null,
    seaRiseY = 0
  ): void {
    if (this.disposed) return;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    this.rescanAirportsIfNeeded(state, safeTime, deferRebuild, budget);

    if (cullR <= 0) {
      for (let i = 0; i < this.allPools.length; i++) {
        const p = this.allPools[i];
        p.count = 0;
        p.mesh.count = 0;
        p.mesh.visible = false;
      }
      return;
    }

    // Always reset self-populated pools so direct update() calls stay idempotent without beginFrame()
    this.regionalJetPool.count = 0;
    this.widebodyPool.count = 0;
    this.cruiseShipPool.count = 0;

    this.updateAirports(safeTime, nightFactor, targetX, targetZ, cullR, emitter);
    this.updateCruiseShips(state, dt, safeTime, nightFactor, targetX, targetZ, cullR, emitter, seaRiseY);

    // Commit GPU buffers with zero-cost idle fast path (`count = 0; visible = false`)
    for (let i = 0; i < this.allPools.length; i++) {
      const p = this.allPools[i];
      const count = p.count;
      p.mesh.count = count;
      p.mesh.visible = count > 0;
      if (count > 0) {
        markUsedRange(p.mesh.instanceMatrix, count);
        if (p.mesh.instanceColor) markUsedRange(p.mesh.instanceColor, count);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = 0; i < this.allPools.length; i++) {
      const p = this.allPools[i];
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.airports.length = 0;
    this.cruiseTerminals.length = 0;
    this.cruiseTracks.clear();
    this.rescanGate.invalidate();
    this.group.removeFromParent();
    this.group.clear();
  }
}
