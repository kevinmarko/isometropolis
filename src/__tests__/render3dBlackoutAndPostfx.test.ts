/**
 * Blackout & Retina post-FX efficiency safeguards:
 *  1. `pixelBudgetCap` keeps 1440x900@2x at full 2x while capping 4K/5K viewports within VRAM budget.
 *  2. Shader NaN/Inf guards across materials, water, wake, GTAO, Poisson denoise, EdgeAccent, MSAA copy, and GradeShader.
 *  3. Single-pass MSAA -> SharedDepthGTAO+EdgeAccent composite skips redundant full-screen copy/edge passes, with fallbacks.
 *  4. WebGL context loss/restoration lifecycle on Renderer3D.
 *  5. `setWaterClimate` memoization.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_COMPOSER_PIXELS, pixelBudgetCap } from '../render3d/postfx/adaptiveResolution.ts';
import { MsaaRenderPass, SAFE_HDR_GLSL } from '../render3d/postfx/antialias.ts';
import { EdgeAccentPass, EdgeAccentShader } from '../render3d/postfx/edgeAccent.ts';
import { SharedDepthGTAOPass } from '../render3d/postfx/sharedDepthGtao.ts';
import { getEmissiveMaterial, getGlassMaterial, getMetalMaterial, getStdMaterial } from '../render3d/materials3d.ts';
import { getWaterClimateState, getWaterMaterial, setWaterClimate } from '../render3d/water3d.ts';
import { getWakeMaterial } from '../render3d/dynamic/materials.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

function recordingRenderer(scene?: THREE.Scene) {
  const log: string[] = [];
  let current: THREE.WebGLRenderTarget | null = null;
  const r = {
    autoClear: true,
    autoClearColor: true,
    autoClearDepth: true,
    autoClearStencil: false,
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 1,
    setClearColor: () => undefined,
    setClearAlpha: () => undefined,
    getRenderTarget: () => current,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      current = t;
      log.push(`target:${t === null ? 'screen' : t.texture.name || 'rt'}`);
    },
    clear: () => log.push('clear'),
    render: (obj: THREE.Object3D) => {
      if (scene && obj === scene) {
        log.push('scene');
      } else {
        const mat = (obj as THREE.Mesh).material as THREE.ShaderMaterial;
        log.push(`quad:${mat.name || 'anon'}`);
      }
    },
  };
  return { r: r as unknown as THREE.WebGLRenderer, log };
}

function makeDepth(): THREE.DepthTexture {
  const d = new THREE.DepthTexture(16, 16);
  d.type = THREE.UnsignedIntType;
  d.format = THREE.DepthFormat;
  return d;
}

describe('pixelBudgetCap', () => {
  it('allows full 2x Retina on standard laptop/desktop viewports', () => {
    expect(pixelBudgetCap(1440, 900, 2)).toBe(2);
    expect(pixelBudgetCap(1600, 900, 2)).toBe(2);
    expect(pixelBudgetCap(1036, 819, 2)).toBe(2);
    expect(pixelBudgetCap(1280, 800, 1)).toBe(1);
  });

  it('caps 4K/5K viewports so scene pixels never exceed MAX_COMPOSER_PIXELS', () => {
    const cap5k = pixelBudgetCap(2560, 1440, 2);
    expect(cap5k).toBeLessThan(2);
    expect(cap5k).toBeGreaterThanOrEqual(1);
    expect(2560 * 1440 * cap5k * cap5k).toBeLessThanOrEqual(MAX_COMPOSER_PIXELS + 1);
  });

  it('clamps invalid inputs safely', () => {
    expect(pixelBudgetCap(0, 0, Number.NaN)).toBe(1);
    expect(pixelBudgetCap(800, 600, 4)).toBe(2);
  });
});

describe('GLSL NaN / Inf guards', () => {
  it('patches GTAO and Poisson denoise shaders against zero-cross, OOB texelFetch, and pow NaNs', () => {
    const pass = new SharedDepthGTAOPass(new THREE.Scene(), new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100), 32, 32);
    const gtaoFrag = pass.gtaoMaterial.fragmentShader;
    const pdFrag = pass.pdMaterial.fragmentShader;

    expect(gtaoFrag).toContain('clamp(ivec2(uv * size)');
    expect(gtaoFrag).toContain('crLen > 1e-6 ? cr / crLen');
    expect(gtaoFrag).toContain('vdLen > 1e-5 ? dot(viewDir, viewDelta / vdLen)');
    expect(gtaoFrag).toContain('cosHorizons = clamp(cosHorizons, -1.0, 1.0);');
    expect(gtaoFrag).toContain('(ao >= 0.0 && ao <= 1.0)');
    expect(gtaoFrag).not.toContain('return normalize(cross(dpdx, dpdy));');

    expect(pdFrag).toContain('clamp(ivec2(uv * size)');
    expect(pdFrag).toContain('crLen > 1e-6 ? cr / crLen');
    expect(pdFrag).toContain('pow(max(normalDiff, 1e-5), normalPhi)');
    expect(pdFrag).toContain('all(greaterThanEqual(neighborColor, vec3(0.0)))');
    expect(pdFrag).not.toContain('return normalize(cross(dpdx, dpdy));');

    expect(pass.compositeMaterial.fragmentShader).toContain('safeHdr(');
    pass.dispose();
  });

  it('guards materials3d, water3d, wake, EdgeAccent, and GradeShader', () => {
    const fakeShader = (frag: string) => ({
      uniforms: {} as Record<string, { value: unknown }>,
      vertexShader: '#include <common>\n#include <begin_vertex>',
      fragmentShader: `#include <common>\n#include <color_fragment>\nvec4 diffuseColor = vec4( diffuse, opacity );\n#include <roughnessmap_fragment>\n#include <emissivemap_fragment>\n#include <normal_fragment_maps>\nvec3 totalEmissiveRadiance = emissive;\n#include <lights_fragment_end>\n${frag}`,
    });

    for (const mat of [getStdMaterial(), getEmissiveMaterial(), getGlassMaterial(), getMetalMaterial()]) {
      const sh = fakeShader('');
      mat.onBeforeCompile(sh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
      expect(sh.fragmentShader).not.toContain('normalize(cross(');
      expect(sh.fragmentShader).not.toContain('normalize(vViewPosition)');
    }

    const wSh = fakeShader('');
    getWaterMaterial().onBeforeCompile(wSh as unknown as THREE.WebGLProgramParametersWithUniforms, {} as THREE.WebGLRenderer);
    expect(wSh.fragmentShader).toContain('length(uCamToward) > 1e-6');
    expect(wSh.fragmentShader).toContain('pow(max(vColor / reflStrength, vec3(1e-5))');
    expect(wSh.fragmentShader).toContain('pow(max(lampN, 1e-5)');

    const wake = getWakeMaterial();
    expect(wake.fragmentShader).toContain('pow(max(1e-5, 1.0 - v)');

    expect(EdgeAccentShader.fragmentShader).toContain('safeHdr(');
    expect(SAFE_HDR_GLSL).toContain('safeHdrChannel');
  });
});

describe('Single-pass MSAA -> SharedDepthGTAO+EdgeAccent composite', () => {
  it('skips MsaaRenderPass copy and EdgeAccentPass render when SharedDepthGTAOPass composites both', () => {
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);
    let gtaoEnabled = true;
    let edgeEnabled = true;

    const msaa = new MsaaRenderPass(scene, cam, 32, 32, 4, () => gtaoEnabled || edgeEnabled);
    const edge = new EdgeAccentPass(() => msaa.target.depthTexture, () => msaa.target.texture);
    edge.update(0.12, cam, 32, 32);

    const gtao = new SharedDepthGTAOPass(
      scene,
      cam,
      32,
      32,
      () => msaa.target.depthTexture,
      () => msaa.target.texture,
      () => edge.getCompositeParams(),
    );

    const read = new THREE.WebGLRenderTarget(32, 32);
    read.texture.name = 'read';
    const write = new THREE.WebGLRenderTarget(32, 32);
    write.texture.name = 'write';

    const rec = recordingRenderer(scene);
    msaa.render(rec.r, write, read, 0, false);
    expect(rec.log).not.toContain('quad:MsaaRenderPass.copy');

    gtao.render(rec.r, write, read, 0, false);
    expect(gtao.compositeMaterial.uniforms.tDiffuse.value).toBe(msaa.target.texture);
    expect(gtao.compositeMaterial.uniforms.uEdgeAmount.value).toBeCloseTo(0.12, 6);
    expect(rec.log).toContain('quad:SharedDepthGTAO.composite');

    // EdgeAccent was already folded into SharedDepthGTAOPass's composite pass, so its own pass is a no-op
    const logBeforeEdge = rec.log.length;
    edge.render(rec.r, write, read);
    expect(edge.needsSwap).toBe(false);
    expect(rec.log.length).toBe(logBeforeEdge);

    // Fallback 1: GTAO disabled, EdgeAccent enabled -> MsaaRenderPass still skips copy, EdgeAccent reads MSAA texture directly
    gtaoEnabled = false;
    edgeEnabled = true;
    edge.update(0.12, cam, 32, 32);
    const rec2 = recordingRenderer(scene);
    msaa.render(rec2.r, write, read, 0, false);
    expect(rec2.log).not.toContain('quad:MsaaRenderPass.copy');
    edge.render(rec2.r, write, read);
    expect(edge.needsSwap).toBe(true);
    expect(edge.material.uniforms.tDiffuse.value).toBe(msaa.target.texture);
    expect(rec2.log).toContain('quad:EdgeAccent');

    // Fallback 2: both disabled -> MsaaRenderPass copies resolved colour into readBuffer for Bloom/Output
    edgeEnabled = false;
    const rec3 = recordingRenderer(scene);
    msaa.render(rec3.r, write, read, 0, false);
    expect(rec3.log).toContain('quad:MsaaRenderPass.copy');

    msaa.dispose();
    edge.dispose();
    gtao.dispose();
    read.dispose();
    write.dispose();
  });

  it('SharedDepthGTAOPass without colorSource still works with composer readBuffer (SMAA fallback)', () => {
    const depth = makeDepth();
    const gtao = new SharedDepthGTAOPass(new THREE.Scene(), new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100), 16, 16);
    const read = new THREE.WebGLRenderTarget(16, 16, { depthTexture: depth });
    const write = new THREE.WebGLRenderTarget(16, 16);
    const rec = recordingRenderer();
    gtao.render(rec.r, write, read, 0, false);
    expect(gtao.compositeMaterial.uniforms.tDiffuse.value).toBe(read.texture);
    expect(gtao.needsSwap).toBe(true);
    gtao.dispose();
    read.dispose();
    write.dispose();
  });
});

describe('WebGL context loss and restoration', () => {
  it('pauses rendering on webglcontextlost and rebuilds composer + invalidates chunks on restore', () => {
    interface ContextProbe {
      contextLost: boolean;
      handleContextLost: (e: Event) => void;
      handleContextRestored: () => void;
      quality: Quality3D;
      vw: number;
      vh: number;
      dpr: number;
      lastSkyKey: string;
      skyTex: THREE.DataTexture;
      sun: THREE.DirectionalLight;
      sunDyn: THREE.DirectionalLight;
      scene: { environment: THREE.Texture | null };
      renderer: Record<string, unknown>;
      setupComposer: () => void;
      resize: (vw: number, vh: number, dpr: number) => void;
      invalidateAll: () => void;
      render: Renderer3D['render'];
    }
    const r = Object.create(Renderer3D.prototype) as ContextProbe;

    const sunMapDispose = vi.fn();
    const sunDynMapDispose = vi.fn();
    const sun = new THREE.DirectionalLight();
    (sun.shadow as { map: unknown }).map = { dispose: sunMapDispose };
    const sunDyn = new THREE.DirectionalLight();
    (sunDyn.shadow as { map: unknown }).map = { dispose: sunDynMapDispose };
    const setupComposer = vi.fn();
    const resize = vi.fn();
    const invalidateAll = vi.fn();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    Object.assign(r, {
      contextLost: false,
      quality: 'high',
      vw: 800,
      vh: 600,
      dpr: 2,
      lastSkyKey: 'cached',
      skyTex: new THREE.DataTexture(new Uint8Array(4), 1, 1),
      sun,
      sunDyn,
      scene: { environment: null },
      renderer: {},
      setupComposer,
      resize,
      invalidateAll,
    });

    const preventDefault = vi.fn();
    r.handleContextLost({ preventDefault } as unknown as Event);
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(r.contextLost).toBe(true);
    expect(() => r.render({} as never, {} as never, 800, 600, { timeSec: 1 })).not.toThrow();

    r.handleContextRestored();
    expect(r.contextLost).toBe(false);
    expect(r.lastSkyKey).toBe('');
    expect(sunMapDispose).toHaveBeenCalledTimes(1);
    expect(sunDynMapDispose).toHaveBeenCalledTimes(1);
    expect(setupComposer).toHaveBeenCalledTimes(1);
    expect(resize).toHaveBeenCalledWith(800, 600, 2);
    expect(invalidateAll).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });
});

describe('setWaterClimate memoization', () => {
  afterEach(() => {
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
    setWaterClimate('temperate', undefined, 2026);
  });

  it('updates uniforms when climate, seed, or waterSatCap changes', () => {
    setWaterClimate('tropical', 'atoll_lagoon', 42);
    const s1 = getWaterClimateState();
    setWaterClimate('tropical', 'atoll_lagoon', 42);
    const s2 = getWaterClimateState();
    expect(s1).toEqual(s2);

    (globalThis as { __perfAB?: unknown }).__perfAB = { waterSatCap: false };
    setWaterClimate('tropical', 'atoll_lagoon', 42);
    expect(getWaterClimateState().calm).toBe(0);

    setWaterClimate('nordic', 'alpine_fjord', 99);
    expect(getWaterClimateState().lagoon).not.toEqual(s1.lagoon);
  });
});
