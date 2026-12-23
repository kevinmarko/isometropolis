/**
 * ContactShadowPool: soft instanced ground contact shadow ellipses under moving vehicles, trains,
 * boats, pedestrians, wildlife, and aircraft (`1` draw call, zero per-frame allocations).
 */
import * as THREE from 'three';
import { markUsedRange } from '../instanceUpload.ts';
import type { ArchetypeId } from './types.ts';

export const MAX_CONTACT_SHADOWS = 2048;

export interface ContactShadowSpec {
  /** Ellipse width across the heading (world tiles). */
  w: number;
  /** Ellipse length along the heading (world tiles). */
  l: number;
  /** Base peak opacity `[0..1]`. */
  alpha: number;
  /** Lift above surface Y to avoid z-fighting (world units). */
  lift: number;
  /** True for flying units whose shadow projects onto ground/water beneath them. */
  air?: boolean;
}

const CAR_SPEC: ContactShadowSpec = { w: 0.17, l: 0.30, alpha: 0.42, lift: 0.008 };
const VAN_SPEC: ContactShadowSpec = { w: 0.18, l: 0.34, alpha: 0.44, lift: 0.008 };
const TRUCK_SPEC: ContactShadowSpec = { w: 0.21, l: 0.44, alpha: 0.46, lift: 0.009 };
const BUS_SPEC: ContactShadowSpec = { w: 0.22, l: 0.52, alpha: 0.47, lift: 0.009 };
const RAIL_SPEC: ContactShadowSpec = { w: 0.23, l: 0.62, alpha: 0.48, lift: 0.010 };
const PERSON_SPEC: ContactShadowSpec = { w: 0.11, l: 0.11, alpha: 0.38, lift: 0.007 };
const RIDER_SPEC: ContactShadowSpec = { w: 0.16, l: 0.24, alpha: 0.40, lift: 0.008 };
const BOAT_SPEC: ContactShadowSpec = { w: 0.20, l: 0.42, alpha: 0.33, lift: 0.011 };
const SHIP_SPEC: ContactShadowSpec = { w: 0.48, l: 1.50, alpha: 0.36, lift: 0.011 };
const MONSTER_GROUND_SPEC: ContactShadowSpec = { w: 0.46, l: 0.58, alpha: 0.48, lift: 0.010 };
const MONSTER_SEA_SPEC: ContactShadowSpec = { w: 0.48, l: 0.72, alpha: 0.36, lift: 0.011 };
const AIR_SPEC: ContactShadowSpec = { w: 0.36, l: 0.48, alpha: 0.34, lift: 0.012, air: true };

/** Footprint shadow specification for every `ArchetypeId`. */
export const CONTACT_SHADOW_SPEC: Record<ArchetypeId, ContactShadowSpec> = {
  sedan: CAR_SPEC,
  taxi: CAR_SPEC,
  van: VAN_SPEC,
  delivery_van: VAN_SPEC,
  truck: TRUCK_SPEC,
  bus: BUS_SPEC,
  fire_engine: BUS_SPEC,
  police_car: CAR_SPEC,
  police_car_code3: CAR_SPEC,
  medic_cart: VAN_SPEC,
  sanitation_truck: TRUCK_SPEC,
  dump_truck: TRUCK_SPEC,
  dump_truck_loaded: TRUCK_SPEC,
  school_bus: BUS_SPEC,
  cart: { w: 0.15, l: 0.24, alpha: 0.38, lift: 0.008 },
  tram: { w: 0.21, l: 0.54, alpha: 0.46, lift: 0.010 },
  train_loco: RAIL_SPEC,
  train_coach: RAIL_SPEC,
  freight_car: RAIL_SPEC,
  ferry: { w: 0.36, l: 0.78, alpha: 0.34, lift: 0.011 },
  cargo_ship: SHIP_SPEC,
  boat: BOAT_SPEC,
  airship: { w: 0.42, l: 0.76, alpha: 0.32, lift: 0.012, air: true },
  pedestrian: PERSON_SPEC,
  commuter: PERSON_SPEC,
  worker: PERSON_SPEC,
  scholar: PERSON_SPEC,
  priest: PERSON_SPEC,
  soldier: PERSON_SPEC,
  archer: PERSON_SPEC,
  mage: PERSON_SPEC,
  cavalry: RIDER_SPEC,
  avatar: { w: 0.20, l: 0.20, alpha: 0.44, lift: 0.009 },
  siege: { w: 0.28, l: 0.40, alpha: 0.46, lift: 0.009 },
  parade_float: { w: 0.26, l: 0.56, alpha: 0.46, lift: 0.009 },
  pride_float: { w: 0.26, l: 0.4, alpha: 0.46, lift: 0.009 },
  pride_float_trans: { w: 0.26, l: 0.4, alpha: 0.46, lift: 0.009 },
  pride_banner: { w: 0.36, l: 0.62, alpha: 0.3, lift: 0.009 },
  wildlife: { w: 0.14, l: 0.22, alpha: 0.38, lift: 0.007 },
  warship: SHIP_SPEC,
  dragon: AIR_SPEC,
  behemoth: MONSTER_GROUND_SPEC,
  kraken: MONSTER_SEA_SPEC,
  vanguard: PERSON_SPEC,
  marksman: PERSON_SPEC,
  sapper: PERSON_SPEC,
  ranger: PERSON_SPEC,
  raider: RIDER_SPEC,
  paladin: RIDER_SPEC,
  pulse_artillery: { w: 0.28, l: 0.42, alpha: 0.46, lift: 0.009 },
  aegis_cruiser: SHIP_SPEC,
  tribesman: PERSON_SPEC,
  hunter: PERSON_SPEC,
  hoplite: PERSON_SPEC,
  bowman: PERSON_SPEC,
  chariot: { w: 0.22, l: 0.34, alpha: 0.42, lift: 0.008 },
  ram: { w: 0.26, l: 0.42, alpha: 0.46, lift: 0.009 },
  ballista: { w: 0.24, l: 0.34, alpha: 0.44, lift: 0.009 },
  canoe: { w: 0.14, l: 0.34, alpha: 0.30, lift: 0.006 },
  trireme: SHIP_SPEC,
  tribal_rider: RIDER_SPEC,
  wyrm: AIR_SPEC,
  sky_drake: AIR_SPEC,
  star_wyrm: AIR_SPEC,
  earth_titan: MONSTER_GROUND_SPEC,
  iron_colossus: MONSTER_GROUND_SPEC,
  crystal_titan: MONSTER_GROUND_SPEC,
  leviathan: MONSTER_SEA_SPEC,
  abyssal_kraken: MONSTER_SEA_SPEC,
  void_kraken: MONSTER_SEA_SPEC,
  shaman: PERSON_SPEC,
  oracle: PERSON_SPEC,
  technomancer: PERSON_SPEC,
  astral_sage: PERSON_SPEC,
  interceptor: { w: 0.30, l: 0.36, alpha: 0.34, lift: 0.012, air: true },
  celestial: PERSON_SPEC,
  starbow: PERSON_SPEC,
  pegasus: { w: 0.24, l: 0.30, alpha: 0.34, lift: 0.012, air: true },
  solar_cannon: { w: 0.30, l: 0.44, alpha: 0.46, lift: 0.009 },
  dreadnought: { w: 0.40, l: 0.92, alpha: 0.38, lift: 0.006 },
  train_cab: RAIL_SPEC,
  emu_cab: RAIL_SPEC,
  emu_car: RAIL_SPEC,
  freight_loco: RAIL_SPEC,
  tank_car: RAIL_SPEC,
  hopper_car: RAIL_SPEC,
  bus_trailer: BUS_SPEC,
  subway_cab: RAIL_SPEC,
  subway_car: RAIL_SPEC,
  repair_crew: TRUCK_SPEC,
  hearse: CAR_SPEC,
};

/**
 * Computes spread and softened opacity for a ground-projected air-unit shadow based on height `alt` above terrain.
 */
export function computeAirShadow(
  alt: number,
  baseW: number,
  baseL: number,
  baseAlpha: number
): { w: number; l: number; alpha: number } {
  const h = Math.max(0, Number.isFinite(alt) ? alt : 0);
  const spread = 1 + h * 0.25;
  const fade = Math.max(0.12, Math.min(1, 1 / (1 + h * 0.55)));
  return { w: baseW * spread, l: baseL * spread, alpha: baseAlpha * fade };
}

export class ContactShadowPool {
  public readonly mesh: THREE.InstancedMesh;
  private readonly matArr: Float32Array;
  private readonly alphaAttr: THREE.InstancedBufferAttribute;
  private readonly alphaArr: Float32Array;
  private readonly globalOpacity = { value: 1 };
  private n = 0;

  constructor(parent: THREE.Object3D) {
    const geo = new THREE.PlaneGeometry(1, 1);
    geo.rotateX(-Math.PI / 2);
    this.alphaArr = new Float32Array(MAX_CONTACT_SHADOWS);
    this.alphaAttr = new THREE.InstancedBufferAttribute(this.alphaArr, 1);
    this.alphaAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aAlpha', this.alphaAttr);

    const mat = new THREE.ShaderMaterial({
      uniforms: { uGlobalOpacity: this.globalOpacity },
      vertexShader: `
attribute float aAlpha;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vUv = uv;
  vAlpha = aAlpha;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`,
      fragmentShader: `
uniform float uGlobalOpacity;
varying vec2 vUv;
varying float vAlpha;
void main() {
  vec2 p = vUv * 2.0 - 1.0;
  float r2 = dot(p, p);
  if (r2 >= 1.0) discard;
  float a = pow(1.0 - r2, 1.8) * vAlpha * uGlobalOpacity;
  if (a < 0.005) discard;
  gl_FragColor = vec4(0.04, 0.07, 0.12, a);
}`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX_CONTACT_SHADOWS);
    this.mesh.name = 'dynamic-contact-shadows';
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.matArr = this.mesh.instanceMatrix.array as Float32Array;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.renderOrder = 0;
    parent.add(this.mesh);
  }

  /** Number of shadow ellipses queued since last reset(). */
  public get count(): number {
    return this.n;
  }

  public reset(): void {
    this.n = 0;
  }

  /** Append one contact shadow ellipse aligned to heading `(dx, dy, dz)`. */
  public add(
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    w: number,
    l: number,
    alpha = 0.42
  ): void {
    const i = this.n;
    if (i >= MAX_CONTACT_SHADOWS) return;
    const h = Math.hypot(dx, dz);
    const fx = h > 1e-6 ? dx / h : 0;
    const fz = h > 1e-6 ? dz / h : 1;
    const slope = h > 1e-6 ? Math.max(-0.6, Math.min(0.6, dy / h)) : 0;
    this.n = i + 1;
    const m = this.matArr;
    const o = i * 16;
    m[o] = fz * w;
    m[o + 1] = 0;
    m[o + 2] = -fx * w;
    m[o + 3] = 0;
    m[o + 4] = 0;
    m[o + 5] = 1;
    m[o + 6] = 0;
    m[o + 7] = 0;
    m[o + 8] = fx * l;
    m[o + 9] = slope * l;
    m[o + 10] = fz * l;
    m[o + 11] = 0;
    m[o + 12] = x;
    m[o + 13] = y;
    m[o + 14] = z;
    m[o + 15] = 1;
    this.alphaArr[i] = alpha;
  }

  /** Uploads active contact shadows, attenuated gently at night and under heavy overcast. */
  public commit(nightFactor: number, overcast: number, enabled = true): void {
    const nf = Math.max(0, Math.min(1, Number.isFinite(nightFactor) ? nightFactor : 0));
    const oc = Math.max(0, Math.min(1, Number.isFinite(overcast) ? overcast : 0));
    this.globalOpacity.value = enabled ? (1 - 0.55 * nf) * (1 - 0.25 * oc) : 0;
    const n = enabled ? this.n : 0;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n > 0) {
      markUsedRange(this.mesh.instanceMatrix, n);
      markUsedRange(this.alphaAttr, n);
    }
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}
