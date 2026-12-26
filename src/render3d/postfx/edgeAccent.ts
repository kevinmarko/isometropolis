import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import { SAFE_HDR_GLSL } from './antialias.ts';

/**
 * Depth edge accent (high and medium quality): a faint darkening of the one-pixel band where a surface is much
 * nearer than the pixel next to it, so a roof reads cleanly against the street far below it. Not an outline: at most
 * EDGE_ACCENT_MAX_DARK (12%) at strength 1, only on the near side of the step (the background is never touched, so no
 * halo), faded out at wide zoom and at night.
 *
 * Edge test, per 3x3 neighbourhood of the scene depth, in world units (the camera is orthographic, so a depth sample d
 * is linear: distance = near + d * (far - near)). For each neighbour A with opposite neighbour B:
 *
 *     jump  = dist(A) - dist(C)                      how much farther A is than the centre
 *     slope = max(dist(C) - dist(B), 0)              the same surface's own step on the other side
 *     edge += w * smoothstep(T0, T1, jump - slope)   w = 1 for N/S/E/W, 0.5 for the diagonals
 *
 * Subtracting `slope` cancels planar surfaces, however steeply they are seen (a ground pixel steps ~1.7 px-widths of
 * depth; a roof falling away at 25 deg steps ~10), so only real depth discontinuities count. The diagonal half-weights
 * give a staircase silhouette partial values instead of a hard stepped band (the depth after the MSAA resolve is one
 * sample per pixel, not an average, so the band would otherwise re-introduce stair steps). Sum / 2, clamped to 1:
 * a straight horizontal or vertical silhouette scores exactly 1.
 *
 * Never drawn: on the far plane (sky, depth >= DEPTH_FAR), and against a far-plane neighbour (the terrain edge against
 * the sky at the map edge stays clean). Everything that writes depth is opaque in this renderer (water and glass
 * included); translucent overlays, labels, glows and weather do not write depth, so they cannot create edges of their
 * own (a thin one under them can show through, like any other scene colour).
 *
 * Depth source: on the MSAA path the scene is drawn into MsaaRenderPass.target, whose depth three resolves after the
 * render (the same texture GTAO reads). On non-MSAA paths (`high` SMAA fallback and `medium` SMAA), `depthSource` is
 * omitted and the pass falls back to `readBuffer.depthTexture` (the composer's ping-pong targets from `makeDepthTarget`
 * each carry their own cloned `DepthTexture`). On `high`, SharedDepthGTAOPass folds edge accent into its composite
 * pass when GTAO runs; the render guard below always refuses any depth attached to `writeBuffer` to prevent a
 * framebuffer feedback loop.
 */

/** Darkening at strength 1, full edge, full zoom, daylight. */
export const EDGE_ACCENT_MAX_DARK = 0.12;
/** Default strength (0..1, scales EDGE_ACCENT_MAX_DARK): ~9% at a full edge. Console override: `__isoEdgeAccent`. */
export const EDGE_ACCENT_STRENGTH = 1;
/** World-unit depth step (after the planar slope is removed) where the accent starts, and where it is full. */
export const EDGE_ACCENT_T0 = 0.3;
export const EDGE_ACCENT_T1 = 1.2;
/** Camera zoom where the accent starts to fade in, and where it is full. */
export const EDGE_ACCENT_ZOOM_MIN = 0.75;
export const EDGE_ACCENT_ZOOM_FULL = 1.0;
/** Depth samples at or beyond this are the far plane (cleared sky). */
export const EDGE_ACCENT_DEPTH_FAR = 0.9999;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** One neighbour's contribution, before its weight: the JS mirror of `pairEdge` in the shader. */
function pairEdge(c: number, a: number, b: number, span: number, t0: number, t1: number): number {
  if (a >= EDGE_ACCENT_DEPTH_FAR) return 0;
  const jump = (a - c) * span;
  const slope = b >= EDGE_ACCENT_DEPTH_FAR ? 0 : Math.max((c - b) * span, 0);
  return smoothstep(t0, t1, jump - slope);
}

/**
 * Edge weight 0..1 of the centre of a 3x3 block of depth samples (0..1 depth buffer values), the JS mirror of the
 * shader (tests run on this). `d` is row-major with the top row first: [nw, n, ne, w, c, e, sw, s, se].
 */
export function edgeAccentWeight(
  d: ArrayLike<number>,
  near: number,
  far: number,
  t0 = EDGE_ACCENT_T0,
  t1 = EDGE_ACCENT_T1,
): number {
  const [nw, n, ne, w, c, e, sw, s, se] = [d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8]];
  if (!(c < EDGE_ACCENT_DEPTH_FAR)) return 0;
  const span = far - near;
  const axis = pairEdge(c, n, s, span, t0, t1) + pairEdge(c, s, n, span, t0, t1) + pairEdge(c, e, w, span, t0, t1) + pairEdge(c, w, e, span, t0, t1);
  const diag = pairEdge(c, ne, sw, span, t0, t1) + pairEdge(c, sw, ne, span, t0, t1) + pairEdge(c, nw, se, span, t0, t1) + pairEdge(c, se, nw, span, t0, t1);
  return clamp01((axis + 0.5 * diag) * 0.5);
}

/** Colour multiplier for a pixel: 1 - amount * weight (amount from `edgeAccentAmount`). */
export function edgeAccentShade(weight: number, amount: number): number {
  return 1 - clamp01(amount) * clamp01(weight);
}

export interface EdgeAccentInputs {
  /** Camera zoom (CameraState.zoom). */
  zoom: number;
  /** Night visibility 0 (day) .. 1 (full night): the lighting weights' `nightVis`. */
  nightVis: number;
  /** `globalThis.__isoEdgeAccent`: a finite number replaces the default strength (clamped 0..1). */
  override?: unknown;
  /** The `edgeAccent` A/B flag. */
  enabled?: boolean;
}

/** Darkening at a full edge for this frame (0 = pass skipped): strength x max x zoom fade x night fade. */
export function edgeAccentAmount({ zoom, nightVis, override, enabled = true }: EdgeAccentInputs): number {
  if (!enabled) return 0;
  const strength = typeof override === 'number' && Number.isFinite(override) ? clamp01(override) : EDGE_ACCENT_STRENGTH;
  const zoomFade = Number.isFinite(zoom) ? clamp01((zoom - EDGE_ACCENT_ZOOM_MIN) / (EDGE_ACCENT_ZOOM_FULL - EDGE_ACCENT_ZOOM_MIN)) : 0;
  const nightFade = 1 - clamp01(Number.isFinite(nightVis) ? nightVis : 0);
  return strength * EDGE_ACCENT_MAX_DARK * zoomFade * nightFade;
}

/** Shared GLSL 9-tap depth-edge accent evaluator (used by EdgeAccentShader and SharedDepthGTAOPass composite). */
export function edgeAccentGlslFunctions(depthUniform = 'tDepth', texelUniform = 'uTexel', spanUniform = 'uSpan', t0Uniform = 'uT0', t1Uniform = 'uT1'): string {
  return `
const float FAR = ${EDGE_ACCENT_DEPTH_FAR.toFixed(6)};
float tap(float x, float y) { return texture2D(${depthUniform}, vUv + vec2(x, y) * ${texelUniform}).x; }
float pairEdge(float c, float a, float b) {
  if (a >= FAR) return 0.0;
  float jump = (a - c) * ${spanUniform};
  float slope = b >= FAR ? 0.0 : max((c - b) * ${spanUniform}, 0.0);
  return smoothstep(${t0Uniform}, ${t1Uniform}, jump - slope);
}
float evalEdgeAccent() {
  float c = tap(0.0, 0.0);
  if (c >= FAR) return 0.0;
  float n = tap(0.0, 1.0);
  float s = tap(0.0, -1.0);
  float e = tap(1.0, 0.0);
  float w = tap(-1.0, 0.0);
  float ne = tap(1.0, 1.0);
  float nw = tap(-1.0, 1.0);
  float se = tap(1.0, -1.0);
  float sw = tap(-1.0, -1.0);
  float axis = pairEdge(c, n, s) + pairEdge(c, s, n) + pairEdge(c, e, w) + pairEdge(c, w, e);
  float diag = pairEdge(c, ne, sw) + pairEdge(c, sw, ne) + pairEdge(c, nw, se) + pairEdge(c, se, nw);
  return clamp((axis + 0.5 * diag) * 0.5, 0.0, 1.0);
}`;
}

/** GLSL of the pass; must match `edgeAccentWeight` / `edgeAccentShade` above. */
export const EdgeAccentShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uSpan: { value: 999 }, // camera far - near
    uT0: { value: EDGE_ACCENT_T0 },
    uT1: { value: EDGE_ACCENT_T1 },
    uAmount: { value: 0 },
  },
  vertexShader: `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
  fragmentShader: `
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uSpan;
uniform float uT0;
uniform float uT1;
uniform float uAmount;
varying vec2 vUv;
${SAFE_HDR_GLSL}
${edgeAccentGlslFunctions()}
void main() {
  vec4 col = texture2D(tDiffuse, vUv);
  vec3 rgb = safeHdr(col.rgb);
  float c = tap(0.0, 0.0);
  if (c >= FAR) { gl_FragColor = vec4(rgb, col.a); return; }
  float k = evalEdgeAccent();
  gl_FragColor = vec4(rgb * (1.0 - clamp(uAmount, 0.0, 1.0) * k), col.a);
}`,
};

export interface EdgeAccentCompositeParams {
  enabled: boolean;
  amount: number;
  span: number;
  texel: THREE.Vector2;
  markConsumed: () => void;
}

/**
 * The full-screen pass. `depthSource` optionally supplies the scene depth each frame (e.g.
 * MsaaRenderPass.target.depthTexture); when omitted it falls back to `readBuffer.depthTexture` for SMAA parity. With
 * no depth, or a depth attached to the target it would write (a feedback loop), it leaves the frame alone and does
 * not swap, like SharedDepthGTAOPass.
 */
export class EdgeAccentPass extends Pass {
  readonly material: THREE.ShaderMaterial;
  private readonly fsQuad: FullScreenQuad;
  private readonly depthSource: (() => THREE.DepthTexture | null) | undefined;
  private readonly colorSource: (() => THREE.Texture | null) | undefined;
  private consumedByGtao = false;
  private readonly compositeParams: EdgeAccentCompositeParams;

  constructor(depthSource?: () => THREE.DepthTexture | null, colorSource?: () => THREE.Texture | null) {
    super();
    this.depthSource = depthSource;
    this.colorSource = colorSource;
    this.material = new THREE.ShaderMaterial({
      name: 'EdgeAccent',
      uniforms: THREE.UniformsUtils.clone(EdgeAccentShader.uniforms),
      vertexShader: EdgeAccentShader.vertexShader,
      fragmentShader: EdgeAccentShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.fsQuad = new FullScreenQuad(this.material);
    this.enabled = false; // until the first update() gives it a strength
    this.compositeParams = {
      enabled: false,
      amount: 0,
      span: 999,
      texel: new THREE.Vector2(1, 1),
      markConsumed: () => {
        this.consumedByGtao = true;
      },
    };
  }

  /** Per-frame uniforms: darkening (0 disables the pass), camera depth span, one texel of the input. */
  update(amount: number, camera: THREE.OrthographicCamera, width: number, height: number): void {
    this.consumedByGtao = false;
    const u = this.material.uniforms;
    u.uAmount.value = clamp01(amount);
    u.uSpan.value = Math.max(1e-3, camera.far - camera.near);
    (u.uTexel.value as THREE.Vector2).set(1 / Math.max(1, width), 1 / Math.max(1, height));
    this.enabled = amount > 1e-3;
  }

  /** Snapshot of per-frame uniforms for SharedDepthGTAOPass to fold edge accent into its composite pass. */
  getCompositeParams(): EdgeAccentCompositeParams {
    const u = this.material.uniforms;
    this.compositeParams.enabled = this.enabled;
    this.compositeParams.amount = u.uAmount.value as number;
    this.compositeParams.span = u.uSpan.value as number;
    this.compositeParams.texel.copy(u.uTexel.value as THREE.Vector2);
    return this.compositeParams;
  }

  render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
  ): void {
    if (this.consumedByGtao) {
      this.consumedByGtao = false;
      this.needsSwap = false;
      return;
    }
    const depth = this.depthSource ? this.depthSource() : readBuffer.depthTexture;
    if (
      !depth ||
      depth === writeBuffer.depthTexture ||
      (writeBuffer.depthTexture !== null && depth.source === writeBuffer.depthTexture.source)
    ) {
      this.needsSwap = false;
      return;
    }
    this.needsSwap = true;
    const color = this.colorSource ? this.colorSource() : readBuffer.texture;
    this.material.uniforms.tDiffuse.value = color;
    this.material.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    if (this.clear) renderer.clear();
    this.fsQuad.render(renderer);
  }

  dispose(): void {
    this.material.dispose();
    this.fsQuad.dispose();
  }
}
