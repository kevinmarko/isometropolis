/**
 * Anti-aliasing of the post-processing composer (docs/superpowers/plans/2026-12-20-3d-polish-design.md, section 1).
 *
 * Before this change only the `low` tier (no composer, straight to the canvas) was anti-aliased: the composer's
 * targets are single-sample, so every edge was aliased before any pass ran. `high` now renders the scene into its own
 * 4x multisampled target (MsaaRenderPass) and `medium` adds an SMAA pass after the tone mapping.
 *
 * Headless: no WebGL context. The mode choice is a pure function, the passes are built (nothing is drawn) against a
 * stand-in renderer, and `render()` runs against a recording stand-in so the order of GL-facing calls is checked.
 * What only a real GPU can show (resolve of the multisampled depth, frame time, memory) is the job of
 * tools/aaEdgeProbe.mjs and `npm run perf:bench`.
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { COMPOSER_MSAA_SAMPLES, MsaaRenderPass, composerAaMode, type AaMode } from '../render3d/postfx/antialias.ts';
import { SharedDepthGTAOPass, makeDepthTarget } from '../render3d/postfx/sharedDepthGtao.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

type Force = unknown;

describe('composerAaMode', () => {
  const table: Array<[Quality3D, number, Force, AaMode]> = [
    // low has no composer: the canvas' own MSAA is the only anti-aliasing, whatever the GPU or the override says
    ['low', 0, undefined, 'canvas'],
    ['low', 4, undefined, 'canvas'],
    ['low', 8, undefined, 'canvas'],
    ['low', 8, 'msaa', 'canvas'],
    ['low', 8, 'off', 'canvas'],
    // high: MSAA when the GPU can do 4 samples, else SMAA
    ['high', 4, undefined, 'msaa'],
    ['high', 8, undefined, 'msaa'],
    ['high', 16, undefined, 'msaa'],
    ['high', 0, undefined, 'smaa'],
    ['high', 1, undefined, 'smaa'],
    ['high', 2, undefined, 'smaa'],
    ['high', 3, undefined, 'smaa'],
    ['high', Number.NaN, undefined, 'smaa'],
    // medium: always SMAA (an MSAA scene target costs too much memory there)
    ['medium', 0, undefined, 'smaa'],
    ['medium', 4, undefined, 'smaa'],
    ['medium', 8, undefined, 'smaa'],
    // the debug override wins; 'msaa' needs a GPU that can multisample at all
    ['high', 4, 'off', 'off'],
    ['medium', 8, 'off', 'off'],
    ['high', 4, 'smaa', 'smaa'],
    ['high', 0, 'msaa', 'smaa'],
    ['high', 1, 'msaa', 'smaa'],
    ['high', 2, 'msaa', 'msaa'],
    ['medium', 8, 'msaa', 'msaa'],
    ['medium', 0, 'msaa', 'smaa'],
    // anything that is not one of the three override words is ignored
    ['high', 4, 'bogus', 'msaa'],
    ['high', 4, 'canvas', 'msaa'],
    ['high', 4, 42, 'msaa'],
    ['medium', 8, null, 'smaa'],
  ];
  it.each(table)('%s, maxSamples %s, force %j -> %s', (quality, maxSamples, force, want) => {
    expect(composerAaMode(quality, maxSamples, force)).toBe(want);
  });

  it('asks the scene pass for 4 samples', () => {
    expect(COMPOSER_MSAA_SAMPLES).toBe(4);
  });
});

/** Records the GL-facing calls of a pass: enough of a WebGLRenderer for Pass.render() and FullScreenQuad. */
function recordingRenderer(scene?: THREE.Scene) {
  const log: string[] = [];
  const seen: { autoClearAtSceneDraw?: boolean; quadSource?: THREE.Texture | null; quadMaterial?: THREE.Material } = {};
  let current: THREE.WebGLRenderTarget | null = null;
  const names = new Map<unknown, string>();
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
      log.push(`target:${t === null ? 'screen' : (names.get(t) ?? 'other')}`);
    },
    clear: () => log.push('clear'),
    render: (obj: THREE.Object3D) => {
      if (scene && obj === scene) {
        seen.autoClearAtSceneDraw = r.autoClear;
        log.push('scene');
      } else {
        const mat = (obj as THREE.Mesh).material as THREE.ShaderMaterial;
        seen.quadMaterial = mat;
        seen.quadSource = (mat.uniforms?.tDiffuse?.value as THREE.Texture | undefined) ?? null;
        log.push('quad');
      }
    },
  };
  return { r: r as unknown as THREE.WebGLRenderer, raw: r, log, seen, name: (t: unknown, n: string) => names.set(t, n) };
}

describe('MsaaRenderPass', () => {
  const scene = new THREE.Scene();
  const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100);

  it('owns a 4x half-float target with a resolvable 24-bit depth texture', () => {
    const pass = new MsaaRenderPass(scene, cam, 64, 64, 4);
    const t = pass.target;
    expect(t.samples).toBe(4);
    expect(t.width).toBe(64);
    expect(t.height).toBe(64);
    expect(t.texture.type).toBe(THREE.HalfFloatType);
    // same colour space as the composer's own targets, or the copy would shift every colour
    expect(t.texture.colorSpace).toBe(makeDepthTarget(8, 8).texture.colorSpace);
    expect(t.depthBuffer).toBe(true);
    expect(t.resolveDepthBuffer).toBe(true); // three then blits DEPTH_BUFFER_BIT into the DepthTexture
    expect(t.stencilBuffer).toBe(false); // a stencil on one side only makes the depth blit fail
    expect(t.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(t.depthTexture!.type).toBe(THREE.UnsignedIntType); // DEPTH_COMPONENT24 on both sides of the blit
    expect(t.depthTexture!.format).toBe(THREE.DepthFormat);
    // identical depth format to the target the high tier used before, so GTAO sees the same kind of texture
    const old = makeDepthTarget(8, 8).depthTexture!;
    expect(t.depthTexture!.type).toBe(old.type);
    expect(t.depthTexture!.format).toBe(old.format);
    pass.dispose();
  });

  it('keeps the requested sample count (the renderer clamps it to MAX_SAMPLES)', () => {
    const p2 = new MsaaRenderPass(scene, cam, 8, 8, 2);
    expect(p2.target.samples).toBe(2);
    p2.dispose();
  });

  it('draws the scene into its own target, then copies the resolved colour into readBuffer without swapping', () => {
    const pass = new MsaaRenderPass(scene, cam, 64, 64, 4);
    const read = new THREE.WebGLRenderTarget(64, 64);
    const write = new THREE.WebGLRenderTarget(64, 64);
    const rec = recordingRenderer(scene);
    rec.name(pass.target, 'msaa');
    rec.name(read, 'read');
    rec.name(write, 'write');

    expect(pass.needsSwap).toBe(false); // like RenderPass: the next pass reads what this one put in readBuffer
    pass.render(rec.r, write, read, 0.016, false);

    expect(rec.log).toEqual(['target:msaa', 'clear', 'scene', 'target:read', 'quad']);
    expect(rec.seen.autoClearAtSceneDraw).toBe(false); // clears once itself, like RenderPass
    expect(rec.raw.autoClear).toBe(true); // and restores the renderer's setting
    expect(rec.seen.quadSource).toBe(pass.target.texture); // the resolved single-sample colour, not the renderbuffer
    expect(rec.seen.quadMaterial!.depthTest).toBe(false); // a stale depth in readBuffer must never reject the copy
    expect(rec.seen.quadMaterial!.depthWrite).toBe(false);
    pass.dispose();
  });

  it('copies to the screen when it is the last pass', () => {
    const pass = new MsaaRenderPass(scene, cam, 16, 16, 4);
    const rec = recordingRenderer(scene);
    rec.name(pass.target, 'msaa');
    pass.renderToScreen = true;
    pass.render(rec.r, new THREE.WebGLRenderTarget(16, 16), new THREE.WebGLRenderTarget(16, 16), 0, false);
    expect(rec.log).toEqual(['target:msaa', 'clear', 'scene', 'target:screen', 'quad']);
    pass.dispose();
  });

  it('follows composer.setSize with whole pixels', () => {
    const pass = new MsaaRenderPass(scene, cam, 64, 64, 4);
    pass.setSize(1200, 700);
    expect([pass.target.width, pass.target.height]).toEqual([1200, 700]);
    pass.setSize(1500.9, 875.4); // the composer multiplies by a fractional pixel ratio
    expect([pass.target.width, pass.target.height]).toEqual([1500, 875]);
    pass.setSize(0, 0);
    expect([pass.target.width, pass.target.height]).toEqual([1, 1]);
    pass.dispose();
  });

  it('dispose frees the target, its depth texture and the copy material', () => {
    const pass = new MsaaRenderPass(scene, cam, 8, 8, 4);
    const freed: string[] = [];
    pass.target.addEventListener('dispose', () => freed.push('target'));
    pass.target.depthTexture!.addEventListener('dispose', () => freed.push('depth'));
    const mat = (pass as unknown as { copyMaterial: THREE.ShaderMaterial }).copyMaterial;
    mat.addEventListener('dispose', () => freed.push('material'));
    pass.dispose();
    expect(freed).toEqual(expect.arrayContaining(['target', 'depth', 'material']));
  });
});

describe('SharedDepthGTAOPass depth source', () => {
  const makePass = (source?: () => THREE.DepthTexture | null) =>
    new SharedDepthGTAOPass(new THREE.Scene(), new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 100), 32, 32, source);
  const depth = () => {
    const d = new THREE.DepthTexture(8, 8);
    d.type = THREE.UnsignedIntType;
    d.format = THREE.DepthFormat;
    return d;
  };
  const bufferWith = (d: THREE.DepthTexture | null) => new THREE.WebGLRenderTarget(8, 8, { depthTexture: d });

  it('reads the depth from the supplied source when readBuffer has none (the MSAA composer)', () => {
    const msaaDepth = depth();
    const pass = makePass(() => msaaDepth);
    const rec = recordingRenderer();
    pass.render(rec.r, bufferWith(null), bufferWith(null), 0, false);
    expect(pass.gtaoMaterial.uniforms.tDepth.value).toBe(msaaDepth);
    expect(pass.pdMaterial.uniforms.tDepth.value).toBe(msaaDepth);
    expect(pass.needsSwap).toBe(true);
    expect(rec.log).toContain('quad'); // the AO passes really ran
    pass.dispose();
  });

  it('prefers the supplied source over readBuffer.depthTexture', () => {
    const msaaDepth = depth();
    const pass = makePass(() => msaaDepth);
    pass.render(recordingRenderer().r, bufferWith(null), bufferWith(depth()), 0, false);
    expect(pass.gtaoMaterial.uniforms.tDepth.value).toBe(msaaDepth);
    pass.dispose();
  });

  it('without a source it still uses readBuffer.depthTexture, as before', () => {
    const own = depth();
    const pass = makePass();
    pass.render(recordingRenderer().r, bufferWith(null), bufferWith(own), 0, false);
    expect(pass.gtaoMaterial.uniforms.tDepth.value).toBe(own);
    expect(pass.pdMaterial.uniforms.tDepth.value).toBe(own);
    pass.dispose();
  });

  it('with no depth anywhere it draws nothing and does not swap, so the frame keeps the scene instead of going black', () => {
    const pass = makePass(() => null);
    const rec = recordingRenderer();
    pass.render(rec.r, bufferWith(null), bufferWith(null), 0, false);
    expect(rec.log).toEqual([]);
    expect(pass.needsSwap).toBe(false);
    // and recovers on the next frame that has a depth
    pass.render(rec.r, bufferWith(null), bufferWith(depth()), 0, false);
    expect(pass.needsSwap).toBe(true);
    pass.dispose();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// setupComposer wiring, run for real against a stand-in renderer.

type Kind = 'scene' | 'msaa' | 'gtao' | 'bloom' | 'output' | 'smaa' | 'grade' | '?';
type Probe = {
  quality: Quality3D;
  composer: EffectComposer | null;
  gtao: SharedDepthGTAOPass | null;
  grade: ShaderPass | null;
  vw: number;
  vh: number;
  dpr: number;
  renderer: { capabilities?: { maxSamples: number } };
  setupComposer(): void;
  resize(vw: number, vh: number, dpr: number): void;
  getStats(): { aa: { mode: AaMode; samples: number; maxSamples: number }; calls: number };
};

function standIn(quality: Quality3D, maxSamples: number | undefined): Probe {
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
      capabilities: maxSamples === undefined ? undefined : { maxSamples },
      getPixelRatio: () => 1,
      getSize: (v: THREE.Vector2) => v.set(800, 600),
      setPixelRatio: () => undefined,
      setSize: () => undefined,
      info: { render: { calls: 0, triangles: 0 } },
    },
  }) as Probe;
}

function kinds(p: Probe): Kind[] {
  return (p.composer?.passes ?? []).map((pass): Kind => {
    if (pass instanceof MsaaRenderPass) return 'msaa';
    if (pass instanceof RenderPass) return 'scene';
    if (pass instanceof SharedDepthGTAOPass) return 'gtao';
    if (pass instanceof UnrealBloomPass) return 'bloom';
    if (pass instanceof OutputPass) return 'output';
    if (pass instanceof SMAAPass) return 'smaa';
    if (pass === p.grade) return 'grade';
    return '?';
  });
}

describe('setupComposer anti-aliasing', () => {
  // SMAAPass loads its two lookup tables through `new Image()`, which node does not have.
  class FakeImage {
    src = '';
    onload: (() => void) | null = null;
  }
  beforeAll(() => {
    vi.stubGlobal('Image', FakeImage);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });
  afterEach(() => {
    delete (globalThis as { __isoAaForce?: unknown }).__isoAaForce;
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
  });

  const built = (quality: Quality3D, maxSamples: number | undefined) => {
    const p = standIn(quality, maxSamples);
    p.setupComposer();
    return p;
  };

  it('high with 4+ samples: the scene pass is MSAA and feeds its depth to GTAO', () => {
    const p = built('high', 4);
    expect(kinds(p)).toEqual(['msaa', 'gtao', 'bloom', 'output', 'grade']);
    expect(p.getStats().aa).toEqual({ mode: 'msaa', samples: 4, maxSamples: 4 });

    const msaa = p.composer!.passes[0] as MsaaRenderPass;
    expect(msaa.target.samples).toBe(4);
    // The composer's ping-pong targets stay single-sample with no depth texture: samples there would make every
    // full-screen pass pay for a multisampled write and a resolve (design rejects this).
    for (const rt of [p.composer!.renderTarget1, p.composer!.renderTarget2]) {
      expect(rt.samples).toBe(0);
      expect(rt.depthTexture).toBeNull();
    }
    // GTAO reads the resolved depth of the MSAA target even though readBuffer has none
    const rec = recordingRenderer();
    p.gtao!.render(rec.r, new THREE.WebGLRenderTarget(8, 8), p.composer!.readBuffer, 0, false);
    expect(p.gtao!.gtaoMaterial.uniforms.tDepth.value).toBe(msaa.target.depthTexture);
    expect(p.gtao!.needsSwap).toBe(true);
  });

  it('high with 8 samples still asks for exactly 4', () => {
    const p = built('high', 8);
    expect((p.composer!.passes[0] as MsaaRenderPass).target.samples).toBe(COMPOSER_MSAA_SAMPLES);
    expect(p.getStats().aa).toEqual({ mode: 'msaa', samples: 4, maxSamples: 8 });
  });

  it.each([0, 1, 2, 3])('high on a GPU with MAX_SAMPLES %s falls back to SMAA, keeping GTAO and its depth target', (max) => {
    const p = built('high', max);
    expect(kinds(p)).toEqual(['scene', 'gtao', 'bloom', 'output', 'smaa', 'grade']);
    expect(p.getStats().aa).toEqual({ mode: 'smaa', samples: 0, maxSamples: max });
    // GTAO's own depth comes from the composer targets exactly as before
    expect(p.composer!.renderTarget1.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(p.composer!.renderTarget2.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    const rec = recordingRenderer();
    p.gtao!.render(rec.r, new THREE.WebGLRenderTarget(8, 8), p.composer!.readBuffer, 0, false);
    expect(p.gtao!.gtaoMaterial.uniforms.tDepth.value).toBe(p.composer!.readBuffer.depthTexture);
  });

  it('SMAA sits after the tone mapping and before the grade, so it sees sRGB and the grade dither stays unsmoothed', () => {
    for (const q of ['medium', 'high'] as const) {
      const k = kinds(built(q, 0));
      expect(k.indexOf('smaa')).toBe(k.indexOf('output') + 1);
      expect(k.indexOf('grade')).toBe(k.indexOf('smaa') + 1);
      expect(k[k.length - 1]).toBe('grade');
    }
  });

  it('medium uses SMAA whatever the GPU can multisample', () => {
    for (const max of [0, 4, 8]) {
      const p = built('medium', max);
      expect(kinds(p)).toEqual(['scene', 'bloom', 'output', 'smaa', 'grade']);
      expect(p.gtao).toBeNull();
      expect(p.getStats().aa).toEqual({ mode: 'smaa', samples: 0, maxSamples: max });
    }
  });

  it('low builds no composer and reports the canvas MSAA', () => {
    const p = built('low', 8);
    expect(p.composer).toBeNull();
    expect(p.getStats().aa).toEqual({ mode: 'canvas', samples: 0, maxSamples: 8 });
  });

  it('__isoAaForce picks the mode for A/B captures (applies on the next setupComposer)', () => {
    const force = (v: string) => ((globalThis as { __isoAaForce?: unknown }).__isoAaForce = v);

    force('off');
    let p = built('high', 8);
    expect(kinds(p)).toEqual(['scene', 'gtao', 'bloom', 'output', 'grade']);
    expect(p.getStats().aa.mode).toBe('off');
    expect(p.composer!.renderTarget1.depthTexture).toBeInstanceOf(THREE.DepthTexture); // today's high path, unchanged
    p = built('medium', 8);
    expect(kinds(p)).toEqual(['scene', 'bloom', 'output', 'grade']);

    force('smaa');
    p = built('high', 8);
    expect(kinds(p)).toEqual(['scene', 'gtao', 'bloom', 'output', 'smaa', 'grade']);

    force('msaa');
    p = built('high', 0);
    expect(p.getStats().aa.mode).toBe('smaa'); // no multisampling available: the override cannot make it so
    p = built('medium', 8);
    expect(kinds(p)).toEqual(['msaa', 'bloom', 'output', 'grade']);
    expect(p.getStats().aa.samples).toBe(4);
  });

  it('with the composerAa A/B flag off the composer is the old one, byte for byte', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { composerAa: false };
    expect(kinds(built('high', 8))).toEqual(['scene', 'gtao', 'bloom', 'output', 'grade']);
    expect(kinds(built('medium', 8))).toEqual(['scene', 'bloom', 'output', 'grade']);
    expect(built('high', 8).getStats().aa.mode).toBe('off');
    expect(built('low', 8).getStats().aa.mode).toBe('canvas'); // the canvas' MSAA is a context setting, not this flag
    // and the override does not revive it
    (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'msaa';
    expect(kinds(built('high', 8))).toEqual(['scene', 'gtao', 'bloom', 'output', 'grade']);
  });

  it('a stand-in without GPU capabilities still builds, and a missing SMAA lookup loader means no AA, not a crash', () => {
    vi.stubGlobal('Image', undefined); // SMAAPass: `new Image()` throws
    try {
      const p = built('medium', undefined);
      expect(kinds(p)).toEqual(['scene', 'bloom', 'output', 'grade']);
      expect(p.getStats().aa).toEqual({ mode: 'off', samples: 0, maxSamples: 0 });
      const h = built('high', undefined);
      expect(kinds(h)).toEqual(['scene', 'gtao', 'bloom', 'output', 'grade']);
      expect(h.getStats().aa.mode).toBe('off');
    } finally {
      vi.stubGlobal('Image', FakeImage);
    }
  });

  it('resize reaches the multisampled target and the SMAA buffers', () => {
    const hi = built('high', 4);
    hi.resize(1200, 700, 2);
    const msaa = hi.composer!.passes[0] as MsaaRenderPass;
    expect([msaa.target.width, msaa.target.height]).toEqual([1200, 700]); // high composes at 1x

    const med = built('medium', 4);
    med.resize(1200, 700, 2);
    const smaa = med.composer!.passes.find((x) => x instanceof SMAAPass) as SMAAPass;
    expect([smaa.edgesRT.width, smaa.edgesRT.height]).toEqual([1500, 875]); // medium composes at min(dpr, 1.25)
  });

  it('switching quality disposes the old passes, the multisampled target included', () => {
    const p = built('high', 4);
    const old = p.composer!.passes[0] as MsaaRenderPass;
    const freed: string[] = [];
    old.target.addEventListener('dispose', () => freed.push('target'));
    old.target.depthTexture!.addEventListener('dispose', () => freed.push('depth'));
    p.quality = 'medium';
    p.setupComposer();
    expect(freed).toEqual(expect.arrayContaining(['target', 'depth']));
    expect(kinds(p)).toEqual(['scene', 'bloom', 'output', 'smaa', 'grade']);
  });
});
