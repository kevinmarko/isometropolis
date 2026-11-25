/**
 * Shared materials for the 3D renderer. Every chunk mesh uses these singletons so a whole
 * city renders with only a handful of shader programs.
 *
 * Night lighting: geometry tagged with the `aEmis` vertex attribute (0..1, see GeoBatch `e`)
 * glows with warm incandescent light scaled by the global night factor.
 */
import * as THREE from 'three';

const nightUniform = { value: 0 };
const timeUniform = { value: 0 };
/** Sky colour reflected by glass/metal (linear), updated by the renderer with the day cycle. */
const skyReflectUniform = { value: new THREE.Color('#8fc3ea') };

/** Additive: lets the renderer feed the current sky colour into glass/metal reflections. */
export function setMaterialsSkyColor(c: THREE.Color): void {
  skyReflectUniform.value.copy(c);
}

export function setMaterialsNightFactor(nf: number): void {
  nightUniform.value = nf;
}
export function setMaterialsTime(t: number): void {
  timeUniform.value = t;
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
function patchEmissive(mat: THREE.MeshStandardMaterial, glow: THREE.Color, strength: number, reflect = 0): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;
    shader.uniforms.uGlow = { value: glow };
    shader.uniforms.uGlowStrength = { value: strength };
    shader.uniforms.uSkyReflect = skyReflectUniform;
    shader.uniforms.uReflect = { value: reflect };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmis;\nvarying float vEmis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmis = aEmis;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform vec3 uGlow;\nuniform float uGlowStrength;\nuniform vec3 uSkyReflect;\nuniform float uReflect;\nvarying float vEmis;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        [
          'vec3 totalEmissiveRadiance = emissive;',
          '{',
          '  float vmax = max(max(vColor.r, vColor.g), max(vColor.b, 1e-3));',
          '  vec3 hue = vColor.rgb / vmax;',
          '  vec3 glowCol = mix(uGlow, hue * mix(vec3(1.0), uGlow, 0.25) * 1.1, 0.62);',
          '  float e = vEmis * uNight * uGlowStrength;',
          '  totalEmissiveRadiance += glowCol * e;',
          '  diffuseColor.rgb *= 1.0 - clamp(vEmis * uNight, 0.0, 1.0) * 0.55;',
          '  if (uReflect > 0.0) {',
          '    vec3 vN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));',
          '    float fres = pow(1.0 - clamp(abs(dot(vN, normalize(vViewPosition))), 0.0, 1.0), 2.0);',
          '    float skyAmt = uReflect * (0.35 + 0.65 * fres) * (1.0 - clamp(vEmis * uNight * 1.5, 0.0, 1.0));',
          '    totalEmissiveRadiance += uSkyReflect * skyAmt;',
          '  }',
          '}',
        ].join('\n')
      );
  };
  mat.customProgramCacheKey = () => `emis2-${strength.toFixed(2)}-${glow.getHexString()}-${reflect.toFixed(2)}`;
}

/** Sky-reflection only (no aEmis attribute required), for painted metal. */
function patchReflect(mat: THREE.MeshStandardMaterial, reflect: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyReflect = skyReflectUniform;
    shader.uniforms.uReflect = { value: reflect };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uSkyReflect;\nuniform float uReflect;')
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        [
          'vec3 totalEmissiveRadiance = emissive;',
          '{',
          '  vec3 vN = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));',
          '  float fres = pow(1.0 - clamp(abs(dot(vN, normalize(vViewPosition))), 0.0, 1.0), 3.0);',
          '  totalEmissiveRadiance += uSkyReflect * (uReflect * (0.25 + 0.75 * fres));',
          '}',
        ].join('\n')
      );
  };
  mat.customProgramCacheKey = () => `refl-${reflect.toFixed(2)}`;
}

let stdMat: THREE.MeshStandardMaterial | null = null;
let stdEmisMat: THREE.MeshStandardMaterial | null = null;
let glassMat: THREE.MeshStandardMaterial | null = null;
let metalMat: THREE.MeshStandardMaterial | null = null;
let ghostMat: THREE.MeshStandardMaterial | null = null;
let terrainMat: THREE.MeshStandardMaterial | null = null;

/** Matte vertex-coloured surfaces (brick, stone, roofs, asphalt, grass). */
export function getStdMaterial(): THREE.MeshStandardMaterial {
  if (!stdMat) {
    stdMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0.0, flatShading: true });
  }
  return stdMat;
}

/** Matte vertex-coloured surfaces that may glow at night (windows, lamps, signage) via `aEmis`. */
export function getEmissiveMaterial(): THREE.MeshStandardMaterial {
  if (!stdEmisMat) {
    stdEmisMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05, flatShading: true });
    patchEmissive(stdEmisMat, new THREE.Color('#ffb35c'), 1.7);
  }
  return stdEmisMat;
}

/** Glossy slate-blue glass for curtain walls and station vaults; glows warmly at night via `aEmis`. */
export function getGlassMaterial(): THREE.MeshStandardMaterial {
  if (!glassMat) {
    glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.14, metalness: 0.45, flatShading: true });
    patchEmissive(glassMat, new THREE.Color('#ffc98a'), 1.25, 0.12);
  }
  return glassMat;
}

/** Painted steel (bridges, cranes, rails, catenary). */
export function getMetalMaterial(): THREE.MeshStandardMaterial {
  if (!metalMat) {
    metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.6, flatShading: true });
    patchReflect(metalMat, 0.05);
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
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float uNight;')
        .replace(
          '#include <color_fragment>',
          [
            '#include <color_fragment>',
            'if (uNight > 0.0) {',
            '  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));',
            '  float bright = smoothstep(0.18, 0.6, lum);',
            '  vec3 cool = vec3(lum) * vec3(0.62, 0.72, 0.95);',
            '  diffuseColor.rgb = mix(diffuseColor.rgb, cool, uNight * (0.35 + 0.45 * bright));',
            '}',
          ].join('\n')
        );
    };
    terrainMat.customProgramCacheKey = () => 'terrain-night1';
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
