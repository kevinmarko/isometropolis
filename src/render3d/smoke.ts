/**
 * Animated chimney / cooling-tower smoke. Pure data and GLSL, no three.js import (same pattern as lcdSphere.ts).
 *
 * Smoke used to be a few pale puffs baked into the chunk mesh, so every plume sat frozen forever. Now each puff is
 * tagged in the emissive batch with `SMOKE_EMIS_BASE + phase` (phase 0..1) and the chunk shader (materials3d.ts
 * `patchEmissive`) moves it on the GPU from the shared clock: it rises, drifts downwind, sways, and fades in at the
 * stack and out at the top (screen-door dither, no sorting). It also swells: the normals of smoke vertices store the
 * vertex along its (unit) normal by the puff radius, which is quantised into the integer part of the tag
 * (`SMOKE_EMIS_BASE + radiusSteps + phase`). The chunk mesh is never rebuilt and normals stay unit length.
 *
 * Emissive bands in one `aEmis` channel: < 1 windows / neon, +2 infra, +3 coloured wash, +4 night-only light, 8..9 LCD cells,
 * >= 16 smoke (this file).
 */

/** First value of the smoke band; the puff's loop phase (0..1) is the fractional part above it. */
export const SMOKE_EMIS_BASE = 16;
/** Seconds for one puff to travel from the stack mouth to where it has fully faded. */
export const SMOKE_PERIOD_SEC = 6;
/** Rise over one cycle, in world units (a tile is ~1 unit, a stack mouth sits about 0.5 up). */
export const SMOKE_RISE = 0.32;
/** Downwind drift over one cycle (world x, z). */
export const SMOKE_DRIFT: readonly [number, number] = [0.11, 0.06];
/** Sideways sway amplitude (world units), grows with age. */
export const SMOKE_SWAY = 0.014;
/** A puff swells from `SMOKE_GROW_FROM` x its baked radius at the stack mouth to `SMOKE_GROW_TO` x when it fades. */
export const SMOKE_GROW_FROM = 0.5;
export const SMOKE_GROW_TO = 1.7;
/** Puff radius is stored in whole steps of this size in the integer part of the tag. */
export const SMOKE_RADIUS_STEP = 0.005;
const SMOKE_RADIUS_MAX_STEPS = 60;

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** True when an emissive value belongs to the smoke band. */
export function isSmokeEmis(e: number): boolean {
  return e >= SMOKE_EMIS_BASE;
}

/** Loop phase (0..1) stored in a smoke emissive value (fractional part). */
export function smokePhase(e: number): number {
  const d = e - SMOKE_EMIS_BASE;
  return d - Math.floor(d);
}

/** Baked puff radius (world units) stored in a smoke emissive value (integer part, in `SMOKE_RADIUS_STEP`s). */
export function smokeRadius(e: number): number {
  return Math.floor(e - SMOKE_EMIS_BASE) * SMOKE_RADIUS_STEP;
}

/** Hash of a world position to 0..1, so neighbouring stacks do not puff in lockstep. */
export function smokeSalt(wx: number, wz: number): number {
  const s = Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

/**
 * Emissive tag for puff `i` of `n` (baked radius `radius`) on the stack at world (wx, wz): evenly spaced phases so the
 * puffs form a steady stream, offset per stack. The phase stays strictly below 1 so it never reaches the next
 * integer, which holds the radius steps.
 */
export function smokeTag(i: number, n: number, wx: number, wz: number, radius = 0.02): number {
  const ph = (i / Math.max(1, n) + smokeSalt(wx, wz)) % 1;
  const steps = Math.min(SMOKE_RADIUS_MAX_STEPS, Math.max(1, Math.round(radius / SMOKE_RADIUS_STEP)));
  return SMOKE_EMIS_BASE + steps + Math.min(0.998, ph);
}

/** Age 0..1 of a puff at clock `t` (seconds). Mirror of the vertex shader. */
export function smokeAge(t: number, phase: number): number {
  const a = t / SMOKE_PERIOD_SEC + phase;
  return a - Math.floor(a);
}

/** Opacity 0..1 at `age`: ramps in over the first 12%, holds, then dissolves over the second half. */
export function smokeOpacity(age: number): number {
  return sstep(0, 0.12, age) * (1 - sstep(0.5, 1, age));
}

/** Radius multiplier at `age`. The shader scales a puff about its centre along the radial vector stored in its normals. */
export function smokeScale(age: number): number {
  return SMOKE_GROW_FROM + (SMOKE_GROW_TO - SMOKE_GROW_FROM) * age;
}

/** World-space displacement of a puff vertex at `age` (mirror of the vertex shader, used by the tests). */
export function smokeOffset(age: number, phase: number, wind = 0.24): [number, number, number] {
  const sw = Math.sin(age * 9.4247 + phase * 40);
  const sc = Math.cos(age * 7.0 + phase * 23);
  const w = Math.max(0, Math.min(1, wind));
  const wf = 0.52 + w * 2.0;
  const sf = 0.76 + w;
  const rf = 1.0 - 0.32 * Math.max(0, (w - 0.24) / 0.76);
  return [
    SMOKE_DRIFT[0] * wf * age + SMOKE_SWAY * sf * sw * age,
    SMOKE_RISE * rf * age,
    SMOKE_DRIFT[1] * wf * age + SMOKE_SWAY * sf * sc * age,
  ];
}

/** Vertex-shader declarations; needs the shared clock as `uniform float uLcdTime` and `uniform float uWind` declared by the caller. */
export const SMOKE_GLSL_VERT_DECL = 'varying float vSmokeAge;';

/** Vertex-shader body, runs right after `#include <begin_vertex>`; `aEmis`, `uLcdTime` and `uWind` must be in scope. */
export const SMOKE_GLSL_VERT = [
  'vSmokeAge = -1.0;',
  `if (aEmis >= ${SMOKE_EMIS_BASE.toFixed(1)}) {`,
  `  float smTag = aEmis - ${SMOKE_EMIS_BASE.toFixed(1)};`,
  '  float smPh = fract(smTag);',
  `  float smR = floor(smTag) * ${SMOKE_RADIUS_STEP.toFixed(3)};`,
  `  float smAge = fract(uLcdTime / ${SMOKE_PERIOD_SEC.toFixed(1)} + smPh);`,
  '  vSmokeAge = smAge;',
  // swell: push each vertex along its outward normal by radius * (scale - 1)
  `  transformed += normalize(normal) * smR * (${SMOKE_GROW_FROM.toFixed(2)} + ${(SMOKE_GROW_TO - SMOKE_GROW_FROM).toFixed(2)} * smAge - 1.0);`,
  '  float smSw = sin(smAge * 9.4247 + smPh * 40.0);',
  '  float smSc = cos(smAge * 7.0 + smPh * 23.0);',
  '  float smWindC = clamp(uWind, 0.0, 1.0);',
  '  float smWind = 0.52 + smWindC * 2.0;',
  '  float smSway = 0.76 + smWindC;',
  '  float smRiseF = 1.0 - 0.32 * max(0.0, (smWindC - 0.24) / 0.76);',
  `  transformed += vec3(${SMOKE_DRIFT[0].toFixed(3)} * smWind * smAge + ${SMOKE_SWAY.toFixed(3)} * smSway * smSw * smAge, ${SMOKE_RISE.toFixed(3)} * smRiseF * smAge, ${SMOKE_DRIFT[1].toFixed(3)} * smWind * smAge + ${SMOKE_SWAY.toFixed(3)} * smSway * smSc * smAge);`,
  '}',
].join('\n');

export const SMOKE_GLSL_FRAG_DECL = 'varying float vSmokeAge;';

/** Fragment-shader branch: Interleaved Gradient Noise dither-fades the puff by age cleanly. */
export const SMOKE_GLSL_FRAG = [
  `if (vEmis >= ${SMOKE_EMIS_BASE.toFixed(1)}) {`,
  '  float smOp = smoothstep(0.0, 0.12, vSmokeAge) * (1.0 - smoothstep(0.5, 1.0, vSmokeAge));',
  '  float smIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
  '  if (smIgn >= smOp) discard;',
  '  vE = 0.0;',
  // a little city glow so the plume still reads at night
  '  totalEmissiveRadiance += diffuseColor.rgb * 0.2 * uNight;',
  '}',
].join('\n');
