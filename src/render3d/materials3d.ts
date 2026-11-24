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

function patchEmissive(mat: THREE.MeshStandardMaterial, glow: THREE.Color, strength: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;
    shader.uniforms.uGlow = { value: glow };
    shader.uniforms.uGlowStrength = { value: strength };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aEmis;\nvarying float vEmis;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmis = aEmis;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform float uNight;\nuniform vec3 uGlow;\nuniform float uGlowStrength;\nvarying float vEmis;'
      )
      .replace(
        'vec3 totalEmissiveRadiance = emissive;',
        'vec3 totalEmissiveRadiance = emissive + uGlow * (vEmis * uNight * uGlowStrength) * mix(vec3(1.0), vColor.rgb * 1.35 + 0.15, 0.45);'
      );
  };
  mat.customProgramCacheKey = () => `emis-${strength.toFixed(2)}-${glow.getHexString()}`;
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
    patchEmissive(stdEmisMat, new THREE.Color('#ffaa46'), 1.45);
  }
  return stdEmisMat;
}

/** Glossy slate-blue glass for curtain walls and station vaults; glows warmly at night via `aEmis`. */
export function getGlassMaterial(): THREE.MeshStandardMaterial {
  if (!glassMat) {
    glassMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.18, metalness: 0.55, flatShading: true });
    patchEmissive(glassMat, new THREE.Color('#ffaf52'), 1.15);
  }
  return glassMat;
}

/** Painted steel (bridges, cranes, rails, catenary). */
export function getMetalMaterial(): THREE.MeshStandardMaterial {
  if (!metalMat) {
    metalMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6, flatShading: true });
  }
  return metalMat;
}

/** Terrain: smooth-ish matte with vertex colours. */
export function getTerrainMaterial(): THREE.MeshStandardMaterial {
  if (!terrainMat) {
    terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0.0, flatShading: true });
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
