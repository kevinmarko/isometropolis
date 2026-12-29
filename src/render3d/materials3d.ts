/**
 * Shared materials for the 3D renderer. Every chunk mesh uses these singletons so a whole
 * city renders with only a handful of shader programs.
 *
 * Night lighting: geometry tagged with the `aEmis` vertex attribute (0..1, see GeoBatch `e`)
 * glows with warm incandescent light scaled by the global night factor.
 */
import * as THREE from 'three';
import { LCD_COLS, LCD_EMIS_BASE, LCD_EMIS_STEPS, lcdGlslSource } from './lcdSphere.ts';
import { SMOKE_GLSL_FRAG, SMOKE_GLSL_FRAG_DECL, SMOKE_GLSL_VERT, SMOKE_GLSL_VERT_DECL } from './smoke.ts';
// [feat-infra-lighting]
import { INFRA_LIGHT_BASE, infraLightGlslBlock, infraLightGlslFunctions } from './infraLights.ts';
// [/feat-infra-lighting]

/** Emissive tag for skyscraper rooftop aviation warning beacons (slow red pulse, out of the 7 Hz neon band). */
export const AVIATION_BEACON_EMIS = 12.5;

/** Slow red aviation warning beacon pulse `[~0.14..1.29]` (~2.85 s period, crisp strobe & hashed cellKey). */
export function aviationBeaconPulse(timeSec: number, cellKey: number): number {
  const raw = Math.sin(cellKey * 12.9898) * 43758.5453;
  const seed = raw - Math.floor(raw);
  const p = 0.5 + 0.5 * Math.sin(timeSec * 2.2 + seed * 6.2831853);
  return 0.14 + 1.15 * Math.pow(p, 5.5);
}

const nightUniform = { value: 0 };
const timeUniform = { value: 0 };
/** Hour of day 0..24 (drives per-window light schedules in patchEmissive; no geometry rebuilds). */
const hourUniform = { value: 12 };
/** Sky colour reflected by glass/metal (linear), updated by the renderer with the day cycle. */
const skyReflectUniform = { value: new THREE.Color('#8fc3ea') };
/** Focus-mode background dim factor (0 = normal, 1 = full focus dim for 3D overlays & Smart Fix marks). */
const dimUniform = { value: 0 };
/** Breeze intensity `[0..1]` for near wild foliage & meadow tufts (`getTreeMaterial`). */
const windUniform = { value: 0.24 };
/** Toggle (`0` or `1`) for architectural sky-gradient & sun-glint glass reflections (`getGlassMaterial`). */
const glassSheenUniform = { value: 1 };
/** Toggle (`0` or `1`) for derivative-antialiased close-zoom surface micro-grain. */
const surfaceGrainUniform = { value: 1 };

/** Shared `uDim` uniform for tests and world materials. */
export function getDimUniform(): { value: number } {
  return dimUniform;
}

export function getWindUniform(): { value: number } {
  return windUniform;
}

export function setMaterialsWind(v: number): void {
  windUniform.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

export function getGlassSheenUniform(): { value: number } {
  return glassSheenUniform;
}

export function setMaterialsGlassSheen(on: boolean): void {
  glassSheenUniform.value = on ? 1 : 0;
}

export function getSurfaceGrainUniform(): { value: number } {
  return surfaceGrainUniform;
}

export function setMaterialsSurfaceGrain(on: boolean): void {
  surfaceGrainUniform.value = on ? 1 : 0;
}

/**
 * [gfxLight] Moonlight on open ground (terrain material only). xyz = unit world direction to the moon, w = strength 0..1.
 * w = 0 (day, or the flag off) skips the code, so the terrain looks exactly as it did.
 */
const moonUniform = { value: new THREE.Vector4(0, 1, 0, 0) };
/** Linear colour of the extra moonlight a flat meadow receives, per unit albedo (cool, so the grade keeps it navy). */
export const MOON_FILL: readonly [number, number, number] = [0.09, 0.1485, 0.24]; // [ad-light] was [0.06, 0.099, 0.16] (x1.5): the meadows rise further above the sea
/** How strongly slopes facing / turned from the moon brighten / darken (cartographic hillshade). */
export const MOON_SLOPE_GAIN = 2.6;
/** Extra moonlight on high ground (fraction at `vWxPos.y` >= 3), so hills read against the lowlands. */
export const MOON_HEIGHT_LIFT = 0.3;
/** Albedo luminance above which pale ground (sand, limestone risers) is compressed at night, and how much survives. */
export const MOON_PALE_KNEE = 0.28;
export const MOON_PALE_KEEP = 0.25;
/** Fraction of all light taken off steep bare rock at night, so terrace risers are quiet lines, not pale stripes. */
export const MOON_ROCK_CUT = 0.45;

export function setMaterialsMoon(x: number, y: number, z: number, strength: number): void {
  const len = Math.hypot(x, y, z) || 1;
  moonUniform.value.set(x / len, y / len, z / len, Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0);
}

export function getMoonUniform(): { value: THREE.Vector4 } {
  return moonUniform;
}

/** CPU mirror of the terrain shader's moon term: relative moonlight on a surface (flat ground at y = 0 is 1). */
export function moonShade(nx: number, ny: number, nz: number, mx: number, my: number, mz: number, height = 0): number {
  const slope = nx * mx + ny * my + nz * mz - my;
  const meadow = sstep(0.35, 0.8, ny);
  return (
    Math.min(1.8, Math.max(0.3, 1 + slope * MOON_SLOPE_GAIN)) *
    (1 + MOON_HEIGHT_LIFT * Math.min(1, Math.max(0, height / 3))) *
    (0.3 + 0.7 * meadow)
  );
}

/** CPU mirror of the night compression of pale ground albedo (luminance in, luminance out) at full strength. */
export function moonPaleLuminance(lum: number): number {
  return lum <= MOON_PALE_KNEE ? lum : MOON_PALE_KNEE + (lum - MOON_PALE_KNEE) * MOON_PALE_KEEP;
}

/** Sets the global focus-dimming factor `[0..1]` across all world materials without rebuilding chunks. */
export function setMaterialsDim(v: number): void {
  dimUniform.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/**
 * Desaturates and darkens world surfaces slightly right before tone mapping when `uDim > 0`,
 * so 3D data overlays and Smart Fix highlights read cleanly on top.
 */
export function patchFocusDim(shader: { uniforms: Record<string, { value: unknown }>; fragmentShader: string }): void {
  shader.uniforms.uDim = dimUniform;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform float uDim;')
    .replace(
      '#include <tonemapping_fragment>',
      [
        'if (uDim > 0.001) {',
        '  float fdLum = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
        '  gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(fdLum), uDim * 0.38) * mix(1.0, 0.56, uDim);',
        '}',
        '#include <tonemapping_fragment>',
      ].join('\n')
    );
}

/** Additive: lets the renderer feed the current sky colour into glass/metal reflections. */
export function setMaterialsSkyColor(c: THREE.Color): void {
  skyReflectUniform.value.copy(c);
}

/**
 * Weather uniforms shared by the std (roofs, walls, trees, roads) and terrain materials. Driven by
 * `fx/weather3d.ts`; all default to 0 so the materials look exactly as before when the weather is clear.
 */
const wxUniforms = {
  uWinter: { value: 0 }, // 0..1 snow cover on up-facing surfaces
  uWet: { value: 0 }, // 0..1 rain wetness (darker + sheen on roads, puddles on flat ground)
  uCloud: { value: 0 }, // 0..1 strength of drifting cloud shadows
  uHazeWide: { value: 0 }, // [gfxLight] 0..1 wide-zoom day haze also reaches the hills (less height falloff)
  uOvercast: { value: 0 }, // 0..1 true cloud/storm overcast (suppresses clear-sky glints & canopy SSS)
  uLightning: { value: 0 }, // 0..1 transient storm lightning flash glints on wet asphalt/puddles
  uSurfaceGrain: surfaceGrainUniform, // 0..1 close-zoom procedural asphalt/masonry/terrain micro-grain
  uWxNight: nightUniform,
  uWxTime: timeUniform,
  uWxSky: skyReflectUniform,
};

export function getWeatherUniforms(): typeof wxUniforms {
  return wxUniforms;
}

const liveWeatherState = { rain: 0, snow: 0 };

export function setLiveWeatherState(rain: number, snow: number): void {
  liveWeatherState.rain = Number.isFinite(rain) ? Math.max(0, Math.min(1, rain)) : 0;
  liveWeatherState.snow = Number.isFinite(snow) ? Math.max(0, Math.min(1, snow)) : 0;
}

export function getLiveWeatherState(): { readonly rain: number; readonly snow: number } {
  return liveWeatherState;
}

export function setMaterialsWeather(winter: number, wet: number, cloud: number, overcast = 0): void {
  wxUniforms.uWinter.value = winter;
  wxUniforms.uWet.value = wet;
  wxUniforms.uCloud.value = Number.isFinite(cloud) ? Math.min(1, Math.max(0, cloud)) : 0;
  wxUniforms.uOvercast.value = Number.isFinite(overcast) ? Math.min(1, Math.max(0, overcast)) : 0;
}

/** Updates only the drifting cloud-shadow strength uniform `[0..1]`. */
export function setMaterialsCloudShadow(cloud: number): void {
  wxUniforms.uCloud.value = Number.isFinite(cloud) ? Math.min(1, Math.max(0, cloud)) : 0;
}

/** [gfxLight] 0..1: at wide zoom by day the height-modulated fog keeps hazing high ground (0 = as before). */
export function setMaterialsHaze(v: number): void {
  wxUniforms.uHazeWide.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

/** Feeds transient storm lightning flash intensity `[0..1]` for wet-road & puddle specular glints. */
export function setMaterialsLightning(v: number): void {
  wxUniforms.uLightning.value = Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
}

const WX_VERT_DECL = 'varying vec3 vWxPos;';
const WX_FRAG_DECL = `uniform float uWinter;
uniform float uWet;
uniform float uCloud;
uniform float uOvercast;
uniform float uHazeWide;
uniform float uLightning;
uniform float uSurfaceGrain;
uniform float uWxNight;
uniform float uWxTime;
uniform vec3 uWxSky;
varying vec3 vWxPos;
float wxH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float wxN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(wxH(i),wxH(i+vec2(1.0,0.0)),f.x), mix(wxH(i+vec2(0.0,1.0)),wxH(i+vec2(1.0,1.0)),f.x), f.y); }`;

/**
 * Shared 3-octave rotated-domain FBM drifting cloud-shadow mottling GLSL snippet.
 * Keeps hills, rooftops, glass, metal, and dynamic units moving in lockstep under the same wind-drifting sky deck,
 * with subtle elevation parallax and a cool skylight penumbra tint.
 */
export function buildCloudShadowGlsl(
  posExpr: string,
  cloudVar: string,
  timeVar: string,
  noiseFn: string,
  strengthScale = 0.32
): string {
  return [
    `if (${cloudVar} > 0.001) {`,
    `  vec2 _clBase = (${posExpr}.xz + vec2(${posExpr}.y * 0.35, ${posExpr}.y * 0.18)) * 0.022 + vec2(${timeVar} * 0.018, ${timeVar} * 0.0085);`,
    '  mat2 _clRot = mat2(0.80, -0.60, 0.60, 0.80);',
    `  vec2 _clOct2 = _clRot * (_clBase * 2.05) + vec2(7.1, 3.4) + vec2(${timeVar} * 0.005, -${timeVar} * 0.003);`,
    '  vec2 _clOct3 = _clRot * (_clOct2 * 2.02) + vec2(15.3, 11.7);',
    `  float _clN = ${noiseFn}(_clBase) * 0.56 + ${noiseFn}(_clOct2) * 0.30 + ${noiseFn}(_clOct3) * 0.14;`,
    `  float _clMask = ${cloudVar} * smoothstep(0.42, 0.72, _clN);`,
    '  vec3 _clTint = mix(vec3(1.0), vec3(0.86, 0.91, 1.0), _clMask * 0.55);',
    `  diffuseColor.rgb *= (1.0 - _clMask * ${strengthScale.toFixed(2)}) * _clTint;`,
    '}',
  ].join('\n');
}

/** Drifting cloud shadows: multiplies the albedo by a slowly scrolling three-octave rotated cloud mask. */
const WX_CLOUD = `\n${buildCloudShadowGlsl('vWxPos', 'uCloud', 'uWxTime', 'wxN', 0.32)}`;

/**
 * Snow cover + rain wetness, evaluated once the shading normal exists. Up-facing surfaces (roofs, tree
 * tops, grass) turn white by `uWinter`; asphalt (dark, low-saturation, flat) is "ploughed" and keeps
 * most of its colour. In rain, up-facing surfaces darken, roads gain a sky-reflection sheen and flat
 * ground collects glossy puddles.
 */
const WX_SURFACE_COMMON = `
{
  vec3 wxUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float upN = clamp(dot(normal, wxUp), 0.0, 1.0);
  float lumC = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 satBase = __SAT_BASE__;
  float mxc = max(max(satBase.r, satBase.g), satBase.b);
  float mnc = min(min(satBase.r, satBase.g), satBase.b);
  float sat = (mxc - mnc) / max(mxc, 1e-3);
  float road = (1.0 - smoothstep(0.075, __ROAD_LUM_HI__, lumC)) * (1.0 - smoothstep(0.22, __ROAD_SAT_HI__, sat)) * smoothstep(0.7, 0.95, upN);
  if (uWinter > 0.001) {
    float sn = wxN(vWxPos.xz * 2.1);
    float cover = uWinter * smoothstep(0.6, 0.86, upN + (sn - 0.5) * 0.14) * (1.0 - 0.85 * road);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.86), cover);
    roughnessFactor = mix(roughnessFactor, 0.95, cover);
  }
  if (uWet > 0.001) {
    float wetM = uWet * smoothstep(0.2, 0.95, upN);
    float flatUp = smoothstep(0.85, 0.99, upN);
    float pud = smoothstep(0.56, 0.7, wxN(vWxPos.xz * 0.55 + 3.7));
    float puddle = uWet * flatUp * pud * (0.35 + 0.65 * road);
    diffuseColor.rgb *= 1.0 - wetM * (0.14 + 0.24 * road) - puddle * 0.22;
    roughnessFactor = mix(roughnessFactor, mix(0.5, 0.15, road), wetM);
    roughnessFactor = mix(roughnessFactor, 0.04, puddle);
    float wxVLen = length(vViewPosition);
    vec3 wxV = wxVLen > 1e-6 ? vViewPosition / wxVLen : vec3(0.0, 0.0, 1.0);
    float fresBase = max(1.0 - clamp(abs(dot(normal, wxV)), 0.0, 1.0), 0.0);
    float fres = fresBase * fresBase;
    totalEmissiveRadiance += uWxSky * ((wetM * (0.04 + 0.34 * road) + puddle * 0.45) * (0.25 + 0.75 * fres));
    if (uLightning > 0.001) {
      float glintMask = (wetM * (0.12 + 0.88 * road) + puddle * 1.15) * (0.35 + 0.65 * fres);
      totalEmissiveRadiance += vec3(0.76, 0.88, 1.05) * (uLightning * glintMask * 0.38);
    }
    __RAIN_RIPPLES__
  }
  if (uSurfaceGrain > 0.001) {
    float fw = length(fwidth(vWxPos.xz));
    float grainFade = uSurfaceGrain * (1.0 - smoothstep(0.035, 0.13, fw)) * (1.0 - uWxNight * 0.45);
    if (grainFade > 0.001) {
      float gLo = wxN(vWxPos.xz * 16.0 + vWxPos.y * 14.0);
      float gHi = wxN(vWxPos.xz * 44.0 - vWxPos.y * 20.0);
      float grain = (gLo * 0.55 + gHi * 0.45) - 0.5;
      float amp = mix(0.06, 0.088, road);
      diffuseColor.rgb *= 1.0 + grain * amp * grainFade;
      roughnessFactor = clamp(roughnessFactor + grain * 0.08 * road * grainFade, 0.04, 1.0);
    }
  }
}`;

const WX_GROUND_RIPPLES = `
    float rFade = (1.0 - smoothstep(0.03, 0.11, length(fwidth(vWxPos.xz)))) * smoothstep(0.1, 0.45, puddle);
    if (rFade > 0.005) {
      vec2 rp = vWxPos.xz * 2.8;
      float ringAcc = 0.0;
      for (int ri = 0; ri < 2; ri++) {
        vec2 rpOff = rp + float(ri) * 0.5;
        vec2 cell = floor(rpOff);
        float rh = wxH(cell + float(ri) * 19.3);
        vec2 ctr = cell + vec2(0.25 + 0.5 * rh, 0.25 + 0.5 * fract(rh * 13.7));
        float ph = fract(uWxTime * 0.95 + rh);
        float rd = length(rpOff - ctr);
        float dtRing = (rd - ph * 0.42) * 18.0;
        ringAcc += exp(-(dtRing * dtRing)) * (1.0 - ph);
      }
      totalEmissiveRadiance += uWxSky * (ringAcc * rFade * 0.24);
    }`;

function buildWxSurface(isGround: boolean): string {
  return WX_SURFACE_COMMON
    .replace('__SAT_BASE__', isGround ? 'sqrt(max(diffuseColor.rgb, vec3(0.0)))' : 'diffuseColor.rgb')
    .replace('__ROAD_LUM_HI__', isGround ? '0.19' : '0.17')
    .replace('__ROAD_SAT_HI__', isGround ? '0.42' : '0.4')
    .replace('__RAIN_RIPPLES__', WX_GROUND_RIPPLES);
}

const WX_SURFACE = buildWxSurface(false);

const WX_HEIGHT_FOG = `#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth );
  #endif
  fogFactor *= clamp(1.0 - vWxPos.y * 0.22, mix(0.48, 0.82, uHazeWide), 1.15);
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, clamp(fogFactor, 0.0, 1.0) );
#endif`;

/** Adds the weather varyings/uniforms/effects and height-modulated aerial fog to a std-like material's compiled shader. */
function patchWeather(
  shader: { uniforms: Record<string, { value: unknown }>; vertexShader: string; fragmentShader: string },
  surface = WX_SURFACE
): void {
  Object.assign(shader.uniforms, wxUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${WX_VERT_DECL}`)
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWxPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${WX_FRAG_DECL}`)
    .replace('#include <color_fragment>', `#include <color_fragment>${WX_CLOUD}`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${surface}`)
    .replace('#include <fog_fragment>', WX_HEIGHT_FOG);
}

/**
 * Daytime face shading. The fill (hemisphere + environment) lights every wall about equally, so at city zoom the lit and
 * shaded faces of a building ran together. Walls turned away from the sun now get less of that fill: their indirect
 * diffuse is cut by up to `SIDE_SHADE_DAY`, fading out as the surface tilts up (normal y 0.3 to 0.7). Lit walls, roofs, flat ground, sky reflections, emissive light and night are
 * untouched, and dark facades only take part of the cut so they do not crush to black. Off (strength 0) until the
 * renderer sets it.
 */
export const SIDE_SHADE_DAY = 0.22;
/** xy = horizontal sun direction (world x, z; unit length), z = strength. */
const sideShadeUniform = { value: new THREE.Vector3(0, 0, 0) };

/** Strength for the current sky: full by day, none at full night, fading out under rain or snow cloud. */
export function sideShadeStrength(nightVis: number, overcast: number): number {
  return SIDE_SHADE_DAY * (1 - Math.min(1, Math.max(0, nightVis))) * (1 - Math.min(1, Math.max(0, overcast)));
}

export function setMaterialsSideShade(sunX: number, sunZ: number, strength: number): void {
  const len = Math.hypot(sunX, sunZ) || 1;
  sideShadeUniform.value.set(sunX / len, sunZ / len, strength);
}

export function getSideShadeUniform(): { value: THREE.Vector3 } {
  return sideShadeUniform;
}

/**
 * CPU mirror of the GLSL in `patchSideShade`: the multiplier on a surface's indirect diffuse light, from its world
 * normal (x, z), the unit horizontal sun direction, its linear albedo luminance and the strength.
 */
export function sideShadeFactor(nx: number, nz: number, sunX: number, sunZ: number, albedoLum: number, strength: number, ny = 0): number {
  const away = Math.min(1, Math.max(0, -(nx * sunX + nz * sunZ) / 0.6)) * (1 - sstep(0.3, 0.7, Math.abs(ny)));
  return 1 - strength * away * (0.35 + 0.65 * sstep(0.03, 0.2, albedoLum));
}

/**
 * Applied to every building-part material (std, emissive, glass, metal, and the dynamic construction / landmark / kinetic
 * ones, so a building does not change shade when its animation ends). Terrain, water, vehicles and people are left out on
 * purpose: cliffs keep their own shading and moving units are small.
 */
export function patchSideShade(shader: { uniforms: Record<string, { value: unknown }>; fragmentShader: string }): void {
  shader.uniforms.uSideShade = sideShadeUniform;
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec3 uSideShade;')
    .replace(
      '#include <lights_fragment_end>',
      [
        '#include <lights_fragment_end>',
        '{',
        '  vec3 ssN = inverseTransformDirection(normal, viewMatrix);',
        '  float ssAway = clamp(-dot(ssN.xz, uSideShade.xy) / 0.6, 0.0, 1.0) * (1.0 - smoothstep(0.3, 0.7, abs(ssN.y)));',
        '  float ssAlb = mix(0.35, 1.0, smoothstep(0.03, 0.2, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))));',
        '  reflectedLight.indirectDiffuse *= 1.0 - uSideShade.z * ssAway * ssAlb;',
        '}',
      ].join('\n')
    );
}

/**
 * [review-fix] Emissive tags of lava tiles (`lavaEmis` in terrain3d.ts: 3.1 + 0.62 * heat^2, heat 0..1). The snow
 * blend in `WX_SURFACE` skips this band so molten lava stays orange-red in Winter. GLSL and `isLavaEmis` share the bounds.
 */
export const LAVA_EMIS_MIN = 3.1;
export const LAVA_EMIS_MAX = 3.72;
/** Half-width of the float32 / rounding slack either side of the lava band (shader and CPU mirror). */
export const LAVA_EMIS_SLACK = 0.01;
/** CPU mirror of the GLSL lava test in `getEmissiveMaterial`: true when the `aEmis` tag belongs to lava. */
export function isLavaEmis(e: number): boolean {
  return e > LAVA_EMIS_MIN - LAVA_EMIS_SLACK && e < LAVA_EMIS_MAX + LAVA_EMIS_SLACK;
}

/**
 * [review-fix] Gaussian taps for one UnrealBloomPass blur pass. three's stock pass uses sigma = kernel radius but only
 * samples radius-1 taps, so each blur is almost a flat box: every tiny bright light (bridge cable LEDs, buoy lamps)
 * bloomed into a hard SQUARE halo. Here sigma is `sigmaScale * radius`, which makes the last tap fall to a few percent
 * of the centre, so the halo is round and soft while spreading about as far as before. Index 0 is the centre tap.
 */
export function bloomBlurCoefficients(kernelRadius: number, sigmaScale = 0.45): number[] {
  const sigma = Math.max(1e-3, kernelRadius * sigmaScale);
  const out: number[] = [];
  for (let i = 0; i < kernelRadius; i++) out.push((0.39894 * Math.exp((-0.5 * i * i) / (sigma * sigma))) / sigma);
  return out;
}

export function setMaterialsNightFactor(nf: number): void {
  nightUniform.value = nf;
}
export function setMaterialsTime(t: number): void {
  timeUniform.value = t;
}
/** dayTime is 0..1 (0 = midnight). */
export function setMaterialsDayTime(dayTime: number): void {
  hourUniform.value = (((dayTime % 1) + 1) % 1) * 24;
}
export function getHourUniform(): { value: number } {
  return hourUniform;
}

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/**
 * Fraction of windows switched off at `hour` (0..24). Residential: from ~23:00 up to ~70% dark by 01:00-02:00,
 * recovering by ~04:00. Office: dims through the evening to ~92% dark, a few stay lit. CPU mirror of the GLSL
 * `winOffFrac` in patchEmissive (kept in sync by nightLights.test.ts).
 */
export function windowOffFraction(hour: number, office: boolean): number {
  const hs = hour < 12 ? hour + 24 : hour;
  if (office) {
    return (0.55 * sstep(17.5, 21.0, hs) + 0.37 * sstep(21.0, 23.5, hs)) * (1 - sstep(29.0, 31.0, hs));
  }
  return 0.72 * sstep(22.8, 25.5, hs) * (1 - sstep(26.5, 28.2, hs));
}

export function getNightUniform(): { value: number } {
  return nightUniform;
}
export function getTimeUniform(): { value: number } {
  return timeUniform;
}

/**
 * Night glow for geometry tagged with `aEmis`. The glow colour is driven mostly by the vertex
 * colour (so warm/cool window palettes chosen by the building kit survive), normalised so dark
 * window tints still read as light, then lifted towards the warm incandescent base `uGlow`.
 * `reflect` adds a cheap view-dependent sky reflection (glass/metal) that fades out at night.
 */
/** GLSL mirror of windowOffFraction (hs = hour shifted so 0..12 becomes 24..36). */
const WIN_SCHEDULE_GLSL = [
  'float winOffFrac(float hs, float office) {',
  '  float res = 0.72 * smoothstep(22.8, 25.5, hs) * (1.0 - smoothstep(26.5, 28.2, hs));',
  '  float off = (0.55 * smoothstep(17.5, 21.0, hs) + 0.37 * smoothstep(21.0, 23.5, hs)) * (1.0 - smoothstep(29.0, 31.0, hs));',
  '  return mix(res, off, office);',
  '}',
].join('\n');

function patchEmissive(mat: THREE.MeshStandardMaterial, glow: THREE.Color, strength: number, reflect = 0): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;
    shader.uniforms.uGlow = { value: glow };
    shader.uniforms.uGlowStrength = { value: strength };
    shader.uniforms.uSkyReflect = skyReflectUniform;
    shader.uniforms.uReflect = { value: reflect };
    if (reflect > 0) {
      shader.uniforms.uGlassSheen = glassSheenUniform;
      shader.uniforms.uGlassCloud = wxUniforms.uCloud;
      shader.uniforms.uGlassOvercast = wxUniforms.uOvercast;
    }
    shader.uniforms.uHour = hourUniform;
    shader.uniforms.uLcdTime = timeUniform;
    shader.uniforms.uWind = windUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>\nattribute float aEmis;\nattribute float aWinCell;\nvarying float vEmis;\nflat varying float vWPosCell;\nvarying float vWinY;\n${reflect > 0 ? 'varying vec3 vGlassPos;\n' : ''}uniform float uLcdTime;\nuniform float uWind;\n` + SMOKE_GLSL_VERT_DECL
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\nvEmis = aEmis;\nvWPosCell = aWinCell;\nvWinY = (modelMatrix * vec4(transformed, 1.0)).y;\n${reflect > 0 ? 'vGlassPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\n' : ''}` + SMOKE_GLSL_VERT
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform float uNight;\nuniform vec3 uGlow;\nuniform float uGlowStrength;\nuniform vec3 uSkyReflect;\nuniform float uReflect;\n${reflect > 0 ? 'uniform float uGlassSheen;\nuniform float uGlassCloud;\nuniform float uGlassOvercast;\nvarying vec3 vGlassPos;\n' : ''}uniform float uHour;\nuniform float uLcdTime;\nvarying float vEmis;\nflat varying float vWPosCell;\nvarying float vWinY;\n` + SMOKE_GLSL_FRAG_DECL + '\n' + WIN_SCHEDULE_GLSL + '\n' + lcdGlslSource() + '\n' + infraLightGlslFunctions() // [feat-infra-lighting]
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        [
          'vec3 totalEmissiveRadiance = emissive;',
          '{',
          '  float vmax = max(max(vColor.r, vColor.g), max(vColor.b, 1e-3));',
          '  vec3 hue = vColor.rgb / vmax;',
          '  vec3 glowCol = mix(uGlow, hue * mix(vec3(1.0), uGlow, 0.25) * 1.1, 0.62);',
          '  float vE = vEmis >= 2.0 ? vEmis - 2.0 : vEmis;',
          // Legacy opaque road lamp-pool discs (surfaceRoads.ts emitLampPool uses 2.012 / 2.026): discard so they
          // never paint opaque beige circles over dark asphalt roads by day or hard-edged coasters at night;
          // Renderer3D.lampPoolMesh handles soft radial additive night pools cleanly over the real pavement.
          '  if (vEmis > 2.005 && vEmis < 2.04) discard;',
          // Coloured wash (club-red stadium cushions): emissive + 3.0 glows steadily in the surface's own colour,
          // without the warm lamp tint, which would turn a deep red orange.
          '  if (vEmis >= 3.0 && vEmis < 4.0) { vE = vEmis - 3.0; glowCol = hue; }',
          // Night-only light (searchlights, laser beams): emissive + 4.0. A beam has no daytime form, so it
          // dissolves out (screen-door) as night falls away instead of showing as a pale pole at noon.
          '  if (vEmis >= 4.0 && vEmis < 8.0) {',
          '    vE = vEmis - 4.0;',
          '    float beamFade = smoothstep(0.08, 0.55, uNight);',
          '    float beamIgn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));',
          '    if (beamIgn >= beamFade) discard;',
          '  }',
          '  if (vEmis >= 0.12 && vEmis < 0.9 && uNight > 0.0) {',
          '    float hs = uHour < 12.0 ? uHour + 24.0 : uHour;',
          '    float isOfficeBand = 1.0 - step(0.23, vEmis);',
          '    float baseE = mix(vEmis, (vEmis - 0.12) * 10.0, isOfficeBand);',
          '    float off = winOffFrac(hs, isOfficeBand);',
          '    if (baseE > 0.78) off *= 0.35;',
          // vWPosCell: per-face world-cell key (geoKit.ts fillWindowCells), constant across one window, so a face
          // straddling an integer x / z line is never half lit; it decorrelates identical windows on other tiles.
          '    vec2 hq = vec2(floor(baseE * 4096.0) + vWPosCell, floor(dot(vColor.rgb, vec3(1.0, 7.3, 13.1)) * 2048.0) + vWPosCell * 0.61);',
          '    float rnd = fract(sin(dot(hq, vec2(12.9898, 78.233))) * 43758.5453);',
          '    float on = smoothstep(off, off + 0.04, rnd);',
          '    vE = baseE * on;',
          // Life in the lit windows: ~1 in 5 flicker like a TV or candle, ~1 in 20 blink on and off slowly.
          '    float tw = fract(rnd * 7.31);',
          '    if (on > 0.5) {',
          '      if (tw > 0.8) vE *= 0.5 + 0.5 * sin(uLcdTime * (0.9 + tw * 2.8) + rnd * 60.0);',
          '      if (tw < 0.05) vE *= step(0.3, fract(uLcdTime * 0.22 + rnd * 13.0));',
          '    }',
          '    float roomY = fract(vWinY / 0.105);',
          '    vE *= mix(0.82, 1.12, smoothstep(0.15, 0.78, roomY));',
          '    diffuseColor.rgb = mix(vec3(0.07, 0.1, 0.14), diffuseColor.rgb, on);',
          '  }',
          // Neon signs (steady band) buzz: a gentle shimmer plus the odd brief dropout, out of step per sign.
          '  if (vEmis >= 0.9 && vEmis < 2.0) {',
          '    float nz = sin(uLcdTime * 7.0 + vWPosCell * 1.3) * sin(uLcdTime * 2.3 + vWPosCell * 0.7);',
          '    vE *= 0.9 + 0.1 * nz;',
          '    if (fract(sin(floor(uLcdTime * 4.0) + vWPosCell * 3.7) * 43758.5453) > 0.985) vE *= 0.35;',
          '  }',
          // LCD cells (the Sphere casino): decode (row, col) from the emissive tag and animate from the shared clock.
          // Visible by day too (screens are always on); the night factor lifts them to full glow.
          // [feat-infra-lighting] bridge LED shows + channel buoys (10..12): animated on the GPU from uLcdTime. The LCD
          // range below now ends where this band starts (was the smoke base, 16); LCD tags stay under 9.
          infraLightGlslBlock(),
          // Rooftop aviation beacons (band 12..13): slow red aviation pulse instead of 7 Hz neon buzz.
          '  if (vEmis >= 12.0 && vEmis < 13.0) {',
          '    float avSeed = fract(sin(vWPosCell * 12.9898) * 43758.5453);',
          '    float avP = 0.5 + 0.5 * sin(uLcdTime * 2.2 + avSeed * 6.2831853);',
          '    vE = 0.14 + 1.15 * pow(avP, 5.5);',
          '    glowCol = hue;',
          '  }',
          `  if (vEmis >= ${LCD_EMIS_BASE.toFixed(1)} && vEmis < ${INFRA_LIGHT_BASE.toFixed(1)}) {`,
          // [/feat-infra-lighting]
          `    float q = floor((vEmis - ${LCD_EMIS_BASE.toFixed(1)}) * ${LCD_EMIS_STEPS.toFixed(1)} + 0.5);`,
          `    float lcdRow = floor(q / ${LCD_COLS.toFixed(1)});`,
          `    float lcdCol = q - lcdRow * ${LCD_COLS.toFixed(1)};`,
          '    vec3 lcdCol3;',
          '    float lcdLit = lcdPixel(lcdRow, lcdCol, uLcdTime, lcdCol3);',
          '    vE = lcdLit;',
          '    glowCol = lcdCol3;',
          '    diffuseColor.rgb = vec3(0.03, 0.035, 0.05);',
          '    totalEmissiveRadiance += lcdCol3 * lcdLit * 0.85 * (1.0 - uNight);',
          '  }',
          SMOKE_GLSL_FRAG,
          '  float e = vE * uNight * uGlowStrength;',
          '  totalEmissiveRadiance += glowCol * e;',
          '  diffuseColor.rgb *= 1.0 - clamp(vE * uNight, 0.0, 1.0) * 0.55;',
          '  if (uReflect > 0.0) {',
          '    vec3 vCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));',
          '    float vCLen = length(vCross);',
          '    vec3 vN = vCLen > 1e-6 ? vCross / vCLen : vec3(0.0, 0.0, 1.0);',
          '    float vVLen = length(vViewPosition);',
          '    vec3 vV = vVLen > 1e-6 ? vViewPosition / vVLen : vec3(0.0, 0.0, 1.0);',
          '    float fresBase = max(1.0 - clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0);',
          '    float fres = fresBase * fresBase;',
          '    float litFade = 1.0 - clamp(vE * uNight * 1.5, 0.0, 1.0);',
          '    float skyAmt = uReflect * (0.35 + 0.65 * fres) * litFade;',
          ...(reflect > 0
            ? [
                '    if (uGlassSheen > 0.5) {',
                '      vec3 wN = inverseTransformDirection(vN, viewMatrix);',
                '      float gDayM = fract(uHour / 24.0);',
                '      float gGoldW = smoothstep(0.56, 0.67, gDayM) * (1.0 - smoothstep(0.695, 0.785, gDayM)) * (1.0 - uNight);',
                '      float gDawnW = smoothstep(0.08, 0.17, gDayM) * (1.0 - smoothstep(0.20, 0.29, gDayM)) * (1.0 - uNight);',
                '      float gLowSun = clamp(gGoldW + gDawnW * 0.9, 0.0, 1.0);',
                '      vec3 gWarmCol = mix(vec3(1.0, 0.76, 0.62), vec3(1.08, 0.80, 0.44), clamp(gGoldW / max(gGoldW + gDawnW, 1e-3), 0.0, 1.0));',
                '      vec3 horizonCol = mix(uSkyReflect * 1.35, mix(vec3(1.0, 0.90, 0.76), gWarmCol, gLowSun), (0.18 + 0.42 * gLowSun) * (1.0 - uNight));',
                '      vec3 zenithCol = uSkyReflect * 0.72;',
                '      float hBand = clamp(fract(vGlassPos.y * 0.65) * 0.45 + smoothstep(0.0, 3.2, vGlassPos.y) * 0.55, 0.0, 1.0);',
                '      float paneTilt = fract(sin(floor(vGlassPos.y * 5.0 + 0.017) * 91.7 + floor(vGlassPos.x * 3.0 + vGlassPos.z * 3.0 + 0.013) * 17.3) * 43758.5453);',
                '      vec3 envRefl = mix(horizonCol, zenithCol, hBand) * (0.88 + 0.24 * paneTilt);',
                '      float xzLen = length(wN.xz);',
                '      vec2 wNxz = xzLen > 1e-3 ? wN.xz / xzLen : vec2(0.0);',
                '      float gDot = max(dot(wNxz, uSideShade.xy), 0.0); float gDot2 = gDot * gDot;',
                '      float sunGlint = (gDot2 * gDot2 * gDot2) * (1.0 - smoothstep(0.45, 0.85, abs(wN.y))) * (0.45 + 0.55 * paneTilt) * (1.0 - uNight) * (1.0 - max(uGlassCloud, uGlassOvercast) * 0.85) * litFade;',
                '      vec3 glintTint = mix(vec3(1.0, 0.95, 0.84), gWarmCol, gLowSun);',
                '      totalEmissiveRadiance += envRefl * skyAmt + glintTint * (sunGlint * mix(0.22, 0.62, gLowSun) * uReflect);',
                '    } else {',
                '      totalEmissiveRadiance += uSkyReflect * skyAmt;',
                '    }',
              ]
            : ['    totalEmissiveRadiance += uSkyReflect * skyAmt;']),
          '  }',
          '}',
        ].join('\n')
      );
    patchSideShade(shader);
    patchFocusDim(shader);
  };
  mat.customProgramCacheKey = () => `emis7-${strength.toFixed(2)}-${glow.getHexString()}-${reflect.toFixed(2)}-side`;
}

/** Warm incandescent base colour of the night glow, and its strength: shared by the emissive and the metal material. */
const NIGHT_GLOW_COLOR = '#ffb35c';
const NIGHT_GLOW_STRENGTH = 1.7;

/**
 * Sky reflection of painted metal: a view-dependent (fresnel power 3) share of the sky colour, `uniformName` being the
 * uniform that holds its strength. This is the term painted metal has always had, written exactly as before.
 */
function metalReflectGlsl(uniformName: string): string {
  return [
    '{',
    '  vec3 vCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));',
    '  float vCLen = length(vCross);',
    '  vec3 vN = vCLen > 1e-6 ? vCross / vCLen : vec3(0.0, 0.0, 1.0);',
    '  float vVLen = length(vViewPosition);',
    '  vec3 vV = vVLen > 1e-6 ? vViewPosition / vVLen : vec3(0.0, 0.0, 1.0);',
    '  float fresBase = max(1.0 - clamp(abs(dot(vN, vV)), 0.0, 1.0), 0.0);',
    '  float fres = fresBase * fresBase * fresBase;',
    `  totalEmissiveRadiance += uSkyReflect * (${uniformName} * (0.25 + 0.75 * fres));`,
    '}',
  ].join('\n');
}

/**
 * Painted metal that can also take the steady night wash (floodlit bronze and gold statues). It is `patchEmissive`
 * (the same `aEmis` night glow as the emissive material, same colour and strength) plus the metal sky reflection.
 *
 * By day it looks exactly as it did with the reflection alone: every glow term is multiplied by `uNight` (zero by day)
 * and by the vertex tag, which is zero on every metal vertex except the ones `floodWash` tags on purpose (and an
 * unbound `aEmis` attribute reads zero too), so the glow adds exactly zero and scales the albedo by exactly 1. The
 * reflection is inserted right after `totalEmissiveRadiance = emissive;`, ahead of the glow, so the day sum keeps its
 * order. The glass-style reflection inside `patchEmissive` stays off (`reflect` 0): metal keeps its own, under its own
 * uniform name (`uMetalReflect`) because `patchEmissive` already declares `uReflect` and `patchSideShade` is applied once.
 */
function patchMetal(mat: THREE.MeshStandardMaterial, reflect: number): void {
  patchEmissive(mat, new THREE.Color(NIGHT_GLOW_COLOR), NIGHT_GLOW_STRENGTH, 0);
  const emissivePatch = mat.onBeforeCompile;
  const emissiveKey = mat.customProgramCacheKey();
  mat.onBeforeCompile = (shader, renderer) => {
    emissivePatch.call(mat, shader, renderer);
    shader.uniforms.uMetalReflect = { value: reflect };
    shader.uniforms.uMetalSheen = glassSheenUniform;
    shader.uniforms.uMetalCloud = wxUniforms.uCloud;
    shader.uniforms.uMetalOvercast = wxUniforms.uOvercast;
    shader.uniforms.uMetalWinter = wxUniforms.uWinter;
    shader.uniforms.uMetalLightning = wxUniforms.uLightning;
    shader.uniforms.uMetalTime = wxUniforms.uWxTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vMetalPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMetalPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        [
          '#include <common>',
          'uniform float uMetalReflect;',
          'uniform float uMetalSheen;',
          'uniform float uMetalCloud;',
          'uniform float uMetalOvercast;',
          'uniform float uMetalWinter;',
          'uniform float uMetalLightning;',
          'uniform float uMetalTime;',
          'varying vec3 vMetalPos;',
          'float mtH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
          'float mtN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);',
          '  return mix(mix(mtH(i),mtH(i+vec2(1.0,0.0)),f.x), mix(mtH(i+vec2(0.0,1.0)),mtH(i+vec2(1.0,1.0)),f.x), f.y); }',
        ].join('\n')
      )
      .replace(
        '#include <color_fragment>',
        [
          '#include <color_fragment>',
          buildCloudShadowGlsl('vMetalPos', 'uMetalCloud', 'uMetalTime', 'mtN', 0.28),
        ].join('\n')
      )
      .replace(
        '#include <normal_fragment_maps>',
        [
          '#include <normal_fragment_maps>',
          'if (uMetalWinter > 0.001) {',
          '  vec3 mtUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
          '  float mtUpN = clamp(dot(normal, mtUp), 0.0, 1.0);',
          '  if (mtUpN > 0.72) {',
          '    float msn = mtN(vMetalPos.xz * 2.1);',
          '    float mcov = uMetalWinter * smoothstep(0.72, 0.90, mtUpN + (msn - 0.5) * 0.1);',
          '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.74, 0.79, 0.86), mcov * 0.65);',
          '    roughnessFactor = mix(roughnessFactor, 0.85, mcov * 0.65);',
          '  }',
          '}',
        ].join('\n')
      )
      .replace('vec3 totalEmissiveRadiance = emissive;', `vec3 totalEmissiveRadiance = emissive;\n${metalReflectGlsl('uMetalReflect')}`)
      .replace(
        'diffuseColor.rgb *= 1.0 - clamp(vE * uNight, 0.0, 1.0) * 0.55;',
        [
          'diffuseColor.rgb *= 1.0 - clamp(vE * uNight, 0.0, 1.0) * 0.55;',
          '  if (uMetalSheen > 0.5 || uMetalLightning > 0.001) {',
          '    vec3 mCross = cross(dFdx(vViewPosition), dFdy(vViewPosition));',
          '    float mCLen = length(mCross);',
          '    vec3 mVN = mCLen > 1e-6 ? mCross / mCLen : vec3(0.0, 0.0, 1.0);',
          '    float mVLen = length(vViewPosition);',
          '    vec3 mVV = mVLen > 1e-6 ? vViewPosition / mVLen : vec3(0.0, 0.0, 1.0);',
          '    float mFresB = max(1.0 - clamp(abs(dot(mVN, mVV)), 0.0, 1.0), 0.0);',
          '    float mFres = mFresB * mFresB;',
          '    if (uMetalSheen > 0.5) {',
          '      vec3 mWN = inverseTransformDirection(mVN, viewMatrix);',
          '      float mXzLen = length(mWN.xz);',
          '      vec2 mWNxz = mXzLen > 1e-3 ? mWN.xz / mXzLen : vec2(0.0);',
          '      float mDot = max(dot(mWNxz, uSideShade.xy), 0.0);',
          '      float mDot2 = mDot * mDot;',
          '      float mDayM = fract(uHour / 24.0);',
          '      float mGoldW = smoothstep(0.56, 0.67, mDayM) * (1.0 - smoothstep(0.695, 0.785, mDayM)) * (1.0 - uNight);',
          '      float mDawnW = smoothstep(0.08, 0.17, mDayM) * (1.0 - smoothstep(0.20, 0.29, mDayM)) * (1.0 - uNight);',
          '      float mLowSun = clamp(mGoldW + mDawnW * 0.85, 0.0, 1.0);',
          '      vec3 mWarmCol = mix(vec3(1.0, 0.78, 0.64), vec3(1.08, 0.82, 0.48), clamp(mGoldW / max(mGoldW + mDawnW, 1e-3), 0.0, 1.0));',
          '      float mGlint = (mDot2 * mDot2 * mDot2) * (0.4 + 0.6 * mFres) * (1.0 - uNight) * (1.0 - max(uMetalCloud, uMetalOvercast) * 0.85);',
          '      totalEmissiveRadiance += mix(vec3(1.0, 0.96, 0.88), mWarmCol, mLowSun) * (mGlint * mix(0.24, 0.54, mLowSun));',
          '    }',
          '    if (uMetalLightning > 0.001) {',
          '      totalEmissiveRadiance += vec3(0.76, 0.88, 1.05) * (uMetalLightning * (0.25 + 0.75 * mFres) * 0.32);',
          '    }',
          '  }',
        ].join('\n')
      );
  };
  mat.customProgramCacheKey = () => `${emissiveKey}-metal-${reflect.toFixed(2)}`;
}

let stdMat: THREE.MeshStandardMaterial | null = null;
let treeMat: THREE.MeshStandardMaterial | null = null;
let stdEmisMat: THREE.MeshStandardMaterial | null = null;
let glassMat: THREE.MeshStandardMaterial | null = null;
let metalMat: THREE.MeshStandardMaterial | null = null;
let ghostMat: THREE.MeshStandardMaterial | null = null;
let terrainMat: THREE.MeshStandardMaterial | null = null;

/** Matte vertex-coloured surfaces (brick, stone, roofs, asphalt, grass). */
export function getStdMaterial(): THREE.MeshStandardMaterial {
  if (!stdMat) {
    stdMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0, flatShading: true });
    stdMat.onBeforeCompile = (shader) => {
      patchWeather(shader);
      patchSideShade(shader);
      patchFocusDim(shader);
    };
    stdMat.customProgramCacheKey = () => 'std-wx1-side';
  }
  return stdMat;
}

/**
 * Near wild trees & meadow tufts (`treeNear`): GPU wind sway anchored at trunks (`aEmis = 0`) and tapering out to
 * crowns (`aEmis = 1`), plus warm sunlit daytime canopy translucency (`sss`).
 */
export function getTreeMaterial(): THREE.MeshStandardMaterial {
  if (!treeMat) {
    treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.0, flatShading: true });
    treeMat.onBeforeCompile = (shader) => {
      shader.uniforms.uWind = windUniform;
      shader.uniforms.uTreeTime = timeUniform;
      shader.uniforms.uTreeNight = nightUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aEmis;\nuniform float uWind;\nuniform float uTreeTime;\nvarying float vCanopy;')
        .replace(
          '#include <begin_vertex>',
          [
            '#include <begin_vertex>',
            'vCanopy = clamp(aEmis, 0.0, 1.0);',
            'if (uWind > 0.001 && vCanopy > 0.01) {',
            '  vec3 wP = (modelMatrix * vec4(transformed, 1.0)).xyz;',
            '  float g1 = sin(uTreeTime * 1.45 + dot(wP.xz, vec2(0.45, 0.31)));',
            '  float g2 = sin(uTreeTime * 2.90 + dot(wP.xz, vec2(0.68, -0.52)));',
            '  float amp = vCanopy * vCanopy * (0.014 + 0.032 * uWind);',
            '  transformed.x += (g1 * 0.72 + g2 * 0.28) * amp;',
            '  transformed.z += (g1 * 0.42 - g2 * 0.36) * amp;',
            '}',
          ].join('\n')
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uTreeNight;\nvarying float vCanopy;')
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            'if (vCanopy > 0.25 && uTreeNight < 0.98) {',
            '  vec3 trUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
            '  float upF = clamp(dot(normal, trUp), 0.0, 1.0);',
            '  float sss = vCanopy * smoothstep(0.25, 0.85, upF) * (1.0 - uTreeNight) * (1.0 - uOvercast * 0.65) * 0.13;',
            '  reflectedLight.directDiffuse += diffuseColor.rgb * vec3(1.14, 1.18, 0.68) * sss;',
            '}',
          ].join('\n')
        );
      patchWeather(shader);
      patchSideShade(shader);
      patchFocusDim(shader);
    };
    treeMat.customProgramCacheKey = () => 'tree-wind1-wx1-side';
  }
  return treeMat;
}

/** Matte vertex-coloured surfaces that may glow at night (windows, lamps, signage) via `aEmis`. */
export function getEmissiveMaterial(): THREE.MeshStandardMaterial {
  if (!stdEmisMat) {
    stdEmisMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, flatShading: true });
    patchEmissive(stdEmisMat, new THREE.Color(NIGHT_GLOW_COLOR), NIGHT_GLOW_STRENGTH);
    // Floodlit walls and roofs live in this material, so they take snow, rain and cloud shadow like the matte ones.
    // Tags from 4 up are light, screens and smoke rather than surfaces: nothing settles on them.
    const emissivePatch = stdEmisMat.onBeforeCompile;
    const emissiveKey = stdEmisMat.customProgramCacheKey();
    stdEmisMat.onBeforeCompile = (shader, renderer) => {
      emissivePatch.call(stdEmisMat, shader, renderer);
      // [review-fix] lava (tags 3.1..3.72) keeps its heat ramp under snow: it used to be blended towards white in Winter.
      patchWeather(shader, `\nif (vEmis < 4.0 && !(vEmis > ${(LAVA_EMIS_MIN - LAVA_EMIS_SLACK).toFixed(2)} && vEmis < ${(LAVA_EMIS_MAX + LAVA_EMIS_SLACK).toFixed(2)})) ${WX_SURFACE}`);
    };
    stdEmisMat.customProgramCacheKey = () => `${emissiveKey}-wx`;
  }
  return stdEmisMat;
}

let beamMat: THREE.MeshBasicMaterial | null = null;
/**
 * Searchlight beams: light added on top of the scene, so the sky and buildings show through. Brightness comes from
 * the vertex colour (black = nothing), fades in with nightfall and is zero by day. Writes no depth.
 */
export function getBeamMaterial(): THREE.MeshBasicMaterial {
  if (!beamMat) {
    beamMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    beamMat.forceSinglePass = true;
    beamMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = nightUniform;
      shader.uniforms.uDim = dimUniform;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform float uDim;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= smoothstep(0.08, 0.55, uNight) * mix(1.0, 0.35, uDim);');
    };
    beamMat.customProgramCacheKey = () => 'beam1';
  }
  return beamMat;
}

let flagMat: THREE.MeshStandardMaterial | null = null;
/**
 * Wind-fluttering cloth material for civic & landmark flags (`ChunkBatches.flag`).
 * Per-vertex `aEmis` stores the normalized hoist-to-fly distance `[0..1]` (0 pinned at the pole, 1 at the free fly tip);
 * zero emissive glow so dark/unpowered lots stay completely matte and unlit.
 */
export function getFlagMaterial(): THREE.MeshStandardMaterial {
  if (!flagMat) {
    flagMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.78,
      metalness: 0.02,
      side: THREE.DoubleSide,
      flatShading: false,
    });
    flagMat.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = timeUniform;
      shader.uniforms.uWind = windUniform;
      shader.vertexShader = shader.vertexShader
        .replace(
          '#include <common>',
          '#include <common>\nattribute float aEmis;\nuniform float uTime;\nuniform float uWind;\nvarying float vFlagWave;'
        )
        .replace(
          '#include <begin_vertex>',
          [
            '#include <begin_vertex>',
            'float flFly = clamp(aEmis, 0.0, 1.0);',
            'float flWind = clamp(uWind, 0.0, 1.0);',
            'float flFreq = 3.8 + flWind * 6.8;',
            'float flPhase = dot(position.xz, vec2(1.73, 2.41));',
            'float flW1 = sin(uTime * flFreq - flFly * 4.6 + flPhase);',
            'float flW2 = sin(uTime * (flFreq * 1.6) - flFly * 7.8 + flPhase * 1.7);',
            'float flAmp = flFly * flFly * (0.55 + flWind * 1.65);',
            'transformed += objectNormal * (flAmp * (0.022 * flW1 + 0.007 * flW2));',
            'transformed.y += flAmp * 0.006 * cos(uTime * (flFreq * 0.8) - flFly * 3.9 + flPhase) - (1.0 - flWind) * flFly * 0.012;',
            'float flSlope = 0.7 * cos(uTime * flFreq - flFly * 4.6 + flPhase) + 0.3 * cos(uTime * (flFreq * 1.6) - flFly * 7.8 + flPhase * 1.7);',
            'vFlagWave = flFly * flSlope;',
          ].join('\n')
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vFlagWave;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= (1.0 + vFlagWave * 0.24);');
      patchFocusDim(shader);
    };
    flagMat.customProgramCacheKey = () => 'flag1';
  }
  return flagMat;
}

/** Glossy slate-blue glass for curtain walls and station vaults; glows warmly at night via `aEmis`. */
export function getGlassMaterial(): THREE.MeshStandardMaterial {
  if (!glassMat) {
    glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.45, flatShading: true });
    patchEmissive(glassMat, new THREE.Color('#ffc98a'), 1.25, 0.12);
    const glassBasePatch = glassMat.onBeforeCompile;
    const glassBaseKey = glassMat.customProgramCacheKey();
    glassMat.onBeforeCompile = (shader, renderer) => {
      glassBasePatch.call(glassMat, shader, renderer);
      shader.uniforms.uGlassWinter = wxUniforms.uWinter;
      shader.uniforms.uGlassLightning = wxUniforms.uLightning;
      shader.uniforms.uGlassTime = wxUniforms.uWxTime;
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nuniform float uGlassWinter;\nuniform float uGlassLightning;\nuniform float uGlassTime;\nfloat glH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat glN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);\n  return mix(mix(glH(i),glH(i+vec2(1.0,0.0)),f.x), mix(glH(i+vec2(0.0,1.0)),glH(i+vec2(1.0,1.0)),f.x), f.y); }'
        )
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            buildCloudShadowGlsl('vGlassPos', 'uGlassCloud', 'uGlassTime', 'glN', 0.30),
          ].join('\n')
        )
        .replace(
          '#include <normal_fragment_maps>',
          [
            '#include <normal_fragment_maps>',
            '{',
            '  vec3 glUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);',
            '  float glUpN = clamp(dot(normal, glUp), 0.0, 1.0);',
            '  if (uGlassWinter > 0.001 && glUpN > 0.72 && vEmis < 0.12) {',
            '    float gsn = glN(vGlassPos.xz * 2.1);',
            '    float gcov = uGlassWinter * smoothstep(0.72, 0.90, glUpN + (gsn - 0.5) * 0.1);',
            '    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.82, 0.89), gcov * 0.75);',
            '    roughnessFactor = mix(roughnessFactor, 0.85, gcov * 0.75);',
            '  }',
            '  if (uGlassLightning > 0.001) {',
            '    float glVLen = length(vViewPosition);',
            '    vec3 glV = glVLen > 1e-6 ? vViewPosition / glVLen : vec3(0.0, 0.0, 1.0);',
            '    float gfres = max(1.0 - clamp(abs(dot(normal, glV)), 0.0, 1.0), 0.0);',
            '    totalEmissiveRadiance += vec3(0.76, 0.88, 1.05) * (uGlassLightning * (0.28 + 0.72 * gfres * gfres) * 0.34);',
            '  }',
            '}',
          ].join('\n')
        );
    };
    glassMat.customProgramCacheKey = () => `${glassBaseKey}-wx`;
  }
  return glassMat;
}

/**
 * Painted steel and bronze (bridges, cranes, rails, catenary, the Helios statue). Shiny (roughness 0.4, metalness 0.6)
 * with a sky reflection by day, and it reads `aEmis` like the emissive material, so a floodlit metal statue can take the
 * same steady night wash without moving into the matte emissive batch (see `patchMetal`, `floodWash`).
 */
export function getMetalMaterial(): THREE.MeshStandardMaterial {
  if (!metalMat) {
    metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6, flatShading: true });
    patchMetal(metalMat, 0.05);
  }
  return metalMat;
}

/**
 * Terrain: matte vertex colours. Not `flatShading`: every GeoBatch triangle already carries its face
 * normal (identical look), and terrain risers deliberately share one normal per quad so cliff faces
 * shade evenly instead of as a derivative-normal sawtooth.
 * Night: high-albedo warm ground (beach sand, pale limestone, paving) is pulled toward a cool, darker
 * value so it sits in the navy night palette instead of glowing neutral grey under the blue fill.
 */
export function getTerrainMaterial(): THREE.MeshStandardMaterial {
  if (!terrainMat) {
    terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, flatShading: false });
    terrainMat.onBeforeCompile = (shader) => {
      shader.uniforms.uNight = nightUniform;
      shader.uniforms.uMoon = moonUniform;
      patchWeather(shader, buildWxSurface(true));
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;\nuniform vec4 uMoon;')
        .replace(
          '#include <lights_fragment_end>',
          [
            '#include <lights_fragment_end>',
            // [gfxLight] moonlit countryside: a cool fill on open ground, shaped by slope and height.
            'if (uMoon.w > 0.001) {',
            '  vec3 mN = inverseTransformDirection(normal, viewMatrix);',
            '  float mSlope = dot(mN, uMoon.xyz) - uMoon.y;',
            '  float mShade = clamp(1.0 + mSlope * ' + MOON_SLOPE_GAIN.toFixed(2) + ', 0.3, 1.8);',
            '  mShade *= 1.0 + ' + MOON_HEIGHT_LIFT.toFixed(2) + ' * clamp(vWxPos.y / 3.0, 0.0, 1.0);',
            '  mShade *= 0.3 + 0.7 * smoothstep(0.35, 0.8, mN.y);',
            '  vec3 mAlb = diffuseColor.rgb;',
            '  float mLum = dot(mAlb, vec3(0.2126, 0.7152, 0.0722));',
            '  mAlb *= min(1.0, 0.34 / max(mLum, 1e-3));',
            '  reflectedLight.indirectDiffuse += mAlb * vec3(' + MOON_FILL.map((v) => v.toFixed(4)).join(', ') + ') * (uMoon.w * mShade * (1.0 - 0.55 * uOvercast));',
            // Rock is warm or neutral (red at or above green), grass is not: steep grass keeps its moonlight.
            '  float mRock = (1.0 - smoothstep(0.72, 0.9, mN.y)) * smoothstep(0.7, 0.95, diffuseColor.r / max(diffuseColor.g, 1e-3));',
            '  reflectedLight.directDiffuse *= 1.0 - ' + MOON_ROCK_CUT.toFixed(2) + ' * uMoon.w * mRock;',
            '  reflectedLight.indirectDiffuse *= 1.0 - ' + MOON_ROCK_CUT.toFixed(2) + ' * uMoon.w * mRock;',
            '}',
          ].join('\n')
        )
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            'if (uNight > 0.0) {',
            '  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
            '  float bright = smoothstep(0.18, 0.6, lum);',
            '  float mxC = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b));',
            '  float mnC = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));',
            '  float paintSat = (mxC - mnC) / max(mxC, 1e-3);',
            '  float keepWarmPaint = 1.0 - 0.75 * smoothstep(0.75, 0.92, paintSat) * step(diffuseColor.g, diffuseColor.r);',
            '  vec3 cool = vec3(lum) * vec3(0.62, 0.72, 0.95);',
            '  diffuseColor.rgb = mix(diffuseColor.rgb, cool, uNight * (0.35 + 0.45 * bright) * keepWarmPaint);',
            '}',
            // [gfxLight] pale risers and sand stood out as flat stripes: compress them towards the meadow.
            'if (uMoon.w > 0.001) {',
            '  float pl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
            '  if (pl > ' + MOON_PALE_KNEE.toFixed(2) + ') diffuseColor.rgb *= mix(1.0, (' + MOON_PALE_KNEE.toFixed(2) + ' + (pl - ' + MOON_PALE_KNEE.toFixed(2) + ') * ' + MOON_PALE_KEEP.toFixed(2) + ') / pl, uMoon.w);',
            '}',
          ].join('\n')
        );
      patchFocusDim(shader);
    };
    terrainMat.customProgramCacheKey = () => 'terrain-wx1';
  }
  return terrainMat;
}

/** Translucent placement ghost. */
export function getGhostMaterial(): THREE.MeshStandardMaterial {
  if (!ghostMat) {
    ghostMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.6,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
  }
  return ghostMat;
}
