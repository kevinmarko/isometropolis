import * as THREE from 'three';
import { SimplexNoise } from 'three/examples/jsm/math/SimplexNoise.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { SAFE_HDR_GLSL } from './antialias.ts';
import { EDGE_ACCENT_T0, EDGE_ACCENT_T1, edgeAccentGlslFunctions, type EdgeAccentCompositeParams } from './edgeAccent.ts';

function seededNoiseRng(seed = 0x51a70d01): { random(): number } {
  let s = seed >>> 0;
  return {
    random(): number {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
  };
}

function patchGtaoShaders(gtaoMaterial: THREE.ShaderMaterial, pdMaterial: THREE.ShaderMaterial): void {
  const clampP = 'ivec2 p = clamp(ivec2(uv * size), ivec2(2), max(ivec2(2), ivec2(size) - ivec2(3)));';
  const safeCross = [
    'vec3 cr = cross(dpdx, dpdy);',
    '\t\t\tfloat crLen = length(cr);',
    '\t\t\treturn crLen > 1e-6 ? cr / crLen : vec3(0.0, 0.0, 1.0);',
  ].join('\n');

  gtaoMaterial.fragmentShader = gtaoMaterial.fragmentShader
    .replace('ivec2 p = ivec2(uv * size);', clampP)
    .replace('return normalize(cross(dpdx, dpdy));', safeCross)
    .replace(
      [
        'vec3 viewDir = normalize(-viewPos.xyz);',
        '\t\t\t\tvec3 sliceBitangent = normalize(cross(sampleDir.xyz, viewDir));',
        '\t\t\t\tvec3 sliceTangent = cross(sliceBitangent, viewDir);',
        '\t\t\t\tvec3 normalInSlice = normalize(viewNormal - sliceBitangent * dot(viewNormal, sliceBitangent));',
      ].join('\n'),
      [
        'float vdViewLen = length(viewPos.xyz);',
        '\t\t\t\tvec3 viewDir = vdViewLen > 1e-5 ? -viewPos.xyz / vdViewLen : vec3(0.0, 0.0, 1.0);',
        '\t\t\t\tvec3 sbRaw = cross(sampleDir.xyz, viewDir);',
        '\t\t\t\tfloat sbLen = length(sbRaw);',
        '\t\t\t\tvec3 sliceBitangent = sbLen > 1e-6 ? sbRaw / sbLen : vec3(1.0, 0.0, 0.0);',
        '\t\t\t\tvec3 sliceTangent = cross(sliceBitangent, viewDir);',
        '\t\t\t\tvec3 nisRaw = viewNormal - sliceBitangent * dot(viewNormal, sliceBitangent);',
        '\t\t\t\tfloat nisLen = length(nisRaw);',
        '\t\t\t\tvec3 normalInSlice = nisLen > 1e-6 ? nisRaw / nisLen : viewNormal;',
      ].join('\n')
    )
    .replaceAll(
      'float sampleCosHorizon = dot(viewDir, normalize(viewDelta));',
      'float vdLen = length(viewDelta); float sampleCosHorizon = vdLen > 1e-5 ? dot(viewDir, viewDelta / vdLen) : -1.0;'
    )
    .replace(
      'vec2 sinHorizons = sqrt(1. - cosHorizons * cosHorizons);',
      'cosHorizons = clamp(cosHorizons, -1.0, 1.0);\n\t\t\t\tvec2 sinHorizons = sqrt(max(vec2(0.0), 1.0 - cosHorizons * cosHorizons));'
    )
    .replace(
      'ao = pow(ao, scale);',
      'ao = (ao >= 0.0 && ao <= 1.0) ? (ao > 1e-5 ? pow(ao, scale) : 0.0) : 1.0;'
    );
  gtaoMaterial.needsUpdate = true;

  pdMaterial.fragmentShader = pdMaterial.fragmentShader
    .replace('ivec2 p = ivec2(uv * size);', clampP)
    .replace('return normalize(cross(dpdx, dpdy));', safeCross)
    .replace('float normalSimilarity = pow(max(normalDiff, 0.), normalPhi);', 'float normalSimilarity = pow(max(normalDiff, 1e-5), normalPhi);')
    .replace(
      'denoised += w * neighborColor;\n\t\t\ttotalWeight += w;',
      'if (w >= 0.0 && all(greaterThanEqual(neighborColor, vec3(0.0))) && all(lessThanEqual(neighborColor, vec3(1.0)))) {\n\t\t\t\tdenoised += w * neighborColor;\n\t\t\t\ttotalWeight += w;\n\t\t\t}'
    )
    .replace(
      'gl_FragColor = FRAGMENT_OUTPUT;',
      [
        'denoised = vec3(',
        '\t\t\t\t(denoised.r >= 0.0 && denoised.r <= 1.0) ? denoised.r : 1.0,',
        '\t\t\t\t(denoised.g >= 0.0 && denoised.g <= 1.0) ? denoised.g : 1.0,',
        '\t\t\t\t(denoised.b >= 0.0 && denoised.b <= 1.0) ? denoised.b : 1.0',
        '\t\t\t);',
        '\t\t\tgl_FragColor = FRAGMENT_OUTPUT;',
      ].join('\n')
    );
  pdMaterial.needsUpdate = true;
}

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
 * When `colorSource` and `edgeAccentSource` are supplied, `SharedDepthGTAOPass` composites the resolved scene colour,
 * denoised AO, and optional depth edge accent directly into `writeBuffer` in a single full-screen pass instead of
 * running separate copy, blend, and edge-accent passes.
 */
export class SharedDepthGTAOPass extends GTAOPass {
  private readonly placeholderDepth: THREE.DepthTexture;
  private readonly depthSource: (() => THREE.DepthTexture | null) | undefined;
  private readonly colorSource: (() => THREE.Texture | null) | undefined;
  private readonly edgeAccentSource: (() => EdgeAccentCompositeParams | null) | undefined;
  readonly compositeMaterial: THREE.ShaderMaterial;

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
    colorSource?: () => THREE.Texture | null,
    edgeAccentSource?: () => EdgeAccentCompositeParams | null,
  ) {
    super(scene, camera, width, height);
    this.depthSource = depthSource;
    this.colorSource = colorSource;
    this.edgeAccentSource = edgeAccentSource;
    const initialDepth = this.depthTexture;
    // Switch to "no normal texture": depth supplied per frame, normals derived from depth.
    this.placeholderDepth = new THREE.DepthTexture(1, 1);
    this.setGBuffer(this.placeholderDepth, undefined as unknown as THREE.Texture);
    // The self-owned G-buffer target (and its initial depth texture) is no longer used; free its GPU memory.
    initialDepth?.dispose();
    (this as unknown as { normalRenderTarget: THREE.WebGLRenderTarget }).normalRenderTarget.dispose();

    patchGtaoShaders(this.gtaoMaterial, this.pdMaterial);

    this.compositeMaterial = new THREE.ShaderMaterial({
      name: 'SharedDepthGTAO.composite',
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tAo: { value: null as THREE.Texture | null },
        tDepth: { value: null as THREE.Texture | null },
        uIntensity: { value: 1.0 },
        uEdgeAmount: { value: 0.0 },
        uEdgeSpan: { value: 999.0 },
        uEdgeTexel: { value: new THREE.Vector2(1, 1) },
        uEdgeT0: { value: EDGE_ACCENT_T0 },
        uEdgeT1: { value: EDGE_ACCENT_T1 },
      },
      vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `
uniform sampler2D tDiffuse;
uniform sampler2D tAo;
uniform sampler2D tDepth;
uniform float uIntensity;
uniform float uEdgeAmount;
uniform float uEdgeSpan;
uniform vec2 uEdgeTexel;
uniform float uEdgeT0;
uniform float uEdgeT1;
varying vec2 vUv;
${SAFE_HDR_GLSL}
${edgeAccentGlslFunctions('tDepth', 'uEdgeTexel', 'uEdgeSpan', 'uEdgeT0', 'uEdgeT1')}
void main() {
  vec4 src = texture2D(tDiffuse, vUv);
  vec3 rgb = safeHdr(src.rgb);
  vec3 aoRaw = texture2D(tAo, vUv).rgb;
  vec3 aoSafe = vec3(
    (aoRaw.r >= 0.0 && aoRaw.r <= 1.0) ? aoRaw.r : 1.0,
    (aoRaw.g >= 0.0 && aoRaw.g <= 1.0) ? aoRaw.g : 1.0,
    (aoRaw.b >= 0.0 && aoRaw.b <= 1.0) ? aoRaw.b : 1.0
  );
  rgb *= mix(vec3(1.0), aoSafe, uIntensity);
  if (uEdgeAmount > 0.0) {
    float k = evalEdgeAccent();
    rgb *= 1.0 - clamp(uEdgeAmount, 0.0, 1.0) * k;
  }
  gl_FragColor = vec4(rgb, src.a);
}`,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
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

    if (this.output !== GTAOPass.OUTPUT.Default) {
      super.render(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      return;
    }

    const cam = this.camera as THREE.PerspectiveCamera | THREE.OrthographicCamera;
    this.gtaoMaterial.uniforms.cameraNear.value = cam.near;
    this.gtaoMaterial.uniforms.cameraFar.value = cam.far;
    this.gtaoMaterial.uniforms.cameraProjectionMatrix.value.copy(this.camera.projectionMatrix);
    this.gtaoMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);
    this.gtaoMaterial.uniforms.cameraWorldMatrix.value.copy(this.camera.matrixWorld);
    this.renderPass(renderer, this.gtaoMaterial, this.gtaoRenderTarget, 0xffffff, 1.0);

    this.pdMaterial.uniforms.cameraProjectionMatrixInverse.value.copy(this.camera.projectionMatrixInverse);
    this.renderPass(renderer, this.pdMaterial, this.pdRenderTarget, 0xffffff, 1.0);

    const cu = this.compositeMaterial.uniforms;
    cu.tDiffuse.value = this.colorSource?.() ?? readBuffer.texture;
    cu.tAo.value = this.pdRenderTarget.texture;
    cu.uIntensity.value = this.blendIntensity;

    const edge = this.edgeAccentSource?.();
    const sharedWriteDepth =
      writeBuffer.depthTexture !== null &&
      (depth === writeBuffer.depthTexture || depth.source === writeBuffer.depthTexture.source);
    if (edge && edge.enabled && edge.amount > 1e-3 && !sharedWriteDepth) {
      cu.tDepth.value = depth;
      cu.uEdgeAmount.value = edge.amount;
      cu.uEdgeSpan.value = edge.span;
      (cu.uEdgeTexel.value as THREE.Vector2).copy(edge.texel);
      edge.markConsumed();
    } else {
      cu.uEdgeAmount.value = 0;
    }

    this.renderPass(renderer, this.compositeMaterial, this.renderToScreen ? null : writeBuffer);
  }

  override dispose(): void {
    super.dispose();
    this.placeholderDepth.dispose();
    this.gtaoMaterial.dispose();
    (this as unknown as { blendMaterial?: THREE.Material }).blendMaterial?.dispose();
    this.compositeMaterial.dispose();
  }

  /**
   * Deterministic replacement for GTAOPass.generateNoise(), which defaults to unseeded Math.random().
   * Called from super(...) in GTAOPass's constructor, so it must not read any subclass fields.
   */
  override generateNoise(size = 64): THREE.DataTexture {
    const simplex = new SimplexNoise(seededNoiseRng());
    const data = new Uint8Array(size * size * 4);
    for (let i = 0; i < size; i++) {
      for (let j = 0; j < size; j++) {
        const off = (i * size + j) * 4;
        data[off] = (simplex.noise(i, j) * 0.5 + 0.5) * 255;
        data[off + 1] = (simplex.noise(i + size, j) * 0.5 + 0.5) * 255;
        data[off + 2] = (simplex.noise(i, j + size) * 0.5 + 0.5) * 255;
        data[off + 3] = (simplex.noise(i + size, j + size) * 0.5 + 0.5) * 255;
      }
    }
    const noiseTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
    noiseTexture.wrapS = THREE.RepeatWrapping;
    noiseTexture.wrapT = THREE.RepeatWrapping;
    noiseTexture.needsUpdate = true;
    return noiseTexture;
  }
}

/** Half-float colour target with a depth texture; pair with isolateComposerDepthTargets after EffectComposer clones it. */
export function makeDepthTarget(w: number, h: number): THREE.WebGLRenderTarget {
  const depthTexture = new THREE.DepthTexture(w, h);
  depthTexture.type = THREE.UnsignedIntType;
  depthTexture.format = THREE.DepthFormat;
  const rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthTexture });
  rt.texture.name = 'EffectComposer.rt1';
  return rt;
}

/**
 * Three.js r170 `RenderTarget.copy()` gives the cloned color texture a fresh `Source`, but shares the `depthTexture`
 * `Source` between `renderTarget1` and `renderTarget2`. Replace `renderTarget2.depthTexture` when it aliases `rt1`'s
 * object or GPU `Source` so reading `readBuffer.depthTexture` while writing `writeBuffer` never forms a feedback loop.
 */
export function isolateComposerDepthTargets(composer: {
  renderTarget1: THREE.WebGLRenderTarget;
  renderTarget2: THREE.WebGLRenderTarget;
}): void {
  const dt1 = composer.renderTarget1.depthTexture;
  const dt2 = composer.renderTarget2.depthTexture;
  if (!dt1 || !dt2) return;
  if (dt1 !== dt2 && dt1.source !== dt2.source) return;
  const isolated = new THREE.DepthTexture(composer.renderTarget2.width, composer.renderTarget2.height);
  isolated.type = dt1.type;
  isolated.format = dt1.format;
  composer.renderTarget2.depthTexture = isolated;
  if (dt2 !== dt1) dt2.dispose();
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
