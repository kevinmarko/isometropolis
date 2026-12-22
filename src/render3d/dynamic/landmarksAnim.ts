/**
 * Real-time animated 3D Landmarks, Spaceport, Living Zoo, Water Park FX & Aviation/Hospital Rooftops:
 *  - `spaceport`: Full 42-second deterministic orbital rocket launch cycle (standby with LOX cryo
 *    vapor, countdown strobes & 75° umbilical arm retraction, blazing main-engine ignition with
 *    blast-trench smoke plumes & rocket tremble, accelerating liftoff & gravity-turn ascent with
 *    SRB booster separation + separation flash sparks, cooldown & next-rocket rollout, plus
 *    actively tracking Mission Control dish).
 *  - `zoo` (4×4): 21 living low-poly animated animals strictly bounded in their 4 biomes:
 *    3 grazing/drinking Giraffes, 2 lumbering ear-flapping Elephants & 3 striped trotting Zebras
 *    in the NW Savanna; 2 prowling Lions + misty waterfall spray in NE Pride Rock Canyon;
 *    5 swimming/porpoising Penguins with surface splash wakes in SW Glacier Cove;
 *    6 flapping colorful Tropical Macaws/Parrots orbiting the SE Victorian Aviary dome.
 *  - `water_park` (4×4): Rolling translucent foamy wave-pool surf crests, neon tandem rafts
 *    shooting out of enclosed Slide 1 & Slide 3 into frothy splashdowns (+ Slide 2 exit bursts),
 *    volcano waterfall mist, and flickering summit Tiki Brazier flames & embers.
 *  - `airdock` & Era ≥ 4 `hospital`: Spinning ASR surveillance radar bar & aviation mast strobes
 *    on Airdocks; compact spinning rooftop comms/weather radar dishes & pulsing green/amber helipad
 *    approach beacons on Era ≥ 4 Hospitals (matching all 3 civic variants & skipping real-world
 *    `sun_terrace_hospital`); wind-fluttering orange/white striped windsocks on both.
 *
 * Uses pre-allocated `InstancedMesh` pools with `DynamicDrawUsage`, `markUsedRange`, custom
 * shader articulation (`aLimb` / `aSwing`), and per-instance `aInstLit` dark-lot gating.
 * Idle / culled (`cullR <= 0`) fast path sets every mesh to `count = 0; visible = false` (0 draw calls).
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import { tileStyleEra } from '../../render/styleEra.ts';
import { MAP_SIZE, type DistrictArchTheme, type StructureType, type Tile } from '../../types.ts';
import { rgb, shade, type RGB, type V3 } from '../geoKit.ts';
import { FLOOR_H, hash01 } from '../coords3d.ts';
import { getNightUniform, getTimeUniform, getWindUniform, patchSideShade } from '../materials3d.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { MARGIN } from '../buildings/kit.ts';
import { civicVariant } from '../buildings/civicKit.ts';
import { effectiveDesignSeed, seededR, seededXY } from '../buildings/designSeed.ts';
import { describeCivicWaterfrontBuilding } from '../buildings/registry.ts';
import { selectRealWorldDesign } from '../buildings/realWorld/index.ts';
import {
  getWaterParkSpec,
  isRideOperating,
  lotDirToWorld,
  resolveRideLotFrame,
  type RideLotFrame,
} from '../buildings/ridePaths.ts';
import {
  INTL_AIRPORT_LAYOUT,
  REGIONAL_AIRPORT_LAYOUT,
} from '../buildings/tourismLayout.ts';
import type { DynamicEmitter } from './types.ts';
import { RescanGate, smallDetailRadius, type RescanFrameBudget } from './kineticInfra.ts';

/* ========================================================================================== */
/* Configuration & Constants                                                                  */
/* ========================================================================================== */

export const SPACEPORT_CYCLE_SEC = 42.0;

export const LANDMARKS_ANIM_CFG = {
  /** Minimum seconds between full-map rescans of the same world (shared gate, see kineticInfra.ts). */
  rescanSec: 2.5,
  spaceportCap: 24,
  boosterCap: 48,
  flameCap: 72,
  armCap: 24,
  radarDishCap: 128,
  atcRadarCap: 32,
  windsockCap: 128,
  windsockPoleCap: 64,
  giraffeCap: 48,
  elephantCap: 32,
  zebraCap: 48,
  lionCap: 32,
  penguinCap: 80,
  parrotCap: 96,
  waveCrestCap: 48,
  waterRaftCap: 48,
  smokeCap: 1024,
  glowCap: 512,
} as const;

const TRACKED_STRUCTURES = new Set<StructureType>([
  'spaceport',
  'zoo',
  'water_park',
  'airdock',
  'hospital',
  'regional_airport',
  'international_airport',
  'airfield',
  'control_tower',
]);

/* ========================================================================================== */
/* Pure Helpers (Exported for Unit Tests & Diagnostics)                                       */
/* ========================================================================================== */

function fract(x: number): number {
  return x - Math.floor(x);
}

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

function smoothstep01(x: number): number {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

export type SpaceportPhaseName = 'standby' | 'countdown' | 'ignition' | 'ascent' | 'cooldown';

export interface SpaceportLaunchState {
  phase: SpaceportPhaseName;
  /** Cycle clock in `[0, SPACEPORT_CYCLE_SEC)`. */
  cycleTime: number;
  /** Vertical climb offset above `deckY = 0.080` (world units). */
  rocketYOffset: number;
  /** Rocket visibility/rollout scale factor `[0..1]`. */
  rocketScale: number;
  /** Downrange horizontal offset along local `+U` during gravity-turn ascent. */
  downrangeOffset: number;
  /** Gravity-turn pitch tilt (radians, tilting nose toward `+U`). */
  pitchRad: number;
  /** Transporter-erector raise tilt during rollout (`0` when upright). */
  erectRad: number;
  /** Hold-down vibration amplitude during ignition. */
  tremble: number;
  /** Umbilical arm retraction `[0..1]` (`1` = 75° swung clear of core). */
  armRetract: number;
  /** Main engine exhaust plume intensity `[0..1]`. */
  flameIntensity: number;
  /** Blast-trench horizontal smoke intensity `[0..1]`. */
  trenchSmoke: number;
  /** True when LOX cryogenic vapor gently vents off the interstage. */
  cryoVapor: boolean;
  /** True when pad perimeter warning strobes flash. */
  strobes: boolean;
  /** True once twin SRB boosters separate around `tLift >= 5.5 s`. */
  boosterSeparated: boolean;
  /** Elapsed seconds since SRB separation (`0` before separation). */
  boosterSepSec: number;
  /** Booster scale factor `[0..1]` (fades cleanly after separation tumble). */
  boosterScale: number;
  /** Lingering cooldown pad steam intensity `[0..1]`. */
  padSteam: number;
}

/**
 * Pure deterministic 42-second Spaceport launch state machine:
 * - `0..20 s`: Standby (rocket flush on hold-down deck, umbilical attached, LOX cryo vapor)
 * - `20..24 s`: Countdown & 75° umbilical retraction + warning strobes
 * - `24..27 s`: Main engine ignition, tremble & horizontal blast-trench exhaust smoke
 * - `27..38 s`: Liftoff (`yOffset = 0.14 * tLift^2.25`), gravity-turn pitch above `2.5`,
 *               SRB booster separation at `tLift = 5.5 s`, clean scale-out `10.4..11 s`
 * - `38..42 s`: Cooldown steam settling, next rocket raising (`39.5..41.5 s`), arm re-locking
 */
export function spaceportLaunchPhase(timeSec: number, seed: number): SpaceportLaunchState {
  const raw = timeSec + seed * SPACEPORT_CYCLE_SEC;
  const cycleTime = ((raw % SPACEPORT_CYCLE_SEC) + SPACEPORT_CYCLE_SEC) % SPACEPORT_CYCLE_SEC;

  if (cycleTime < 20) {
    return {
      phase: 'standby',
      cycleTime,
      rocketYOffset: 0,
      rocketScale: 1,
      downrangeOffset: 0,
      pitchRad: 0,
      erectRad: 0,
      tremble: 0,
      armRetract: 0,
      flameIntensity: 0,
      trenchSmoke: 0,
      cryoVapor: true,
      strobes: false,
      boosterSeparated: false,
      boosterSepSec: 0,
      boosterScale: 1,
      padSteam: 0,
    };
  }

  if (cycleTime < 24) {
    const u = (cycleTime - 20) / 4;
    return {
      phase: 'countdown',
      cycleTime,
      rocketYOffset: 0,
      rocketScale: 1,
      downrangeOffset: 0,
      pitchRad: 0,
      erectRad: 0,
      tremble: 0,
      armRetract: smoothstep01(u),
      flameIntensity: 0,
      trenchSmoke: 0,
      cryoVapor: true,
      strobes: true,
      boosterSeparated: false,
      boosterSepSec: 0,
      boosterScale: 1,
      padSteam: 0,
    };
  }

  if (cycleTime < 27) {
    const u = (cycleTime - 24) / 3;
    const ramp = smoothstep01(u);
    return {
      phase: 'ignition',
      cycleTime,
      rocketYOffset: 0,
      rocketScale: 1,
      downrangeOffset: 0,
      pitchRad: 0,
      erectRad: 0,
      tremble: 0.0045 * (0.4 + 0.6 * ramp),
      armRetract: 1,
      flameIntensity: 0.45 + 0.55 * ramp,
      trenchSmoke: 0.35 + 0.65 * ramp,
      cryoVapor: false,
      strobes: true,
      boosterSeparated: false,
      boosterSepSec: 0,
      boosterScale: 1,
      padSteam: 0,
    };
  }

  if (cycleTime < 38) {
    const tLift = cycleTime - 27;
    const rocketYOffset = 0.14 * Math.pow(tLift, 2.25);
    const overTurn = Math.max(0, rocketYOffset - 2.5);
    const pitchRad = Math.min(0.42, overTurn * 0.032);
    const downrangeOffset = overTurn > 0 ? Math.pow(overTurn * 0.18, 1.35) * 0.85 : 0;
    const rocketScale = tLift < 10.4 ? 1 : clamp01(1 - (tLift - 10.4) / 0.6);
    const flameIntensity = tLift < 10.4 ? 1 : clamp01(1 - (tLift - 10.4) / 0.55);
    const trenchSmoke = clamp01(1 - tLift / 2.2);
    const boosterSeparated = tLift >= 5.5;
    const boosterSepSec = boosterSeparated ? tLift - 5.5 : 0;
    const boosterScale = !boosterSeparated
      ? rocketScale
      : boosterSepSec < 2.2
        ? 1
        : clamp01(1 - (boosterSepSec - 2.2) / 1.0);
    return {
      phase: 'ascent',
      cycleTime,
      rocketYOffset,
      rocketScale,
      downrangeOffset,
      pitchRad,
      erectRad: 0,
      tremble: 0,
      armRetract: 1,
      flameIntensity,
      trenchSmoke,
      cryoVapor: false,
      strobes: tLift < 2.0,
      boosterSeparated,
      boosterSepSec,
      boosterScale,
      padSteam: 0,
    };
  }

  // Cooldown & next rocket rollout (38..42 s)
  const tCool = cycleTime - 38; // 0..4
  const padSteam = clamp01(1 - tCool / 2.2);
  let rocketScale = 0;
  let erectRad = 0;
  if (cycleTime >= 39.5 && cycleTime < 41.5) {
    const u = (cycleTime - 39.5) / 2.0;
    const s = smoothstep01(u);
    rocketScale = smoothstep01(u / 0.25);
    erectRad = (1 - s) * 0.72;
  } else if (cycleTime >= 41.5) {
    rocketScale = 1;
    erectRad = 0;
  }
  const armRetract = cycleTime >= 41.0 ? 1 - smoothstep01((cycleTime - 41.0) / 1.0) : 1;

  return {
    phase: 'cooldown',
    cycleTime,
    rocketYOffset: 0,
    rocketScale,
    downrangeOffset: 0,
    pitchRad: 0,
    erectRad,
    tremble: 0,
    armRetract,
    flameIntensity: 0,
    trenchSmoke: 0,
    cryoVapor: cycleTime >= 41.5,
    strobes: false,
    boosterSeparated: false,
    boosterSepSec: 0,
    boosterScale: rocketScale,
    padSteam,
  };
}

export interface HospitalRoofAnchor {
  variant: 'standard' | 'twin_slab' | 'cross_wards';
  /** Helipad deck center `(u, hY, v)` in lot-local coordinates. */
  helipad: V3;
  /** Helipad circular deck radius. */
  helipadR: number;
  /** Windsock swivel attachment tip `(su, topY + 0.128, sv)` in lot-local coordinates. */
  windsock: V3;
  /** Roof slab height beneath the windsock pole. */
  windsockBaseY: number;
  /** False for all hospital variants so `windsockPolePool` always renders a guaranteed-aligned mast across all LODs. */
  hasStaticPole: boolean;
  /** Rooftop comms/weather radar mount `(u, topY, v)` in lot-local coordinates. */
  radar: V3;
}

function windowedBlockTopY(y: number, floors: number, floorH = FLOOR_H): number {
  return y + floors * floorH + 0.025;
}

/**
 * Pure Hospital rooftop anchor resolver mirroring `buildings3d.ts` + `registry.ts` + `civic.ts`
 * exactly for all 3 Era ≥ 4 hospital designs (`hospitalTwinSlab`, `hospitalCrossWards`, standard
 * `buildHospital`), returning `null` for Era < 4, a real-world hospital, or (when `tiles` is given) a catalog civic look.
 */
export function resolveHospitalRoofAnchor(
  tx: number,
  ty: number,
  tile: Pick<Tile, 'variant' | 'level'>,
  w: number,
  h: number,
  hu: number,
  hv: number,
  era: number,
  theme: DistrictArchTheme = 'auto_era',
  tiles?: Tile[][],
  designSeed = 0
): HospitalRoofAnchor | null {
  if (era < 4) return null;

  // Match `registry.ts` `realWorldVariant`: the same lot-unit lattice coordinates and the same dice as the renderer.
  const [dx, dy] = seededXY(tx, ty, designSeed, w, h);
  const rw = selectRealWorldDesign('hospital', seededR(tx, ty, designSeed), w * h, era, 'mixed', theme, dx, dy);
  if (rw !== null) return null;
  // A catalog civic look (the 15 hospital designs in `civicStyleCatalog.ts`) has its own roof, so the three base
  // layouts below do not describe it and the windsock and beacon would float in mid-air. This is the same call the
  // Living Inspector makes, so the two always agree.
  if (tiles && describeCivicWaterfrontBuilding('hospital', tiles, tx, ty, w, h, era, theme, designSeed) !== null) return null;

  const du = 2 * hu - 0.04;
  const dv = 2 * hv - 0.04;
  const plazaY = du < 0.04 || dv < 0.04 ? 0 : du > 0.08 && dv > 0.08 ? 0.011 : 0.008;
  const level = tile.level ?? 1;
  const compound = hu >= 0.8 && hv >= 0.8;
  const u0 = -hu + MARGIN;
  const u1 = hu - MARGIN;
  const v0 = -hv + MARGIN;
  const v1 = hv - MARGIN;

  // Variant 1: `hospitalTwinSlab` (`civicVariant(lot, 2, 4) === 1`)
  if (civicVariant({ tx, ty, t: tile as Tile }, 2, 4) === 1) {
    const pv1 = v1 - 0.04;
    const pTop = windowedBlockTopY(plazaY, 1, FLOOR_H * 1.2);
    const gap = 0.06;
    const tv0 = v0 + 0.05;
    const tv1 = pv1 - 0.06;
    const l0 = u0 + 0.02;
    const l1 = -gap;
    const topL = windowedBlockTopY(pTop, 3 + level, FLOOR_H);
    const bcv = (tv0 + tv1) / 2;
    const lcu = (l0 + l1) / 2;
    const hR = Math.min(compound ? 0.3 : 0.13, (l1 - l0) * 0.4, (tv1 - tv0) * 0.36);
    const su = l0 + 0.03;
    const sv = tv0 + 0.03;
    return {
      variant: 'twin_slab',
      helipad: [lcu, topL + 0.048, bcv],
      helipadR: hR,
      windsock: [su, topL + 0.128, sv],
      windsockBaseY: topL,
      hasStaticPole: false,
      radar: [l1 - 0.04, topL, tv0 + 0.04],
    };
  }

  // Variant 2: `hospitalCrossWards` (`isCompound(lot)`)
  if (compound) {
    const pv1 = hv - MARGIN - 0.1;
    const pTop = windowedBlockTopY(plazaY, 1, FLOOR_H * 1.2);
    const cv = (v0 + pv1) / 2;
    const armHalf = Math.min(0.27, hu * 0.27);
    const wv0 = v0 + 0.06;
    const midTop = windowedBlockTopY(pTop, 3 + level, FLOOR_H);
    const hR = armHalf * 0.86;
    const su = -armHalf + 0.045;
    const sv = wv0 + 0.045;
    return {
      variant: 'cross_wards',
      helipad: [0, midTop + 0.048, cv],
      helipadR: hR,
      windsock: [su, midTop + 0.128, sv],
      windsockBaseY: midTop,
      hasStaticPole: false,
      radar: [armHalf - 0.045, midTop, wv0 + 0.045],
    };
  }

  // Variant 3: Standard `buildHospital` (Era >= 4)
  const pv1 = v1 - 0.04;
  const pTop = windowedBlockTopY(plazaY, 2, FLOOR_H);
  const ins = Math.min(0.11, (u1 - u0) * 0.18);
  const insV = Math.min(0.1, (pv1 - v0) * 0.18);
  const tu0 = u0 + ins;
  const tu1 = u1 - ins;
  const tv0 = v0 + insV;
  const tv1 = pv1 - insV - 0.02;
  const tTop = windowedBlockTopY(pTop, 3 + level, FLOOR_H);
  const hcV = (tv0 + tv1) / 2;
  const hR = Math.min(0.15, (tu1 - tu0) * 0.36, (tv1 - tv0) * 0.36);
  const su = tu1 - 0.03;
  const sv = tv0 + 0.03;
  return {
    variant: 'standard',
    helipad: [0, tTop + 0.048, hcV],
    helipadR: hR,
    windsock: [su, tTop + 0.128, sv],
    windsockBaseY: tTop,
    hasStaticPole: false,
    radar: [tu0 + 0.042, tTop, tv0 + 0.042],
  };
}

/* ========================================================================================== */
/* Procedural Low-Poly Geometry Builder                                                       */
/* ========================================================================================== */

interface AnimGeoBuilder {
  pos: number[];
  nor: number[];
  col: number[];
  emis: number[];
  tint: number[];
  limb: number[];
}

function makeBuilder(): AnimGeoBuilder {
  return { pos: [], nor: [], col: [], emis: [], tint: [], limb: [] };
}

function pushTri(
  b: AnimGeoBuilder,
  p0: V3,
  p1: V3,
  p2: V3,
  c: RGB,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  const ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
  const vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
  let nx = uy * vz - uz * vy;
  let ny = uz * vx - ux * vz;
  let nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len;
  ny /= len;
  nz /= len;
  b.pos.push(p0[0], p0[1], p0[2], p1[0], p1[1], p1[2], p2[0], p2[1], p2[2]);
  for (let i = 0; i < 3; i++) {
    b.nor.push(nx, ny, nz);
    b.col.push(c[0], c[1], c[2]);
    b.emis.push(e);
    b.tint.push(t);
    b.limb.push(limb[0], limb[1], limb[2]);
  }
}

function pushQuad(
  b: AnimGeoBuilder,
  p0: V3,
  p1: V3,
  p2: V3,
  p3: V3,
  c: RGB,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  pushTri(b, p0, p1, p2, c, e, t, limb);
  pushTri(b, p0, p2, p3, c, e, t, limb);
}

function pushBox(
  b: AnimGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  sx: number,
  sy: number,
  sz: number,
  c: RGB,
  opts: { e?: number; t?: number; top?: RGB; side?: RGB; limb?: readonly [number, number, number] } = {}
): void {
  const hx = sx * 0.5;
  const hz = sz * 0.5;
  const y1 = y0 + sy;
  const p000: V3 = [cx - hx, y0, cz - hz];
  const p100: V3 = [cx + hx, y0, cz - hz];
  const p110: V3 = [cx + hx, y0, cz + hz];
  const p010: V3 = [cx - hx, y0, cz + hz];
  const p001: V3 = [cx - hx, y1, cz - hz];
  const p101: V3 = [cx + hx, y1, cz - hz];
  const p111: V3 = [cx + hx, y1, cz + hz];
  const p011: V3 = [cx - hx, y1, cz + hz];
  const e = opts.e ?? 0;
  const t = opts.t ?? 0;
  const top = opts.top ?? c;
  const side = opts.side ?? shade(c, 0.9);
  const limb = opts.limb ?? ([0, 0, 0] as const);
  pushQuad(b, p001, p011, p111, p101, top, e, t, limb);
  pushQuad(b, p010, p110, p111, p011, side, e, t, limb);
  pushQuad(b, p100, p000, p001, p101, side, e, t, limb);
  pushQuad(b, p110, p100, p101, p111, side, e, t, limb);
  pushQuad(b, p000, p010, p011, p001, side, e, t, limb);
  pushQuad(b, p000, p100, p110, p010, shade(side, 0.78), e, t, limb);
}

function pushCylinderY(
  b: AnimGeoBuilder,
  cx: number,
  y0: number,
  cz: number,
  rBot: number,
  rTop: number,
  h: number,
  c: RGB,
  seg = 8,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0]
): void {
  const y1 = y0 + h;
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const p0: V3 = [cx + Math.cos(a0) * rBot, y0, cz + Math.sin(a0) * rBot];
    const p1: V3 = [cx + Math.cos(a1) * rBot, y0, cz + Math.sin(a1) * rBot];
    const q0: V3 = [cx + Math.cos(a0) * rTop, y1, cz + Math.sin(a0) * rTop];
    const q1: V3 = [cx + Math.cos(a1) * rTop, y1, cz + Math.sin(a1) * rTop];
    pushQuad(b, p0, q0, q1, p1, i % 2 === 0 ? c : shade(c, 0.92), e, t, limb);
    if (rTop > 0.001) pushTri(b, [cx, y1, cz], q1, q0, shade(c, 1.04), e, t, limb);
    if (rBot > 0.001) pushTri(b, [cx, y0, cz], p0, p1, shade(c, 0.78), e, t, limb);
  }
}

function pushStrut(
  b: AnimGeoBuilder,
  p0: V3,
  p1: V3,
  r0: number,
  r1: number,
  c: RGB,
  seg = 4,
  e = 0,
  t = 0,
  limb: readonly [number, number, number] = [0, 0, 0],
  caps = false
): void {
  const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-5) return;
  const tx = dx / len, ty = dy / len, tz = dz / len;
  const ref: V3 = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  let nx = ref[1] * tz - ref[2] * ty;
  let ny = ref[2] * tx - ref[0] * tz;
  let nz = ref[0] * ty - ref[1] * tx;
  const nl = Math.hypot(nx, ny, nz) || 1;
  nx /= nl;
  ny /= nl;
  nz /= nl;
  const bx = ty * nz - tz * ny;
  const by = tz * nx - tx * nz;
  const bz = tx * ny - ty * nx;
  const ringA: V3[] = [];
  const ringB: V3[] = [];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2 + Math.PI / seg;
    const ca = Math.cos(a), sa = Math.sin(a);
    const vx = nx * ca + bx * sa, vy = ny * ca + by * sa, vz = nz * ca + bz * sa;
    ringA.push([p0[0] + vx * r0, p0[1] + vy * r0, p0[2] + vz * r0]);
    ringB.push([p1[0] + vx * r1, p1[1] + vy * r1, p1[2] + vz * r1]);
  }
  const sideDark = shade(c, 0.89);
  for (let i = 0; i < seg; i++) {
    const j = (i + 1) % seg;
    pushQuad(b, ringA[i], ringA[j], ringB[j], ringB[i], i % 2 === 0 ? c : sideDark, e, t, limb);
    if (caps) {
      if (r0 > 0.001) pushTri(b, p0, ringA[j], ringA[i], shade(c, 0.8), e, t, limb);
      if (r1 > 0.001) pushTri(b, p1, ringB[i], ringB[j], shade(c, 1.04), e, t, limb);
    }
  }
}

function finalizeGeo(b: AnimGeoBuilder): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('aEmis', new THREE.Float32BufferAttribute(b.emis, 1));
  g.setAttribute('aTint', new THREE.Float32BufferAttribute(b.tint, 1));
  g.setAttribute('aLimb', new THREE.Float32BufferAttribute(b.limb, 3));
  g.computeBoundingSphere();
  return g;
}

/* ========================================================================================== */
/* 1. Spaceport Geometries (Rocket Core, SRBs, Exhaust Flame, Umbilical Swing Arm, Dish)      */
/* ========================================================================================== */

function buildRocketCoreGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#eef2f6');
  const offWhite = rgb('#dce3ea');
  const charcoal = rgb('#353c46');
  const darkMetal = rgb('#262c34');
  const orangeAccent = rgb('#e05626');
  const navGlow = rgb('#ffe498');

  // Engine skirt + 3 clustered main engine nozzles resting flush at y = 0
  pushCylinderY(b, 0, 0.004, 0, 0.044, 0.039, 0.024, charcoal, 12);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    pushCylinderY(b, Math.cos(a) * 0.017, 0, Math.sin(a) * 0.017, 0.014, 0.008, 0.014, darkMetal, 7);
  }
  // First-stage LOX/RP-1 fuselage + roll-pattern stripe
  pushCylinderY(b, 0, 0.028, 0, 0.040, 0.040, 0.250, white, 12);
  pushCylinderY(b, 0, 0.278, 0, 0.0405, 0.0405, 0.024, charcoal, 12);
  pushCylinderY(b, 0, 0.302, 0, 0.040, 0.040, 0.046, offWhite, 12);
  // Twin vertical cable raceways along sides
  pushBox(b, 0, 0.04, 0.040, 0.008, 0.30, 0.008, charcoal);
  pushBox(b, 0, 0.04, -0.040, 0.008, 0.30, 0.008, charcoal);
  // Ribbed charcoal interstage ring
  pushCylinderY(b, 0, 0.348, 0, 0.0415, 0.0415, 0.024, charcoal, 12);
  // Upper stage + orange aerospace livery band + night telemetry beacons
  pushCylinderY(b, 0, 0.372, 0, 0.040, 0.040, 0.072, white, 12);
  pushCylinderY(b, 0, 0.444, 0, 0.0405, 0.0405, 0.016, orangeAccent, 12);
  pushCylinderY(b, 0, 0.460, 0, 0.040, 0.040, 0.012, white, 12);
  pushBox(b, 0.040, 0.41, 0, 0.006, 0.012, 0.008, navGlow, { e: 1.55 });
  pushBox(b, -0.040, 0.41, 0, 0.006, 0.012, 0.008, navGlow, { e: 1.55 });
  // Tapered payload fairing + pointed nose tip
  pushCylinderY(b, 0, 0.472, 0, 0.040, 0.026, 0.056, white, 12);
  pushCylinderY(b, 0, 0.528, 0, 0.026, 0.003, 0.044, offWhite, 12);
  return finalizeGeo(b);
}

function buildRocketBoosterGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const casing = rgb('#dce0e4');
  const charcoal = rgb('#353c46');
  const stripe = rgb('#d94a26');

  // Nozzle skirt flush at y = 0
  pushCylinderY(b, 0, 0, 0, 0.023, 0.019, 0.018, charcoal, 8);
  // SRB segmented body with orange & dark separation rings
  pushCylinderY(b, 0, 0.018, 0, 0.021, 0.021, 0.195, casing, 8);
  pushCylinderY(b, 0, 0.213, 0, 0.0215, 0.0215, 0.016, stripe, 8);
  pushCylinderY(b, 0, 0.229, 0, 0.021, 0.021, 0.049, casing, 8);
  // Tapered booster ogive nosecone
  pushCylinderY(b, 0, 0.278, 0, 0.021, 0.004, 0.048, casing, 8);
  return finalizeGeo(b);
}

function buildRocketFlameGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const whiteHot = rgb('#fff9d6');
  const golden = rgb('#ffae32');
  const deepOrange = rgb('#ff5c1a');

  // Blazing inverted tapered exhaust cone descending along -Y from nozzle exit (y = 0)
  // `aEmis > 2.0` -> all-day emissive (strictly gated by `aInstLit`)!
  pushCylinderY(b, 0, -0.14, 0, 0.004, 0.030, 0.14, whiteHot, 8, 3.25);
  pushCylinderY(b, 0, -0.24, 0, 0.008, 0.046, 0.18, golden, 8, 2.95);
  pushCylinderY(b, 0, -0.32, 0, 0.003, 0.036, 0.14, deepOrange, 8, 2.75);
  return finalizeGeo(b);
}

/** Unit-length (`z = 0..1`) red steel lattice umbilical swing arm with white walkway deck pivoting at `(0, 0, 0)`. */
function buildUmbilicalArmGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const red = rgb('#c83a2e');
  const redDark = rgb('#9c2b22');
  const white = rgb('#f2f5f8');
  const steel = rgb('#424a54');

  // Heavy pivot collar at tower
  pushCylinderY(b, 0, -0.018, 0, 0.017, 0.017, 0.036, steel, 6);
  // Thickened red steel lattice chords along +Z (`r = 0.0075`)
  pushStrut(b, [-0.013, 0.010, 0.01], [-0.010, 0.008, 0.95], 0.0075, 0.0068, red, 4);
  pushStrut(b, [0.013, 0.010, 0.01], [0.010, 0.008, 0.95], 0.0075, 0.0068, red, 4);
  pushStrut(b, [-0.013, -0.011, 0.01], [-0.010, -0.009, 0.95], 0.0075, 0.0068, redDark, 4);
  pushStrut(b, [0.013, -0.011, 0.01], [0.010, -0.009, 0.95], 0.0075, 0.0068, redDark, 4);
  // Cross braces along truss
  for (let i = 1; i <= 4; i++) {
    const z = i * 0.20;
    pushStrut(b, [-0.012, -0.010, z], [0.012, 0.009, z + 0.08], 0.0045, 0.0045, red, 4);
  }
  // Crisp white crew walkway deck along top of arm + cryogenic conduit & hull grapple clamp at tip
  pushBox(b, 0, 0.013, 0.49, 0.032, 0.006, 0.88, white);
  pushStrut(b, [0, 0.021, 0.04], [0, 0.019, 0.94], 0.0042, 0.0042, white, 4);
  pushBox(b, 0, -0.014, 0.97, 0.028, 0.028, 0.044, steel);
  return finalizeGeo(b);
}

/** Parabolic tracking/comms radar dish mounted on swivel collar at `y = 0`, aiming toward `+Z` & skyward. */
function buildRadarDishGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#eef2f5');
  const dishInner = rgb('#d4dde6');
  const steelDark = rgb('#2c333c');
  const steel = rgb('#7a8490');
  const ledAmber = rgb('#ffaa38');

  // Compact azimuth swivel pedestal sitting flush at `y = 0`
  pushCylinderY(b, 0, 0, 0, 0.016, 0.014, 0.016, steelDark, 8);
  // Yoke arms lifting dish pivot to `y = 0.026`
  pushBox(b, -0.012, 0.014, 0, 0.005, 0.018, 0.008, steel);
  pushBox(b, 0.012, 0.014, 0, 0.005, 0.018, 0.008, steel);
  // Tilted parabolic reflector dish facing skyward (+Y, +Z at ~42°)
  const tilt = 0.68; // radians from vertical toward +Z
  const ct = Math.cos(tilt);
  const st = Math.sin(tilt);
  const rotPt = (lx: number, ly: number, lz: number): V3 => [
    lx,
    0.034 + ly * ct - lz * st,
    0.004 + ly * st + lz * ct,
  ];
  const seg = 10;
  const rMid = 0.022;
  const rOut = 0.044;
  const centerBack = rotPt(0, -0.006, 0);
  const centerFront = rotPt(0, 0.002, 0);
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2;
    const a1 = ((i + 1) / seg) * Math.PI * 2;
    const m0 = rotPt(Math.cos(a0) * rMid, 0.008, Math.sin(a0) * rMid);
    const m1 = rotPt(Math.cos(a1) * rMid, 0.008, Math.sin(a1) * rMid);
    const o0 = rotPt(Math.cos(a0) * rOut, 0.022, Math.sin(a0) * rOut);
    const o1 = rotPt(Math.cos(a1) * rOut, 0.022, Math.sin(a1) * rOut);
    // Concave front dish surface (facing +Y in dish-local space)
    pushTri(b, centerFront, m1, m0, dishInner);
    pushQuad(b, m0, m1, o1, o0, i % 2 === 0 ? white : dishInner);
    // Convex back shell
    pushTri(b, centerBack, m0, m1, shade(white, 0.85));
    pushQuad(b, m1, m0, o0, o1, shade(white, 0.82));
    // Dark steel feed-rim contrast ring framing dish silhouette unmistakably
    pushStrut(b, o0, o1, 0.0038, 0.0038, steelDark, 4);
  }
  // Tripod feed horn struts + dark steel contrast feed collar & focal receiver tip
  const focal = rotPt(0, 0.046, 0);
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + 0.4;
    const rim = rotPt(Math.cos(a) * rOut * 0.88, 0.019, Math.sin(a) * rOut * 0.88);
    pushStrut(b, rim, focal, 0.0028, 0.0020, steelDark, 4);
  }
  pushBox(b, focal[0], focal[1] - 0.004, focal[2], 0.010, 0.010, 0.010, steelDark);
  pushBox(b, focal[0], focal[1] + 0.005, focal[2], 0.006, 0.006, 0.006, ledAmber, { e: 1.65 });
  return finalizeGeo(b);
}

/** Airdock rotating white/orange ASR surveillance radar bar mounted at `(0, 0, 0)`. */
function buildAtcRadarGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#f2f4f7');
  const orange = rgb('#eb5c22');
  const steelDark = rgb('#343b44');
  const steel = rgb('#7c8692');

  // Rotary turret collar
  pushCylinderY(b, 0, 0, 0, 0.014, 0.012, 0.018, steelDark, 8);
  // Slotted wide curved surveillance bar (5 alternating white/orange panels along X)
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.019;
    const zCurve = Math.abs(i) * 0.0035;
    const col = Math.abs(i) % 2 === 1 ? orange : white;
    pushBox(b, x, 0.018, zCurve, 0.018, 0.026, 0.006, col);
  }
  // Upper IFF secondary antenna bar & back truss
  pushBox(b, 0, 0.046, -0.002, 0.056, 0.007, 0.005, orange);
  pushStrut(b, [-0.036, 0.028, 0.006], [0, 0.016, -0.012], 0.003, 0.003, steel, 4);
  pushStrut(b, [0.036, 0.028, 0.006], [0, 0.016, -0.012], 0.003, 0.003, steel, 4);
  // Feed horn projecting forward
  pushStrut(b, [0, 0.026, 0.004], [0, 0.030, 0.024], 0.003, 0.002, steelDark, 4);
  return finalizeGeo(b);
}

/** 1.5× striped orange & white fluttering windsock cone extending along `+Z` from swivel `(0, 0, 0)`. */
function buildWindsockGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const orange = rgb('#f25c19');
  const white = rgb('#f8f7f2');
  const steel = rgb('#5c6672');

  // Metal swivel bracket, mouth ring & recessed dark throat inside open mouth
  pushStrut(b, [0, 0, 0], [0, 0, 0.011], 0.0032, 0.0032, steel, 4);
  const segs = 5;
  const ringSeg = 8;
  const z0 = 0.009;
  const sockLen = 0.088;
  const rMouth = 0.017;
  const rTail = 0.008;
  const throat = rgb('#20242c');
  const throatCenter: V3 = [0, 0, z0 + 0.003];
  for (let i = 0; i < ringSeg; i++) {
    const a0 = (i / ringSeg) * Math.PI * 2;
    const a1 = ((i + 1) / ringSeg) * Math.PI * 2;
    const tp0: V3 = [Math.cos(a0) * (rMouth - 0.0015), Math.sin(a0) * (rMouth - 0.0015), z0 + 0.003];
    const tp1: V3 = [Math.cos(a1) * (rMouth - 0.0015), Math.sin(a1) * (rMouth - 0.0015), z0 + 0.003];
    pushTri(b, throatCenter, tp1, tp0, throat);
  }
  for (let s = 0; s < segs; s++) {
    const f0 = s / segs;
    const f1 = (s + 1) / segs;
    const za = z0 + f0 * sockLen;
    const zb = z0 + f1 * sockLen;
    const ra = rMouth + (rTail - rMouth) * f0;
    const rb = rMouth + (rTail - rMouth) * f1;
    const col = s % 2 === 0 ? orange : white;
    // Mode 3 windsock ripple encoded via `aLimb.x = 4.85`!
    const limb: readonly [number, number, number] = [4.85, 0, 0];
    for (let i = 0; i < ringSeg; i++) {
      const a0 = (i / ringSeg) * Math.PI * 2;
      const a1 = ((i + 1) / ringSeg) * Math.PI * 2;
      const p0: V3 = [Math.cos(a0) * ra, Math.sin(a0) * ra, za];
      const p1: V3 = [Math.cos(a1) * ra, Math.sin(a1) * ra, za];
      const q0: V3 = [Math.cos(a0) * rb, Math.sin(a0) * rb, zb];
      const q1: V3 = [Math.cos(a1) * rb, Math.sin(a1) * rb, zb];
      pushQuad(b, p0, p1, q1, q0, i % 2 === 0 ? col : shade(col, 0.9), 0, 0, limb);
    }
  }
  return finalizeGeo(b);
}

/** 1.5× grounded steel windsock pole (`h = 0.135`, r = `0.0065 → 0.005`) with dark base collar for all hospitals & airdocks. */
function buildWindsockPoleGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const steel = rgb('#8c96a2');
  const baseCol = rgb('#3a424c');
  const capCol = rgb('#525c68');
  pushCylinderY(b, 0, 0, 0, 0.012, 0.009, 0.014, baseCol, 8);
  pushCylinderY(b, 0, 0.014, 0, 0.0065, 0.005, 0.121, steel, 8);
  pushCylinderY(b, 0, 0.128, 0, 0.007, 0.006, 0.010, capCol, 6);
  return finalizeGeo(b);
}

/* ========================================================================================== */
/* 2. Living Zoo Animal Geometries (Giraffe, Elephant, Zebra, Lion, Penguin, Tropical Parrot) */
/* ========================================================================================== */

function buildGiraffeGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const gold = rgb('#d9922c');
  const neckCol = rgb('#e2a23f');
  const spot = rgb('#6e3814');
  const legCol = rgb('#c28226');
  const hoof = rgb('#362418');

  // Rich amber barrel torso (`y = 0.068..0.114`, facing `+Z`)
  pushBox(b, 0, 0.068, 0, 0.044, 0.046, 0.078, gold);
  // Bold wrap-around saddle patches (`#6e3814`) visible from top and both flanks
  pushBox(b, 0, 0.084, 0.015, 0.049, 0.032, 0.024, spot);
  pushBox(b, 0, 0.080, -0.018, 0.049, 0.026, 0.020, spot);
  // Tail
  pushStrut(b, [0, 0.094, -0.038], [0, 0.056, -0.050], 0.004, 0.003, spot, 4);

  // 4 slender legs (grounded at `y = 0`)
  const legSpecs: ReadonlyArray<readonly [number, number]> = [
    [-0.014, 0.024],
    [0.014, 0.024],
    [-0.014, -0.024],
    [0.014, -0.024],
  ];
  for (const [lx, lz] of legSpecs) {
    pushBox(b, lx, 0.010, lz, 0.010, 0.060, 0.010, legCol);
    pushBox(b, lx, 0, lz, 0.011, 0.010, 0.011, hoof);
  }

  // Long graceful neck + head + ossicones pivoting smoothly forward/down to graze/drink (`aSwing`)!
  const neckLimb: readonly [number, number, number] = [1.0, 0.094, 0.028];
  pushStrut(b, [0, 0.094, 0.028], [0, 0.214, 0.054], 0.015, 0.010, neckCol, 6, 0, 0, neckLimb);
  pushBox(b, 0, 0.145, 0.042, 0.024, 0.022, 0.024, spot, { limb: neckLimb });
  // Head & muzzle
  pushBox(b, 0, 0.208, 0.066, 0.020, 0.018, 0.032, gold, { limb: neckLimb });
  // Twin ossicones (horns) & ears
  pushBox(b, -0.006, 0.226, 0.056, 0.004, 0.010, 0.004, spot, { limb: neckLimb });
  pushBox(b, 0.006, 0.226, 0.056, 0.004, 0.010, 0.004, spot, { limb: neckLimb });
  return finalizeGeo(b);
}

function buildElephantGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const grey = rgb('#94918a');
  const greyLight = rgb('#a4a098');
  const greyDark = rgb('#79766f');
  const ivory = rgb('#f3eee0');

  // Heavy domed body (`y = 0.044..0.122`, facing `+Z`)
  pushBox(b, 0, 0.044, -0.004, 0.080, 0.076, 0.114, grey);
  pushBox(b, 0, 0.114, 0.006, 0.064, 0.016, 0.082, greyLight);
  // Short tail
  pushStrut(b, [0, 0.086, -0.060], [0, 0.052, -0.076], 0.005, 0.003, greyDark, 4);
  // 4 sturdy pillar legs (`y = 0..0.048`, alternating stride via `aLimb` Mode 1!)
  const legs: ReadonlyArray<readonly [number, number, number]> = [
    [-0.026, 0.034, 0.36],
    [0.026, 0.034, -0.36],
    [-0.026, -0.036, -0.36],
    [0.026, -0.036, 0.36],
  ];
  for (const [lx, lz, s] of legs) {
    pushBox(b, lx, 0, lz, 0.022, 0.048, 0.022, greyDark, { limb: [s, 0.048, lz] });
  }
  // Broad head + white curved ivory tusks
  pushBox(b, 0, 0.068, 0.066, 0.062, 0.058, 0.054, greyLight);
  pushStrut(b, [-0.018, 0.072, 0.088], [-0.024, 0.060, 0.120], 0.005, 0.002, ivory, 4);
  pushStrut(b, [0.018, 0.072, 0.088], [0.024, 0.060, 0.120], 0.005, 0.002, ivory, 4);
  // Wider flapping African ears (`0.036` wide, Mode 2 roll around ear hinge `±0.030`)
  pushBox(b, -0.046, 0.072, 0.054, 0.036, 0.046, 0.010, greyDark, { limb: [-2.42, 0.096, -0.030] });
  pushBox(b, 0.046, 0.072, 0.054, 0.036, 0.046, 0.010, greyDark, { limb: [2.42, 0.096, 0.030] });
  // Swaying curved trunk (Mode 1 pitch around upper bridge of nose)
  const trunkLimb: readonly [number, number, number] = [0.65, 0.084, 0.092];
  pushStrut(b, [0, 0.084, 0.092], [0, 0.048, 0.106], 0.013, 0.010, grey, 5, 0, 0, trunkLimb);
  pushStrut(b, [0, 0.048, 0.106], [0, 0.026, 0.098], 0.010, 0.007, greyDark, 5, 0, 0, trunkLimb);
  return finalizeGeo(b);
}

function buildZebraGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#faf9f4');
  const black = rgb('#1a1d24');

  // 3 bold high-contrast white/charcoal barrel bands (`0.032` wide) that read cleanly at isometric zoom
  pushBox(b, 0, 0.038, -0.032, 0.036, 0.036, 0.032, white);
  pushBox(b, 0, 0.037, 0.0, 0.038, 0.038, 0.032, black);
  pushBox(b, 0, 0.038, 0.032, 0.036, 0.036, 0.032, white);
  // Crisp upright neck with bold charcoal mane/collar stripe + head & dark muzzle
  pushStrut(b, [0, 0.066, 0.032], [0, 0.098, 0.046], 0.014, 0.012, white, 5);
  pushStrut(b, [0, 0.072, 0.024], [0, 0.100, 0.038], 0.008, 0.006, black, 4);
  pushBox(b, 0, 0.092, 0.056, 0.019, 0.017, 0.026, white);
  pushBox(b, 0, 0.091, 0.068, 0.016, 0.014, 0.010, black);
  // Ears & tufted tail
  pushBox(b, -0.006, 0.108, 0.048, 0.004, 0.009, 0.004, black);
  pushBox(b, 0.006, 0.108, 0.048, 0.004, 0.009, 0.004, black);
  pushStrut(b, [0, 0.062, -0.046], [0, 0.038, -0.058], 0.005, 0.003, black, 4);
  // 4 trotting legs (alternating Mode 1 stride!)
  const legs: ReadonlyArray<readonly [number, number, number]> = [
    [-0.012, 0.028, 0.55],
    [0.012, 0.028, -0.55],
    [-0.012, -0.028, -0.55],
    [0.012, -0.028, 0.55],
  ];
  for (const [lx, lz, s] of legs) {
    pushBox(b, lx, 0.008, lz, 0.009, 0.032, 0.009, white, { limb: [s, 0.040, lz] });
    pushBox(b, lx, 0, lz, 0.010, 0.008, 0.010, black, { limb: [s, 0.040, lz] });
  }
  return finalizeGeo(b);
}

function buildLionGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const tawny = rgb('#e8a832');
  const belly = rgb('#f2c45e');
  const mane = rgb('#4e260c');
  const tuft = rgb('#3b1b08');

  // Golden-ochre feline body (`y = 0.028..0.066`, facing `+Z`)
  pushBox(b, 0, 0.028, -0.004, 0.038, 0.036, 0.076, tawny, { top: tawny, side: belly });
  // Rich deep-brown shaggy mane ruff + sculpted golden head
  pushBox(b, 0, 0.035, 0.036, 0.054, 0.052, 0.038, mane);
  pushBox(b, 0, 0.044, 0.056, 0.026, 0.024, 0.022, tawny);
  // Sweeping tail with dark tip
  pushStrut(b, [0, 0.054, -0.042], [0, 0.064, -0.072], 0.005, 0.003, tawny, 4);
  pushBox(b, 0, 0.060, -0.074, 0.011, 0.011, 0.011, tuft);
  // 4 prowling legs (alternating Mode 1 stride!)
  const legs: ReadonlyArray<readonly [number, number, number]> = [
    [-0.013, 0.022, 0.52],
    [0.013, 0.022, -0.52],
    [-0.013, -0.028, -0.52],
    [0.013, -0.028, 0.52],
  ];
  for (const [lx, lz, s] of legs) {
    pushBox(b, lx, 0, lz, 0.010, 0.030, 0.010, tawny, { limb: [s, 0.030, lz] });
  }
  return finalizeGeo(b);
}

function buildPenguinGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const tuxedo = rgb('#1d232c');
  const white = rgb('#f7fafd');
  const orange = rgb('#ff851b');

  // Hydrodynamic swimming penguin oriented horizontally forward along `+Z`
  pushBox(b, 0, 0.005, 0, 0.024, 0.022, 0.050, tuxedo);
  // Bright white chest & flank wrap climbing cleanly up both visible sides!
  pushBox(b, 0, 0.003, 0.003, 0.027, 0.014, 0.040, white);
  // Tuxedo head with bright white cheek patches wrapped onto visible sides + bolder orange beak
  pushBox(b, 0, 0.013, 0.028, 0.020, 0.019, 0.019, tuxedo);
  pushBox(b, 0, 0.015, 0.030, 0.023, 0.010, 0.012, white);
  pushStrut(b, [0, 0.020, 0.036], [0, 0.018, 0.053], 0.007, 0.0018, orange, 4);
  // Orange webbed feet trailing aft
  pushBox(b, -0.007, 0.006, -0.028, 0.008, 0.006, 0.011, orange);
  pushBox(b, 0.007, 0.006, -0.028, 0.008, 0.006, 0.011, orange);
  // Paddling flippers (Mode 2 roll around shoulder!)
  pushBox(b, -0.020, 0.013, 0.006, 0.018, 0.005, 0.020, tuxedo, { limb: [-2.65, 0.015, -0.013] });
  pushBox(b, 0.020, 0.013, 0.006, 0.018, 0.005, 0.020, tuxedo, { limb: [2.65, 0.015, 0.013] });
  return finalizeGeo(b);
}

function buildParrotGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const white = rgb('#ffffff'); // tinted vivid scarlet/cobalt/gold via instanceColor (`t = 1`)
  const gold = rgb('#ffd426');
  const cobalt = rgb('#1b6ef3');
  const cream = rgb('#f7f2e6');
  const beak = rgb('#262930');

  // Sleek tropical macaw body (`t = 1` tinted scarlet/cobalt/gold!)
  pushBox(b, 0, 0, 0, 0.020, 0.017, 0.042, white, { t: 1 });
  // Head, bright cream cheek patch & curved dark hooked beak
  pushBox(b, 0, 0.006, 0.024, 0.015, 0.015, 0.015, white, { t: 1 });
  pushBox(b, 0, 0.008, 0.026, 0.017, 0.008, 0.009, cream);
  pushStrut(b, [0, 0.011, 0.031], [0, 0.006, 0.042], 0.0045, 0.0012, beak, 4);
  // Long trailing macaw tail feathers with vivid cobalt accent
  pushStrut(b, [0, 0.007, -0.020], [0, 0.003, -0.068], 0.008, 0.0025, white, 4, 0, 1);
  // Wider swept flapping wings (`0.032` chord, Mode 2 roll around wing root `±0.010`!)
  const wingL: readonly [number, number, number] = [-2.95, 0.012, -0.010];
  const wingR: readonly [number, number, number] = [2.95, 0.012, 0.010];
  pushBox(b, -0.028, 0.010, -0.002, 0.036, 0.0045, 0.032, white, { t: 1, limb: wingL });
  pushBox(b, -0.050, 0.010, -0.008, 0.020, 0.004, 0.024, gold, { limb: wingL });
  pushBox(b, -0.062, 0.010, -0.012, 0.012, 0.0035, 0.016, cobalt, { limb: wingL });
  pushBox(b, 0.028, 0.010, -0.002, 0.036, 0.0045, 0.032, white, { t: 1, limb: wingR });
  pushBox(b, 0.050, 0.010, -0.008, 0.020, 0.004, 0.024, gold, { limb: wingR });
  pushBox(b, 0.062, 0.010, -0.012, 0.012, 0.0035, 0.016, cobalt, { limb: wingR });
  return finalizeGeo(b);
}

/* ========================================================================================== */
/* 3. Water Park Living FX Geometries (Rolling Wave Crest & Emerging Slide Raft)              */
/* ========================================================================================== */

/** Organic curved, multi-scalloped, edge-feathered surf wave-crest ribbon spanning `x ∈ [-1.48, 1.48]`. */
function buildWaveCrestGeo(): THREE.BufferGeometry {
  const foam = rgb('#e8fcff');
  const aquaMid = rgb('#7be2f6');
  const aquaDeep = rgb('#3ebbd9');

  const segs = 28;
  const rows = 4;
  const halfW = 1.48;

  // Build 4×(segs+1) smooth ribbon grid with tapered ends and scalloped central foam lip
  const pts: V3[][] = Array.from({ length: rows }, () => []);
  const cols: RGB[][] = Array.from({ length: rows }, () => []);
  const ems: number[][] = Array.from({ length: rows }, () => []);
  const alphas: number[][] = Array.from({ length: rows }, () => []);

  for (let i = 0; i <= segs; i++) {
    const f = i / segs;
    const x = -halfW + f * halfW * 2;
    const arch = Math.sin(f * Math.PI);
    const taper = Math.pow(arch, 0.75);
    const endFade = smoothstep01(Math.min(f, 1 - f) / 0.14);
    const zBow = arch * 0.19 + Math.sin(f * Math.PI * 3) * 0.03;
    // Staggered scalloped foam lip concentrated along central ~78% of the arc
    const lipMask = smoothstep01((f - 0.08) / 0.10) * smoothstep01((0.92 - f) / 0.10);
    const scallop = 0.5 + 0.5 * Math.sin(f * Math.PI * 9 + 0.6);
    const dBack = 0.014 + 0.088 * taper;
    const dFront = 0.008 + 0.032 * taper + lipMask * (0.018 + 0.024 * scallop);
    const hCrest = 0.026 * taper * (0.90 + 0.10 * Math.sin(f * Math.PI * 5));
    const crestZ = zBow + lipMask * (0.008 * scallop);

    const crestCol: RGB = [
      aquaMid[0] + (foam[0] - aquaMid[0]) * (0.35 + 0.65 * lipMask),
      aquaMid[1] + (foam[1] - aquaMid[1]) * (0.35 + 0.65 * lipMask),
      aquaMid[2] + (foam[2] - aquaMid[2]) * (0.35 + 0.65 * lipMask),
    ];

    pts[0].push([x, 0.0005, zBow - dBack]);
    cols[0].push(aquaDeep);
    ems[0].push(0.14);
    alphas[0].push(0.0);

    pts[1].push([x, hCrest * 0.68, zBow - dBack * 0.34]);
    cols[1].push(aquaMid);
    ems[1].push(0.14);
    alphas[1].push(0.72 * endFade);

    pts[2].push([x, hCrest, crestZ]);
    cols[2].push(crestCol);
    ems[2].push(0.14 + 0.12 * lipMask);
    alphas[2].push(0.96 * endFade);

    pts[3].push([x, 0.0008, zBow + dFront]);
    cols[3].push(foam);
    ems[3].push(0.18);
    alphas[3].push(0.0);
  }

  // Compute smooth per-vertex normals across the curved ribbon grid
  const nors: V3[][] = Array.from({ length: rows }, () => []);
  for (let r = 0; r < rows; r++) {
    for (let i = 0; i <= segs; i++) {
      const i0 = Math.max(0, i - 1);
      const i1 = Math.min(segs, i + 1);
      const r0 = Math.max(0, r - 1);
      const r1 = Math.min(rows - 1, r + 1);
      const tx = pts[r][i1][0] - pts[r][i0][0];
      const ty = pts[r][i1][1] - pts[r][i0][1];
      const tz = pts[r][i1][2] - pts[r][i0][2];
      const zx = pts[r1][i][0] - pts[r0][i][0];
      const zy = pts[r1][i][1] - pts[r0][i][1];
      const zz = pts[r1][i][2] - pts[r0][i][2];
      // zTangent x xTangent points upward (+Y)
      let nx = zy * tz - zz * ty;
      let ny = zz * tx - zx * tz;
      let nz = zx * ty - zy * tx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      nors[r].push([nx, ny, nz]);
    }
  }

  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const emis: number[] = [];
  const waveAlpha: number[] = [];

  const pushVert = (r: number, i: number): void => {
    const p = pts[r][i];
    const n = nors[r][i];
    const c = cols[r][i];
    pos.push(p[0], p[1], p[2]);
    nor.push(n[0], n[1], n[2]);
    col.push(c[0], c[1], c[2]);
    emis.push(ems[r][i]);
    waveAlpha.push(alphas[r][i]);
  };

  for (let r = 0; r < rows - 1; r++) {
    for (let i = 0; i < segs; i++) {
      // Counter-clockwise upward-facing triangles: (r,i) -> (r+1,i) -> (r+1,i+1) & (r,i) -> (r+1,i+1) -> (r,i+1)
      pushVert(r, i);
      pushVert(r + 1, i);
      pushVert(r + 1, i + 1);
      pushVert(r, i);
      pushVert(r + 1, i + 1);
      pushVert(r, i + 1);
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('aEmis', new THREE.Float32BufferAttribute(emis, 1));
  g.setAttribute('aWaveAlpha', new THREE.Float32BufferAttribute(waveAlpha, 1));
  g.computeBoundingSphere();
  return g;
}

/** High-contrast twin-tone neon tandem rubber raft emerging from enclosed water slides with seated rider silhouette. */
function buildWaterRaftGeo(): THREE.BufferGeometry {
  const b = makeBuilder();
  const base = rgb('#ffffff'); // tinted neon via `instanceColor` (`t = 1`)
  const stripeWhite = rgb('#fffaf0');
  const grip = rgb('#202832');
  const floor = rgb('#1d3446');
  const skin = rgb('#f2c8a4');
  const hair = rgb('#3a2c24');

  // Oval inflatable ring made of 10 high-contrast alternating neon & bright cream segments
  const segs = 10;
  const rx = 0.052;
  const rz = 0.074;
  const tubeR = 0.023;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    const p0: V3 = [Math.cos(a0) * rx, 0.020, Math.sin(a0) * rz];
    const p1: V3 = [Math.cos(a1) * rx, 0.020, Math.sin(a1) * rz];
    const isNeon = i % 2 === 0;
    pushStrut(b, p0, p1, tubeR, tubeR, isNeon ? base : stripeWhite, 6, 0, isNeon ? 1 : 0);
  }
  // High-contrast recessed inner raft floor + grab handles
  pushBox(b, 0, 0.007, 0, 0.066, 0.009, 0.106, floor);
  pushBox(b, -0.054, 0.038, 0.012, 0.009, 0.007, 0.024, grip);
  pushBox(b, 0.054, 0.038, 0.012, 0.009, 0.007, 0.024, grip);
  // Seated rider silhouette with bright neon vest inside raft
  pushBox(b, 0, 0.018, -0.012, 0.026, 0.028, 0.022, base, { t: 1 });
  pushBox(b, 0, 0.048, -0.010, 0.018, 0.018, 0.018, skin);
  pushBox(b, 0, 0.063, -0.010, 0.019, 0.006, 0.019, hair);
  return finalizeGeo(b);
}

/* ========================================================================================== */
/* Unified Articulated Material + Depth Material & Translucent Wave Material                  */
/* ========================================================================================== */

const LANDMARKS_ARTICULATION_VERT = /* glsl */ `
if (abs(aLimb.x) > 0.001) {
  float mAbs = abs(aLimb.x);
  if (mAbs < 1.5) {
    // Mode 1: X-axis pitch rotation around (0, aLimb.y, aLimb.z)
    float ang = aSwing * aLimb.x;
    float dc = cos(ang);
    float ds = sin(ang);
    float py = transformed.y - aLimb.y;
    float pz = transformed.z - aLimb.z;
    transformed.y = aLimb.y + py * dc - pz * ds;
    transformed.z = aLimb.z + py * ds + pz * dc;
  } else if (mAbs < 3.5) {
    // Mode 2: Z-axis roll (wing flap / ear flap / flipper paddle) around (aLimb.z, aLimb.y, 0)
    float sgn = sign(aLimb.x);
    float amp = mAbs - 2.0;
    float ang = aSwing * amp * sgn;
    float dc = cos(ang);
    float ds = sin(ang);
    float px = transformed.x - aLimb.z;
    float py = transformed.y - aLimb.y;
    transformed.x = aLimb.z + px * dc - py * ds;
    transformed.y = aLimb.y + px * ds + py * dc;
  } else {
    // Mode 3: Windsock cloth wave along +Z (tuned for 1.5x sockLen = 0.088, dramatic calm droop)
    float amp = mAbs - 4.0;
    float gust = 0.45 + 0.55 * aSwing;
    float zDist = max(0.0, transformed.z - 0.009);
    transformed.x += sin(uTime * 7.4 + aSwing * 6.2831 - zDist * 36.0) * (zDist * 0.24) * amp * gust;
    transformed.y += cos(uTime * 5.8 + aSwing * 4.71 - zDist * 28.0) * (zDist * 0.14) * amp * gust
                   - (zDist * zDist * 5.2) * (1.0 - 0.85 * clamp(aSwing, 0.0, 1.0));
  }
}`;

function createLandmarksMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.56,
    metalness: 0.18,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd480') };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute float aEmis;
attribute float aTint;
attribute vec3 aLimb;
attribute float aSwing;
attribute float aInstLit;
varying float vEmis;
varying float vInstLit;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEmis = aEmis;
vInstLit = aInstLit;
${LANDMARKS_ARTICULATION_VERT}`
      )
      .replace(
        '#include <color_vertex>',
        `#if defined( USE_COLOR_ALPHA )
\tvColor = vec4( 1.0 );
#elif defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR ) || defined( USE_BATCHING_COLOR )
\tvColor = vec3( 1.0 );
#endif
#ifdef USE_COLOR
\tvColor *= color;
#endif
#ifdef USE_INSTANCING_COLOR
\tvColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, aTint );
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNight;
uniform vec3 uWindowGlow;
varying float vEmis;
varying float vInstLit;`
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float lLitOn = step(0.5, vInstLit);
float lNightOn = smoothstep(0.0, 0.30, uNight) * lLitOn;
vec3 lEmisOut = vec3(0.0);
if (vEmis > 2.0) {
  // All-day active emissive (rocket exhaust plume) strictly gated by aInstLit
  lEmisOut = vColor.rgb * ((vEmis - 2.0) * lLitOn * (1.25 + 0.65 * uNight));
} else if (vEmis > 1.05) {
  lEmisOut = vColor.rgb * ((vEmis - 1.0) * lNightOn * 1.75);
} else if (vEmis > 0.01) {
  lEmisOut = uWindowGlow * (vEmis * lNightOn * 1.9);
}
vec3 totalEmissiveRadiance = emissive + lEmisOut;`
      );
    patchSideShade(shader);
  };
  mat.customProgramCacheKey = () => 'iso-landmarks-anim-v1-side';
  return mat;
}

function createLandmarksDepthMaterial(): THREE.MeshDepthMaterial {
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = getTimeUniform();
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime;
attribute vec3 aLimb;
attribute float aSwing;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
${LANDMARKS_ARTICULATION_VERT}`
      );
  };
  mat.customProgramCacheKey = () => 'iso-landmarks-anim-depth-v1';
  return mat;
}

function createWaveCrestMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: false,
    roughness: 0.22,
    metalness: 0.05,
    transparent: true,
    opacity: 0.86,
    depthWrite: false,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uMoonFoam = { value: new THREE.Color('#6cdbf0') };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aEmis;\nattribute float aInstLit;\nattribute float aWaveAlpha;\nvarying float vEmis;\nvarying float vInstLit;\nvarying float vWaveAlpha;'
      )
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvEmis = aEmis;\nvInstLit = aInstLit;\nvWaveAlpha = aWaveAlpha;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform vec3 uMoonFoam;\nvarying float vEmis;\nvarying float vInstLit;\nvarying float vWaveAlpha;'
      )
      .replace(
        '#include <color_fragment>',
        '#include <color_fragment>\ndiffuseColor.a *= clamp(vWaveAlpha, 0.0, 1.0);\nif (diffuseColor.a < 0.01) discard;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float wNight = smoothstep(0.0, 0.30, uNight) * step(0.5, vInstLit);
vec3 totalEmissiveRadiance = emissive + mix(vColor.rgb, uMoonFoam, 0.65) * (vEmis * wNight * 0.45);`
      );
  };
  mat.customProgramCacheKey = () => 'iso-landmarks-wave-v2';
  return mat;
}

/* ========================================================================================== */
/* Billboard Particle Batch (Smoke, Cryo Vapor, Waterfall Mist, Surf Spray, Flames, Sparks)   */
/* ========================================================================================== */

const PARTICLE_KIND = { puff: 0, spray: 1, flame: 2 } as const;

const PARTICLE_VERT = /* glsl */ `
attribute vec3 aCenter;
attribute vec4 aParam;   // sizeX, sizeY, alpha, kind + seed
attribute vec3 aColor;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  vUv = position.xy;
  vParam = aParam;
  vColor = aColor;
  vec4 mv = viewMatrix * vec4(aCenter, 1.0);
  mv.xy += position.xy * aParam.xy;
  gl_Position = projectionMatrix * mv;
}`;

const PARTICLE_FRAG = /* glsl */ `
uniform float uNight;
uniform float uDimAtNight;
varying vec2 vUv;
varying vec4 vParam;
varying vec3 vColor;
void main() {
  float kind = floor(vParam.w);
  float d = length(vUv);
  float a = 0.0;
  if (kind < 0.5) {
    // Soft billowing smoke / cryo vapor / waterfall mist puff
    a = 1.0 - smoothstep(0.10, 1.0, d);
    a *= a;
  } else if (kind < 1.5) {
    // Crisp bright water droplet / splash foam
    a = 1.0 - smoothstep(0.25, 1.0, d);
  } else {
    // Hot flickering flame / spark ember
    float core = 1.0 - smoothstep(0.0, 0.55, d);
    float halo = (1.0 - smoothstep(0.15, 1.0, d)) * 0.65;
    a = clamp(core + halo, 0.0, 1.0);
  }
  vec3 nightTint = mix(vec3(1.0), vec3(0.42, 0.50, 0.68), uNight * 0.78 * uDimAtNight);
  gl_FragColor = vec4(vColor * nightTint, a * vParam.z);
  if (gl_FragColor.a < 0.004) discard;
}`;

class LandmarksParticleBatch {
  public readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.InstancedBufferGeometry();
  private readonly center: THREE.InstancedBufferAttribute;
  private readonly param: THREE.InstancedBufferAttribute;
  private readonly color: THREE.InstancedBufferAttribute;
  private readonly mat: THREE.ShaderMaterial;
  public count = 0;

  constructor(
    parent: THREE.Object3D,
    name: string,
    private readonly cap: number,
    blending: THREE.Blending,
    renderOrder: number,
    dimAtNight: boolean
  ) {
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.center = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.param = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.color = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('aCenter', this.center);
    this.geo.setAttribute('aParam', this.param);
    this.geo.setAttribute('aColor', this.color);
    this.geo.instanceCount = 0;
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uNight: getNightUniform(),
        uDimAtNight: { value: dimAtNight ? 1.0 : 0.0 },
      },
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending,
      side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.name = name;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  public begin(): void {
    this.count = 0;
  }

  public add(
    x: number,
    y: number,
    z: number,
    sx: number,
    sy: number,
    alpha: number,
    kind: number,
    seed: number,
    r: number,
    g: number,
    b: number
  ): void {
    if (this.count >= this.cap || alpha <= 0.003) return;
    const i = this.count++;
    const c = this.center.array as Float32Array;
    const p = this.param.array as Float32Array;
    const k = this.color.array as Float32Array;
    c[i * 3] = x;
    c[i * 3 + 1] = y;
    c[i * 3 + 2] = z;
    p[i * 4] = sx;
    p[i * 4 + 1] = sy;
    p[i * 4 + 2] = alpha > 1 ? 1 : alpha;
    p[i * 4 + 3] = kind + Math.min(0.099, seed * 0.1);
    k[i * 3] = r;
    k[i * 3 + 1] = g;
    k[i * 3 + 2] = b;
  }

  public commit(): void {
    const n = this.count;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(this.center, n);
      markUsedRange(this.param, n);
      markUsedRange(this.color, n);
    }
  }

  public hide(): void {
    this.count = 0;
    this.geo.instanceCount = 0;
    this.mesh.visible = false;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.mesh.removeFromParent();
  }
}

/* ========================================================================================== */
/* Instanced Mesh Pool & Cached Landmark Entries                                              */
/* ========================================================================================== */

interface InstPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  litArr: Float32Array;
  litAttr: THREE.InstancedBufferAttribute;
  swingArr: Float32Array;
  swingAttr: THREE.InstancedBufferAttribute;
  count: number;
  cap: number;
}

function createInstPool(
  parent: THREE.Object3D,
  name: string,
  geo: THREE.BufferGeometry,
  mat: THREE.MeshStandardMaterial,
  depthMat: THREE.MeshDepthMaterial | null,
  cap: number,
  castShadow = true
): InstPool {
  const litArr = new Float32Array(cap);
  const litAttr = new THREE.InstancedBufferAttribute(litArr, 1);
  litAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aInstLit', litAttr);

  const swingArr = new Float32Array(cap);
  const swingAttr = new THREE.InstancedBufferAttribute(swingArr, 1);
  swingAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwing', swingAttr);

  const mesh = new THREE.InstancedMesh(geo, mat, cap);
  mesh.name = name;
  mesh.frustumCulled = false;
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  if (depthMat && castShadow) mesh.customDepthMaterial = depthMat;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const white = new THREE.Color(0xffffff);
  mesh.setColorAt(0, white);
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  parent.add(mesh);

  return { mesh, geo, litArr, litAttr, swingArr, swingAttr, count: 0, cap };
}

interface CachedSpaceport {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  sc: number;
  rSc: number;
  lu: number;
  lv: number;
  padW: number;
  deckY: number;
  tu: number;
  tv: number;
  armY: number;
  armLen: number;
  baseArmAng: number;
  dishU: number;
  dishV: number;
  dishY: number;
}

interface CachedZoo {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  sc: number;
}

interface CachedWaterPark {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  sc: number;
}

interface CachedAirdock {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  tSc: number;
  atcU: number;
  atcV: number;
  radarY: number;
  atcStrobeU: number;
  atcStrobeV: number;
  atcStrobeY: number;
  mastU: number;
  mastV: number;
  mastStrobeY: number;
  sockU: number;
  sockV: number;
  sockBaseY: number;
}

interface CachedHospital {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  anchor: HospitalRoofAnchor;
}

interface CachedAirport {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  isIntl: boolean;
  atcU: number;
  atcV: number;
  radarY: number;
  sockU: number;
  sockV: number;
  sockY: number;
}

interface CachedAirfield {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
  sockU: number;
  sockV: number;
  sockY: number;
}

interface CachedControlTower {
  tx: number;
  ty: number;
  frame: RideLotFrame;
  operating: boolean;
  seed: number;
}

/* ========================================================================================== */
/* Zoo Closed-Loop Waypoint Paths (Strictly Bounded Inside Each Biome Enclosure!)             */
/* ========================================================================================== */

type Pt2 = readonly [number, number];

// NW Savanna bounds: u in [-1.72, -0.24], v in [-1.72, -0.36]
// Strictly clear of Barn [-1.74..-1.38, -1.74..-1.46], Watering Hole (-0.813, -0.893) r=0.27,
// and Acacia Trees (-1.52, -0.833) & (-0.693, -1.56).
const GIRAFFE_LOOPS: readonly (readonly Pt2[])[] = [
  [[-1.24, -1.48], [-1.04, -1.36], [-1.04, -1.11], [-1.28, -1.20]],
  [[-0.44, -1.44], [-0.34, -1.16], [-0.49, -0.90], [-0.48, -1.22]],
  [[-0.34, -0.44], [-0.34, -0.64], [-0.64, -0.64], [-0.58, -0.44]],
];

const ELEPHANT_LOOP: readonly Pt2[] = [
  [-1.62, -0.44],
  [-0.98, -0.44],
  [-0.98, -0.56],
  [-1.22, -0.64],
  [-1.28, -1.12],
  [-1.36, -1.12],
  [-1.34, -0.64],
  [-1.62, -0.58],
];

// Open central-west savanna herd path cleanly clear of all 3 Giraffe loops, barn, watering hole & acacias
const ZEBRA_LOOP: readonly Pt2[] = [
  [-1.18, -0.56],
  [-0.78, -0.52],
  [-0.74, -0.44],
  [-1.22, -0.44],
  [-1.26, -0.74],
  [-1.24, -1.04],
  [-1.15, -1.04],
  [-1.16, -0.70],
];

// NE Pride Rock Canyon: Lion 0 on visible front-west sunny terrace, Lion 1 on clear east flat (both clear of Pride Rock, den & moat)
const LION_LOOPS: readonly (readonly Pt2[])[] = [
  [[0.30, -1.24], [0.46, -1.20], [0.56, -0.86], [0.30, -0.86]],
  [[1.53, -1.52], [1.67, -1.52], [1.67, -0.88], [1.53, -0.88]],
];

// SW Glacier Cove open turquoise lagoon: u in [-1.58, -0.38], v in [0.26, 1.16], clearing all 3 icebergs!
const PENGUIN_OUTER_LOOP: readonly Pt2[] = [
  [-1.52, 0.30],
  [-0.42, 0.30],
  [-0.42, 1.14],
  [-1.52, 1.14],
];

const PENGUIN_EAST_FIG8: readonly Pt2[] = [
  [-0.60, 0.34],
  [-0.42, 0.50],
  [-0.60, 0.72],
  [-0.42, 0.96],
  [-0.58, 1.12],
  [-0.62, 0.90],
  [-0.44, 0.70],
  [-0.62, 0.50],
];

const PARROT_HEX = ['#f02a22', '#1a6ef2', '#f7be16', '#f02a22', '#1a6ef2', '#20c45e'] as const;
const RAFT_HEX = ['#ff4c8b', '#38e68c', '#ffaa28', '#36d4ff'] as const;

interface LoopSample {
  u: number;
  v: number;
  du: number;
  dv: number;
}

/** Zero-allocation closed polyline sampler writing directly into `out`. */
function sampleClosedLoop(pts: readonly Pt2[], phase01: number, out: LoopSample): void {
  const n = pts.length;
  const p = fract(phase01) * n;
  const i0 = Math.floor(p) % n;
  const i1 = (i0 + 1) % n;
  const t = p - Math.floor(p);
  const a = pts[i0];
  const b = pts[i1];
  out.u = a[0] + (b[0] - a[0]) * t;
  out.v = a[1] + (b[1] - a[1]) * t;
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const len = Math.hypot(dx, dz) || 1;
  out.du = dx / len;
  out.dv = dz / len;
}

/* ========================================================================================== */
/* Main Animator Class: LandmarksAnim3D                                                       */
/* ========================================================================================== */

export interface LandmarksActiveCounts {
  spaceports: number;
  zooAnimals: number;
  waterParkFx: number;
  radarDishes: number;
  windsocks: number;
}

export class LandmarksAnim3D {
  private readonly group = new THREE.Group();
  private readonly mat = createLandmarksMaterial();
  private readonly depthMat = createLandmarksDepthMaterial();
  private readonly waveMat = createWaveCrestMaterial();

  // Spaceport pools
  private readonly rocketCorePool: InstPool;
  private readonly rocketBoosterPool: InstPool;
  private readonly rocketFlamePool: InstPool;
  private readonly umbilicalArmPool: InstPool;

  // Radar & windsock pools
  private readonly radarDishPool: InstPool;
  private readonly atcRadarPool: InstPool;
  private readonly windsockPool: InstPool;
  private readonly windsockPolePool: InstPool;

  // Zoo living animal pools
  private readonly giraffePool: InstPool;
  private readonly elephantPool: InstPool;
  private readonly zebraPool: InstPool;
  private readonly lionPool: InstPool;
  private readonly penguinPool: InstPool;
  private readonly parrotPool: InstPool;

  // Water Park FX pools
  private readonly waveCrestPool: InstPool;
  private readonly waterRaftPool: InstPool;

  // Particle batches
  private readonly smokeBatch: LandmarksParticleBatch;
  private readonly glowBatch: LandmarksParticleBatch;

  private readonly allPools: InstPool[];

  // Cached discovered structures
  private spaceports: CachedSpaceport[] = [];
  private zoos: CachedZoo[] = [];
  private waterParks: CachedWaterPark[] = [];
  private airdocks: CachedAirdock[] = [];
  private hospitals: CachedHospital[] = [];
  private airports: CachedAirport[] = [];
  private airfields: CachedAirfield[] = [];
  private controlTowers: CachedControlTower[] = [];

  /** Rescan scheduling: structure edits, finished watched sites, 2.5 s throttle, defer + per-frame token. */
  public readonly rescanGate = new RescanGate(100, LANDMARKS_ANIM_CFG.rescanSec);
  private _wx = 0;
  private _wy = 0;
  private _wz = 0;
  private disposed = false;

  // Active telemetry counts
  private activeSpaceports = 0;
  private activeWaterParkParticles = 0;

  // Pre-allocated scratch math (zero per-frame heap allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _basis = new THREE.Matrix4();
  private readonly _quat = new THREE.Quaternion();
  private readonly _pos = new THREE.Vector3();
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();
  private readonly _vx = new THREE.Vector3();
  private readonly _vy = new THREE.Vector3();
  private readonly _vz = new THREE.Vector3();
  private readonly _loopSample: LoopSample = { u: 0, v: 0, du: 0, dv: 1 };

  constructor(root: THREE.Group) {
    this.group.name = 'landmarks-anim-3d';
    root.add(this.group);

    this.rocketCorePool = createInstPool(
      this.group,
      'lm-spaceport-rocket',
      buildRocketCoreGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.spaceportCap
    );
    this.rocketBoosterPool = createInstPool(
      this.group,
      'lm-spaceport-boosters',
      buildRocketBoosterGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.boosterCap
    );
    this.rocketFlamePool = createInstPool(
      this.group,
      'lm-spaceport-flames',
      buildRocketFlameGeo(),
      this.mat,
      null,
      LANDMARKS_ANIM_CFG.flameCap,
      false
    );
    this.umbilicalArmPool = createInstPool(
      this.group,
      'lm-spaceport-arms',
      buildUmbilicalArmGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.armCap
    );
    this.radarDishPool = createInstPool(
      this.group,
      'lm-radar-dishes',
      buildRadarDishGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.radarDishCap
    );
    this.atcRadarPool = createInstPool(
      this.group,
      'lm-atc-radars',
      buildAtcRadarGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.atcRadarCap
    );
    this.windsockPool = createInstPool(
      this.group,
      'lm-windsocks',
      buildWindsockGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.windsockCap
    );
    this.windsockPolePool = createInstPool(
      this.group,
      'lm-windsock-poles',
      buildWindsockPoleGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.windsockPoleCap
    );
    this.giraffePool = createInstPool(
      this.group,
      'lm-zoo-giraffes',
      buildGiraffeGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.giraffeCap
    );
    this.elephantPool = createInstPool(
      this.group,
      'lm-zoo-elephants',
      buildElephantGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.elephantCap
    );
    this.zebraPool = createInstPool(
      this.group,
      'lm-zoo-zebras',
      buildZebraGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.zebraCap
    );
    this.lionPool = createInstPool(
      this.group,
      'lm-zoo-lions',
      buildLionGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.lionCap
    );
    this.penguinPool = createInstPool(
      this.group,
      'lm-zoo-penguins',
      buildPenguinGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.penguinCap
    );
    this.parrotPool = createInstPool(
      this.group,
      'lm-zoo-parrots',
      buildParrotGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.parrotCap
    );
    this.waveCrestPool = createInstPool(
      this.group,
      'lm-waterpark-waves',
      buildWaveCrestGeo(),
      this.waveMat,
      null,
      LANDMARKS_ANIM_CFG.waveCrestCap,
      false
    );
    this.waveCrestPool.mesh.renderOrder = 2;
    this.waterRaftPool = createInstPool(
      this.group,
      'lm-waterpark-rafts',
      buildWaterRaftGeo(),
      this.mat,
      this.depthMat,
      LANDMARKS_ANIM_CFG.waterRaftCap
    );

    this.smokeBatch = new LandmarksParticleBatch(
      this.group,
      'lm-smoke-mist-particles',
      LANDMARKS_ANIM_CFG.smokeCap,
      THREE.NormalBlending,
      3,
      true
    );
    this.glowBatch = new LandmarksParticleBatch(
      this.group,
      'lm-glow-ember-particles',
      LANDMARKS_ANIM_CFG.glowCap,
      THREE.AdditiveBlending,
      4,
      false
    );

    this.allPools = [
      this.rocketCorePool,
      this.rocketBoosterPool,
      this.rocketFlamePool,
      this.umbilicalArmPool,
      this.radarDishPool,
      this.atcRadarPool,
      this.windsockPool,
      this.windsockPolePool,
      this.giraffePool,
      this.elephantPool,
      this.zebraPool,
      this.lionPool,
      this.penguinPool,
      this.parrotPool,
      this.waveCrestPool,
      this.waterRaftPool,
    ];
  }

  public invalidate(): void {
    this.rescanGate.invalidate();
  }

  public getActiveCounts(): LandmarksActiveCounts {
    return {
      spaceports: this.activeSpaceports,
      zooAnimals:
        this.giraffePool.count +
        this.elephantPool.count +
        this.zebraPool.count +
        this.lionPool.count +
        this.penguinPool.count +
        this.parrotPool.count,
      waterParkFx: this.waveCrestPool.count + this.waterRaftPool.count + this.activeWaterParkParticles,
      radarDishes: this.radarDishPool.count + this.atcRadarPool.count,
      windsocks: this.windsockPool.count,
    };
  }

  private emitInstance(pool: InstPool, mat: THREE.Matrix4, colorHex: string, lit: boolean, swing: number): void {
    const idx = pool.count;
    if (idx >= pool.cap) return;
    pool.count = idx + 1;
    pool.mesh.setMatrixAt(idx, mat);
    pool.mesh.setColorAt(idx, this._col.set(colorHex));
    pool.litArr[idx] = lit ? 1 : 0;
    pool.swingArr[idx] = swing;
  }

  private commitPool(pool: InstPool): void {
    const count = pool.count;
    pool.mesh.count = count;
    pool.mesh.visible = count > 0;
    if (count > 0) {
      markUsedRange(pool.mesh.instanceMatrix, count);
      markUsedRange(pool.litAttr, count);
      markUsedRange(pool.swingAttr, count);
      if (pool.mesh.instanceColor) markUsedRange(pool.mesh.instanceColor, count);
    }
  }

  private hideAll(): void {
    for (let i = 0; i < this.allPools.length; i++) {
      const p = this.allPools[i];
      p.count = 0;
      p.mesh.count = 0;
      p.mesh.visible = false;
    }
    this.smokeBatch.hide();
    this.glowBatch.hide();
    this.activeSpaceports = 0;
    this.activeWaterParkParticles = 0;
  }

  private composeBasis(
    rx: number,
    ry: number,
    rz: number,
    ux: number,
    uy: number,
    uz: number,
    fx: number,
    fy: number,
    fz: number,
    px: number,
    py: number,
    pz: number,
    sx: number,
    sy = sx,
    sz = sx
  ): THREE.Matrix4 {
    this._vx.set(rx, ry, rz);
    this._vy.set(ux, uy, uz);
    this._vz.set(fx, fy, fz);
    this._basis.makeBasis(this._vx, this._vy, this._vz);
    this._pos.set(px, py, pz);
    this._scale.set(sx, sy, sz);
    this._quat.setFromRotationMatrix(this._basis);
    this._mat.compose(this._pos, this._quat, this._scale);
    return this._mat;
  }

  /** Compose world transform from lot-local yaw angle (in local U/V plane, 0 = +V, pi/2 = +U) and position. */
  private composeLocalYaw(
    fr: RideLotFrame,
    lu: number,
    ly: number,
    lv: number,
    dirU: number,
    dirV: number,
    sx: number,
    sy = sx,
    sz = sx
  ): THREE.Matrix4 {
    const len = Math.hypot(dirU, dirV) || 1;
    const fu = dirU / len;
    const fv = dirV / len;
    // Right-handed local basis: right = (fv, 0, -fu), up = (0, 1, 0), fwd = (fu, 0, fv)
    this.toWorld(fr, lu, ly, lv);
    const wx = this._wx, wy = this._wy, wz = this._wz;
    const [wRx, , wRz] = lotDirToWorld(fr, fv, 0, -fu);
    const [wFx, , wFz] = lotDirToWorld(fr, fu, 0, fv);
    return this.composeBasis(wRx, 0, wRz, 0, 1, 0, wFx, 0, wFz, wx, wy, wz, sx, sy, sz);
  }

  /** Allocation-free `lotLocalToWorld`: writes the world position into `_wx/_wy/_wz` (same math as ridePaths). */
  private toWorld(fr: RideLotFrame, u: number, y: number, v: number): void {
    this._wx = fr.cx + u * fr.Ux + v * fr.Vx;
    this._wy = fr.y0 + y;
    this._wz = fr.cz + u * fr.Uz + v * fr.Vz;
  }

  private rescan(state: WorldState): void {
    const sp: CachedSpaceport[] = [];
    const zo: CachedZoo[] = [];
    const wp: CachedWaterPark[] = [];
    const ad: CachedAirdock[] = [];
    const hs: CachedHospital[] = [];
    const ap: CachedAirport[] = [];
    const af: CachedAirfield[] = [];
    const ct: CachedControlTower[] = [];

    const tiles = state.tiles;
    const districtThemes = new Map<number, DistrictArchTheme>();
    for (let i = 0; i < state.districts.length; i++) {
      const d = state.districts[i];
      if (d.archTheme) districtThemes.set(d.id, d.archTheme);
    }

    for (let y = 0; y < MAP_SIZE; y++) {
      const row = tiles[y];
      for (let x = 0; x < MAP_SIZE; x++) {
        const t = row[x];
        if (!TRACKED_STRUCTURES.has(t.structure) || !isMultiTilePrimary(t)) continue;
        if (t.buildProgress < 100) {
          // Watched so a progress-only dirty mark rescans once the landmark is finished
          this.rescanGate.watch(x, y);
          continue;
        }

        const fr = resolveRideLotFrame(tiles, t, x, y);
        const operating = isRideOperating(t);
        const seed = hash01(x, y, 613);

        if (t.structure === 'spaceport') {
          const sc = Math.min(1.8, Math.min(fr.hu, fr.hv) / 0.5);
          const rSc = Math.min(1.4, sc);
          const lu = fr.hu * 0.48;
          const lv = 0.02;
          const padW = Math.min(0.36, fr.hu * 0.72);
          const deckY = 0.08;
          const tu = lu - padW * 0.34;
          const tv = lv - padW * 0.24;
          const towerH = 0.62 * rSc;
          const armY = 0.072 + towerH * 0.78;
          const armDu = lu - tu;
          const armDv = lv - tv;
          const armLen = Math.hypot(armDu, armDv);
          const baseArmAng = Math.atan2(armDv, armDu);
          const vabU0 = -fr.hu + 0.05;
          const vabU1 = -0.04 * sc;
          const vabV1 = -0.035;
          const mcU1 = Math.max(vabU0 + 0.14, vabU1 - 0.02);
          const mcV1 = Math.min(fr.hv - 0.24, 0.11 * Math.min(1.4, sc));
          const dishU = (vabU0 + 0.01 + mcU1) / 2;
          const dishV = (vabV1 + 0.004 + mcV1) / 2;
          sp.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
            sc,
            rSc,
            lu,
            lv,
            padW,
            deckY,
            tu,
            tv,
            armY,
            armLen,
            baseArmAng,
            dishU,
            dishV,
            dishY: 0.143,
          });
        } else if (t.structure === 'zoo') {
          zo.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
            sc: Math.min(fr.hu, fr.hv) / 2.0,
          });
        } else if (t.structure === 'water_park') {
          wp.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
            sc: Math.min(fr.hu, fr.hv) / 2.0,
          });
        } else if (t.structure === 'airdock') {
          const sc = Math.min(1.8, Math.min(fr.hu, fr.hv) / 0.5);
          const tSc = Math.min(1.4, sc);
          const atcU = fr.hu - Math.min(0.16, fr.hu * 0.28);
          const atcV = fr.hv - Math.min(0.16, fr.hv * 0.28);
          const mastU = -fr.hu + Math.min(0.16, fr.hu * 0.28);
          const mastV = fr.hv - Math.min(0.16, fr.hv * 0.28);
          const apronV0 = -0.16 * fr.hv + 0.055;
          ad.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
            tSc,
            atcU,
            atcV,
            radarY: 0.137 + 0.28 * tSc,
            atcStrobeU: atcU - 0.042 * tSc,
            atcStrobeV: atcV - 0.042 * tSc,
            atcStrobeY: 0.205 + 0.28 * tSc,
            mastU,
            mastV,
            mastStrobeY: 0.064 + 0.25 * tSc,
            sockU: -fr.hu + 0.11,
            sockV: apronV0 + 0.08,
            sockBaseY: 0.014,
          });
        } else if (t.structure === 'hospital') {
          const sz = getMultiTileSize(t);
          const civ = state.getCiv(t.ownerCivId);
          const era = tileStyleEra(t.structureEra || civ?.era || 1, x, y);
          const theme: DistrictArchTheme = (t.districtId != null ? districtThemes.get(t.districtId) : undefined) ?? 'auto_era';
          const anchor = resolveHospitalRoofAnchor(x, y, t, sz.w, sz.h, fr.hu, fr.hv, era, theme, tiles, effectiveDesignSeed(t));
          if (anchor) {
            hs.push({ tx: x, ty: y, frame: fr, operating, seed, anchor });
          }
        } else if (t.structure === 'regional_airport' || t.structure === 'international_airport') {
          const isIntl = t.structure === 'international_airport';
          const layout = isIntl ? INTL_AIRPORT_LAYOUT : REGIONAL_AIRPORT_LAYOUT;
          ap.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
            isIntl,
            atcU: layout.atcU,
            atcV: layout.atcV,
            radarY: layout.atcRadarY,
            sockU: layout.windsockU,
            sockV: layout.windsockV,
            sockY: layout.windsockY,
          });
        } else if (t.structure === 'airfield') {
          let afr = fr;
          if (afr.hu < afr.hv) {
            const rot = (afr.rot + 1) % 4;
            const V = [
              [0, 1],
              [1, 0],
              [0, -1],
              [-1, 0],
            ][rot];
            const U = [
              [1, 0],
              [0, -1],
              [-1, 0],
              [0, 1],
            ][rot];
            afr = {
              ...afr,
              rot,
              Ux: U[0],
              Uz: U[1],
              Vx: V[0],
              Vz: V[1],
              hu: fr.hv,
              hv: fr.hu,
            };
          }
          const uSc = Math.min(1, afr.hu / 2);
          const vSc = Math.min(1, afr.hv / 1);
          af.push({
            tx: x,
            ty: y,
            frame: afr,
            operating,
            seed,
            sockU: 1.55 * uSc,
            sockV: 0.55 * vSc,
            sockY: 0.008 + 0.145,
          });
        } else if (t.structure === 'control_tower') {
          ct.push({
            tx: x,
            ty: y,
            frame: fr,
            operating,
            seed,
          });
        }
      }
    }

    this.spaceports = sp;
    this.zoos = zo;
    this.waterParks = wp;
    this.airdocks = ad;
    this.hospitals = hs;
    this.airports = ap;
    this.airfields = af;
    this.controlTowers = ct;
  }

  /* ---------------------------------------------------------------------------------------- */
  /* 1. Spaceport Launch Cycle Update                                                         */
  /* ---------------------------------------------------------------------------------------- */

  private updateSpaceport(
    sp: CachedSpaceport,
    timeSec: number,
    nightFactor: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, operating, seed, rSc, lu, lv, padW, deckY, tu, tv, armY, armLen, baseArmAng } = sp;

    // 1. Resolve launch state (frozen silently on deck when unpowered/damaged/abandoned)
    const ls: SpaceportLaunchState = operating
      ? spaceportLaunchPhase(timeSec, seed)
      : {
          phase: 'standby',
          cycleTime: 0,
          rocketYOffset: 0,
          rocketScale: 1,
          downrangeOffset: 0,
          pitchRad: 0,
          erectRad: 0,
          tremble: 0,
          armRetract: 0,
          flameIntensity: 0,
          trenchSmoke: 0,
          cryoVapor: false,
          strobes: false,
          boosterSeparated: false,
          boosterSepSec: 0,
          boosterScale: 1,
          padSteam: 0,
        };

    // 2. Umbilical swing arm pivoting horizontally from (tu, armY, tv) by +78° toward open camera view
    //    Shortened to `armLen - 0.048 * rSc` so grapple clamp kisses rocket hull cleanly without spearing centerline!
    const armAng = baseArmAng + ls.armRetract * ((78 * Math.PI) / 180);
    const armDirU = Math.cos(armAng);
    const armDirV = Math.sin(armAng);
    const effArmLen = Math.max(0.05, armLen - 0.048 * rSc);
    this.composeLocalYaw(fr, tu, armY, tv, armDirU, armDirV, 1.0, 1.0, effArmLen);
    this.emitInstance(this.umbilicalArmPool, this._mat, '#ffffff', operating, 0);

    // 3. Mission Control tracking radar dish at pedestal top (dishU, 0.143, dishV), scaled 1.45× for readability
    let dishAzU: number;
    let dishAzV: number;
    if (!operating) {
      dishAzU = 1;
      dishAzV = 0.2;
    } else if (ls.phase === 'ascent' || ls.phase === 'ignition') {
      // Track the launching rocket across the sky
      dishAzU = lu + ls.downrangeOffset - sp.dishU;
      dishAzV = lv - sp.dishV;
    } else {
      const sweep = Math.sin(timeSec * 0.42 + seed * 6.28) * 1.15;
      dishAzU = Math.cos(sweep);
      dishAzV = Math.sin(sweep);
    }
    this.composeLocalYaw(fr, sp.dishU, sp.dishY, sp.dishV, dishAzU, dishAzV, 1.45);
    this.emitInstance(this.radarDishPool, this._mat, '#ffffff', operating, 0);

    // 4. Multi-stage orbital rocket core + twin SRB boosters + blazing engine flames
    const tremU = ls.tremble > 0 ? Math.sin(timeSec * 68.0 + seed * 19.0) * ls.tremble : 0;
    const tremV = ls.tremble > 0 ? Math.cos(timeSec * 57.0 + seed * 11.0) * ls.tremble : 0;
    const curU = lu + ls.downrangeOffset + tremU;
    const curY = deckY + ls.rocketYOffset;
    const curV = lv + tremV;
    const tiltRad = ls.pitchRad + ls.erectRad; // tilt nose toward +U in local U/Y plane
    const ct = Math.cos(tiltRad);
    const st = Math.sin(tiltRad);

    // Local rocket basis tilted around local V axis: right = (ct, -st, 0), up = (st, ct, 0), fwd = (0, 0, 1)
    const wR = lotDirToWorld(fr, ct, -st, 0);
    const wU = lotDirToWorld(fr, st, ct, 0);
    const wF = lotDirToWorld(fr, 0, 0, 1);

    if (ls.rocketScale > 0.01) {
      this.toWorld(fr, curU, curY, curV);
      const rx = this._wx, ry = this._wy, rz = this._wz;
      const rs = rSc * ls.rocketScale;
      this.composeBasis(wR[0], wR[1], wR[2], wU[0], wU[1], wU[2], wF[0], wF[1], wF[2], rx, ry, rz, rs);
      this.emitInstance(this.rocketCorePool, this._mat, '#ffffff', operating, 0);

      // Blazing main-engine exhaust flame cone clamped cleanly above `deckY - 0.015` during ignition/early liftoff!
      if (operating && ls.flameIntensity > 0.01) {
        const flicker = 0.86 + 0.28 * Math.sin(timeSec * 42.0 + seed * 13.0);
        const padProximity = curY < deckY + 0.25 ? 1 - clamp01((curY - deckY) / 0.25) : 0;
        const fScaleXZ = rSc * (0.85 + 0.35 * ls.flameIntensity) * (1.0 + 0.42 * padProximity);
        const rawScaleY = rSc * (0.95 + 1.15 * ls.flameIntensity) * flicker;
        const maxScaleY = Math.max(0.045, (curY - (deckY - 0.015)) / 0.32);
        const fScaleY = Math.min(rawScaleY, maxScaleY);
        this.composeBasis(
          wR[0], wR[1], wR[2],
          wU[0], wU[1], wU[2],
          wF[0], wF[1], wF[2],
          rx, ry, rz,
          fScaleXZ, fScaleY, fScaleXZ
        );
        this.emitInstance(this.rocketFlamePool, this._mat, '#ffffff', true, 0);
      }
    }

    // Twin side SRB boosters (attached until tLift = 5.5s, then peeling outward & tumbling!)
    if (ls.boosterScale > 0.01) {
      for (const side of [-1, 1] as const) {
        if (!ls.boosterSeparated) {
          // Snugly attached to core at local offset (side * 0.056, 0, 0.02) * rSc
          const offU = side * 0.056 * rSc * ls.rocketScale;
          const offV = 0.02 * rSc * ls.rocketScale;
          const bu = curU + offU * ct;
          const by = curY - offU * st;
          const bv = curV + offV;
          this.toWorld(fr, bu, by, bv);
          const bx = this._wx, bwy = this._wy, bz = this._wz;
          const bs = rSc * ls.boosterScale;
          this.composeBasis(wR[0], wR[1], wR[2], wU[0], wU[1], wU[2], wF[0], wF[1], wF[2], bx, bwy, bz, bs);
          this.emitInstance(this.rocketBoosterPool, this._mat, '#ffffff', operating, 0);

          if (operating && ls.flameIntensity > 0.01) {
            const flicker = 0.85 + 0.30 * Math.sin(timeSec * 48.0 + side * 2.1 + seed * 7.0);
            const padProximity = by < deckY + 0.25 ? 1 - clamp01((by - deckY) / 0.25) : 0;
            const srbXZ = rSc * 0.56 * ls.flameIntensity * (1.0 + 0.35 * padProximity);
            const rawSrbY = rSc * 0.72 * ls.flameIntensity * flicker;
            const maxSrbY = Math.max(0.04, (by - (deckY - 0.015)) / 0.32);
            this.composeBasis(
              wR[0], wR[1], wR[2],
              wU[0], wU[1], wU[2],
              wF[0], wF[1], wF[2],
              bx, bwy, bz,
              srbXZ,
              Math.min(rawSrbY, maxSrbY),
              srbXZ
            );
            this.emitInstance(this.rocketFlamePool, this._mat, '#ffffff', true, 0);
          }
        } else {
          // Separated SRB peeling outward & tumbling gently from exact separation attachment point (`tLift = 5.5 s`)
          const sepYOff = 0.14 * Math.pow(5.5, 2.25);
          const sepY0 = deckY + sepYOff;
          const over55 = Math.max(0, sepYOff - 2.5);
          const pitch55 = Math.min(0.42, over55 * 0.032);
          const sepU0 = lu + Math.pow(over55 * 0.18, 1.35) * 0.85;
          const offU55 = side * 0.056 * rSc;
          const startU = sepU0 + offU55 * Math.cos(pitch55);
          const startY = sepY0 - offU55 * Math.sin(pitch55);
          const sepT = ls.boosterSepSec;
          const bu = startU + side * (sepT * 0.34) + sepT * 0.12;
          const by = Math.max(deckY + 0.2, startY + sepT * 0.38 - 0.55 * sepT * sepT);
          const bv = lv + 0.02 * rSc + sepT * 0.06 * side;
          const tumble = pitch55 + side * sepT * 1.45;
          const ctb = Math.cos(tumble);
          const stb = Math.sin(tumble);
          const bR = lotDirToWorld(fr, ctb, -stb, 0);
          const bU = lotDirToWorld(fr, stb, ctb, 0);
          this.toWorld(fr, bu, by, bv);
          const bx = this._wx, bwy = this._wy, bz = this._wz;
          const bs = rSc * ls.boosterScale;
          this.composeBasis(bR[0], bR[1], bR[2], bU[0], bU[1], bU[2], wF[0], wF[1], wF[2], bx, bwy, bz, bs);
          this.emitInstance(this.rocketBoosterPool, this._mat, '#ffffff', operating, 0);

          // Separation flash sparks & puff burst right after separation (`0..0.85 s`)
          if (operating && sepT < 0.85) {
            const flash = 1 - sepT / 0.85;
            for (let k = 0; k < 4; k++) {
              const ang = k * 1.57 + side * 0.7 + sepT * 3.0;
              const spread = 0.04 + sepT * 0.22;
              this.glowBatch.add(
                bx + Math.cos(ang) * spread,
                bwy + 0.18 * rSc + Math.sin(ang) * spread * 0.6,
                bz + Math.sin(ang) * spread,
                0.045 * flash,
                0.045 * flash,
                0.95 * flash,
                PARTICLE_KIND.flame,
                k * 0.2,
                1.0,
                0.82,
                0.38
              );
            }
            if (emitter && nightFactor >= 0.15 && sepT < 0.45 && side === 1) {
              const sScale = flash * nightFactor;
              emitter.emitLight(bx, bwy + 0.16 * rSc, bz, 2.1 * sScale, 1.35 * sScale, 0.55 * sScale, 0.13 * flash);
            }
          }
        }
      }
    }

    if (!operating) return;

    // 5. Cryogenic LOX vapor gently venting off the interstage during standby / countdown (5 wisps!)
    if (ls.cryoVapor && ls.rocketScale > 0.85) {
      const ventY = deckY + 0.35 * rSc;
      for (let k = 0; k < 5; k++) {
        const life = fract(timeSec * 0.42 + seed * 5.1 + k / 5);
        const fade = Math.sin(life * Math.PI);
        const driftU = 0.032 + life * (0.10 + (k % 2) * 0.035);
        const driftY = ventY + life * (0.07 + (k % 3) * 0.022);
        const driftV = Math.sin(life * 4.2 + k * 1.4) * 0.036;
        this.toWorld(fr, lu + driftU, driftY, lv + driftV);
        const vx = this._wx, vy = this._wy, vz = this._wz;
        const sz = 0.022 + life * 0.056;
        this.smokeBatch.add(vx, vy, vz, sz, sz, fade * 0.35, PARTICLE_KIND.puff, k * 0.16, 0.92, 0.96, 1.0);
      }
    }

    // 6. Countdown & ignition pad perimeter flashing amber/red warning strobes
    if (ls.strobes && emitter) {
      const strobeBlink = Math.sin(timeSec * 12.0 + seed * 8.0) > 0;
      const halfPad = padW * 0.48;
      for (let c = 0; c < 4; c++) {
        const su = c === 0 || c === 3 ? -halfPad : halfPad;
        const sv = c < 2 ? -halfPad : halfPad;
        const onThis = (c % 2 === 0) === strobeBlink;
        if (!onThis) continue;
        this.toWorld(fr, lu + su, deckY + 0.015, lv + sv);
        const sx = this._wx, sy = this._wy, sz = this._wz;
        const gain = 1.4 + 1.1 * nightFactor;
        if (c % 2 === 0) {
          emitter.emitLight(sx, sy, sz, 2.5 * gain, 1.45 * gain, 0.2 * gain, 0.085);
        } else {
          emitter.emitLight(sx, sy, sz, 2.6 * gain, 0.25 * gain, 0.18 * gain, 0.085);
        }
      }
    }

    // 7. Ignition & early-liftoff balanced night launchpad glow + dense 11-puff/side billowing blast-trench plumes!
    if (ls.trenchSmoke > 0.02) {
      if (emitter && ls.flameIntensity > 0.1 && nightFactor >= 0.15) {
        this.toWorld(fr, lu, deckY + 0.04, lv);
        const fx = this._wx, fy = this._wy, fz = this._wz;
        const pulse = 0.88 + 0.14 * Math.sin(timeSec * 29.0 + seed * 5.0);
        const nScale = Math.min(1.0, ls.flameIntensity * pulse * nightFactor);
        emitter.emitLight(fx, fy, fz, 2.2 * nScale, 1.15 * nScale, 0.35 * nScale, 0.11 + 0.03 * ls.flameIntensity);
      }
      // Dense 11-puff/side multi-scale billowing exhaust clouds spreading out to `0.68`
      for (const dir of [-1, 1] as const) {
        for (let k = 0; k < 11; k++) {
          const life = fract(timeSec * 1.25 + seed * 3.7 + k / 11 + (dir > 0 ? 0.045 : 0));
          const fade = Math.sin(life * Math.PI) * ls.trenchSmoke;
          const spread = 0.03 + Math.pow(life, 0.88) * 0.65; // spreads out to 0.68!
          const curlY = deckY + 0.014 + Math.pow(life, 1.55) * 0.34 + (k % 3) * 0.018 * life;
          const jitterU = Math.sin(k * 2.3 + timeSec * 3.6 + dir) * (0.035 + 0.085 * life);
          this.toWorld(fr, lu + jitterU, curlY, lv + dir * spread);
          const px = this._wx, py = this._wy, pz = this._wz;
          const scaleVar = 0.78 + 0.44 * (((k * 5 + (dir > 0 ? 2 : 0)) % 5) / 4);
          const sz = (0.042 + life * 0.145) * scaleVar * rSc;
          // Warm orange-lit core near nozzles transitioning outward into dense billowing steam clouds
          const warm = clamp01(1 - life * 2.8);
          this.smokeBatch.add(
            px,
            py,
            pz,
            sz,
            sz,
            fade * 0.74,
            PARTICLE_KIND.puff,
            k * 0.09,
            0.94 + warm * 0.06,
            0.88 - warm * 0.30,
            0.85 - warm * 0.62
          );
          // Incandescent fiery orange core billow right at blast-trench mouth
          if (life < 0.28) {
            const coreFade = (1 - life / 0.28) * ls.trenchSmoke;
            const cSz = (0.036 + life * 0.068) * rSc;
            this.glowBatch.add(
              px,
              py,
              pz,
              cSz,
              cSz * 0.9,
              coreFade * 0.65,
              PARTICLE_KIND.flame,
              k * 0.12,
              1.0,
              0.56 - life * 0.9,
              0.16
            );
          }
        }
      }
    }

    // 8. Ascending rocket trailing smoke column puffs & balanced night engine glow
    if (ls.phase === 'ascent' && ls.rocketScale > 0.05) {
      if (emitter && nightFactor >= 0.15) {
        this.toWorld(fr, curU, curY, curV);
        const rx = this._wx, ry = this._wy, rz = this._wz;
        const nScale = Math.min(1.0, ls.flameIntensity * nightFactor);
        emitter.emitLight(rx, ry, rz, 2.2 * nScale, 1.15 * nScale, 0.35 * nScale, 0.11 + 0.03 * ls.flameIntensity);
      }
      for (let k = 0; k < 8; k++) {
        const lag = (k + fract(timeSec * 4.5 + seed)) / 8;
        const puffY = Math.max(deckY, curY - lag * Math.min(2.6, ls.rocketYOffset + 0.35));
        const puffU = curU - Math.sin(tiltRad) * lag * 0.9 + Math.sin(k * 1.9 + timeSec * 3.0) * 0.06 * lag;
        const puffV = lv + Math.cos(k * 2.7 + timeSec * 2.5) * 0.06 * lag;
        this.toWorld(fr, puffU, puffY, puffV);
        const px = this._wx, py = this._wy, pz = this._wz;
        const fade = (1 - lag) * ls.rocketScale;
        const sz = (0.045 + lag * 0.145) * rSc;
        const warm = clamp01(1 - lag * 3.0);
        this.smokeBatch.add(
          px,
          py,
          pz,
          sz,
          sz,
          fade * 0.62,
          PARTICLE_KIND.puff,
          k * 0.12,
          0.95 + warm * 0.05,
          0.92 - warm * 0.25,
          0.90 - warm * 0.55
        );
      }
    }

    // 9. Cooldown lingering pad steam settling
    if (ls.padSteam > 0.02) {
      for (let k = 0; k < 4; k++) {
        const life = fract(timeSec * 0.55 + seed * 4.1 + k * 0.25);
        const fade = Math.sin(life * Math.PI) * ls.padSteam;
        const ang = k * 1.57 + seed * 6.28;
        this.toWorld(
          fr,
          lu + Math.cos(ang) * (0.04 + life * 0.14),
          deckY + 0.01 + life * 0.16,
          lv + Math.sin(ang) * (0.04 + life * 0.14)
        );
        const px = this._wx, py = this._wy, pz = this._wz;
        const sz = 0.045 + life * 0.09;
        this.smokeBatch.add(px, py, pz, sz, sz, fade * 0.42, PARTICLE_KIND.puff, k * 0.2, 0.90, 0.93, 0.96);
      }
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* 2. Living Zoo Animals & Waterfall Mist Update                                            */
  /* ---------------------------------------------------------------------------------------- */

  private updateZoo(zoo: CachedZoo, timeSec: number): void {
    const { frame: fr, operating, seed, sc } = zoo;
    const tRun = operating ? timeSec : 0;

    // ---- BIOME 1 (NW SAVANNA): 3 Giraffes, 2 Elephants, 3 Zebras (y = 0.014) ----
    // 3 Giraffes: wander & periodically pause at watering hole edge to dip long neck & drink!
    for (let i = 0; i < 3; i++) {
      const loop = GIRAFFE_LOOPS[i];
      const cycle = fract(tRun * (0.026 + i * 0.004) + seed * 3.1 + i * 0.34);
      // Pause near waypoint index 2 (watering hole rim) during cycle in [0.46, 0.66] to bend neck and drink!
      let loopP = cycle;
      let neckDip = 0;
      if (operating && cycle >= 0.46 && cycle < 0.66) {
        loopP = 0.5; // right at waypoint 2 (watering hole rim)
        const drinkU = (cycle - 0.46) / 0.20;
        neckDip = Math.sin(drinkU * Math.PI) * 1.28;
      } else if (operating) {
        // Compress travel smoothly around the pause window
        loopP = cycle < 0.46 ? (cycle / 0.46) * 0.5 : 0.5 + ((cycle - 0.66) / 0.34) * 0.5;
        neckDip = Math.sin(tRun * 1.4 + i * 2.1) * 0.12 + 0.08;
      }
      sampleClosedLoop(loop, loopP, this._loopSample);
      const bob = operating && neckDip < 0.3 ? Math.abs(Math.sin(tRun * 4.2 + i)) * 0.004 : 0;
      // Face watering hole (-0.813, -0.893) while drinking
      let du = this._loopSample.du;
      let dv = this._loopSample.dv;
      if (operating && cycle >= 0.46 && cycle < 0.66) {
        du = -0.813 - this._loopSample.u;
        dv = -0.893 - this._loopSample.v;
      }
      this.composeLocalYaw(fr, this._loopSample.u * sc, 0.014 + bob * sc, this._loopSample.v * sc, du, dv, sc * 1.22);
      this.emitInstance(this.giraffePool, this._mat, '#ffffff', operating, neckDip);
    }

    // 2 Elephants: lumbering slowly along south/west savanna path with flapping ears & swaying trunk!
    for (let i = 0; i < 2; i++) {
      const p = fract(tRun * 0.016 + seed * 2.3 + i * 0.48);
      sampleClosedLoop(ELEPHANT_LOOP, p, this._loopSample);
      const stride = operating ? Math.sin(tRun * 2.6 + i * 2.4) : 0;
      const bob = operating ? Math.abs(stride) * 0.004 : 0;
      this.composeLocalYaw(
        fr,
        this._loopSample.u * sc,
        0.014 + bob * sc,
        this._loopSample.v * sc,
        this._loopSample.du,
        this._loopSample.dv,
        sc
      );
      this.emitInstance(this.elephantPool, this._mat, '#ffffff', operating, stride);
    }

    // 3 Zebras: briskly trotting & grazing in open central-west savanna meadow (1.3× scale!)
    for (let i = 0; i < 3; i++) {
      const p = fract(tRun * (0.044 + i * 0.003) + seed * 4.7 + i * 0.19);
      sampleClosedLoop(ZEBRA_LOOP, p, this._loopSample);
      // Slight lateral herd stagger kept well inside bounds
      const lat = (i - 1) * 0.032;
      const u = Math.max(-1.68, Math.min(-0.28, this._loopSample.u + this._loopSample.dv * lat));
      const v = Math.max(-1.68, Math.min(-0.40, this._loopSample.v - this._loopSample.du * lat));
      const stride = operating ? Math.sin(tRun * 7.8 + i * 1.9) : 0;
      const bob = operating ? Math.abs(stride) * 0.006 : 0;
      this.composeLocalYaw(fr, u * sc, 0.014 + bob * sc, v * sc, this._loopSample.du, this._loopSample.dv, sc * 1.3);
      this.emitInstance(this.zebraPool, this._mat, '#ffffff', operating, stride);
    }

    // ---- BIOME 2 (NE PRIDE ROCK CANYON): 2 Prowling Lions (1.35×) + 7-Puff Misty Waterfall Spray ----
    for (let i = 0; i < 2; i++) {
      const p = fract(tRun * (0.036 + i * 0.005) + seed * 5.9 + i * 0.5);
      sampleClosedLoop(LION_LOOPS[i], p, this._loopSample);
      const stride = operating ? Math.sin(tRun * 5.8 + i * 2.7) : 0;
      const bob = operating ? Math.abs(stride) * 0.004 : 0;
      this.composeLocalYaw(
        fr,
        this._loopSample.u * sc,
        0.014 + bob * sc,
        this._loopSample.v * sc,
        this._loopSample.du,
        this._loopSample.dv,
        sc * 1.35
      );
      this.emitInstance(this.lionPool, this._mat, '#ffffff', operating, stride);
    }

    // Canyon waterfall spray puffs bubbling at (1.19, 0.028, -0.773) — 7 staggered puffs (`0.036..0.088`, alpha `0.74`)
    if (operating) {
      for (let k = 0; k < 7; k++) {
        const life = fract(timeSec * 0.92 + seed * 6.3 + k / 7);
        const fade = Math.sin(life * Math.PI);
        const ang = k * 1.45 + seed * 4.0;
        this.toWorld(
          fr,
          (1.19 + Math.cos(ang) * (0.022 + life * 0.085)) * sc,
          (0.028 + life * 0.115) * sc,
          (-0.773 + Math.sin(ang) * (0.018 + life * 0.070)) * sc
        );
        const wx = this._wx, wy = this._wy, wz = this._wz;
        const sz = (0.036 + life * 0.052) * sc;
        this.smokeBatch.add(wx, wy, wz, sz, sz, fade * 0.74, PARTICLE_KIND.puff, k * 0.14, 0.88, 0.97, 1.0);
      }
    }

    // ---- BIOME 3 (SW GLACIER COVE): 5 Swimming / Porpoising Penguins (1.35×) + Trailing Wake & Breach Droplets ----
    for (let i = 0; i < 5; i++) {
      const isFig8 = i >= 3;
      const loop = isFig8 ? PENGUIN_EAST_FIG8 : PENGUIN_OUTER_LOOP;
      const speed = isFig8 ? 0.075 : 0.055;
      const p = fract(tRun * speed + seed * 7.1 + i * (isFig8 ? 0.5 : 0.333));
      sampleClosedLoop(loop, p, this._loopSample);
      // Periodic playful porpoising breach (`+0.055` arc!) out of turquoise water (`y = 0.026`)
      const breachCycle = fract(tRun * 0.42 + i * 0.23 + seed * 2.9);
      const porpoise = operating && breachCycle < 0.30 ? Math.sin((breachCycle / 0.30) * Math.PI) : 0;
      const py = 0.026 + porpoise * 0.055;
      const paddle = operating ? Math.sin(tRun * 9.5 + i * 1.6) * 0.72 : 0;

      // Pitch nose up on breach rise, down on dive re-entry
      const pitch = operating && breachCycle < 0.30 ? Math.cos((breachCycle / 0.30) * Math.PI) * 0.58 : 0;
      const cp = Math.cos(pitch);
      const sp = Math.sin(pitch);
      const fu = this._loopSample.du;
      const fv = this._loopSample.dv;
      const wR = lotDirToWorld(fr, fv, 0, -fu);
      const wU = lotDirToWorld(fr, -fu * sp, cp, -fv * sp);
      const wF = lotDirToWorld(fr, fu * cp, sp, fv * cp);
      this.toWorld(fr, this._loopSample.u * sc, py * sc, this._loopSample.v * sc);
      const wx = this._wx, wy = this._wy, wz = this._wz;
      this.composeBasis(wR[0], wR[1], wR[2], wU[0], wU[1], wU[2], wF[0], wF[1], wF[2], wx, wy, wz, sc * 1.35);
      this.emitInstance(this.penguinPool, this._mat, '#ffffff', operating, paddle);

      // Crisp trailing surface wake droplets + breach splash arcs as penguins swim & porpoise
      if (operating) {
        const wakePhase = fract(timeSec * 2.2 + i * 0.37 + seed * 3.1);
        const trailDist = 0.045 + wakePhase * 0.095;
        this.toWorld(
          fr,
          (this._loopSample.u - fu * trailDist) * sc,
          0.030 * sc,
          (this._loopSample.v - fv * trailDist) * sc
        );
        const tx = this._wx, tyW = this._wy, tz = this._wz;
        const wSz = (0.015 + wakePhase * 0.026) * sc;
        this.smokeBatch.add(tx, tyW, tz, wSz, wSz * 0.8, (1 - wakePhase) * 0.52, PARTICLE_KIND.spray, i * 0.13, 0.90, 0.98, 1.0);

        if (breachCycle < 0.36) {
          const splashFade = Math.sin((breachCycle / 0.36) * Math.PI);
          for (const sSide of [-1, 1] as const) {
            const spread = (0.016 + breachCycle * 0.055) * sSide;
            this.toWorld(
              fr,
              (this._loopSample.u + fv * spread) * sc,
              (0.032 + splashFade * 0.030) * sc,
              (this._loopSample.v - fu * spread) * sc
            );
            const sx = this._wx, sy = this._wy, sz = this._wz;
            const sSize = (0.019 + breachCycle * 0.044) * sc;
            this.smokeBatch.add(
              sx,
              sy,
              sz,
              sSize,
              sSize,
              splashFade * 0.64,
              PARTICLE_KIND.spray,
              i * 0.15 + (sSide > 0 ? 0.05 : 0),
              0.92,
              0.99,
              1.0
            );
          }
        }
      }
    }

    // ---- BIOME 4 (SE VICTORIAN AVIARY): 6 Flapping Tropical Macaws / Parrots (1.55× hugging dome cleanly!) ----
    const avCu = 0.993;
    const avCv = 0.713;
    for (let i = 0; i < 6; i++) {
      const orbitR = 0.50 + (i % 3) * 0.08; // 0.50 .. 0.66
      const baseAlt = 0.60 + ((i * 2 + 1) % 6) * 0.048; // 0.60 .. 0.84
      const dir = i % 2 === 0 ? 1 : -1;
      const ang = dir * (tRun * (0.72 + (i % 3) * 0.14)) + i * 1.047 + seed * 6.28;
      const pu = avCu + Math.cos(ang) * orbitR;
      const pv = avCv + Math.sin(ang) * orbitR;
      const py = baseAlt + (operating ? Math.sin(tRun * 2.1 + i * 1.4) * 0.042 : 0);

      // Flight tangent along orbit + graceful inward banking roll!
      const tu = -Math.sin(ang) * dir;
      const tv = Math.cos(ang) * dir;
      const bank = (operating ? 0.34 : 0) * dir;
      const cb = Math.cos(bank);
      const sb = Math.sin(bank);
      // Local right = (tv, 0, -tu), banked around forward (tu, 0, tv)
      const wF = lotDirToWorld(fr, tu, 0, tv);
      const wR = lotDirToWorld(fr, tv * cb, sb, -tu * cb);
      const wU = lotDirToWorld(fr, -tv * sb, cb, tu * sb);
      this.toWorld(fr, pu * sc, py * sc, pv * sc);
      const wx = this._wx, wy = this._wy, wz = this._wz;
      this.composeBasis(wR[0], wR[1], wR[2], wU[0], wU[1], wU[2], wF[0], wF[1], wF[2], wx, wy, wz, sc * 1.55);
      const flap = operating ? Math.sin(tRun * 14.5 + i * 1.85) : 0.15;
      this.emitInstance(this.parrotPool, this._mat, PARROT_HEX[i % PARROT_HEX.length], operating, flap);
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* 3. Water Park Living FX Update (Complementing ThemeParkRides3D)                          */
  /* ---------------------------------------------------------------------------------------- */

  private updateWaterPark(
    wp: CachedWaterPark,
    timeSec: number,
    nightFactor: number,
    emitter?: DynamicEmitter
  ): void {
    const { frame: fr, operating, seed, sc } = wp;
    if (!operating) return;

    const wpSpec = getWaterParkSpec(1);

    // 1. 3 Organic Curved Wave-Pool Surf Crests sweeping v = 0.34 -> 1.40 across u in [-1.48, 1.48]
    for (let i = 0; i < 3; i++) {
      const p = fract(timeSec * 0.21 + seed * 3.1 + i / 3);
      const vPos = 0.34 + p * (1.40 - 0.34);
      const swell = Math.sin(p * Math.PI);
      const sy = sc * (0.28 + 0.92 * swell);
      const sz = sc * (0.55 + 0.55 * swell);
      this.composeLocalYaw(fr, 0, 0.027 * sc, vPos * sc, 0, 1, sc, sy, sz);
      this.emitInstance(this.waveCrestPool, this._mat, '#ffffff', true, 0);

      // 7 varied-size surf foam patches breaking along the scalloped zero-entry beach curve (p > 0.78)
      if (p > 0.78) {
        const surfU = (p - 0.78) / 0.22;
        const surfFade = Math.sin(surfU * Math.PI);
        for (let f = 0; f < 7; f++) {
          const frac = (f + 0.5) / 7;
          const arch = Math.sin(frac * Math.PI);
          const bowV = arch * 0.15 + Math.sin(frac * Math.PI * 3) * 0.025;
          const fu = (-1.34 + frac * 2.68 + Math.sin(timeSec * 1.6 + f * 1.7 + i) * 0.08) * sc;
          const fv = (1.30 + bowV + surfU * 0.07) * sc;
          this.toWorld(fr, fu, (0.025 + surfU * 0.015) * sc, fv);
          const sx = this._wx, syW = this._wy, szW = this._wz;
          const sizeVar = 0.78 + 0.44 * (((f * 3 + i) % 4) / 3);
          const pSz = (0.036 + surfU * 0.050) * sizeVar * sc;
          this.smokeBatch.add(sx, syW, szW, pSz, pSz * 0.62, surfFade * 0.52, PARTICLE_KIND.spray, f * 0.14, 0.88, 0.96, 1.0);
          this.activeWaterParkParticles++;
        }
      }
    }

    // 2. Emerging 1.22× twin-tone neon rafts shooting out of enclosed Slide 1 & Slide 3 + bow wake & 7-droplet splashdowns!
    const enclosedSlides: ReadonlyArray<{
      slideIdx: number;
      targetU: number;
      targetV: number;
      phaseOff: number;
      colorIdx: number;
    }> = [
      // Slide 1 exits at `sampleSlide(0, 1.0)` (~(-1.15, 0.072, 0.735)) into west Wave Pool
      { slideIdx: 0, targetU: -1.04, targetV: 1.14, phaseOff: 0.12, colorIdx: 0 },
      // Slide 3 exits at `sampleSlide(2, 1.0)` (~(0.71, 0.075, 0.39)) into east Wave Pool
      { slideIdx: 2, targetU: 0.58, targetV: 0.92, phaseOff: 0.61, colorIdx: 1 },
    ];

    for (let s = 0; s < enclosedSlides.length; s++) {
      const cfg = enclosedSlides[s];
      const exitSample = wpSpec.sampleSlide(cfg.slideIdx, 1.0);
      const exU = exitSample.pos[0];
      const exY = exitSample.pos[1];
      const exV = exitSample.pos[2];
      const cyc = fract(timeSec * 0.24 + seed * 4.7 + cfg.phaseOff);

      // Expanded emerge + glide window during cyc in [0, 0.62]
      if (cyc < 0.62) {
        const u = cyc / 0.62; // 0..1
        // Smooth deceleration glide across pool surface
        const easeOut = 1 - (1 - u) * (1 - u);
        const ru = exU + (cfg.targetU - exU) * easeOut;
        const rv = exV + (cfg.targetV - exV) * easeOut;
        // Plunge from tube mouth height onto wave pool surface `y = 0.025` in first 18%
        const dropFrac = clamp01(u / 0.18);
        const ry = exY * (1 - dropFrac * dropFrac) + 0.025 * (dropFrac * dropFrac) + Math.sin(timeSec * 3.5 + s) * 0.004 * dropFrac;
        const scaleFade = u < 0.06 ? u / 0.06 : u > 0.84 ? (1 - u) / 0.16 : 1;
        this.composeLocalYaw(fr, ru * sc, ry * sc, rv * sc, cfg.targetU - exU, cfg.targetV - exV, sc * 1.22 * scaleFade);
        const colorHex = RAFT_HEX[(cfg.colorIdx + Math.floor(timeSec * 0.24 + cfg.phaseOff)) % RAFT_HEX.length];
        this.emitInstance(this.waterRaftPool, this._mat, colorHex, true, 0);

        // Bow spray wake curling off the front flanks as raft glides across pool
        if (u >= 0.18 && u < 0.88) {
          const dirU = cfg.targetU - exU;
          const dirV = cfg.targetV - exV;
          const dirLen = Math.hypot(dirU, dirV) || 1;
          const fuN = dirU / dirLen;
          const fvN = dirV / dirLen;
          const wakeFade = (1 - (u - 0.18) / 0.70) * 0.64;
          for (const wSide of [-1, 1] as const) {
            const wu = ru + fuN * 0.062 + fvN * wSide * 0.056;
            const wv = rv + fvN * 0.062 - fuN * wSide * 0.056;
            this.toWorld(fr, wu * sc, 0.032 * sc, wv * sc);
            const wx = this._wx, wy = this._wy, wz = this._wz;
            const wSz = (0.024 + (1 - u) * 0.018) * sc;
            this.smokeBatch.add(wx, wy, wz, wSz, wSz * 0.82, wakeFade, PARTICLE_KIND.spray, wSide > 0 ? 0.3 : 0.7, 0.92, 0.99, 1.0);
            this.activeWaterParkParticles++;
          }
        }

        // Frothy 7-droplet splashdown burst rising to `0.17` right as raft hits water (`u in [0.12, 0.44]`)
        if (u >= 0.12 && u < 0.44) {
          const spT = (u - 0.12) / 0.32;
          const spFade = Math.sin(spT * Math.PI);
          for (let k = 0; k < 7; k++) {
            const ang = (k / 7) * Math.PI * 2 + s * 1.1;
            const spread = 0.035 + spT * 0.16;
            this.toWorld(
              fr,
              (ru + Math.cos(ang) * spread) * sc,
              (0.03 + Math.sin(spT * Math.PI) * 0.14 + (k % 2) * 0.018) * sc,
              (rv + Math.sin(ang) * spread) * sc
            );
            const sx = this._wx, sy = this._wy, sz = this._wz;
            const pSz = (0.026 + spT * 0.042) * sc;
            this.smokeBatch.add(sx, sy, sz, pSz, pSz, spFade * 0.78, PARTICLE_KIND.spray, k * 0.14, 0.90, 0.98, 1.0);
            this.activeWaterParkParticles++;
          }
        }
      }
    }

    // Periodic 7-droplet frothy splashdown bursts rising to `0.17` at Slide 2's open flume exit `(0.14, 0.03, 0.67)`
    const s2Frac = (timeSec * 0.28 + 1 * 0.37 + seed * 0.94) % 1.35;
    if (s2Frac >= 0.96 && s2Frac < 1.24) {
      const spT = (s2Frac - 0.96) / 0.28;
      const spFade = Math.sin(spT * Math.PI);
      for (let k = 0; k < 7; k++) {
        const ang = (k / 7) * Math.PI * 2 + 0.5;
        const spread = 0.035 + spT * 0.15;
        this.toWorld(
          fr,
          (0.14 + Math.cos(ang) * spread) * sc,
          (0.03 + Math.sin(spT * Math.PI) * 0.14 + (k % 2) * 0.015) * sc,
          (0.67 + Math.sin(ang) * spread) * sc
        );
        const sx = this._wx, sy = this._wy, sz = this._wz;
        const pSz = (0.026 + spT * 0.040) * sc;
        this.smokeBatch.add(sx, sy, sz, pSz, pSz, spFade * 0.76, PARTICLE_KIND.spray, k * 0.14, 0.90, 0.98, 1.0);
        this.activeWaterParkParticles++;
      }
    }

    // 3. Volcano Waterfall Mist: cascade ledges (`y = 0.18..0.34, v = -0.44..-0.28`) + flanking cedar footbridge (`|u| = 0.24..0.34`)
    for (let k = 0; k < 4; k++) {
      const life = fract(timeSec * 0.88 + seed * 5.5 + k * 0.25);
      const fade = Math.sin(life * Math.PI);
      const mu = ((k - 1.5) * 0.085 + Math.sin(timeSec * 1.9 + k * 1.7) * 0.028) * sc;
      const myL = (0.18 + (k % 2) * 0.07 + life * 0.09) * sc;
      const mvL = (-0.44 + (k % 2) * 0.06 + life * 0.10) * sc;
      this.toWorld(fr, mu, myL, mvL);
      const mx = this._wx, my = this._wy, mz = this._wz;
      const sz = (0.036 + life * 0.058) * sc;
      this.smokeBatch.add(mx, my, mz, sz, sz, fade * 0.56, PARTICLE_KIND.puff, k * 0.17, 0.88, 0.97, 1.0);
      this.activeWaterParkParticles++;
    }
    for (const side of [-1, 1] as const) {
      for (let k = 0; k < 2; k++) {
        const life = fract(timeSec * 0.82 + seed * 4.3 + k * 0.5 + (side > 0 ? 0.25 : 0));
        const fade = Math.sin(life * Math.PI);
        const mu = side * (0.24 + life * 0.10) * sc;
        const myL = (0.04 + life * 0.10) * sc;
        const mvL = (-0.16 + Math.sin(timeSec * 1.6 + k + side) * 0.03) * sc;
        this.toWorld(fr, mu, myL, mvL);
        const mx = this._wx, my = this._wy, mz = this._wz;
        const sz = (0.034 + life * 0.056) * sc;
        this.smokeBatch.add(mx, my, mz, sz, sz, fade * 0.54, PARTICLE_KIND.puff, (k + (side > 0 ? 2 : 0)) * 0.15, 0.88, 0.97, 1.0);
        this.activeWaterParkParticles++;
      }
    }

    // 4. Summit Tiki Brazier: 6 multi-layered flickering orange/gold/red flame tongues (`sz = 0.055..0.025`) + soft 0.065 glow
    for (let k = 0; k < 6; k++) {
      const life = fract(timeSec * (1.45 + (k % 3) * 0.28) + seed * 7.3 + k / 6);
      const fade = (1 - life) * (0.68 + 0.32 * Math.sin(timeSec * 14.0 + k * 2.1));
      const wobbleU = Math.sin(timeSec * 6.5 + k * 2.1 + life * 4.0) * (0.018 + 0.012 * life);
      const wobbleV = Math.cos(timeSec * 5.8 + k * 1.7 + life * 3.5) * (0.018 + 0.012 * life);
      this.toWorld(
        fr,
        wobbleU * sc,
        (1.542 + 0.018 + life * (0.12 + (k % 3) * 0.035)) * sc,
        (-0.78 + wobbleV) * sc
      );
      const fx = this._wx, fy = this._wy, fz = this._wz;
      const baseSz = k < 2 ? 0.055 : k < 4 ? 0.042 : 0.032;
      const sz = Math.max(0.025, baseSz * (1 - life * 0.45)) * sc;
      const cr = 1.0;
      const cg = k < 2 ? 0.76 - life * 0.28 : k < 4 ? 0.50 - life * 0.22 : 0.28 - life * 0.14;
      const cb = k < 2 ? 0.20 : 0.08;
      this.glowBatch.add(
        fx,
        fy,
        fz,
        sz,
        sz * 1.42,
        fade * (0.76 + 0.24 * nightFactor),
        PARTICLE_KIND.flame,
        k * 0.15,
        cr,
        cg,
        cb
      );
      this.activeWaterParkParticles++;
    }
    if (emitter && nightFactor > 0.15) {
      const flicker = 0.82 + 0.22 * Math.sin(timeSec * 13.0 + seed * 9.0);
      this.toWorld(fr, 0, 1.59 * sc, -0.78 * sc);
      const bx = this._wx, by = this._wy, bz = this._wz;
      emitter.emitLight(bx, by, bz, 2.2 * flicker * nightFactor, 1.05 * flicker * nightFactor, 0.22 * flicker * nightFactor, 0.065);
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* 4. Airdock & Hospital Radars, Windsocks & Aviation/Helipad Beacons                       */
  /* ---------------------------------------------------------------------------------------- */

  private emitWindsockAt(
    fr: RideLotFrame,
    su: number,
    tipY: number,
    sv: number,
    baseY: number,
    hasStaticPole: boolean,
    operating: boolean,
    timeSec: number,
    seed: number
  ): void {
    if (!hasStaticPole) {
      this.composeLocalYaw(fr, su, baseY, sv, 0, 1, 1.0);
      this.emitInstance(this.windsockPolePool, this._mat, '#ffffff', operating, 0);
    }
    // Orient windsock downwind toward world-XZ SMOKE_DRIFT (0.878, 0.479) + +/-0.22 rad gust sway
    const wind = getWindUniform().value;
    const baseWorldAng = Math.atan2(0.479, 0.878);
    const sway =
      Math.sin(timeSec * (0.65 + wind * 0.5) + seed * 6.28) * 0.16 +
      Math.sin(timeSec * (1.9 + wind * 1.4) + seed * 11.0) * 0.06;
    const worldAng = baseWorldAng + Math.max(-0.22, Math.min(0.22, sway));
    const gust = clamp01((0.35 + wind * 0.85) * (0.55 + 0.45 * Math.sin(timeSec * (1.35 + wind * 1.4) + seed * 4.5)));
    this.toWorld(fr, su, tipY, sv);
    const ca = Math.cos(worldAng);
    const sa = Math.sin(worldAng);
    this.composeBasis(sa, 0, -ca, 0, 1, 0, ca, 0, sa, this._wx, this._wy, this._wz, 1.0);
    this.emitInstance(this.windsockPool, this._mat, '#ffffff', operating, gust);
  }

  private updateAirdock(ad: CachedAirdock, timeSec: number, nightFactor: number, emitter?: DynamicEmitter): void {
    const { frame: fr, operating, seed } = ad;

    // 1. Rotating white/orange ASR surveillance radar atop ATC tower roof
    const spinAng = operating ? timeSec * 1.85 + seed * 6.28 : seed * 6.28;
    this.composeLocalYaw(fr, ad.atcU, ad.radarY, ad.atcV, Math.cos(spinAng), Math.sin(spinAng), 1.0);
    this.emitInstance(this.atcRadarPool, this._mat, '#ffffff', operating, 0);

    // 2. Grounded 1.5× windsock pole + fluttering orange/white windsock at apron edge
    this.emitWindsockAt(fr, ad.sockU, ad.sockBaseY + 0.128, ad.sockV, ad.sockBaseY, false, operating, timeSec, seed);

    // 3. Pulsing red/white aviation strobes at offset ATC mast & mooring mast with steady obstruction glow floor!
    if (operating && emitter) {
      const pulse = fract(timeSec * 0.85 + seed);
      const gain = 1.15 + 1.25 * nightFactor;
      this.toWorld(fr, ad.atcStrobeU, ad.atcStrobeY, ad.atcStrobeV);
      const ax = this._wx, ay = this._wy, az = this._wz;
      if (pulse < 0.22) {
        // Sharp white aviation flash on offset ATC mast
        emitter.emitLight(ax, ay, az, 2.4 * gain, 2.4 * gain, 2.6 * gain, 0.085 + 0.03 * nightFactor);
      } else if (pulse < 0.58) {
        // Red obstruction glow on offset ATC mast
        emitter.emitLight(ax, ay, az, 2.6 * gain, 0.26 * gain, 0.20 * gain, 0.072 + 0.025 * nightFactor);
      } else {
        // Steady low-intensity red obstruction glow between flash pulses
        emitter.emitLight(ax, ay, az, 2.6 * gain * 0.45, 0.26 * gain * 0.45, 0.20 * gain * 0.45, 0.048);
      }
      // Alternating mooring mast red/white beacon with steady obstruction floor
      const mastPulse = fract(timeSec * 0.85 + seed + 0.5);
      this.toWorld(fr, ad.mastU, ad.mastStrobeY, ad.mastV);
      const mx = this._wx, my = this._wy, mz = this._wz;
      if (mastPulse < 0.25) {
        emitter.emitLight(mx, my, mz, 2.4 * gain, 2.35 * gain, 2.5 * gain, 0.08 + 0.025 * nightFactor);
      } else if (mastPulse < 0.62) {
        emitter.emitLight(mx, my, mz, 2.6 * gain, 0.28 * gain, 0.20 * gain, 0.068 + 0.022 * nightFactor);
      } else {
        emitter.emitLight(mx, my, mz, 2.6 * gain * 0.45, 0.28 * gain * 0.45, 0.20 * gain * 0.45, 0.048);
      }
    }
  }

  private updateAirport(ap: CachedAirport, timeSec: number, nightFactor: number, emitter?: DynamicEmitter): void {
    const { frame: fr, operating, seed, isIntl } = ap;

    // 1. Rotating white/orange ASR surveillance radar atop airport ATC tower (`lm-atc-radars`)
    const spinAng = operating ? timeSec * (isIntl ? 2.1 : 1.75) + seed * 6.28 : seed * 6.28;
    this.composeLocalYaw(fr, ap.atcU, ap.radarY, ap.atcV, Math.cos(spinAng), Math.sin(spinAng), isIntl ? 1.35 : 1.05);
    this.emitInstance(this.atcRadarPool, this._mat, '#ffffff', operating, 0);

    // 2. Wind-fluttering orange/white airfield windsock (`lm-windsocks`) aligned to `tourismLayout.ts`
    this.emitWindsockAt(
      fr,
      ap.sockU,
      ap.sockY,
      ap.sockV,
      Math.max(0.012, ap.sockY - 0.128),
      true,
      operating,
      timeSec,
      seed
    );

    // 3. Pulsing aviation strobe beacon atop ATC tower when operating
    if (operating && emitter) {
      const pulse = fract(timeSec * 0.85 + seed);
      const gain = 1.15 + 1.25 * nightFactor;
      this.toWorld(fr, ap.atcU, ap.radarY + (isIntl ? 0.085 : 0.068), ap.atcV);
      const ax = this._wx, ay = this._wy, az = this._wz;
      if (pulse < 0.22) {
        emitter.emitLight(ax, ay, az, 2.4 * gain, 2.4 * gain, 2.6 * gain, 0.082 + 0.028 * nightFactor);
      } else if (pulse < 0.58) {
        emitter.emitLight(ax, ay, az, 2.6 * gain, 0.26 * gain, 0.20 * gain, 0.068 + 0.024 * nightFactor);
      } else {
        emitter.emitLight(ax, ay, az, 2.6 * gain * 0.45, 0.26 * gain * 0.45, 0.20 * gain * 0.45, 0.046);
      }
    }
  }

  private updateHospital(hs: CachedHospital, timeSec: number, nightFactor: number, emitter?: DynamicEmitter): void {
    const { frame: fr, operating, seed, anchor } = hs;

    // 1. Animated wind-swaying 1.5× striped orange/white windsock on guaranteed grounded mast across all LODs
    this.emitWindsockAt(
      fr,
      anchor.windsock[0],
      anchor.windsock[1],
      anchor.windsock[2],
      anchor.windsockBaseY,
      anchor.hasStaticPole,
      operating,
      timeSec,
      seed
    );

    // 2. Spinning rooftop comms/weather radar dish on tower corner (scaled 1.05× with dark feed-rim contrast ring)
    const spinAng = operating ? timeSec * 1.15 + seed * 6.28 : seed * 6.28;
    this.composeLocalYaw(fr, anchor.radar[0], anchor.radar[1], anchor.radar[2], Math.cos(spinAng), Math.sin(spinAng), 1.05);
    this.emitInstance(this.radarDishPool, this._mat, '#ffffff', operating, 0);

    // 3. Crisp 8-point circular ICAO emerald perimeter ring (offset 22.5° clear of static beacons) + 2 amber/red approach beacons
    if (operating && nightFactor > 0.15 && emitter) {
      const [hU, hY, hV] = anchor.helipad;
      const ringR = anchor.helipadR * 0.90;
      const gain = nightFactor * 1.35;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + Math.PI / 8; // 22.5° offset clears static beacons at 45° & 225°
        this.toWorld(fr, hU + Math.cos(a) * ringR, hY + 0.014, hV + Math.sin(a) * ringR);
        const bx = this._wx, by = this._wy, bz = this._wz;
        const wave = 0.78 + 0.22 * (0.5 + 0.5 * Math.sin(timeSec * 3.4 - i * 0.785 + seed * 6.28));
        emitter.emitLight(bx, by, bz, 0.22 * gain * wave, 2.35 * gain * wave, 0.72 * gain * wave, 0.058);
      }
      // 2 high-contrast amber/red approach beacons on opposing diagonal (135° & 315°, floor 0.55)
      for (let j = 0; j < 2; j++) {
        const a = (j === 0 ? 0.75 : 1.75) * Math.PI;
        this.toWorld(
          fr,
          hU + Math.cos(a) * (anchor.helipadR * 0.94),
          hY + 0.018,
          hV + Math.sin(a) * (anchor.helipadR * 0.94)
        );
        const ax = this._wx, ay = this._wy, az = this._wz;
        const blink = 0.55 + 0.45 * (0.5 + 0.5 * Math.sin(timeSec * 5.2 + seed * 9.0 + j * Math.PI));
        emitter.emitLight(ax, ay, az, 2.5 * gain * blink, 1.15 * gain * blink, 0.18 * gain * blink, 0.056);
      }
    }
  }

  /* ---------------------------------------------------------------------------------------- */
  /* Frame Update & Dispose                                                                   */
  /* ---------------------------------------------------------------------------------------- */

  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter?: DynamicEmitter,
    farLod = false,
    deferRebuild = false,
    budget?: RescanFrameBudget | null
  ): void {
    if (this.disposed) return;
    void dt;

    const safeTime = Number.isFinite(timeSec) ? timeSec : 0;

    if (this.rescanGate.check(state, safeTime, deferRebuild, budget)) {
      this.rescan(state);
    } else {
      // Keep live operating/power state synced immediately on cached lots
      const tiles = state.tiles;
      for (let i = 0; i < this.spaceports.length; i++) {
        const e = this.spaceports[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.zoos.length; i++) {
        const e = this.zoos[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.waterParks.length; i++) {
        const e = this.waterParks[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.airdocks.length; i++) {
        const e = this.airdocks[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.hospitals.length; i++) {
        const e = this.hospitals[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.airports.length; i++) {
        const e = this.airports[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.airfields.length; i++) {
        const e = this.airfields[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
      for (let i = 0; i < this.controlTowers.length; i++) {
        const e = this.controlTowers[i];
        e.operating = isRideOperating(tiles[e.ty][e.tx]);
      }
    }

    const totalCached =
      this.spaceports.length +
      this.zoos.length +
      this.waterParks.length +
      this.airdocks.length +
      this.hospitals.length +
      this.airports.length +
      this.airfields.length +
      this.controlTowers.length;

    // Zero-cost idle / culled fast path (0 draw calls, 0 visible meshes!)
    if (cullR <= 0 || totalCached === 0) {
      this.hideAll();
      return;
    }

    for (let i = 0; i < this.allPools.length; i++) {
      this.allPools[i].count = 0;
    }
    this.smokeBatch.begin();
    this.glowBatch.begin();
    this.activeSpaceports = 0;
    this.activeWaterParkParticles = 0;

    const tiles = state.tiles;
    const cull2 = (cullR + 5) * (cullR + 5);
    // Small detail (zoo animals, water-park rafts/spray, radars, windsocks) is 1-2 px when zoomed out: capped
    // radius, and at far LOD zoo animals and water-park detail are skipped. Spaceport launches keep full range.
    const smallR = smallDetailRadius(cullR, farLod) + 5;
    const smallCull2 = Math.min(cull2, smallR * smallR);

    for (let i = 0; i < this.spaceports.length; i++) {
      const sp = this.spaceports[i];
      if ((sp.frame.cx - targetX) ** 2 + (sp.frame.cz - targetZ) ** 2 > cull2) continue;
      const t = tiles[sp.ty]?.[sp.tx];
      if (t) sp.operating = isRideOperating(t);
      this.activeSpaceports++;
      this.updateSpaceport(sp, safeTime, nightFactor, emitter);
    }

    for (let i = 0; i < this.zoos.length && !farLod; i++) {
      const z = this.zoos[i];
      if ((z.frame.cx - targetX) ** 2 + (z.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[z.ty]?.[z.tx];
      if (t) z.operating = isRideOperating(t);
      this.updateZoo(z, safeTime);
    }

    for (let i = 0; i < this.waterParks.length && !farLod; i++) {
      const wp = this.waterParks[i];
      if ((wp.frame.cx - targetX) ** 2 + (wp.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[wp.ty]?.[wp.tx];
      if (t) wp.operating = isRideOperating(t);
      this.updateWaterPark(wp, safeTime, nightFactor, emitter);
    }

    for (let i = 0; i < this.airdocks.length; i++) {
      const ad = this.airdocks[i];
      if ((ad.frame.cx - targetX) ** 2 + (ad.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[ad.ty]?.[ad.tx];
      if (t) ad.operating = isRideOperating(t);
      this.updateAirdock(ad, safeTime, nightFactor, emitter);
    }

    for (let i = 0; i < this.hospitals.length; i++) {
      const hs = this.hospitals[i];
      if ((hs.frame.cx - targetX) ** 2 + (hs.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[hs.ty]?.[hs.tx];
      if (t) hs.operating = isRideOperating(t);
      this.updateHospital(hs, safeTime, nightFactor, emitter);
    }

    for (let i = 0; i < this.airports.length; i++) {
      const ap = this.airports[i];
      if ((ap.frame.cx - targetX) ** 2 + (ap.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[ap.ty]?.[ap.tx];
      if (t) ap.operating = isRideOperating(t);
      this.updateAirport(ap, safeTime, nightFactor, emitter);
    }

    for (let i = 0; i < this.airfields.length && !farLod; i++) {
      const af = this.airfields[i];
      if ((af.frame.cx - targetX) ** 2 + (af.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[af.ty]?.[af.tx];
      if (t) af.operating = isRideOperating(t);
      this.emitWindsockAt(af.frame, af.sockU, af.sockY, af.sockV, 0.008, true, af.operating, safeTime, af.seed);
    }

    for (let i = 0; i < this.controlTowers.length; i++) {
      const ct = this.controlTowers[i];
      if ((ct.frame.cx - targetX) ** 2 + (ct.frame.cz - targetZ) ** 2 > smallCull2) continue;
      const t = tiles[ct.ty]?.[ct.tx];
      if (t) ct.operating = isRideOperating(t);
      const spinAng = ct.operating ? safeTime * 1.9 + ct.seed * 6.28 : ct.seed * 6.28;
      this.composeLocalYaw(ct.frame, -0.05, 0.693, -0.16, Math.cos(spinAng), Math.sin(spinAng), 0.78);
      this.emitInstance(this.atcRadarPool, this._mat, '#ffffff', ct.operating, 0);
    }

    for (let i = 0; i < this.allPools.length; i++) {
      this.commitPool(this.allPools[i]);
    }
    this.smokeBatch.commit();
    this.glowBatch.commit();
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
    this.smokeBatch.dispose();
    this.glowBatch.dispose();
    this.mat.dispose();
    this.depthMat.dispose();
    this.waveMat.dispose();
    this.spaceports.length = 0;
    this.zoos.length = 0;
    this.waterParks.length = 0;
    this.airdocks.length = 0;
    this.hospitals.length = 0;
    this.airports.length = 0;
    this.airfields.length = 0;
    this.controlTowers.length = 0;
    this.rescanGate.invalidate();
    this.activeSpaceports = 0;
    this.activeWaterParkParticles = 0;
    this.group.removeFromParent();
    this.group.clear();
  }
}
