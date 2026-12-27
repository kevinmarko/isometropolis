import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getGlassMaterial, getMetalMaterial } from '../render3d/materials3d.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';
import { computeEnvironmentLighting } from '../render3d/core/environmentLighting.ts';
import { GradeShader } from '../render3d/core/postfxConfig.ts';

function compileFrag(mat: THREE.MeshStandardMaterial): string {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: '#include <common>\n#include <begin_vertex>\n',
    fragmentShader: [
      '#include <color_fragment>',
      '#include <common>',
      'vec4 diffuseColor = vec4( diffuse, opacity );',
      '#include <roughnessmap_fragment>',
      '#include <emissivemap_fragment>',
      'vec3 totalEmissiveRadiance = emissive;',
      '#include <normal_fragment_maps>',
      '#include <fog_fragment>',
    ].join('\n'),
  };
  mat.onBeforeCompile(shader as never, null as never);
  return shader.fragmentShader;
}

describe('Dawn / Golden-Hour Specular & Harbor Water Reflections', () => {
  it('boosts glass and metal dawn/golden-hour grazing specular via existing uHour uniform', () => {
    const glassFrag = compileFrag(getGlassMaterial());
    expect(glassFrag).toContain('gGoldW');
    expect(glassFrag).toContain('gDawnW');
    expect(glassFrag).toContain('mix(0.22, 0.62, gLowSun)');

    const metalFrag = compileFrag(getMetalMaterial());
    expect(metalFrag).toContain('mGoldW');
    expect(metalFrag).toContain('mDawnW');
    expect(metalFrag).toContain('mix(0.24, 0.54, mLowSun)');
  });

  it('enhances warm dawn/golden-hour water glints & shore building reflections while preserving cache key and uWGfx count', () => {
    const waterMat = getWaterMaterial();
    expect(waterMat.customProgramCacheKey?.()).toBe('iso-water-v11');
    const waterFrag = compileFrag(waterMat);
    expect(waterFrag).toContain('warmReflTint');
    expect(waterFrag).toContain('dawnW * 0.82');
    expect((waterFrag.match(/if \(uWGfx > 0\.5\)/g) ?? []).length).toBe(3);
  });

  it('separates dawn cool rose-lavender shadow fill from golden-hour amber', () => {
    const dawn = computeEnvironmentLighting(0.19, 'Summer', 'high');
    const gold = computeEnvironmentLighting(0.68, 'Summer', 'high');

    const dawnGnd = new THREE.Color(dawn.hemiGroundColor);
    const dawnFog = new THREE.Color(dawn.fogColor);
    const dawnSh = new THREE.Color(dawn.grade.uShadowTint);
    const goldGnd = new THREE.Color(gold.hemiGroundColor);
    const goldFog = new THREE.Color(gold.fogColor);

    expect(dawnGnd.b).toBeGreaterThan(dawnGnd.g);
    expect(dawnFog.b).toBeGreaterThan(dawnFog.g);
    expect(dawnSh.b).toBeGreaterThan(dawnSh.g);
    expect(goldGnd.r).toBeGreaterThan(goldGnd.b);
    expect(goldFog.r).toBeGreaterThan(goldFog.b);
    expect(GradeShader.fragmentShader).toContain('vec3(0.016, 0.010, 0.032) * uDawn');
    expect(GradeShader.fragmentShader).toContain('vec3(1.0, 0.74, 0.76)');
  });
});
