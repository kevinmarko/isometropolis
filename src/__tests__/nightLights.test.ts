import { describe, expect, it } from 'vitest';
import { getEmissiveMaterial, getGlassMaterial, windowOffFraction } from '../render3d/materials3d.ts';
import * as THREE from 'three';

describe('night window schedule', () => {
  it('residential windows stay on until late evening, dim after 23:00, recover by ~04:00', () => {
    expect(windowOffFraction(21, false)).toBe(0);
    expect(windowOffFraction(22.5, false)).toBe(0);
    expect(windowOffFraction(1.5, false)).toBeGreaterThan(0.6);
    expect(windowOffFraction(4.5, false)).toBeLessThan(0.05);
    expect(windowOffFraction(0, false)).toBeGreaterThan(windowOffFraction(23, false));
  });
  it('offices switch off in the evening but a few stay lit', () => {
    expect(windowOffFraction(14, true)).toBe(0);
    expect(windowOffFraction(22, true)).toBeGreaterThan(0.6);
    expect(windowOffFraction(2, true)).toBeLessThan(1);
    expect(windowOffFraction(2, true)).toBeGreaterThan(0.85);
    expect(windowOffFraction(7, true)).toBeLessThan(0.05);
  });
  it('patches the shader with the schedule (no extra vertex attributes)', () => {
    for (const mat of [getEmissiveMaterial(), getGlassMaterial()]) {
      const shader = { uniforms: {} as Record<string, unknown>, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\nvec3 totalEmissiveRadiance = emissive;' };
      (mat.onBeforeCompile as unknown as (s: typeof shader, r: THREE.WebGLRenderer) => void)(shader, null as never);
      expect(shader.uniforms.uHour).toBeDefined();
      expect(shader.fragmentShader).toContain('winOffFrac');
      expect(shader.vertexShader).toContain('vWPos');
      expect(shader.vertexShader.match(/attribute /g)?.length).toBe(1);
    }
  });
});
