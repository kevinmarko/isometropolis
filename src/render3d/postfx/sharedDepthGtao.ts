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
