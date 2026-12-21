import * as THREE from 'three';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';

/**
 * GTAOPass that reuses the main RenderPass depth instead of re-rendering the scene into its own
 * normal/depth target (which doubled the reported triangle count and the vertex work).
 *
 * The composer's two ping-pong targets each carry a DepthTexture (see makeDepthTarget). The scene
 * is rendered into composer.readBuffer by RenderPass; because the composer swaps buffers an odd
 * number of times per frame, we rebind tDepth to the current readBuffer's depth every render.
 * Normals are reconstructed from depth in the GTAO shader (NORMAL_VECTOR_TYPE 0).
 *
 * With the MSAA scene pass (postfx/antialias.ts) the composer's targets carry no depth texture: the scene's depth
 * lives in that pass' own target (resolved from the multisampled depth buffer), supplied through `depthSource`.
 */
export class SharedDepthGTAOPass extends GTAOPass {
  private readonly placeholderDepth: THREE.DepthTexture;
  private readonly depthSource: (() => THREE.DepthTexture | null) | undefined;

  /**
   * @param depthSource where to read the scene's depth each frame; when it is missing or returns null the current
   *   readBuffer's `depthTexture` is used (the composer-target-depth setup, makeDepthTarget).
   */
  constructor(
    scene: THREE.Scene,
    camera: THREE.Camera,
    width: number,
    height: number,
    depthSource?: () => THREE.DepthTexture | null,
  ) {
    super(scene, camera, width, height);
    this.depthSource = depthSource;
    const initialDepth = this.depthTexture;
    // Switch to "no normal texture": depth supplied per frame, normals derived from depth.
    this.placeholderDepth = new THREE.DepthTexture(1, 1);
    this.setGBuffer(this.placeholderDepth, undefined as unknown as THREE.Texture);
    // The self-owned G-buffer target (and its initial depth texture) is no longer used; free its GPU memory.
    initialDepth?.dispose();
    (this as unknown as { normalRenderTarget: THREE.WebGLRenderTarget }).normalRenderTarget.dispose();
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
    maskActive: boolean,
  ): void {
    const depth = this.depthSource?.() ?? readBuffer.depthTexture;
    if (!depth) {
      // No scene depth to work from: leave the frame as it is. Swapping here would hand the next pass the stale
      // writeBuffer (a black or old frame) instead of the scene that is still in readBuffer.
      this.needsSwap = false;
      return;
    }
    this.needsSwap = true;
    this.depthTexture = depth;
    this.gtaoMaterial.uniforms.tDepth.value = depth;
    this.pdMaterial.uniforms.tDepth.value = depth;
    super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
  }

  override dispose(): void {
    super.dispose();
    this.placeholderDepth.dispose();
    this.gtaoMaterial.dispose();
    (this as unknown as { blendMaterial?: THREE.Material }).blendMaterial?.dispose();
  }
}

/** Half-float colour target with a depth texture; the composer clones it (depth included) for ping-pong. */
export function makeDepthTarget(w: number, h: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(w, h);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.format = THREE.DepthFormat;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture });
  rt.texture.name = 'EffectComposer.rt1';
  return rt;
}

/** Above this composer pixel ratio GTAO drops back to half of the composer's size (its cost grows with the square). */
export const GTAO_FULL_RES_MAX_DPR = 1.25;

/**
 * Size of the GTAO targets. `crisp` (the `gtaoCrisp` A/B flag): the composer's own pixel size while its pixel ratio is
 * <= GTAO_FULL_RES_MAX_DPR, half of it above. Off: half of the CSS viewport, as before. Pure.
 */
export function gtaoSizeFor(vw: number, vh: number, composerDpr: number, crisp = true): { w: number; h: number; full: boolean } {
  const full = crisp && composerDpr <= GTAO_FULL_RES_MAX_DPR;
  const k = crisp ? composerDpr * (full ? 1 : 0.5) : 0.5;
  return { w: Math.max(1, Math.floor(vw * k)), h: Math.max(1, Math.floor(vh * k)), full };
}

/**
 * GTAO + Poisson-denoise parameters. Off (or half resolution): today's numbers. Crisp at full resolution: a stricter
 * denoise (smaller depth/luma phi, steeper normal falloff, 4 px radius = the same world footprint tighter to the
 * edges) so corner shading stops at silhouettes instead of bleeding past them, and 8 GTAO samples (3 directions x 3
 * steps) so the 4x pixel count costs ~3x, not 4x.
 */
export function gtaoParams(crisp: boolean, full: boolean) {
  if (crisp && full) {
    return {
      ao: { radius: 0.9, distanceExponent: 1.4, thickness: 1.0, scale: 1.0, samples: 8 },
      pd: { lumaPhi: 5, depthPhi: 1.2, normalPhi: 5, radius: 4, rings: 2, samples: 6 },
    };
  }
  if (crisp) {
    // half resolution (composer dpr above 1.25): each pixel is two, so a smaller radius and the stricter edge terms.
    // Same 8 samples as full resolution: `samples` is a shader define, so a value that flipped at the 1.25 / 1.5
    // boundary would recompile the GTAO shader exactly when the resolution governor steps (a visible hitch).
    return {
      ao: { radius: 0.9, distanceExponent: 1.4, thickness: 1.0, scale: 1.0, samples: 8 },
      pd: { lumaPhi: 6, depthPhi: 1.5, normalPhi: 4, radius: 3, rings: 2, samples: 6 },
    };
  }
  return {
    ao: { radius: 0.9, distanceExponent: 1.4, thickness: 1.0, scale: 1.0, samples: 12 },
    pd: { lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 6 },
  };
}

/** Applies gtaoParams to a pass (idempotent: three only rebuilds the shader when samples/rings change). */
export function applyGtaoParams(gtao: GTAOPass, crisp: boolean, full: boolean): void {
  const p = gtaoParams(crisp, full);
  gtao.updateGtaoMaterial(p.ao);
  gtao.updatePdMaterial(p.pd);
}
