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
 *
 * The runtime guard against a silent black frame (the first-frames health check of an MSAA composer and the sticky
 * fallback to SMAA) is tested at the bottom against a stub GL context: the pure verdict helpers, the probe's GL calls,
 * and `Renderer3D.drawFrame` with a recording stand-in for the composer.
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import {
  COMPOSER_MSAA_SAMPLES,
  GL_FRAMEBUFFER_COMPLETE,
  MSAA_HEALTH_FRAMES,
  MsaaRenderPass,
  composerAaMode,
  drainGlErrors,
  framebufferLooksBlack,
  msaaHealthVerdict,
  probeGrid,
  probeMsaaHealth,
  type AaMode,
} from '../render3d/postfx/antialias.ts';
import { SharedDepthGTAOPass, makeDepthTarget } from '../render3d/postfx/sharedDepthGtao.ts';
import { EdgeAccentPass } from '../render3d/postfx/edgeAccent.ts';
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

  // The runtime health check sets a sticky flag on the renderer; from then on 'msaa' is never chosen, forced or not,
  // while the other explicit forces keep working.
  const disabled: Array<[Quality3D, number, Force, AaMode]> = [
    ['high', 8, undefined, 'smaa'],
    ['high', 4, undefined, 'smaa'],
    ['medium', 8, undefined, 'smaa'],
    ['high', 8, 'msaa', 'smaa'], // the force cannot revive a path the driver rejected (it would loop the fallback)
    ['medium', 8, 'msaa', 'smaa'],
    ['high', 8, 'smaa', 'smaa'],
    ['high', 8, 'off', 'off'],
    ['medium', 8, 'off', 'off'],
    ['low', 8, undefined, 'canvas'],
    ['low', 8, 'msaa', 'canvas'],
  ];
  it.each(disabled)('msaaDisabled: %s, maxSamples %s, force %j -> %s', (quality, maxSamples, force, want) => {
    expect(composerAaMode(quality, maxSamples, force, true)).toBe(want);
  });

  it('msaaDisabled false or omitted changes nothing', () => {
    for (const [quality, maxSamples, force, want] of table) {
      expect(composerAaMode(quality, maxSamples, force, false)).toBe(want);
    }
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

type Kind = 'scene' | 'msaa' | 'gtao' | 'edge' | 'bloom' | 'output' | 'smaa' | 'grade' | '?';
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
  getStats(): { aa: { mode: AaMode; samples: number; maxSamples: number; fallback?: string }; calls: number };
  // first-frames MSAA health check (renderer3d.ts)
  msaaDisabled?: boolean;
  msaaGuard: { framesLeft: number } | null | undefined;
  lastFrameMs: number;
  drawFrame(t0: number): void;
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
    if (pass instanceof EdgeAccentPass) return 'edge';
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
    expect(kinds(p)).toEqual(['msaa', 'gtao', 'edge', 'bloom', 'output', 'grade']);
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
    expect(kinds(p)).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'smaa', 'grade']);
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
      expect(kinds(p)).toEqual(['scene', 'edge', 'bloom', 'output', 'smaa', 'grade']);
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
    expect(kinds(p)).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'grade']);
    expect(p.getStats().aa.mode).toBe('off');
    expect(p.composer!.renderTarget1.depthTexture).toBeInstanceOf(THREE.DepthTexture); // today's high path, unchanged
    p = built('medium', 8);
    expect(kinds(p)).toEqual(['scene', 'edge', 'bloom', 'output', 'grade']);

    force('smaa');
    p = built('high', 8);
    expect(kinds(p)).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'smaa', 'grade']);

    force('msaa');
    p = built('high', 0);
    expect(p.getStats().aa.mode).toBe('smaa'); // no multisampling available: the override cannot make it so
    p = built('medium', 8);
    expect(kinds(p)).toEqual(['msaa', 'edge', 'bloom', 'output', 'grade']);
    expect(p.getStats().aa.samples).toBe(4);
  });

  it('with the composerAa A/B flag off the composer is the old one, byte for byte', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { composerAa: false };
    expect(kinds(built('high', 8))).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'grade']);
    expect(kinds(built('medium', 8))).toEqual(['scene', 'edge', 'bloom', 'output', 'grade']);
    expect(built('high', 8).getStats().aa.mode).toBe('off');
    expect(built('low', 8).getStats().aa.mode).toBe('canvas'); // the canvas' MSAA is a context setting, not this flag
    // and the override does not revive it
    (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'msaa';
    expect(kinds(built('high', 8))).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'grade']);
  });

  it('a stand-in without GPU capabilities still builds, and a missing SMAA lookup loader means no AA, not a crash', () => {
    vi.stubGlobal('Image', undefined); // SMAAPass: `new Image()` throws
    try {
      const p = built('medium', undefined);
      expect(kinds(p)).toEqual(['scene', 'edge', 'bloom', 'output', 'grade']);
      expect(p.getStats().aa).toEqual({ mode: 'off', samples: 0, maxSamples: 0 });
      const h = built('high', undefined);
      expect(kinds(h)).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'grade']);
      expect(h.getStats().aa.mode).toBe('off');
    } finally {
      vi.stubGlobal('Image', FakeImage);
    }
  });

  it('resize reaches the multisampled target and the SMAA buffers', () => {
    const hi = built('high', 4);
    hi.resize(1200, 700, 2);
    const msaa = hi.composer!.passes[0] as MsaaRenderPass;
    expect([msaa.target.width, msaa.target.height]).toEqual([2400, 1400]); // high composes at min(dpr, 2) (adaptiveRes)
    (globalThis as { __perfAB?: unknown }).__perfAB = { adaptiveRes: false };
    hi.resize(1200, 700, 2);
    expect([msaa.target.width, msaa.target.height]).toEqual([1200, 700]); // flag off: high composes at 1x, as before
    delete (globalThis as { __perfAB?: unknown }).__perfAB;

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
    expect(kinds(p)).toEqual(['scene', 'edge', 'bloom', 'output', 'smaa', 'grade']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Runtime guard against a silent black frame (first-frames health check of an MSAA composer).
//
// If a driver rejects the multisampled RGBA16F colour or the depth blit, three@0.170 draws a black or garbage frame
// with no JS error. These tests drive the guard against a stub GL context: nothing is drawn, but every call the guard
// makes (getError, framebuffer binds, checkFramebufferStatus, readPixels, render-target restore) is recorded in order.

const HEALTHY: [number, number, number] = [96, 140, 188];
const FB_COMPLETE = GL_FRAMEBUFFER_COMPLETE; // 0x8cd5
const FB_INCOMPLETE_MULTISAMPLE = 0x8d56;
const GL_INVALID_OPERATION = 0x0502;
const GL_INVALID_ENUM = 0x0500;

/** A pixel buffer of `n` identical RGBA points. */
const pixels = (rgb: [number, number, number], a = 255, n = 16) => {
  const out = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) out.set([rgb[0], rgb[1], rgb[2], a], i * 4);
  return out;
};

describe('framebufferLooksBlack', () => {
  it('is true only when every sampled red, green and blue byte is exactly zero', () => {
    expect(framebufferLooksBlack(pixels([0, 0, 0]))).toBe(true);
    expect(framebufferLooksBlack(pixels(HEALTHY))).toBe(false);
  });

  it('one non-zero channel anywhere in the grid is a live frame', () => {
    for (const channel of [0, 1, 2]) {
      for (const point of [0, 7, 15]) {
        const px = pixels([0, 0, 0]);
        px[point * 4 + channel] = 1; // a single dither-sized byte is enough
        expect(framebufferLooksBlack(px)).toBe(false);
      }
    }
  });

  it('ignores alpha: the canvas is opaque, a black frame can still read back with alpha 255 (or 0)', () => {
    expect(framebufferLooksBlack(pixels([0, 0, 0], 255))).toBe(true);
    expect(framebufferLooksBlack(pixels([0, 0, 0], 0))).toBe(true);
    expect(framebufferLooksBlack(pixels([0, 1, 0], 0))).toBe(false);
  });

  it('nothing read is not evidence of a black frame', () => {
    expect(framebufferLooksBlack(new Uint8Array(0))).toBe(false);
    expect(framebufferLooksBlack(new Uint8Array(3))).toBe(false); // less than one RGBA point
    expect(framebufferLooksBlack(null as unknown as Uint8Array)).toBe(false);
  });
});

describe('msaaHealthVerdict', () => {
  const ok = { status: FB_COMPLETE, glError: [] as number[], pixels: pixels(HEALTHY) };

  it('passes a complete framebuffer, no GL error and a live frame', () => {
    expect(msaaHealthVerdict(ok)).toEqual({ ok: true });
    expect(msaaHealthVerdict({ ...ok, glError: 0 })).toEqual({ ok: true });
  });

  it('what could not be checked does not fail the guard (no framebuffer yet, nothing read)', () => {
    expect(msaaHealthVerdict({ status: null, glError: [], pixels: null })).toEqual({ ok: true });
    expect(msaaHealthVerdict({ status: null, glError: null, pixels: new Uint8Array(0) })).toEqual({ ok: true });
  });

  it('an incomplete multisampled framebuffer fails and names the status', () => {
    const v = msaaHealthVerdict({ ...ok, status: FB_INCOMPLETE_MULTISAMPLE });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.reason).toContain('FRAMEBUFFER_INCOMPLETE_MULTISAMPLE');
      expect(v.reason).toContain('multisampled framebuffer');
    }
  });

  it('an unknown status is reported in hex, and the framebuffer that failed is named', () => {
    const v = msaaHealthVerdict({ ...ok, status: 0x1234, framebuffer: 'resolve' });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.reason).toContain('0x1234');
      expect(v.reason).toContain('resolve framebuffer');
    }
  });

  it('any WebGL error fails, whichever way it is given, and is named once', () => {
    for (const glError of [GL_INVALID_OPERATION, [GL_INVALID_OPERATION], [GL_INVALID_OPERATION, GL_INVALID_OPERATION]]) {
      const v = msaaHealthVerdict({ ...ok, glError });
      expect(v.ok).toBe(false);
      if (!v.ok) expect(v.reason.match(/INVALID_OPERATION/g)).toHaveLength(1);
    }
    const v = msaaHealthVerdict({ ...ok, glError: [GL_INVALID_ENUM, GL_INVALID_OPERATION] });
    if (!v.ok) expect(v.reason).toMatch(/INVALID_ENUM.*INVALID_OPERATION/);
  });

  it('a solid black readback fails', () => {
    const v = msaaHealthVerdict({ ...ok, pixels: pixels([0, 0, 0]) });
    expect(v.ok).toBe(false);
    if (!v.ok) expect(v.reason).toMatch(/black/);
  });

  it('reports every failing check, not just the first', () => {
    const v = msaaHealthVerdict({ status: FB_INCOMPLETE_MULTISAMPLE, glError: [GL_INVALID_OPERATION], pixels: pixels([0, 0, 0]) });
    expect(v.ok).toBe(false);
    if (!v.ok) {
      expect(v.reason).toContain('FRAMEBUFFER_INCOMPLETE_MULTISAMPLE');
      expect(v.reason).toContain('INVALID_OPERATION');
      expect(v.reason).toMatch(/black/);
    }
  });
});

describe('probeGrid', () => {
  it('is a 4x4 grid of distinct in-bounds points spread over the whole buffer', () => {
    const pts = probeGrid(1600, 900);
    expect(pts).toHaveLength(16);
    expect(new Set(pts.map(([x, y]) => `${x},${y}`)).size).toBe(16);
    for (const [x, y] of pts) {
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1600);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(y).toBeLessThan(900);
    }
    expect(Math.min(...pts.map((p) => p[0]))).toBeLessThan(1600 / 4);
    expect(Math.max(...pts.map((p) => p[0]))).toBeGreaterThan((1600 * 3) / 4);
    expect(Math.min(...pts.map((p) => p[1]))).toBeLessThan(900 / 4);
    expect(Math.max(...pts.map((p) => p[1]))).toBeGreaterThan((900 * 3) / 4);
  });

  it('collapses to the distinct points of a tiny buffer and is empty for an empty one', () => {
    expect(probeGrid(1, 1)).toEqual([[0, 0]]);
    expect(probeGrid(2, 2)).toHaveLength(4);
    expect(probeGrid(0, 900)).toEqual([]);
    expect(probeGrid(900, 0)).toEqual([]);
    expect(probeGrid(Number.NaN, 10)).toEqual([]);
  });
});

describe('drainGlErrors', () => {
  it('reads until NO_ERROR, in order, and is bounded', () => {
    const queue = [GL_INVALID_ENUM, GL_INVALID_OPERATION];
    expect(drainGlErrors({ getError: () => queue.shift() ?? 0 })).toEqual([GL_INVALID_ENUM, GL_INVALID_OPERATION]);
    expect(drainGlErrors({ getError: () => 0 })).toEqual([]);
    let calls = 0;
    const stuck = drainGlErrors({ getError: () => (calls++, GL_INVALID_OPERATION) }, 5); // a lost context may never say NO_ERROR
    expect(stuck).toHaveLength(5);
    expect(calls).toBe(5);
  });
});

/**
 * A stub WebGL2 context and the slice of WebGLRenderer the guard touches, sharing one ordered call log.
 * `renderTarget` is whatever the renderer 'was drawing into' before the guard ran.
 */
function glRig(opts: { width?: number; height?: number; statusOf?: Partial<Record<'ms' | 'resolve', number>>; paint?: (x: number, y: number) => [number, number, number] } = {}) {
  const log: string[] = [];
  const errors: number[] = [];
  const ms = { name: 'ms' };
  const resolve = { name: 'resolve' };
  const names = new Map<unknown, string>([[null, 'default'], [ms, 'ms'], [resolve, 'resolve']]);
  const rig = {
    log,
    errors,
    lost: false,
    bound: null as unknown,
    renderTarget: null as THREE.WebGLRenderTarget | null,
    paint: opts.paint ?? (() => HEALTHY),
    statusOf: { ms: FB_COMPLETE, resolve: FB_COMPLETE, ...opts.statusOf },
    /** extra work the stub does on every readPixels (e.g. raise a GL error of its own) */
    onRead: undefined as undefined | (() => void),
    readsAtDefault: 0,
    reads: 0,
  };
  const gl = {
    FRAMEBUFFER: 0x8d40,
    READ_FRAMEBUFFER: 0x8ca8,
    DRAW_FRAMEBUFFER: 0x8ca9,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    drawingBufferWidth: opts.width ?? 1600,
    drawingBufferHeight: opts.height ?? 900,
    getError: () => {
      log.push('getError');
      return errors.shift() ?? 0;
    },
    isContextLost: () => rig.lost,
    checkFramebufferStatus: () => {
      const n = names.get(rig.bound) ?? 'other';
      log.push(`status:${n}`);
      return n === 'ms' ? rig.statusOf.ms : n === 'resolve' ? rig.statusOf.resolve : FB_COMPLETE;
    },
    readPixels: (x: number, y: number, w: number, h: number, _format: number, _type: number, dst: Uint8Array) => {
      expect([w, h]).toEqual([1, 1]);
      rig.reads++;
      if (rig.bound === null) rig.readsAtDefault++;
      log.push(`read@${names.get(rig.bound) ?? 'other'}`);
      const [r, g, b] = rig.paint(x, y);
      dst.set([r, g, b, 255]);
      rig.onRead?.();
    },
  };
  const renderer = {
    getContext: () => gl,
    properties: { get: () => ({ __webglMultisampledFramebuffer: ms, __webglFramebuffer: resolve }) },
    state: {
      bindFramebuffer: (_target: number, fb: unknown) => {
        rig.bound = fb;
        log.push(`bind:${names.get(fb) ?? 'other'}`);
      },
    },
    getRenderTarget: () => rig.renderTarget,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      rig.renderTarget = t;
      rig.bound = t === null ? null : { name: 'target' };
      log.push(`target:${t === null ? 'screen' : 'rt'}`);
    },
  };
  return { gl, renderer, rig, log, errors };
}

describe('probeMsaaHealth (stub GL)', () => {
  const target = () => new THREE.WebGLRenderTarget(8, 8);

  it('reads a healthy frame: both framebuffers complete, no error, 16 live pixels', () => {
    const h = glRig();
    const r = probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    expect(r.status).toBe(FB_COMPLETE);
    expect(r.glError).toEqual([]);
    expect(r.pixels).toBeInstanceOf(Uint8Array);
    expect(r.pixels!.length).toBe(16 * 4);
    expect(framebufferLooksBlack(r.pixels)).toBe(false);
    expect(msaaHealthVerdict(r)).toEqual({ ok: true });
  });

  it('checks the multisampled framebuffer (and the resolve one) after binding it through three\'s state cache', () => {
    const h = glRig();
    probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    const bindMs = h.log.indexOf('bind:ms');
    expect(bindMs).toBeGreaterThanOrEqual(0);
    expect(h.log[bindMs + 1]).toBe('status:ms');
    expect(h.log.indexOf('status:resolve')).toBeGreaterThan(h.log.indexOf('status:ms'));
  });

  it('reports the first incomplete framebuffer and which one it was', () => {
    const ms = probeMsaaHealth(glRig({ statusOf: { ms: FB_INCOMPLETE_MULTISAMPLE } }).renderer as unknown as THREE.WebGLRenderer, target());
    expect(ms.status).toBe(FB_INCOMPLETE_MULTISAMPLE);
    expect(ms.framebuffer).toBe('multisampled');
    const rs = probeMsaaHealth(glRig({ statusOf: { resolve: 0x8cdd } }).renderer as unknown as THREE.WebGLRenderer, target());
    expect(rs.status).toBe(0x8cdd);
    expect(rs.framebuffer).toBe('resolve');
  });

  it('reads 16 single pixels from the default framebuffer, never from a render target', () => {
    const h = glRig();
    probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    expect(h.rig.reads).toBe(16);
    expect(h.rig.readsAtDefault).toBe(16);
  });

  it('puts the previous render target back, even when it was a texture target', () => {
    const h = glRig();
    const before = target();
    h.rig.renderTarget = before;
    probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    expect(h.rig.renderTarget).toBe(before);
    const g = glRig();
    probeMsaaHealth(g.renderer as unknown as THREE.WebGLRenderer, target());
    expect(g.rig.renderTarget).toBeNull(); // the screen, as before
    expect(g.log[g.log.length - 1]).toBe('target:screen');
  });

  it('restores the render target even if a GL call throws', () => {
    const h = glRig();
    const before = target();
    h.rig.renderTarget = before;
    h.gl.readPixels = () => {
      throw new Error('boom');
    };
    expect(() => probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target())).toThrow('boom');
    expect(h.rig.renderTarget).toBe(before);
  });

  it('returns the errors raised before it started and drains the ones its own calls raise', () => {
    const h = glRig();
    h.errors.push(GL_INVALID_OPERATION);
    h.rig.onRead = () => {
      if (h.rig.reads === 3) h.errors.push(GL_INVALID_ENUM); // the probe's own mistake must not blame the MSAA path
    };
    const r = probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    expect(r.glError).toEqual([GL_INVALID_OPERATION]);
    expect(h.errors).toEqual([]); // nothing is left behind for the next frame
  });

  it('a black default framebuffer reads back as black', () => {
    const r = probeMsaaHealth(glRig({ paint: () => [0, 0, 0] }).renderer as unknown as THREE.WebGLRenderer, target());
    expect(framebufferLooksBlack(r.pixels)).toBe(true);
    const v = msaaHealthVerdict(r);
    expect(v.ok).toBe(false);
  });

  it('is unknown, not failed, when the context is lost or the buffer is empty', () => {
    const lost = glRig();
    lost.rig.lost = true;
    const r = probeMsaaHealth(lost.renderer as unknown as THREE.WebGLRenderer, target());
    expect(r.contextLost).toBe(true);
    expect(lost.log).toEqual([]); // not a single GL call on a lost context

    const empty = glRig({ width: 0, height: 0 });
    const e = probeMsaaHealth(empty.renderer as unknown as THREE.WebGLRenderer, target());
    expect(e.pixels).toBeNull();
    expect(msaaHealthVerdict(e)).toEqual({ ok: true });
  });

  it('has no status to report when three has not made the framebuffers yet', () => {
    const h = glRig();
    (h.renderer as { properties: unknown }).properties = { get: () => ({}) };
    const r = probeMsaaHealth(h.renderer as unknown as THREE.WebGLRenderer, target());
    expect(r.status).toBeNull();
    expect(h.log.some((l) => l.startsWith('status'))).toBe(false);
  });
});

describe('Renderer3D first-frames MSAA guard', () => {
  class FakeImage {
    src = '';
    onload: (() => void) | null = null;
  }
  let warn: ReturnType<typeof vi.spyOn>;
  let composerRender: ReturnType<typeof vi.spyOn>;
  let h: ReturnType<typeof glRig>;
  /** run by the stubbed composer.render(): what the "driver" does while the frame is drawn */
  let duringRender: (() => void) | undefined;

  beforeAll(() => {
    vi.stubGlobal('Image', FakeImage);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  const arm = (quality: Quality3D, maxSamples = 8, rig = glRig()) => {
    h = rig;
    const p = standIn(quality, maxSamples);
    Object.assign(p.renderer, h.renderer, {
      info: { render: { calls: 0, triangles: 0 }, reset: () => undefined },
      render: () => h.log.push('renderer.render'),
    });
    p.lastFrameMs = 0;
    p.setupComposer();
    h.log.length = 0; // construction is not part of what the guard does per frame
    return p;
  };

  const renders = () => composerRender.mock.calls.length;

  afterEach(() => {
    warn?.mockRestore();
    composerRender?.mockRestore();
    duringRender = undefined;
    delete (globalThis as { __isoAaForce?: unknown }).__isoAaForce;
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
  });
  const spy = () => {
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    composerRender = vi.spyOn(EffectComposer.prototype, 'render').mockImplementation(() => {
      h.log.push('composer.render');
      duringRender?.();
    });
  };

  describe('when it is armed', () => {
    it('only for a high-tier composer that really is MSAA', () => {
      expect(arm('high', 8).msaaGuard).toEqual({ pass: expect.any(MsaaRenderPass), framesLeft: MSAA_HEALTH_FRAMES });
      expect(arm('medium', 8).msaaGuard ?? null).toBeNull();
      expect(arm('low', 8).msaaGuard ?? null).toBeNull();
      expect(arm('high', 3).msaaGuard ?? null).toBeNull(); // SMAA instead: nothing multisampled to check
    });

    it('not when __isoAaForce picks another mode or the composerAa flag is off', () => {
      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'smaa';
      expect(arm('high').msaaGuard ?? null).toBeNull();
      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'off';
      expect(arm('high').msaaGuard ?? null).toBeNull();
      delete (globalThis as { __isoAaForce?: unknown }).__isoAaForce;
      (globalThis as { __perfAB?: unknown }).__perfAB = { composerAa: false };
      expect(arm('high').msaaGuard ?? null).toBeNull();
    });

    it('an explicit force to msaa on high keeps working and is still guarded; on medium it is not', () => {
      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'msaa';
      const hi = arm('high');
      expect(hi.getStats().aa.mode).toBe('msaa');
      expect(hi.msaaGuard).not.toBeNull();
      const med = arm('medium');
      expect(med.getStats().aa.mode).toBe('msaa');
      expect(med.msaaGuard ?? null).toBeNull();
    });
  });

  describe('a healthy driver', () => {
    it('is probed for the first frames only, then the guard costs nothing', () => {
      spy();
      const p = arm('high');
      for (let i = 0; i < MSAA_HEALTH_FRAMES; i++) {
        expect(p.msaaGuard).not.toBeNull();
        p.drawFrame(performance.now());
      }
      expect(p.msaaGuard).toBeNull();
      expect(renders()).toBe(MSAA_HEALTH_FRAMES);
      expect(h.rig.reads).toBe(16 * MSAA_HEALTH_FRAMES);

      h.log.length = 0;
      p.drawFrame(performance.now());
      p.drawFrame(performance.now());
      expect(h.log).toEqual(['composer.render', 'composer.render']); // no getError, no status, no readPixels
      expect(warn).not.toHaveBeenCalled();
      expect(p.msaaDisabled ?? false).toBe(false);
      expect(p.getStats().aa).toEqual({ mode: 'msaa', samples: 4, maxSamples: 8 });
      expect('fallback' in p.getStats().aa).toBe(false);
    });

    it('drains stale errors before the composer renders, and probes only after it', () => {
      spy();
      const p = arm('high');
      h.errors.push(GL_INVALID_ENUM); // raised by something else earlier in the frame
      p.drawFrame(performance.now());
      const render = h.log.indexOf('composer.render');
      expect(h.log.slice(0, render)).toEqual(['getError', 'getError']); // the stale one, then NO_ERROR
      expect(h.log.slice(render + 1).some((l) => l.startsWith('status:ms'))).toBe(true);
      expect(h.log.slice(render + 1).filter((l) => l.startsWith('read@')).length).toBe(16);
      expect(p.msaaDisabled ?? false).toBe(false); // the stale error was not blamed on MSAA
      expect(p.msaaGuard).not.toBeNull();
    });

    it('leaves the render target where the frame ended and keeps the frame time free of the probe', () => {
      spy();
      const p = arm('high');
      p.drawFrame(performance.now() - 5);
      expect(h.rig.renderTarget).toBeNull();
      expect(h.log[h.log.length - 1]).toBe('target:screen');
      expect(p.lastFrameMs).toBeGreaterThanOrEqual(5);
    });

    it('one live pixel among black ones is a live frame (the grade dither never leaves a whole frame at zero)', () => {
      spy();
      // (1400, 112) is one point of the 4x4 grid over the stub's 1600x900 buffer
      const p = arm('high', 8, glRig({ paint: (x, y) => (x === 1400 && y === 112 ? [1, 0, 0] : [0, 0, 0]) }));
      p.drawFrame(performance.now());
      expect(p.msaaDisabled ?? false).toBe(false);
    });
  });

  describe('a driver that rejects the multisampled path', () => {
    const expectFellBack = (p: Probe, reason: RegExp) => {
      expect(p.msaaDisabled).toBe(true);
      expect(kinds(p)).toEqual(['scene', 'gtao', 'edge', 'bloom', 'output', 'smaa', 'grade']); // same chain, SMAA instead of MSAA
      const aa = p.getStats().aa;
      expect(aa.mode).toBe('smaa');
      expect(aa.samples).toBe(0);
      expect(aa.fallback).toMatch(reason);
      expect(p.msaaGuard ?? null).toBeNull();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0][0])).toMatch(reason);
      expect(String(warn.mock.calls[0][0])).toMatch(/SMAA/);
    };

    it('an incomplete multisampled framebuffer falls back to SMAA and says why', () => {
      spy();
      const p = arm('high', 8, glRig({ statusOf: { ms: FB_INCOMPLETE_MULTISAMPLE } }));
      p.drawFrame(performance.now());
      expectFellBack(p, /FRAMEBUFFER_INCOMPLETE_MULTISAMPLE/);
    });

    it('a WebGL error while drawing falls back', () => {
      spy();
      const p = arm('high');
      duringRender = () => h.errors.push(GL_INVALID_OPERATION); // e.g. the depth blit was rejected
      p.drawFrame(performance.now());
      expectFellBack(p, /INVALID_OPERATION/);
    });

    it('a solid black frame falls back', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      p.drawFrame(performance.now());
      expectFellBack(p, /black/);
    });

    it('replaces the bad frame in the same task: the composer draws again, with SMAA', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      p.drawFrame(performance.now());
      expect(renders()).toBe(2); // the garbage frame, then the SMAA one before the browser presents anything
      const lastDrawn = composerRender.mock.contexts[1] as EffectComposer;
      expect(lastDrawn).toBe(p.composer);
      expect(lastDrawn.passes.some((x) => x instanceof SMAAPass)).toBe(true);
      expect(lastDrawn.passes.some((x) => x instanceof MsaaRenderPass)).toBe(false);
    });

    it('frees the multisampled target when it rebuilds', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      const freed: string[] = [];
      (p.composer!.passes[0] as MsaaRenderPass).target.addEventListener('dispose', () => freed.push('target'));
      p.drawFrame(performance.now());
      expect(freed).toEqual(['target']);
    });

    it('is sticky: later composer rebuilds, even a forced msaa, stay on SMAA and never warn again', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      p.drawFrame(performance.now());
      expect(warn).toHaveBeenCalledTimes(1);

      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'msaa';
      p.setupComposer(); // what setQuality('high') does
      expect(p.getStats().aa.mode).toBe('smaa');
      expect(p.getStats().aa.fallback).toBeDefined(); // the reason stays visible
      expect(p.msaaGuard ?? null).toBeNull();
      for (let i = 0; i < 5; i++) p.drawFrame(performance.now());
      expect(warn).toHaveBeenCalledTimes(1);
    });

    it('the explicit smaa and off forces still work after a fallback', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      p.drawFrame(performance.now());
      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'off';
      p.setupComposer();
      expect(p.getStats().aa.mode).toBe('off');
      (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'smaa';
      p.setupComposer();
      expect(p.getStats().aa.mode).toBe('smaa');
    });

    it('a failure on the second or third checked frame counts too', () => {
      spy();
      const p = arm('high');
      p.drawFrame(performance.now());
      p.drawFrame(performance.now());
      expect(p.msaaDisabled ?? false).toBe(false);
      duringRender = () => h.errors.push(GL_INVALID_OPERATION);
      p.drawFrame(performance.now());
      expect(p.msaaDisabled).toBe(true);
      expect(renders()).toBe(4);
    });
  });

  describe('what it must not mistake for a failure', () => {
    it('a lost context does not count as a checked frame and does not fall back', () => {
      spy();
      const p = arm('high', 8, glRig({ paint: () => [0, 0, 0] }));
      h.rig.lost = true;
      p.drawFrame(performance.now());
      expect(p.msaaDisabled ?? false).toBe(false);
      expect(p.msaaGuard).toEqual(expect.objectContaining({ framesLeft: MSAA_HEALTH_FRAMES }));
      expect(warn).not.toHaveBeenCalled();
      h.rig.lost = false; // restored: now the black frame is judged
      p.drawFrame(performance.now());
      expect(p.msaaDisabled).toBe(true);
    });

    it('a probe that throws retires the guard without falling back or breaking the frame', () => {
      spy();
      const p = arm('high');
      h.gl.checkFramebufferStatus = () => {
        throw new Error('no such thing');
      };
      expect(() => p.drawFrame(performance.now())).not.toThrow();
      expect(p.msaaGuard ?? null).toBeNull();
      expect(p.msaaDisabled ?? false).toBe(false);
      expect(p.getStats().aa.mode).toBe('msaa');
      expect(warn).not.toHaveBeenCalled();
      expect(renders()).toBe(1);
    });

    it('a renderer without a GL context (the headless stand-ins) is simply not probed', () => {
      spy();
      const p = standIn('high', 8) as Probe & { renderer: Record<string, unknown> };
      Object.assign(p.renderer, { info: { render: { calls: 0, triangles: 0 }, reset: () => undefined } });
      p.setupComposer();
      expect(() => p.drawFrame(performance.now())).not.toThrow();
      expect(p.msaaDisabled ?? false).toBe(false);
      expect(p.getStats().aa.mode).toBe('msaa');
    });
  });
});
