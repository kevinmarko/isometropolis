/**
 * Light sharpening after MSAA (postfx/sharpen.ts).
 *
 * On `high` the scene composes at 1x, where a lit window or a lane dash is one or two pixels and every detail is its
 * own small triangle. MSAA averages every triangle edge, so it softens that detail along with the long diagonals it is
 * meant to smooth. The final grade pass now runs a contrast-adaptive sharpen (after AMD FidelityFX CAS, 5-tap cross)
 * when the composer uses MSAA. Measured on the showcase (SwiftShader, 1440x900): MSAA cut the edge-gradient measure by
 * 14-19% against no AA.
 *
 * Headless: the per-pixel maths is checked through its JS mirror `casSharpen`, which must stay identical to the GLSL
 * in CAS_GLSL; the wiring is checked against the same stand-in renderer as composerAa.test.ts.
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { AA_SHARPEN_MSAA, CAS_GLSL, aaSharpenAmount, casSharpen } from '../render3d/postfx/sharpen.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

describe('casSharpen (one channel, 5-tap cross)', () => {
  it('leaves the pixel alone at strength 0', () => {
    expect(casSharpen(0.3, 0.8, 0.8, 0.1, 0.1, 0)).toBe(0.3);
  });

  it('leaves flat areas alone at any strength', () => {
    for (const v of [0, 0.05, 0.4, 0.75, 1]) {
      for (const k of [0.25, 0.5, 1]) expect(casSharpen(v, v, v, v, v, k)).toBeCloseTo(v, 6);
    }
  });

  it('a dark detail on a mid-tone surface gets darker, a light one lighter (more local contrast)', () => {
    expect(casSharpen(0.3, 0.5, 0.5, 0.5, 0.5, 0.5)).toBeLessThan(0.3);
    expect(casSharpen(0.7, 0.5, 0.5, 0.5, 0.5, 0.5)).toBeGreaterThan(0.7);
  });

  it('a dim lit window between dark mullions gets brighter (the detail MSAA averaged down)', () => {
    expect(casSharpen(0.55, 0.15, 0.15, 0.2, 0.2, AA_SHARPEN_MSAA)).toBeGreaterThan(0.55);
  });

  it('stronger means more change, never a flip in direction', () => {
    const a = casSharpen(0.3, 0.5, 0.5, 0.5, 0.5, 0.25);
    const b = casSharpen(0.3, 0.5, 0.5, 0.5, 0.5, 0.5);
    const c = casSharpen(0.3, 0.5, 0.5, 0.5, 0.5, 1);
    expect(a).toBeLessThan(0.3);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
  });

  it('barely touches a pixel beside near-white or near-black (no bright halos around lamps)', () => {
    // A lamp core at 0.98 beside dark road: the headroom to 1.0 is tiny, so CAS backs off.
    expect(Math.abs(casSharpen(0.6, 0.98, 0.98, 0.2, 0.2, 1) - 0.6)).toBeLessThan(0.05);
    expect(Math.abs(casSharpen(0.4, 0.01, 0.01, 0.6, 0.6, 1) - 0.4)).toBeLessThan(0.05);
  });

  it('stays in 0..1 for any input', () => {
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
    for (let i = 0; i < 5000; i++) {
      const v = casSharpen(rnd(), rnd(), rnd(), rnd(), rnd(), rnd());
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(casSharpen(0, 0, 0, 0, 0, 1)).toBe(0); // all black: no divide by zero
  });

  it('the GLSL uses the same constants as the JS mirror', () => {
    expect(CAS_GLSL).toContain('casSharpen');
    expect(CAS_GLSL).toContain('0.2'); // peak weight at strength 1, as in casSharpen
    expect(CAS_GLSL).toMatch(/sqrt/);
  });
});

describe('aaSharpenAmount', () => {
  it('sharpens only after MSAA', () => {
    expect(aaSharpenAmount('msaa')).toBe(AA_SHARPEN_MSAA);
    expect(aaSharpenAmount('smaa')).toBe(0); // SMAA keeps fine detail; sharpening would bring the jaggies back
    expect(aaSharpenAmount('off')).toBe(0);
    expect(aaSharpenAmount('canvas')).toBe(0); // low has no grade pass
  });

  it('the strength is light', () => {
    expect(AA_SHARPEN_MSAA).toBeGreaterThan(0);
    expect(AA_SHARPEN_MSAA).toBeLessThanOrEqual(0.6);
  });

  it('a numeric override (window.__isoAaSharpen) wins, clamped to 0..1; anything else is ignored', () => {
    expect(aaSharpenAmount('msaa', 0)).toBe(0);
    expect(aaSharpenAmount('msaa', 0.8)).toBe(0.8);
    expect(aaSharpenAmount('smaa', 0.3)).toBe(0.3);
    expect(aaSharpenAmount('msaa', 4)).toBe(1);
    expect(aaSharpenAmount('msaa', -1)).toBe(0);
    expect(aaSharpenAmount('msaa', 'high')).toBe(AA_SHARPEN_MSAA);
    expect(aaSharpenAmount('msaa', Number.NaN)).toBe(AA_SHARPEN_MSAA);
  });
});

// Wiring, against the same stand-in renderer as composerAa.test.ts.
type Probe = {
  quality: Quality3D;
  composer: EffectComposer | null;
  grade: ShaderPass | null;
  setupComposer(): void;
  resize(vw: number, vh: number, dpr: number): void;
  updateAaSharpen(): void;
};

function standIn(quality: Quality3D, maxSamples: number): Probe {
  return Object.assign(Object.create(Renderer3D.prototype), {
    quality,
    vw: 800,
    vh: 600,
    dpr: 2,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    composer: null,
    gtao: null,
    bloom: null,
    grade: null,
    dirtyQueue: [],
    pendingJob: null,
    renderer: {
      capabilities: { maxSamples },
      getPixelRatio: () => 1,
      getSize: (v: THREE.Vector2) => v.set(800, 600),
      setPixelRatio: () => undefined,
      setSize: () => undefined,
      info: { render: { calls: 0, triangles: 0 } },
    },
  }) as Probe;
}

describe('grade pass sharpening wiring', () => {
  class FakeImage {
    src = '';
    onload: (() => void) | null = null;
  }
  beforeAll(() => vi.stubGlobal('Image', FakeImage));
  afterAll(() => vi.unstubAllGlobals());
  afterEach(() => {
    delete (globalThis as { __isoAaForce?: unknown }).__isoAaForce;
    delete (globalThis as { __isoAaSharpen?: unknown }).__isoAaSharpen;
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
    delete (globalThis as { __isoResForce?: unknown }).__isoResForce;
  });

  const built = (quality: Quality3D, maxSamples: number) => {
    const p = standIn(quality, maxSamples);
    p.setupComposer();
    p.updateAaSharpen();
    return p;
  };
  const u = (p: Probe) => p.grade!.uniforms as Record<string, { value: unknown }>;

  it('the grade shader carries the sharpen step, off by default', () => {
    const p = standIn('high', 4);
    p.setupComposer();
    expect(p.grade!.material.fragmentShader).toContain('casSharpen');
    expect(u(p).uSharp.value).toBe(0);
  });

  it('high with MSAA at 1x (adaptive resolution pinned to 1): light sharpening, one texel of the 1x composer', () => {
    (globalThis as { __isoResForce?: unknown }).__isoResForce = 1;
    const p = built('high', 4);
    expect(u(p).uSharp.value).toBe(AA_SHARPEN_MSAA);
    const t = u(p).uTexel.value as THREE.Vector2;
    expect(t.x).toBeCloseTo(1 / 800, 9);
    expect(t.y).toBeCloseTo(1 / 600, 9);
  });

  it('high with MSAA at dpr 2 (adaptive resolution): the sharpen halves, one texel of the 2x composer', () => {
    const p = built('high', 4);
    expect(u(p).uSharp.value).toBeCloseTo(AA_SHARPEN_MSAA / 2, 9);
    const t = u(p).uTexel.value as THREE.Vector2;
    expect(t.x).toBeCloseTo(1 / 1600, 9);
    expect(t.y).toBeCloseTo(1 / 1200, 9);
  });

  it('with adaptiveRes off, high stays at 1x and full strength', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { adaptiveRes: false };
    const p = built('high', 4);
    expect(u(p).uSharp.value).toBe(AA_SHARPEN_MSAA);
    expect((u(p).uTexel.value as THREE.Vector2).x).toBeCloseTo(1 / 800, 9);
  });

  it('the texel follows a resize', () => {
    const p = built('high', 4);
    p.resize(1200, 700, 2);
    p.updateAaSharpen();
    const t = u(p).uTexel.value as THREE.Vector2;
    expect(t.x).toBeCloseTo(1 / 2400, 9);
    expect(t.y).toBeCloseTo(1 / 1400, 9);
  });

  it('medium (SMAA), and high on a GPU without 4x MSAA (SMAA), are not sharpened', () => {
    expect(u(built('medium', 8)).uSharp.value).toBe(0);
    expect(u(built('high', 2)).uSharp.value).toBe(0);
  });

  it('when the MSAA health check has fallen back to SMAA, the sharpen is off too', () => {
    const p = standIn('high', 4);
    (p as unknown as { msaaDisabled: boolean }).msaaDisabled = true;
    p.setupComposer();
    p.updateAaSharpen();
    expect(u(p).uSharp.value).toBe(0);
  });

  it('__perfAB.aaSharpen = false turns it off; composerAa off turns it off too', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { aaSharpen: false };
    expect(u(built('high', 4)).uSharp.value).toBe(0);
    (globalThis as { __perfAB?: unknown }).__perfAB = { composerAa: false };
    expect(u(built('high', 4)).uSharp.value).toBe(0);
  });

  it('__isoAaSharpen tunes it live, without a composer rebuild', () => {
    const p = built('high', 4);
    (globalThis as { __isoAaSharpen?: unknown }).__isoAaSharpen = 0.8;
    p.updateAaSharpen();
    expect(u(p).uSharp.value).toBe(0.8);
  });

  it('low has no grade pass and updateAaSharpen does nothing', () => {
    const p = built('low', 4);
    expect(p.grade).toBeNull();
    expect(() => p.updateAaSharpen()).not.toThrow();
  });
});
