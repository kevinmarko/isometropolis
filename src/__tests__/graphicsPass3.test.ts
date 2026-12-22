import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import {
  getStdMaterial,
  getTerrainMaterial,
  getTreeMaterial,
} from '../render3d/materials3d.ts';
import {
  getWaterMaterial,
  getWaterSeaRise,
  setWaterSeaRise,
} from '../render3d/water3d.ts';
import { shouldFloodDamClose } from '../render3d/dynamic/kineticInfra.ts';
import { computeEnvironmentLighting } from '../render3d/renderer3d.ts';

function compileMockShader(mat: THREE.Material) {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: `
#include <common>
#include <begin_vertex>
`,
    fragmentShader: `
#include <common>
#include <color_fragment>
#include <normal_fragment_maps>
#include <roughnessmap_fragment>
#include <emissivemap_fragment>
vec3 totalEmissiveRadiance = emissive;
#include <fog_fragment>
#include <tonemapping_fragment>
`,
  };
  mat.onBeforeCompile(shader as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
  return shader;
}

describe('Graphics Pass III contracts', () => {
  it('applies linear-to-sRGB wet-asphalt classification & puddle rain ripples only on terrain ground while preserving cache keys', () => {
    const std = getStdMaterial();
    const terrain = getTerrainMaterial();
    const tree = getTreeMaterial();

    expect(std.customProgramCacheKey()).toBe('std-wx1-side');
    expect(terrain.customProgramCacheKey()).toBe('terrain-wx1');
    expect(tree.customProgramCacheKey()).toBe('tree-wind1-wx1-side');

    const stdCompiled = compileMockShader(std);
    const terrainCompiled = compileMockShader(terrain);

    expect(terrainCompiled.fragmentShader).toContain('sqrt(max(diffuseColor.rgb');
    expect(terrainCompiled.fragmentShader).toContain('rFade');
    expect(stdCompiled.fragmentShader).not.toContain('sqrt(max(diffuseColor.rgb');
    expect(stdCompiled.fragmentShader).not.toContain('rFade');
    expect(terrainCompiled.fragmentShader).toContain('vWxPos.y * 0.22');
  });

  it('wires uSeaRise into the water vertex shader and clamps sea-level lift smoothly', () => {
    expect(setWaterSeaRise(0)).toBe(0);
    expect(getWaterSeaRise()).toBe(0);
    expect(setWaterSeaRise(75)).toBeCloseTo(0.0375, 5);
    expect(getWaterSeaRise()).toBeCloseTo(0.5, 5);
    expect(setWaterSeaRise(150)).toBeCloseTo(0.075, 5);
    expect(setWaterSeaRise(300)).toBeCloseTo(0.075, 5);
    expect(getWaterSeaRise()).toBe(1);

    const water = getWaterMaterial();
    const waterCompiled = compileMockShader({
      ...water,
      onBeforeCompile: water.onBeforeCompile,
    } as unknown as THREE.Material);
    expect(waterCompiled.vertexShader).toContain('uSeaRise * 0.075');
    expect(waterCompiled.fragmentShader).toContain('uWaterRain');
    expect(waterCompiled.fragmentShader).toContain('vWPos.y * 0.22');
    expect(setWaterSeaRise(0)).toBe(0);
  });

  it('closes flood_dam gates during nearby storms or sea-level surge >= 60 cm', () => {
    expect(shouldFloodDamClose(false, 0)).toBe(false);
    expect(shouldFloodDamClose(false, 59)).toBe(false);
    expect(shouldFloodDamClose(false, 60)).toBe(true);
    expect(shouldFloodDamClose(false, 120)).toBe(true);
    expect(shouldFloodDamClose(true, 0)).toBe(true);
  });

  it('lowers solar elevation in Winter and Autumn while preserving exact Summer noon elevation', () => {
    const summer = computeEnvironmentLighting(0.45, 'Summer', 'high');
    const spring = computeEnvironmentLighting(0.45, 'Spring', 'high');
    const autumn = computeEnvironmentLighting(0.45, 'Autumn', 'high');
    const winter = computeEnvironmentLighting(0.45, 'Winter', 'high');

    expect(summer.sunElevation).toBeCloseTo(0.62, 5);
    expect(spring.sunElevation).toBeLessThan(summer.sunElevation);
    expect(autumn.sunElevation).toBeLessThan(spring.sunElevation);
    expect(winter.sunElevation).toBeLessThan(autumn.sunElevation);
  });
});
