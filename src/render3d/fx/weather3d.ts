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
import type { Season, WeatherCell, WorldClimate } from '../../types.ts';
import { getClimateVegetationPalette } from '../climatePalettes.ts';
import { setMaterialsWeather } from '../materials3d.ts';

export interface WeatherDebugOverride {
  season?: Season;
  rain?: number;
  snow?: number;
  fog?: number;
  wet?: number;
  winter?: number;
  cloud?: number;
  blossom?: number;
  leaves?: number;
}

export const RAIN_STREAKS = 4200;
export const SNOW_FLAKES = 3600;
export const PETAL_FLAKES = 750;
export const LEAF_FLAKES = 650;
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
  /** 0..1 Spring cherry-blossom drifting petals target. */
  blossom: number;
  /** 0..1 Autumn drifting leaf fall target. */
  leaves: number;
}

/**
 * `snowy` says whether this year's Winter brings snow (sim/seasons.ts `isSnowyWinter`, via WorldState.getSnowyWinter).
 * A mild Winter has no snow cover and no flurries: it gets the frosty grade instead. Defaults to snowy.
 */
export function seasonLook(season: Season, snowy = true): SeasonLook {
  switch (season) {
    case 'Winter':
      return snowy
        ? { winter: 1, autumn: 0, frost: 0, flurry: WINTER_FLURRY, blossom: 0, leaves: 0 }
        : { winter: 0, autumn: 0, frost: MILD_WINTER_FROST, flurry: 0, blossom: 0, leaves: 0 };
    case 'Autumn':
      return { winter: 0, autumn: 1, frost: 0, flurry: 0, blossom: 0, leaves: 0.62 };
    case 'Spring':
      return { winter: 0, autumn: 0, frost: 0, flurry: 0, blossom: 0.56, leaves: 0 };
    default:
      return { winter: 0, autumn: 0, frost: 0, flurry: 0, blossom: 0, leaves: 0 };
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
  // Cherry blossoms drift through Spring [0.0..0.24) and taper cleanly before Summer (y = 0.25).
  const blossom = (1 - smooth(0.18, 0.245, y)) * (season === 'Spring' ? 0.56 : 0);
  // Autumn leaves swirl through Autumn [0.50..0.75) and taper cleanly before Winter snow.
  const leaves = smooth(0.49, 0.54, y) * (1 - smooth(0.71, 0.755, y)) * (season === 'Autumn' ? 0.62 : 0);
  if (!snowy) return { winter: 0, autumn, frost: winterCurve * MILD_WINTER_FROST, flurry: base.flurry, blossom, leaves };
  return { winter: winterCurve, autumn, frost: 0, flurry: base.flurry, blossom, leaves };
}

/** 0..1 bell centred on dawn (day fraction ~0.2). */
export function dawnFactor(dayTime: number): number {
  const m = ((dayTime % 1) + 1) % 1;
  if (m <= 0.07 || m >= 0.36) return 0;
  return smooth(0.07, 0.17, m) * (1 - smooth(0.24, 0.36, m));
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
  vA = 1.0 - 0.55 * aEnd;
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
  vA = 0.55 + 0.45 * fract(aSeed.z * 57.3);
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

const PETAL_VERT = `
${SLAB}
attribute vec4 aSeed;
uniform float uFall;
uniform float uAmount;
uniform float uPx;
uniform vec2 uWind;
varying float vA;
varying float vSpin;
varying float vTint;
void main() {
  if (aSeed.w > uAmount) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; vA = 0.0; vSpin = 0.0; vTint = 0.0; return; }
  float sp = uFall * (0.65 + 0.55 * fract(aSeed.w * 17.3));
  float ph = aSeed.y - uTime * sp / uHeight;
  float h = fract(ph) * uHeight;
  vec3 p = slabPoint(aSeed.xyz, h);
  float sw = uTime * (1.1 + aSeed.x * 0.9) + aSeed.z * 36.0;
  p.x += sin(sw) * 0.65 + sin(sw * 0.45 + aSeed.y * 8.0) * 0.3 + uWind.x * (h / uHeight);
  p.z += cos(sw * 0.78) * 0.55 + uWind.y * (h / uHeight);
  gl_PointSize = uPx * (0.75 + 0.7 * fract(aSeed.x * 83.1));
  vA = 0.62 + 0.38 * fract(aSeed.z * 43.7);
  vSpin = uTime * (1.8 + 1.4 * fract(aSeed.y * 19.7)) + aSeed.x * 12.56;
  vTint = fract(aSeed.z * 31.1);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;

const PETAL_FRAG = `
uniform vec3 uColor;
uniform float uAlpha;
varying float vA;
varying float vSpin;
varying float vTint;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float cs = cos(vSpin), sn = sin(vSpin);
  vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
  float d = length(vec2(r.x * 1.45, r.y * 2.5));
  float a = 1.0 - smoothstep(0.55, 1.0, d);
  if (a < 0.02) discard;
  vec3 col = mix(uColor, vec3(1.0, 0.93, 0.97), 0.25 + 0.35 * vTint);
  gl_FragColor = vec4(col, a * vA * uAlpha);
}`;

const LEAF_FRAG = `
uniform float uAlpha;
varying float vA;
varying float vSpin;
varying float vTint;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float cs = cos(vSpin), sn = sin(vSpin);
  vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
  // Crisp tapered autumn leaf silhouette (lobed diamond-ellipse)
  float d = abs(r.x) * 1.7 + abs(r.y) * 2.4 + length(r) * 0.65;
  float a = 1.0 - smoothstep(0.62, 0.98, d);
  if (a < 0.02) discard;
  vec3 gold = vec3(0.95, 0.72, 0.16);
  vec3 orange = vec3(0.89, 0.44, 0.14);
  vec3 crimson = vec3(0.79, 0.23, 0.16);
  vec3 col = vTint < 0.45 ? mix(gold, orange, vTint / 0.45) : mix(orange, crimson, (vTint - 0.45) / 0.55);
  gl_FragColor = vec4(col, a * vA * uAlpha);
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
uniform vec3 uColor;
uniform vec3 uCenter;
uniform float uRadius;
uniform float uSeed;
varying vec3 vP;
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h2(i),h2(i+vec2(1.0,0.0)),f.x), mix(h2(i+vec2(0.0,1.0)),h2(i+vec2(1.0,1.0)),f.x), f.y); }
void main() {
  vec2 q = vP.xz * vec2(0.045, 0.07) + vec2(uTime * 0.012 * (1.0 + uSeed), uTime * 0.004) + uSeed * 9.3;
  float n = n2(q) * 0.55 + n2(q * 2.7 + 4.1) * 0.3 + n2(q * 6.1 - 2.3) * 0.15;
  float bank = smoothstep(0.42, 0.72, n);
  float edge = 1.0 - smoothstep(uRadius * 0.55, uRadius, length(vP.xz - uCenter.xz));
  float a = bank * edge * uAmount * 0.55;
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
  /** World climate/biome palette (scales seasonal petals and autumn leaf fall). */
  climate?: WorldClimate;
  weather: readonly WeatherCell[] | undefined;
}

export interface GradeSeasonUniforms {
  uAutumn?: { value: number };
  uWinterG?: { value: number };
  uWetG?: { value: number };
}

export class Weather3D {
  public readonly rainLines: THREE.LineSegments;
  public readonly snowPoints: THREE.Points;
  public readonly petalPoints: THREE.Points;
  public readonly leafPoints: THREE.Points;
  public readonly fogLayers: THREE.Mesh[] = [];
  private readonly rainMat: THREE.ShaderMaterial;
  private readonly snowMat: THREE.ShaderMaterial;
  private readonly petalMat: THREE.ShaderMaterial;
  private readonly leafMat: THREE.ShaderMaterial;
  private readonly fogMats: THREE.ShaderMaterial[] = [];
  private lastT = NaN;
  // Smoothed state (exposed for tests / HUD).
  public rain = 0;
  public snow = 0;
  public wet = 0;
  public winter = 0;
  public frost = 0;
  public autumn = 0;
  public blossom = 0;
  public leaves = 0;
  public fog = 0;
  public overcast = 0;
  public cloud = 0;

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

    this.petalMat = new THREE.ShaderMaterial({
      vertexShader: PETAL_VERT,
      fragmentShader: PETAL_FRAG,
      uniforms: { ...slab(), uFall: { value: 0.72 }, uPx: { value: 3.4 }, uWind: { value: new THREE.Vector2(2.4, 0.9) } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.petalMat.uniforms.uColor.value.set('#ffb7ce');
    this.petalMat.uniforms.uAlpha.value = 0.68;
    this.petalPoints = new THREE.Points(makeSeedGeometry(PETAL_FLAKES, 1), this.petalMat);
    this.petalPoints.frustumCulled = false;
    this.petalPoints.visible = false;
    this.petalPoints.renderOrder = 20;
    this.petalPoints.name = 'wx-petals';

    this.leafMat = new THREE.ShaderMaterial({
      vertexShader: PETAL_VERT,
      fragmentShader: LEAF_FRAG,
      uniforms: { ...slab(), uFall: { value: 0.92 }, uPx: { value: 4.2 }, uWind: { value: new THREE.Vector2(2.9, 1.1) } },
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    this.leafMat.uniforms.uAlpha.value = 0.78;
    this.leafPoints = new THREE.Points(makeSeedGeometry(LEAF_FLAKES, 1), this.leafMat);
    this.leafPoints.frustumCulled = false;
    this.leafPoints.visible = false;
    this.leafPoints.renderOrder = 20;
    this.leafPoints.name = 'wx-leaves';

    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    [0.1, 0.34].forEach((y, i) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: FOG_VERT,
        fragmentShader: FOG_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uAmount: { value: 0 },
          uColor: { value: new THREE.Color('#f2dccf') },
          uCenter: { value: new THREE.Vector3() },
          uRadius: { value: 60 },
          uSeed: { value: i * 0.37 },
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
    scene.add(this.petalPoints);
    scene.add(this.leafPoints);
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
    const cellP = precipitationAt(f.weather, f.target.x, f.target.z, reach);
    const isWinter = season === 'Winter';
    const targets = precipitationTargets(season, snowy, cellP);
    let rainT = targets.rain;
    let snowT = targets.snow;
    let fogT = dawnFactor(f.dayTime) * 0.9 + cellP * 0.25;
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
    const winterT = dbg?.winter ?? look.winter;
    this.winter += (winterT - this.winter) * k(0.6);
    this.autumn += (look.autumn - this.autumn) * k(0.6);
    const vPal = getClimateVegetationPalette(f.climate);
    const blossomT =
      dbg?.blossom !== undefined ? clamp01(dbg.blossom) : this.rain > 0.25 ? 0 : look.blossom * vPal.blossomWeight;
    const leavesT =
      dbg?.leaves !== undefined ? clamp01(dbg.leaves) : this.rain > 0.25 ? 0 : look.leaves * vPal.autumnLeafWeight;
    this.blossom += (blossomT - this.blossom) * k(0.8);
    this.leaves += (leavesT - this.leaves) * k(0.8);
    this.frost += (look.frost - this.frost) * k(0.6);
    const precip = Math.max(this.rain, this.snow * 0.8);
    this.overcast = clamp01(precip * 0.85);
    const day = 1 - f.nightFactor;
    const cloudT = dbg?.cloud ?? clamp01(0.62 + this.overcast * 0.3) * day * (1 - this.overcast * 0.6);
    this.cloud = cloudT;
    setMaterialsWeather(this.winter, this.wet, cloudT);

    if (grade) {
      if (grade.uAutumn) grade.uAutumn.value = this.autumn;
      // The cool, desaturated grade serves both looks: snow-cover winter, or the mild winter's frost.
      if (grade.uWinterG) grade.uWinterG.value = Math.max(this.winter, this.frost);
      if (grade.uWetG) grade.uWetG.value = this.overcast;
    }

    // --- particle uniforms
    const cam = f.camera;
    const e = cam.matrixWorld.elements;
    const showRain = this.rain > 0.01;
    const showSnow = this.snow > 0.01;
    const showPetals = this.blossom > 0.01;
    const showLeaves = this.leaves > 0.01;
    this.rainLines.visible = showRain;
    this.snowPoints.visible = showSnow;
    this.petalPoints.visible = showPetals;
    this.leafPoints.visible = showLeaves;
    if (showRain || showSnow || showPetals || showLeaves) {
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
      if (showRain) syncParticleMat(this.rainMat, this.rain, 0.28);
      if (showSnow) syncParticleMat(this.snowMat, this.snow, 0.76);
      if (showPetals) syncParticleMat(this.petalMat, this.blossom, 0.68);
      if (showLeaves) syncParticleMat(this.leafMat, this.leaves, 0.78);
      this.rainMat.uniforms.uWind.value.set(1.2 + this.rain * 1.5, 0.4);
      // Flake size in device pixels, a touch larger when zoomed in.
      this.snowMat.uniforms.uPx.value = Math.max(2, f.dpr * (2.1 + 1.2 * Math.min(2.2, f.zoom)));
      this.petalMat.uniforms.uPx.value = Math.max(2.4, f.dpr * (2.6 + 1.2 * Math.min(2.0, f.zoom)));
      this.leafMat.uniforms.uPx.value = Math.max(2.8, f.dpr * (3.1 + 1.4 * Math.min(2.0, f.zoom)));
    }

    // --- fog
    const fogOn = this.fog > 0.01;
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
      u.uRadius.value = radius;
      (u.uCenter.value as THREE.Vector3).copy(f.target);
      // Dawn: peach-warm banks; rain mist: cool grey; night: dark.
      const warm = dawnFactor(f.dayTime);
      (u.uColor.value as THREE.Color)
        .set('#cfd9e4')
        .lerp(_peach, warm)
        .multiplyScalar(0.25 + 0.75 * day);
    }
    return this.overcast;
  }

  public dispose(): void {
    this.rainLines.geometry.dispose();
    this.snowPoints.geometry.dispose();
    this.petalPoints.geometry.dispose();
    this.leafPoints.geometry.dispose();
    this.rainMat.dispose();
    this.snowMat.dispose();
    this.petalMat.dispose();
    this.leafMat.dispose();
    this.fogLayers[0]?.geometry.dispose();
    for (const m of this.fogMats) m.dispose();
  }
}

const _peach = new THREE.Color('#f6d3c0');
