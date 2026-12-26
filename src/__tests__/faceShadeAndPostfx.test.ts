/**
 * Daytime face shading (walls away from the sun take less fill light), and the post-processing that each quality tier
 * builds, including the round night bloom and rain / snow particles staying under the bloom threshold. Headless: no
 * WebGL context, so the composer and passes are built against a stand-in renderer and nothing is drawn.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import {
  SIDE_SHADE_DAY,
  bloomBlurCoefficients,
  getEmissiveMaterial,
  getGlassMaterial,
  getMetalMaterial,
  getSideShadeUniform,
  getStdMaterial,
  setMaterialsSideShade,
  setMaterialsWeather,
  sideShadeFactor,
  sideShadeStrength,
} from '../render3d/materials3d.ts';
import { Renderer3D, computeEnvironmentLighting, type Quality3D } from '../render3d/renderer3d.ts';
import { Weather3D } from '../render3d/fx/weather3d.ts';

const compile = (mat: THREE.Material): { frag: string; uniforms: Record<string, { value: unknown }> } => {
  const shader = {
    uniforms: {} as Record<string, { value: unknown }>,
    vertexShader: THREE.ShaderLib.standard.vertexShader,
    fragmentShader: THREE.ShaderLib.standard.fragmentShader,
  };
  mat.onBeforeCompile(shader as never, undefined as never);
  return { frag: shader.fragmentShader, uniforms: shader.uniforms };
};

/** World normals (x, z) of the two walls the isometric camera sees at a camera rotation (diagonal views). */
const visibleWalls = (rot: number): Array<[number, number]> => {
  const all: Array<[number, number]> = [[1, 0], [0, 1], [-1, 0], [0, -1]];
  return [all[rot % 4], all[(rot + 1) % 4]];
};

describe('face shading', () => {
  afterEach(() => setMaterialsSideShade(0, 0, 0));

  it('is patched into the wall materials, after three has summed the lights', () => {
    for (const mat of [getStdMaterial(), getEmissiveMaterial(), getGlassMaterial(), getMetalMaterial()]) {
      const { frag, uniforms } = compile(mat);
      expect(uniforms.uSideShade).toBe(getSideShadeUniform());
      expect(frag).toContain('uniform vec3 uSideShade;');
      expect(frag.indexOf('reflectedLight.indirectDiffuse *=')).toBeGreaterThan(frag.indexOf('#include <lights_fragment_end>'));
      expect(frag).not.toContain('reflectedLight.indirectSpecular *=');
    }
  });

  it('cuts only the wall turned away from the sun; roofs and the lit wall keep their light', () => {
    for (let rot = 0; rot < 4; rot++) {
      const env = computeEnvironmentLighting(0.38, 'Summer', 'high', rot);
      const [sx, , sz] = env.sunDirection;
      const len = Math.hypot(sx, sz);
      const s = sideShadeStrength(env.weights.nightVis, 0);
      // of the four wall directions, two face the sun (factor 1) and two face away (cut)
      const factors = [0, 1, 2, 3].map((r) => {
        const [nx, nz] = visibleWalls(r)[0];
        return sideShadeFactor(nx, nz, sx / len, sz / len, 0.5, s);
      });
      expect(Math.max(...factors)).toBe(1);
      expect(Math.min(...factors)).toBeLessThan(1 - 0.5 * SIDE_SHADE_DAY);
      expect(sideShadeFactor(0, 0, sx / len, sz / len, 0.5, s)).toBe(1); // roof / flat ground
    }
  });

  it('goes easy on dark facades, and is off at night and under full cloud', () => {
    const pale = sideShadeFactor(1, 0, -1, 0, 0.5, SIDE_SHADE_DAY);
    const dark = sideShadeFactor(1, 0, -1, 0, 0.02, SIDE_SHADE_DAY);
    expect(pale).toBeCloseTo(1 - SIDE_SHADE_DAY, 6);
    expect(dark).toBeGreaterThan(1 - 0.4 * SIDE_SHADE_DAY);
    expect(sideShadeStrength(0, 0)).toBe(SIDE_SHADE_DAY);
    expect(sideShadeStrength(computeEnvironmentLighting(0.95).weights.nightVis, 0)).toBe(0);
    expect(sideShadeStrength(0, 1)).toBe(0);
    // a 30 degree roof facing away from the sun keeps all its fill; a 60 degree one keeps most; a wall is cut
    const s30 = Math.sin(Math.PI / 6), c30 = Math.cos(Math.PI / 6);
    expect(sideShadeFactor(-s30, 0, 1, 0, 0.5, SIDE_SHADE_DAY, c30)).toBe(1);
    expect(sideShadeFactor(-c30, 0, 1, 0, 0.5, SIDE_SHADE_DAY, s30)).toBeLessThan(1);
    expect(sideShadeFactor(-1, 0, 1, 0, 0.5, SIDE_SHADE_DAY, 0)).toBeCloseTo(1 - SIDE_SHADE_DAY, 6);
    setMaterialsSideShade(3, 4, 0.1);
    expect(getSideShadeUniform().value.x).toBeCloseTo(0.6, 6);
    expect(getSideShadeUniform().value.y).toBeCloseTo(0.8, 6);
  });
});

interface Tiers {
  setQuality(q: Quality3D): void;
  resize(vw: number, vh: number, dpr: number): void;
  composer: { passes: object[] } | null;
  gtao: object | null;
  bloom: { separableBlurMaterials: THREE.ShaderMaterial[]; renderTargetBright: THREE.WebGLRenderTarget } | null;
  grade: object | null;
  renderer: { shadowMap: { enabled: boolean } };
}

const makeTiers = (): Tiers => {
  const light = () => ({ shadow: { mapSize: new THREE.Vector2(), map: null, bias: 0, normalBias: 0, radius: 0 } });
  return Object.assign(Object.create(Renderer3D.prototype), {
    sun: light(),
    sunDyn: light(),
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    composer: null,
    gtao: null,
    bloom: null,
    grade: null,
    vw: 800,
    vh: 600,
    dpr: 2,
    renderer: {
      shadowMap: { enabled: true },
      getPixelRatio: () => 1,
      getSize: (v: THREE.Vector2) => v.set(800, 600),
      setPixelRatio: () => {},
      setSize: () => {},
    },
  }) as unknown as Tiers;
};

const expectRoundBloom = (t: Tiers): void => {
  const mats = t.bloom!.separableBlurMaterials;
  expect(mats).toHaveLength(5);
  for (const m of mats) {
    const r = (m.defines as Record<string, number>).KERNEL_RADIUS;
    expect(m.uniforms.gaussianCoefficients.value).toEqual(bloomBlurCoefficients(r));
  }
};

describe('quality tiers and post-processing', () => {
  it('low builds no composer, bloom, AO or shadows; medium adds bloom; high adds AO', () => {
    const t = makeTiers();
    t.setQuality('high');
    expect(t.composer!.passes).toHaveLength(6); // scene, gtao, edge, bloom, output, grade
    expect(t.gtao).not.toBeNull();
    expectRoundBloom(t);

    t.setQuality('low');
    expect(t.composer).toBeNull();
    expect(t.bloom).toBeNull();
    expect(t.gtao).toBeNull();
    expect(t.grade).toBeNull();
    expect(t.renderer.shadowMap.enabled).toBe(false);

    t.setQuality('medium');
    expect(t.composer!.passes).toHaveLength(5); // scene, edge, bloom, output, grade
    expect(t.gtao).toBeNull();
    expect(t.renderer.shadowMap.enabled).toBe(true);
    expectRoundBloom(t);
  });

  it('a window resize keeps the round kernel and the half-size bloom', () => {
    const t = makeTiers();
    t.setQuality('high');
    t.resize(1200, 700, 2);
    expectRoundBloom(t);
    // half the view, then UnrealBloomPass halves once more for its bright pass
    expect(t.bloom!.renderTargetBright.width).toBe(300);
    expect(t.bloom!.renderTargetBright.height).toBe(175);
  });
});

describe('rain and snow at night', () => {
  afterEach(() => {
    delete (globalThis as { __wx?: unknown }).__wx;
    setMaterialsWeather(0, 0, 0);
  });

  it('the falling particles stay far below the night bloom threshold, so they never glow', () => {
    const night = computeEnvironmentLighting(0.95, 'Winter', 'high');
    const wx = new Weather3D(new THREE.Scene());
    for (const [key, points] of [['rain', wx.rainLines], ['snow', wx.snowPoints]] as const) {
      (globalThis as { __wx?: unknown }).__wx = { rain: 0, snow: 0, [key]: 1 };
      for (let i = 1; i <= 30; i++) {
        wx.update({
          camera: new THREE.OrthographicCamera(), target: new THREE.Vector3(), halfW: 20, halfH: 12, zoom: 1, dpr: 1,
          dayTime: 0.95, nightFactor: night.nightFactor, timeSec: i * (key === 'rain' ? 1 : 100), season: 'Summer', weather: [],
        });
      }
      const u = (points.material as THREE.ShaderMaterial).uniforms;
      const c = u.uColor.value as THREE.Color;
      const added = (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) * (u.uAlpha.value as number);
      expect(points.visible).toBe(true);
      expect(added).toBeLessThan(0.5 * night.bloom.threshold);
    }
    wx.dispose();
  });
});
