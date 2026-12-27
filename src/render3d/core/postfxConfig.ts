import * as THREE from 'three';
import { SAFE_HDR_GLSL } from '../postfx/antialias.ts';
import { CAS_GLSL } from '../postfx/sharpen.ts';
import { perfOn } from '../perf/perfFlags.ts';
import { shadowBaseRadiusFor } from '../perf/shadowFit.ts';
import type { Quality3D } from './environmentLighting.ts';

/**
 * Final colour grade (runs after OutputPass, on display-referred sRGB values):
 * midtone saturation, gentle contrast, cool shadows / warm highlights split-tone, vignette.
 */
export const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSat: { value: 0.1 },
    uContrast: { value: 0.08 },
    uShadowTint: { value: new THREE.Color('#2c3e66') },
    uShadowAmt: { value: 0.06 },
    uHighTint: { value: new THREE.Color('#fff1d6') },
    uHighAmt: { value: 0.04 },
    uVignette: { value: 0.16 },
    uLift: { value: 0.0 },
    uNight: { value: 0.0 },
    uGold: { value: 0.0 },
    uDawn: { value: 0.0 },
    uAtmoGlow: { value: 1.0 },
    uMoonlit: { value: 0.0 }, // [gfxLight] night: land keeps a slate-teal cast, the sea and voids a deep navy
    uDusk: { value: 0.0 }, // [gfxLight] golden hour: open the shadows, keep the water blue
    uSunDir2D: { value: new THREE.Vector2(0.7, 0.7) },
    uAutumn: { value: 0.0 },
    uWinterG: { value: 0.0 },
    uWetG: { value: 0.0 },
    uHeatwave: { value: 0.0 },
    uGradeTime: { value: 0.0 },
    uSharp: { value: 0.0 },
    uTexel: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform float uSat;
uniform float uContrast;
uniform vec3 uShadowTint;
uniform float uShadowAmt;
uniform vec3 uHighTint;
uniform float uHighAmt;
uniform float uVignette;
uniform float uLift;
uniform float uNight;
uniform float uGold;
uniform float uDawn;
uniform float uAtmoGlow;
uniform float uMoonlit;
uniform float uDusk;
uniform vec2 uSunDir2D;
uniform float uAutumn;
uniform float uWinterG;
uniform float uWetG;
uniform float uHeatwave;
uniform float uGradeTime;
uniform float uSharp;
uniform vec2 uTexel;
varying vec2 vUv;
${CAS_GLSL}
${SAFE_HDR_GLSL}
const vec3 LW = vec3(0.2126, 0.7152, 0.0722);
void main() {
  vec2 gUv = vUv;
  if (uHeatwave > 0.001) {
    float edgeMask = smoothstep(0.0, 0.04, vUv.x) * smoothstep(0.0, 0.04, 1.0 - vUv.x)
      * smoothstep(0.0, 0.04, vUv.y) * smoothstep(0.0, 0.04, 1.0 - vUv.y);
    float distMask = smoothstep(0.15, 0.85, vUv.y);
    float plume = 0.65 + 0.35 * sin(vUv.x * 9.0 + vUv.y * 5.0 - uGradeTime * 1.8);
    float w1 = sin(vUv.y * 85.0 - uGradeTime * 5.8 + vUv.x * 15.0 + plume);
    float w2 = cos(vUv.y * 165.0 - uGradeTime * 9.1 - vUv.x * 27.0);
    gUv.x += (w1 * 0.65 + w2 * 0.35) * 0.00085 * edgeMask * distMask * plume * uHeatwave;
    gUv.y += (w2 * 0.55 - w1 * 0.35) * 0.00045 * edgeMask * distMask * plume * uHeatwave;
    gUv = clamp(gUv, 0.001, 0.999);
  }
  vec4 src = texture2D(tDiffuse, gUv);
  vec3 col = safeHdr(src.rgb);
  float sharpEff = uSharp * (1.0 - uHeatwave * 0.65);
  if (sharpEff > 0.0) col = safeHdr(casSharpen(tDiffuse, gUv, uTexel, sharpEff));
  float l = dot(col, LW);
  float mid = 1.0 - abs(l * 2.0 - 1.0);
  col = mix(vec3(l), col, 1.0 + uSat * (0.35 + 0.65 * mid));
  col = (col - 0.5) * (1.0 + uContrast) + 0.5;
  col = max(col, vec3(0.0));
  col += uLift * (1.0 - col) * (1.0 - smoothstep(0.0, 0.35, l));
  float dim = (1.0 - smoothstep(0.08, 0.55, l)) * uNight;
  float warm = clamp((col.r - col.b) * 5.0, 0.0, 1.0) * smoothstep(0.08, 0.3, l);
  vec3 nightTone = vec3(0.36, 0.64, 1.08);
  // [gfxLight] vegetation (green over blue) stays slate-teal, so coastline and forest edge read against the navy sea.
  if (uMoonlit > 0.0) nightTone = mix(nightTone, vec3(0.38, 0.74, 0.95), uMoonlit * smoothstep(-0.015, 0.04, col.g - col.b));
  col = mix(col, nightTone * (l * 1.02 + 0.008), dim * 0.8 * (1.0 - warm));
  // [gfxLight] deep navy floor instead of black voids (blue only, so it never turns lavender).
  if (uMoonlit > 0.0) col += vec3(0.0, 0.006, 0.022) * uMoonlit * (1.0 - smoothstep(0.0, 0.2, l));
  float goldMask = mix(0.28, 1.0, smoothstep(0.18, 0.78, l));
  float winterGoldSoften = 1.0 - 0.55 * uWinterG;
  vec3 goldTone = vec3(1.10, 0.92, mix(0.72, 0.90, uWinterG));
  // [gfxLight] blue water keeps its own light under the amber wash, and shadows are not pushed down as far.
  if (uDusk > 0.0) goldTone = mix(goldTone, vec3(1.03, 0.97, 0.9), uDusk * smoothstep(0.04, 0.25, col.b - col.r));
  col *= mix(vec3(1.0), goldTone, uGold * goldMask);
  col *= 1.0 - (0.12 * winterGoldSoften) * uGold * (1.0 - 0.8 * uDusk) * (1.0 - smoothstep(0.0, 0.5, l));
  if (uDusk > 0.0) col += vec3(0.012, 0.018, 0.034) * uDusk * (1.0 - smoothstep(0.0, 0.45, l));
  col *= mix(vec3(1.0), vec3(1.07, 0.975, 0.935), uDawn * 0.75 * uAtmoGlow); // [ad-light] was (1.04, 0.97, 0.96) * 0.65
  // Separate dawn's cool rose-lavender shadow fill from golden-hour amber
  col += vec3(0.016, 0.010, 0.032) * uDawn * uAtmoGlow * (1.0 - smoothstep(0.0, 0.48, l));
  float atmoW = (uGold * 0.068 + uDawn * 0.042) * uAtmoGlow * (1.0 - uWetG * 0.8);
  if (atmoW > 0.0005) {
    vec2 sOff = vUv - 0.5;
    float sLen = length(sOff);
    float sunAlign = smoothstep(-0.25, 1.0, dot(sLen > 1e-4 ? sOff / sLen : vec2(0.0), uSunDir2D));
    float edgeLift = smoothstep(0.12, 0.85, sLen * 1.4142);
    vec3 scatterCol = mix(vec3(1.0, 0.74, 0.76), vec3(1.0, 0.74, 0.44), clamp(uGold / max(uGold + uDawn, 1e-3), 0.0, 1.0));
    col += scatterCol * (atmoW * sunAlign * (0.35 + 0.65 * edgeLift));
  }
  col *= mix(vec3(1.0), vec3(1.07, 0.97, 0.83), uAutumn);
  float aFol = clamp((col.g - col.r) * 3.0, 0.0, 1.0) * (1.0 - smoothstep(0.85, 1.05, col.b / max(col.g, 1e-3))) * uAutumn;
  col = mix(col, vec3(mix(col.r, col.g, 0.8) * 1.05, col.g * 0.8, col.b * 0.7), aFol * 0.6);
  col = mix(col, vec3(l), uWinterG * 0.14) * mix(vec3(1.0), vec3(0.93, 0.98, 1.07), uWinterG);
  col = mix(col, vec3(l) * vec3(0.93, 0.98, 1.05), uWetG * 0.4) * (1.0 - 0.09 * uWetG);
  if (uHeatwave > 0.001) {
    float hwTone = smoothstep(0.22, 0.92, l) * (1.0 - uGold * 0.5);
    col *= mix(vec3(1.0), vec3(1.10, 0.96, 0.78), uHeatwave * hwTone * 0.72);
    col += vec3(0.045, 0.025, 0.004) * uHeatwave * smoothstep(0.38, 0.95, l) * (1.0 - uGold * 0.4);
  }
  float sw = 1.0 - smoothstep(0.0, 0.45, l);
  float hw = smoothstep(0.55, 1.0, l);
  vec3 sT = uShadowTint / max(dot(uShadowTint, LW), 1e-3);
  vec3 hT = uHighTint / max(dot(uHighTint, LW), 1e-3);
  col = mix(col, col * sT, sw * uShadowAmt * 2.0 * (1.0 - warm * uNight));
  col = mix(col, col * hT, hw * uHighAmt * 2.0);
  vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
  float v = smoothstep(0.25, 0.85, length(d) * 1.4142);
  col *= 1.0 - uVignette * v;
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  col += n / 255.0;
  gl_FragColor = vec4(clamp(safeHdr(col), 0.0, 1.0), src.a);
}`,
};

export function computeTierRendererDpr(quality: Quality3D, dpr: number): number {
  if (quality === 'high') {
    return perfOn('adaptiveRes') ? Math.min(Math.max(1, dpr), 2) : Math.min(dpr, 1.25);
  }
  return Math.min(dpr, 1.5);
}

export function computeTierComposerDpr(quality: Quality3D, dpr: number, highRes: () => number): number {
  if (quality === 'high') return perfOn('adaptiveRes') ? highRes() : 1;
  return Math.min(dpr, 1.25);
}

export function computePostfxSizes(vw: number, vh: number): { bloomW: number; bloomH: number } {
  return { bloomW: Math.max(1, Math.floor(vw * 0.5)), bloomH: Math.max(1, Math.floor(vh * 0.5)) };
}

export function computeShadowTierParams(quality: Quality3D): { bias: number; normalBias: number; baseRadius: number } {
  const hi = quality === 'high';
  return {
    bias: hi ? -0.0003 : -0.0004,
    normalBias: hi ? 0.015 : 0.022,
    baseRadius: shadowBaseRadiusFor(hi, perfOn('crispShadow')),
  };
}
