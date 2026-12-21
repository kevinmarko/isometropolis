/** GTAO at full composer resolution with an edge-preserving denoise (`gtaoCrisp`, postfx/sharedDepthGtao.ts). */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { SharedDepthGTAOPass, applyGtaoParams, gtaoParams, gtaoSizeFor } from '../render3d/postfx/sharedDepthGtao.ts';
import { perfOn } from '../render3d/perf/perfFlags.ts';

afterEach(() => {
  delete (globalThis as { __perfAB?: unknown }).__perfAB;
});

describe('gtaoSizeFor', () => {
  it('is the composer size at dpr <= 1.25, half of it above', () => {
    expect(gtaoSizeFor(1440, 900, 1)).toEqual({ w: 1440, h: 900, full: true });
    expect(gtaoSizeFor(1440, 900, 1.25)).toEqual({ w: 1800, h: 1125, full: true });
    expect(gtaoSizeFor(1440, 900, 1.5)).toEqual({ w: 1080, h: 675, full: false });
    expect(gtaoSizeFor(1440, 900, 2)).toEqual({ w: 1440, h: 900, full: false });
  });
  it('flag off is half of the viewport at every dpr (today)', () => {
    for (const d of [1, 1.25, 2]) expect(gtaoSizeFor(1441, 901, d, false)).toEqual({ w: 720, h: 450, full: false });
  });
  it('never returns 0', () => {
    expect(gtaoSizeFor(0, 0, 1)).toMatchObject({ w: 1, h: 1 });
  });
});

describe('gtaoParams', () => {
  it('flag off keeps today\'s exact numbers whatever the size', () => {
    for (const full of [true, false]) {
      const p = gtaoParams(false, full);
      expect(p.ao).toEqual({ radius: 0.9, distanceExponent: 1.4, thickness: 1.0, scale: 1.0, samples: 12 });
      expect(p.pd).toEqual({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 6 });
    }
  });
  it('crisp denoise is stricter on every edge term and cheaper per pixel at full resolution', () => {
    const off = gtaoParams(false, true);
    for (const full of [true, false]) {
      const on = gtaoParams(true, full);
      expect(on.pd.lumaPhi).toBeLessThan(off.pd.lumaPhi);
      expect(on.pd.depthPhi).toBeLessThan(off.pd.depthPhi);
      expect(on.pd.normalPhi).toBeGreaterThan(off.pd.normalPhi);
      expect(on.pd.radius).toBeLessThan(off.pd.radius);
    }
    expect(gtaoParams(true, true).ao.samples).toBeLessThan(off.ao.samples);
    // full and half resolution share one sample count, so a governor step never recompiles the shader
    expect(gtaoParams(true, false).ao.samples).toBe(gtaoParams(true, true).ao.samples);
  });
  it('applies to a real pass and can be switched back', () => {
    const gtao = new SharedDepthGTAOPass(new THREE.Scene(), new THREE.PerspectiveCamera(), 64, 64);
    applyGtaoParams(gtao, true, true);
    expect(gtao.pdMaterial.uniforms.depthPhi.value).toBe(1.2);
    expect(gtao.pdMaterial.uniforms.radius.value).toBe(4);
    expect(gtao.gtaoMaterial.defines.SAMPLES).toBe(8);
    applyGtaoParams(gtao, false, false);
    expect(gtao.pdMaterial.uniforms.depthPhi.value).toBe(2);
    expect(gtao.pdMaterial.uniforms.radius.value).toBe(5);
    gtao.dispose();
  });
});

describe('gtaoCrisp flag', () => {
  it('defaults on and switches off with __perfAB.gtaoCrisp = false', () => {
    expect(perfOn('gtaoCrisp')).toBe(true);
    (globalThis as { __perfAB?: unknown }).__perfAB = { gtaoCrisp: false };
    expect(perfOn('gtaoCrisp')).toBe(false);
  });
});
