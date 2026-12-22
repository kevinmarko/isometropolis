/**
 * Weather & sky FX for the 3D view.
 *
 *  - Rain streaks (LineSegments) and snowfall (Points): one draw call each, animated entirely in the
 *    vertex shader, laid out in a screen-aligned slab so the whole viewport is always covered.
 *  - Wet roads / snow cover / cloud shadows: driven by uniforms on the std + terrain materials
 *    (see materials3d.ts `setMaterialsWeather`).
 *  - Dawn fog banks: two low translucent noise layers hovering just above the bay.
 *  - Seasonal colour grade: autumn warm / winter cool / rain overcast values handed to the GradeShader.
 *
 * Debug: `window.__wx = { season?, rain?, snow?, fog?, wet?, winter?, cloud? }` overrides the sim-driven
 * values (rain/snow/fog/cloud 0..1). Delete `window.__wx` to return to the simulation.
 */
import * as THREE from 'three';
import type { Season, TelegraphedDisaster, Tile, WeatherCell } from '../../types.ts';
import { isWaterTile } from '../coords3d.ts';
import { setLiveWeatherState, setMaterialsWeather } from '../materials3d.ts';

export interface WeatherDebugOverride {
  season?: Season;
  rain?: number;
  snow?: number;
  fog?: number;
  wet?: number;
  winter?: number;
  cloud?: number;
  lightning?: number;
}

export const RAIN_STREAKS = 4200;
export const SNOW_FLAKES = 3600;
/** Ambient flurry strength in Winter when no weather cell is overhead. */
export const WINTER_FLURRY = 0.32;
/** Ambient drizzle strength in a mild (snowless) Winter when no weather cell is overhead. */
export const MILD_WINTER_DRIZZLE = 0.14;
/** Cold-grade strength of a mild Winter's frosty, muted look (the snowy look uses 1 via `winter`). */
export const MILD_WINTER_FROST = 0.75;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Storm/rain coverage (0..1) at a world point from the sim's weather cells. */
export function precipitationAt(cells: readonly WeatherCell[] | undefined, x: number, z: number, reach: number): number {
  if (!cells) return 0;
  let best = 0;
  for (const c of cells) {
    if (c.type !== 'rain' && c.type !== 'storm') continue;
    const fadeOut = clamp01(c.duration / 3);
    const fadeIn = clamp01((c.maxDuration - c.duration) / 2);
    const d = Math.hypot(c.x - x, c.y - z);
    const cover = 1 - smooth(c.radius * 0.6, c.radius + reach, d);
    const k = cover * fadeIn * fadeOut * (c.type === 'storm' ? 1 : 0.8);
    if (k > best) best = k;
  }
  return best;
}

export interface SeasonLook {
  /** 0..1 snow-cover target. */
  winter: number;
  /** 0..1 warm grade target. */
  autumn: number;
  /** 0..1 cold, muted, snowless grade target: a mild Winter's frosty look. */
  frost: number;
  /** Ambient snow flurries when the sky is otherwise clear. */
  flurry: number;
}

/**
 * `snowy` says whether this year's Winter brings snow (sim/seasons.ts `isSnowyWinter`, via WorldState.getSnowyWinter).
 * A mild Winter has no snow cover and no flurries: it gets the frosty grade instead. Defaults to snowy.
 */
export function seasonLook(season: Season, snowy = true): SeasonLook {
  switch (season) {
    case 'Winter':
      return snowy
        ? { winter: 1, autumn: 0, frost: 0, flurry: WINTER_FLURRY }
        : { winter: 0, autumn: 0, frost: MILD_WINTER_FROST, flurry: 0 };
    case 'Autumn':
      return { winter: 0, autumn: 1, frost: 0, flurry: 0 };
    default:
      return { winter: 0, autumn: 0, frost: 0, flurry: 0 };
  }
}

/**
 * Rain and snow targets (0..1) for a season. `cellP` is the sim weather cells' coverage overhead. Winter precipitation is
 * snow only in a snowy Winter; a mild Winter gets rain (plus a light ambient drizzle) and never any snow.
 */
export function precipitationTargets(season: Season, snowy: boolean, cellP: number): { rain: number; snow: number } {
  if (season !== 'Winter') return { rain: cellP, snow: 0 };
  if (snowy) return { rain: 0, snow: Math.max(cellP, WINTER_FLURRY) };
  return { rain: Math.max(cellP, MILD_WINTER_DRIZZLE), snow: 0 };
}

/**
 * Season look blended across the calendar year, so a 1-hour year fades smoothly between looks instead of jumping at
 * each season boundary. `yearFrac` is 0..1 through the year (WorldState.getYearFraction; 0 = first day of Spring).
 * Autumn colour creeps in over late Summer and fades into early Winter; snow cover stays strictly inside Winter
 * (0.75..1.0), building smoothly over early Winter (0.75..0.80) and melting over late Winter (0.95..1.0) so Spring
 * (including Year 1 start and Month 1 saves) always opens green and snow-free. Without `yearFrac` this is the
 * discrete `seasonLook`. Flurries (and rain vs snow) stay tied to the sim season, because the sim's weather cells follow it.
 */
export function seasonLookAt(season: Season, yearFrac?: number, snowy = true): SeasonLook {
  const base = seasonLook(season, snowy);
  if (yearFrac === undefined || !Number.isFinite(yearFrac)) return base;
  const y = ((yearFrac % 1) + 1) % 1;
  const autumn = smooth(0.46, 0.56, y) * (1 - smooth(0.72, 0.78, y));
  // Confine snow/frost cover strictly to Winter [0.75..1.0): builds over 0.75..0.80, holds 1.0 through 0.95,
  // and thaws smoothly over 0.95..1.0 so Spring (y = 0.0) always begins lush green with zero leftover snow.
  const winterCurve = smooth(0.75, 0.8, y) * (1 - smooth(0.95, 1.0, y));
  // The same curve drives the snow cover of a snowy winter or the frosty grade of a mild one: a winter is one or the other.
  if (!snowy) return { winter: 0, autumn, frost: winterCurve * MILD_WINTER_FROST, flurry: base.flurry };
  return { winter: winterCurve, autumn, frost: 0, flurry: base.flurry };
}

/** 0..1 bell centred on dawn (day fraction ~0.2). */
export function dawnFactor(dayTime: number): number {
  const m = ((dayTime % 1) + 1) % 1;
  if (m <= 0.07 || m >= 0.36) return 0;
  return smooth(0.07, 0.17, m) * (1 - smooth(0.24, 0.36, m));
}

/**
 * Storm-only intensity (0..1) at a world point from the sim's weather cells (`c.type === 'storm'`).
 * Rain cells without thunder return 0.
 */
export function stormIntensityAt(cells: readonly WeatherCell[] | undefined, x: number, z: number, reach: number): number {
  if (!cells) return 0;
  let best = 0;
  for (const c of cells) {
    if (c.type !== 'storm') continue;
    const fadeOut = clamp01(c.duration / 3);
    const fadeIn = clamp01((c.maxDuration - c.duration) / 2);
    const d = Math.hypot(c.x - x, c.y - z);
    const cover = 1 - smooth(c.radius * 0.6, c.radius + reach, d);
    const k = cover * fadeIn * fadeOut;
    if (k > best) best = k;
  }
  return best;
}

export interface DisasterAtmosphereState {
  snowBoost: number;
  rainBoost: number;
  stormBoost: number;
  windBoost: number;
  fogBoost: number;
  heatwave: number;
  swell: number;
  quakeShake: number;
  whiteout: number;
}

/**
 * Pure disaster atmosphere driver reading `state.activeDisaster` across warning -> impact -> recovery.
 */
export function computeDisasterAtmosphere(
  activeDisaster: TelegraphedDisaster | null | undefined,
  dayTime: number,
  nightFactor: number
): DisasterAtmosphereState {
  if (!activeDisaster) {
    return {
      snowBoost: 0,
      rainBoost: 0,
      stormBoost: 0,
      windBoost: 0,
      fogBoost: 0,
      heatwave: 0,
      swell: 0,
      quakeShake: 0,
      whiteout: 0,
    };
  }
  const st = activeDisaster.stage;
  const rem = activeDisaster.ticksRemainingInStage;
  const warnTot = Math.max(1, activeDisaster.warningTicksTotal || 1);
  const recTot = Math.max(1, activeDisaster.recoveryTicksTotal || 1);
  const warnFrac = Number.isFinite(rem) ? clamp01(1 - rem / warnTot) : 0.5;
  const recDecay = Number.isFinite(rem) ? clamp01(rem / recTot) : 0.5;
  const warnRamp = 0.25 + 0.45 * warnFrac;
  const recScale = 0.45 * recDecay;

  if (activeDisaster.kind === 'blizzard') {
    if (st === 'warning') {
      return {
        snowBoost: 0.72 * warnRamp,
        rainBoost: 0,
        stormBoost: 0,
        windBoost: 0.72 * warnRamp,
        fogBoost: 0.38 * warnRamp,
        heatwave: 0,
        swell: 0.22 * warnRamp,
        quakeShake: 0,
        whiteout: 0.52 * warnRamp,
      };
    }
    if (st === 'impact') {
      return { snowBoost: 1.0, rainBoost: 0, stormBoost: 0, windBoost: 1.0, fogBoost: 0.58, heatwave: 0, swell: 0.35, quakeShake: 0, whiteout: 1.0 };
    }
    return {
      snowBoost: 0.7 * recScale,
      rainBoost: 0,
      stormBoost: 0,
      windBoost: 0.65 * recScale,
      fogBoost: 0.35 * recScale,
      heatwave: 0,
      swell: 0.2 * recScale,
      quakeShake: 0,
      whiteout: 0.5 * recScale,
    };
  }
  if (activeDisaster.kind === 'heatwave') {
    const m = ((dayTime % 1) + 1) % 1;
    const dayArc = Math.sin(clamp01((m - 0.15) / 0.7) * Math.PI);
    const midday = (1 - clamp01(nightFactor)) * (0.4 + 0.6 * dayArc);
    const intensity = st === 'impact' ? 1.0 : st === 'warning' ? 0.85 * warnRamp : 0.75 * recScale;
    return {
      snowBoost: 0,
      rainBoost: 0,
      stormBoost: 0,
      windBoost: 0,
      fogBoost: 0,
      heatwave: clamp01(intensity * midday),
      swell: 0,
      quakeShake: 0,
      whiteout: 0,
    };
  }
  if (activeDisaster.kind === 'hurricane') {
    if (st === 'warning') {
      return {
        snowBoost: 0,
        rainBoost: 0.88 * warnRamp,
        stormBoost: 0.88 * warnRamp,
        windBoost: 0.96 * warnRamp,
        fogBoost: 0.34 * warnRamp,
        heatwave: 0,
        swell: 0.92 * warnRamp,
        quakeShake: 0,
        whiteout: 0,
      };
    }
    if (st === 'impact') {
      return { snowBoost: 0, rainBoost: 1.0, stormBoost: 1.0, windBoost: 1.0, fogBoost: 0.44, heatwave: 0, swell: 1.0, quakeShake: 0, whiteout: 0 };
    }
    return {
      snowBoost: 0,
      rainBoost: 0.7 * recScale,
      stormBoost: 0.45 * recScale,
      windBoost: 0.8 * recScale,
      fogBoost: 0.35 * recScale,
      heatwave: 0,
      swell: 0.85 * recScale,
      quakeShake: 0,
      whiteout: 0,
    };
  }
  // earthquake: progressive warning buildup, full impact, decaying aftershocks in recovery
  const quake = st === 'impact' ? 1.0 : st === 'warning' ? 0.45 * warnRamp : 0.38 * recScale;
  return {
    snowBoost: 0,
    rainBoost: 0,
    stormBoost: 0,
    windBoost: 0,
    fogBoost: st === 'impact' ? 0.15 : st === 'recovery' ? 0.08 * recScale : 0,
    heatwave: 0,
    swell: 0,
    quakeShake: quake,
    whiteout: 0,
  };
}

/**
 * Deterministic double-pulse lightning flash envelope (0..1) driven by `timeSec` and `stormIntensity`.
 * Returns 0 when `stormIntensity < 0.15`. Produces occasional primary + afterflash bolts without per-frame RNG state.
 */
export function lightningFlashEnvelope(timeSec: number, stormIntensity: number): number {
  if (!Number.isFinite(timeSec) || !Number.isFinite(stormIntensity) || stormIntensity < 0.15) return 0;
  const s = clamp01(stormIntensity);
  const period = 9.0 - 3.5 * s;
  const slot = Math.floor(timeSec / period);
  const u = timeSec - slot * period;
  const hRaw = Math.sin(slot * 127.1 + 311.7) * 43758.5453;
  const h = hRaw - Math.floor(hRaw);
  if (h > 0.35 + 0.65 * s) return 0;
  const t0 = 0.8 + h * (period - 1.6);
  const dt = u - t0;
  if (dt < 0 || dt > 0.32) return 0;
  const primary = dt <= 0.16 ? Math.exp(-dt * 24) * smooth(0, 0.015, dt) : 0;
  const secondary = dt >= 0.18 && dt <= 0.3 ? 0.68 * Math.exp(-(dt - 0.18) * 30) * smooth(0.18, 0.195, dt) : 0;
  return clamp01(Math.max(primary, secondary) * (0.55 + 0.45 * s));
}

/**
 * Deterministic topology hash over water and canal tiles so ordinary inland edits do not
 * force a rebuild of the GPU coastal mist proximity texture.
 */
export function hashWaterAndCanals(tiles: Tile[][]): number {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  let hash = 0x811c9dc5;
  hash = Math.imul(hash ^ h, 0x01000193);
  hash = Math.imul(hash ^ w, 0x01000193);
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    if (!row) continue;
    let word = 0;
    let bit = 0;
    for (let x = 0; x < w; x++) {
      const t = row[x];
      if (t && (isWaterTile(t) || t.structure === 'canal' || t.structure === 'canal_footbridge')) {
        word |= 1 << bit;
      }
      if (++bit === 31) {
        hash = Math.imul(hash ^ word, 0x01000193);
        word = 0;
        bit = 0;
      }
    }
    if (bit > 0) hash = Math.imul(hash ^ word, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Builds an 8-bit proximity field (`0..255`) marking water tiles and canals (`255`) with a soft 2-pass blur
 * tapering to `0` ~6–8 tiles inland, so dawn coastal/river mist hugs harbors, bays, and waterways.
 */
export function buildWaterProximityField(tiles: Tile[][]): { data: Uint8Array<ArrayBuffer>; width: number; height: number } {
  const height = tiles.length;
  const width = tiles[0]?.length ?? 0;
  if (width <= 0 || height <= 0) return { data: new Uint8Array(new ArrayBuffer(1)), width: 1, height: 1 };
  const n = width * height;
  const raw = new Float32Array(n);
  const tmp = new Float32Array(n);
  const blurred = new Float32Array(n);
  for (let y = 0; y < height; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = 0; x < width; x++) {
      const t = row[x];
      if (t && (isWaterTile(t) || t.structure === 'canal' || t.structure === 'canal_footbridge')) {
        raw[y * width + x] = 1;
      }
    }
  }
  const R = 3;
  const blurPass = (src: Float32Array, dst: Float32Array): void => {
    for (let y = 0; y < height; y++) {
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        const x0 = Math.max(0, x - R);
        const x1 = Math.min(width - 1, x + R);
        for (let ix = x0; ix <= x1; ix++) {
          sum += src[rowOff + ix];
          cnt++;
        }
        tmp[rowOff + x] = sum / cnt;
      }
    }
    for (let y = 0; y < height; y++) {
      const y0 = Math.max(0, y - R);
      const y1 = Math.min(height - 1, y + R);
      for (let x = 0; x < width; x++) {
        let sum = 0;
        let cnt = 0;
        for (let iy = y0; iy <= y1; iy++) {
          sum += tmp[iy * width + x];
          cnt++;
        }
        dst[y * width + x] = sum / cnt;
      }
    }
  };
  blurPass(raw, blurred);
  blurPass(blurred, tmp);
  const data = new Uint8Array(new ArrayBuffer(n));
  for (let i = 0; i < n; i++) {
    const v = Math.max(raw[i], Math.min(1, tmp[i] * 1.45));
    data[i] = Math.round(clamp01(v) * 255);
  }
  return { data, width, height };
}

// ---------------------------------------------------------------------------------------------
// Particle shaders
// ---------------------------------------------------------------------------------------------

/**
 * Shared vertex prelude: place a particle in the screen-aligned slab. (sx, sg) is the particle's
 * screen position on the ground plane, h its height above ground; the world point is the ground point
 * under that screen position lifted by h, so particles are depth-tested and hide behind buildings.
 */
const SLAB = `
uniform vec3 uCamPos;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uFwd;
uniform vec2 uHalf;
uniform float uTime;
uniform float uGroundY;
uniform float uHeight;
vec3 slabPoint(vec3 s, float h) {
  float sx = (s.x - 0.5) * 2.0 * uHalf.x * 1.04;
  float sg = mix(-uHalf.y - 0.87 * uHeight - 1.0, uHalf.y + 2.0, s.z);
  vec3 p0 = uCamPos + uRight * sx + uUp * sg;
  float t = (uGroundY - p0.y) / uFwd.y;
  return p0 + uFwd * t + vec3(0.0, h, 0.0);
}`;

const RAIN_VERT = `
${SLAB}
attribute vec4 aSeed;
attribute float aEnd;
uniform float uFall;
uniform float uLen;
uniform vec2 uWind;
uniform float uAmount;
varying float vA;
void main() {
  if (aSeed.w > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vA = 0.0; return; }
  float sp = uFall * (0.85 + 0.3 * fract(aSeed.x * 37.0));
  float h = fract(aSeed.y - uTime * sp / uHeight) * uHeight;
  vec3 p = slabPoint(aSeed.xyz, h);
  p.xz += uWind * (h / uHeight);
  vec3 dir = normalize(vec3(uWind.x * 0.5, -1.0, uWind.y * 0.5));
  p -= dir * uLen * aEnd * (0.8 + 0.4 * aSeed.x);
  vA = pow(1.0 - aEnd, 1.7) * smoothstep(0.0, 1.1, h) * smoothstep(uHeight, uHeight - 1.8, h);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const RAIN_FRAG = `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
void main() { gl_FragColor = vec4(uColor, uAlpha * vA); }`;

const SNOW_VERT = `
${SLAB}
attribute vec4 aSeed;
uniform float uFall;
uniform float uAmount;
uniform float uPx;
uniform vec2 uWind;
varying float vA;
void main() {
  if (aSeed.w > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; return; }
  float sp = uFall * (0.7 + 0.6 * fract(aSeed.w * 13.7));
  float ph = aSeed.y - uTime * sp / uHeight;
  float h = fract(ph) * uHeight;
  vec3 p = slabPoint(aSeed.xyz, h);
  float sw = uTime * (0.5 + aSeed.x) + aSeed.z * 40.0;
  p.x += sin(sw) * 0.35 + uWind.x * (h / uHeight);
  p.z += cos(sw * 0.8) * 0.35 + uWind.y * (h / uHeight);
  gl_PointSize = uPx * (0.7 + 0.8 * fract(aSeed.x * 91.7));
  float slabFade = smoothstep(0.0, 1.2, h) * smoothstep(uHeight, uHeight - 1.6, h);
  vA = (0.55 + 0.45 * fract(aSeed.z * 57.3)) * slabFade;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const SNOW_FRAG = `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float d = length(c) * 2.0;
  float a = 1.0 - smoothstep(0.35, 1.0, d);
  if (a < 0.02) discard;
  gl_FragColor = vec4(uColor, a * vA * uAlpha);
}`;

const FOG_VERT = `
varying vec3 vP;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FOG_FRAG = `
uniform float uTime;
uniform float uAmount;
uniform float uWind;
uniform vec3 uColor;
uniform vec3 uCenter;
uniform float uRadius;
uniform float uSeed;
uniform sampler2D uWaterMask;
uniform vec2 uMapSize;
uniform float uMistCoast;
varying vec3 vP;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h2(i),h2(i+vec2(1.0,0.0)),f.x), mix(h2(i+vec2(0.0,1.0)),h2(i+vec2(1.0,1.0)),f.x), f.y); }
void main() {
  float windDrift = 1.0 + uWind * 3.5;
  vec2 q0 = vP.xz * vec2(0.045, 0.07) + vec2(uTime * 0.012 * (1.0 + uSeed) * windDrift, uTime * 0.004 * windDrift) + uSeed * 9.3;
  vec2 q = q0 + vec2(n2(q0 * 0.65 + 1.7), n2(q0 * 0.65 - 3.2)) * 0.6;
  float n = n2(q) * 0.55 + n2(q * 2.7 + 4.1) * 0.3 + n2(q * 6.1 - 2.3) * 0.15;
  float bank = smoothstep(0.38, 0.78, n);
  float edge = 1.0 - smoothstep(uRadius * 0.55, uRadius, length(vP.xz - uCenter.xz));
  float waterM = texture2D(uWaterMask, clamp(vP.xz / max(uMapSize, vec2(1.0)), 0.0, 1.0)).r;
  float coastSoft = smoothstep(0.28, 0.82, waterM);
  float coastEnv = mix(1.0, 0.14 + 0.86 * mix(smoothstep(0.05, 0.65, waterM), coastSoft, step(0.2, vP.y)), uMistCoast);
  float a = bank * edge * coastEnv * uAmount * 0.55;
  if (a < 0.003) discard;
  gl_FragColor = vec4(uColor, a);
}`;

function makeSeedGeometry(count: number, perItem: 1 | 2): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const verts = count * perItem;
  const seed = new Float32Array(verts * 4);
  const end = new Float32Array(verts);
  const pos = new Float32Array(verts * 3); // unused by the shader but required by three
  // Deterministic LCG so tests/captures are reproducible.
  let s = 1234567;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < count; i++) {
    const x = rnd(), y = rnd(), z = rnd();
    // aSeed.w doubles as a stable "rank" so the first N particles are the ones shown at intensity N/count.
    const w = (i + 0.5) / count;
    for (let k = 0; k < perItem; k++) {
      const o = (i * perItem + k) * 4;
      seed[o] = x;
      seed[o + 1] = y;
      seed[o + 2] = z;
      seed[o + 3] = w;
      end[i * perItem + k] = k;
    }
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
  g.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  return g;
}

export interface WeatherFrame {
  camera: THREE.OrthographicCamera;
  target: THREE.Vector3;
  halfW: number;
  halfH: number;
  zoom: number;
  dpr: number;
  dayTime: number;
  nightFactor: number;
  timeSec: number;
  season: Season;
  /** 0..1 through the calendar year, for the gradual season blend (seasonLookAt). Omit for discrete looks. */
  yearFrac?: number;
  /** Whether this winter is snowy (WorldState.getSnowyWinter). Omit for snowy. Ignored when `__wx.season` forces a season. */
  snowyWinter?: boolean;
  weather: readonly WeatherCell[] | undefined;
  /** Active telegraphed disaster (blizzard, heatwave, hurricane, earthquake). */
  activeDisaster?: TelegraphedDisaster | null;
  /** World tile grid for coastal/river mist masking (optional). */
  tiles?: Tile[][];
  /** Dirty version paired with `tiles` so the water-proximity mask only rebuilds on map edits. */
  mapVersion?: number;
  /** Suppress spontaneous lightning flashes during deterministic screenshot captures or pause. */
  shotMode?: boolean;
  /** Active hurricane intensity 0..1 when a coastal hurricane hits, boosting rain & overcast. */
  hurricaneIntensity?: number;
  paused?: boolean;
}

export interface GradeSeasonUniforms {
  uAutumn?: { value: number };
  uWinterG?: { value: number };
  uWetG?: { value: number };
  uHeatwave?: { value: number };
  uGradeTime?: { value: number };
}

export class Weather3D {
  public readonly rainLines: THREE.LineSegments;
  public readonly snowPoints: THREE.Points;
  public readonly fogLayers: THREE.Mesh[] = [];
  private readonly rainMat: THREE.ShaderMaterial;
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly fogMats: THREE.ShaderMaterial[] = [];
  private lastT = NaN;
  // Smoothed state (exposed for tests / HUD).
  public rain = 0;
  public snow = 0;
  public wet = 0;
  public winter = 0;
  public frost = 0;
  public autumn = 0;
  public fog = 0;
  public overcast = 0;
  public cloud = 0;
  public lightning = 0;
  public wind = 0.24;
  public heatwave = 0;
  public swell = 0;
  public quakeShake = 0;
  private readonly fallbackWaterMask: THREE.DataTexture;
  private waterMaskTex: THREE.DataTexture | null = null;
  private waterMaskTiles: Tile[][] | null = null;
  private waterMaskVersion = -1;
  private waterMaskHash = -1;
  private waterMaskSize = new THREE.Vector2(128, 128);

  constructor(scene: THREE.Scene) {
    const slab = (): Record<string, THREE.IUniform> => ({
      uCamPos: { value: new THREE.Vector3() },
      uRight: { value: new THREE.Vector3(1, 0, 0) },
      uUp: { value: new THREE.Vector3(0, 1, 0) },
      uFwd: { value: new THREE.Vector3(0, -0.5, -0.86) },
      uHalf: { value: new THREE.Vector2(20, 12) },
      uTime: { value: 0 },
      uGroundY: { value: 0 },
      uHeight: { value: 14 },
      uAmount: { value: 0 },
      uColor: { value: new THREE.Color() },
      uAlpha: { value: 1 },
    });
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: RAIN_VERT,
      fragmentShader: RAIN_FRAG,
      uniforms: { ...slab(), uFall: { value: 26 }, uLen: { value: 0.95 }, uWind: { value: new THREE.Vector2(1.2, 0.4) } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.rainMat.uniforms.uColor.value.set('#c7d9ec');
    this.rainMat.uniforms.uAlpha.value = 0.28;
    this.rainLines = new THREE.LineSegments(makeSeedGeometry(RAIN_STREAKS, 2), this.rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainLines.renderOrder = 20;
    this.rainLines.name = 'wx-rain';

    this.snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: { ...slab(), uFall: { value: 1.5 }, uPx: { value: 3 }, uWind: { value: new THREE.Vector2(0.8, 0.3) } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.snowMat.uniforms.uColor.value.set('#ffffff');
    this.snowMat.uniforms.uAlpha.value = 0.9;
    this.snowPoints = new THREE.Points(makeSeedGeometry(SNOW_FLAKES, 1), this.snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.snowPoints.renderOrder = 20;
    this.snowPoints.name = 'wx-snow';

    this.fallbackWaterMask = new THREE.DataTexture(new Uint8Array([255]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType);
    this.fallbackWaterMask.magFilter = THREE.LinearFilter;
    this.fallbackWaterMask.minFilter = THREE.LinearFilter;
    this.fallbackWaterMask.needsUpdate = true;

    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    [0.1, 0.34].forEach((y, i) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: FOG_VERT,
        fragmentShader: FOG_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uAmount: { value: 0 },
          uWind: { value: 0 },
          uColor: { value: new THREE.Color('#f2dccf') },
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 60 },
          uSeed: { value: i * 0.37 },
          uWaterMask: { value: this.fallbackWaterMask },
          uMapSize: { value: this.waterMaskSize },
          uMistCoast: { value: 0 },
        },
        transparent: true,
        depthWrite: false,
        fog: false,
      });
      const mesh = new THREE.Mesh(plane, m);
      mesh.position.y = y;
      mesh.frustumCulled = false;
      mesh.visible = false;
      mesh.renderOrder = 10 + i;
      mesh.name = `wx-fog-${i}`;
      this.fogMats.push(m);
      this.fogLayers.push(mesh);
      scene.add(mesh);
    });
    scene.add(this.rainLines);
    scene.add(this.snowPoints);
  }

  /**
   * Advances the weather one frame. Returns the overcast amount (0..1) so the renderer can soften the sun.
   * `grade` receives the seasonal grade uniforms when present.
   */
  public update(f: WeatherFrame, grade?: GradeSeasonUniforms): number {
    const dt = Number.isFinite(this.lastT) ? Math.min(0.25, Math.max(0, f.timeSec - this.lastT)) : 1;
    this.lastT = f.timeSec;
    const dbg = (globalThis as { __wx?: WeatherDebugOverride }).__wx;
    const season = dbg?.season ?? f.season;
    // A debug-forced season always shows its snowy look, so `__wx` can still force snow.
    const snowy = dbg?.season ? true : f.snowyWinter !== false;
    const look = seasonLookAt(season, dbg?.season ? undefined : f.yearFrac, snowy);
    const reach = 0.55 * Math.max(f.halfW, f.halfH) + 4;
    const dis = computeDisasterAtmosphere(f.activeDisaster, f.dayTime, f.nightFactor);
    const cellP = precipitationAt(f.weather, f.target.x, f.target.z, reach);
    const stormP = Math.max(
      stormIntensityAt(f.weather, f.target.x, f.target.z, reach),
      dis.stormBoost,
      clamp01(f.hurricaneIntensity ?? 0)
    );
    this.lightning =
      dbg?.lightning !== undefined
        ? clamp01(dbg.lightning)
        : f.shotMode || f.paused
          ? 0
          : lightningFlashEnvelope(f.timeSec, stormP);
    const isWinter = season === 'Winter';
    const targets = precipitationTargets(season, snowy, cellP);
    let rainT = Math.max(targets.rain, dis.rainBoost);
    let snowT = Math.max(targets.snow, dis.snowBoost);
    if (dis.whiteout > 0.5) rainT = 0;
    let fogT = dawnFactor(f.dayTime) * 0.9 + cellP * 0.25;
    if (dis.heatwave > 0.2) fogT *= 1 - dis.heatwave * 0.7;
    else fogT = clamp01(fogT + dis.fogBoost);
    if (dbg) {
      if (dbg.rain !== undefined) rainT = dbg.rain;
      if (dbg.snow !== undefined) snowT = dbg.snow;
      if (dbg.fog !== undefined) fogT = dbg.fog;
    }
    const k = (rate: number): number => 1 - Math.exp(-rate * dt);
    // dt==1 on first frame jumps straight to target.
    this.rain += (rainT - this.rain) * k(1.2);
    this.snow += (snowT - this.snow) * k(1.2);
    this.fog += (fogT - this.fog) * k(0.5);
    const wetT = dbg?.wet ?? Math.min(1, this.rain * 1.15 + (isWinter ? 0 : this.snow * 0));
    this.wet += (wetT - this.wet) * k(wetT > this.wet ? 0.35 : 0.05);
    const winterT = dbg?.winter ?? Math.max(look.winter, dis.whiteout * 0.92);
    this.winter += (winterT - this.winter) * k(0.6);
    this.autumn += (look.autumn - this.autumn) * k(0.6);
    this.frost += (look.frost - this.frost) * k(0.6);
    const precip = Math.max(this.rain, this.snow * 0.8, clamp01(f.hurricaneIntensity ?? 0) * 0.9);
    this.overcast = clamp01(precip * 0.85);
    const windBase = clamp01(Math.max(0.24 + this.overcast * 0.45 + this.rain * 0.35 + this.snow * 0.25, dis.windBoost));
    const windT = dis.heatwave > 0.25 && dis.windBoost <= 0 ? 0.15 : windBase;
    this.wind += (windT - this.wind) * k(1.1);
    this.heatwave += (dis.heatwave - this.heatwave) * k(1.2);
    const swellT = Math.max(dis.swell, stormP * 0.5);
    this.swell += (swellT - this.swell) * k(0.9);
    this.quakeShake += (dis.quakeShake - this.quakeShake) * k(2.4);
    const day = 1 - f.nightFactor;
    const cloudT = dbg?.cloud ?? clamp01(0.62 + this.overcast * 0.3) * day * (1 - this.overcast * 0.6);
    this.cloud = cloudT;
    setMaterialsWeather(this.winter, this.wet, cloudT, this.overcast);
    setLiveWeatherState(this.rain, this.snow);

    if (grade) {
      if (grade.uAutumn) grade.uAutumn.value = this.autumn;
      // The cool, desaturated grade serves both looks: snow-cover winter, or the mild winter's frost.
      if (grade.uWinterG) grade.uWinterG.value = Math.max(this.winter, this.frost);
      if (grade.uWetG) grade.uWetG.value = this.overcast;
      if (grade.uHeatwave) grade.uHeatwave.value = this.heatwave;
      if (grade.uGradeTime) grade.uGradeTime.value = f.timeSec;
    }

    // --- particle uniforms
    const cam = f.camera;
    const e = cam.matrixWorld.elements;
    const showRain = this.rain > 0.01;
    const showSnow = this.snow > 0.01;
    this.rainLines.visible = showRain;
    this.snowPoints.visible = showSnow;
    if (showRain || showSnow) {
      const heightRange = 14;
      const syncParticleMat = (mat: THREE.ShaderMaterial, amount: number, baseA: number): void => {
        const u = mat.uniforms;
        (u.uCamPos.value as THREE.Vector3).copy(cam.position);
        (u.uRight.value as THREE.Vector3).set(e[0], e[1], e[2]);
        (u.uUp.value as THREE.Vector3).set(e[4], e[5], e[6]);
        (u.uFwd.value as THREE.Vector3).set(-e[8], -e[9], -e[10]);
        (u.uHalf.value as THREE.Vector2).set(f.halfW, f.halfH);
        u.uTime.value = f.timeSec;
        u.uGroundY.value = f.target.y;
        u.uHeight.value = heightRange;
        u.uAmount.value = clamp01(amount);
        u.uAlpha.value = baseA * (0.35 + 0.65 * day);
      };
      if (showRain) {
        syncParticleMat(this.rainMat, this.rain, 0.28);
        (this.rainMat.uniforms.uColor.value as THREE.Color).set('#c7d9ec').lerp(_rainFlashCol, this.lightning * 0.75);
        this.rainMat.uniforms.uAlpha.value *= 1 + this.lightning * 0.85;
        this.rainMat.uniforms.uLen.value = 0.78 + this.wind * 1.1;
      }
      if (showSnow) {
        syncParticleMat(this.snowMat, this.snow, 0.76 + dis.whiteout * 0.16);
        const snowWarm = dawnFactor(f.dayTime);
        (this.snowMat.uniforms.uColor.value as THREE.Color)
          .set('#ffffff')
          .lerp(_snowDawnCol, snowWarm * 0.65)
          .lerp(_snowNightCol, f.nightFactor * 0.85);
      }
      this.rainMat.uniforms.uWind.value.set(1.2 + this.rain * 1.5 + this.wind * 3.8, 0.4 + this.wind * 1.4);
      this.snowMat.uniforms.uWind.value.set(0.8 + this.wind * 5.2, 0.3 + this.wind * 1.8);
      this.snowMat.uniforms.uFall.value = 1.5 + this.wind * 2.6;
      // Flake size in device pixels, a touch larger when zoomed in.
      this.snowMat.uniforms.uPx.value = Math.max(2, f.dpr * (2.1 + 1.2 * Math.min(2.2, f.zoom) + dis.whiteout * 0.8));
    }

    // --- fog
    const fogOn = this.fog > 0.01;
    if (fogOn && f.tiles && (f.tiles !== this.waterMaskTiles || (f.mapVersion ?? -1) !== this.waterMaskVersion)) {
      this.waterMaskTiles = f.tiles;
      this.waterMaskVersion = f.mapVersion ?? -1;
      const wh = hashWaterAndCanals(f.tiles);
      if (!this.waterMaskTex || wh !== this.waterMaskHash) {
        this.waterMaskHash = wh;
        const field = buildWaterProximityField(f.tiles);
        this.waterMaskSize.set(field.width, field.height);
        this.waterMaskTex?.dispose();
        const tex = new THREE.DataTexture(field.data, field.width, field.height, THREE.RedFormat, THREE.UnsignedByteType);
        tex.magFilter = THREE.LinearFilter;
        tex.minFilter = THREE.LinearFilter;
        tex.wrapS = THREE.ClampToEdgeWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        tex.needsUpdate = true;
        this.waterMaskTex = tex;
      }
    }
    const maskTex = this.waterMaskTex ?? this.fallbackWaterMask;
    const mistCoast = f.tiles ? clamp01(1 - Math.max(stormP * 0.65, dis.whiteout, dis.quakeShake * 0.85)) : 0;
    for (let i = 0; i < this.fogLayers.length; i++) {
      const m = this.fogLayers[i];
      m.visible = fogOn;
      if (!fogOn) continue;
      const radius = Math.max(60, Math.hypot(f.halfW, 2 * f.halfH) * 1.25);
      m.scale.set(radius * 2.4, 1, radius * 2.4);
      m.position.x = f.target.x;
      m.position.z = f.target.z;
      const u = this.fogMats[i].uniforms;
      u.uTime.value = f.timeSec;
      u.uAmount.value = this.fog * (i === 0 ? 1 : 0.7);
      u.uWind.value = this.wind;
      u.uRadius.value = radius;
      u.uWaterMask.value = maskTex;
      u.uMistCoast.value = mistCoast;
      (u.uCenter.value as THREE.Vector3).copy(f.target);
      // Dawn: peach-warm banks; rain mist: cool grey; night: dark; storm lightning briefly illuminates mist.
      const warm = dawnFactor(f.dayTime);
      (u.uColor.value as THREE.Color)
        .set('#cfd9e4')
        .lerp(_peach, warm)
        .lerp(_blizzardMist, dis.whiteout * 0.85)
        .multiplyScalar(0.25 + 0.75 * day)
        .lerp(_lightningTint, this.lightning * 0.55);
    }
    return this.overcast;
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    this.snowPoints.geometry.dispose();
    this.rainMat.dispose();
    this.snowMat.dispose();
    this.fogLayers[0]?.geometry.dispose();
    for (const m of this.fogMats) m.dispose();
    this.waterMaskTex?.dispose();
    this.fallbackWaterMask.dispose();
  }
}

const _peach = new THREE.Color('#f6d3c0');
const _blizzardMist = new THREE.Color('#e8f1fb');
const _lightningTint = new THREE.Color('#d8e8ff');
const _rainFlashCol = new THREE.Color('#eef6ff');
const _snowDawnCol = new THREE.Color('#ffe8cf');
const _snowNightCol = new THREE.Color('#98b4dc');
