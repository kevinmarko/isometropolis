/**
 * crispShadow (WS2): tighter PCF radius on the sun shadow, behind the `crispShadow` PerfAB flag.
 * High 3.2 -> 1.8, medium 1.8 -> 1.2; flag off keeps today's numbers. The fitted window centre is snapped to whole
 * shadow-map texels (so edges do not crawl while panning); that is pinned here too.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { shadowBaseRadiusFor, emptyRect } from '../render3d/perf/shadowFit.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

type Probe = {
  quality: Quality3D;
  shadowBaseRadius: number;
  sun: THREE.DirectionalLight;
  sunDyn: THREE.DirectionalLight;
  applyShadowTierParams(): void;
  fitShadowCamera(t: THREE.Vector3, zoom: number, half: number, yMin: number, yMax: number, far: boolean): void;
};

function standIn(quality: Quality3D): Probe {
  const camera = new THREE.OrthographicCamera(-20, 20, 15, -15, 1, 500);
  camera.position.set(60, 60, 60);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const fwd = new THREE.Vector3(-0.4, -0.8, -0.3).normalize().negate(); // toward the sun
  const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), fwd).normalize();
  const up = new THREE.Vector3().crossVectors(fwd, right).normalize();
  const sun = new THREE.DirectionalLight();
  const sunDyn = new THREE.DirectionalLight();
  return Object.assign(Object.create(Renderer3D.prototype), {
    quality,
    shadowTierSize: quality === 'high' ? 4096 : 2048,
    shadowBaseRadius: 0,
    sun,
    sunDyn,
    camera,
    chunks: [],
    _inView: [],
    _sunFwd: fwd,
    _sunRight: right,
    _sunUp: up,
    _recvRect: emptyRect(),
    _groundRect: emptyRect(),
    _boxRect: emptyRect(),
    _tmpRect: emptyRect(),
    _shadowWin: emptyRect(),
    _snappedTarget: new THREE.Vector3(),
    _shadowLightPos: new THREE.Vector3(),
    _shadowTargetPos: new THREE.Vector3(),
    recvMinW: 0,
    cullStats: { view: 0, shadowOnly: 0, mapW: 0, mapH: 0, texelPx: 0, shadowRefreshes: 0, dynShadow: 0 },
    renderer: { capabilities: { maxTextureSize: 8192 } },
  }) as Probe;
}

const setAB = (ab: unknown): void => {
  (globalThis as { __perfAB?: unknown }).__perfAB = ab;
};
afterEach(() => setAB(undefined));

describe('shadowBaseRadiusFor', () => {
  it('flag off keeps today\'s radii exactly', () => {
    expect(shadowBaseRadiusFor(true, false)).toBe(3.2);
    expect(shadowBaseRadiusFor(false, false)).toBe(1.8);
  });
  it('flag on tightens both tiers, high stays softer than medium', () => {
    expect(shadowBaseRadiusFor(true, true)).toBe(1.8);
    expect(shadowBaseRadiusFor(false, true)).toBe(1.2);
    expect(shadowBaseRadiusFor(true, true)).toBeGreaterThan(shadowBaseRadiusFor(false, true));
  });
});

describe('applyShadowTierParams', () => {
  it('sets sun radius per tier, on by default', () => {
    const hi = standIn('high');
    hi.applyShadowTierParams();
    expect(hi.shadowBaseRadius).toBe(1.8);
    expect(hi.sun.shadow.radius).toBe(1.8);
    const med = standIn('medium');
    med.applyShadowTierParams();
    expect(med.sun.shadow.radius).toBe(1.2);
  });
  it('crispShadow = false restores 3.2 / 1.8', () => {
    setAB({ crispShadow: false });
    const hi = standIn('high');
    hi.applyShadowTierParams();
    expect(hi.sun.shadow.radius).toBe(3.2);
    const med = standIn('medium');
    med.applyShadowTierParams();
    expect(med.sun.shadow.radius).toBe(1.8);
  });
  it('bias values are unchanged by the flag', () => {
    const a = standIn('high');
    a.applyShadowTierParams();
    setAB({ crispShadow: false });
    const b = standIn('high');
    b.applyShadowTierParams();
    expect(a.sun.shadow.bias).toBe(b.sun.shadow.bias);
    expect(a.sun.shadow.normalBias).toBe(b.sun.shadow.normalBias);
    expect(a.sunDyn.shadow.normalBias).toBe(a.sun.shadow.normalBias);
  });
});

describe('fitShadowCamera', () => {
  it('re-reads the flag per frame and scales radius with the texel (near zoom: radius = base)', () => {
    const r = standIn('high');
    r.fitShadowCamera(new THREE.Vector3(0, 0, 0), 2, 30, 0, 10, false);
    expect(r.sun.shadow.radius).toBeCloseTo(1.8, 6);
    setAB({ crispShadow: false });
    r.fitShadowCamera(new THREE.Vector3(0, 0, 0), 2, 30, 0, 10, false);
    expect(r.sun.shadow.radius).toBeCloseTo(3.2, 6);
  });

  it('snaps the window centre to whole texels (no crawl while panning)', () => {
    const r = standIn('high');
    const texelOf = (): number => {
      const c = r.sun.shadow.camera;
      return (c.right - c.left) / r.sun.shadow.mapSize.x;
    };
    for (const x of [0, 0.013, 0.37, 1.91, 7.77]) {
      r.fitShadowCamera(new THREE.Vector3(x, 0, x * 0.6), 2, 30, 0, 10, false);
      const t = texelOf();
      const tgt = r.sun.target.position;
      const u = tgt.dot((r as unknown as { _sunRight: THREE.Vector3 })._sunRight);
      const v = tgt.dot((r as unknown as { _sunUp: THREE.Vector3 })._sunUp);
      expect(Math.abs(u / t - Math.round(u / t))).toBeLessThan(1e-3);
      expect(Math.abs(v / t - Math.round(v / t))).toBeLessThan(1e-3);
    }
  });
});
