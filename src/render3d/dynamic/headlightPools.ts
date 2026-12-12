/**
 * HeadlightPool: the light each road vehicle throws on the street at night - a warm cone ahead and a small red
 * patch behind - as one InstancedMesh of ground quads (one draw call, no per-frame allocations). Hidden by day.
 */
import * as THREE from 'three';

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
  private n = 0;

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLevel: this.level },
      vertexShader: `
varying vec2 vP;
void main() {
  vP = vec2(position.x * 2.0, mix(${BACK.toFixed(3)}, ${AHEAD.toFixed(3)}, position.z + 0.5));
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `
uniform float uLevel;
varying vec2 vP;
void main() {
  float ax = abs(vP.x);
  float a = clamp((vP.y - 0.07) / ${(AHEAD - 0.07).toFixed(3)}, 0.0, 1.0);
  float hw = mix(0.5, 1.0, a);
  float head = (1.0 - smoothstep(hw * 0.35, hw, ax)) * smoothstep(0.0, 0.12, a) * (1.0 - a) * sqrt(1.0 - a);
  vec2 t = vec2(vP.x / 0.85, (vP.y + 0.13) / 0.12);
  float tail = max(0.0, 1.0 - dot(t, t));
  vec3 col = vec3(1.0, 0.82, 0.5) * (head * 0.42) + vec3(1.0, 0.05, 0.02) * (tail * tail * 0.22);
  gl_FragColor = vec4(col * uLevel, 1.0);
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
  }

  /** `level` is the night strength of the vehicle lamps, 0..1 (vehicleLights.nightLightLevel). */
  public commit(level: number): void {
    this.level.value = level;
    const n = level > 0 ? this.n : 0;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      this.mesh.instanceMatrix.clearUpdateRanges();
      this.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      this.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
