import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import type { Quality3D } from '../renderer3d.ts';

/**
 * Sanitises HDR colour channels before filtering/tonemapping so a stray NaN or +Inf from any shader
 * cannot poison `UnrealBloomPass` mip chains or turn the screen black.
 */
export const SAFE_HDR_GLSL = `
float safeHdrChannel(float x) { return (x >= 0.0 && x < 65000.0) ? x : 0.0; }
vec3 safeHdr(vec3 c) { return vec3(safeHdrChannel(c.r), safeHdrChannel(c.g), safeHdrChannel(c.b)); }
`;

/**
 * Anti-aliasing for the post-processing composer.
 *
 * `WebGLRenderer({ antialias: true })` only multisamples the canvas' own framebuffer. On `medium` and `high` the scene
 * is drawn into the composer's single-sample half-float targets, and the only thing that reaches the canvas is the
 * last full-screen grade quad, so those tiers were not anti-aliased at all (only `low`, which renders straight to the
 * canvas, was).
 *
 *   high    'msaa'   the scene pass renders into its own 4x multisampled target (MsaaRenderPass); three resolves it
 *                    (colour and, because `resolveDepthBuffer` is on, depth) with blitFramebuffer at the end of
 *                    renderer.render()
 *   medium  'smaa'   an SMAAPass after the tone mapping (wired in renderer3d.ts setupComposer)
 *   low     'canvas' the context's own MSAA
 *
 * `samples` is deliberately NOT set on the composer's ping-pong targets: EffectComposer clones target 1 into target 2
 * (RenderTarget.copy copies `samples`), so both would become multisampled and every full-screen pass that writes to
 * them would pay a multisampled write plus a colour and depth resolve.
 *
 * Runtime guard (bottom of this file): if a driver rejects the multisampled RGBA16F colour or the depth blit, three@0.170
 * draws a black or garbage frame and raises no JS error. For the first MSAA_HEALTH_FRAMES frames after an MSAA composer
 * is built, renderer3d.ts probes it (framebuffer status, WebGL errors, a 4x4 grid of read-back pixels); on any failure
 * it sets a sticky `msaaDisabled` flag, which `composerAaMode` honours, and rebuilds the composer with SMAA.
 */
export type AaMode = 'msaa' | 'smaa' | 'canvas' | 'off';

/** Samples requested for the scene pass; the renderer clamps it to the GPU's MAX_SAMPLES. */
export const COMPOSER_MSAA_SAMPLES = 4;

/**
 * Which anti-aliasing the composer gets.
 *
 *   low    -> 'canvas' always: it has no composer, so no override can apply.
 *   force  -> 'off' | 'smaa' | 'msaa' (any other value is ignored; `globalThis.__isoAaForce`, for A/B captures).
 *             'msaa' needs a GPU that can multisample (maxSamples >= 2), else it becomes 'smaa'.
 *   high   -> 'msaa' when maxSamples >= COMPOSER_MSAA_SAMPLES, else 'smaa'.
 *   medium -> 'smaa'.
 *
 * `msaaDisabled` is the renderer's sticky flag, set when the first-frames health check found the multisampled path
 * broken on this driver: 'msaa' (chosen or forced) then becomes 'smaa', or the fallback would loop. The 'off' and
 * 'smaa' forces keep working.
 */
export function composerAaMode(quality: Quality3D, maxSamples: number, force?: unknown, msaaDisabled = false): AaMode {
  if (quality === 'low') return 'canvas';
  const samples = Number.isFinite(maxSamples) ? maxSamples : 0;
  if (force === 'off') return 'off';
  if (force === 'smaa') return 'smaa';
  if (msaaDisabled) return 'smaa';
  if (force === 'msaa') return samples >= 2 ? 'msaa' : 'smaa';
  if (quality === 'high' && samples >= COMPOSER_MSAA_SAMPLES) return 'msaa';
  return 'smaa';
}

/**
 * Renders the scene into its own multisampled half-float target (with a depth texture that three resolves alongside
 * the colour), then copies the resolved colour into `readBuffer` with one full-screen triangle. `needsSwap` is false,
 * like RenderPass: the next pass reads what this one wrote into `readBuffer`. The resolved `target.depthTexture` is
 * what GTAO samples (SharedDepthGTAOPass `depthSource`), because the composer's own targets carry no depth texture in
 * this mode.
 *
 * The depth texture must keep `type = UnsignedIntType`, `format = DepthFormat` and the target `stencilBuffer = false`:
 * three then allocates DEPTH_COMPONENT24 on both the multisampled renderbuffer and the single-sample texture, which
 * blitFramebuffer needs (a stencil or a different depth format on one side only makes the resolve fail).
 */
export class MsaaRenderPass extends Pass {
  readonly target: THREE.WebGLRenderTarget;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.Camera;
  private readonly copyMaterial: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private readonly skipCopyWhen: (() => boolean) | undefined;

  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    samples: number,
    skipCopyWhen?: () => boolean,
  ) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.skipCopyWhen = skipCopyWhen;
    this.clear = true;
    this.needsSwap = false;

    const depthTexture = new THREE.DepthTexture(width, height);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.format = THREE.DepthFormat;
    this.target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType, samples, depthTexture });
    this.target.texture.name = 'MsaaRenderPass.color';

    this.copyMaterial = new THREE.ShaderMaterial({
      name: 'MsaaRenderPass.copy',
      uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
      vertexShader: CopyShader.vertexShader,
      fragmentShader: `
uniform float opacity;
uniform sampler2D tDiffuse;
varying vec2 vUv;
${SAFE_HDR_GLSL}
void main() {
  vec4 texel = texture2D(tDiffuse, vUv);
  gl_FragColor = vec4(safeHdr(texel.rgb), texel.a) * opacity;
}`,
      // readBuffer may hold a stale depth buffer from earlier frames; the copy must not be depth tested or write it.
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.copyMaterial);
  }

  render(
    renderer: THREE.WebGLRenderer,
    _writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    _deltaTime?: number,
    _maskActive?: boolean,
  ): void {
    // Same sequence as RenderPass, aimed at our own target.
    const oldAutoClear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.setRenderTarget(this.target);
    if (this.clear) renderer.clear(renderer.autoClearColor, renderer.autoClearDepth, renderer.autoClearStencil);
    renderer.render(this.scene, this.camera);
    renderer.autoClear = oldAutoClear;

    if (!this.renderToScreen && this.skipCopyWhen?.()) {
      return;
    }

    // renderer.render() has resolved the multisampled buffers into target.texture / target.depthTexture by now.
    this.copyMaterial.uniforms.tDiffuse.value = this.target.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : readBuffer);
    this.fsQuad.render(renderer);
  }

  /** Called by EffectComposer with width * pixelRatio, which can be fractional. */
  setSize(width: number, height: number): void {
    this.target.setSize(Math.max(1, Math.floor(width)), Math.max(1, Math.floor(height)));
  }

  dispose(): void {
    this.target.dispose();
    this.target.depthTexture?.dispose();
    this.copyMaterial.dispose();
    this.fsQuad.dispose();
  }
}

// ---------------------------------------------------------------------------------------------------------------
// First-frames health check of an MSAA composer.
//
// What it inspects, in this order, in the same task as a composer render (so the default framebuffer is still valid):
//   1. `getError()` drained: the errors raised since the caller's own drain just before the render (the blit that
//      resolves the multisampled colour/depth shows up here as INVALID_OPERATION / INVALID_FRAMEBUFFER_OPERATION).
//   2. `checkFramebufferStatus` of the multisampled framebuffer three made for MsaaRenderPass.target (reached through
//      `renderer.properties.get(target)`), and of the single-sample resolve framebuffer the blit writes into.
//   3. 16 single-pixel `readPixels` from the default framebuffer (a 4x4 grid); a frame that reads back exactly zero
//      everywhere is black. The grade pass can never lift a black input: its contrast term pushes 0 to -0.04 and its
//      +-0.5/255 dither cannot cross zero, while any real frame (sky, fog, terrain) has non-zero pixels.
// The previous render target is restored afterwards. The pure pieces (`framebufferLooksBlack`, `msaaHealthVerdict`,
// `probeGrid`) are unit tested; `probeMsaaHealth` is tested against a stub GL context.

/** Frames, after an MSAA composer is built, that are probed. After them the check is gone and costs nothing. */
export const MSAA_HEALTH_FRAMES = 3;
/** The read-back grid is MSAA_PROBE_GRID x MSAA_PROBE_GRID single pixels. */
export const MSAA_PROBE_GRID = 4;
/** `gl.FRAMEBUFFER_COMPLETE` (numeric so the helpers need no GL context). */
export const GL_FRAMEBUFFER_COMPLETE = 0x8cd5;

const FRAMEBUFFER_STATUS_NAMES: Readonly<Record<number, string>> = {
  0x8cd6: 'FRAMEBUFFER_INCOMPLETE_ATTACHMENT',
  0x8cd7: 'FRAMEBUFFER_INCOMPLETE_MISSING_ATTACHMENT',
  0x8cd9: 'FRAMEBUFFER_INCOMPLETE_DIMENSIONS',
  0x8cdd: 'FRAMEBUFFER_UNSUPPORTED',
  0x8d56: 'FRAMEBUFFER_INCOMPLETE_MULTISAMPLE',
};

const GL_ERROR_NAMES: Readonly<Record<number, string>> = {
  0x0500: 'INVALID_ENUM',
  0x0501: 'INVALID_VALUE',
  0x0502: 'INVALID_OPERATION',
  0x0505: 'OUT_OF_MEMORY',
  0x0506: 'INVALID_FRAMEBUFFER_OPERATION',
  0x9242: 'CONTEXT_LOST_WEBGL',
};

const hex = (n: number): string => `0x${n.toString(16)}`;

/**
 * True when every sampled pixel is exactly black (red, green and blue all zero; alpha is ignored because the canvas is
 * opaque). `rgba` holds 4 bytes per sampled point. Nothing read (empty, null) is unknown, so not black.
 */
export function framebufferLooksBlack(rgba: ArrayLike<number> | null | undefined): boolean {
  if (!rgba || rgba.length < 4) return false;
  for (let i = 0; i + 2 < rgba.length; i += 4) {
    if (rgba[i] !== 0 || rgba[i + 1] !== 0 || rgba[i + 2] !== 0) return false;
  }
  return true;
}

export interface MsaaHealthInput {
  /** `checkFramebufferStatus` of the failing (else the multisampled) framebuffer; null = nothing could be checked. */
  status: number | null;
  /** Which framebuffer `status` is about, for the message. */
  framebuffer?: 'multisampled' | 'resolve';
  /** `getError` codes drained after the composer rendered: none (0, [], null) or the codes seen. */
  glError?: number | readonly number[] | null;
  /** 1x1 RGBA reads from the default framebuffer, 4 bytes per point; null or empty = not read. */
  pixels?: ArrayLike<number> | null;
}

export type MsaaVerdict = { ok: true } | { ok: false; reason: string };

/** Pure verdict on one probed frame: lists every failing check; checks that could not run do not fail it. */
export function msaaHealthVerdict(input: MsaaHealthInput): MsaaVerdict {
  const reasons: string[] = [];
  const { status } = input;
  if (status !== null && status !== undefined && status !== GL_FRAMEBUFFER_COMPLETE) {
    reasons.push(`the ${input.framebuffer ?? 'multisampled'} framebuffer is incomplete (${FRAMEBUFFER_STATUS_NAMES[status] ?? hex(status)})`);
  }
  const codes = input.glError === null || input.glError === undefined ? [] : typeof input.glError === 'number' ? [input.glError] : input.glError;
  const seen = [...new Set(codes.filter((c) => c !== 0))].map((c) => GL_ERROR_NAMES[c] ?? hex(c));
  if (seen.length > 0) reasons.push(`WebGL raised ${seen.join(', ')} while drawing the multisampled scene`);
  if (framebufferLooksBlack(input.pixels)) reasons.push('the frame read back as solid black');
  return reasons.length > 0 ? { ok: false, reason: reasons.join('; ') } : { ok: true };
}

/** Pixel positions of the read-back grid: n x n points at the centres of equal cells, distinct, inside the buffer. */
export function probeGrid(width: number, height: number, n = MSAA_PROBE_GRID): Array<[number, number]> {
  if (!(width >= 1) || !(height >= 1) || !(n >= 1)) return [];
  const seen = new Set<string>();
  const out: Array<[number, number]> = [];
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = Math.min(Math.floor(width) - 1, Math.floor(((i + 0.5) * width) / n));
      const y = Math.min(Math.floor(height) - 1, Math.floor(((j + 0.5) * height) / n));
      const key = `${x},${y}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([x, y]);
    }
  }
  return out;
}

/** Reads `getError` until NO_ERROR (bounded: a lost context may never say it) and returns the codes in order. */
export function drainGlErrors(gl: { getError(): number }, limit = 8): number[] {
  const out: number[] = [];
  for (let i = 0; i < limit; i++) {
    const e = gl.getError();
    if (e === 0) break;
    out.push(e);
  }
  return out;
}

export interface MsaaProbeResult extends MsaaHealthInput {
  glError: number[];
  pixels: Uint8Array | null;
  /** The context was lost: nothing was probed and the frame does not count. */
  contextLost?: boolean;
}

/**
 * Probes a composer whose first pass is a MsaaRenderPass, right after a composer render, in the same task. Binds
 * framebuffers through three's own state cache and puts the previous render target back (also when a GL call throws).
 * Errors raised by the probe's own calls are drained and ignored, so they can never be blamed on the multisampled path.
 */
export function probeMsaaHealth(renderer: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget): MsaaProbeResult {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
    return { status: null, glError: [], pixels: null, contextLost: true };
  }
  const glError = drainGlErrors(gl);
  const previous = renderer.getRenderTarget();
  try {
    let status: number | null = null;
    let framebuffer: 'multisampled' | 'resolve' | undefined;
    const props = renderer.properties.get(target) as { __webglMultisampledFramebuffer?: unknown; __webglFramebuffer?: unknown };
    const candidates: Array<['multisampled' | 'resolve', unknown]> = [
      ['multisampled', props.__webglMultisampledFramebuffer],
      ['resolve', props.__webglFramebuffer],
    ];
    for (const [name, fbo] of candidates) {
      if (!fbo || Array.isArray(fbo)) continue;
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, fbo as WebGLFramebuffer);
      const s = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
      if (status === null || (status === GL_FRAMEBUFFER_COMPLETE && s !== GL_FRAMEBUFFER_COMPLETE)) {
        status = s;
        framebuffer = name;
      }
      if (s !== GL_FRAMEBUFFER_COMPLETE) break;
    }

    let pixels: Uint8Array | null = null;
    const points = probeGrid(gl.drawingBufferWidth, gl.drawingBufferHeight);
    if (points.length > 0) {
      if (previous !== null) renderer.setRenderTarget(null);
      renderer.state.bindFramebuffer(gl.FRAMEBUFFER, null);
      pixels = new Uint8Array(points.length * 4);
      for (let k = 0; k < points.length; k++) {
        gl.readPixels(points[k][0], points[k][1], 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixels.subarray(k * 4, k * 4 + 4));
      }
    }
    drainGlErrors(gl); // whatever the probe itself raised
    return { status, framebuffer, glError, pixels };
  } finally {
    renderer.setRenderTarget(previous);
  }
}
