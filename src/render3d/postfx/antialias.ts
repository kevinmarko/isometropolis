import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader.js';
import type { Quality3D } from '../renderer3d.ts';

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
 */
export function composerAaMode(quality: Quality3D, maxSamples: number, force?: unknown): AaMode {
  if (quality === 'low') return 'canvas';
  const samples = Number.isFinite(maxSamples) ? maxSamples : 0;
  if (force === 'off') return 'off';
  if (force === 'smaa') return 'smaa';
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

  constructor(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number, samples: number) {
    super();
    this.scene = scene;
    this.camera = camera;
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
      fragmentShader: CopyShader.fragmentShader,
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
