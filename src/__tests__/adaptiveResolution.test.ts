/**
 * Adaptive resolution on high (postfx/adaptiveResolution.ts, docs/superpowers/plans/2026-12-21-crisp-clean-graphics.md
 * WS1). The governor is pure: it is driven here with synthetic frame intervals. The wiring is checked against the same
 * stand-in renderer as composerAa.test.ts (no WebGL context; passes are built, nothing is drawn).
 */
import * as THREE from 'three';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js';
import type { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import {
  DEFAULT_RESOLUTION_OPTIONS,
  MAX_COMPOSER_PIXELS,
  RESOLUTION_STEPS,
  ResolutionGovernor,
  forcedResolution,
  pixelBudgetCap,
  sharpenAtResolution,
} from '../render3d/postfx/adaptiveResolution.ts';
import { MsaaRenderPass } from '../render3d/postfx/antialias.ts';
import { AA_SHARPEN_MSAA } from '../render3d/postfx/sharpen.ts';
import type { SharedDepthGTAOPass } from '../render3d/postfx/sharedDepthGtao.ts';
import { Renderer3D, type Quality3D } from '../render3d/renderer3d.ts';

const { blockFrames, settleFrames } = DEFAULT_RESOLUTION_OPTIONS;

/** Feeds `n` samples from `ms` (a constant or a function of the current resolution); returns the changes seen. */
function feed(g: ResolutionGovernor, n: number, ms: number | ((res: number) => number)): number[] {
  const seen: number[] = [];
  for (let i = 0; i < n; i++) {
    if (g.sample(typeof ms === 'number' ? ms : ms(g.current()))) seen.push(g.current());
  }
  return seen;
}

function retina(): ResolutionGovernor {
  const g = new ResolutionGovernor();
  g.cap(2);
  return g;
}

describe('ResolutionGovernor', () => {
  it('starts at the top step under the dpr cap', () => {
    expect(RESOLUTION_STEPS).toEqual([2, 1.75, 1.5, 1.25, 1]);
    expect(retina().current()).toBe(2);
    const g = new ResolutionGovernor();
    g.cap(1);
    expect(g.current()).toBe(1);
    g.cap(3); // dpr 3 phones / zoomed browsers: still at most 2
    expect(g.current()).toBe(2);
    g.cap(1.6); // a dpr between steps is itself the top level
    expect(g.current()).toBe(1.6);
  });

  it('a dpr-1 screen has nothing to govern: slow frames change nothing', () => {
    const g = new ResolutionGovernor();
    g.cap(1);
    expect(feed(g, 2000, 40)).toEqual([]);
    expect(g.current()).toBe(1);
  });

  it('slow frames step down one step per block, after the settle frames, to the floor and no further', () => {
    const g = retina();
    // The block before the first step: settle + one block.
    expect(feed(g, settleFrames + blockFrames - 1, 25)).toEqual([]);
    expect(feed(g, 1, 25)).toEqual([1.75]);
    // Four steps from 2 to the floor and no further. Each step must buy at least 8% (else it is undone, tested below):
    // here the frame cost follows the resolution, still over 20 ms at 1x.
    const g2 = retina();
    const seen = feed(g2, 20 * (settleFrames + blockFrames), (r) => 20.5 * r);
    expect(seen.slice(0, 4)).toEqual([1.75, 1.5, 1.25, 1]);
    expect(g2.current()).toBe(1);
  });

  it('settles where frames meet the budget (the frame cost follows the pixel count)', () => {
    const g = retina();
    const cost = (r: number) => 6 + 6 * r * r; // 2x: 30 ms, 1.75x: 24.4, 1.5x: 19.5, 1.25x: 15.4
    const seen = feed(g, 40 * blockFrames, cost);
    expect(seen).toEqual([1.75, 1.5]);
    expect(g.current()).toBe(1.5); // 19.5 ms: not slow, not calm (60 Hz calm is 18.7): holds, no flapping
  });

  it('recovers when frames are calm, one step per hold (3 s of calm frames)', () => {
    const g = retina();
    feed(g, 4 * (settleFrames + blockFrames) + 200, (r) => 20.5 * r);
    expect(g.current()).toBe(1);
    // 120 Hz, light frames: 8.3 ms. 3000 ms / 8.3 = 362 frames = 8 blocks + settle per step.
    const seen = feed(g, 4 * 600, 8.3);
    expect(seen).toEqual([1.25, 1.5, 1.75, 2]);
    expect(g.current()).toBe(2);
  });

  it('on a 60 Hz display steady vsync frames (16.7 ms) count as calm', () => {
    const g = new ResolutionGovernor();
    g.cap(2);
    feed(g, 4 * (settleFrames + blockFrames) + 200, (r) => 20.5 * r);
    const vsync = (i: number) => (i % 2 ? 16.4 : 17.0);
    let n = 0;
    const seen = feed(g, 4 * 260, () => vsync(n++));
    expect(seen).toEqual([1.25, 1.5, 1.75, 2]);
  });

  it('hysteresis: frames between calm and slow hold the step', () => {
    const g = retina();
    feed(g, settleFrames + blockFrames, 25);
    expect(g.current()).toBe(1.75);
    // 120 Hz display (short frames seen) but the average sits at ~16.7: neither slow (> 20) nor calm (<= 13).
    let n = 0;
    expect(feed(g, 5000, () => (n++ % 2 ? 8.4 : 25))).toEqual([]);
    expect(g.current()).toBe(1.75);
  });

  it('a hidden tab coming back, a long GC or a chunk-rebuild burst does not flap it', () => {
    const g = retina();
    feed(g, settleFrames, 8);
    // hidden for a minute: one 60 s interval, then normal frames
    expect(g.sample(60000)).toBe(false);
    // a 600 ms GC pause and a few 120 ms rebuild frames inside an otherwise smooth block
    const burst = [600, 120, 120, 90, 120];
    let changed = false;
    for (let i = 0; i < blockFrames * 3; i++) changed = g.sample(i < burst.length ? burst[i] : 8.3) || changed;
    expect(changed).toBe(false);
    expect(g.current()).toBe(2);
    // NaN / zero / sub-2 ms (an extra render() inside the same frame) are not frames either
    for (const v of [Number.NaN, 0, -5, 1, Infinity]) expect(g.sample(v)).toBe(false);
  });

  it('a step down that buys nothing is undone and no further step down is tried for a while', () => {
    const g = retina();
    const seen = feed(g, 2 * (settleFrames + blockFrames), 30); // CPU-bound: 30 ms at any resolution
    expect(seen).toEqual([1.75, 2]);
    // locked: 20 s of 30 ms frames = 666 frames without a step down
    expect(feed(g, 600, 30)).toEqual([]);
    expect(g.current()).toBe(2);
    // after the lock it tries once more (and undoes it again)
    expect(feed(g, 400, 30)).toEqual([1.75, 2]);
  });

  it('a step up that has to be taken back soon makes the next one wait longer (no cycling)', () => {
    const g = retina();
    const cost = (r: number) => (r >= 2 ? 26 : 8.3); // 2x is too heavy, 1.75x is easy
    const seen = feed(g, 6000, cost);
    // first: 2 -> 1.75 (gain), then calm -> up to 2 after 3 s, slow -> back down, and the hold for 2 grows 3x
    expect(seen.slice(0, 3)).toEqual([1.75, 2, 1.75]);
    const ups = seen.filter((v) => v === 2).length;
    expect(ups).toBeLessThanOrEqual(3); // 6000 frames of 8.3 ms ~ 50 s: holds of 3 s, 9 s, 27 s
    expect(g.holdFor(2)).toBe(Math.min(DEFAULT_RESOLUTION_OPTIONS.maxHoldMs, 3 ** ups * DEFAULT_RESOLUTION_OPTIONS.upHoldMs));
    expect(g.current()).toBe(1.75);
  });

  it('is deterministic', () => {
    const run = () => {
      const g = retina();
      let seed = 7;
      const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
      return feed(g, 5000, (r) => 8 + 9 * r * r * rnd());
    };
    expect(run()).toEqual(run());
  });

  it('a lower cap (window moved to a dpr-1 screen) caps the level; raising it again restores it', () => {
    const g = retina();
    g.cap(1);
    expect(g.current()).toBe(1);
    g.cap(2);
    expect(g.current()).toBe(2);
  });
});

describe('forcedResolution / sharpenAtResolution', () => {
  it('__isoResForce pins a finite number, clamped to 1..cap', () => {
    expect(forcedResolution(undefined, 2)).toBeNull();
    expect(forcedResolution('2', 2)).toBeNull();
    expect(forcedResolution(Number.NaN, 2)).toBeNull();
    expect(forcedResolution(1.5, 2)).toBe(1.5);
    expect(forcedResolution(4, 2)).toBe(2);
    expect(forcedResolution(2, 1)).toBe(1);
    expect(forcedResolution(0.5, 2)).toBe(1);
  });

  it('the sharpen scales by 1 / resolution: 0.4 at 1x, 0.2 at 2x', () => {
    expect(sharpenAtResolution(0.4, 1)).toBeCloseTo(0.4, 9);
    expect(sharpenAtResolution(0.4, 2)).toBeCloseTo(0.2, 9);
    expect(sharpenAtResolution(0.4, 1.5)).toBeCloseTo(0.4 / 1.5, 9);
    expect(sharpenAtResolution(0.4, 0.5)).toBeCloseTo(0.4, 9); // never stronger than tuned
    expect(sharpenAtResolution(0, 2)).toBe(0);
  });
});

// ---------------------------------------------------------------- wiring (stand-in renderer)
type Probe = {
  quality: Quality3D;
  composer: EffectComposer | null;
  gtao: SharedDepthGTAOPass | null;
  grade: ShaderPass | null;
  vw: number;
  vh: number;
  dpr: number;
  msaaDisabled?: boolean;
  resolutionHold: boolean;
  setupComposer(): void;
  resize(vw: number, vh: number, dpr: number): void;
  updateAaSharpen(): void;
  getStats(): { resolution: { current: number; adaptive: boolean; forced: boolean; blockMs: number; changes: number } };
};

type Private = { updateAdaptiveResolution(now: number): void; resGov?: ResolutionGovernor };

function standIn(quality: Quality3D, dpr: number, ratios: number[]): Probe {
  const p = Object.assign(Object.create(Renderer3D.prototype), {
    quality,
    vw: 800,
    vh: 600,
    dpr,
    scene: new THREE.Scene(),
    camera: new THREE.OrthographicCamera(),
    composer: null,
    gtao: null,
    bloom: null,
    grade: null,
    dirtyQueue: [],
    pendingJob: null,
    resolutionHold: false,
    renderer: {
      capabilities: { maxSamples: 4 },
      getPixelRatio: () => 1,
      getSize: (v: THREE.Vector2) => v.set(800, 600),
      setPixelRatio: (r: number) => ratios.push(r),
      setSize: () => undefined,
      info: { render: { calls: 0, triangles: 0 } },
    },
  }) as Probe;
  p.setupComposer();
  p.resize(800, 600, dpr);
  return p;
}

const composerRatio = (p: Probe) => (p.composer as unknown as { _pixelRatio: number })._pixelRatio;
const msaaSize = (p: Probe) => {
  const t = (p.composer!.passes[0] as MsaaRenderPass).target;
  return [t.width, t.height];
};
const gtaoSize = (p: Probe) => {
  const g = p.gtao as unknown as { width: number; height: number };
  return [g.width, g.height];
};

/** Runs `n` frames `dt` ms apart through the renderer's per-frame hook; returns resize calls. */
function frames(p: Probe, n: number, dt: number, start = { t: 1000 }): number {
  const priv = p as unknown as Private;
  const orig = p.resize.bind(p);
  let calls = 0;
  p.resize = (a, b, c) => {
    calls++;
    orig(a, b, c);
  };
  for (let i = 0; i < n; i++) {
    start.t += dt;
    priv.updateAdaptiveResolution(start.t);
  }
  p.resize = orig;
  return calls;
}

describe('adaptive resolution wiring (Renderer3D)', () => {
  class FakeImage {
    src = '';
    onload: (() => void) | null = null;
  }
  beforeAll(() => vi.stubGlobal('Image', FakeImage));
  afterAll(() => vi.unstubAllGlobals());
  afterEach(() => {
    delete (globalThis as { __isoResForce?: unknown }).__isoResForce;
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
  });

  it('high on a dpr-2 screen renders the canvas and the composer at 2; the MSAA target and GTAO follow', () => {
    const ratios: number[] = [];
    const p = standIn('high', 2, ratios);
    expect(ratios[ratios.length - 1]).toBe(2);
    expect(composerRatio(p)).toBe(2);
    expect(msaaSize(p)).toEqual([1600, 1200]);
    expect(gtaoSize(p)).toEqual([800, 600]); // half the composer's pixels
    expect(p.getStats().resolution).toMatchObject({ current: 2, adaptive: true, forced: false });
  });

  it('high on a dpr-1 screen composes at 1x; GTAO is full size there (gtaoCrisp), half with gtaoCrisp off', () => {
    const ratios: number[] = [];
    const p = standIn('high', 1, ratios);
    expect(composerRatio(p)).toBe(1);
    expect(msaaSize(p)).toEqual([800, 600]);
    expect(gtaoSize(p)).toEqual([800, 600]);
    (globalThis as { __perfAB?: unknown }).__perfAB = { gtaoCrisp: false };
    const q = standIn('high', 1, []);
    expect(gtaoSize(q)).toEqual([400, 300]);
  });

  it('__isoResForce pins it: one resize, then none while it stays', () => {
    const ratios: number[] = [];
    const p = standIn('high', 2, ratios);
    (globalThis as { __isoResForce?: unknown }).__isoResForce = 1;
    expect(frames(p, 1, 16)).toBe(1);
    expect(composerRatio(p)).toBe(1);
    expect(msaaSize(p)).toEqual([800, 600]);
    expect(p.getStats().resolution).toMatchObject({ current: 1, forced: true });
    // slow frames do not move a pinned resolution
    expect(frames(p, 500, 40)).toBe(0);
    delete (globalThis as { __isoResForce?: unknown }).__isoResForce;
    expect(frames(p, 1, 16)).toBe(1);
    expect(composerRatio(p)).toBe(2);
  });

  it('a governor step calls resize exactly once, keeps the canvas steady, and resizes MSAA/GTAO once without touching bloom', () => {
    const ratios: number[] = [];
    const p = standIn('high', 2, ratios);
    const ratioCountBefore = ratios.length;
    const msaa = p.composer!.passes[0] as MsaaRenderPass;
    const msaaSpy = vi.spyOn(msaa, 'setSize');
    const gtaoSpy = vi.spyOn(p.gtao!, 'setSize');
    const bloom = (p as unknown as { bloom: { setSize: (w: number, h: number) => void } }).bloom;
    const bloomSpy = vi.spyOn(bloom, 'setSize');
    const calls = frames(p, settleFrames + blockFrames + 1, 25);
    expect(calls).toBe(1);
    expect(composerRatio(p)).toBe(1.75);
    expect(msaaSize(p)).toEqual([1400, 1050]);
    expect(gtaoSize(p)).toEqual([700, 525]);
    expect(ratios.length).toBe(ratioCountBefore); // canvas backing buffer stays steady (no black flash)
    expect(ratios[ratios.length - 1]).toBe(2);
    expect(msaaSpy).toHaveBeenCalledTimes(1);
    expect(gtaoSpy).toHaveBeenCalledTimes(1);
    expect(bloomSpy).not.toHaveBeenCalled();
    // the grade's sharpen follows: 0.4 / 1.75
    p.updateAaSharpen();
    expect((p.grade!.uniforms.uSharp.value as number)).toBeCloseTo(AA_SHARPEN_MSAA / 1.75, 9);
    expect(p.getStats().resolution.changes).toBe(1);
  });

  it('a resize or a quality switch while stepped down keeps the step and leaves no pass at the old size', () => {
    const p = standIn('high', 2, []);
    frames(p, settleFrames + blockFrames + 1, 25);
    expect(composerRatio(p)).toBe(1.75);
    p.resize(1000, 500, 2);
    expect(msaaSize(p)).toEqual([1750, 875]);
    expect(gtaoSize(p)).toEqual([875, 437]);
    // quality switch (setQuality: setupComposer + resize) to medium and back
    p.quality = 'medium';
    p.setupComposer();
    p.resize(1000, 500, 2);
    expect(composerRatio(p)).toBe(1.25); // medium unchanged
    expect(p.getStats().resolution.adaptive).toBe(false);
    p.quality = 'high';
    p.setupComposer();
    p.resize(1000, 500, 2);
    expect(composerRatio(p)).toBe(1.75);
    expect(msaaSize(p)).toEqual([1750, 875]);
  });

  it('medium never samples or steps', () => {
    const p = standIn('medium', 2, []);
    expect(frames(p, 1000, 40)).toBe(0);
    expect(composerRatio(p)).toBe(1.25);
  });

  it('the MSAA health-check fallback (SMAA) works at a stepped-down resolution', () => {
    const p = standIn('high', 2, []);
    frames(p, settleFrames + blockFrames + 1, 25);
    p.msaaDisabled = true;
    p.setupComposer(); // what fallBackFromMsaa does
    const smaa = p.composer!.passes.find((x) => x instanceof SMAAPass) as SMAAPass;
    expect(smaa).toBeDefined();
    expect([smaa.edgesRT.width, smaa.edgesRT.height]).toEqual([1400, 1050]);
    expect(composerRatio(p)).toBe(1.75);
    p.updateAaSharpen();
    expect(p.grade!.uniforms.uSharp.value).toBe(0); // SMAA is never sharpened
  });

  it('resolutionHold freezes the governor (screenshots)', () => {
    const p = standIn('high', 2, []);
    p.resolutionHold = true;
    expect(frames(p, 500, 40)).toBe(0);
    expect(composerRatio(p)).toBe(2);
  });

  it('adaptiveRes off: high is today\'s renderer 1.25 / composer 1, and flipping it resizes once', () => {
    (globalThis as { __perfAB?: unknown }).__perfAB = { adaptiveRes: false, gtaoCrisp: false };
    const ratios: number[] = [];
    const p = standIn('high', 2, ratios);
    expect(ratios[ratios.length - 1]).toBe(1.25);
    expect(composerRatio(p)).toBe(1);
    expect(msaaSize(p)).toEqual([800, 600]);
    expect(gtaoSize(p)).toEqual([400, 300]);
    expect(frames(p, 500, 40)).toBe(0);
    p.updateAaSharpen();
    expect(p.grade!.uniforms.uSharp.value).toBe(AA_SHARPEN_MSAA);
    delete (globalThis as { __perfAB?: unknown }).__perfAB;
    expect(frames(p, 1, 16)).toBe(1);
    expect(composerRatio(p)).toBe(2);
  });

  it('pixelBudgetCap preserves 1440x900@2x and caps 4K/5K viewports within MAX_COMPOSER_PIXELS', () => {
    expect(pixelBudgetCap(1440, 900, 2)).toBe(2);
    const capQhd = pixelBudgetCap(2560, 1440, 2);
    expect(capQhd).toBeLessThan(1.3);
    expect(2560 * 1440 * capQhd * capQhd).toBeLessThanOrEqual(MAX_COMPOSER_PIXELS + 1);
    expect(pixelBudgetCap(5120, 2880, 1)).toBe(1);
    expect(pixelBudgetCap(3840, 2160, 2)).toBe(1);
    const p = standIn('high', 2, []);
    p.resize(3840, 2160, 2);
    expect(p.getStats().resolution).toMatchObject({ current: 1, cap: 1, maxComposerPixels: MAX_COMPOSER_PIXELS });
  });
});
