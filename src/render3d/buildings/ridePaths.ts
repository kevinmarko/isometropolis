/**
 * Shared parametric 3D paths, frames, and ride specifications for Theme Park attractions
 * (`ferris_wheel`, `roller_coaster`, `theme_plaza`, and NY-NY Big Apple Coaster).
 *
 * Pure zero-Three math shared identically by the static chunk builders (`parksAndAttractions.ts`)
 * and the real-time dynamic animator (`dynamic/themeParkRides.ts`), plus unit tests, so
 * tracks, wheels, carousels, and animated cars never drift apart across rotations or scales.
 */
import type {
  CustomCoasterArchetype,
  CustomCoasterDesign,
  CustomCoasterLightingMode,
  CustomCoasterPresetId,
  StructureType,
  Tile,
} from '../../types.ts';
import { getMultiTileSize } from '../../sim/constants.ts';
import { resolveBuildingPlacementRot, usesAutoAlignmentRot } from '../../sim/stationAlignment.ts';
import { isAbandonedLook } from '../../sim/vacancy.ts';
import { decodeMiniParkGrid, traceMiniCoaster } from '../../sim/themeParkMinigame.ts';
import { tileBaseY } from '../coords3d.ts';
import { frontRot } from './kit.ts';
import { rgb, type RGB, type V3 } from '../geoKit.ts';

function v3Sub(a: V3, b: V3): V3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function v3Scale(a: V3, s: number): V3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function v3Dot(a: V3, b: V3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function v3Cross(a: V3, b: V3): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
function v3Len(a: V3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function v3Norm(a: V3): V3 {
  const l = v3Len(a);
  return l > 1e-7 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

/** Lot world transform matching `buildings3d.ts` `Frame` exactly. */
export interface RideLotFrame {
  cx: number;
  cz: number;
  y0: number;
  rot: number;
  Ux: number;
  Uz: number;
  Vx: number;
  Vz: number;
  hu: number;
  hv: number;
}

/**
 * Resolves exact local-to-world frame (`U, V, Y`, center, and half extents `hu, hv`) for a primary
 * multi-tile or single-tile lot, matching `buildBuildingsChunk` in `buildings3d.ts`.
 */
export function resolveRideLotFrame(tiles: Tile[][], t: Tile, ox: number, oy: number): RideLotFrame {
  const sz = getMultiTileSize(t);
  const rotRaw =
    t.buildingRot !== undefined
      ? t.buildingRot
      : usesAutoAlignmentRot(t.structure)
        ? resolveBuildingPlacementRot(tiles, t.structure, ox, oy, sz.w, sz.h, null)
        : frontRot(tiles, ox, oy, sz.w, sz.h);
  const rot = ((rotRaw % 4) + 4) % 4;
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
  const odd = (rot & 1) === 1;
  return {
    cx: ox + sz.w * 0.5,
    cz: oy + sz.h * 0.5,
    y0: tileBaseY(t),
    rot,
    Ux: U[0],
    Uz: U[1],
    Vx: V[0],
    Vz: V[1],
    hu: odd ? sz.h * 0.5 : sz.w * 0.5,
    hv: odd ? sz.w * 0.5 : sz.h * 0.5,
  };
}

/** Transforms lot-local `(u, y, v)` into world `(x, y, z)`. */
export function lotLocalToWorld(fr: RideLotFrame, u: number, y: number, v: number): V3 {
  return [
    fr.cx + u * fr.Ux + v * fr.Vx,
    fr.y0 + y,
    fr.cz + u * fr.Uz + v * fr.Vz,
  ];
}

/** Transforms a direction vector (no translation) from lot-local `(du, dy, dv)` into world `(dx, dy, dz)`. */
export function lotDirToWorld(fr: RideLotFrame, du: number, dy: number, dv: number): V3 {
  return [
    du * fr.Ux + dv * fr.Vx,
    dy,
    du * fr.Uz + dv * fr.Vz,
  ];
}

/** True when a ride has finished building, has road & power, and is not ruined/abandoned/burning. */
export function isRideOperating(t: Tile): boolean {
  if (t.buildProgress < 100) return false;
  if (t.missingUtility === 'power' || t.missingUtility === 'road' || t.powered === false) return false;
  if (isAbandonedLook(t)) return false;
  if (t.maxHp > 0 && t.hp < t.maxHp * 0.45) return false;
  if (t.onFire > 0) return false;
  return true;
}

/* ========================================================================================== */
/* 1. Giant Ferris Wheel (`ferris_wheel`)                                                     */
/* ========================================================================================== */

export interface FerrisWheelSpec {
  sc: number;
  hubY: number;
  rimOut: number;
  rimIn: number;
  halfDepth: number;
  nCaps: number;
  rimSegs: number;
  gondolaColors: readonly RGB[];
}

export const FERRIS_GONDOLA_COLORS: readonly RGB[] = [
  rgb('#e0463c'),
  rgb('#2d8ce0'),
  rgb('#f2be36'),
  rgb('#3cb878'),
  rgb('#a858d6'),
  rgb('#f27835'),
];

export function getFerrisWheelSpec(sc: number): FerrisWheelSpec {
  return {
    sc,
    hubY: 1.24 * sc,
    rimOut: 1.02 * sc,
    rimIn: 0.86 * sc,
    halfDepth: 0.14 * sc,
    nCaps: 16,
    rimSegs: 24,
    gondolaColors: FERRIS_GONDOLA_COLORS,
  };
}

/** Canonical unit-scale (`sc = 1`) Ferris Wheel rim and capsule anchor calculation. */
export function ferrisGondolaLocalPos(spec: FerrisWheelSpec, wheelAngle: number, index: number): V3 {
  const a = (index / spec.nCaps) * Math.PI * 2 + wheelAngle;
  return [Math.cos(a) * spec.rimOut, spec.hubY + Math.sin(a) * spec.rimOut, 0];
}

/* ========================================================================================== */
/* 2. Hyper Roller Coaster (`roller_coaster`, 4x4 Cyclone 360° Loop)                          */
/* ========================================================================================== */

export interface CoasterSample {
  pos: V3;
  tangent: V3;
  right: V3;
  up: V3;
  s: number;
  y: number;
  isLift: boolean;
  isLoop: boolean;
  isLaunch?: boolean;
  isHold?: boolean;
  isStation?: boolean;
  /** Instantaneous nominal speed (world units / sec at speedMult = 1). */
  speed: number;
}

export interface CoasterTrackSpec {
  pts: V3[];
  banks: number[];
  isLiftPt: boolean[];
  isLoopPt: boolean[];
  isLaunchPt: boolean[];
  isHoldPt: boolean[];
  isStationPt: boolean[];
  loopAxles: Array<V3 | null>;
  samples: CoasterSample[];
  totalLength: number;
  cycleDurationSec: number;
  stationS: number;
  peakIdx: number;
  peakY: number;
  inversions: number;
  /** Center & forward direction of the open drive-through boarding station channel. */
  stationCenter: V3;
  stationDir: V3;
  stationRight: V3;
  /** Suggested track index for optional tunnel / headchopper scenery envelopes. */
  tunnelIdx: number;
  headchopperIdx: number;
  splashCenter: [number, number];
  /** Cumulative cycle time `t in [0, cycleDurationSec)` to normalized track distance along `samples`. */
  sampleAtTime: (tSec: number, speedMult?: number) => {
    sample: CoasterSample;
    s: number;
    dwelling: boolean;
    /** Cheering excitation factor [0..1] (high on big drop, loop & camelback!). */
    excitement: number;
  };
  sampleAtDistance: (arcS: number) => CoasterSample;
}

export interface CoasterTelemetry {
  excitement: number;
  intensity: number;
  nausea: number;
  maxHeightFt: number;
  topSpeedMph: number;
  trackLengthFt: number;
  inversions: number;
  ratingLabel: string;
}

export const CUSTOM_COASTER_ARCHETYPES: Record<
  CustomCoasterArchetype,
  {
    label: string;
    subtitle: string;
    defaultTrackHex: string;
    defaultSupportHex: string;
    defaultTrainHex: string;
    defaultTrainAccentHex: string;
    defaultLighting: CustomCoasterLightingMode;
    defaultPreset: CustomCoasterPresetId;
  }
> = {
  steel_looper: {
    label: 'Steel Looper',
    subtitle: 'Triangular tubular truss, 360° clothoid loops & twin racing trains',
    defaultTrackHex: '#d9382e',
    defaultSupportHex: '#e6dfd3',
    defaultTrainHex: '#f2c037',
    defaultTrainAccentHex: '#2c88e0',
    defaultLighting: 'kinetic_neon',
    defaultPreset: 'cyclone_loop',
  },
  wooden_cyclone: {
    label: 'Wooden Cyclone',
    subtitle: 'Classic Coney Island timber trestle lattice & warm marquee chase bulbs',
    defaultTrackHex: '#b85c2c',
    defaultSupportHex: '#efe6d5',
    defaultTrainHex: '#d93c32',
    defaultTrainAccentHex: '#2b6cb0',
    defaultLighting: 'vintage_bulbs',
    defaultPreset: 'woodie_twister',
  },
  lsm_launch: {
    label: 'LSM Launch Spire',
    subtitle: 'Magnetic linear launch trench into a vertical top-hat & high-G slalom',
    defaultTrackHex: '#1888c8',
    defaultSupportHex: '#dce4ec',
    defaultTrainHex: '#ff427a',
    defaultTrainAccentHex: '#30e8ff',
    defaultLighting: 'launch_surge',
    defaultPreset: 'strata_tophat',
  },
  dive_drop: {
    label: 'Vertical Dive',
    subtitle: '90° cliff-edge holding brake, underground dive tunnel & splash scoop',
    defaultTrackHex: '#d9721e',
    defaultSupportHex: '#46586e',
    defaultTrainHex: '#f4c63c',
    defaultTrainAccentHex: '#28b89c',
    defaultLighting: 'spotlight_crown',
    defaultPreset: 'valravn_dive',
  },
};

export const CUSTOM_COASTER_PRESETS: Record<
  CustomCoasterPresetId,
  {
    label: string;
    tagline: string;
    recommendedArchetype: CustomCoasterArchetype;
  }
> = {
  cyclone_loop: {
    label: 'Cyclone 360° Loop',
    tagline: 'Iconic lift hill, plunge, single clothoid loop & airtime camelback',
    recommendedArchetype: 'steel_looper',
  },
  twin_loop_hyper: {
    label: 'Twin Interlocking Loops',
    tagline: 'Hyper-coaster lift into back-to-back twin vertical loops & overbank turn',
    recommendedArchetype: 'steel_looper',
  },
  woodie_twister: {
    label: 'Boardwalk Woodie',
    tagline: 'Triple airtime camelbacks & sweeping figure-8 banked fan curves',
    recommendedArchetype: 'wooden_cyclone',
  },
  strata_tophat: {
    label: 'Strata Launch Top-Hat',
    tagline: 'Electromagnetic launch straight into a soaring twisted top-hat spire',
    recommendedArchetype: 'lsm_launch',
  },
  valravn_dive: {
    label: 'Abyss Dive Drop',
    tagline: '2-second 90° cliff hold brake, plunge tunnel, loop & splash-down',
    recommendedArchetype: 'dive_drop',
  },
  mini_park_custom: {
    label: 'Mini-Park Blueprint',
    tagline: 'Compiles your 8x8 Mini-Park Studio drawn circuit directly into 3D!',
    recommendedArchetype: 'steel_looper',
  },
};

export const DEFAULT_CUSTOM_COASTER: CustomCoasterDesign = {
  name: 'Cyclone Hyper',
  archetype: 'steel_looper',
  preset: 'cyclone_loop',
  heightScale: 1.0,
  trackHex: '#d9382e',
  supportHex: '#e6dfd3',
  trainHex: '#f2c037',
  trainAccentHex: '#2c88e0',
  lightingMode: 'kinetic_neon',
  hasTunnel: false,
  hasSplashPool: true,
  hasHeadchopper: true,
};

export function normalizeCustomCoasterDesign(raw?: Partial<CustomCoasterDesign> | null): CustomCoasterDesign {
  const archetype: CustomCoasterArchetype =
    raw?.archetype && raw.archetype in CUSTOM_COASTER_ARCHETYPES ? raw.archetype : 'steel_looper';
  const aDef = CUSTOM_COASTER_ARCHETYPES[archetype];
  const preset: CustomCoasterPresetId =
    raw?.preset && raw.preset in CUSTOM_COASTER_PRESETS ? raw.preset : aDef.defaultPreset;
  const lightingMode: CustomCoasterLightingMode =
    raw?.lightingMode === 'kinetic_neon' ||
    raw?.lightingMode === 'vintage_bulbs' ||
    raw?.lightingMode === 'launch_surge' ||
    raw?.lightingMode === 'spotlight_crown'
      ? raw.lightingMode
      : aDef.defaultLighting;
  const clampHex = (v: string | undefined, fallback: string): string =>
    v && /^#[0-9a-fA-F]{6}$/.test(v) ? v.toLowerCase() : fallback;
  return {
    name: (raw?.name ?? 'Cyclone Hyper').trim().slice(0, 28) || 'Cyclone Hyper',
    archetype,
    preset,
    ...(raw?.gridCode ? { gridCode: raw.gridCode } : {}),
    heightScale: Math.max(0.75, Math.min(1.35, Number(raw?.heightScale ?? 1.0) || 1.0)),
    trackHex: clampHex(raw?.trackHex, aDef.defaultTrackHex),
    supportHex: clampHex(raw?.supportHex, aDef.defaultSupportHex),
    trainHex: clampHex(raw?.trainHex, aDef.defaultTrainHex),
    trainAccentHex: clampHex(raw?.trainAccentHex, aDef.defaultTrainAccentHex),
    lightingMode,
    hasTunnel: raw?.hasTunnel ?? (archetype === 'dive_drop'),
    hasSplashPool: raw?.hasSplashPool ?? true,
    hasHeadchopper: raw?.hasHeadchopper ?? true,
  };
}

export function customCoasterCacheKey(design: CustomCoasterDesign, sc: number): string {
  return [
    design.preset,
    design.archetype,
    Math.round(design.heightScale * 100),
    Math.round(sc * 1000),
    design.preset === 'mini_park_custom' ? design.gridCode ?? '' : '',
  ].join('|');
}

/**
 * Generates the exact 80-point 3D Cyclone track points in lot-local `(u, y, v)` at `sc = 1`
 * (or any `sc`) alongside bank angles, lift flags, and loop flags.
 */
export function buildCycloneControlPoints(sc = 1): {
  pts: V3[];
  banks: number[];
  isLiftPt: boolean[];
  isLoopPt: boolean[];
} {
  const pts: V3[] = [];
  const banks: number[] = [];
  const isLoopPt: boolean[] = [];
  const isLiftPt: boolean[] = [];
  const pushPt = (u: number, y: number, v: number, bank = 0, lift = false, loop = false) => {
    pts.push([u * sc, y * sc, v * sc]);
    banks.push(bank);
    isLiftPt.push(lift);
    isLoopPt.push(loop);
  };

  // 1. Station straight (-0.55 -> -1.40, v = 1.24, y = 0.22)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    pushPt(lerp(-0.55, -1.40, t), 0.22, 1.24, 0);
  }
  // 2. Sweeping turn onto Lift Hill (-1.40, 1.24) -> (-1.64, 0.80)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const a = t * Math.PI * 0.5;
    pushPt(
      -1.40 - Math.sin(a) * 0.24,
      0.22 + smooth(t) * 0.06,
      1.24 - (1 - Math.cos(a)) * 0.44,
      -0.25 * Math.sin(t * Math.PI)
    );
  }
  // 3. Towering Chain Lift Hill along west edge (-1.64, v: 0.80 -> -1.42, y: 0.28 -> 1.62)
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    pushPt(-1.64, lerp(0.28, 1.62, smooth(t)), lerp(0.80, -1.42, t), 0, true, false);
  }
  // 4. Panoramic Crest Turn across north back (-1.64 -> -0.32, v: -1.42 -> -1.64, y: 1.62 -> 1.54)
  for (let i = 0; i < 8; i++) {
    const t = i / 8;
    const a = t * Math.PI;
    pushPt(lerp(-1.64, -0.32, t), 1.62 - Math.sin(a * 0.5) * 0.08, -1.42 - Math.sin(a) * 0.22, 0.35 * Math.sin(a));
  }
  // 5. Swooping First Drop diving toward the Vertical Loop (-0.32, -1.42 -> -0.06, -0.18, y: 1.54 -> 0.26)
  for (let i = 0; i < 10; i++) {
    const t = i / 10;
    pushPt(lerp(-0.32, -0.06, smooth(t)), lerp(1.54, 0.26, smooth(t)), lerp(-1.42, -0.18, t), 0);
  }
  // 6. CENTERPIECE 360° VERTICAL CLOTHOID LOOP (v-y plane with helical offset u -0.06 -> +0.26)
  const loopSteps = 20;
  const loopCy = 0.72;
  const loopR = 0.46;
  for (let i = 0; i < loopSteps; i++) {
    const t = i / loopSteps;
    const ang = -Math.PI * 0.5 + t * Math.PI * 2;
    const u = lerp(-0.06, 0.26, t);
    const v = -0.18 + Math.cos(ang) * loopR * 0.88;
    const y = loopCy + Math.sin(ang) * loopR;
    pushPt(u, y, v, 0, false, true);
  }
  // 7. Exit Loop & Banked Eastern Airtime Camelback (u: 0.26 -> 1.58)
  for (let i = 0; i < 12; i++) {
    const t = i / 12;
    const u = lerp(0.26, 1.58, smooth(t));
    const v = -0.18 + Math.sin(t * Math.PI) * 0.85 - t * 0.62;
    const y = 0.26 + Math.sin(t * Math.PI) * 0.74;
    pushPt(u, y, v, 0.52 * Math.sin(t * Math.PI));
  }
  // 8. 30° Banked SE Return Helix & Brake Run rejoining Station (1.58, -0.80 -> -0.55, 1.24)
  for (let i = 0; i < 14; i++) {
    const t = i / 14;
    const sT = smooth(t);
    const u = lerp(1.58, -0.55, sT);
    const v = lerp(-0.80, 1.24, Math.pow(t, 0.78)) + Math.sin(t * Math.PI) * 0.34;
    const y = 0.26 + Math.sin(t * Math.PI) * 0.42 * (1 - t * 0.65);
    pushPt(u, Math.max(0.22, y), v, 0.48 * Math.sin(t * Math.PI));
  }

  return { pts, banks, isLiftPt, isLoopPt };
}

/** Above this |tangent.y| the track is too steep for "level cross-ties" to mean anything (about 74 degrees). */
const STEEP_TANGENT_Y = 0.96;

/** Turns `v` about the unit vector `axis` by `angle` (right-handed). */
function rotateAbout(v: V3, axis: V3, cosA: number, sinA: number): V3 {
  const kDotV = v3Dot(axis, v);
  const kCrossV = v3Cross(axis, v);
  return [
    v[0] * cosA + kCrossV[0] * sinA + axis[0] * kDotV * (1 - cosA),
    v[1] * cosA + kCrossV[1] * sinA + axis[1] * kDotV * (1 - cosA),
    v[2] * cosA + kCrossV[2] * sinA + axis[2] * kDotV * (1 - cosA),
  ];
}

/** Carries the cross-tie direction from one track point to the next without adding any roll. */
function transportRight(right: V3, tFrom: V3, tTo: V3): V3 {
  const axis = v3Cross(tFrom, tTo);
  const axisLen = v3Len(axis);
  if (axisLen < 1e-6) return right;
  const cosA = Math.max(-1, Math.min(1, v3Dot(tFrom, tTo)));
  const turned = rotateAbout(right, v3Scale(axis, 1 / axisLen), cosA, Math.sqrt(Math.max(0, 1 - cosA * cosA)));
  return v3Norm(v3Sub(turned, v3Scale(tTo, v3Dot(turned, tTo))));
}

/** Signed roll about `t` that takes cross-tie `from` onto cross-tie `to` (both perpendicular to `t`). */
function rollBetween(from: V3, to: V3, t: V3): number {
  return Math.atan2(v3Dot(v3Cross(from, to), t), v3Dot(from, to));
}

function rollRight(right: V3, t: V3, angle: number): V3 {
  return rotateAbout(right, t, Math.cos(angle), Math.sin(angle));
}

/**
 * Computes track frames for `pts`:
 * - With `isLoopPt` (every custom coaster, including layouts without a loop), track keeps level cross-ties
 *   (`up.y > 0`), vertical loops turn about their axle, and near-vertical stretches, where "level" is undefined,
 *   roll evenly from the frame below to the frame above.
 * - Without `isLoopPt`, the first frame is carried along the path; on a closed path the mismatch left after one
 *   lap is spread evenly so the end meets the start.
 */
export function computeBishopFrames(
  pts: readonly V3[],
  banks: readonly number[] | null,
  closedPath: boolean,
  isLoopPt?: readonly boolean[] | null,
  loopAxles?: ReadonlyArray<V3 | null> | null
): { tangents: V3[]; rights: V3[]; ups: V3[] } {
  const nPts = pts.length;
  const tangents: V3[] = new Array(nPts);
  for (let i = 0; i < nPts; i++) {
    const prev = closedPath ? pts[(i - 1 + nPts) % nPts] : pts[Math.max(0, i - 1)];
    const next = closedPath ? pts[(i + 1) % nPts] : pts[Math.min(nPts - 1, i + 1)];
    tangents[i] = v3Norm(v3Sub(next, prev));
  }

  const rights: V3[] = new Array(nPts);
  const isSteep = (i: number): boolean => !isLoopPt?.[i] && Math.abs(tangents[i][1]) >= STEEP_TANGENT_Y;
  let firstFixed = -1;
  if (isLoopPt) {
    // Inside vertical loops the loop axle is projected perpendicular to `tangent`, so the spine never
    // corkscrews and cars invert straight upside-down (`up.y < -0.95`) at the apex.
    const defaultAxle: V3 = [-1, 0, 0];
    for (let i = 0; i < nPts; i++) {
      if (isSteep(i)) continue;
      const t = tangents[i];
      const axle = loopAxles?.[i] ?? defaultAxle;
      rights[i] = isLoopPt[i] ? v3Norm(v3Sub(axle, v3Scale(t, v3Dot(axle, t)))) : v3Norm(v3Cross(t, [0, 1, 0]));
      if (firstFixed < 0) firstFixed = i;
    }
  }

  if (firstFixed >= 0) {
    // Fill each steep run by carrying the frame up from below, then sharing out what is left to roll.
    const at = (k: number): number => ((k % nPts) + nPts) % nPts;
    const end = closedPath ? firstFixed + nPts : nPts;
    for (let k = firstFixed + 1; k < end; k++) {
      if (!isSteep(at(k))) continue;
      const start = k;
      while (k < end && isSteep(at(k))) {
        rights[at(k)] = transportRight(rights[at(k - 1)], tangents[at(k - 1)], tangents[at(k)]);
        k++;
      }
      if (k >= end && !closedPath) break;
      const carried = transportRight(rights[at(k - 1)], tangents[at(k - 1)], tangents[at(k)]);
      const roll = rollBetween(carried, rights[at(k)], tangents[at(k)]);
      for (let j = start; j < k; j++) {
        rights[at(j)] = rollRight(rights[at(j)], tangents[at(j)], (roll * (j - start + 1)) / (k - start + 1));
      }
    }
    if (!closedPath) {
      for (let i = firstFixed - 1; i >= 0; i--) rights[i] = transportRight(rights[i + 1], tangents[i + 1], tangents[i]);
    }
  } else {
    const t0 = tangents[0];
    rights[0] = v3Norm(v3Cross(t0, Math.abs(t0[1]) < 0.92 ? [0, 1, 0] : [1, 0, 0]));
    for (let i = 1; i < nPts; i++) rights[i] = transportRight(rights[i - 1], tangents[i - 1], tangents[i]);
    if (closedPath) {
      const roll = rollBetween(transportRight(rights[nPts - 1], tangents[nPts - 1], t0), rights[0], t0);
      for (let i = 1; i < nPts; i++) rights[i] = rollRight(rights[i], tangents[i], (i / nPts) * roll);
    }
  }

  const ups: V3[] = rights.map((r, i) => v3Norm(v3Cross(r, tangents[i])));

  if (banks) {
    for (let i = 0; i < nPts; i++) {
      const bank = banks[i] ?? 0;
      if (Math.abs(bank) <= 1e-5) continue;
      const cb = Math.cos(bank), sb = Math.sin(bank);
      const r0 = rights[i], u0 = ups[i];
      rights[i] = [r0[0] * cb + u0[0] * sb, r0[1] * cb + u0[1] * sb, r0[2] * cb + u0[2] * sb];
      ups[i] = [-r0[0] * sb + u0[0] * cb, -r0[1] * sb + u0[1] * cb, -r0[2] * sb + u0[2] * cb];
    }
  }

  return { tangents, rights, ups };
}

/** Orthogonalized interpolating sample between two CoasterSamples. */
function interpolateSample(a: CoasterSample, b: CoasterSample, alpha: number, s: number): CoasterSample {
  const pos: V3 = [lerp(a.pos[0], b.pos[0], alpha), lerp(a.pos[1], b.pos[1], alpha), lerp(a.pos[2], b.pos[2], alpha)];
  const t = v3Norm([lerp(a.tangent[0], b.tangent[0], alpha), lerp(a.tangent[1], b.tangent[1], alpha), lerp(a.tangent[2], b.tangent[2], alpha)]);
  const uRaw = v3Norm([lerp(a.up[0], b.up[0], alpha), lerp(a.up[1], b.up[1], alpha), lerp(a.up[2], b.up[2], alpha)]);
  const right = v3Norm(v3Cross(t, uRaw));
  const up = v3Norm(v3Cross(right, t));
  return {
    pos,
    tangent: t,
    right,
    up,
    s,
    y: pos[1],
    isLift: alpha < 0.5 ? a.isLift : b.isLift,
    isLoop: alpha < 0.5 ? a.isLoop : b.isLoop,
    isLaunch: alpha < 0.5 ? a.isLaunch : b.isLaunch,
    isHold: alpha < 0.5 ? a.isHold : b.isHold,
    isStation: alpha < 0.5 ? a.isStation : b.isStation,
    speed: lerp(a.speed, b.speed, alpha),
  };
}

interface RawCoasterTrackData {
  pts: V3[];
  banks: number[];
  isLiftPt: boolean[];
  isLoopPt: boolean[];
  isLaunchPt: boolean[];
  isHoldPt: boolean[];
  isStationPt: boolean[];
  loopAxles: Array<V3 | null>;
  inversions: number;
  tunnelIdx: number;
  headchopperIdx: number;
  splashCenter: [number, number];
}

/**
 * Smooth curve (continuous slope and curvature) through `knots`, leaving along `startDir` and arriving along
 * `endDir`. Returns `count` points spaced evenly by length, strictly between the first and last knot.
 */
function sweepThrough(knots: readonly V3[], startDir: V3, endDir: V3, count: number): V3[] {
  const m = knots.length;
  const h: number[] = [];
  for (let i = 0; i < m - 1; i++) h.push(Math.max(1e-4, v3Len(v3Sub(knots[i + 1], knots[i]))));

  // Clamped cubic spline: solve for the slope at each inner knot, one axis at a time.
  const slopes: V3[] = knots.map(() => [0, 0, 0] as V3);
  slopes[0] = startDir;
  slopes[m - 1] = endDir;
  for (let axis = 0; axis < 3; axis++) {
    const c: number[] = [0];
    const d: number[] = [startDir[axis]];
    for (let i = 1; i < m - 1; i++) {
      const lower = h[i];
      const upper = h[i - 1];
      const rhs =
        3 * ((h[i] * (knots[i][axis] - knots[i - 1][axis])) / h[i - 1] + (h[i - 1] * (knots[i + 1][axis] - knots[i][axis])) / h[i]);
      const pivot = 2 * (h[i - 1] + h[i]) - lower * c[i - 1];
      c.push(upper / pivot);
      d.push((rhs - lower * d[i - 1]) / pivot);
    }
    for (let i = m - 2; i >= 1; i--) slopes[i][axis] = d[i] - c[i] * slopes[i + 1][axis];
  }

  const FINE = 32;
  const fine: V3[] = [];
  const dist: number[] = [];
  for (let i = 0; i < m - 1; i++) {
    for (let k = i === 0 ? 0 : 1; k <= FINE; k++) {
      const t = k / FINE;
      const t2 = t * t;
      const t3 = t2 * t;
      const p = [0, 1, 2].map(
        (axis) =>
          (2 * t3 - 3 * t2 + 1) * knots[i][axis] +
          (t3 - 2 * t2 + t) * h[i] * slopes[i][axis] +
          (3 * t2 - 2 * t3) * knots[i + 1][axis] +
          (t3 - t2) * h[i] * slopes[i + 1][axis]
      ) as V3;
      dist.push(fine.length === 0 ? 0 : dist[dist.length - 1] + v3Len(v3Sub(p, fine[fine.length - 1])));
      fine.push(p);
    }
  }
  const total = dist[dist.length - 1];
  const out: V3[] = [];
  let j = 0;
  for (let k = 1; k <= count; k++) {
    const want = (total * k) / (count + 1);
    while (j < dist.length - 2 && dist[j + 1] < want) j++;
    const a = (want - dist[j]) / Math.max(1e-9, dist[j + 1] - dist[j]);
    out.push([lerp(fine[j][0], fine[j + 1][0], a), lerp(fine[j][1], fine[j + 1][1], a), lerp(fine[j][2], fine[j + 1][2], a)]);
  }
  return out;
}

/** Smoothing rounds for the hand-drawn presets, and for mini-park circuits whose right-angle corners need more. */
const PRESET_EASE_ROUNDS = 12;
const MINI_PARK_EASE_ROUNDS = 160;

/**
 * Eases tight bends in place: each round nudges every `movable` point toward the curve through its two neighbours
 * on each side, which spreads a sharp turn over more track. Fixed points (stations, lifts, loops) stay put.
 */
function easeBends(pts: V3[], movable: readonly boolean[], rounds: number, minY: number): void {
  const n = pts.length;
  for (let r = 0; r < rounds; r++) {
    const before = pts.slice();
    const at = (i: number): V3 => before[((i % n) + n) % n];
    for (let i = 0; i < n; i++) {
      if (!movable[i]) continue;
      const p = [0, 1, 2].map(
        (k) => at(i)[k] - (at(i - 2)[k] - 4 * at(i - 1)[k] + 6 * at(i)[k] - 4 * at(i + 1)[k] + at(i + 2)[k]) / 16
      ) as V3;
      p[1] = Math.max(minY, p[1]);
      pts[i] = p;
    }
  }
}

function clampTrackPt(u: number, y: number, v: number, sc: number): V3 {
  const lim = 1.66 * sc;
  return [
    Math.max(-lim, Math.min(lim, u * sc)),
    Math.max(0.22 * sc, Math.min(2.38 * sc, y * sc)),
    Math.max(-lim, Math.min(lim, v * sc)),
  ];
}

function makeRawTrackCollector(sc: number, hSc: number) {
  const pts: V3[] = [];
  const banks: number[] = [];
  const isLiftPt: boolean[] = [];
  const isLoopPt: boolean[] = [];
  const isLaunchPt: boolean[] = [];
  const isHoldPt: boolean[] = [];
  const isStationPt: boolean[] = [];
  const loopAxles: Array<V3 | null> = [];
  const soft: boolean[] = [];
  const push = (
    u: number,
    yBase: number,
    v: number,
    opts: {
      bank?: number;
      lift?: boolean;
      loop?: boolean;
      launch?: boolean;
      hold?: boolean;
      station?: boolean;
      axle?: V3 | null;
      scaleHeight?: boolean;
      /** The point may shift to ease a tight bend, and its bank is worked out from the turn. */
      soft?: boolean;
    } = {}
  ) => {
    const scaleH = opts.scaleHeight !== false;
    const yScaled = scaleH ? 0.22 + (yBase - 0.22) * hSc : yBase;
    pts.push(clampTrackPt(u, yScaled, v, sc));
    banks.push(opts.bank ?? 0);
    isLiftPt.push(!!opts.lift);
    isLoopPt.push(!!opts.loop);
    isLaunchPt.push(!!opts.launch);
    isHoldPt.push(!!opts.hold);
    isStationPt.push(!!opts.station);
    loopAxles.push(opts.axle ?? null);
    soft.push(!!opts.soft);
  };

  const sweeps: Array<{ start: number; count: number; via: V3[] }> = [];
  /**
   * Reserves `count` points for a curve that joins whatever is pushed before it to whatever is pushed after it,
   * passing near `via`. It leaves and arrives in line with its neighbours and leans into its turns.
   */
  const sweep = (count: number, via: ReadonlyArray<readonly [number, number, number]>, hold?: readonly [number, number]) => {
    sweeps.push({ start: pts.length, count, via: via.map(([u, y, v]) => clampTrackPt(u, 0.22 + (y - 0.22) * hSc, v, sc)) });
    for (let i = 0; i < count; i++) push(0, 0.22, 0, { soft: true, hold: !!hold && i >= hold[0] && i <= hold[1] });
  };

  /** Fills in the reserved sweeps once their neighbours exist, then eases and banks every soft point. */
  const finish = (easeRounds = PRESET_EASE_ROUNDS) => {
    const n = pts.length;
    const at = (i: number): V3 => pts[((i % n) + n) % n];
    // Direction of travel at `i`, looking only at finished points on the `side` away from the sweep.
    const heading = (i: number, side: 1 | -1): V3 =>
      v3Norm([0, 1, 2].map((k) => side * (-3 * at(i)[k] + 4 * at(i + side)[k] - at(i + 2 * side)[k])) as V3);
    for (const { start, count, via } of sweeps) {
      const curve = sweepThrough([at(start - 1), ...via, at(start + count)], heading(start - 1, -1), heading(start + count, 1), count);
      for (let i = 0; i < count; i++) pts[start + i] = curve[i];
    }
    easeBends(pts, soft, easeRounds, 0.22 * sc);

    const lean = pts.map((_, i) => {
      if (!soft[i]) return 0;
      const a = v3Norm(v3Sub(at(i), at(i - 1)));
      const b = v3Norm(v3Sub(at(i + 1), at(i)));
      const turnPerLength = (v3Cross(a, b)[1] * sc * 2) / Math.max(1e-6, v3Len(v3Sub(at(i + 1), at(i - 1))));
      return 0.6 * Math.tanh(turnPerLength * 0.25);
    });
    for (let i = 0; i < n; i++) {
      if (!soft[i]) continue;
      const w = (k: number): number => lean[(i + k + n) % n];
      banks[i] = (w(-2) + 2 * w(-1) + 3 * w(0) + 2 * w(1) + w(2)) / 9;
    }
  };
  /** Index of the non-loop track point closest to a design position, for placing scenery on the track. */
  const nearest = (u: number, y: number, v: number): number => {
    const target: V3 = [u * sc, (0.22 + (y - 0.22) * hSc) * sc, v * sc];
    let best = 0;
    for (let i = 1; i < pts.length; i++) {
      if (!isLoopPt[i] && v3Len(v3Sub(pts[i], target)) < v3Len(v3Sub(pts[best], target))) best = i;
    }
    return best;
  };
  return {
    track: { pts, banks, isLiftPt, isLoopPt, isLaunchPt, isHoldPt, isStationPt, loopAxles },
    push,
    sweep,
    finish,
    nearest,
  };
}

function buildPresetRawTrack(design: CustomCoasterDesign, sc: number): RawCoasterTrackData {
  // The launch tower reaches the lot's height limit at 118%, so its upper slider range (100% to 135%) is squeezed into
  // 100% to 118%: every step still changes the shape, and the top is never flattened.
  const hSc =
    design.preset === 'strata_tophat' && design.heightScale > 1
      ? 1 + (design.heightScale - 1) * (0.18 / 0.35)
      : design.heightScale;

  // Mini-Park 8x8 Studio Custom Track Compiler
  if (design.preset === 'mini_park_custom' && design.gridCode) {
    const compiled = buildMiniParkCustomRawTrack(design.gridCode, sc, hSc);
    if (compiled) return compiled;
  }

  const { track, push, sweep, finish, nearest } = makeRawTrackCollector(sc, hSc);

  // Every preset shares the exact front drive-through Station straight (-0.44 -> -1.36, v=1.24, y=0.22)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    push(lerp(-0.44, -1.36, t), 0.22, 1.24, { station: true, scaleHeight: false });
  }

  if (design.preset === 'twin_loop_hyper') {
    // 1. Curve onto West Lift Hill
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const a = t * Math.PI * 0.5;
      push(-1.36 - Math.sin(a) * 0.28, 0.22 + smooth(t) * 0.08, 1.24 - (1 - Math.cos(a)) * 0.44, {
        bank: -0.22 * Math.sin(t * Math.PI),
      });
    }
    // 2. Towering Hyper Chain Lift (y: 0.30 -> 1.72)
    for (let i = 0; i < 13; i++) {
      const t = i / 14;
      push(-1.64, lerp(0.30, 1.72, smooth(t)), lerp(0.80, -1.42, t), { lift: true });
    }
    // 3. Crest Turn across north back
    sweep(9, [[-1.45, 1.71, -1.48], [-1.08, 1.69, -1.62], [-0.70, 1.63, -1.48]]);
    // 4. Screaming First Drop into Loop 1
    for (let i = 2; i < 9; i++) {
      const t = i / 9;
      push(lerp(-0.54, -0.34, smooth(t)), lerp(1.64, 0.26, smooth(t)), lerp(-1.42, -0.22, t));
    }
    // 5. Loop 1 (360° clothoid, u: -0.34 -> -0.02)
    const loopR1 = 0.44;
    for (let i = 0; i < 18; i++) {
      const t = i / 18;
      const ang = -Math.PI * 0.5 + t * Math.PI * 2;
      push(lerp(-0.34, -0.02, t), 0.26 + loopR1 + Math.sin(ang) * loopR1, -0.22 + Math.cos(ang) * loopR1 * 0.86, {
        loop: true,
        axle: [-1, 0, 0],
      });
    }
    // 6. Interlocking connector: a quick sidestep along the ground into Loop 2, which stands ahead and to the right
    push(-0.02, 0.26, -0.22);
    sweep(3, [[0.10, 0.27, 0.05]]);
    // 7. Loop 2 (360° clothoid, u: 0.22 -> 0.52)
    const loopR2 = 0.38;
    for (let i = 0; i < 18; i++) {
      const t = i / 18;
      const ang = -Math.PI * 0.5 + t * Math.PI * 2;
      push(lerp(0.22, 0.52, t), 0.26 + loopR2 + Math.sin(ang) * loopR2, 0.30 + Math.cos(ang) * loopR2 * 0.86, {
        loop: true,
        axle: [-1, 0, 0],
      });
    }
    // 8. High-speed East Overbanked Turnaround, 9. low U-turn, Bunny-Hop Airtime Return & Brake Run
    push(0.52, 0.26, 0.30);
    sweep(44, [
      [0.53, 0.29, 0.44],
      [0.57, 0.56, 0.72],
      [0.68, 0.84, 0.88],
      [0.94, 0.94, 0.88],
      [1.13, 0.76, 0.54],
      [1.10, 0.40, -0.06],
      [0.98, 0.27, -0.70],
      [1.06, 0.26, -1.16],
      [1.33, 0.30, -1.36],
      [1.57, 0.38, -1.12],
      [1.61, 0.56, -0.64],
      [1.61, 0.60, -0.20],
      [1.60, 0.38, 0.30],
      [1.44, 0.52, 0.82],
      [0.98, 0.42, 1.15],
      [0.45, 0.34, 1.24],
      [-0.02, 0.25, 1.24],
    ]);
    finish();
    return {
      ...track,
      inversions: 2,
      tunnelIdx: nearest(0.98, 0.27, -0.80),
      headchopperIdx: nearest(0.80, 0.40, 1.19),
      splashCenter: [0.16, 0.08],
    };
  }

  if (design.preset === 'woodie_twister') {
    // Classic Coney Island Out-and-Back Wooden Cyclone (0 inversions, massive camelbacks + figure-8 fan turns)
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const a = t * Math.PI * 0.5;
      push(-1.36 - Math.sin(a) * 0.28, 0.22 + smooth(t) * 0.08, 1.24 - (1 - Math.cos(a)) * 0.42, {
        bank: -0.20 * Math.sin(t * Math.PI),
      });
    }
    // Classic clackety timber Lift Hill along west flank
    for (let i = 0; i < 13; i++) {
      const t = i / 14;
      push(-1.64, lerp(0.30, 1.48, smooth(t)), lerp(0.82, -1.44, t), { lift: true });
    }
    // Steep plunging north fan turn into Drop 1, Giant Airtime Camelback 1 climbing diagonally to the east side,
    // Wide Banked East Fan Turnaround, Airtime Camelback 2 back across the infield, then an inner fan turn home
    sweep(74, [
      [-1.45, 1.46, -1.50],
      [-1.02, 1.28, -1.62],
      [-0.45, 0.78, -1.60],
      [0.06, 0.37, -1.46],
      [0.46, 0.78, -1.14],
      [0.86, 1.42, -0.72],
      [1.26, 0.86, -0.28],
      [1.50, 0.36, 0.16],
      [1.46, 0.62, 0.60],
      [1.12, 0.78, 0.84],
      [0.80, 0.60, 0.60],
      [0.62, 0.34, 0.14],
      [0.28, 0.54, -0.26],
      [-0.14, 0.64, -0.54],
      [-0.56, 0.44, -0.62],
      [-0.88, 0.30, -0.36],
      [-0.84, 0.44, 0.04],
      [-0.48, 0.70, 0.28],
      [-0.02, 0.60, 0.36],
      [0.32, 0.38, 0.62],
      [0.32, 0.32, 1.02],
      [0.00, 0.25, 1.23],
    ]);
    finish();
    return {
      ...track,
      inversions: 0,
      tunnelIdx: nearest(0.64, 0.34, 0.18),
      headchopperIdx: nearest(0.06, 0.37, -1.46),
      splashCenter: [0.04, 0.18],
    };
  }

  if (design.preset === 'strata_tophat') {
    // Electromagnetic LSM Launch Trench -> Towering Vertical 2.02*hSc Top-Hat Spire -> Slalom!
    // 1. Curve into West LSM Launch Trench
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const a = t * Math.PI * 0.5;
      push(-1.36 - Math.sin(a) * 0.24, 0.22, 1.24 - (1 - Math.cos(a)) * 0.36, {
        bank: -0.18 * Math.sin(t * Math.PI),
        scaleHeight: false,
      });
    }
    // 2. High-G LSM Magnetic Launch Straight (v: 0.88 -> -0.26 along u = -1.60, y = 0.24)
    for (let i = 0; i < 10; i++) {
      const t = i / 12;
      push(-1.60, 0.24, lerp(0.88, -0.64, t), { launch: true, scaleHeight: false });
    }
    // 3. Pull-up into the Vertical Ascent, twisted Top-Hat Crown (apex y = 2.04!) & plunge into the Heart of the Park
    // 4. High-Speed Airtime Speed Hill, East Carousel turn, Low-Altitude S-Curve & Magnetic Brake Run
    sweep(62, [
      [-1.60, 0.40, -0.58],
      [-1.59, 0.86, -0.84],
      [-1.54, 1.44, -0.96],
      [-1.36, 1.88, -1.12],
      [-1.02, 2.04, -1.26],
      [-0.68, 1.84, -1.28],
      [-0.44, 1.34, -1.14],
      [-0.24, 0.74, -0.92],
      [0.04, 0.34, -0.62],
      [0.42, 0.40, -0.34],
      [0.78, 0.78, -0.16],
      [1.12, 0.96, -0.02],
      [1.42, 0.68, 0.18],
      [1.56, 0.36, 0.56],
      [1.36, 0.34, 0.96],
      [0.98, 0.46, 1.04],
      [0.60, 0.44, 0.94],
      [0.24, 0.34, 1.08],
      [-0.10, 0.25, 1.23],
    ]);
    finish();
    return {
      ...track,
      inversions: 0,
      tunnelIdx: nearest(0.53, 0.43, 0.96),
      headchopperIdx: nearest(0.18, 0.32, -0.51),
      splashCenter: [0.35, 0.14],
    };
  }

  if (design.preset === 'valravn_dive') {
    // B&M Vertical Dive Machine: Lift -> 90° Cliff Holding Brake (`isHold`) -> Dive Tunnel -> Immelmann Loop -> Splash!
    for (let i = 0; i < 6; i++) {
      const t = i / 6;
      const a = t * Math.PI * 0.5;
      push(-1.36 - Math.sin(a) * 0.28, 0.22 + smooth(t) * 0.08, 1.24 - (1 - Math.cos(a)) * 0.42, {
        bank: -0.22 * Math.sin(t * Math.PI),
      });
    }
    // 1. Wide Dive Chain Lift (y: 0.30 -> 1.76)
    for (let i = 0; i < 13; i++) {
      const t = i / 14;
      push(-1.64, lerp(0.30, 1.76, smooth(t)), lerp(0.82, -1.40, t), { lift: true });
    }
    // 2. Cliffside Panorama Turn & Holding Brake Ledge (`isHold = true`!), 3. Near-Vertical Abyss Dive into the Tunnel
    sweep(18, [
      [-1.45, 1.76, -1.48],
      [-1.06, 1.76, -1.62],
      [-0.62, 1.75, -1.56],
      [-0.36, 1.68, -1.30],
      [-0.29, 1.30, -1.06],
      [-0.24, 0.80, -0.90],
      [-0.18, 0.38, -0.62],
    ], [5, 7]);
    // 4. Giant Dive Immelmann / 360° Vertical Loop
    const loopR = 0.48;
    for (let i = 0; i < 20; i++) {
      const t = i / 20;
      const ang = -Math.PI * 0.5 + t * Math.PI * 2;
      push(lerp(-0.14, 0.22, t), 0.24 + loopR + Math.sin(ang) * loopR, -0.24 + Math.cos(ang) * loopR * 0.88, {
        loop: true,
        axle: [-1, 0, 0],
      });
    }
    // 5. Splash-Down Lagoon Scoop (skimming the water!) + Elevated Return Helix, Banked Final Return & Brake Run
    push(0.22, 0.24, -0.24);
    sweep(24, [
      [0.28, 0.24, 0.02],
      [0.56, 0.36, 0.40],
      [0.98, 0.72, 0.46],
      [1.36, 0.62, 0.56],
      [1.48, 0.44, 0.88],
      [1.18, 0.40, 1.17],
      [0.70, 0.46, 1.22],
      [0.28, 0.34, 1.24],
      [-0.08, 0.24, 1.24],
    ]);
    finish();
    return {
      ...track,
      inversions: 1,
      tunnelIdx: nearest(-0.18, 0.36, -0.58),
      headchopperIdx: nearest(0.61, 0.43, 0.42),
      splashCenter: [0.58, 0.14],
    };
  }

  // Default: `cyclone_loop` (Exact classic Cyclone upgraded with clean station & heightScale)
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    const a = t * Math.PI * 0.5;
    push(
      -1.36 - Math.sin(a) * 0.28,
      0.22 + smooth(t) * 0.06,
      1.24 - (1 - Math.cos(a)) * 0.44,
      { bank: -0.25 * Math.sin(t * Math.PI) }
    );
  }
  for (let i = 0; i < 13; i++) {
    const t = i / 14;
    push(-1.64, lerp(0.28, 1.62, smooth(t)), lerp(0.80, -1.42, t), { lift: true });
  }
  sweep(9, [[-1.42, 1.61, -1.49], [-0.98, 1.59, -1.63], [-0.54, 1.54, -1.48]]);
  for (let i = 2; i < 10; i++) {
    const t = i / 10;
    push(lerp(-0.32, -0.06, smooth(t)), lerp(1.54, 0.26, smooth(t)), lerp(-1.42, -0.18, t));
  }
  const loopSteps = 20;
  const loopR = 0.46;
  for (let i = 0; i < loopSteps; i++) {
    const t = i / loopSteps;
    const ang = -Math.PI * 0.5 + t * Math.PI * 2;
    push(
      lerp(-0.06, 0.26, t),
      0.26 + loopR + Math.sin(ang) * loopR,
      -0.18 + Math.cos(ang) * loopR * 0.88,
      { loop: true, axle: [-1, 0, 0] }
    );
  }
  // Banked Airtime Camelback, low U-turn along the back of the park, then the banked east-side return & brake run
  push(0.26, 0.26, -0.18);
  sweep(45, [
    [0.34, 0.54, 0.28],
    [0.50, 0.90, 0.60],
    [0.80, 1.00, 0.72],
    [1.06, 0.82, 0.48],
    [1.06, 0.44, -0.10],
    [0.98, 0.27, -0.72],
    [1.06, 0.26, -1.18],
    [1.33, 0.30, -1.38],
    [1.57, 0.38, -1.14],
    [1.61, 0.52, -0.70],
    [1.60, 0.64, -0.22],
    [1.58, 0.56, 0.32],
    [1.38, 0.50, 0.84],
    [0.94, 0.42, 1.14],
    [0.44, 0.34, 1.24],
    [-0.02, 0.25, 1.24],
  ]);
  finish();
  return {
    ...track,
    inversions: 1,
    tunnelIdx: nearest(0.98, 0.27, -0.80),
    headchopperIdx: nearest(-0.09, 0.39, -0.43),
    splashCenter: [0.07, 0.01],
  };
}

/** Catmull-Rom 1D interpolation for smooth 3D spline compilation from Mini-Park 8x8 tile paths. */
function catmullRom(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

/** Compiles an 8x8 Mini-Park Studio `gridCode` into a smooth, lot-bounded 3D spline circuit with loops & lift hills! */
function buildMiniParkCustomRawTrack(gridCode: string, sc: number, hSc: number): RawCoasterTrackData | null {
  const grid = decodeMiniParkGrid(gridCode);
  const analysis = traceMiniCoaster(grid);
  if (!analysis.closedLoop || analysis.path.length < 4) return null;

  const nodes = analysis.path;
  const m = nodes.length;
  // Normalize 2D footprint onto [-1.42..+1.42] inside the 4x4 coaster lot
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const nd of nodes) {
    if (nd.x < minX) minX = nd.x;
    if (nd.x > maxX) maxX = nd.x;
    if (nd.y < minY) minY = nd.y;
    if (nd.y > maxY) maxY = nd.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cy = (minY + maxY) * 0.5;
  const span = Math.max(2.5, maxX - minX, maxY - minY);
  const mapScale = 2.86 / span;

  // Assign smooth gravity-consistent elevations per node
  const nodeU: number[] = [];
  const nodeV: number[] = [];
  const nodeY: number[] = [];
  for (let i = 0; i < m; i++) {
    const nd = nodes[i];
    nodeU.push((nd.x - cx) * mapScale);
    nodeV.push((nd.y - cy) * mapScale);
    if (nd.kind === 'coaster_station') {
      nodeY.push(0.22);
    } else if (nd.kind === 'coaster_lift') {
      nodeY.push(1.56);
    } else if (nd.kind === 'coaster_loop') {
      nodeY.push(0.26);
    } else {
      // Smooth wave height depending on distance from lift/station
      const prevK = nodes[(i - 1 + m) % m].kind;
      const nextK = nodes[(i + 1) % m].kind;
      if (prevK === 'coaster_lift' || nextK === 'coaster_lift') nodeY.push(1.06);
      else nodeY.push(0.32 + (i % 2 === 0 ? 0.38 : 0.14));
    }
  }

  // Limit the climb between neighbouring tiles: a lift drawn right beside a loop or station would be a wall.
  const maxRise = (1.6 * mapScale) / Math.max(1, hSc);
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 0; k < m; k++) nodeY[(k + 1) % m] = Math.min(nodeY[(k + 1) % m], nodeY[k] + maxRise);
    for (let k = m - 1; k >= 0; k--) nodeY[k] = Math.min(nodeY[k], nodeY[(k + 1) % m] + maxRise);
  }

  const { track, push, finish } = makeRawTrackCollector(sc, hSc);
  let inversions = 0;
  const subPerSeg = Math.max(4, Math.min(7, Math.round(72 / m)));

  // Direction of travel through each node, and how far its loop's entry and exit are offset to either side.
  const LOOP_OFFSET = 0.12;
  const nodeDir = nodes.map((_, i): [number, number] => {
    const dU = nodeU[(i + 1) % m] - nodeU[(i - 1 + m) % m];
    const dV = nodeV[(i + 1) % m] - nodeV[(i - 1 + m) % m];
    const dLen = Math.hypot(dU, dV) || 1;
    return [dU / dLen, dV / dLen];
  });
  // Track runs level through the station and into a loop, so neither starts with a step in height.
  const nodeSlope = nodes.map((nd, i) =>
    nd.kind === 'coaster_station' || nd.kind === 'coaster_loop' ? 0 : (nodeY[(i + 1) % m] - nodeY[(i - 1 + m) % m]) * 0.5
  );

  for (let i = 0; i < m; i++) {
    const i0 = (i - 1 + m) % m;
    const i1 = i;
    const i2 = (i + 1) % m;
    const i3 = (i + 2) % m;
    const k1 = nodes[i1].kind;
    const k2 = nodes[i2].kind;
    const [fU, fV] = nodeDir[i1];
    // Right-hand side axis = cross(forward, worldUp) = (-fV, 0, fU)
    const rU = -fV;
    const rV = fU;

    // If this node is a 360° vertical loop, inject a true clothoid vertical loop aligned to local tangent!
    if (k1 === 'coaster_loop') {
      inversions++;
      const axle: V3 = [rU, 0, rV];
      const loopR = 0.36;
      const loopSteps = 16;
      for (let s = 0; s < loopSteps; s++) {
        const t = s / loopSteps;
        const ang = -Math.PI * 0.5 + t * Math.PI * 2;
        const along = Math.cos(ang) * loopR * 0.84;
        const lat = lerp(-LOOP_OFFSET, LOOP_OFFSET, t);
        push(
          nodeU[i1] + fU * along + rU * lat,
          0.26 + loopR + Math.sin(ang) * loopR,
          nodeV[i1] + fV * along + rV * lat,
          { loop: true, axle }
        );
      }
    }

    for (let s = 0; s < subPerSeg; s++) {
      const t = s / subPerSeg;
      let u = catmullRom(nodeU[i0], nodeU[i1], nodeU[i2], nodeU[i3], t);
      let v = catmullRom(nodeV[i0], nodeV[i1], nodeV[i2], nodeV[i3], t);
      // Leave a loop from its exit side and drift across to the entry side of the next one.
      const latOut = k1 === 'coaster_loop' ? LOOP_OFFSET * (1 - smooth(t)) : 0;
      const latIn = k2 === 'coaster_loop' ? -LOOP_OFFSET * smooth(t) : 0;
      u += rU * latOut - nodeDir[i2][1] * latIn;
      v += rV * latOut + nodeDir[i2][0] * latIn;

      const isSt = k1 === 'coaster_station' && t < 0.7;
      // Stay level while leaving a station or loop, and arrive level at a station.
      const flatEnd = k1 === 'coaster_station' ? 0.4 : k1 === 'coaster_loop' ? 0.2 : 0;
      const climbLen = 1 - flatEnd - (k2 === 'coaster_station' ? 0.2 : 0);
      const tY = Math.max(0, Math.min(1, (t - flatEnd) / climbLen));
      const tY2 = tY * tY;
      const tY3 = tY2 * tY;
      const y =
        lerp(nodeY[i1], nodeY[i2], smooth(tY)) + (tY3 - 2 * tY2 + tY) * nodeSlope[i1] * climbLen + (tY3 - tY2) * nodeSlope[i2] * climbLen;
      const isLf = k2 === 'coaster_lift' || (k1 === 'coaster_lift' && t < 0.35);
      push(u, Math.max(0.22, y), v, {
        lift: isLf,
        station: isSt,
        // The level station and the bottom of a loop stay put; the rest may ease.
        soft: k1 === 'coaster_station' ? t > flatEnd : k1 !== 'coaster_loop' || s > 0,
      });
    }
  }
  finish(MINI_PARK_EASE_ROUNDS);

  return {
    ...track,
    inversions,
    tunnelIdx: Math.max(0, Math.min(track.pts.length - 1, Math.floor(track.pts.length * 0.72))),
    headchopperIdx: Math.max(0, Math.min(track.pts.length - 1, Math.floor(track.pts.length * 0.38))),
    splashCenter: [0, 0],
  };
}

/** Miles per hour shown for one world unit of track per second. */
export const COASTER_MPH_PER_UNIT = 21.5;

export function coasterMph(speed: number): number {
  return speed * COASTER_MPH_PER_UNIT;
}

/* Nominal train speeds, in world units per second on a full-size lot. */
const STATION_SPEED = 0.84;
const LIFT_SPEED = 0.74;
const WOODEN_LIFT_SPEED = 0.64;
const HOLD_SPEED = 0.26;
const BRAKE_RUN_SPEED = 0.88;
const BRAKE_RUN_POINTS = 5;
const CREST_SPEED = 0.9;
const TOP_SPEED = 4.35;
/** Friction: how much of speed-squared is lost per unit of track coasted. */
const COAST_DRAG = 0.2;
/** Brakes and drive wheels work over a few points: outside a launch, speed changes no faster than this per point. */
const MAX_SPEED_STEP = 0.55;

/**
 * Speed at each track point. The station, lifts, holding brake and final brakes set it outright and a launch ramps
 * it up. Everywhere else the train coasts, trading height for speed from wherever it was last driven.
 */
function coasterSpeeds(raw: RawCoasterTrackData, sc: number, wooden: boolean, launcher: boolean): number[] {
  const { pts, isStationPt, isLiftPt, isLaunchPt, isHoldPt } = raw;
  const n = pts.length;
  const height = (i: number): number => pts[i][1] / sc;
  /** Speed-squared gained per unit of height lost. */
  const pull = launcher ? 9.6 : 8.6;
  const launchFirst = isLaunchPt.indexOf(true);
  const launchLength = isLaunchPt.filter(Boolean).length;

  // Lifted and launched trains roll gently out of the station to whatever drives them. A drawn circuit can meet a
  // hill or a loop before that, and then the station has to fling the train at it.
  const firstDrive = pts.findIndex((_, i) => isLiftPt[i] || isLaunchPt[i]);
  const before = pts.slice(0, firstDrive < 0 ? n : firstDrive);
  const climb = Math.max(...before.map((p) => p[1] / sc), height(0)) - height(0);
  const flung = climb > 0.25;

  /** Speed-squared plus `pull` times height: what a coasting train holds on to, less friction. */
  let energy = pull * (height(0) + climb) + 4;
  const speeds = pts.map((p, i) => {
    let speed: number;
    let coasting = false;
    if (isStationPt[i]) {
      speed = STATION_SPEED;
    } else if (isLiftPt[i]) {
      speed = wooden ? WOODEN_LIFT_SPEED : LIFT_SPEED;
    } else if (isLaunchPt[i]) {
      speed = lerp(STATION_SPEED, TOP_SPEED, (i - launchFirst + 1) / launchLength);
    } else if (isHoldPt[i]) {
      speed = HOLD_SPEED;
    } else if (i >= n - BRAKE_RUN_POINTS) {
      speed = BRAKE_RUN_SPEED;
    } else if (i < firstDrive && !flung) {
      speed = STATION_SPEED;
    } else {
      coasting = true;
      speed = Math.min(TOP_SPEED, Math.sqrt(Math.max(CREST_SPEED * CREST_SPEED, energy - pull * height(i))));
    }
    if (coasting) energy -= (COAST_DRAG * v3Len(v3Sub(pts[(i + 1) % n], p))) / sc;
    else if (isLiftPt[i] || isLaunchPt[i] || isHoldPt[i]) energy = speed * speed + pull * height(i);
    return speed;
  });

  const eased = (i: number): boolean => !isLaunchPt[i] && !isLaunchPt[(i + 1) % n];
  for (let pass = 0; pass < 2; pass++) {
    for (let i = n - 1; i >= 0; i--) {
      if (eased(i)) speeds[i] = Math.min(speeds[i], speeds[(i + 1) % n] + MAX_SPEED_STEP);
    }
    for (let i = 0; i < n; i++) {
      if (eased(i)) speeds[(i + 1) % n] = Math.min(speeds[(i + 1) % n], speeds[i] + MAX_SPEED_STEP);
    }
  }
  return speeds.map((v) => v * sc);
}

const cachedCoasterSpecs = new Map<string, CoasterTrackSpec>();

/**
 * Compiles any `CustomCoasterDesign` (including all 5 showcase archetypes AND 8x8 Mini-Park Studio
 * custom layouts) into a cached `CoasterTrackSpec` shared identically between static 3D track
 * construction (`parksAndAttractions.ts`) and real-time train physics (`dynamic/themeParkRides.ts`).
 */
export function compileCustomCoasterSpec(
  rawDesign?: Partial<CustomCoasterDesign> | null,
  sc = 1
): CoasterTrackSpec {
  const design = normalizeCustomCoasterDesign(rawDesign);
  const key = customCoasterCacheKey(design, sc);
  const hit = cachedCoasterSpecs.get(key);
  if (hit) return hit;

  const raw = buildPresetRawTrack(design, sc);
  const { pts, banks, isLiftPt, isLoopPt, isLaunchPt, isHoldPt, isStationPt, loopAxles } = raw;
  const { tangents, rights, ups } = computeBishopFrames(pts, banks, true, isLoopPt, loopAxles);
  const n = pts.length;

  let peakY = 0.22 * sc;
  let peakIdx = 0;
  for (let i = 0; i < n; i++) {
    if (pts[i][1] > peakY) {
      peakY = pts[i][1];
      peakIdx = i;
    }
  }

  const samples: CoasterSample[] = [];
  let cumS = 0;
  const segTimes: number[] = [];
  let driveDur = 0;
  const speeds = coasterSpeeds(
    raw,
    sc,
    design.archetype === 'wooden_cyclone',
    design.archetype === 'lsm_launch' || isLaunchPt.some(Boolean)
  );

  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const pNext = pts[(i + 1) % n];
    const y = p[1];
    const speed = speeds[i];
    samples.push({
      pos: p,
      tangent: tangents[i],
      right: rights[i],
      up: ups[i],
      s: cumS,
      y,
      isLift: isLiftPt[i],
      isLoop: isLoopPt[i],
      isLaunch: isLaunchPt[i],
      isHold: isHoldPt[i],
      isStation: isStationPt[i],
      speed,
    });
    const segLen = Math.max(1e-4, v3Len(v3Sub(pNext, p)));
    cumS += segLen;
    // Extra 1.4s cliff-edge hold pause on the final `isHoldPt` point of a Dive Coaster!
    const holdExtra = isHoldPt[i] && !isHoldPt[(i + 1) % n] ? 1.4 : 0;
    const dt = (segLen * 2) / (speed + speeds[(i + 1) % n]) + holdExtra;
    segTimes.push(dt);
    driveDur += dt;
  }

  const totalLength = cumS;
  const DWELL_SEC = 1.6;
  const cycleDurationSec = driveDur + DWELL_SEC;
  const stationS = 0;

  // Derive station center & orientation from first 4 station samples
  const stEndIdx = Math.min(n - 1, 4);
  const stMidIdx = Math.min(n - 1, 2);
  const stationCenter: V3 = [
    (pts[0][0] + pts[stEndIdx][0]) * 0.5,
    pts[stMidIdx][1],
    (pts[0][2] + pts[stEndIdx][2]) * 0.5,
  ];
  const stD = v3Sub(pts[stEndIdx], pts[0]);
  const stationDir: V3 = v3Norm([stD[0], 0, stD[2]]);
  const stationRight: V3 = v3Norm(v3Cross(stationDir, [0, 1, 0]));

  const sampleAtDistance = (rawS: number): CoasterSample => {
    const s = ((rawS % totalLength) + totalLength) % totalLength;
    let lo = 0;
    let hi = n - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (samples[mid].s <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = samples[lo];
    const b = samples[(lo + 1) % n];
    const sNext = lo === n - 1 ? totalLength : b.s;
    const span = Math.max(1e-6, sNext - a.s);
    const alpha = Math.max(0, Math.min(1, (s - a.s) / span));
    return interpolateSample(a, b, alpha, s);
  };

  const sampleAtTime = (tSec: number, speedMult = 1) => {
    const tScaled = (((tSec * speedMult) % cycleDurationSec) + cycleDurationSec) % cycleDurationSec;
    if (tScaled < DWELL_SEC) {
      return {
        sample: sampleAtDistance(stationS),
        s: stationS,
        dwelling: true,
        excitement: 0,
      };
    }
    let rem = tScaled - DWELL_SEC;
    let arcS = 0;
    for (let i = 0; i < n; i++) {
      const dt = segTimes[i];
      const nextS = i === n - 1 ? totalLength : samples[i + 1].s;
      const segLen = nextS - samples[i].s;
      if (rem <= dt || i === n - 1) {
        const alpha = Math.max(0, Math.min(1, rem / Math.max(1e-6, dt)));
        arcS = samples[i].s + segLen * alpha;
        const sample = sampleAtDistance(arcS);
        const speedNorm = Math.max(0, Math.min(1, (sample.speed / Math.max(0.01, sc) - 1.25) / 2.3));
        const excitement = sample.isLift
          ? 0.06
          : sample.isHold
            ? 0.65
            : sample.isLoop || sample.isLaunch
              ? 1.0
              : speedNorm;
        return { sample, s: arcS, dwelling: false, excitement };
      }
      rem -= dt;
    }
    return { sample: sampleAtDistance(0), s: 0, dwelling: true, excitement: 0 };
  };

  const spec: CoasterTrackSpec = {
    pts,
    banks,
    isLiftPt,
    isLoopPt,
    isLaunchPt,
    isHoldPt,
    isStationPt,
    loopAxles,
    samples,
    totalLength,
    cycleDurationSec,
    stationS,
    peakIdx,
    peakY,
    inversions: raw.inversions,
    stationCenter,
    stationDir,
    stationRight,
    tunnelIdx: Math.max(0, Math.min(n - 1, raw.tunnelIdx)),
    headchopperIdx: Math.max(0, Math.min(n - 1, raw.headchopperIdx)),
    splashCenter: [raw.splashCenter[0] * sc, raw.splashCenter[1] * sc],
    sampleAtTime,
    sampleAtDistance,
  };
  if (cachedCoasterSpecs.size > 48) cachedCoasterSpecs.clear();
  cachedCoasterSpecs.set(key, spec);
  return spec;
}

/** Computes realistic roller coaster engineering stats for the Custom Coaster Designer UI & city synergy. */
export function computeCoasterTelemetry(
  spec: CoasterTrackSpec,
  rawDesign?: Partial<CustomCoasterDesign> | null
): CoasterTelemetry {
  const d = normalizeCustomCoasterDesign(rawDesign);
  const maxHeightFt = Math.round(spec.peakY * 112);
  let maxSpd = 0;
  for (const s of spec.samples) if (s.speed > maxSpd) maxSpd = s.speed;
  const topSpeedMph = Math.round(coasterMph(maxSpd));
  const trackLengthFt = Math.round(spec.totalLength * 225);
  const sceneryBonus = (d.hasTunnel ? 0.55 : 0) + (d.hasSplashPool ? 0.45 : 0) + (d.hasHeadchopper ? 0.35 : 0);
  const archEx =
    d.archetype === 'lsm_launch' ? 0.85 : d.archetype === 'dive_drop' ? 0.75 : d.archetype === 'wooden_cyclone' ? 0.55 : 0.65;
  const excitement = Number(
    Math.min(
      10.0,
      4.4 + spec.peakY * 1.35 + spec.inversions * 0.95 + archEx + sceneryBonus + Math.min(0.8, spec.totalLength * 0.04)
    ).toFixed(1)
  );
  const intensity = Number(
    Math.min(
      9.8,
      3.8 + spec.peakY * 1.45 + spec.inversions * 1.15 + (d.archetype === 'lsm_launch' ? 0.9 : d.archetype === 'dive_drop' ? 0.8 : 0.3)
    ).toFixed(1)
  );
  const nausea = Number(
    Math.min(7.8, 1.9 + spec.inversions * 0.85 + Math.max(0, d.heightScale - 1.0) * 1.8 + (d.archetype === 'wooden_cyclone' ? 0.55 : 0.25)).toFixed(1)
  );
  const ratingLabel =
    excitement >= 9.0
      ? 'Legendary E-Ticket'
      : excitement >= 8.0
        ? 'World-Class Thrill'
        : excitement >= 7.0
          ? 'Signature Headliner'
          : 'Family Crowd-Pleaser';
  return { excitement, intensity, nausea, maxHeightFt, topSpeedMph, trackLengthFt, inversions: spec.inversions, ratingLabel };
}

/**
 * Returns the default Cyclone `CoasterTrackSpec` for scale `sc` (`sc = 1.0` on 4x4 default lot) with
 * smooth arc-length sampling and gravity-conserving dispatch physics.
 */
export function getRollerCoasterSpec(sc = 1): CoasterTrackSpec {
  return compileCustomCoasterSpec(DEFAULT_CUSTOM_COASTER, sc);
}

/* ========================================================================================== */
/* 3. NY-NY Casino Big Apple Coaster Shuttle (`neon_casino`, casinoTheme === 'nyny')          */
/* ========================================================================================== */

export interface NynyCoasterSpec {
  pts: readonly V3[];
  cumLen: readonly number[];
  totalLength: number;
  sampleShuttle: (tSec: number) => {
    pos: V3;
    tangent: V3;
    right: V3;
    up: V3;
    s: number;
    excitement: number;
  };
  sampleAtS: (arcS: number) => {
    pos: V3;
    tangent: V3;
    right: V3;
    up: V3;
  };
}

let cachedNynySpec: NynyCoasterSpec | null = null;

/** Y0 = 0.008 ground constant from nightlife.ts. */
const NYNY_Y0 = 0.008;

export function getNynyCoasterSpec(): NynyCoasterSpec {
  if (cachedNynySpec) return cachedNynySpec;
  const pts: V3[] = [
    [0.78, NYNY_Y0 + 0.24, 0.52],
    [1.06, NYNY_Y0 + 0.42, 0.46],
    [1.24, NYNY_Y0 + 0.82, 0.08],
    [1.26, NYNY_Y0 + 0.54, -0.36],
    [1.22, NYNY_Y0 + 0.92, -0.82],
    [0.92, NYNY_Y0 + 0.42, -1.16],
  ];
  const cumLen: number[] = [0];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    total += v3Len(v3Sub(pts[i + 1], pts[i]));
    cumLen.push(total);
  }
  const { tangents, rights } = computeBishopFrames(pts, null, false);

  const sampleAtS = (rawS: number) => {
    const s = Math.max(0.08, Math.min(total - 0.08, rawS));
    let idx = 0;
    while (idx < cumLen.length - 2 && cumLen[idx + 1] < s) idx++;
    const seg = Math.max(1e-6, cumLen[idx + 1] - cumLen[idx]);
    const a = (s - cumLen[idx]) / seg;
    const pos: V3 = [
      lerp(pts[idx][0], pts[idx + 1][0], a),
      lerp(pts[idx][1], pts[idx + 1][1], a),
      lerp(pts[idx][2], pts[idx + 1][2], a),
    ];
    const t = v3Norm([
      lerp(tangents[idx][0], tangents[idx + 1][0], a),
      lerp(tangents[idx][1], tangents[idx + 1][1], a),
      lerp(tangents[idx][2], tangents[idx + 1][2], a),
    ]);
    const r = v3Norm([
      lerp(rights[idx][0], rights[idx + 1][0], a),
      lerp(rights[idx][1], rights[idx + 1][1], a),
      lerp(rights[idx][2], rights[idx + 1][2], a),
    ]);
    const u = v3Norm(v3Cross(r, t));
    return { pos, tangent: t, right: r, up: u };
  };

  const CYCLE = 11.0;
  const sampleShuttle = (tSec: number) => {
    const u = (((tSec % CYCLE) + CYCLE) % CYCLE) / CYCLE;
    // Brief station hold [0..0.14], launch to far spike [0.14..0.54], return wave [0.54..1.0]
    let pFrac: number;
    let forwardSign = 1;
    let ex = 0;
    if (u < 0.14) {
      pFrac = 0.05;
      ex = 0;
    } else if (u < 0.56) {
      const k = (u - 0.14) / 0.42;
      pFrac = lerp(0.05, 0.94, 0.5 - 0.5 * Math.cos(k * Math.PI));
      forwardSign = 1;
      ex = Math.sin(k * Math.PI) * 0.9;
    } else {
      const k = (u - 0.56) / 0.44;
      pFrac = lerp(0.94, 0.05, 0.5 - 0.5 * Math.cos(k * Math.PI));
      forwardSign = -1;
      ex = Math.sin(k * Math.PI) * 0.95;
    }
    const s = pFrac * total;
    const base = sampleAtS(s);
    const tangent = forwardSign > 0 ? base.tangent : v3Scale(base.tangent, -1);
    const right = forwardSign > 0 ? base.right : v3Scale(base.right, -1);
    return { pos: base.pos, tangent, right, up: base.up, s, excitement: ex };
  };

  cachedNynySpec = { pts, cumLen, totalLength: total, sampleShuttle, sampleAtS };
  return cachedNynySpec;
}

/* ========================================================================================== */
/* 4. Double-Decker Venetian Carousel (`theme_plaza`)                                         */
/* ========================================================================================== */

export interface CarouselSpec {
  sc: number;
  cR: number;
  deck1Y: number;
  deck2Y: number;
  uBase: number;
  tentY: number;
  cupY: number;
  lowerCount: number;
  upperCount: number;
}

export function getCarouselSpec(sc: number): CarouselSpec {
  const cR = 0.62 * sc;
  const deck1Y = 0.072 * sc;
  const deck2Y = deck1Y + 0.27 * sc;
  const uBase = deck2Y + 0.07 * sc;
  const tentY = uBase + 0.22 * sc;
  const cupY = tentY + 0.29 * sc;
  return {
    sc,
    cR,
    deck1Y,
    deck2Y,
    uBase,
    tentY,
    cupY,
    lowerCount: 12,
    upperCount: 8,
  };
}

/** Palette themes selectable from Mini-Park Studio and rendered onto city 3D rides. */
export type ThemeParkPaletteId = 'classic_crimson' | 'electric_neon' | 'royal_sapphire' | 'emerald_tropic';

export type ThemeParkDispatchMode = 'relaxed' | 'balanced' | 'turbo';

export const THEME_PARK_PALETTES: Record<
  ThemeParkPaletteId,
  {
    label: string;
    coasterTrainA: string;
    coasterTrainB: string;
    ferrisWheelAccent: string;
    ledHex: string;
    speedMult: number;
  }
> = {
  classic_crimson: {
    label: 'Crimson & Gold',
    coasterTrainA: '#f2c037',
    coasterTrainB: '#2c88e0',
    ferrisWheelAccent: '#38eaff',
    ledHex: '#ffe68c',
    speedMult: 1.0,
  },
  electric_neon: {
    label: 'Cyber Neon',
    coasterTrainA: '#ff3ca8',
    coasterTrainB: '#2cf2ff',
    ferrisWheelAccent: '#ff4ad8',
    ledHex: '#5ee8ff',
    speedMult: 1.15,
  },
  royal_sapphire: {
    label: 'Royal Sapphire',
    coasterTrainA: '#ffd454',
    coasterTrainB: '#4868e8',
    ferrisWheelAccent: '#8ec4ff',
    ledHex: '#fff0a8',
    speedMult: 0.95,
  },
  emerald_tropic: {
    label: 'Emerald Lagoon',
    coasterTrainA: '#3ee08e',
    coasterTrainB: '#ff8a42',
    ferrisWheelAccent: '#48f2a8',
    ledHex: '#7efce0',
    speedMult: 1.05,
  },
};

export function dispatchSpeedFactor(mode: ThemeParkDispatchMode | undefined): number {
  if (mode === 'relaxed') return 0.78;
  if (mode === 'turbo') return 1.38;
  return 1.0;
}

/* ========================================================================================== */
/* 5. Volcanic Resort Water Park (`water_park`, 4x4 Volcano Bay)                              */
/* ========================================================================================== */

export interface WaterParkSlidePath {
  pts: V3[];
  isTube: boolean;
  colorHex: string;
}

export interface WaterParkSpec {
  sc: number;
  twU: number;
  twV: number;
  bucketPivot: V3;
  riverLoop: V3[];
  slides: readonly WaterParkSlidePath[];
  funnelIdx: number;
  funnelCenter: V3;
  funnelTangent: V3;
  sampleRiver: (phase01: number) => { pos: V3; tangent: V3 };
  sampleSlide: (slideIdx: number, frac01: number) => { pos: V3; tangent: V3; isTube: boolean };
  sampleBucketTip: (tSec: number) => { tiltRad: number; splashing: boolean; splashIntensity: number };
}

const cachedWaterParkSpecs = new Map<number, WaterParkSpec>();

export function getWaterParkSpec(sc = 1): WaterParkSpec {
  const key = Math.round(sc * 1000) / 1000;
  const hit = cachedWaterParkSpecs.get(key);
  if (hit) return hit;

  const twU = 0;
  const twV = -0.78 * sc;
  const bucketPivot: V3 = [twU - 0.16 * sc, 0.88 * sc, twV + 0.34 * sc];

  // Closed rounded-rectangle Lazy River centerline circling Slide Island cleanly (`y = 0.025`)
  const riverWaypoints: Array<[number, number]> = [
    [-1.44, -0.02],
    [0.0, -0.02],
    [1.44, -0.02],
    [1.44, -0.74],
    [1.44, -1.46],
    [0.0, -1.46],
    [-1.44, -1.46],
    [-1.44, -0.74],
  ];
  const riverLoop: V3[] = [];
  for (let i = 0; i < riverWaypoints.length; i++) {
    const a = riverWaypoints[i];
    const b = riverWaypoints[(i + 1) % riverWaypoints.length];
    const sub = 4;
    for (let s = 0; s < sub; s++) {
      const t = s / sub;
      riverLoop.push([lerp(a[0], b[0], t) * sc, 0.025, lerp(a[1], b[1], t) * sc]);
    }
  }

  // Slide 1: Crimson 400° Helical Spiral Tube (-u side, y: 1.12 -> 0.072 into Wave Pool)
  const s1Pts: V3[] = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    const a = t * Math.PI * 2.15 + Math.PI * 0.8;
    const r = (0.42 + t * 0.22) * sc;
    const u = (-0.72 * sc + Math.cos(a) * r) * (1 - t * 0.15);
    const v = -0.58 * sc + t * 1.25 * sc + Math.sin(a) * r * 0.65;
    const y = (1.10 * (1 - t) + 0.072 * t) * sc;
    s1Pts.push([u, y, v]);
  }

  // Slide 2: Sunshine-Yellow Camelback Speed Flume diving straight into the Wave Pool
  const s2Pts: V3[] = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14;
    const y = (0.78 * (1 - t) + 0.072 * t + Math.sin(t * Math.PI * 2) * 0.08 * (1 - t)) * sc;
    const v = (-0.48 + t * 1.15) * sc;
    s2Pts.push([0.14 * sc, Math.max(0.072 * sc, y), v]);
  }

  // Slide 3: Emerald Raft Tornado Funnel Slide (+u side -> funnel cone into Lazy River)
  const s3Pts: V3[] = [];
  for (let i = 0; i <= 18; i++) {
    const t = i / 18;
    const a = -t * Math.PI * 1.35;
    const u = (0.32 + Math.sin(t * Math.PI * 0.85) * 0.85) * sc;
    const v = (-0.72 + t * 1.18 + Math.cos(a) * 0.16) * sc;
    const y = (1.10 * (1 - t) + 0.075 * t) * sc;
    s3Pts.push([u, y, v]);
  }
  const funnelIdx = 9;
  const funnelCenter = s3Pts[funnelIdx];
  const funnelTangent = v3Norm(v3Sub(s3Pts[funnelIdx + 1], s3Pts[funnelIdx - 1]));

  // Slide 4: Cobalt Kids' Curved Splash Slide (front-left of tower into Lazy River)
  const s4Pts: V3[] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    const a = t * Math.PI * 1.25;
    s4Pts.push([(-0.28 - Math.sin(a) * 0.36) * sc, (0.48 * (1 - t) + 0.075 * t) * sc, (-0.48 + t * 0.62) * sc]);
  }

  const slides: readonly WaterParkSlidePath[] = [
    { pts: s1Pts, isTube: true, colorHex: '#e03e36' },
    { pts: s2Pts, isTube: false, colorHex: '#f5b82e' },
    { pts: s3Pts, isTube: true, colorHex: '#26a874' },
    { pts: s4Pts, isTube: false, colorHex: '#2f7cd4' },
  ];

  const sampleRiver = (phase01: number) => {
    const p = ((phase01 % 1) + 1) % 1;
    const fIdx = p * riverLoop.length;
    const i0 = Math.floor(fIdx) % riverLoop.length;
    const i1 = (i0 + 1) % riverLoop.length;
    const a = fIdx - Math.floor(fIdx);
    const p0 = riverLoop[i0];
    const p1 = riverLoop[i1];
    return {
      pos: [lerp(p0[0], p1[0], a), lerp(p0[1], p1[1], a), lerp(p0[2], p1[2], a)] as V3,
      tangent: v3Norm(v3Sub(p1, p0)),
    };
  };

  const sampleSlide = (slideIdx: number, frac01: number) => {
    const sl = slides[((slideIdx % slides.length) + slides.length) % slides.length];
    const f = Math.max(0, Math.min(1, frac01));
    const maxI = sl.pts.length - 1;
    const fIdx = f * maxI;
    const i0 = Math.min(maxI - 1, Math.floor(fIdx));
    const i1 = i0 + 1;
    const a = fIdx - i0;
    const p0 = sl.pts[i0];
    const p1 = sl.pts[i1];
    return {
      pos: [lerp(p0[0], p1[0], a), lerp(p0[1], p1[1], a), lerp(p0[2], p1[2], a)] as V3,
      tangent: v3Norm(v3Sub(p1, p0)),
      isTube: sl.isTube,
    };
  };

  const sampleBucketTip = (tSec: number) => {
    const CYCLE = 9.0;
    const u = (((tSec % CYCLE) + CYCLE) % CYCLE) / CYCLE;
    if (u < 0.72) {
      // Gently filling and wobbling slightly as it nears tipping threshold
      const nearFull = Math.max(0, (u - 0.56) / 0.16);
      const tiltRad = nearFull * 0.24 + Math.sin(tSec * 7) * 0.02 * nearFull;
      return { tiltRad, splashing: false, splashIntensity: 0 };
    }
    if (u < 0.88) {
      // Tip forward & cascade torrent!
      const k = (u - 0.72) / 0.16;
      const tiltRad = 0.24 + Math.sin(k * Math.PI * 0.5) * 1.18;
      return { tiltRad, splashing: true, splashIntensity: Math.sin(k * Math.PI) };
    }
    // Swing back upright
    const k = (u - 0.88) / 0.12;
    return { tiltRad: lerp(1.42, 0, smooth(k)), splashing: false, splashIntensity: 0 };
  };

  const spec: WaterParkSpec = {
    sc,
    twU,
    twV,
    bucketPivot,
    riverLoop,
    slides,
    funnelIdx,
    funnelCenter,
    funnelTangent,
    sampleRiver,
    sampleSlide,
    sampleBucketTip,
  };
  cachedWaterParkSpecs.set(key, spec);
  return spec;
}

/** StructureType guard for animated ride scan. */
export const ANIMATED_RIDE_STRUCTURES = new Set<StructureType>([
  'ferris_wheel',
  'roller_coaster',
  'theme_plaza',
  'water_park',
  'neon_casino',
]);
