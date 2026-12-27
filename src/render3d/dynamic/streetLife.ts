/**
 * Street Micro-Life 3D Layer:
 *  1. Live Red / Yellow / Green intersection traffic signal lenses synced 100% to `isTrafficAxisGreen` (8.4 s cycle),
 *     strictly powered-gated (`t.powered !== false`), 1 draw call (`dyn-traffic-signals`, `toneMapped: false`).
 *  2. Seasonal winter snowplows (`isSnowyWinterNow(state) === true`) with angled blades, salt hoppers, pulsing amber
 *     strobes, night headlamps, and billowing white rooster-tail snow spray arcing off the curb edge of the blade.
 *  3. Clear-season municipal street sweepers (`!isSnowyWinterNow(state)`) with vertex-shader-spinning twin rotary
 *     gutter brushes, roof amber lightbar, and subtle curb mist spray.
 *  4. Clear-season road-repair & utility crews (`!isSnowyWinterNow(state)`) on worn roads (`roadCondition < 60`) or
 *     urban cities (`>= 15` paved road tiles): parked utility truck with flashing amber arrow-board, tapered traffic
 *     cones, striped hazard barricade, and 2 animated hard-hat jackhammer workers (never touching `dynamic-worker`).
 *
 * Zero cost when idle: when `cullR <= 0` or on an empty grass world, EVERY InstancedMesh has `count = 0; visible = false`.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { MAP_SIZE, type RoadStyle, type Season, type Tile } from '../../types.ts';
import { ROAD_LIFT, hash01, tileBaseY } from '../coords3d.ts';
import { type RGB, type V3, rgb, shade } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getNightUniform, getTimeUniform, getWeatherUniforms } from '../materials3d.ts';
import { hasNearbyOverpass, isRailOverRoadOverpassTile, overpassLift } from '../roads/overpassGeometry.ts';
import { roadWidthSpec, surfaceRoadYAt } from '../roads/splines.ts';
import { getIntersectionSignalLayout } from '../roads/surfaceRoads.ts';
import {
  type HeightSample,
  type SplinePath,
  buildFilletedSpline,
  buildSignalMask,
  clamp,
  getRightHandLaneOffset,
  isTrafficAxisGreen,
  sampleWorldHeight,
} from './paths.ts';
import { mustStopForDrawbridge, noteDrawbridgeVehicle } from './drawbridgeState.ts';
import type { DynamicEmitter } from './types.ts';
import { nightLightLevel } from './vehicleLights.ts';
import { LIVING_WORLD_RESCAN, RescanGate, smallDetailRadius, type RescanFrameBudget } from './kineticInfra.ts';

/* ========================================================================================== */
/* Pure Exported Helpers                                                                      */
/* ========================================================================================== */

export type TrafficSignalAspect = 'red' | 'yellow' | 'green';

export interface TrafficSignalState {
  ew: TrafficSignalAspect;
  ns: TrafficSignalAspect;
  cycle: number;
}

export interface StreetLifeActiveCounts {
  trafficSignals: number;
  snowplows: number;
  streetSweepers: number;
  repairCrews: number;
}

/**
 * Computes the synchronized 8.4 s Red / Yellow / Green intersection signal aspects matching
 * `isTrafficAxisGreen(timeSec, isEastWest)`:
 *  - EW: green [0.00, 0.40), yellow [0.40, 0.48), red [0.48, 1.00)
 *  - NS: red [0.00, 0.50), green [0.50, 0.90), yellow [0.90, 0.98), red [0.98, 1.00)
 */
export function getTrafficSignalState(timeSec: number, mode = 1): TrafficSignalState {
  const safeT = Number.isFinite(timeSec) ? timeSec : 0;
  if (mode === 5) {
    const cycle = (((safeT % 4.8) + 4.8) % 4.8) / 4.8;
    const ew: TrafficSignalAspect = cycle < 0.38 ? 'green' : cycle < 0.46 ? 'yellow' : 'red';
    const ns: TrafficSignalAspect = cycle < 0.5 ? 'red' : cycle < 0.88 ? 'green' : cycle < 0.96 ? 'yellow' : 'red';
    return { ew, ns, cycle };
  }
  const cycle = (((safeT % 8.4) + 8.4) % 8.4) / 8.4;
  if (mode === 3) {
    const ew: TrafficSignalAspect = cycle < 0.25 ? 'green' : cycle < 0.32 ? 'yellow' : 'red';
    const ns: TrafficSignalAspect = cycle < 0.35 ? 'red' : cycle < 0.90 ? 'green' : cycle < 0.97 ? 'yellow' : 'red';
    return { ew, ns, cycle };
  }
  if (mode === 4) {
    const ew: TrafficSignalAspect = cycle < 0.55 ? 'green' : cycle < 0.62 ? 'yellow' : 'red';
    const ns: TrafficSignalAspect = cycle < 0.65 ? 'red' : cycle < 0.90 ? 'green' : cycle < 0.97 ? 'yellow' : 'red';
    return { ew, ns, cycle };
  }
  const ew: TrafficSignalAspect = cycle < 0.4 ? 'green' : cycle < 0.48 ? 'yellow' : 'red';
  const ns: TrafficSignalAspect = cycle < 0.5 ? 'red' : cycle < 0.9 ? 'green' : cycle < 0.98 ? 'yellow' : 'red';
  return { ew, ns, cycle };
}

interface WeatherDebugLike {
  season?: Season;
  winter?: number;
  snow?: number;
}

/**
 * Returns true when the world is currently in a snowy winter (activating snowplows and hiding
 * street sweepers / road-repair crews). Honors `globalThis.__wx` debug overrides as well as
 * `state.season === 'Winter' && (typeof state.getSnowyWinter !== 'function' || state.getSnowyWinter())`.
 */
/** True when a blizzard disaster is active (`warning`/`impact`/`recovery`) or heavy snow override is set. */
export function isBlizzardActive(
  state: Pick<WorldState, 'activeDisaster'>
): boolean {
  const dbg = (globalThis as { __wx?: WeatherDebugLike }).__wx;
  if (dbg?.snow !== undefined && Number.isFinite(dbg.snow) && dbg.snow >= 0.45) {
    return true;
  }
  const d = state.activeDisaster;
  return Boolean(d && d.kind === 'blizzard' && (d.stage === 'warning' || d.stage === 'impact' || d.stage === 'recovery'));
}

export function isSnowyWinterNow(
  state: Pick<WorldState, 'season'> & { getSnowyWinter?: () => boolean }
): boolean {
  const dbg = (globalThis as { __wx?: WeatherDebugLike }).__wx;
  if (dbg) {
    if (dbg.winter !== undefined && Number.isFinite(dbg.winter)) {
      return dbg.winter >= 0.35;
    }
    if (dbg.snow !== undefined && Number.isFinite(dbg.snow) && dbg.snow > 0.15) {
      return true;
    }
    if (dbg.season !== undefined) {
      if (dbg.season !== 'Winter') return false;
      return dbg.snow === undefined || dbg.snow > 0.15;
    }
  }
  return state.season === 'Winter' && (typeof state.getSnowyWinter !== 'function' || state.getSnowyWinter());
}

/* ========================================================================================== */
/* Pool Caps & Config                                                                         */
/* ========================================================================================== */

const SIGNAL_CAP = 2048;
const SNOWPLOW_CAP = 24;
const SWEEPER_CAP = 24;
const REPAIR_TRUCK_CAP = 16;
const REPAIR_CONE_CAP = 128;
const REPAIR_BARRICADE_CAP = 32;
const REPAIR_WORKER_CAP = 32;
const PARTICLE_CAP = 512;

const MAX_SNOWPLOWS = 12;
const MAX_SWEEPERS = 10;
const MAX_REPAIR_CREWS = 6;
const CITY_REPAIR_MIN_PAVED_TILES = 15;
const CITY_REPAIR_DEFAULT_TARGET = 5;

const SNOWPLOW_SCALE = 1.22;
const SWEEPER_SCALE = 1.3;
const REPAIR_TRUCK_SCALE = 1.22;
const REPAIR_CONE_SCALE = 1.45;
const REPAIR_BARRICADE_SCALE = 1.25;

/* ========================================================================================== */
/* Procedural Geometry Builder                                                                */
/* ========================================================================================== */

type AnimTag = readonly [number, number, number, number];
const ANIM_NONE: AnimTag = [0, 0, 0, 0];

class StreetGeoBuilder {
  private pos: number[] = [];
  private nor: number[] = [];
  private col: number[] = [];
  private emis: number[] = [];
  private anim: number[] = [];

  tri(a: V3, b: V3, c: V3, color: RGB, e = 0, anim: AnimTag = ANIM_NONE): void {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    this.pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) {
      this.nor.push(nx, ny, nz);
      this.col.push(color[0], color[1], color[2]);
      this.emis.push(e);
      this.anim.push(anim[0], anim[1], anim[2], anim[3]);
    }
  }

  quad(a: V3, b: V3, c: V3, d: V3, color: RGB, e = 0, anim: AnimTag = ANIM_NONE): void {
    this.tri(a, b, c, color, e, anim);
    this.tri(a, c, d, color, e, anim);
  }

  box(
    cx: number,
    y0: number,
    cz: number,
    sx: number,
    sy: number,
    sz: number,
    color: RGB,
    opts: { top?: RGB; side?: RGB; e?: number; rotY?: number; anim?: AnimTag } = {}
  ): void {
    const hx = sx * 0.5, hz = sz * 0.5, y1 = y0 + sy;
    const r = opts.rotY ?? 0;
    const cr = Math.cos(r), sr = Math.sin(r);
    // Standard right-handed Three.js Y-axis rotation: x' = x*cos + z*sin, z' = -x*sin + z*cos
    const p = (lx: number, y: number, lz: number): V3 => [cx + lx * cr + lz * sr, y, cz - lx * sr + lz * cr];
    const p000 = p(-hx, y0, -hz), p100 = p(hx, y0, -hz), p110 = p(hx, y0, hz), p010 = p(-hx, y0, hz);
    const p001 = p(-hx, y1, -hz), p101 = p(hx, y1, -hz), p111 = p(hx, y1, hz), p011 = p(-hx, y1, hz);
    const top = opts.top ?? color;
    const side = opts.side ?? shade(color, 0.9);
    const e = opts.e ?? 0;
    const anim = opts.anim ?? ANIM_NONE;
    this.quad(p001, p011, p111, p101, top, e, anim);
    this.quad(p010, p110, p111, p011, side, e, anim);
    this.quad(p100, p000, p001, p101, side, e, anim);
    this.quad(p110, p100, p101, p111, side, e, anim);
    this.quad(p000, p010, p011, p001, side, e, anim);
    this.quad(p000, p100, p110, p010, shade(side, 0.76), e, anim);
  }

  taperedBox(
    cx: number,
    y0: number,
    cz: number,
    bx: number,
    bz: number,
    tx: number,
    tz: number,
    h: number,
    zShiftTop: number,
    color: RGB,
    opts: { top?: RGB; side?: RGB; e?: number; anim?: AnimTag } = {}
  ): void {
    const hbx = bx * 0.5, hbz = bz * 0.5;
    const htx = tx * 0.5, htz = tz * 0.5;
    const y1 = y0 + h;
    const czT = cz + zShiftTop;
    const b00: V3 = [cx - hbx, y0, cz - hbz], b10: V3 = [cx + hbx, y0, cz - hbz];
    const b11: V3 = [cx + hbx, y0, cz + hbz], b01: V3 = [cx - hbx, y0, cz + hbz];
    const t00: V3 = [cx - htx, y1, czT - htz], t10: V3 = [cx + htx, y1, czT - htz];
    const t11: V3 = [cx + htx, y1, czT + htz], t01: V3 = [cx - htx, y1, czT + htz];
    const top = opts.top ?? color;
    const side = opts.side ?? shade(color, 0.9);
    const e = opts.e ?? 0;
    const anim = opts.anim ?? ANIM_NONE;
    this.quad(t00, t01, t11, t10, top, e, anim);
    this.quad(b01, b11, t11, t01, side, e, anim);
    this.quad(b10, b00, t00, t10, side, e, anim);
    this.quad(b11, b10, t10, t11, side, e, anim);
    this.quad(b00, b01, t01, t00, side, e, anim);
    this.quad(b00, b10, b11, b01, shade(side, 0.76), e, anim);
  }

  wheelX(cx: number, cy: number, cz: number, r: number, width: number, color: RGB, seg = 8): void {
    const x0 = cx - width * 0.5;
    const x1 = cx + width * 0.5;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const y0 = cy + Math.sin(a0) * r, z0 = cz + Math.cos(a0) * r;
      const y1 = cy + Math.sin(a1) * r, z1 = cz + Math.cos(a1) * r;
      this.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1], color);
      this.tri([x0, cy, cz], [x0, y1, z1], [x0, y0, z0], shade(color, 0.84));
      this.tri([x1, cy, cz], [x1, y0, z0], [x1, y1, z1], shade(color, 0.84));
    }
  }

  cylinderY(
    cx: number,
    y0: number,
    cz: number,
    rBot: number,
    rTop: number,
    h: number,
    color: RGB,
    seg = 8,
    e = 0,
    anim: AnimTag = ANIM_NONE,
    altColor?: RGB,
    altRun = 1
  ): void {
    const y1 = y0 + h;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2;
      const a1 = ((i + 1) / seg) * Math.PI * 2;
      const b0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
      const b1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
      const t0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
      const t1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
      const c = altColor && Math.floor(i / altRun) % 2 === 1 ? altColor : color;
      this.quad(b0, t0, t1, b1, c, e, anim);
      if (rTop > 0.0002) this.tri([cx, y1, cz], t1, t0, shade(c, 1.05), e, anim);
      if (rBot > 0.0002) this.tri([cx, y0, cz], b0, b1, shade(c, 0.78), e, anim);
    }
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aEmis', new THREE.Float32BufferAttribute(this.emis, 1));
    g.setAttribute('aAnim', new THREE.Float32BufferAttribute(this.anim, 4));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Uniformly scales a procedural street-life geometry together with its GPU animation pivots (`aAnim`). */
function scaleStreetGeo(geo: THREE.BufferGeometry, k: number): THREE.BufferGeometry {
  if (k === 1) return geo;
  geo.scale(k, k, k);
  const anim = geo.getAttribute('aAnim') as THREE.BufferAttribute | undefined;
  if (anim) {
    for (let i = 0; i < anim.count; i++) {
      const mode = anim.getX(i);
      if (mode > 0.5 && mode < 1.5) {
        // Mode 1 (sweeper rotary brush): (aAnim.y, aAnim.w) is local (bx, brushZ) pivot
        anim.setY(i, anim.getY(i) * k);
        anim.setW(i, anim.getW(i) * k);
      } else if (mode > 1.5) {
        // Mode 2 (repair worker): (aAnim.z, aAnim.w) is local hip (py, pz) pivot
        anim.setZ(i, anim.getZ(i) * k);
        anim.setW(i, anim.getW(i) * k);
      }
    }
    anim.needsUpdate = true;
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/* ========================================================================================== */
/* Shared Palette & 3D Asset Builders                                                         */
/* ========================================================================================== */

const PAL = {
  chassis: rgb('#202630'),
  tire: rgb('#181c22'),
  brushCharcoal: rgb('#1e2530'),
  cutAsphalt: rgb('#1b2028'),
  steelDark: rgb('#334155'),
  steelMid: rgb('#64748b'),
  steelBright: rgb('#cbd5e1'),
  safetyYellow: rgb('#f5b800'),
  safetyAmber: rgb('#f59e0b'),
  hardHatYellow: rgb('#facc15'),
  plowOrange: rgb('#ea580c'),
  hiVisOrange: rgb('#f97316'),
  coneOrange: rgb('#ff5500'),
  hiVisLime: rgb('#d9f99d'),
  sweeperWhite: rgb('#f1f5f9'),
  sweeperTeal: rgb('#0d9488'),
  saltWhite: rgb('#e5ecf2'),
  glass: rgb('#2b3c4e'),
  headlight: rgb('#fff4d6'),
  taillight: rgb('#ff2626'),
  amberStrobe: rgb('#ffa80c'),
  arrowBoardBlack: rgb('#111827'),
  skin: rgb('#f2caa0'),
  boots: rgb('#22252b'),
  trousers: rgb('#24364d'),
};

/**
 * Heavy municipal Snowplow Truck (+Z forward, -X curb side, y = 0 at tire bottom).
 * Features bright yellow cab, V-hopper salt spreader bed, angled orange/steel front plow blade
 * deflecting snow toward the right curb (-X), and pulsing roof amber strobe.
 */
function buildSnowplowGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  const W = 0.098;
  const L = 0.255;

  // Chassis & 6 heavy tires
  b.box(0, 0.012, -0.008, W * 0.86, 0.011, L * 0.92, PAL.chassis);
  const wx = W * 0.47;
  b.wheelX(-wx, 0.017, 0.072, 0.017, 0.014, PAL.tire);
  b.wheelX(wx, 0.017, 0.072, 0.017, 0.014, PAL.tire);
  b.wheelX(-wx, 0.017, -0.042, 0.017, 0.015, PAL.tire);
  b.wheelX(wx, 0.017, -0.042, 0.017, 0.015, PAL.tire);
  b.wheelX(-wx, 0.017, -0.088, 0.017, 0.015, PAL.tire);
  b.wheelX(wx, 0.017, -0.088, 0.017, 0.015, PAL.tire);

  // Yellow municipal cab & sloped engine hood (+Z)
  b.box(0, 0.023, 0.055, W * 0.94, 0.068, 0.068, PAL.safetyYellow);
  b.taperedBox(0, 0.023, 0.104, W * 0.88, 0.036, W * 0.82, 0.028, 0.036, -0.004, PAL.safetyYellow);
  // Dark grille + chrome bumper
  b.box(0, 0.026, 0.123, W * 0.72, 0.022, 0.006, PAL.chassis);
  b.box(0, 0.018, 0.124, W * 0.96, 0.01, 0.01, PAL.steelBright);
  // Cab windshield & side glass
  b.box(0, 0.056, 0.078, W * 0.86, 0.025, 0.028, PAL.glass, { e: 0.45 });
  b.box(0, 0.056, 0.056, W * 0.96, 0.024, 0.044, PAL.glass, { e: 0.45 });
  // Exhaust stack behind cab
  b.cylinderY(W * 0.44, 0.032, 0.017, 0.005, 0.0045, 0.072, PAL.steelBright, 6);

  // Roof strobe bar (alternating pulsing amber strobes)
  b.box(0, 0.091, 0.056, 0.048, 0.006, 0.016, PAL.steelDark);
  b.box(-0.014, 0.097, 0.056, 0.018, 0.013, 0.016, PAL.amberStrobe, { e: 3.2 });
  b.box(0.014, 0.097, 0.056, 0.018, 0.013, 0.016, PAL.amberStrobe, { e: 3.95 });

  // Rear dump body & V-hopper salt spreader
  b.box(0, 0.024, -0.058, W * 0.98, 0.044, 0.142, PAL.safetyYellow, { top: PAL.steelDark });
  b.taperedBox(0, 0.068, -0.058, W * 0.9, 0.132, W * 0.62, 0.104, 0.018, 0, PAL.saltWhite);
  // Rear salt spinner chute
  b.box(0, 0.016, -0.134, 0.036, 0.024, 0.014, PAL.steelDark);
  b.cylinderY(0, 0.011, -0.141, 0.018, 0.018, 0.004, PAL.steelMid, 6);

  // Hydraulic front push frame
  b.box(-0.022, 0.02, 0.138, 0.01, 0.01, 0.032, PAL.steelDark);
  b.box(0.022, 0.02, 0.138, 0.01, 0.01, 0.032, PAL.steelDark);

  // Angled front plow blade: rotY = -0.28 rad so +X (centerline) leads forward and -X (curb) sweeps snow outward
  const bladeAngle = -0.28;
  const bladeW = 0.128;
  b.box(0, 0.01, 0.156, bladeW, 0.048, 0.013, PAL.plowOrange, { rotY: bladeAngle });
  // Curved top snow deflector lip (+0.012 height)
  b.box(0, 0.056, 0.153, bladeW * 1.02, 0.012, 0.018, PAL.plowOrange, {
    top: shade(PAL.plowOrange, 1.12),
    rotY: bladeAngle,
  });
  b.box(0, 0.003, 0.157, bladeW * 1.01, 0.008, 0.014, PAL.steelBright, { rotY: bladeAngle });
  // Blade corner visibility markers
  const cr = Math.cos(bladeAngle), sr = Math.sin(bladeAngle);
  for (const s of [-1, 1]) {
    const mx = s * bladeW * 0.49 * cr;
    const mz = 0.156 - s * bladeW * 0.49 * sr;
    b.cylinderY(mx, 0.066, mz, 0.0035, 0.0035, 0.026, PAL.hardHatYellow, 4);
  }

  // Headlights & taillights
  for (const s of [-1, 1]) {
    b.box(s * W * 0.34, 0.032, 0.124, 0.015, 0.01, 0.006, PAL.headlight, { e: 2.2 });
    b.box(s * W * 0.36, 0.032, -0.131, 0.016, 0.01, 0.006, PAL.taillight, { e: 2.0 });
  }

  return scaleStreetGeo(b.toGeometry(), SNOWPLOW_SCALE);
}

/**
 * Municipal Street Sweeper (+Z forward, -X curb side, y = 0 at tire bottom, 1.30x sanitation-truck scale).
 * Bold teal-top rear debris hopper with safety-amber chevron stripe, clean white cab roof, widened roof
 * amber lightbar, and twin outboard front rotary gutter brushes with high-contrast spinning bristle quadrants.
 */
function buildStreetSweeperGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  const W = 0.09;

  // Chassis & 4 tires
  b.box(0, 0.011, -0.006, W * 0.88, 0.01, 0.176, PAL.chassis);
  const wx = W * 0.47;
  b.wheelX(-wx, 0.015, 0.048, 0.015, 0.013, PAL.tire);
  b.wheelX(wx, 0.015, 0.048, 0.015, 0.013, PAL.tire);
  b.wheelX(-wx, 0.015, -0.054, 0.015, 0.014, PAL.tire);
  b.wheelX(wx, 0.015, -0.054, 0.015, 0.014, PAL.tire);

  // Cab-forward clean white roof & municipal teal lower skirt
  b.taperedBox(0, 0.021, 0.044, W * 0.94, 0.072, W * 0.88, 0.058, 0.064, -0.006, PAL.sweeperWhite);
  b.box(0, 0.021, 0.044, W * 0.96, 0.018, 0.072, PAL.sweeperTeal);
  // Panoramic front windshield & side windows
  b.taperedBox(0, 0.044, 0.062, W * 0.88, 0.036, W * 0.82, 0.026, 0.032, -0.004, PAL.glass, { e: 0.45 });
  b.box(0, 0.046, 0.044, W * 0.96, 0.026, 0.044, PAL.glass, { e: 0.45 });

  // Bold municipal-teal rear debris hopper body & roof collar (inverted top-down contrast!)
  b.box(0, 0.022, -0.046, W * 0.98, 0.063, 0.104, PAL.sweeperTeal, { top: shade(PAL.sweeperTeal, 1.08) });
  // Crisp white lower side stripe & dark exhaust louvers for lateral definition
  b.box(0, 0.029, -0.046, W * 1.01, 0.012, 0.098, PAL.sweeperWhite);
  b.box(0, 0.056, -0.046, W * 1.01, 0.013, 0.068, PAL.steelDark);
  // Teal hopper roof collar + high-contrast safety-amber (#f59e0b) top chevron stripe
  b.box(0, 0.085, -0.046, W * 0.88, 0.005, 0.092, shade(PAL.sweeperTeal, 0.86), { top: PAL.sweeperTeal });
  b.box(-0.016, 0.09, -0.042, 0.038, 0.004, 0.014, PAL.safetyAmber, { rotY: 0.52 });
  b.box(0.016, 0.09, -0.042, 0.038, 0.004, 0.014, PAL.safetyAmber, { rotY: -0.52 });
  b.box(0, 0.09, -0.082, W * 0.78, 0.004, 0.013, PAL.safetyAmber);
  // Rear suction intake bumper hazard stripe
  b.box(0, 0.012, -0.098, W * 0.78, 0.013, 0.01, PAL.safetyAmber);

  // Widened & lifted roof amber lightbar (sx = 0.068, sy = 0.016)
  b.box(0, 0.085, 0.036, 0.072, 0.006, 0.018, PAL.steelDark);
  b.box(-0.017, 0.091, 0.036, 0.034, 0.016, 0.017, PAL.amberStrobe, { e: 3.2 });
  b.box(0.017, 0.091, 0.036, 0.034, 0.016, 0.017, PAL.amberStrobe, { e: 3.95 });

  // Twin forward outboard rotary gutter brushes (mode 1: vertex-shader Y-spin around each brush center!)
  const brushZ = 0.106;
  const brushes: ReadonlyArray<readonly [number, number]> = [
    [-0.048, -1.0], // right curb-hugging gutter brush (spins clockwise inward)
    [0.042, 1.0], // left rotary brush (spins counter-clockwise inward)
  ];
  for (const [bx, spinSign] of brushes) {
    // Fixed articulated brush mounting arm
    b.box(bx * 0.82, 0.021, brushZ - 0.024, 0.011, 0.008, 0.052, PAL.steelDark);
    const animTag: AnimTag = [1, bx, spinSign, brushZ];
    // High-contrast 90° alternating dark-charcoal & bright safety-yellow bristle quadrants (rBot = 0.036)
    b.cylinderY(bx, 0.003, brushZ, 0.036, 0.031, 0.013, PAL.brushCharcoal, 8, 0, animTag, PAL.hardHatYellow, 2);
    // Metallic rotary hub cap & 2 bold crossed spoke bars on top
    b.cylinderY(bx, 0.016, brushZ, 0.011, 0.009, 0.006, PAL.steelBright, 6, 0, animTag);
    b.box(bx, 0.016, brushZ, 0.056, 0.0035, 0.008, PAL.sweeperTeal, { anim: animTag });
    b.box(bx, 0.016, brushZ, 0.008, 0.0035, 0.056, PAL.hardHatYellow, { anim: animTag });
  }

  // Headlights & taillights
  for (const s of [-1, 1]) {
    b.box(s * W * 0.34, 0.03, 0.081, 0.014, 0.009, 0.005, PAL.headlight, { e: 2.2 });
    b.box(s * W * 0.34, 0.032, -0.099, 0.015, 0.009, 0.005, PAL.taillight, { e: 2.0 });
  }

  return scaleStreetGeo(b.toGeometry(), SWEEPER_SCALE);
}

/**
 * Parked Municipal Road-Repair Utility Truck (+Z forward, y = 0 at tire bottom).
 * Safety-yellow cab, dark utility toolboxes, hot-asphalt kettle in the bed, roof strobe,
 * and an elevated black rear arrow-board with glowing pulsing amber chevrons.
 */
function buildRepairTruckGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  const W = 0.092;

  // Chassis & 4 wheels
  b.box(0, 0.011, -0.004, W * 0.88, 0.01, 0.215, PAL.chassis);
  const wx = W * 0.47;
  b.wheelX(-wx, 0.015, 0.068, 0.015, 0.013, PAL.tire);
  b.wheelX(wx, 0.015, 0.068, 0.015, 0.013, PAL.tire);
  b.wheelX(-wx, 0.015, -0.062, 0.015, 0.014, PAL.tire);
  b.wheelX(wx, 0.015, -0.062, 0.015, 0.014, PAL.tire);

  // Yellow utility cab (+Z)
  b.box(0, 0.021, 0.056, W * 0.94, 0.06, 0.064, PAL.safetyYellow);
  b.taperedBox(0, 0.021, 0.098, W * 0.88, 0.028, W * 0.82, 0.02, 0.032, -0.003, PAL.safetyYellow);
  b.box(0, 0.05, 0.074, W * 0.86, 0.022, 0.026, PAL.glass, { e: 0.45 });
  b.box(0, 0.05, 0.056, W * 0.96, 0.022, 0.042, PAL.glass, { e: 0.45 });
  // Roof amber strobe
  b.box(0, 0.081, 0.054, 0.022, 0.013, 0.016, PAL.amberStrobe, { e: 3.2 });

  // Flatbed, side utility lockers & asphalt tar kettle
  b.box(0, 0.022, -0.046, W * 0.98, 0.016, 0.132, PAL.steelDark);
  b.box(-W * 0.38, 0.038, -0.042, 0.02, 0.024, 0.118, PAL.safetyYellow);
  b.box(W * 0.38, 0.038, -0.042, 0.02, 0.024, 0.118, PAL.safetyYellow);
  // Hot-asphalt kettle cylinder + orange stripe
  b.cylinderY(0, 0.038, -0.032, 0.022, 0.022, 0.034, PAL.steelDark, 8);
  b.cylinderY(0, 0.05, -0.032, 0.023, 0.023, 0.009, PAL.hiVisOrange, 8);

  // Elevated rear black Arrow-Board Sign (0.098 x 0.052) with two-sided glowing amber chevrons (-Z & +Z)
  b.box(-0.034, 0.038, -0.106, 0.007, 0.048, 0.007, PAL.steelMid);
  b.box(0.034, 0.038, -0.106, 0.007, 0.048, 0.007, PAL.steelMid);
  b.box(0, 0.084, -0.107, 0.098, 0.052, 0.01, PAL.arrowBoardBlack);
  // Glowing pulsing amber directional chevron lamps on BOTH -Z and +Z faces so every camera rotation reads cleanly
  for (const faceZ of [-0.113, -0.101]) {
    b.box(-0.004, 0.106, faceZ, 0.062, 0.009, 0.003, PAL.amberStrobe, { e: 3.2 });
    b.box(0.016, 0.118, faceZ, 0.014, 0.009, 0.003, PAL.amberStrobe, { e: 3.95 });
    b.box(0.016, 0.094, faceZ, 0.014, 0.009, 0.003, PAL.amberStrobe, { e: 3.95 });
    b.box(0.03, 0.106, faceZ, 0.014, 0.011, 0.003, PAL.amberStrobe, { e: 3.95 });
  }

  // Rear taillights
  for (const s of [-1, 1]) {
    b.box(s * W * 0.36, 0.026, -0.113, 0.015, 0.009, 0.005, PAL.taillight, { e: 2.0 });
  }
  return scaleStreetGeo(b.toGeometry(), REPAIR_TRUCK_SCALE);
}

/** Vibrant #ff5500 safety-orange traffic cone with black weighted base & crisp white reflective collar (1.45x, minY = 0). */
function buildTrafficConeGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  b.box(0, 0, 0, 0.03, 0.005, 0.03, PAL.chassis);
  b.cylinderY(0, 0.005, 0, 0.012, 0.0085, 0.018, PAL.coneOrange, 6);
  b.cylinderY(0, 0.023, 0, 0.0085, 0.006, 0.011, PAL.sweeperWhite, 6);
  b.cylinderY(0, 0.034, 0, 0.006, 0.0025, 0.015, PAL.coneOrange, 6);
  return scaleStreetGeo(b.toGeometry(), REPAIR_CONE_SCALE);
}

/** Striped orange-and-white A-frame street hazard barricade with top pulsing amber flasher (1.25x, minY = 0). */
function buildBarricadeGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  // Left & right A-frame steel legs
  for (const sx of [-0.044, 0.044]) {
    b.box(sx, 0, -0.012, 0.006, 0.056, 0.006, PAL.steelMid);
    b.box(sx, 0, 0.012, 0.006, 0.056, 0.006, PAL.steelMid);
    b.box(sx, 0.052, 0, 0.007, 0.006, 0.03, PAL.steelDark);
  }
  // Upper & lower orange/white striped hazard boards
  const stripeW = 0.022;
  for (let i = 0; i < 4; i++) {
    const x = -0.033 + i * stripeW;
    const colTop = i % 2 === 0 ? PAL.hiVisOrange : PAL.sweeperWhite;
    const colBot = i % 2 === 1 ? PAL.hiVisOrange : PAL.sweeperWhite;
    b.box(x, 0.034, 0, stripeW, 0.016, 0.012, colTop);
    b.box(x, 0.014, 0, stripeW, 0.012, 0.012, colBot);
  }
  // Top-mounted amber hazard flasher lamp
  b.box(0.03, 0.055, 0, 0.012, 0.012, 0.01, PAL.amberStrobe, { e: 3.95 });
  return scaleStreetGeo(b.toGeometry(), REPAIR_BARRICADE_SCALE);
}

/**
 * Standalone animated Road-Crew Worker (`height ≈ 0.128`, `minY = 0`) in yellow hard hat & hi-vis
 * orange vest operating a vibrating pneumatic jackhammer (`aAnim.x === 2`).
 * Lives exclusively inside `StreetLife3D` (never touches `dynamic-worker`).
 */
function buildRepairWorkerGeo(): THREE.BufferGeometry {
  const b = new StreetGeoBuilder();
  // Grounded boots & legs (rigid so feet stay planted firmly at y = 0)
  b.box(-0.011, 0, 0.002, 0.013, 0.01, 0.02, PAL.boots);
  b.box(0.011, 0, 0.002, 0.013, 0.01, 0.02, PAL.boots);
  b.box(-0.011, 0.01, 0, 0.012, 0.04, 0.015, PAL.trousers);
  b.box(0.011, 0.01, 0, 0.012, 0.04, 0.015, PAL.trousers);

  // Upper body animated with subtle forward jackhammer oscillation (mode 2)
  const torsoAnim: AnimTag = [2, 0.55, 0.05, 0.002];
  const toolAnim: AnimTag = [2, 1.0, 0.05, 0.002];

  // Hi-vis safety-orange vest + reflective lime-yellow stripes
  b.taperedBox(0, 0.048, 0.003, 0.039, 0.024, 0.035, 0.021, 0.043, 0.004, PAL.hiVisOrange, { anim: torsoAnim });
  b.box(0, 0.06, 0.005, 0.041, 0.006, 0.025, PAL.hiVisLime, { anim: torsoAnim });
  b.box(-0.01, 0.072, 0.005, 0.006, 0.018, 0.025, PAL.hiVisLime, { anim: torsoAnim });
  b.box(0.01, 0.072, 0.005, 0.006, 0.018, 0.025, PAL.hiVisLime, { anim: torsoAnim });

  // Arms angled forward onto jackhammer handles
  b.box(-0.022, 0.064, 0.016, 0.011, 0.011, 0.028, PAL.hiVisOrange, { anim: torsoAnim });
  b.box(0.022, 0.064, 0.016, 0.011, 0.011, 0.028, PAL.hiVisOrange, { anim: torsoAnim });
  b.box(-0.019, 0.063, 0.031, 0.009, 0.009, 0.009, PAL.skin, { anim: toolAnim });
  b.box(0.019, 0.063, 0.031, 0.009, 0.009, 0.009, PAL.skin, { anim: toolAnim });

  // Head & bright safety-yellow hard hat
  b.box(0, 0.091, 0.006, 0.012, 0.005, 0.012, PAL.skin, { anim: torsoAnim });
  b.box(0, 0.096, 0.007, 0.025, 0.023, 0.025, PAL.skin, { anim: torsoAnim });
  b.box(0, 0.115, 0.009, 0.03, 0.005, 0.033, PAL.hardHatYellow, { anim: torsoAnim });
  b.taperedBox(0, 0.12, 0.007, 0.027, 0.027, 0.019, 0.019, 0.01, 0, PAL.hardHatYellow, { anim: torsoAnim });

  // Pneumatic Jackhammer / Asphalt Tamper gripped in front (+Z)
  b.box(0, 0.064, 0.034, 0.044, 0.006, 0.007, PAL.steelDark, { anim: toolAnim }); // T-handle
  b.cylinderY(0, 0.028, 0.034, 0.008, 0.009, 0.036, PAL.safetyYellow, 6, 0, toolAnim); // pneumatic body
  b.cylinderY(0, 0.005, 0.034, 0.003, 0.004, 0.024, PAL.steelBright, 5, 0, toolAnim); // chisel bit

  // Rigid ground-hugging saw-cut fresh asphalt excavation patch directly beneath the jackhammer chisel (+Z)
  b.box(0, 0.0015, 0.052, 0.062, 0.003, 0.052, PAL.steelMid);
  b.box(0, 0.0045, 0.052, 0.054, 0.002, 0.044, PAL.cutAsphalt);

  return b.toGeometry();
}

/* ========================================================================================== */
/* Custom Materials (Vehicles/Props with GPU Brush Spin + Worker Hammer, Signals, Particles)  */
/* ========================================================================================== */

const STREET_ANIM_VERTEX_POS = /* glsl */ `
if (aAnim.x > 0.5 && aAnim.x < 1.5) {
  // Street sweeper rotary gutter brush spinning around local Y at (aAnim.y, aAnim.w)
  float brAng = uTime * 11.0 * aAnim.z;
  float bc = cos(brAng);
  float bs = sin(brAng);
  float lx = transformed.x - aAnim.y;
  float lz = transformed.z - aAnim.w;
  transformed.x = aAnim.y + lx * bc + lz * bs;
  transformed.z = aAnim.w - lx * bs + lz * bc;
} else if (aAnim.x > 1.5) {
  // Road-repair worker jackhammer vibration + work-stroke lean around hip pivot (0, aAnim.z, aAnim.w)
  float vib = sin(uTime * 26.0 + aSwing) * 0.0042 * aAnim.y;
  float lean = (0.10 + 0.09 * sin(uTime * 5.2 + aSwing)) * aAnim.y;
  float lc = cos(lean);
  float ls = sin(lean);
  float py = transformed.y - aAnim.z;
  float pz = transformed.z - aAnim.w;
  transformed.y = max(0.001, aAnim.z + py * lc - pz * ls + vib);
  transformed.z = aAnim.w + py * ls + pz * lc;
}
`;

const STREET_ANIM_VERTEX_NOR = /* glsl */ `
if (aAnim.x > 0.5 && aAnim.x < 1.5) {
  float brAng = uTime * 11.0 * aAnim.z;
  float bc = cos(brAng);
  float bs = sin(brAng);
  float nx = objectNormal.x * bc + objectNormal.z * bs;
  float nz = -objectNormal.x * bs + objectNormal.z * bc;
  objectNormal.x = nx;
  objectNormal.z = nz;
} else if (aAnim.x > 1.5) {
  float lean = (0.10 + 0.09 * sin(uTime * 5.2 + aSwing)) * aAnim.y;
  float lc = cos(lean);
  float ls = sin(lean);
  float ny = objectNormal.y * lc - objectNormal.z * ls;
  float nz = objectNormal.y * ls + objectNormal.z * lc;
  objectNormal.y = ny;
  objectNormal.z = nz;
}
`;

function createStreetLifeMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.58,
    metalness: 0.18,
  });

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd078') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute float aEmis;
attribute vec4 aAnim;
attribute float aSwing;
varying float vEmis;`
      )
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n${STREET_ANIM_VERTEX_NOR}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvEmis = aEmis;\n${STREET_ANIM_VERTEX_POS}`);

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNight;
uniform float uTime;
uniform vec3 uWindowGlow;
varying float vEmis;`
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float slNightOn = smoothstep(0.0, 0.30, uNight);
vec3 slEmisOut = vec3(0.0);
if (vEmis > 0.01 && vEmis <= 1.05) {
  slEmisOut = uWindowGlow * (vEmis * slNightOn * 2.3);
} else if (vEmis > 1.05 && vEmis <= 2.85) {
  slEmisOut = vColor.rgb * ((vEmis - 1.0) * slNightOn * 2.2);
} else if (vEmis > 3.7) {
  float slPulseB = 0.45 + 0.55 * step(0.0, -sin(uTime * 15.0));
  slEmisOut = vColor.rgb * (2.5 * slPulseB * mix(0.75, 1.45, slNightOn));
} else if (vEmis > 2.85) {
  float slPulseA = 0.45 + 0.55 * step(0.0, sin(uTime * 15.0));
  slEmisOut = vColor.rgb * (2.5 * slPulseA * mix(0.75, 1.45, slNightOn));
}
vec3 totalEmissiveRadiance = emissive + slEmisOut;`
      );
  };

  mat.customProgramCacheKey = () => 'iso-street-life-v2';
  return mat;
}

function createStreetLifeDepthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = getTimeUniform();
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute vec4 aAnim;
attribute float aSwing;`
      )
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${STREET_ANIM_VERTEX_POS}`);
  };
  mat.customProgramCacheKey = () => 'iso-street-life-depth-v1';
  return mat;
}

/**
 * Billboard soft-puff shader for `dyn-street-particles` (`THREE.InstancedMesh`).
 * Reads center from `instanceMatrix[3].xyz`, puff radius `(sx, sy)` from `[0][0]/[1][1]`,
 * opacity from `[2][2]`, and tint from `instanceColor`.
 */
function createStreetParticleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: true,
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
varying vec3 vCol;
void main() {
  vUv = position.xy;
  #ifdef USE_INSTANCING
    vec3 center = instanceMatrix[3].xyz;
    float sx = instanceMatrix[0][0];
    float sy = instanceMatrix[1][1];
    vAlpha = instanceMatrix[2][2];
    #ifdef USE_INSTANCING_COLOR
      vCol = instanceColor;
    #else
      vCol = vec3(1.0);
    #endif
  #else
    vec3 center = vec3(0.0);
    float sx = 0.05;
    float sy = 0.05;
    vAlpha = 1.0;
    vCol = vec3(1.0);
  #endif
  vec4 mv = viewMatrix * modelMatrix * vec4(center, 1.0);
  mv.xy += position.xy * vec2(sx, sy);
  gl_Position = projectionMatrix * mv;
}`,
    fragmentShader: /* glsl */ `
varying vec2 vUv;
varying float vAlpha;
varying vec3 vCol;
void main() {
  float d = length(vUv);
  if (d >= 1.0) discard;
  float a = pow(max(1.0 - smoothstep(0.25, 1.0, d), 1e-5), 1.35) * vAlpha;
  if (a < 0.01) discard;
  vec3 shaded = mix(vCol * vec3(0.70, 0.76, 0.86), vCol * 1.18, clamp(vUv.y * 0.5 + 0.5, 0.0, 1.0));
  gl_FragColor = vec4(shaded, a);
}`,
  });
}

/* ========================================================================================== */
/* Cached Map Structures & Service Patrol Entities                                            */
/* ========================================================================================== */

interface CachedSignalHead {
  tx: number;
  ty: number;
  headX: number;
  headZ: number;
  housingBaseY: number;
  housingH: number;
  axis: 'NS' | 'EW';
}

interface PatrolRoute {
  spline: SplinePath;
  /** Stable identity across rescans: axis + fixed row/col + start tile (see `corridorRouteKey`). */
  key: number;
  /** 0 = 2-way (out-and-back), +1 = forward one-way, -1 = reverse one-way */
  oneWayDir: -1 | 0 | 1;
  score: number;
  seed: number;
}

interface ServiceVehicleAgent {
  routeIdx: number;
  /** `PatrolRoute.key` of the route this agent drives; lets rescans carry the agent over instead of re-seeding it. */
  routeKey: number;
  s: number;
  dir: 1 | -1;
  speed: number;
  maxSpeed: number;
  seed: number;
}

interface RepairCrewZone {
  tx: number;
  ty: number;
  /** Unit forward vector along the street so +right puts the zone on the right curb shoulder. */
  fx: number;
  fz: number;
  /** Lateral distance from tile center to work-zone curb shoulder center. */
  shoulderLat: number;
  seed: number;
}

/** Candidate corridor run gathered cheaply before any spline is built. */
interface CorridorCandidate {
  key: number;
  /** true = EW run along row `fixed`; false = NS run along column `fixed`. */
  horizontal: boolean;
  fixed: number;
  start: number;
  end: number;
  oneWayDir: -1 | 0 | 1;
  score: number;
  seed: number;
}

/** Stable route key: axis + fixed row/col + start tile. */
function corridorRouteKey(horizontal: boolean, fixed: number, start: number): number {
  return ((horizontal ? 1 : 0) * MAP_SIZE + fixed) * MAP_SIZE + start;
}

/** Bucket live agents by route key (FIFO per key) so a rescan can hand them back to the same corridor. */
function groupAgentsByRoute(agents: readonly ServiceVehicleAgent[]): Map<number, ServiceVehicleAgent[]> | null {
  if (agents.length === 0) return null;
  const byKey = new Map<number, ServiceVehicleAgent[]>();
  for (let i = 0; i < agents.length; i++) {
    const a = agents[i];
    const list = byKey.get(a.routeKey);
    if (list) list.push(a);
    else byKey.set(a.routeKey, [a]);
  }
  return byKey;
}

/**
 * Pops a previous agent that drove `route` (same key) and rebinds it to the rebuilt route, keeping its position,
 * direction and speed. Routes are keyed by their start tile and splines start there, so `s` stays measured from the
 * same point; it is only clamped onto the (possibly shorter or longer) new spline.
 */
function takeCarriedAgent(
  prev: Map<number, ServiceVehicleAgent[]> | null,
  route: PatrolRoute,
  routeIdx: number
): ServiceVehicleAgent | undefined {
  const list = prev?.get(route.key);
  const a = list?.shift();
  if (!a) return undefined;
  const len = route.spline.totalLen;
  a.routeIdx = routeIdx;
  a.s = clamp(a.s, 0.15, Math.max(0.15, len - 0.15));
  if (route.oneWayDir !== 0) a.dir = route.oneWayDir;
  return a;
}

/**
 * Highest route index any snowplow / sweeper slot can use once both targets saturate: plows use `0..MAX_SNOWPLOWS-1`,
 * sweepers `(2i+1) % R`, and the targets saturate at `ceil(R * 0.6) >= MAX_SNOWPLOWS` / `ceil(R * 0.55) >= MAX_SWEEPERS`.
 * Building splines for this many top-scoring corridors gives the same assignment as building them all.
 */
const ROUTES_NEEDED = Math.max(
  MAX_SNOWPLOWS,
  2 * MAX_SWEEPERS,
  Math.ceil(MAX_SNOWPLOWS / 0.6),
  Math.ceil(MAX_SWEEPERS / 0.55)
);

/**
 * Minimum seconds between map rescans of the same world (ref changes rescan at once). Street life reads only
 * roads, intersections and drawbridges, never `buildProgress`, so construction-progress marks never rescan it.
 */
export const STREET_LIFE_RESCAN_SEC = LIVING_WORLD_RESCAN.minIntervalSec;

/** Repair-zone cone layout: [along, lateral delta from shoulderLat] pairs. */
const REPAIR_CONE_OFFSETS: readonly number[] = [
  -0.46, 0.035,
  -0.43, -0.035,
  -0.01, -0.048,
  0.12, -0.048,
  0.25, -0.048,
  0.39, 0.02,
];

function isUrbanPavedRoadStyle(style: RoadStyle): boolean {
  return style !== 'dirt' && style !== 'highway' && style !== 'highway_elevated' && style !== 'bike_green';
}

function isServiceCorridorTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.isTunnel || t.tunnelTube) return false;
  if (t.elevatedDeck?.kind === 'highway') return false;
  if (t.structure === 'road') {
    return isUrbanPavedRoadStyle(getEffectiveRoadStyle(t));
  }
  return (
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'toll_booth' ||
    t.structure === 'roundabout'
  );
}

function isPavedRoadTileCountable(t: Tile | undefined): boolean {
  if (!t || t.isTunnel || t.tunnelTube) return false;
  if (t.structure === 'road') return isUrbanPavedRoadStyle(getEffectiveRoadStyle(t));
  return t.structure === 'roundabout' || t.structure === 'toll_booth';
}

function isRoadNeighborForStraight(t: Tile | undefined): boolean {
  if (!t || t.isTunnel || t.tunnelTube) return false;
  return (
    (t.structure === 'road' && t.roadStyle !== 'dirt') ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge' ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth'
  );
}

function fract(x: number): number {
  return x - Math.floor(x);
}

/* ========================================================================================== */
/* InstancedMesh Pool Helper                                                                  */
/* ========================================================================================== */

interface MeshPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  swingArr: Float32Array;
  swingAttr: THREE.InstancedBufferAttribute;
  cap: number;
  count: number;
}

function makeStandardPool(
  parent: THREE.Object3D,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  depthMat: THREE.MeshDepthMaterial,
  cap: number
): MeshPool {
  const swingArr = new Float32Array(cap);
  const swingAttr = new THREE.InstancedBufferAttribute(swingArr, 1);
  swingAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwing', swingAttr);

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = depthMat;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);

  return { mesh, geo, swingArr, swingAttr, cap, count: 0 };
}

/* ========================================================================================== */
/* StreetLife3D                                                                               */
/* ========================================================================================== */

export class StreetLife3D {
  private readonly group = new THREE.Group();
  private readonly vehicleMat: THREE.MeshStandardMaterial;
  private readonly depthMat: THREE.MeshDepthMaterial;
  private readonly signalMat: THREE.MeshBasicMaterial;
  private readonly particleMat: THREE.ShaderMaterial;

  private readonly signalGeo: THREE.BufferGeometry;
  private readonly signalMesh: THREE.InstancedMesh;
  private readonly snowplowPool: MeshPool;
  private readonly sweeperPool: MeshPool;
  private readonly repairTruckPool: MeshPool;
  private readonly repairConePool: MeshPool;
  private readonly repairBarricadePool: MeshPool;
  private readonly repairWorkerPool: MeshPool;

  private readonly particleGeo: THREE.BufferGeometry;
  private readonly particleMesh: THREE.InstancedMesh;
  private readonly particleMatArr: Float32Array;
  private readonly particleColArr: Float32Array;
  private particleCount = 0;

  private readonly signalHeads: CachedSignalHead[] = [];
  private readonly routes: PatrolRoute[] = [];
  private readonly snowplows: ServiceVehicleAgent[] = [];
  private readonly sweepers: ServiceVehicleAgent[] = [];
  private readonly repairZones: RepairCrewZone[] = [];
  private readonly signalMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  private pavedRoadCount = 0;

  /** Rescan scheduling: structure edits, 2.5 s throttle, `deferRebuild` and the shared per-frame token. */
  public readonly rescanGate = new RescanGate(100, STREET_LIFE_RESCAN_SEC, true);
  private disposed = false;

  // Active counts from the most recent update()
  private activeTrafficSignals = 0;
  private activeSnowplows = 0;
  private activeStreetSweepers = 0;
  private activeRepairCrews = 0;

  // Pre-allocated scratch (zero per-frame allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _sampleOut = new Float64Array(6);
  private readonly _lookOut = new Float64Array(6);
  private readonly _heightScratch: HeightSample = { y: 0, hidden: false };

  constructor(root: THREE.Group) {
    this.group.name = 'street-life-3d';
    root.add(this.group);

    this.vehicleMat = createStreetLifeMaterial();
    this.depthMat = createStreetLifeDepthMaterial();
    this.signalMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, fog: false });
    this.particleMat = createStreetParticleMaterial();

    // 1. Live glowing R/Y/G traffic signal lenses (protrudes cleanly out both ±Z faces of 0.020 yellow housing + visor)
    this.signalGeo = new THREE.BoxGeometry(0.014, 0.014, 0.026);
    this.signalMesh = new THREE.InstancedMesh(this.signalGeo, this.signalMat, SIGNAL_CAP);
    this.signalMesh.name = 'dyn-traffic-signals';
    this.signalMesh.frustumCulled = false;
    this.signalMesh.castShadow = false;
    this.signalMesh.receiveShadow = false;
    this.signalMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.signalMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(SIGNAL_CAP * 3), 3);
    this.signalMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.signalMesh.count = 0;
    this.signalMesh.visible = false;
    this.group.add(this.signalMesh);

    // 2. Snowplows, Street Sweepers, Repair Trucks, Cones, Barricades, Workers
    this.snowplowPool = makeStandardPool(
      this.group,
      'dyn-snowplows',
      buildSnowplowGeo(),
      this.vehicleMat,
      this.depthMat,
      SNOWPLOW_CAP
    );
    this.sweeperPool = makeStandardPool(
      this.group,
      'dyn-street-sweepers',
      buildStreetSweeperGeo(),
      this.vehicleMat,
      this.depthMat,
      SWEEPER_CAP
    );
    this.repairTruckPool = makeStandardPool(
      this.group,
      'dyn-repair-trucks',
      buildRepairTruckGeo(),
      this.vehicleMat,
      this.depthMat,
      REPAIR_TRUCK_CAP
    );
    this.repairConePool = makeStandardPool(
      this.group,
      'dyn-repair-cones',
      buildTrafficConeGeo(),
      this.vehicleMat,
      this.depthMat,
      REPAIR_CONE_CAP
    );
    this.repairBarricadePool = makeStandardPool(
      this.group,
      'dyn-repair-barricades',
      buildBarricadeGeo(),
      this.vehicleMat,
      this.depthMat,
      REPAIR_BARRICADE_CAP
    );
    this.repairWorkerPool = makeStandardPool(
      this.group,
      'dyn-repair-workers',
      buildRepairWorkerGeo(),
      this.vehicleMat,
      this.depthMat,
      REPAIR_WORKER_CAP
    );

    // 3. Soft billowing particles (snow rooster-tail, sweeper mist, jackhammer dust)
    this.particleGeo = new THREE.PlaneGeometry(2, 2);
    this.particleMesh = new THREE.InstancedMesh(this.particleGeo, this.particleMat, PARTICLE_CAP);
    this.particleMesh.name = 'dyn-street-particles';
    this.particleMesh.frustumCulled = false;
    this.particleMesh.castShadow = false;
    this.particleMesh.receiveShadow = false;
    this.particleMesh.renderOrder = 6;
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(PARTICLE_CAP * 3), 3);
    this.particleMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.particleMatArr = this.particleMesh.instanceMatrix.array as Float32Array;
    this.particleColArr = this.particleMesh.instanceColor.array as Float32Array;
    for (let i = 0; i < PARTICLE_CAP; i++) this.particleMatArr[i * 16 + 15] = 1;
    this.particleMesh.count = 0;
    this.particleMesh.visible = false;
    this.group.add(this.particleMesh);
  }

  public invalidate(): void {
    this.rescanGate.invalidate();
  }

  public getActiveCounts(): StreetLifeActiveCounts {
    return {
      trafficSignals: this.activeTrafficSignals,
      snowplows: this.activeSnowplows,
      streetSweepers: this.activeStreetSweepers,
      repairCrews: this.activeRepairCrews,
    };
  }

  private hideAll(): void {
    this.activeTrafficSignals = 0;
    this.activeSnowplows = 0;
    this.activeStreetSweepers = 0;
    this.activeRepairCrews = 0;

    this.signalMesh.count = 0;
    this.signalMesh.visible = false;
    this.particleCount = 0;
    this.particleMesh.count = 0;
    this.particleMesh.visible = false;

    for (const pool of [
      this.snowplowPool,
      this.sweeperPool,
      this.repairTruckPool,
      this.repairConePool,
      this.repairBarricadePool,
      this.repairWorkerPool,
    ]) {
      pool.count = 0;
      pool.mesh.count = 0;
      pool.mesh.visible = false;
    }
  }

  private pushPoolInstance(
    pool: MeshPool,
    x: number,
    y: number,
    z: number,
    yaw: number,
    pitch = 0,
    scale = 1,
    swing = 0
  ): void {
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;
    this._pos.set(x, y, z);
    this._euler.set(pitch, yaw, 0, 'YXZ');
    this._quat.setFromEuler(this._euler);
    this._scale.set(scale, scale, scale);
    this._mat.compose(this._pos, this._quat, this._scale);
    pool.mesh.setMatrixAt(idx, this._mat);
    pool.swingArr[idx] = swing;
  }

  private commitStandardPool(pool: MeshPool, animated: boolean): void {
    const n = pool.count;
    pool.mesh.count = n;
    pool.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(pool.mesh.instanceMatrix, n);
      if (animated) {
        markUsedRange(pool.swingAttr, n);
      }
    }
  }

  private emitParticle(
    x: number,
    y: number,
    z: number,
    sizeX: number,
    sizeY: number,
    alpha: number,
    r: number,
    g: number,
    b: number
  ): void {
    const idx = this.particleCount;
    if (idx >= PARTICLE_CAP || alpha <= 0.01) return;
    this.particleCount = idx + 1;
    const m = idx * 16;
    this.particleMatArr[m] = sizeX;
    this.particleMatArr[m + 5] = sizeY;
    this.particleMatArr[m + 10] = clamp(alpha, 0, 1);
    this.particleMatArr[m + 12] = x;
    this.particleMatArr[m + 13] = y;
    this.particleMatArr[m + 14] = z;
    const c = idx * 3;
    this.particleColArr[c] = r;
    this.particleColArr[c + 1] = g;
    this.particleColArr[c + 2] = b;
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Map Scan: Intersection Signals, Patrol Corridors, & Road-Repair Zones                    */
  /* ---------------------------------------------------------------------------------------- */

  private scanMap(state: WorldState, mesh: TerrainMeshCache, carryAgents = true): void {
    const tiles = state.tiles;
    const rows = tiles.length;
    const cols = rows > 0 ? tiles[0].length : 0;

    // Keep live agents so routes that survive the rescan keep their vehicles where they are (no snap-back)
    const prevPlows = carryAgents ? groupAgentsByRoute(this.snowplows) : null;
    const prevSweepers = carryAgents ? groupAgentsByRoute(this.sweepers) : null;

    this.signalHeads.length = 0;
    this.routes.length = 0;
    this.snowplows.length = 0;
    this.sweepers.length = 0;
    this.repairZones.length = 0;
    this.pavedRoadCount = 0;

    buildSignalMask(tiles, this.signalMask);

    // 1. Scan intersection signal heads, count paved roads, and gather candidate repair tiles
    interface RepairCandidate {
      tx: number;
      ty: number;
      isNS: boolean;
      worn: boolean;
      condition: number;
      rank: number;
      shoulderLat: number;
    }
    const wornCandidates: RepairCandidate[] = [];
    const regularCandidates: RepairCandidate[] = [];

    for (let y = 0; y < rows; y++) {
      const row = tiles[y];
      for (let x = 0; x < cols; x++) {
        const t = row[x];
        if (!t) continue;
        if (isPavedRoadTileCountable(t)) {
          this.pavedRoadCount++;
        }
        if (t.structure !== 'road' && t.structure !== 'toll_booth') continue;

        // Traffic signals at 3/4-way paved intersections
        const layout = getIntersectionSignalLayout(tiles, x, y);
        if (layout) {
          for (let i = 0; i < layout.poles.length; i++) {
            const p = layout.poles[i];
            // Match the static housings: toll plazas sit on a flat `tileBaseY + ROAD_LIFT` deck
            // (`emitTollBoothTile`), roads follow the terrain triangle (`emitSurfaceRoadTile` hi.yAt)
            const poleY =
              t.structure === 'toll_booth'
                ? tileBaseY(t) + ROAD_LIFT
                : surfaceRoadYAt(mesh, tiles, x + p.u, y + p.v);
            this.signalHeads.push({
              tx: x,
              ty: y,
              headX: x + p.headU,
              headZ: y + p.headV,
              housingBaseY: poleY + p.housingBaseOffsetY,
              housingH: p.housingHeight,
              axis: p.axis,
            });
          }
          continue;
        }

        // Road-repair candidate: straight paved urban road tile (no intersections, bridges, tunnels, crossings, stops, tram, curves)
        if (
          t.structure === 'road' &&
          y > 0 &&
          y < rows - 1 &&
          x > 0 &&
          x < cols - 1 &&
          !t.isTunnel &&
          !t.tunnelTube &&
          !t.elevatedDeck &&
          !t.hasOverpass &&
          !t.hasRailCrossing &&
          !t.hasSubwayStation &&
          !t.hasBusStop &&
          !t.manualStopKind &&
          !t.curveGeom &&
          !t.tramRouteMask &&
          !t.diagEdges
        ) {
          const style = getEffectiveRoadStyle(t);
          if (!isUrbanPavedRoadStyle(style)) continue;
          if (isRailOverRoadOverpassTile(t)) continue;
          if (hasNearbyOverpass(tiles, x, y) && overpassLift(tiles, x + 0.5, y + 0.5) > 0.01) continue;

          const hasN = isRoadNeighborForStraight(tiles[y - 1]?.[x]);
          const hasS = isRoadNeighborForStraight(tiles[y + 1]?.[x]);
          const hasW = isRoadNeighborForStraight(row[x - 1]);
          const hasE = isRoadNeighborForStraight(row[x + 1]);
          const isStraightNS = hasN && hasS && !hasW && !hasE;
          const isStraightEW = hasW && hasE && !hasN && !hasS;
          if (!isStraightNS && !isStraightEW) continue;

          const spec = roadWidthSpec(style, t.level);
          const cond = t.roadCondition ?? 100;
          const worn = cond < 60;
          // Automatic urban arterial maintenance requires wide carriageway (kRoad >= 0.33) clear of live 0.16 traffic lanes
          if (!worn && spec.kRoad < 0.33) continue;
          const shoulderLat = Math.max(0.245, spec.kRoad - 0.042);
          const cand: RepairCandidate = {
            tx: x,
            ty: y,
            isNS: isStraightNS,
            worn,
            condition: cond,
            rank: hash01(x, y, 731),
            shoulderLat,
          };
          if (cand.worn) wornCandidates.push(cand);
          else regularCandidates.push(cand);
        }
      }
    }

    // Select road-repair zones: prioritize worn/potholed roads, then city-scale maintenance (only if >= 15 paved roads)
    const addRepairCandidate = (c: RepairCandidate, minDistSq: number): boolean => {
      for (let i = 0; i < this.repairZones.length; i++) {
        const z = this.repairZones[i];
        const dx = z.tx - c.tx;
        const dz = z.ty - c.ty;
        if (dx * dx + dz * dz < minDistSq) return false;
      }
      const side = hash01(c.tx, c.ty, 741) < 0.5 ? 1 : -1;
      const fx = c.isNS ? 0 : side;
      const fz = c.isNS ? -side : 0;
      this.repairZones.push({
        tx: c.tx,
        ty: c.ty,
        fx,
        fz,
        shoulderLat: c.shoulderLat,
        seed: hash01(c.tx, c.ty, 743),
      });
      return true;
    };

    if (wornCandidates.length > 0) {
      wornCandidates.sort((a, b) => a.condition - b.condition || a.rank - b.rank);
      for (let i = 0; i < wornCandidates.length && this.repairZones.length < MAX_REPAIR_CREWS; i++) {
        addRepairCandidate(wornCandidates[i], 20);
      }
    }
    if (this.pavedRoadCount >= CITY_REPAIR_MIN_PAVED_TILES && this.repairZones.length < CITY_REPAIR_DEFAULT_TARGET) {
      regularCandidates.sort((a, b) => a.rank - b.rank);
      for (let i = 0; i < regularCandidates.length && this.repairZones.length < CITY_REPAIR_DEFAULT_TARGET; i++) {
        addRepairCandidate(regularCandidates[i], 36);
      }
      // Relax spacing slightly on compact >= 15-tile grids so at least 1 crew can still appear if all tiles are close
      if (this.repairZones.length === 0 && regularCandidates.length > 0) {
        addRepairCandidate(regularCandidates[0], 0);
      }
    }

    // 2. Extract horizontal & vertical urban paved corridors for Snowplows & Street Sweepers.
    // Gather runs as cheap candidates first; splines are built only for the top-scoring routes that get agents.
    const candidates: CorridorCandidate[] = [];

    // Horizontal (EW) runs
    for (let y = 0; y < rows; y++) {
      const row = tiles[y];
      let x = 0;
      while (x < cols) {
        if (!isServiceCorridorTile(row[x])) {
          x++;
          continue;
        }
        const x0 = x;
        let oneWayE = 0;
        let oneWayW = 0;
        let total = 0;
        while (x < cols && isServiceCorridorTile(row[x])) {
          const t = row[x];
          if (t.structure === 'road' && getEffectiveRoadStyle(t) === 'one_way') {
            if (t.roadDir === 2) oneWayE++;
            else if (t.roadDir === 6) oneWayW++;
          }
          total++;
          x++;
        }
        const x1 = x - 1;
        const n = x1 - x0 + 1;
        if (n >= 3) {
          candidates.push({
            key: corridorRouteKey(true, y, x0),
            horizontal: true,
            fixed: y,
            start: x0,
            end: x1,
            oneWayDir: oneWayE > total * 0.5 ? 1 : oneWayW > total * 0.5 ? -1 : 0,
            score: n + hash01(Math.round((x0 + 0.5) * 3), Math.round((y + 0.5) * 3), 809) * 2.5,
            seed: hash01(x0, y, 811),
          });
        }
      }
    }

    // Vertical (NS) runs
    for (let x = 0; x < cols; x++) {
      let y = 0;
      while (y < rows) {
        if (!isServiceCorridorTile(tiles[y]?.[x])) {
          y++;
          continue;
        }
        const y0 = y;
        let oneWayS = 0;
        let oneWayN = 0;
        let total = 0;
        while (y < rows && isServiceCorridorTile(tiles[y]?.[x])) {
          const t = tiles[y][x];
          if (t.structure === 'road' && getEffectiveRoadStyle(t) === 'one_way') {
            if (t.roadDir === 4) oneWayS++;
            else if (t.roadDir === 0) oneWayN++;
          }
          total++;
          y++;
        }
        const y1 = y - 1;
        const n = y1 - y0 + 1;
        if (n >= 3) {
          candidates.push({
            key: corridorRouteKey(false, x, y0),
            horizontal: false,
            fixed: x,
            start: y0,
            end: y1,
            oneWayDir: oneWayS > total * 0.5 ? 1 : oneWayN > total * 0.5 ? -1 : 0,
            score: n + hash01(Math.round((x + 0.5) * 3), Math.round((y0 + 0.5) * 3), 809) * 2.5,
            seed: hash01(x, y0, 821),
          });
        }
      }
    }

    // Highest score first (stable sort keeps EW-before-NS order on ties), then build splines lazily, skipping
    // degenerate ones, until every agent slot that could be used has a route.
    candidates.sort((a, b) => b.score - a.score);
    for (let ci = 0; ci < candidates.length && this.routes.length < ROUTES_NEEDED; ci++) {
      const c = candidates[ci];
      const pts: Array<[number, number]> = [];
      for (let k = c.start; k <= c.end; k++) {
        pts.push(c.horizontal ? [k + 0.5, c.fixed + 0.5] : [c.fixed + 0.5, k + 0.5]);
      }
      const spl = buildFilletedSpline(pts, mesh, tiles, 'surface', false, 0.28, undefined, true);
      if (spl.totalLen < 1.2) continue;
      this.routes.push({ spline: spl, key: c.key, oneWayDir: c.oneWayDir, score: c.score, seed: c.seed });
    }

    if (this.routes.length > 0) {
      // Reserve up to SNOWPLOW_CAP (24) plow slots so active blizzards can surge full salt/plow coverage onto main roads
      const plowTarget = Math.min(SNOWPLOW_CAP, Math.max(1, Math.min(this.routes.length, Math.ceil(this.routes.length * 0.9))));
      const sweeperTarget = Math.min(MAX_SWEEPERS, Math.max(1, Math.min(this.routes.length, Math.ceil(this.routes.length * 0.55))));

      for (let i = 0; i < plowTarget; i++) {
        const rIdx = i % this.routes.length;
        const route = this.routes[rIdx];
        const kept = takeCarriedAgent(prevPlows, route, rIdx);
        if (kept) {
          this.snowplows.push(kept);
          continue;
        }
        const seed = hash01(i, rIdx, 839);
        const dir: 1 | -1 = route.oneWayDir !== 0 ? route.oneWayDir : i % 2 === 0 ? 1 : -1;
        this.snowplows.push({
          routeIdx: rIdx,
          routeKey: route.key,
          s: clamp((0.15 + seed * 0.7) * route.spline.totalLen, 0.2, Math.max(0.2, route.spline.totalLen - 0.2)),
          dir,
          speed: 0.22,
          maxSpeed: 0.20 + seed * 0.06,
          seed,
        });
      }

      // Interleave street sweepers onto primary main boulevards
      for (let i = 0; i < sweeperTarget; i++) {
        const rIdx = (i * 2 + 1) % this.routes.length;
        const route = this.routes[rIdx];
        const kept = takeCarriedAgent(prevSweepers, route, rIdx);
        if (kept) {
          this.sweepers.push(kept);
          continue;
        }
        const seed = hash01(i, rIdx, 853);
        const dir: 1 | -1 = route.oneWayDir !== 0 ? route.oneWayDir : i % 2 === 0 ? 1 : -1;
        this.sweepers.push({
          routeIdx: rIdx,
          routeKey: route.key,
          s: clamp((0.2 + seed * 0.6) * route.spline.totalLen, 0.2, Math.max(0.2, route.spline.totalLen - 0.2)),
          dir,
          speed: 0.16,
          maxSpeed: 0.15 + seed * 0.05,
          seed,
        });
      }
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Per-Frame Update                                                                         */
  /* ---------------------------------------------------------------------------------------- */

  /** Move an agent `speed * dt` along its route: loop on one-way corridors, bounce at two-way ends. */
  private advanceAlongRoute(a: ServiceVehicleAgent, route: PatrolRoute, stepDt: number): void {
    const totalLen = route.spline.totalLen;
    a.s += a.dir * a.speed * stepDt;
    if (route.oneWayDir !== 0) {
      if (a.dir > 0 && a.s >= totalLen) a.s -= totalLen;
      else if (a.dir < 0 && a.s <= 0) a.s += totalLen;
    } else {
      if (a.s >= totalLen - 0.15) {
        a.s = totalLen - 0.15;
        a.dir = -1;
      } else if (a.s <= 0.15) {
        a.s = 0.15;
        a.dir = 1;
      }
    }
  }

  private advanceAndEmitServiceVehicles(
    agents: ServiceVehicleAgent[],
    pool: MeshPool,
    isSnowplow: boolean,
    tiles: Tile[][],
    mesh: TerrainMeshCache,
    stepDt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR2: number,
    emitter: DynamicEmitter | undefined,
    farLod: boolean
  ): number {
    let active = 0;
    const nl = nightLightLevel(nightFactor);
    const nightLit = nl > 0 ? 0.45 + 0.55 * nl : 0;
    const puffShade = 1 - nightFactor * 0.35;
    const vehScale = isSnowplow ? SNOWPLOW_SCALE : SWEEPER_SCALE;

    for (let i = 0; i < agents.length; i++) {
      const a = agents[i];
      const route = this.routes[a.routeIdx];
      if (!route) continue;
      const spl = route.spline;
      if (spl.totalLen <= 0.2) continue;

      spl.sampleAt(a.s, this._sampleOut);
      const wx = this._sampleOut[0];
      const wz = this._sampleOut[2];
      const dx = this._sampleOut[3] * a.dir;
      const dy = this._sampleOut[4] * a.dir;
      const dz = this._sampleOut[5] * a.dir;

      // Cull before stepping: an agent outside the view keeps driving its route at cruise speed but skips the
      // look-ahead sample and the signal / drawbridge checks (nobody sees it stop) and emits nothing.
      const ddx = wx - targetX;
      const ddz = wz - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) {
        if (a.speed < a.maxSpeed) a.speed = Math.min(a.maxSpeed, a.speed + stepDt * 1.2);
        else a.speed = Math.max(a.maxSpeed, a.speed - stepDt * 2.2);
        this.advanceAlongRoute(a, route, stepDt);
        continue;
      }

      const tx = clamp(Math.floor(wx), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(wz), 0, MAP_SIZE - 1);
      const curTile = tiles[ty]?.[tx];

      // A leaf does not lift with a vehicle on it
      if (curTile?.structure === 'drawbridge') noteDrawbridgeVehicle(tx, ty);

      // Traffic signal & open drawbridge compliance
      let shouldStop = false;
      const lookS = a.s + a.dir * 0.44;
      if (lookS >= 0 && lookS <= spl.totalLen) {
        spl.sampleAt(lookS, this._lookOut);
        const ax = clamp(Math.floor(this._lookOut[0]), 0, MAP_SIZE - 1);
        const az = clamp(Math.floor(this._lookOut[2]), 0, MAP_SIZE - 1);
        const aheadTile = tiles[az]?.[ax];
        // Gate on the animated leaves (shared with traffic/pedestrians), not just the instant sim flag
        if (mustStopForDrawbridge(curTile, tx, ty, aheadTile, ax, az)) {
          shouldStop = true;
        } else if (
          this.signalMask[az * MAP_SIZE + ax] > 0 &&
          (ax !== tx || az !== ty) &&
          this.signalMask[ty * MAP_SIZE + tx] === 0
        ) {
          const isEW = Math.abs(dx) > Math.abs(dz);
          if (!isTrafficAxisGreen(timeSec, isEW, this.signalMask[az * MAP_SIZE + ax])) shouldStop = true;
        }
      }

      const targetSpeed = shouldStop ? 0 : a.maxSpeed;
      if (a.speed > targetSpeed) a.speed = Math.max(targetSpeed, a.speed - stepDt * 2.2);
      else a.speed = Math.min(targetSpeed, a.speed + stepDt * 1.2);

      // A vehicle that cannot brake in time still never rolls onto a raised deck
      if (a.speed > 0) {
        spl.sampleAt(clamp(a.s + a.dir * a.speed * stepDt, 0, spl.totalLen), this._lookOut);
        const ax = clamp(Math.floor(this._lookOut[0]), 0, MAP_SIZE - 1);
        const az = clamp(Math.floor(this._lookOut[2]), 0, MAP_SIZE - 1);
        if (mustStopForDrawbridge(curTile, tx, ty, tiles[az]?.[ax], ax, az)) a.speed = 0;
      }
      this.advanceAlongRoute(a, route, stepDt);

      const hLen = Math.hypot(dx, dz) || 1;
      const fx = dx / hLen;
      const fz = dz / hLen;
      // Right-hand curb normal (-fz, fx)
      const rx = -fz;
      const rz = fx;

      let laneOff = getRightHandLaneOffset(curTile, 'surface', 1);
      if (!isSnowplow && curTile?.structure === 'road') {
        // Street sweeper hugs slightly closer to the curb so its spinning gutter brush sweeps the curb edge
        const spec = roadWidthSpec(getEffectiveRoadStyle(curTile), curTile.level);
        laneOff = Math.min(laneOff + 0.04, Math.max(laneOff, spec.kRoad - 0.055));
      }

      const px = wx + rx * laneOff;
      const pz = wz + rz * laneOff;
      sampleWorldHeight(mesh, tiles, px, pz, 'surface', this._heightScratch, true);
      if (this._heightScratch.hidden) continue;
      const py = this._heightScratch.y;

      const yaw = Math.atan2(fx, fz);
      const pitch = -Math.atan2(dy, hLen);
      this.pushPoolInstance(pool, px, py, pz, yaw, pitch, 1, a.seed * 6.283185);
      active++;
      emitter?.emitContactShadow?.(px, py + 0.009, pz, fx, dy, fz, isSnowplow ? 0.24 : 0.21, isSnowplow ? 0.44 : 0.38, 0.44);

      // Alternating wig-wag amber roof strobe (never drops dark) + night headlamps/taillamps
      if (emitter) {
        const strobeOn = Math.sin(timeSec * 15.0 + a.seed * 6.28) > 0;
        const strobeFwd = (isSnowplow ? 0.056 : 0.036) * vehScale;
        const strobeY = (isSnowplow ? 0.106 : 0.102) * vehScale;
        const strobeLat = (strobeOn ? 1 : -1) * (isSnowplow ? 0.014 : 0.017) * vehScale;
        emitter.emitLight(
          px + fx * strobeFwd + rx * strobeLat,
          py + strobeY,
          pz + fz * strobeFwd + rz * strobeLat,
          3.3,
          1.8,
          0.12,
          0.024
        );
        if (nightLit > 0) {
          const frontOff = (isSnowplow ? 0.13 : 0.086) * vehScale;
          const rearOff = (isSnowplow ? -0.135 : -0.104) * vehScale;
          const lampY = py + 0.032 * vehScale;
          const spread = 0.032 * vehScale;
          emitter.emitLight(
            px + fx * frontOff + rx * spread,
            lampY,
            pz + fz * frontOff + rz * spread,
            2.9 * nightLit,
            2.5 * nightLit,
            1.65 * nightLit,
            0.02
          );
          emitter.emitLight(
            px + fx * frontOff - rx * spread,
            lampY,
            pz + fz * frontOff - rz * spread,
            2.9 * nightLit,
            2.5 * nightLit,
            1.65 * nightLit,
            0.02
          );
          emitter.emitLight(
            px + fx * rearOff + rx * spread,
            lampY,
            pz + fz * rearOff + rz * spread,
            2.2 * nightLit,
            0.18 * nightLit,
            0.12 * nightLit,
            0.016
          );
          emitter.emitLight(
            px + fx * rearOff - rx * spread,
            lampY,
            pz + fz * rearOff - rz * spread,
            2.2 * nightLit,
            0.18 * nightLit,
            0.12 * nightLit,
            0.016
          );
        }
      }

      // Dynamic spray particles while moving
      if (isSnowplow && a.speed > 0.1) {
        // Dramatic 8-puff billowing snow rooster-tail arcing high & wide off the curb edge of the plow blade
        const speedFrac = clamp(a.speed / 0.34, 0.25, 1.0);
        const bladeTipX = px + fx * (0.14 * SNOWPLOW_SCALE) + rx * (0.062 * SNOWPLOW_SCALE);
        const bladeTipZ = pz + fz * (0.14 * SNOWPLOW_SCALE) + rz * (0.062 * SNOWPLOW_SCALE);
        for (let k = 0; k < 8; k++) {
          const u = fract(timeSec * 2.35 + k * 0.125 + a.seed);
          const outD = 0.02 + u * 0.22;
          const backD = -u * 0.14;
          const arcY = 0.018 + (0.125 * u - 0.095 * u * u);
          const sz = (0.032 + u * 0.055) * speedFrac;
          const alpha = (1 - u * 0.85) * 0.92 * speedFrac;
          this.emitParticle(
            bladeTipX + rx * outD + fx * backD,
            py + arcY,
            bladeTipZ + rz * outD + fz * backD,
            sz,
            sz * 0.92,
            alpha,
            0.95 * puffShade,
            0.98 * puffShade,
            1.0 * puffShade
          );
        }
      } else if (!farLod && !isSnowplow && a.speed > 0.08) {
        // Visible 5-puff cool pale-aqua water-mist trail behind the outboard curb-side rotary gutter brush
        const speedFrac = clamp(a.speed / 0.28, 0.25, 1.0);
        const brushX = px + fx * (0.106 * SWEEPER_SCALE) + rx * (0.048 * SWEEPER_SCALE);
        const brushZ = pz + fz * (0.106 * SWEEPER_SCALE) + rz * (0.048 * SWEEPER_SCALE);
        for (let k = 0; k < 5; k++) {
          const u = fract(timeSec * 1.9 + k * 0.2 + a.seed);
          const sz = 0.022 + u * 0.036;
          const alpha = (1 - u) * 0.62 * speedFrac;
          this.emitParticle(
            brushX - fx * (0.024 + u * 0.12) + rx * (0.012 + u * 0.042),
            py + 0.014 + u * 0.034,
            brushZ - fz * (0.024 + u * 0.12) + rz * (0.012 + u * 0.042),
            sz,
            sz * 0.88,
            alpha,
            0.82 * puffShade,
            0.95 * puffShade,
            1.0 * puffShade
          );
        }
      }
    }

    return active;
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
    farLod = false,
    deferRebuild = false,
    budget?: RescanFrameBudget | null
  ): void {
    if (this.disposed) return;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;
    const stepDt = clamp(Number.isFinite(dt) ? dt : 0, 0, 0.1);
    const safeNight = clamp(Number.isFinite(nightFactor) ? nightFactor : 0, 0, 1);
    const safeCull = Number.isFinite(cullR) ? Math.max(0, cullR) : 0;

    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(
      state.tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );

    // A new world / tile grid rescans at once (fresh agents); structure edits (roads, power, drawbridges...) are
    // throttled to one rescan per STREET_LIFE_RESCAN_SEC, wait out camera pans / chunk rebuilds (`deferRebuild`)
    // and the shared per-frame token, and keep live agents on their routes.
    const refChanged = !this.rescanGate.isSameWorld(state);
    if (this.rescanGate.check(state, safeTime, deferRebuild, budget)) {
      this.scanMap(state, mesh, !refChanged);
    }

    // Zero-cost fast path when culled or empty grass world
    if (
      safeCull <= 0 ||
      (this.signalHeads.length === 0 && this.routes.length === 0 && this.repairZones.length === 0)
    ) {
      this.hideAll();
      return;
    }

    const tiles = state.tiles;
    const wet = getWeatherUniforms().uWet.value;
    const cullR2 = (safeCull + 2) * (safeCull + 2);
    // Signals and repair crews are small detail: capped radius (no change at normal zoom), tighter at far LOD
    const smallR = smallDetailRadius(safeCull, farLod) + 2;
    const smallCull2 = smallR * smallR;
    const blizzardNow = isBlizzardActive(state);
    const snowyWinter = isSnowyWinterNow(state) || blizzardNow;

    // Reset per-frame instance cursors
    this.snowplowPool.count = 0;
    this.sweeperPool.count = 0;
    this.repairTruckPool.count = 0;
    this.repairConePool.count = 0;
    this.repairBarricadePool.count = 0;
    this.repairWorkerPool.count = 0;
    this.particleCount = 0;

    // ------------------------------------------------------------------ 1. Traffic Signals (culled in farLod where static poles drop out)
    let sigCount = 0;
    if (!farLod) {
      const sigState = getTrafficSignalState(safeTime);
      const hdrBoost = 1.0 + 0.45 * safeNight;
      const emitSignalHalo = Boolean(emitter && safeNight > 0.15);
      const haloGain = emitSignalHalo ? clamp((safeNight - 0.15) / 0.55, 0.35, 1.0) : 0;
      const sigHeads = this.signalHeads;
      for (let i = 0; i < sigHeads.length && sigCount < SIGNAL_CAP; i++) {
        const h = sigHeads[i];
        const dx = h.headX - targetX;
        const dz = h.headZ - targetZ;
        if (dx * dx + dz * dz > smallCull2) continue;

        // Live blackout check: unpowered intersections stay dark
        const tile = tiles[h.ty]?.[h.tx];
        if (!tile || tile.powered === false) continue;

        const sigMode = this.signalMask[h.ty * MAP_SIZE + h.tx] || 1;
        const headSig = sigMode === 1 || sigMode === 2 ? sigState : getTrafficSignalState(safeTime, sigMode);
        const aspect = h.axis === 'EW' ? headSig.ew : headSig.ns;
        const aspectOffY =
          aspect === 'red'
            ? h.housingH * 0.77
            : aspect === 'yellow'
              ? h.housingH * 0.5
              : h.housingH * 0.23;
        const lensY = h.housingBaseY + aspectOffY;

        this._pos.set(h.headX, lensY, h.headZ);
        this._euler.set(0, h.axis === 'EW' ? Math.PI * 0.5 : 0, 0, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._scale.set(1, 1, 1);
        this._mat.compose(this._pos, this._quat, this._scale);
        this.signalMesh.setMatrixAt(sigCount, this._mat);

        // ACES + bloom calibrated pure chromatic linear RGB (zero off-white green or salmon-pink red)
        let cr: number;
        let cg: number;
        let cb: number;
        if (aspect === 'red') {
          cr = 1.45 * hdrBoost;
          cg = 0.015;
          cb = 0.008;
        } else if (aspect === 'yellow') {
          cr = 1.4 * hdrBoost;
          cg = 0.58 * hdrBoost;
          cb = 0.006;
        } else {
          cr = 0.01;
          cg = 1.35 * hdrBoost;
          cb = 0.1 * hdrBoost;
        }
        this._col.setRGB(cr, cg, cb);
        this.signalMesh.setColorAt(sigCount, this._col);
        sigCount++;

        // Tight night-only ruby/amber/emerald jewel halos on both ±facing lens faces
        if (emitSignalHalo && emitter) {
          const hr = cr * 1.15 * haloGain;
          const hg = cg * 1.15 * haloGain;
          const hb = cb * 1.15 * haloGain;
          if (h.axis === 'NS') {
            emitter.emitLight(h.headX, lensY, h.headZ + 0.013, hr, hg, hb, 0.019);
            emitter.emitLight(h.headX, lensY, h.headZ - 0.013, hr, hg, hb, 0.019);
          } else {
            emitter.emitLight(h.headX + 0.013, lensY, h.headZ, hr, hg, hb, 0.019);
            emitter.emitLight(h.headX - 0.013, lensY, h.headZ, hr, hg, hb, 0.019);
          }
        }
        // Wet-asphalt red/amber/green signal reflection puddle beneath powered intersections when pavement is wet
        if (wet > 0.05 && emitter?.emitSignalReflection) {
          const roadY = surfaceRoadYAt(mesh, tiles, h.headX, h.headZ);
          const sdx = h.axis === 'EW' ? 1 : 0;
          const sdz = h.axis === 'NS' ? 1 : 0;
          const yF = surfaceRoadYAt(mesh, tiles, h.headX + sdx * 0.15, h.headZ + sdz * 0.15);
          const yB = surfaceRoadYAt(mesh, tiles, h.headX - sdx * 0.15, h.headZ - sdz * 0.15);
          const sdy = (yF - yB) / 0.3;
          if (aspect === 'red') {
            emitter.emitSignalReflection(h.headX, roadY, h.headZ, sdx, sdz, 1.0, 0.14, 0.08, sdy);
          } else if (aspect === 'yellow') {
            emitter.emitSignalReflection(h.headX, roadY, h.headZ, sdx, sdz, 1.0, 0.72, 0.12, sdy);
          } else {
            emitter.emitSignalReflection(h.headX, roadY, h.headZ, sdx, sdz, 0.12, 0.95, 0.36, sdy);
          }
        }
      }
    }
    this.signalMesh.count = sigCount;
    this.signalMesh.visible = sigCount > 0;
    if (sigCount > 0) {
      markUsedRange(this.signalMesh.instanceMatrix, sigCount);
      if (this.signalMesh.instanceColor) markUsedRange(this.signalMesh.instanceColor, sigCount);
    }
    this.activeTrafficSignals = sigCount;

    // ------------------------------------------------------------------ 2 & 3. Snowplows / Sweepers
    if (snowyWinter) {
      const plowLimit = blizzardNow ? SNOWPLOW_CAP : MAX_SNOWPLOWS;
      const plowSlice = this.snowplows.length > plowLimit ? this.snowplows.slice(0, plowLimit) : this.snowplows;
      this.activeSnowplows = this.advanceAndEmitServiceVehicles(
        plowSlice,
        this.snowplowPool,
        true,
        tiles,
        mesh,
        stepDt,
        safeTime,
        safeNight,
        targetX,
        targetZ,
        cullR2,
        emitter,
        farLod
      );
      this.activeStreetSweepers = 0;
      this.activeRepairCrews = 0;
    } else {
      this.activeSnowplows = 0;
      this.activeStreetSweepers = this.advanceAndEmitServiceVehicles(
        this.sweepers,
        this.sweeperPool,
        false,
        tiles,
        mesh,
        stepDt,
        safeTime,
        safeNight,
        targetX,
        targetZ,
        cullR2,
        emitter,
        farLod
      );

      // ---------------------------------------------------------------- 4. Road-Repair Crews
      let repairCount = 0;
      const dustShade = 1 - safeNight * 0.35;
      for (let i = 0; i < this.repairZones.length; i++) {
        const z = this.repairZones[i];
        const cx = z.tx + 0.5;
        const cz = z.ty + 0.5;
        const dx = cx - targetX;
        const dz = cz - targetZ;
        if (dx * dx + dz * dz > smallCull2) continue;

        const fx = z.fx;
        const fz = z.fz;
        const rx = -fz;
        const rz = fx;
        const yaw = Math.atan2(fx, fz);
        const lat = z.shoulderLat;

        // World XZ of (along, lateral) in the zone frame: (cx + fx*along + rx*lat, cz + fz*along + rz*lat)
        // Parked 1.22x utility/asphalt truck tucked against the curb shoulder (strictly clear of live 0.16 traffic lane)
        const trx = cx + fx * -0.18 + rx * (lat + 0.015);
        const trz = cz + fz * -0.18 + rz * (lat + 0.015);
        const tryY = surfaceRoadYAt(mesh, tiles, trx, trz);
        this.pushPoolInstance(this.repairTruckPool, trx, tryY, trz, yaw, 0, 1, z.seed * 6.28);
        emitter?.emitContactShadow?.(trx, tryY + 0.009, trz, fx, 0, fz, 0.22, 0.44, 0.44);

        let bx = 0;
        let bz = 0;
        let by = 0;
        if (!farLod) {
          // Striped 1.25x hazard barricade behind the truck
          bx = cx + fx * -0.37 + rx * (lat + 0.012);
          bz = cz + fz * -0.37 + rz * (lat + 0.012);
          by = surfaceRoadYAt(mesh, tiles, bx, bz);
          this.pushPoolInstance(this.repairBarricadePool, bx, by, bz, yaw, 0, 1, z.seed * 6.28);

          // Tapered row of 6 vibrant 1.45x traffic cones staying strictly >= lat - 0.048 (outboard of live lane traffic)
          for (let c = 0; c < REPAIR_CONE_OFFSETS.length; c += 2) {
            const along = REPAIR_CONE_OFFSETS[c];
            const offLat = lat + REPAIR_CONE_OFFSETS[c + 1];
            const cnx = cx + fx * along + rx * offLat;
            const cnz = cz + fz * along + rz * offLat;
            const cny = surfaceRoadYAt(mesh, tiles, cnx, cnz);
            this.pushPoolInstance(this.repairConePool, cnx, cny, cnz, 0, 0, 1, 0);
          }

          // 2 animated 1.0x hard-hat jackhammer workers facing across the freshly saw-cut asphalt trench
          const w0x = cx + fx * 0.1 + rx * (lat + 0.012);
          const w0z = cz + fz * 0.1 + rz * (lat + 0.012);
          const w0y = surfaceRoadYAt(mesh, tiles, w0x, w0z);
          this.pushPoolInstance(this.repairWorkerPool, w0x, w0y, w0z, yaw + 0.18, 0, 1, z.seed * 6.28);
          emitter?.emitContactShadow?.(w0x, w0y + 0.007, w0z, fx, 0, fz, 0.11, 0.11, 0.36);

          const w1x = cx + fx * 0.26 + rx * (lat + 0.012);
          const w1z = cz + fz * 0.26 + rz * (lat + 0.012);
          const w1y = surfaceRoadYAt(mesh, tiles, w1x, w1z);
          this.pushPoolInstance(this.repairWorkerPool, w1x, w1y, w1z, yaw + Math.PI - 0.18, 0, 1, z.seed * 6.28 + 3.14);
          emitter?.emitContactShadow?.(w1x, w1y + 0.007, w1z, fx, 0, fz, 0.11, 0.11, 0.36);

          // Boosted stone-chip / asphalt dust puffs rising between the two active jackhammers
          const patchX = cx + fx * 0.18 + rx * (lat + 0.01);
          const patchZ = cz + fz * 0.18 + rz * (lat + 0.01);
          const patchY = surfaceRoadYAt(mesh, tiles, patchX, patchZ);
          for (let k = 0; k < 2; k++) {
            const u = fract(safeTime * 2.1 + k * 0.5 + z.seed);
            const ang = z.seed * 12.0 + k * 3.14 + u * 1.4;
            const rad = 0.012 + u * 0.042;
            const sz = 0.017 + u * 0.028;
            const alpha = (1 - u) * 0.62;
            this.emitParticle(
              patchX + Math.cos(ang) * rad,
              patchY + 0.008 + u * 0.046,
              patchZ + Math.sin(ang) * rad,
              sz,
              sz,
              alpha,
              0.68 * dustShade,
              0.64 * dustShade,
              0.57 * dustShade
            );
          }
        }

        // Flashing amber hazard beacons on scaled utility truck roof, two-sided arrow-board, and (near-LOD) barricade
        if (emitter) {
          const pulseA = Math.sin(safeTime * 15.0 + z.seed * 6.28) > 0;
          if (pulseA) {
            emitter.emitLight(
              trx + fx * (0.054 * REPAIR_TRUCK_SCALE),
              tryY + 0.098 * REPAIR_TRUCK_SCALE,
              trz + fz * (0.054 * REPAIR_TRUCK_SCALE),
              3.3,
              1.8,
              0.12,
              0.023
            );
            emitter.emitLight(
              trx - fx * (0.114 * REPAIR_TRUCK_SCALE),
              tryY + 0.11 * REPAIR_TRUCK_SCALE,
              trz - fz * (0.114 * REPAIR_TRUCK_SCALE),
              3.5,
              1.95,
              0.1,
              0.028
            );
          } else {
            emitter.emitLight(
              trx - fx * (0.1 * REPAIR_TRUCK_SCALE),
              tryY + 0.11 * REPAIR_TRUCK_SCALE,
              trz - fz * (0.1 * REPAIR_TRUCK_SCALE),
              3.5,
              1.95,
              0.1,
              0.028
            );
            if (!farLod) {
              emitter.emitLight(
                bx + rx * (0.026 * REPAIR_BARRICADE_SCALE),
                by + 0.064 * REPAIR_BARRICADE_SCALE,
                bz + rz * (0.026 * REPAIR_BARRICADE_SCALE),
                3.0,
                1.65,
                0.1,
                0.02
              );
            }
          }
        }

        repairCount++;
      }
      this.activeRepairCrews = repairCount;
    }

    // Commit active GPU buffers with minimal upload ranges
    this.commitStandardPool(this.snowplowPool, false);
    this.commitStandardPool(this.sweeperPool, false);
    this.commitStandardPool(this.repairTruckPool, false);
    this.commitStandardPool(this.repairConePool, false);
    this.commitStandardPool(this.repairBarricadePool, false);
    this.commitStandardPool(this.repairWorkerPool, true);

    const pCount = this.particleCount;
    this.particleMesh.count = pCount;
    this.particleMesh.visible = pCount > 0;
    if (pCount > 0) {
      markUsedRange(this.particleMesh.instanceMatrix, pCount);
      if (this.particleMesh.instanceColor) markUsedRange(this.particleMesh.instanceColor, pCount);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.hideAll();

    this.signalMesh.removeFromParent();
    this.signalMesh.dispose();
    this.signalGeo.dispose();

    this.particleMesh.removeFromParent();
    this.particleMesh.dispose();
    this.particleGeo.dispose();

    for (const pool of [
      this.snowplowPool,
      this.sweeperPool,
      this.repairTruckPool,
      this.repairConePool,
      this.repairBarricadePool,
      this.repairWorkerPool,
    ]) {
      pool.mesh.removeFromParent();
      pool.mesh.dispose();
      pool.geo.dispose();
    }

    this.vehicleMat.dispose();
    this.depthMat.dispose();
    this.signalMat.dispose();
    this.particleMat.dispose();

    this.signalHeads.length = 0;
    this.routes.length = 0;
    this.snowplows.length = 0;
    this.sweepers.length = 0;
    this.repairZones.length = 0;
    this.rescanGate.invalidate();
    this.group.removeFromParent();
    this.group.clear();
  }
}
