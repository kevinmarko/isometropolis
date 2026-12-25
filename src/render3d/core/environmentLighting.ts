import * as THREE from 'three';
import { computeDayPhaseWeights, computeLightingRig, type DayPhaseWeights, type LightingPhase } from '../../render/lighting.ts';
import type { Season } from '../../types.ts';
import { visualTowardCameraDirInto } from '../cameraTween.ts';
import { PX_PER_UNIT } from '../coords3d.ts';
import { perfOn } from '../perf/perfFlags.ts';

export type Quality3D = 'low' | 'medium' | 'high';

export const GTAO_MIN_ZOOM = 0.4;
export const GTAO_MAX_NIGHT = 2;
export const SKY_TEX_H = 64;
export const MAX_FLOOD_WATER_TILES = 2048;
export const FLOOD_UP_AXIS = new THREE.Vector3(0, 1, 0);

const C_SUN_DAY = new THREE.Color('#fff0d0');
const C_SUN_DAWN = new THREE.Color('#ffc298'); // [ad-light] was #ffcfb0: a rosier, lower sun so dawn reads as sunrise, not a pale day
const C_SUN_GOLD = new THREE.Color('#ffb070');
const C_SUN_TWILIGHT = new THREE.Color('#d48ab8');
const C_MOON = new THREE.Color('#8fb0ff');
const C_HEMI_SKY_DAY = new THREE.Color('#bcd8f5');
const C_HEMI_SKY_DAWN = new THREE.Color('#a8c8ea');
const C_HEMI_SKY_GOLD = new THREE.Color('#e9c4aa');
const C_HEMI_SKY_TWILIGHT = new THREE.Color('#6f5d9c');
const C_HEMI_SKY_NIGHT = new THREE.Color('#3a5aa8');
const C_HEMI_GND_DAY = new THREE.Color('#6a7466');
const C_HEMI_GND_DAWN = new THREE.Color('#6e6a64');
const C_GOLD_GND = new THREE.Color('#7d5f4c');
const C_HEMI_GND_TWILIGHT = new THREE.Color('#3a3254');
const C_HEMI_GND_NIGHT = new THREE.Color('#19294a');
const C_SKY_TOP_DAY = new THREE.Color('#5fa3d6');
const C_SKY_HOR_DAY = new THREE.Color('#a7d2ec');
const C_SKY_TOP_DAWN = new THREE.Color('#6b9ed2');
const C_SKY_HOR_DAWN = new THREE.Color('#f0c4a8');
const C_SKY_TOP_GOLD = new THREE.Color('#6f86c0');
const C_SKY_HOR_GOLD = new THREE.Color('#f6a96a');
const C_SKY_TOP_TWILIGHT = new THREE.Color('#2b336b');
const C_SKY_HOR_TWILIGHT = new THREE.Color('#c8789e');
const C_SKY_TOP_NIGHT = new THREE.Color('#0b1430');
const C_SKY_HOR_NIGHT = new THREE.Color('#2a4682'); // [ad-light] was #1a2a58: at the world's edge the dark sea no longer melts into the sky
const C_FOG_DAY = new THREE.Color('#c3dff2');
/** [gfxLight] wide-zoom day haze: a bluer, less white veil, so distance reads as colour rather than washout. */
const C_FOG_DAY_WIDE = new THREE.Color('#a6c9ee');
/** [gfxLight] The haze fades in between these zooms. A caller that gives no zoom gets one from a 780 px tall view. */
const HAZE_REF_HALF_PX = 390;
const HAZE_ZOOM_FULL = HAZE_REF_HALF_PX / (22 * PX_PER_UNIT);
const HAZE_ZOOM_NONE = HAZE_REF_HALF_PX / (15 * PX_PER_UNIT);
/** [gfxLight] cool skylight that fills the shadows against the amber golden-hour sun. */
const C_HEMI_SKY_GOLD_FILL = new THREE.Color('#bcc6e8');
const C_FOG_DAWN = new THREE.Color('#e2cbbd');
const C_FOG_GOLD = new THREE.Color('#eab98e');
const C_FOG_TWILIGHT = new THREE.Color('#6d557e');
const C_FOG_NIGHT = new THREE.Color('#101c3e');
const C_REFL_DAY = new THREE.Color('#7fb4dc');
const C_REFL_DAWN = new THREE.Color('#9bc0e0');
const C_REFL_GOLD = new THREE.Color('#eab88e');
const C_REFL_TWILIGHT = new THREE.Color('#6c5988');
const C_REFL_NIGHT = new THREE.Color('#0d1730');
const C_GRADE_SH_DAY = new THREE.Color('#2c3e66');
const C_GRADE_SH_DAWN = new THREE.Color('#364b78');
const C_GRADE_SH_GOLD = new THREE.Color('#4a4a78');
const C_GRADE_SH_TWILIGHT = new THREE.Color('#352e60');
const C_GRADE_SH_NIGHT = new THREE.Color('#1a2c50');
const C_GRADE_HI_DAY = new THREE.Color('#fff1d6');
const C_GRADE_HI_DAWN = new THREE.Color('#ffddc6');
const C_GRADE_HI_GOLD = new THREE.Color('#ffd8a6');
const C_GRADE_HI_TWILIGHT = new THREE.Color('#f2b2cc');
const C_GRADE_HI_NIGHT = new THREE.Color('#ffd9a0');
const C_AMBIENT_NIGHT_HEX = '#2c4a80';
/** [ad-light] Grade contrast at full night (cleanGrade on); by day it stays 0.12. */
export const NIGHT_CONTRAST = 0.085;
/**
 * [ad-light] How strongly GTAO's occlusion is blended into the frame (was 1.0 all day). Contact shadows under eaves, at
 * building feet and tree bases deepen by day; the blend returns to 1.0 as night falls so lit windows stay clean.
 */
export const AO_BLEND_DAY = 1.22;
export function gtaoBlendFor(nightVis: number): number {
  const n = Number.isFinite(nightVis) ? Math.min(1, Math.max(0, nightVis)) : 0;
  return AO_BLEND_DAY + (1.0 - AO_BLEND_DAY) * n;
}
const C_SKY_WINTER_TOP = new THREE.Color('#7caad4');
const C_SKY_WINTER_HOR = new THREE.Color('#cde0f0');
const C_FOG_WINTER = new THREE.Color('#d2e2ee');
const C_HEMI_SKY_WINTER = new THREE.Color('#b8d4f0');
const C_HEMI_GND_WINTER = new THREE.Color('#7c93ad');
const C_GRADE_SH_WINTER = new THREE.Color('#2c4472');
const C_SKY_AUTUMN_HOR = new THREE.Color('#cbb8a2');
const C_FOG_AUTUMN = new THREE.Color('#d6c6b2');
const C_AMBIENT_NIGHT = new THREE.Color(C_AMBIENT_NIGHT_HEX);

export interface EnvironmentLightingState {
  dayTime: number;
  mod: number;
  phase: LightingPhase;
  nightFactor: number;
  weights: DayPhaseWeights;
  sunDirection: [number, number, number];
  sunElevation: number;
  sunSweep: number;
  sunColor: string;
  sunIntensity: number;
  hemiSkyColor: string;
  hemiGroundColor: string;
  hemiIntensity: number;
  nightAmbientColor: string;
  nightAmbientIntensity: number;
  skyTopColor: string;
  skyHorizonColor: string;
  fogColor: string;
  fogNear: number;
  fogFar: number;
  reflectColor: string;
  exposure: number;
  environmentIntensity: number;
  grade: {
    uSat: number;
    uContrast: number;
    uShadowTint: string;
    uShadowAmt: number;
    uHighTint: string;
    uHighAmt: number;
    uVignette: number;
    uLift: number;
    uNight: number;
    uGold: number;
    uDawn: number;
    uMoonlit: number;
    uDusk: number;
  };
  bloom: {
    enabled: boolean;
    strength: number;
    threshold: number;
    radius: number;
  };
  lampPoolVisFade: number;
  /** [gfxLight] 0..1 wide-zoom day haze weight. */
  hazeWide: number;
}

export interface EnvironmentLightingRaw {
  dayTime: number;
  mod: number;
  season: Season;
  nightFactor: number;
  weights: DayPhaseWeights;
  sunDirection: THREE.Vector3;
  sunElevation: number;
  sunSweep: number;
  sunColor: THREE.Color;
  sunIntensity: number;
  hemiSkyColor: THREE.Color;
  hemiGroundColor: THREE.Color;
  hemiIntensity: number;
  nightAmbientColor: THREE.Color;
  nightAmbientIntensity: number;
  skyTopColor: THREE.Color;
  skyHorizonColor: THREE.Color;
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  reflectColor: THREE.Color;
  exposure: number;
  environmentIntensity: number;
  grade: {
    uSat: number;
    uContrast: number;
    uShadowTint: THREE.Color;
    uShadowAmt: number;
    uHighTint: THREE.Color;
    uHighAmt: number;
    uVignette: number;
    uLift: number;
    uNight: number;
    uGold: number;
    uDawn: number;
    uMoonlit: number;
    uDusk: number;
  };
  bloom: {
    enabled: boolean;
    strength: number;
    threshold: number;
    radius: number;
  };
  lampPoolVisFade: number;
  /** [gfxLight] 0..1 wide-zoom day haze weight. */
  hazeWide: number;
}

export function createEnvironmentLightingRaw(): EnvironmentLightingRaw {
  return {
    dayTime: 0.35,
    mod: 0.35,
    season: 'Summer',
    nightFactor: 0,
    weights: computeDayPhaseWeights(0.35),
    sunDirection: new THREE.Vector3(0, 1, 0),
    sunElevation: 0,
    sunSweep: 0,
    sunColor: new THREE.Color(),
    sunIntensity: 0,
    hemiSkyColor: new THREE.Color(),
    hemiGroundColor: new THREE.Color(),
    hemiIntensity: 0,
    nightAmbientColor: new THREE.Color(),
    nightAmbientIntensity: 0,
    skyTopColor: new THREE.Color(),
    skyHorizonColor: new THREE.Color(),
    fogColor: new THREE.Color(),
    fogNear: 0,
    fogFar: 0,
    reflectColor: new THREE.Color(),
    exposure: 1,
    environmentIntensity: 0,
    grade: {
      uSat: 0,
      uContrast: 0,
      uShadowTint: new THREE.Color(),
      uShadowAmt: 0,
      uHighTint: new THREE.Color(),
      uHighAmt: 0,
      uVignette: 0,
      uLift: 0,
      uNight: 0,
      uGold: 0,
      uDawn: 0,
      uMoonlit: 0,
      uDusk: 0,
    },
    bloom: { enabled: false, strength: 0, threshold: 1, radius: 0 },
    lampPoolVisFade: 0,
    hazeWide: 0,
  };
}

const _envCamDir = new THREE.Vector2();

export function computeEnvironmentLightingInto(
  out: EnvironmentLightingRaw,
  dayTime: number,
  season: Season = 'Summer',
  quality: Quality3D = 'high',
  rot = 0,
  halfH = 26,
  viewYaw = 0,
  zoom = HAZE_REF_HALF_PX / (halfH * PX_PER_UNIT)
): EnvironmentLightingRaw {
  const safeDayTime = Number.isFinite(dayTime) ? dayTime : 0.35;
  const weights = computeDayPhaseWeights(safeDayTime);
  const { mod, nightFactor: nf, dawn: dawnW, golden: goldenW, twilight: twilightW, nightVis } = weights;

  visualTowardCameraDirInto(rot, viewYaw, _envCamDir);
  const tdx = _envCamDir.x;
  const tdz = _envCamDir.y;
  const rightX = tdz;
  const rightZ = -tdx;
  const dayFrac = THREE.MathUtils.clamp((mod - 0.08) / 0.78, 0, 1);
  const daySweep = (dayFrac - 0.5) * 0.44;
  const peakSunElev =
    season === 'Winter' ? 0.44 : season === 'Autumn' ? 0.54 : season === 'Spring' ? 0.58 : 0.62;
  const dayElev = THREE.MathUtils.lerp(peakSunElev, 0.32, THREE.MathUtils.smoothstep(Math.abs(mod - 0.45), 0.03, 0.26));
  const moonBlend = THREE.MathUtils.smoothstep(nf, 0.45, 0.98);
  const sunSweep = THREE.MathUtils.lerp(daySweep, 0.0, moonBlend);
  const sunElevation = THREE.MathUtils.lerp(dayElev, 0.48, moonBlend);

  let hx = -rightX * 1.0 - tdx * (0.3 + sunSweep);
  let hz = -rightZ * 1.0 - tdz * (0.3 + sunSweep);
  const hl = Math.hypot(hx, hz) || 1;
  hx /= hl;
  hz /= hl;
  const cosE = Math.cos(sunElevation);
  out.sunDirection.set(hx * cosE, Math.sin(sunElevation), hz * cosE).normalize();

  out.sunColor.copy(C_SUN_DAY).lerp(C_SUN_DAWN, dawnW).lerp(C_SUN_GOLD, goldenW).lerp(C_SUN_TWILIGHT, twilightW).lerp(C_MOON, nightVis);
  out.sunIntensity =
    THREE.MathUtils.lerp(3.0, 0.55, nightVis) * (1 - 0.16 * dawnW + 0.05 * goldenW - 0.35 * twilightW);

  out.hemiSkyColor
    .copy(C_HEMI_SKY_DAY)
    .lerp(C_HEMI_SKY_DAWN, dawnW)
    .lerp(C_HEMI_SKY_GOLD, goldenW)
    .lerp(C_HEMI_SKY_TWILIGHT, twilightW)
    .lerp(C_HEMI_SKY_NIGHT, nightVis);
  out.hemiGroundColor
    .copy(C_HEMI_GND_DAY)
    .lerp(C_HEMI_GND_DAWN, dawnW)
    .lerp(C_GOLD_GND, goldenW)
    .lerp(C_HEMI_GND_TWILIGHT, twilightW)
    .lerp(C_HEMI_GND_NIGHT, nightVis);
  out.hemiIntensity = THREE.MathUtils.lerp(0.46, quality === 'low' ? 0.44 : 0.38, nightVis) - goldenW * 0.05;
  // [gfxLight] read at call time, like cleanGrade: the function stays pure per flag state.
  const gfx = perfOn('gfxLight');
  if (gfx) {
    out.hemiSkyColor.lerp(C_HEMI_SKY_GOLD_FILL, goldenW * 0.65);
    out.hemiIntensity += goldenW * 0.14;
  }
  // Wide zoom only (zoom about 0.77 down to 0.52), by day: gentle aerial perspective. Judged by zoom, not by view
  // height, or a tall window would be hazy at ordinary zoom.
  const hazeWide = gfx && quality !== 'low' ? (1 - THREE.MathUtils.smoothstep(zoom, HAZE_ZOOM_FULL, HAZE_ZOOM_NONE)) * (1 - nightVis) : 0;

  out.nightAmbientColor.copy(C_AMBIENT_NIGHT);
  out.nightAmbientIntensity = (quality === 'low' ? 0.34 : 0.28) * nightVis;
  out.environmentIntensity = THREE.MathUtils.lerp(0.20, 0.05, nightVis);
  out.exposure = THREE.MathUtils.lerp(1.03, quality === 'low' ? 1.06 : 1.02, nightVis) + goldenW * 0.03 + dawnW * 0.02;

  out.skyTopColor
    .copy(C_SKY_TOP_DAY)
    .lerp(C_SKY_TOP_DAWN, dawnW)
    .lerp(C_SKY_TOP_GOLD, goldenW * 0.95)
    .lerp(C_SKY_TOP_TWILIGHT, twilightW)
    .lerp(C_SKY_TOP_NIGHT, nightVis);
  out.skyHorizonColor
    .copy(C_SKY_HOR_DAY)
    .lerp(C_SKY_HOR_DAWN, dawnW)
    .lerp(C_SKY_HOR_GOLD, goldenW * 0.95)
    .lerp(C_SKY_HOR_TWILIGHT, twilightW)
    .lerp(C_SKY_HOR_NIGHT, nightVis);
  out.fogColor
    .copy(C_FOG_DAY)
    .lerp(C_FOG_DAY_WIDE, hazeWide)
    .lerp(C_FOG_DAWN, dawnW)
    .lerp(C_FOG_GOLD, goldenW * 0.95)
    .lerp(C_FOG_TWILIGHT, twilightW)
    .lerp(C_FOG_NIGHT, nightVis);
  out.reflectColor
    .copy(C_REFL_DAY)
    .lerp(C_REFL_DAWN, dawnW)
    .lerp(C_REFL_GOLD, goldenW * 0.85)
    .lerp(C_REFL_TWILIGHT, twilightW)
    .lerp(C_REFL_NIGHT, nightVis);
  if (season === 'Winter') {
    const wDay = Math.max(0, 1 - nightVis) * 0.22;
    const wCool = Math.max(0, 1 - nightVis) * (0.18 + goldenW * 0.34);
    out.hemiSkyColor.lerp(C_HEMI_SKY_WINTER, wCool);
    out.hemiGroundColor.lerp(C_HEMI_GND_WINTER, wCool);
    out.skyTopColor.lerp(C_SKY_WINTER_TOP, wDay);
    out.skyHorizonColor.lerp(C_SKY_WINTER_HOR, wDay);
    out.fogColor.lerp(C_FOG_WINTER, wDay);
    out.reflectColor.lerp(C_FOG_WINTER, wDay * 0.8);
  } else if (season === 'Autumn') {
    const aDay = Math.max(0, 1 - nightVis) * 0.14;
    out.skyHorizonColor.lerp(C_SKY_AUTUMN_HOR, aDay);
    out.fogColor.lerp(C_FOG_AUTUMN, aDay * 0.8);
  }

  const span = 1.732 * Math.max(halfH, 14);
  const clean = quality !== 'low' && perfOn('cleanGrade');
  out.fogNear = 400 - span * THREE.MathUtils.lerp(clean ? 0.12 : 0.35, 0.10, nightVis);
  const dayFar = THREE.MathUtils.lerp(clean ? 3.4 : 3.0, 2.7, hazeWide);
  out.fogFar = 400 + span * THREE.MathUtils.lerp(dayFar, 5.0, nightVis);

  const g = out.grade;
  g.uShadowTint
    .copy(C_GRADE_SH_DAY)
    .lerp(C_GRADE_SH_DAWN, dawnW)
    .lerp(C_GRADE_SH_GOLD, goldenW)
    .lerp(C_GRADE_SH_TWILIGHT, twilightW)
    .lerp(C_GRADE_SH_NIGHT, nightVis);
  if (season === 'Winter') {
    g.uShadowTint.lerp(C_GRADE_SH_WINTER, Math.max(0, 1 - nightVis) * (0.15 + goldenW * 0.40));
  }
  g.uHighTint
    .copy(C_GRADE_HI_DAY)
    .lerp(C_GRADE_HI_DAWN, dawnW)
    .lerp(C_GRADE_HI_GOLD, goldenW)
    .lerp(C_GRADE_HI_TWILIGHT, twilightW)
    .lerp(C_GRADE_HI_NIGHT, nightVis);
  g.uSat = THREE.MathUtils.lerp(0.10, 0.05, nightVis);
  // [ad-light] Contrast eases off at night (0.12 -> 0.085): the pivot at 0.5 crushed every dim pixel (forest, meadow, sea) towards black.
  g.uContrast = THREE.MathUtils.lerp(clean ? 0.12 : 0.08, clean ? NIGHT_CONTRAST : NIGHT_CONTRAST - 0.02, nightVis);
  g.uShadowAmt = THREE.MathUtils.lerp(0.09, 0.12, nightVis) + goldenW * 0.02;
  g.uHighAmt = THREE.MathUtils.lerp(0.04, 0.06, nightVis) + goldenW * 0.085 + dawnW * 0.05;
  g.uVignette = THREE.MathUtils.lerp(clean ? 0.09 : 0.16, clean ? 0.17 : 0.20, nightVis);
  g.uLift = 0.025 * nightVis;
  g.uNight = nightVis;
  g.uGold = goldenW;
  g.uDawn = dawnW;
  g.uMoonlit = gfx ? nightVis : 0;
  g.uDusk = gfx ? goldenW : 0;
  out.hazeWide = hazeWide;

  const bloomActive = quality !== 'low';
  const bloomStrength = bloomActive ? 0.55 * THREE.MathUtils.smoothstep(nf, 0.02, 0.95) : 0;
  out.bloom.enabled = bloomActive && bloomStrength > 0.002;
  out.bloom.strength = bloomStrength;
  out.bloom.threshold = THREE.MathUtils.lerp(1.05, 0.84, nf);
  out.bloom.radius = clean ? THREE.MathUtils.lerp(0.25, 0.35, nf) : THREE.MathUtils.lerp(0.38, 0.50, nf);

  out.lampPoolVisFade = nf > 0.05 ? THREE.MathUtils.smoothstep(nf, 0.05, 0.15) : 0;

  out.dayTime = safeDayTime;
  out.mod = mod;
  out.season = season;
  out.nightFactor = nf;
  out.weights = weights;
  out.sunElevation = sunElevation;
  out.sunSweep = sunSweep;
  return out;
}

const hexOf = (c: THREE.Color): string => `#${c.getHexString()}`;

export function environmentLightingToState(raw: EnvironmentLightingRaw): EnvironmentLightingState {
  const g = raw.grade;
  return {
    dayTime: raw.dayTime,
    mod: raw.mod,
    phase: computeLightingRig(raw.dayTime, raw.season).phase,
    nightFactor: raw.nightFactor,
    weights: raw.weights,
    sunDirection: [raw.sunDirection.x, raw.sunDirection.y, raw.sunDirection.z],
    sunElevation: raw.sunElevation,
    sunSweep: raw.sunSweep,
    sunColor: hexOf(raw.sunColor),
    sunIntensity: raw.sunIntensity,
    hemiSkyColor: hexOf(raw.hemiSkyColor),
    hemiGroundColor: hexOf(raw.hemiGroundColor),
    hemiIntensity: raw.hemiIntensity,
    nightAmbientColor: C_AMBIENT_NIGHT_HEX,
    nightAmbientIntensity: raw.nightAmbientIntensity,
    skyTopColor: hexOf(raw.skyTopColor),
    skyHorizonColor: hexOf(raw.skyHorizonColor),
    fogColor: hexOf(raw.fogColor),
    fogNear: raw.fogNear,
    fogFar: raw.fogFar,
    reflectColor: hexOf(raw.reflectColor),
    exposure: raw.exposure,
    environmentIntensity: raw.environmentIntensity,
    grade: {
      uSat: g.uSat,
      uContrast: g.uContrast,
      uShadowTint: hexOf(g.uShadowTint),
      uShadowAmt: g.uShadowAmt,
      uHighTint: hexOf(g.uHighTint),
      uHighAmt: g.uHighAmt,
      uVignette: g.uVignette,
      uLift: g.uLift,
      uNight: g.uNight,
      uGold: g.uGold,
      uDawn: g.uDawn,
      uMoonlit: g.uMoonlit,
      uDusk: g.uDusk,
    },
    bloom: { ...raw.bloom },
    lampPoolVisFade: raw.lampPoolVisFade,
    hazeWide: raw.hazeWide,
  };
}

const _envScratch = createEnvironmentLightingRaw();

export function computeEnvironmentLighting(
  dayTime: number,
  season: Season = 'Summer',
  quality: Quality3D = 'high',
  rot = 0,
  halfH = 26,
  viewYaw = 0,
  zoom?: number
): EnvironmentLightingState {
  return environmentLightingToState(computeEnvironmentLightingInto(_envScratch, dayTime, season, quality, rot, halfH, viewYaw, zoom));
}

export function linToSrgb(x: number): number {
  return x <= 0.0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

export interface CloudShadowWeatherState {
  /** Precipitation/storm overcast `[0..1]`. `0` = clear fair sky, `~0.3..0.5` = partly cloudy, `>= 0.85` = heavy overcast washout. */
  overcast?: number;
  /** Active rain intensity `[0..1]`. */
  rain?: number;
  /** Active snow intensity `[0..1]`. */
  snow?: number;
  /** Optional explicit cloud cover `[0..1]`. `0` = cloudless clear sky, `0.45..0.6` = partly cloudy, `1` = solid overcast. */
  cloudCover?: number;
  /** Optional blizzard whiteout intensity `[0..1]`. */
  whiteout?: number;
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

/**
 * Deterministic strength `[0..1]` for drifting daytime cloud-shadow mottling across terrain hills,
 * rooftops, and dynamic units.
 *
 * - Zero at night (`nightFactor >= 1`) and during solid overcast / heavy storm washout.
 * - Gentle subtle cumulus wisps on fair clear days; peaks on partly-cloudy days with crisp midday sun.
 * - Scaled cleanly by `Quality3D` (`'low'` disables shader noise overhead, `'medium'` softens slightly, `'high'` full).
 */
export function computeCloudShadowStrength(
  dayTime: number,
  weatherState?: CloudShadowWeatherState | null,
  quality: Quality3D = 'high'
): number {
  if (quality === 'low') return 0;
  const safeDayTime = Number.isFinite(dayTime) ? dayTime : 0.35;
  const weights = computeDayPhaseWeights(safeDayTime);
  const { mod, nightFactor } = weights;
  const dayVis = clamp01(1 - nightFactor);
  if (dayVis <= 0.001) return 0;

  // Low dawn/dusk sun softens top-down cloud-shadow contrast; midday sun gives crispest mottling.
  const sunArc =
    THREE.MathUtils.smoothstep(mod, 0.10, 0.28) * (1 - THREE.MathUtils.smoothstep(mod, 0.64, 0.82));
  const dayFactor = dayVis * (0.35 + 0.65 * sunArc);

  const rain = clamp01(Number.isFinite(weatherState?.rain) ? weatherState!.rain! : 0);
  const snow = clamp01(Number.isFinite(weatherState?.snow) ? weatherState!.snow! : 0);
  const whiteout = clamp01(Number.isFinite(weatherState?.whiteout) ? weatherState!.whiteout! : 0);
  const derivedOvercast = clamp01(Math.max(rain, snow * 0.8) * 0.85);
  const overcast = clamp01(
    Number.isFinite(weatherState?.overcast) ? weatherState!.overcast! : derivedOvercast
  );

  const hasExplicitCover =
    typeof weatherState?.cloudCover === 'number' && Number.isFinite(weatherState.cloudCover);
  const effectiveCover = hasExplicitCover
    ? clamp01(Math.max(weatherState!.cloudCover!, overcast))
    : clamp01(0.24 + overcast * 0.82);

  // Bell curve: ramps up from clear to partly cloudy (~0.48..0.58), then washes out to 0 in heavy overcast/storms.
  const cloudRamp = THREE.MathUtils.smoothstep(effectiveCover, 0.04, 0.48);
  const overcastWashout = 1 - THREE.MathUtils.smoothstep(Math.max(effectiveCover, overcast), 0.58, 0.86);
  const precipWashout = 1 - THREE.MathUtils.smoothstep(Math.max(rain, snow * 0.85, whiteout), 0.55, 0.85);
  const skyFactor = cloudRamp * overcastWashout * precipWashout;
  if (skyFactor <= 0.0005) return 0;

  const qualityScale = quality === 'medium' ? 0.82 : 1.0;
  return clamp01(0.78 * dayFactor * skyFactor * qualityScale);
}
