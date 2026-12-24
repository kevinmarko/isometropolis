/**
 * Custom materials for dynamic 3D vehicles, V-shaped water wakes, and curved night light trails.
 */
import * as THREE from 'three';
import { getNightUniform, getSideShadeUniform, getTimeUniform, getWeatherUniforms, patchFocusDim } from '../materials3d.ts';
import { peopleGlslHeader } from './peopleLook.ts';

let vehicleMat: THREE.MeshStandardMaterial | null = null;
let depthMat: THREE.MeshDepthMaterial | null = null;
let wakeMat: THREE.ShaderMaterial | null = null;
let trailMat: THREE.MeshBasicMaterial | null = null;
let lightDotMat: THREE.ShaderMaterial | null = null;
let materialRefCount = 0;

export function acquireDynamicMaterials(): void {
  materialRefCount++;
}

export function releaseDynamicMaterials(): void {
  if (materialRefCount > 0) {
    materialRefCount--;
  }
  if (materialRefCount === 0) {
    disposeDynamicMaterialsNow();
  }
}

/**
 * Shared vehicle MeshStandardMaterial with:
 * - `aTint` vertex attribute (0..1): isolates `instanceColor` to paintable body panels so
 *   tires, chassis, cabin glass, headlights, and taillights retain true colors.
 * - `aEmis` vertex attribute:
 *   - 0.0: non-emissive body/chassis
 *   - 0.01..1.05: cabin/tram/train/ferry windows (dark in daylight, warm amber #ffd078 at night)
 *   - 1.05..2.85: self-colored HDR headlights (#fff4d6), taillights (#ff2424), taxi signs
 *   - 2.85..3.7: pulsing emergency strobes (fire_engine / medic_cart / police red), 3.7..4.5: the same strobe in antiphase (police blue)
 *   - >4.5: arcane glow, day and night (mage crystal, monster eyes, magma)
 * - `aTint >= 2`: civilian "looks" scheme (see peopleLook.ts): per-instance skin/hair/trouser/accent
 *   colours decoded from the packed instance tint, and per-look part visibility (hidden parts collapse).
 */
export function getDynamicVehicleMaterial(): THREE.MeshStandardMaterial {
  if (vehicleMat) return vehicleMat;

  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: true,
    roughness: 0.62,
    metalness: 0.15,
  });

  mat.onBeforeCompile = (shader) => {
    const wx = getWeatherUniforms();
    shader.uniforms.uNight = getNightUniform();
    shader.uniforms.uTime = getTimeUniform();
    shader.uniforms.uWindowGlow = { value: new THREE.Color('#ffd078') };
    shader.uniforms.uCloud = wx.uCloud;
    shader.uniforms.uOvercast = wx.uOvercast;
    shader.uniforms.uWet = wx.uWet;
    shader.uniforms.uLightning = wx.uLightning;
    shader.uniforms.uWxSky = wx.uWxSky;
    shader.uniforms.uSideShade = getSideShadeUniform();

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aEmis;\nattribute float aTint;\nattribute vec3 aLimb;\nattribute float aSwing;\nvarying float vEmis;\nvarying vec3 vDynWPos;\nvarying float vDynTint;\n' + peopleGlslHeader()
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
float dynLimbAng = 0.0;
if (abs(aLimb.x) > 0.001) {
  if (aLimb.y < 0.0) {
    float wingSide = position.x >= 0.0 ? 1.0 : -1.0;
    dynLimbAng = aSwing * aLimb.x * 0.52 * wingSide;
    float dc = cos(dynLimbAng);
    float ds = sin(dynLimbAng);
    float nx = objectNormal.x * dc - objectNormal.y * ds;
    float ny = objectNormal.x * ds + objectNormal.y * dc;
    objectNormal.x = nx;
    objectNormal.y = ny;
  } else {
    dynLimbAng = aSwing * aLimb.x * 0.52;
    float dc = cos(dynLimbAng);
    float ds = sin(dynLimbAng);
    float ny = objectNormal.y * dc - objectNormal.z * ds;
    float nz = objectNormal.y * ds + objectNormal.z * dc;
    objectNormal.y = ny;
    objectNormal.z = nz;
  }
}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vEmis = aEmis;
if (abs(aLimb.x) > 0.001) {
  float dc = cos(dynLimbAng);
  float ds = sin(dynLimbAng);
  if (aLimb.y < 0.0) {
    float pivY = -aLimb.y;
    float px = transformed.x;
    float py = transformed.y - pivY;
    transformed.x = px * dc - py * ds;
    transformed.y = pivY + px * ds + py * dc;
  } else {
    float py = transformed.y - aLimb.y;
    float pz = transformed.z - aLimb.z;
    transformed.y = aLimb.y + py * dc - pz * ds + abs(ds) * 0.010;
    transformed.z = aLimb.z + py * ds + pz * dc;
  }
}
if (dynHide > 0.5) transformed = vec3(0.0, 0.05, 0.0);
vDynTint = aTint;
vec4 dynWLocal = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  dynWLocal = instanceMatrix * dynWLocal;
#endif
vDynWPos = (modelMatrix * dynWLocal).xyz;`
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
float dynHide = 0.0;
#ifdef USE_INSTANCING_COLOR
if (aTint < 1.5) {
\tvColor.xyz *= mix( vec3( 1.0 ), instanceColor.xyz, aTint );
} else {
\tvec3 dynPplCol;
\tdynPeople(aTint, instanceColor.xyz, dynPplCol, dynHide);
\tvColor.xyz *= dynPplCol;
}
#else
if (aTint > 1.5) dynHide = float(((int(aTint + 0.5) - 2) >> 3) & 1); // no tint: everyone wears look 0
#endif`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uNight;
uniform float uTime;
uniform vec3 uWindowGlow;
uniform float uCloud;
uniform float uOvercast;
uniform float uWet;
uniform float uLightning;
uniform vec3 uWxSky;
uniform vec3 uSideShade;
varying float vEmis;
varying vec3 vDynWPos;
varying float vDynTint;
float dynH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float dynN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(dynH(i),dynH(i+vec2(1.0,0.0)),f.x), mix(dynH(i+vec2(0.0,1.0)),dynH(i+vec2(1.0,1.0)),f.x), f.y); }`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (uCloud > 0.001) {
  vec2 dynCp = vDynWPos.xz * 0.032 + vec2(uTime * 0.021, uTime * 0.009);
  float dynCn = dynN(dynCp) * 0.62 + dynN(dynCp * 2.3 + 7.1) * 0.38;
  diffuseColor.rgb *= 1.0 - uCloud * 0.3 * smoothstep(0.46, 0.68, dynCn);
}`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
float dynIsVeh = 1.0 - step(1.5, vDynTint);
vec3 dynUp = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
float dynUpN = clamp(dot(normal, dynUp), 0.0, 1.0);
float dynWetM = uWet * smoothstep(0.15, 0.92, dynUpN) * dynIsVeh;
if (dynWetM > 0.001) {
  diffuseColor.rgb *= 1.0 - dynWetM * 0.14 * (1.0 - step(0.05, vEmis));
  roughnessFactor = mix(roughnessFactor, 0.16, dynWetM * 0.85);
}
float dynVLen = length(vViewPosition);
vec3 dynV = dynVLen > 1e-6 ? vViewPosition / dynVLen : vec3(0.0, 0.0, 1.0);
float dynFresBase = max(1.0 - clamp(abs(dot(normal, dynV)), 0.0, 1.0), 0.0);
float dynFres = dynFresBase * dynFresBase;
float dynLum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
float dynPaintMask = smoothstep(0.025, 0.09, dynLum);
float dynBodyMask = dynIsVeh * (1.0 - step(0.05, vEmis)) * dynPaintMask;
if (dynBodyMask > 0.01) {
  float dynDay = (1.0 - dynNightOn) * (1.0 - max(uCloud, uOvercast) * 0.55);
  vec3 dynSunW = normalize(vec3(uSideShade.x, 0.62, uSideShade.y));
  vec3 dynSunV = normalize((viewMatrix * vec4(dynSunW, 0.0)).xyz);
  vec3 dynHVec = normalize(dynSunV + dynV);
  float dynSpec = pow(max(dot(normal, dynHVec), 0.0), 28.0);
  totalEmissiveRadiance += uWxSky * (dynBodyMask * dynFres * (0.14 * dynDay + 0.16 * dynWetM));
  totalEmissiveRadiance += vec3(1.0, 0.96, 0.88) * (dynBodyMask * dynSpec * dynDay * (0.18 + 0.14 * dynWetM));
}
if (uLightning > 0.001 && dynWetM > 0.001) {
  totalEmissiveRadiance += vec3(0.76, 0.88, 1.05) * (uLightning * dynWetM * (0.30 + 0.70 * dynFres) * 0.65);
}`
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        `float dynNightOn = smoothstep(0.0, 0.30, uNight);
vec3 dynEmisOut = vec3(0.0);
if (vEmis > 0.01 && vEmis <= 1.05) {
  dynEmisOut = uWindowGlow * (vEmis * dynNightOn * 2.4);
} else if (vEmis > 1.05 && vEmis <= 2.85) {
  dynEmisOut = vColor.rgb * ((vEmis - 1.0) * dynNightOn * 2.2);
} else if (vEmis > 4.5) {
  // Arcane band (AD8 military): self-coloured, slow breathing glow that also shows by day.
  float dynArc = 0.78 + 0.22 * sin(uTime * 2.6 + vEmis * 7.0);
  dynEmisOut = vColor.rgb * ((vEmis - 3.5) * dynArc * mix(0.6, 1.5, dynNightOn));
} else if (vEmis > 3.7) {
  // Antiphase strobe (police light bar): flashes while the 2.85..3.7 band is dark
  float dynPulseB = 0.35 + 0.65 * step(0.0, -sin(uTime * 16.0));
  dynEmisOut = vColor.rgb * (2.6 * dynPulseB * mix(0.6, 1.4, dynNightOn));
} else if (vEmis > 2.85) {
  float dynPulse = 0.35 + 0.65 * step(0.0, sin(uTime * 16.0));
  dynEmisOut = vColor.rgb * (2.6 * dynPulse * mix(0.6, 1.4, dynNightOn));
}
vec3 totalEmissiveRadiance = emissive + dynEmisOut;`
      );
    patchFocusDim(shader);
  };

  mat.customProgramCacheKey = () => 'iso-dyn-veh-v3';
  vehicleMat = mat;
  return mat;
}

/**
 * Shadow-map depth material for the dynamic instanced pools (assign as `customDepthMaterial`).
 * It mirrors the vehicle material's vertex logic: limbs swing in the shadow too, and parts hidden in
 * a person's look (aTint >= 2 scheme) collapse, so a hidden umbrella or stroller casts no phantom
 * shadow. Without it three's default depth material would draw every authored part.
 */
export function getDynamicDepthMaterial(): THREE.MeshDepthMaterial {
  if (depthMat) return depthMat;
  const mat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        '#include <common>\nattribute float aTint;\nattribute vec3 aLimb;\nattribute float aSwing;\n' + peopleGlslHeader()
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
float dynHide = 0.0;
#ifdef USE_INSTANCING_COLOR
if (aTint > 1.5) {
  vec3 dynPplCol;
  dynPeople(aTint, instanceColor.xyz, dynPplCol, dynHide);
}
#else
if (aTint > 1.5) dynHide = float(((int(aTint + 0.5) - 2) >> 3) & 1);
#endif
if (abs(aLimb.x) > 0.001) {
  if (aLimb.y < 0.0) {
    float wingSide = position.x >= 0.0 ? 1.0 : -1.0;
    float ang = aSwing * aLimb.x * 0.52 * wingSide;
    float dc = cos(ang);
    float ds = sin(ang);
    float pivY = -aLimb.y;
    float px = transformed.x;
    float py = transformed.y - pivY;
    transformed.x = px * dc - py * ds;
    transformed.y = pivY + px * ds + py * dc;
  } else {
    float ang = aSwing * aLimb.x * 0.52;
    float dc = cos(ang);
    float ds = sin(ang);
    float py = transformed.y - aLimb.y;
    float pz = transformed.z - aLimb.z;
    transformed.y = aLimb.y + py * dc - pz * ds + abs(ds) * 0.010;
    transformed.z = aLimb.z + py * ds + pz * dc;
  }
}
if (dynHide > 0.5) transformed = vec3(0.0, 0.05, 0.0);`
      );
  };
  mat.customProgramCacheKey = () => 'iso-dyn-depth-v1';
  depthMat = mat;
  return mat;
}

/**
 * V-shaped Kelvin wake shader material at WATER_Y + 0.005 (transparent, depthWrite: false).
 */
export function getWakeMaterial(): THREE.ShaderMaterial {
  if (wakeMat) return wakeMat;

  wakeMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: getTimeUniform(),
      uNight: getNightUniform(),
    },
    vertexShader: `
attribute float aWakeIntensity;
varying vec2 vUv;
varying float vIntensity;
void main() {
  vUv = uv;
  #ifdef USE_INSTANCING
    vIntensity = aWakeIntensity;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  #else
    vIntensity = 1.0;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  #endif
  gl_Position = projectionMatrix * mvPosition;
}
`,
    fragmentShader: `
uniform float uTime;
uniform float uNight;
varying vec2 vUv;
varying float vIntensity;
void main() {
  // vUv.x in [-1, 1] across width, vUv.y in [0, 1] from bow/stern backward
  float ax = abs(vUv.x);
  float v = clamp(vUv.y, 0.0, 1.0);

  // Diverging Kelvin V-wake arms starting from bow collar
  float armCenter = 0.08 + v * 0.80;
  float armDist = abs(ax - armCenter);
  float armWidth = 0.04 + v * 0.05;
  float vArm = smoothstep(armWidth, armWidth * 0.45, armDist);

  // Secondary inner wake ripple chevrons behind stern
  float insideV = step(ax, armCenter + 0.03) * smoothstep(0.18, 0.35, v);
  float chevron = smoothstep(0.55, 0.8, 0.5 + 0.5 * sin(v * 30.0 - uTime * 7.0 - ax * 9.0));
  float innerFoam = insideV * chevron * 0.38 * (1.0 - v * 0.45);

  // Crisp bow collar foam near v = 0..0.14
  float bowFoam = smoothstep(0.16, 0.0, v) * smoothstep(0.24, 0.02, ax);

  float fade = pow(max(1e-5, 1.0 - v), 1.35) * smoothstep(0.0, 0.04, v + 0.03);
  float alpha = clamp((vArm * 1.0 + innerFoam * 1.4 + bowFoam * 1.0) * fade * vIntensity * 1.25, 0.0, 0.85);
  if (alpha < 0.02) discard;

  vec3 dayCol = vec3(0.918, 0.965, 0.973);
  vec3 nightCol = vec3(0.48, 0.58, 0.72);
  vec3 col = mix(dayCol, nightCol, uNight * 0.85);
  alpha *= 1.0 - 0.55 * uNight;
  gl_FragColor = vec4(col * (1.0 - 0.3 * uNight), alpha);
}
`,
  });
  return wakeMat;
}

/**
 * Additive curved light trail material for night traffic ribbons (bloom-friendly HDR).
 */
export function getNightTrailMaterial(): THREE.MeshBasicMaterial {
  if (trailMat) return trailMat;

  trailMat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  return trailMat;
}

/** Dots at least this big (world diameter) are "beacons": strobes, lamps, runway lights. They get a pixel-size floor. */
export const LIGHT_BEACON_MIN_SIZE = 0.035;
/** Beacon floor in screen pixels: core diameter and halo diameter (so they still read at zoom 1.0-1.8). */
export const LIGHT_BEACON_CORE_PX = 3.4;
export const LIGHT_BEACON_HALO_PX = 15;
/**
 * [ad11] Car lamps (night head / tail / brake dots, 0.034 to 0.038) sit just above the beacon threshold so they grow with
 * the dark, but they are not beacons: at wide zoom every car on a quiet road drew the full 15 px beacon halo, which with
 * bloom read as a white orb floating over the road (worst where cars queue at a bridge end). Dots up to
 * LIGHT_LAMP_MAX_SIZE get a smaller pixel floor; strobes, runway lights and everything from 0.04 up keep the beacon floor.
 */
export const LIGHT_LAMP_MAX_SIZE = 0.0388;
export const LIGHT_LAMP_CORE_PX = 2.4;
export const LIGHT_LAMP_HALO_PX = 7.5;

const LIGHT_DOT_VERT = `
uniform float uViewW;
uniform float uBeaconMin;
uniform float uBeaconCorePx;
uniform float uBeaconHaloPx;
uniform float uLampMax;
uniform float uLampCorePx;
uniform float uLampHaloPx;
varying vec2 vP;
varying vec3 vCol;
varying float vCoreFrac;
varying float vBeacon;
void main() {
  float size = instanceMatrix[0][0];
  // Ortho camera: view units are world units, so pixels per unit follows the projection scale.
  float pxPerUnit = max(abs(projectionMatrix[0][0]) * uViewW * 0.5, 1e-4);
  float beacon = smoothstep(uBeaconMin - 0.004, uBeaconMin + 0.004, size);
  // Car lamps (just above the beacon threshold) keep a small pixel floor; true beacons keep the full one.
  float lamp = 1.0 - smoothstep(uLampMax, uLampMax + 0.0012, size);
  float corePx = mix(uBeaconCorePx, uLampCorePx, lamp);
  float haloPx = mix(uBeaconHaloPx, uLampHaloPx, lamp);
  beacon *= mix(1.0, 0.5, lamp);
  float coreD = max(size, beacon * corePx / pxPerUnit);
  float haloD = max(coreD * mix(2.8, 3.6, beacon), beacon * haloPx / pxPerUnit);
  vec4 mv = modelViewMatrix * (instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0));
  // Camera-facing quad, nudged towards the camera by its radius so it does not slice into the ground or the body.
  mv.xy += position.xy * haloD;
  mv.z += haloD * 0.5;
  gl_Position = projectionMatrix * mv;
  vP = position.xy * 2.0;
  vCoreFrac = coreD / haloD;
  vBeacon = beacon;
  #ifdef USE_INSTANCING_COLOR
  vCol = instanceColor;
  #else
  vCol = vec3(1.0);
  #endif
}`;

const LIGHT_DOT_FRAG = `
uniform float uCoreMax;
varying vec2 vP;
varying vec3 vCol;
varying float vCoreFrac;
varying float vBeacon;
void main() {
  float r = length(vP);
  if (r >= 1.0) discard;
  float core = 1.0 - smoothstep(vCoreFrac * 0.62, vCoreFrac, r);
  float m = max(max(vCol.r, vCol.g), max(vCol.b, 1e-3));
  // Round, soft halo (radial falloff); the core is capped so a tiny very bright dot cannot bloom into a hard square.
  float fall = 1.0 - smoothstep(vCoreFrac * 0.5, 1.0, r);
  float halo = fall * fall * mix(0.34, 0.55, vBeacon);
  vec3 hue = vCol / m;
  vec3 coreCol = vCol * min(1.0, uCoreMax / m);
  vec3 col = coreCol * core + hue * halo * min(m, 1.6) * 0.5;
  gl_FragColor = vec4(col, 1.0);
  #include <colorspace_fragment>
}`;

/**
 * Additive, camera-facing round light sprite for vehicle lights, strobes and lamps (per-instance HDR colour, not tone
 * mapped so bloom picks them up). A hard core plus a soft radial halo; beacon-sized dots keep a minimum pixel size.
 */
export function getLightDotMaterial(): THREE.ShaderMaterial {
  if (lightDotMat) return lightDotMat;
  lightDotMat = new THREE.ShaderMaterial({
    uniforms: {
      uViewW: { value: 1440 },
      uBeaconMin: { value: LIGHT_BEACON_MIN_SIZE },
      uBeaconCorePx: { value: LIGHT_BEACON_CORE_PX },
      uBeaconHaloPx: { value: LIGHT_BEACON_HALO_PX },
      uLampMax: { value: LIGHT_LAMP_MAX_SIZE },
      uLampCorePx: { value: LIGHT_LAMP_CORE_PX },
      uLampHaloPx: { value: LIGHT_LAMP_HALO_PX },
      uCoreMax: { value: 1.7 },
    },
    vertexShader: LIGHT_DOT_VERT,
    fragmentShader: LIGHT_DOT_FRAG,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    toneMapped: false,
    fog: false,
  });
  return lightDotMat;
}

function disposeDynamicMaterialsNow(): void {
  if (vehicleMat) {
    vehicleMat.dispose();
    vehicleMat = null;
  }
  if (depthMat) {
    depthMat.dispose();
    depthMat = null;
  }
  if (wakeMat) {
    wakeMat.dispose();
    wakeMat = null;
  }
  if (trailMat) {
    trailMat.dispose();
    trailMat = null;
  }
  if (lightDotMat) {
    lightDotMat.dispose();
    lightDotMat = null;
  }
}

export function disposeDynamicMaterials(): void {
  releaseDynamicMaterials();
}
