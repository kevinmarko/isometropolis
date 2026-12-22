/**
 * HeadlightPool: the light each road vehicle throws on the street at night - a warm cone ahead and a small red
 * patch behind - as one InstancedMesh of ground quads (one draw call, no per-frame allocations). Hidden by day.
 */
import * as THREE from 'three';
import { getWeatherUniforms } from '../materials3d.ts';

export const MAX_HEADLIGHT_POOLS = 1024;

/** Ground quad extent along the heading, relative to a sedan's origin (tiles). */
const BACK = -0.26;
const AHEAD = 0.66;
const WIDTH = 0.34;
/** Height above the car's road point, clear of the road markings. */
const LIFT = 0.016;

export class HeadlightPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly level = { value: 0 };
  private readonly matArr: Float32Array;
  private readonly tintAttr: THREE.InstancedBufferAttribute;
  private readonly tintArr: Float32Array;
  private n = 0;

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.tintArr = new Float32Array(MAX_HEADLIGHT_POOLS * 4);
    this.tintAttr = new THREE.InstancedBufferAttribute(this.tintArr, 4);
    this.tintAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aTint', this.tintAttr);
    const wx = getWeatherUniforms();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLevel: this.level, uWet: wx.uWet },
      vertexShader: `
attribute vec4 aTint;
varying vec2 vP;
varying vec3 vWPos;
varying vec4 vTint;
void main() {
  vP = vec2(position.x * 2.0, mix(${BACK.toFixed(3)}, ${AHEAD.toFixed(3)}, position.z + 0.5));
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vWPos = wp.xyz;
  vTint = aTint;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `
uniform float uLevel;
uniform float uWet;
varying vec2 vP;
varying vec3 vWPos;
varying vec4 vTint;
float hpH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hpN(vec2 p){ vec2 i=floor(p); vec2 f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hpH(i),hpH(i+vec2(1.0,0.0)),f.x), mix(hpH(i+vec2(0.0,1.0)),hpH(i+vec2(1.0,1.0)),f.x), f.y); }
void main() {
  float pud = uWet > 0.001 ? smoothstep(0.54, 0.72, hpN(vWPos.xz * 0.55 + 3.7)) : 0.0;
  float wetSheen = 1.0 + uWet * (0.28 + 0.95 * pud);
  vec3 col;
  float gain = uLevel;
  if (vTint.w > 1.5) {
    // Wet-asphalt red/amber/green traffic-signal reflection puddle centered cleanly under the signal head
    float micro = 0.72 + 0.28 * hpN(vWPos.xz * 7.0);
    float rad = length(vec2(vP.x * 1.35, (vP.y - 0.20) * 3.4));
    float fall = max(0.0, 1.0 - rad);
    col = vTint.rgb * (fall * fall * uWet * (0.28 + 0.56 * pud) * micro);
    gain = max(uLevel, uWet * 0.36);
  } else if (vTint.w > 0.5) {
    // Radial emergency strobe puddle splash (alternating red/blue/amber on night asphalt)
    float rad = length(vec2(vP.x * 1.15, (vP.y - 0.14) * 2.65));
    float fall = max(0.0, 1.0 - rad);
    col = vTint.rgb * (fall * fall * (0.26 + uWet * 0.28));
  } else {
    float ax = abs(vP.x);
    float a = clamp((vP.y - 0.07) / ${(AHEAD - 0.07).toFixed(3)}, 0.0, 1.0);
    float hw = mix(0.5, 1.0, a);
    float head = (1.0 - smoothstep(hw * 0.35, hw, ax)) * smoothstep(0.0, 0.12, a) * (1.0 - a) * sqrt(1.0 - a);
    vec2 t = vec2(vP.x / (0.85 + uWet * 0.12), (vP.y + 0.13) / (0.12 + uWet * 0.09));
    float tail = max(0.0, 1.0 - dot(t, t));
    col = vec3(1.0, 0.82, 0.5) * (head * 0.42 * wetSheen) + vec3(1.0, 0.05, 0.02) * (tail * tail * (0.22 + uWet * (0.18 + 0.34 * pud)));
  }
  gl_FragColor = vec4(col * gain, 1.0);
}`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_HEADLIGHT_POOLS);
    this.mesh.name = 'dynamic-headlight-pools';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matArr = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 1;
    parent.add(this.mesh);
  }

  /** Number of vehicles submitted since the last reset(). */
  public get count(): number {
    return this.n;
  }

  public reset(): void {
    this.n = 0;
  }

  /**
   * Light the road around a vehicle at (x, y, z) heading (dx, dy, dz). `nose` shifts the pool forward for vehicles
   * longer than a sedan. Ignored once the cap is hit.
   */
  public add(x: number, y: number, z: number, dx: number, dy: number, dz: number, nose: number): void {
    this.pushPool(x, y, z, dx, dy, dz, nose, 1, 0.82, 0.5, 0);
  }

  /** Emit an alternating red/blue/amber ground strobe splash beneath an active emergency vehicle at night. */
  public addStrobe(x: number, y: number, z: number, dx: number, dy: number, dz: number, r: number, g: number, b: number): void {
    this.pushPool(x, y, z, dx, dy, dz, -0.08, r, g, b, 1);
  }

  /** Emit a wet-asphalt red/amber/green traffic-signal reflection puddle centered beneath an active signal head. */
  public addSignalReflection(
    x: number,
    y: number,
    z: number,
    dx: number,
    dz: number,
    r: number,
    g: number,
    b: number,
    dy = 0
  ): void {
    this.pushPool(x, y, z, dx, dy, dz, -((AHEAD + BACK) * 0.5), r, g, b, 2);
  }

  private pushPool(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    nose: number,
    r: number,
    g: number,
    b: number,
    mode: number
  ): void {
    const i = this.n;
    const h = Math.hypot(dx, dz);
    if (i >= MAX_HEADLIGHT_POOLS || h < 1e-6) return;
    this.n = i + 1;
    const fx = dx / h;
    const fz = dz / h;
    const slope = dy / h;
    const len = AHEAD - BACK;
    const mid = (AHEAD + BACK) * 0.5 + nose;
    const m = this.matArr;
    const o = i * 16;
    // Columns: right = up x forward, up, forward (with the road slope), position.
    m[o] = fz * WIDTH;
    m[o + 1] = 0;
    m[o + 2] = -fx * WIDTH;
    m[o + 4] = 0;
    m[o + 5] = 1;
    m[o + 6] = 0;
    m[o + 8] = fx * len;
    m[o + 9] = slope * len;
    m[o + 10] = fz * len;
    m[o + 12] = x + fx * mid;
    m[o + 13] = y + slope * mid + LIFT;
    m[o + 14] = z + fz * mid;
    m[o + 15] = 1;
    const to = i * 4;
    this.tintArr[to] = r;
    this.tintArr[to + 1] = g;
    this.tintArr[to + 2] = b;
    this.tintArr[to + 3] = mode;
  }

  /** `level` is the night strength of the vehicle lamps, 0..1; `wet` enables wet-asphalt signal reflections. */
  public commit(level: number, wet = 0): void {
    this.level.value = level;
    const n = level > 0 || wet > 0.05 ? this.n : 0;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
      this.tintAttr.clearUpdateRanges();
      this.tintAttr.addUpdateRange(0, n * 4);
      this.tintAttr.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
