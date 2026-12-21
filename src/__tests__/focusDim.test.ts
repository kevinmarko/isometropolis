/**
 * Focus-mode background dimming (`uDim` / `patchFocusDim`):
 * verifies all 8 world materials (std, emissive, glass, metal, terrain, flag, water, dynamicVehicle)
 * bind the shared `getDimUniform()`, declare `uniform float uDim;` exactly once, inject the dim block
 * before `#include <tonemapping_fragment>`, and clamp `setMaterialsDim` cleanly in `[0, 1]`.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getBeamMaterial,
  getDimUniform,
  getEmissiveMaterial,
  getFlagMaterial,
  getGlassMaterial,
  getMetalMaterial,
  getNightUniform,
  getStdMaterial,
  getTerrainMaterial,
  getTreeMaterial,
  setMaterialsDim,
} from '../render3d/materials3d.ts';
import { StreetGlowLayer } from '../render3d/streetGlow.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';
import { disposeDynamicMaterials, getDynamicVehicleMaterial } from '../render3d/dynamic/materials.ts';

function compileFrag(mat: THREE.Material, baseLib: typeof THREE.ShaderLib.standard): {
  frag: string;
  uniforms: Record<string, { value: unknown }>;
} {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: baseLib.vertexShader,
    fragmentShader: baseLib.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return { frag: shader.fragmentShader, uniforms: shader.uniforms };
}

afterEach(() => {
  setMaterialsDim(0);
  disposeDynamicMaterials();
});

describe('focus dimming (uDim across all world materials)', () => {
  it('setMaterialsDim clamps values to [0, 1] and defaults non-finite values to 0', () => {
    setMaterialsDim(0.72);
    expect(getDimUniform().value).toBeCloseTo(0.72, 6);
    setMaterialsDim(3);
    expect(getDimUniform().value).toBe(1);
    setMaterialsDim(-0.5);
    expect(getDimUniform().value).toBe(0);
    setMaterialsDim(Number.NaN);
    expect(getDimUniform().value).toBe(0);
  });

  it('patches all 8 world materials with one uDim declaration and the guarded dim block before tonemapping', () => {
    const mats: Array<[string, THREE.Material]> = [
      ['std', getStdMaterial()],
      ['tree', getTreeMaterial()],
      ['emissive', getEmissiveMaterial()],
      ['glass', getGlassMaterial()],
      ['metal', getMetalMaterial()],
      ['terrain', getTerrainMaterial()],
      ['flag', getFlagMaterial()],
      ['water', getWaterMaterial()],
      ['dynamicVehicle', getDynamicVehicleMaterial()],
    ];

    for (const [name, mat] of mats) {
      const { frag, uniforms } = compileFrag(mat, THREE.ShaderLib.standard);
      expect(uniforms.uDim, `${name} shares dimUniform`).toBe(getDimUniform());
      const declCount = (frag.match(/uniform\s+float\s+uDim\s*;/g) ?? []).length;
      expect(declCount, `${name} uDim declaration count`).toBe(1);
      expect(frag, `${name} guarded dim block`).toContain('if (uDim > 0.001) {');
      expect(frag.indexOf('if (uDim > 0.001) {'), `${name} runs before tonemapping`).toBeLessThan(
        frag.indexOf('#include <tonemapping_fragment>')
      );
    }

    const beam = compileFrag(getBeamMaterial(), THREE.ShaderLib.basic);
    expect(beam.uniforms.uDim).toBe(getDimUniform());
    expect(beam.frag).toContain('uDim');

    const streetGlow = new StreetGlowLayer(getNightUniform());
    const glowMat = streetGlow.mesh.material as THREE.ShaderMaterial;
    expect(glowMat.uniforms.uDim).toBe(getDimUniform());
    expect(glowMat.fragmentShader).toContain('uDim');
    streetGlow.dispose();
  });
});
