/**
 * Depth edge accent (postfx/edgeAccent.ts, docs/superpowers/plans/2026-12-21-crisp-clean-graphics.md WS3).
 *
 * Headless: the shader cannot run here, so its JS mirror (`edgeAccentWeight`) is tested on synthetic 3x3 depth blocks
 * built from the real camera (orthographic, near 1, far 1000 as isoCamera.ts sets it), the per-frame amount on its
 * own, and the composer wiring against a stand-in renderer (as composerAa.test.ts does).
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  EDGE_ACCENT_DEPTH_FAR,
  EDGE_ACCENT_MAX_DARK,
  EDGE_ACCENT_STRENGTH,
  EdgeAccentPass,
  EdgeAccentShader,
  edgeAccentAmount,
  edgeAccentShade,
  edgeAccentWeight,
} from '../render3d/postfx/edgeAccent.ts';
import { MsaaRenderPass } from '../render3d/postfx/antialias.ts';
import { SharedDepthGTAOPass, isolateComposerDepthTargets, makeDepthTarget } from '../render3d/postfx/sharedDepthGtao.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

const NEAR = 1;
const FAR = 1000;
/** Depth-buffer value of a point `dist` world units in front of the orthographic camera. */
const D = (dist: number) => (dist - NEAR) / (FAR - NEAR);
const SKY = 1;
/** 3x3 block, top row first, from world distances (SKY passes through as the cleared far plane). */
const block = (rows: number[][]) => rows.flat().map((v) => (v === SKY ? SKY : D(v)));
const W = (rows: number[][]) => edgeAccentWeight(block(rows), NEAR, FAR);

describe('edgeAccentWeight (JS mirror of the shader)', () => {
  it('flat depth: no accent', () => {
    expect(W([[400, 400, 400], [400, 400, 400], [400, 400, 400]])).toBe(0);
  });

  it('a planar surface seen at any slope: no accent (the planar step is cancelled)', () => {
    // ground at zoom 1 steps ~0.05 units per pixel; a grazing roof ~0.3; a very grazing hillside 2
    for (const g of [0.05, 0.3, 2, 5]) {
      expect(W([[400 + g, 400 + g, 400 + g], [400, 400, 400], [400 - g, 400 - g, 400 - g]])).toBeCloseTo(0, 6);
      expect(W([[400 - g, 400, 400 + g], [400 - g, 400, 400 + g], [400 - g, 400, 400 + g]])).toBeCloseTo(0, 6);
    }
  });

  it('a roof edge against the street far behind: full weight on the near side, none on the far side', () => {
    // top row is the street 2 units farther (a ~1-unit building seen at 30 deg pitch), the rest is the roof
    const near = W([[402, 402, 402], [400, 400, 400], [400, 400, 400]]);
    expect(near).toBe(1);
    // the street pixel just behind it, with the roof below: never darkened (no halo on the background)
    expect(W([[402, 402, 402], [402, 402, 402], [400, 400, 400]])).toBe(0);
    // one pixel inside the roof: nothing (one pixel wide)
    expect(W([[400, 400, 400], [400, 400, 400], [400, 400, 400]])).toBe(0);
  });

  it('small steps (kerbs, people, below ~0.3 units) do not draw; a car-sized step draws partly', () => {
    expect(W([[400.25, 400.25, 400.25], [400, 400, 400], [400, 400, 400]])).toBe(0);
    const car = W([[400.6, 400.6, 400.6], [400, 400, 400], [400, 400, 400]]);
    expect(car).toBeGreaterThan(0.2);
    expect(car).toBeLessThan(1);
  });

  it('a staircase silhouette gets partial weights (softens the aliased resolved depth)', () => {
    // only the diagonal neighbour is far: the inner corner of a 2:1 step
    const corner = W([[400, 400, 402], [400, 400, 400], [400, 400, 400]]);
    expect(corner).toBeGreaterThan(0);
    expect(corner).toBeLessThan(0.5);
  });

  it('never draws on the far plane, nor against it (sky at the map edge)', () => {
    expect(W([[SKY, SKY, SKY], [SKY, SKY, SKY], [SKY, SKY, SKY]])).toBe(0);
    expect(W([[400, 400, 400], [400, SKY, 400], [400, 400, 400]])).toBe(0);
    expect(W([[SKY, SKY, SKY], [400, 400, 400], [400, 400, 400]])).toBe(0);
    expect(W([[SKY, SKY, SKY], [SKY, 400, 400], [SKY, 400, 400]])).toBe(0);
    expect(EDGE_ACCENT_DEPTH_FAR).toBeLessThan(1);
    expect(EDGE_ACCENT_DEPTH_FAR).toBeGreaterThan(D(900)); // anything the camera can see (<= ~600 units) is not "far"
  });

  it('a far-plane pixel on the other side does not suppress a real edge', () => {
    expect(W([[402, 402, 402], [400, 400, 400], [SKY, SKY, SKY]])).toBe(1);
  });

  it('the darkening is bounded by EDGE_ACCENT_MAX_DARK at full strength', () => {
    const amount = edgeAccentAmount({ zoom: 3, nightVis: 0, override: 1 });
    expect(amount).toBeCloseTo(EDGE_ACCENT_MAX_DARK, 9);
    expect(EDGE_ACCENT_MAX_DARK).toBeLessThanOrEqual(0.12);
    expect(edgeAccentShade(1, amount)).toBeCloseTo(1 - EDGE_ACCENT_MAX_DARK, 9);
    expect(edgeAccentShade(5, 5)).toBe(0); // clamped inputs
    expect(edgeAccentShade(0, amount)).toBe(1);
  });
});

describe('edgeAccentAmount', () => {
  const day = (zoom: number) => edgeAccentAmount({ zoom, nightVis: 0 });
  it('is 0 at wide zoom and fades in between 0.75 and 1', () => {
    expect(day(0.4)).toBe(0);
    expect(day(0.55)).toBe(0);
    expect(day(0.75)).toBe(0);
    expect(day(0.875)).toBeCloseTo((EDGE_ACCENT_STRENGTH * EDGE_ACCENT_MAX_DARK) / 2, 9);
    expect(day(1)).toBeCloseTo(EDGE_ACCENT_STRENGTH * EDGE_ACCENT_MAX_DARK, 9);
    expect(day(3)).toBeCloseTo(EDGE_ACCENT_STRENGTH * EDGE_ACCENT_MAX_DARK, 9);
    expect(day(Number.NaN)).toBe(0);
  });
  it('fades out at night', () => {
    expect(edgeAccentAmount({ zoom: 2, nightVis: 1 })).toBe(0);
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0.5 })).toBeCloseTo(day(2) / 2, 9);
  });
  it('the console override sets the strength (clamped); junk is ignored; the A/B flag turns it off', () => {
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, override: 0 })).toBe(0);
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, override: 0.5 })).toBeCloseTo(0.5 * EDGE_ACCENT_MAX_DARK, 9);
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, override: 7 })).toBeCloseTo(EDGE_ACCENT_MAX_DARK, 9);
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, override: 'x' })).toBe(day(2));
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, override: Number.NaN })).toBe(day(2));
    expect(edgeAccentAmount({ zoom: 2, nightVis: 0, enabled: false })).toBe(0);
  });
});

describe('EdgeAccentShader', () => {
  it('carries the same far-plane cut and defaults as the mirror', () => {
    expect(EdgeAccentShader.fragmentShader).toContain(`const float FAR = ${EDGE_ACCENT_DEPTH_FAR.toFixed(6)};`);
    expect(EdgeAccentShader.fragmentShader).toContain('(axis + 0.5 * diag) * 0.5');
    expect(EdgeAccentShader.fragmentShader).toContain('if (c >= FAR)');
  });
});

/** Minimal recording renderer for one full-screen pass. */
function rec() {
  const log: string[] = [];
  let target: THREE.WebGLRenderTarget | null = null;
  const r = {
    autoClear: true,
    getClearColor: (c: THREE.Color) => c,
    getClearAlpha: () => 1,
    setClearColor: () => undefined,
    setClearAlpha: () => undefined,
    setRenderTarget: (t: THREE.WebGLRenderTarget | null) => {
      target = t;
      log.push('target');
    },
    clear: () => log.push('clear'),
    render: () => log.push('quad'),
    getRenderTarget: () => target,
  };
  return { r: r as unknown as THREE.WebGLRenderer, log, target: () => target };
}

describe('EdgeAccentPass.render', () => {
  const depthTarget = () =>
    new THREE.WebGLRenderTarget(8, 8, { depthTexture: Object.assign(new THREE.DepthTexture(8, 8), { type: THREE.UnsignedIntType }) });

  it('draws the read buffer into the write buffer with the supplied depth and swaps', () => {
    const src = depthTarget();
    const pass = new EdgeAccentPass(() => src.depthTexture);
    const read = new THREE.WebGLRenderTarget(8, 8);
    const write = new THREE.WebGLRenderTarget(8, 8);
    const g = rec();
    pass.render(g.r, write, read);
    expect(g.log).toEqual(['target', 'quad']);
    expect(g.target()).toBe(write);
    expect(pass.needsSwap).toBe(true);
    expect(pass.material.uniforms.tDepth.value).toBe(src.depthTexture);
    expect(pass.material.uniforms.tDiffuse.value).toBe(read.texture);
    pass.dispose();
  });

  it('with no depth, or a depth attached to the target it would write (feedback loop), leaves the frame alone', () => {
    const write = depthTarget();
    for (const source of [() => null, () => write.depthTexture]) {
      const pass = new EdgeAccentPass(source);
      const g = rec();
      pass.render(g.r, write, new THREE.WebGLRenderTarget(8, 8));
      expect(g.log).toEqual([]);
      expect(pass.needsSwap).toBe(false);
      pass.dispose();
    }
  });

  it('with no depthSource, reads readBuffer.depthTexture and swaps when read and write depths differ', () => {
    const pass = new EdgeAccentPass();
    const read = depthTarget();
    const write = depthTarget();
    expect(read.depthTexture).not.toBe(write.depthTexture);
    const g = rec();
    pass.render(g.r, write, read);
    expect(g.log).toEqual(['target', 'quad']);
    expect(g.target()).toBe(write);
    expect(pass.needsSwap).toBe(true);
    expect(pass.material.uniforms.tDepth.value).toBe(read.depthTexture);
    expect(pass.material.uniforms.tDiffuse.value).toBe(read.texture);
    pass.dispose();
  });

  it('refuses to render when readBuffer and writeBuffer share a depthTexture or when an explicit () => null depthSource is supplied', () => {
    const read = depthTarget();
    const sameDepthWrite = new THREE.WebGLRenderTarget(8, 8, { depthTexture: read.depthTexture });
    const noSourcePass = new EdgeAccentPass();
    const g1 = rec();
    noSourcePass.render(g1.r, sameDepthWrite, read);
    expect(g1.log).toEqual([]);
    expect(noSourcePass.needsSwap).toBe(false);
    noSourcePass.dispose();

    const nullSourcePass = new EdgeAccentPass(() => null);
    const g2 = rec();
    nullSourcePass.render(g2.r, depthTarget(), read);
    expect(g2.log).toEqual([]);
    expect(nullSourcePass.needsSwap).toBe(false);
    nullSourcePass.dispose();
  });

  it('refuses to render when distinct depthTexture objects share a Three.js Source, and isolateComposerDepthTargets separates them', () => {
    const rt1 = makeDepthTarget(8, 8);
    const rt2 = rt1.clone();
    expect(rt1.depthTexture).not.toBe(rt2.depthTexture);
    expect(rt1.depthTexture!.source).toBe(rt2.depthTexture!.source);

    const pass = new EdgeAccentPass();
    const g1 = rec();
    pass.render(g1.r, rt2, rt1);
    expect(g1.log).toEqual([]);
    expect(pass.needsSwap).toBe(false);

    isolateComposerDepthTargets({ renderTarget1: rt1, renderTarget2: rt2 });
    expect(rt1.depthTexture!.source).not.toBe(rt2.depthTexture!.source);
    expect(rt2.depthTexture!.type).toBe(rt1.depthTexture!.type);
    expect(rt2.depthTexture!.format).toBe(rt1.depthTexture!.format);

    const g2 = rec();
    pass.render(g2.r, rt2, rt1);
    expect(g2.log).toEqual(['target', 'quad']);
    expect(pass.needsSwap).toBe(true);
    pass.dispose();
  });

  it('is disabled until update() gives it a strength, and update() sets span and texel', () => {
    const pass = new EdgeAccentPass(() => null);
    expect(pass.enabled).toBe(false);
    pass.update(0.09, new THREE.OrthographicCamera(-1, 1, 1, -1, NEAR, FAR), 1600, 900);
    expect(pass.enabled).toBe(true);
    expect(pass.material.uniforms.uAmount.value).toBeCloseTo(0.09, 9);
    expect(pass.material.uniforms.uSpan.value).toBe(FAR - NEAR);
    expect((pass.material.uniforms.uTexel.value as THREE.Vector2).toArray()).toEqual([1 / 1600, 1 / 900]);
    pass.update(0, new THREE.OrthographicCamera(), 8, 8);
    expect(pass.enabled).toBe(false);
    pass.dispose();
  });
});

// setupComposer wiring against a stand-in renderer (as composerAa.test.ts).
type Probe = {
  composer: EffectComposer | null;
  camera: THREE.OrthographicCamera;
  edgeAccent: EdgeAccentPass | null;
  setupComposer(): void;
  updateEdgeAccent(zoom: number, nightVis: number): void;
};

function standIn(quality: Quality3D, maxSamples: number): Probe {
  return Object.assign(Object.create(Renderer3D.prototype), {
    quality,
    vw: 800,
    vh: 600,
    dpr: 1,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(-1, 1, 1, -1, NEAR, FAR),
    composer: null,
    gtao: null,
    bloom: null,
    grade: null,
    edgeAccent: null,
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

describe('setupComposer: edge accent pass', () => {
  afterEach(() => {
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
    delete (globalThis as { __isoEdgeAccent?: unknown }).__isoEdgeAccent;
    delete (globalThis as { __isoAaForce?: unknown }).__isoAaForce;
  });

  it('high with MSAA: after GTAO, before bloom, reading the MSAA target depth', () => {
    const p = standIn('high', 4);
    p.setupComposer();
    const passes = p.composer!.passes;
    const i = passes.findIndex((x) => x instanceof EdgeAccentPass);
    expect(i).toBeGreaterThan(0);
    expect(passes[i - 1]).toBeInstanceOf(SharedDepthGTAOPass);
    expect(passes[i + 1]).toBeInstanceOf(UnrealBloomPass);
    expect(p.edgeAccent).toBe(passes[i]);
    const msaa = passes[0] as MsaaRenderPass;
    const g = rec();
    p.edgeAccent!.render(g.r, new THREE.WebGLRenderTarget(8, 8), p.composer!.readBuffer);
    expect(p.edgeAccent!.material.uniforms.tDepth.value).toBe(msaa.target.depthTexture);
  });

  it('high SMAA fallback and medium SMAA: built with ping-pong depth targets and reads readBuffer.depthTexture', () => {
    const cases: Array<[Quality3D, number, boolean]> = [['medium', 8, false], ['high', 2, true]];
    for (const [q, max, expectGtao] of cases) {
      const p = standIn(q, max);
      p.setupComposer();
      const comp = p.composer!;
      const passes = comp.passes;
      const i = passes.findIndex((x) => x instanceof EdgeAccentPass);
      expect(i).toBeGreaterThan(0);
      expect(p.edgeAccent).toBe(passes[i]);
      expect(passes[i + 1]).toBeInstanceOf(UnrealBloomPass);
      if (expectGtao) expect(passes[i - 1]).toBeInstanceOf(SharedDepthGTAOPass);
      expect(comp.renderTarget1.depthTexture).toBeInstanceOf(THREE.DepthTexture);
      expect(comp.renderTarget2.depthTexture).toBeInstanceOf(THREE.DepthTexture);
      expect(comp.renderTarget1.depthTexture).not.toBe(comp.renderTarget2.depthTexture);
      const g = rec();
      p.edgeAccent!.render(g.r, comp.writeBuffer, comp.readBuffer);
      expect(p.edgeAccent!.needsSwap).toBe(true);
      expect(p.edgeAccent!.material.uniforms.tDepth.value).toBe(comp.readBuffer.depthTexture);
      expect(p.edgeAccent!.material.uniforms.tDiffuse.value).toBe(comp.readBuffer.texture);
    }
    (globalThis as { __isoAaForce?: unknown }).__isoAaForce = 'smaa';
    const p = standIn('high', 8);
    p.setupComposer();
    expect(p.edgeAccent).toBeInstanceOf(EdgeAccentPass);
    expect(p.composer!.renderTarget1.depthTexture).not.toBe(p.composer!.renderTarget2.depthTexture);
    const gtao = p.composer!.passes.find((x) => x instanceof SharedDepthGTAOPass) as SharedDepthGTAOPass;
    p.updateEdgeAccent(1.5, 0);
    const g = rec();
    gtao.render(g.r, p.composer!.writeBuffer, p.composer!.readBuffer, 0, false);
    expect(gtao.compositeMaterial.uniforms.uEdgeAmount.value).toBeCloseTo(EDGE_ACCENT_STRENGTH * EDGE_ACCENT_MAX_DARK, 9);
    expect(gtao.compositeMaterial.uniforms.tDepth.value).toBe(p.composer!.readBuffer.depthTexture);
    const edgeIdx = g.log.length;
    p.edgeAccent!.render(g.r, p.composer!.readBuffer, p.composer!.writeBuffer);
    expect(p.edgeAccent!.needsSwap).toBe(false);
    expect(g.log.length).toBe(edgeIdx);
  });

  it('not built on low', () => {
    const p = standIn('low', 8);
    p.setupComposer();
    expect(p.edgeAccent).toBeNull();
    expect(p.composer).toBeNull();
  });

  it('a rebuild replaces the pass on medium and drops it on low', () => {
    const p = standIn('high', 4);
    p.setupComposer();
    const first = p.edgeAccent;
    expect(first).not.toBeNull();
    (p as unknown as { quality: Quality3D }).quality = 'medium';
    p.setupComposer();
    expect(p.edgeAccent).toBeInstanceOf(EdgeAccentPass);
    expect(p.edgeAccent).not.toBe(first);
    (p as unknown as { quality: Quality3D }).quality = 'low';
    p.setupComposer();
    expect(p.edgeAccent).toBeNull();
  });

  it('per-frame update: zoom and night fades, A/B flag, console strength', () => {
    const p = standIn('high', 4);
    p.setupComposer();
    const e = p.edgeAccent!;
    p.updateEdgeAccent(0.6, 0);
    expect(e.enabled).toBe(false);
    p.updateEdgeAccent(1.5, 0);
    expect(e.enabled).toBe(true);
    expect(e.material.uniforms.uAmount.value).toBeCloseTo(EDGE_ACCENT_STRENGTH * EDGE_ACCENT_MAX_DARK, 9);
    expect(e.material.uniforms.uSpan.value).toBe(FAR - NEAR);
    const rb = p.composer!.readBuffer;
    expect((e.material.uniforms.uTexel.value as THREE.Vector2).x).toBeCloseTo(1 / rb.width, 12);
    p.updateEdgeAccent(1.5, 1);
    expect(e.enabled).toBe(false);
    (globalThis as { __isoEdgeAccent?: unknown }).__isoEdgeAccent = 1;
    p.updateEdgeAccent(1.5, 0);
    expect(e.material.uniforms.uAmount.value).toBeCloseTo(EDGE_ACCENT_MAX_DARK, 9);
    (globalThis as { __perfAB?: unknown }).__perfAB = { edgeAccent: false };
    p.updateEdgeAccent(1.5, 0);
    expect(e.enabled).toBe(false);
  });

  it('the band stays one screen point wide: at a 2x composer the neighbours are two render pixels away', () => {
    const p = standIn('high', 4);
    p.setupComposer();
    const e = p.edgeAccent!;
    const rb = p.composer!.readBuffer;
    (p as unknown as { getTierComposerDpr: () => number }).getTierComposerDpr = () => 2;
    p.updateEdgeAccent(1.5, 0);
    expect((e.material.uniforms.uTexel.value as THREE.Vector2).x).toBeCloseTo(2 / rb.width, 12);
    (p as unknown as { getTierComposerDpr: () => number }).getTierComposerDpr = () => 1.25;
    p.updateEdgeAccent(1.5, 0);
    expect((e.material.uniforms.uTexel.value as THREE.Vector2).x).toBeCloseTo(1 / rb.width, 12);
  });

  it('SharedDepthGTAOPass.generateNoise is deterministic across calls', () => {
    const a = SharedDepthGTAOPass.prototype.generateNoise(16);
    const b = SharedDepthGTAOPass.prototype.generateNoise(16);
    expect(a.image.width).toBe(16);
    expect(a.image.height).toBe(16);
    expect(Array.from(a.image.data as Uint8Array)).toEqual(Array.from(b.image.data as Uint8Array));
    a.dispose();
    b.dispose();
  });
});
