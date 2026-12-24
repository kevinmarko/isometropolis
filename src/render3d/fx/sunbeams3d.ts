/**
 * Golden-Hour Sunbeams / Atmospheric Light Shafts (`Sunbeams3D`).
 *
 * Casts subtle, warm volumetric-feel directional light shafts angling from the low dawn/dusk sun
 * past tall skyscrapers, mega-wonders, and iconic landmarks.
 *
 * Budget & Lifecycle:
 * - Single `THREE.InstancedMesh` -> <= 1 draw call (0 when hidden or on `'low'` quality).
 * - 3 crossed soft-gradient fins per shaft (6 tris/instance); max 36 instances on `'high'` = 216 tris
 *   (well under 2,000 tris), 16 instances on `'medium'` = 96 tris, 0 on `'low'`.
 * - Zero per-frame geometry allocation: reuses preallocated buffers, attributes, and scratch math objects.
 * - Depth-tested with `depthWrite: false` and `AdditiveBlending` at subtle alpha so HUD/text never wash out.
 */
import * as THREE from 'three';
import { getMultiTileSize, isMultiTilePrimary } from '../../sim/constants.ts';
import type { StructureType, Tile } from '../../types.ts';
import { hash01, tileBaseY } from '../coords3d.ts';
import type { Quality3D } from '../core/environmentLighting.ts';
import { getDimUniform } from '../materials3d.ts';

export const MAX_SUNBEAMS_HIGH = 36;
export const MAX_SUNBEAMS_MEDIUM = 16;
export const MAX_CACHED_SUNBEAM_CASTERS = 128;
export const TRIS_PER_SUNBEAM = 6;
export const MAX_SUNBEAM_TRIS = MAX_SUNBEAMS_HIGH * TRIS_PER_SUNBEAM;

const MIN_CASTER_SPACING = 3.5;
const UP_AXIS = new THREE.Vector3(0, 1, 0);
const DAWN_BEAM_COLOR = new THREE.Color('#ffd6a5');
const DUSK_BEAM_COLOR = new THREE.Color('#ffb060');

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};

export interface SunbeamCaster {
  tx: number;
  ty: number;
  x: number;
  z: number;
  baseY: number;
  height: number;
  width: number;
  priority: number;
  seed: number;
  structure: StructureType;
}

export interface SunbeamsFrame {
  dayTime: number;
  timeSec: number;
  rainIntensity: number;
  quality: Quality3D;
  sunDirection: THREE.Vector3;
  tiles?: readonly (readonly Tile[])[] | null;
  mapVersion?: number;
  target?: THREE.Vector3;
  cullRadius?: number;
}

/**
 * Pure dawn/dusk golden-hour strength `[0..1]`, attenuated by heavy rain/storms.
 * - Dawn bell spans `[0.16..0.33]` (peaking around `0.24..0.26`).
 * - Dusk bell spans `[0.65..0.81]` (peaking around `0.71..0.74`).
 * - Strictly `0` around noon (`~0.35..0.64`) and midnight (`~0.82..0.15`), or in heavy storms (`rain >= 0.75`).
 */
export function computeGoldenHourFactor(dayTime: number, rainIntensity = 0): number {
  if (!Number.isFinite(dayTime)) return 0;
  const mod = ((dayTime % 1) + 1) % 1;
  const dawnBell = smoothstep(0.16, 0.24, mod) * (1 - smoothstep(0.26, 0.33, mod));
  const duskBell = smoothstep(0.65, 0.71, mod) * (1 - smoothstep(0.74, 0.81, mod));
  const base = Math.max(dawnBell * 0.9, duskBell);
  if (base <= 0.0005) return 0;
  const rain = Number.isFinite(rainIntensity) ? clamp01(rainIntensity) : 0;
  const rainAtten = 1 - smoothstep(0.15, 0.75, rain);
  return clamp01(base * rainAtten);
}

/** Blends warm peach-apricot at dawn to rich amber-gold at dusk. */
export function computeGoldenHourTint(dayTime: number, out = new THREE.Color()): THREE.Color {
  const mod = Number.isFinite(dayTime) ? ((dayTime % 1) + 1) % 1 : 0.72;
  const duskMix = smoothstep(0.45, 0.65, mod);
  return out.copy(DAWN_BEAM_COLOR).lerp(DUSK_BEAM_COLOR, duskMix);
}

interface CasterSpec {
  height: number;
  width: number;
  priority: number;
}

function classifySunbeamStructure(t: Tile): CasterSpec | null {
  const level = Math.max(1, Number.isFinite(t.level) ? t.level : 1);
  const density = Math.max(1, Number.isFinite(t.zoneDensity) ? t.zoneDensity : 1);
  const era = Math.max(1, Number.isFinite(t.structureEra) ? t.structureEra : 3);

  switch (t.structure) {
    // Mega-wonders & towering monuments
    case 'eco_arcology':
      return { height: 3.8, width: 1.65, priority: 100 };
    case 'solar_colossus':
      return { height: 3.6, width: 1.55, priority: 100 };
    case 'world_tree_sanctum':
      return { height: 3.3, width: 1.55, priority: 98 };
    case 'wonder':
      return { height: 2.5 + era * 0.42, width: 1.45, priority: 98 };
    case 'sovereign_monument':
      return { height: 3.1, width: 1.4, priority: 96 };
    case 'poseidon_harbor':
      return { height: 2.8, width: 1.4, priority: 95 };
    case 'titan_foundry':
      return { height: 2.7, width: 1.4, priority: 94 };
    case 'spaceport':
      return { height: 3.2, width: 1.45, priority: 92 };

    // Iconic tall landmarks & spires
    case 'observation_tower':
      return { height: 3.5, width: 1.15, priority: 90 };
    case 'heliostat_tower':
      return { height: 2.9, width: 1.2, priority: 88 };
    case 'cathedral':
      return { height: 2.5, width: 1.3, priority: 86 };
    case 'mage_tower':
      return { height: 2.4, width: 1.05, priority: 82 };
    case 'lighthouse':
      return { height: 2.2, width: 0.95, priority: 82 };
    case 'citadel':
      return { height: 2.3, width: 1.35, priority: 80 };
    case 'opera_house':
      return { height: 1.85, width: 1.35, priority: 76 };
    case 'grand_central':
    case 'grand_central_hall':
      return { height: 2.0, width: 1.4, priority: 76 };
    case 'stadium':
    case 'arena':
      return { height: 1.75, width: 1.5, priority: 74 };
    case 'control_tower':
      return { height: 2.1, width: 0.92, priority: 74 };
    case 'botanical_dome':
      return { height: 1.75, width: 1.3, priority: 72 };
    case 'stock_exchange':
      return { height: 2.05, width: 1.2, priority: 72 };

    // Urban skyscrapers & high-rise towers
    case 'office_tower':
      return {
        height: 1.5 + level * 0.46 + (density - 1) * 0.34,
        width: 1.12,
        priority: 66 + level * 4 + density * 3,
      };
    case 'grand_hotel':
      return { height: 2.1 + level * 0.28, width: 1.22, priority: 72 + level * 2 };
    case 'neon_casino':
      return { height: 2.0 + level * 0.24, width: 1.25, priority: 70 + level * 2 };
    case 'apartment':
      if (density < 2 && level < 2) return null;
      return {
        height: 1.3 + level * 0.34 + (density - 1) * 0.3,
        width: 1.02,
        priority: 52 + level * 4 + density * 4,
      };
    case 'karaoke_tower':
    case 'loft_apartments':
      if (density < 3 && level < 2) return null;
      return { height: 1.45 + level * 0.24, width: 0.98, priority: 50 + level * 3 };
    default:
      return null;
  }
}

/**
 * Deterministically selects tall skyscrapers, mega-wonders, and landmarks that cast golden-hour sunbeams.
 * Uses zero `Math.random()`: ranks by architectural prominence/height and deterministic tile hash, then
 * applies a two-pass spatial spread so dense skylines stay airy while small/sparse maps still fill up to `maxCasters`.
 */
export function collectSunbeamCasters(
  tiles: readonly (readonly Tile[])[] | undefined | null,
  maxCasters = MAX_SUNBEAMS_HIGH
): SunbeamCaster[] {
  const limit = Math.max(0, Math.floor(Number.isFinite(maxCasters) ? maxCasters : 0));
  if (!tiles || tiles.length === 0 || limit === 0) return [];

  const rows = tiles.length;
  const candidates: SunbeamCaster[] = [];

  for (let ty = 0; ty < rows; ty++) {
    const row = tiles[ty];
    if (!row) continue;
    const cols = row.length;
    for (let tx = 0; tx < cols; tx++) {
      const t = row[tx];
      if (!t || t.structure === 'none' || t.structure === 'ruins') continue;
      if (typeof t.buildProgress === 'number' && t.buildProgress < 100) continue;
      if (!isMultiTilePrimary(t)) continue;

      const spec = classifySunbeamStructure(t);
      if (!spec) continue;

      const dims = getMultiTileSize(t);
      const w = Math.max(1, dims.w);
      const h = Math.max(1, dims.h);
      const x = Math.max(0, Math.min(cols, tx + w * 0.5));
      const z = Math.max(0, Math.min(rows, ty + h * 0.5));
      const baseY = tileBaseY(t);
      const seed = hash01(tx, ty, 731);

      candidates.push({
        tx,
        ty,
        x,
        z,
        baseY: Number.isFinite(baseY) ? baseY : 0,
        height: spec.height,
        width: spec.width * (0.9 + 0.12 * Math.min(w, h)),
        priority: spec.priority,
        seed,
        structure: t.structure,
      });
    }
  }

  if (candidates.length === 0) return [];

  candidates.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    if (b.height !== a.height) return b.height - a.height;
    if (b.seed !== a.seed) return b.seed - a.seed;
    if (a.ty !== b.ty) return a.ty - b.ty;
    return a.tx - b.tx;
  });

  if (candidates.length <= limit) return candidates;

  const selected: SunbeamCaster[] = [];
  const picked = new Uint8Array(candidates.length);
  const minDistSq = MIN_CASTER_SPACING * MIN_CASTER_SPACING;

  // Pass 1: spatially well-spaced architectural showcase across the skyline.
  for (let i = 0; i < candidates.length && selected.length < limit; i++) {
    const c = candidates[i];
    let tooClose = false;
    for (let j = 0; j < selected.length; j++) {
      const s = selected[j];
      const dx = c.x - s.x;
      const dz = c.z - s.z;
      if (dx * dx + dz * dz < minDistSq) {
        tooClose = true;
        break;
      }
    }
    if (!tooClose) {
      selected.push(c);
      picked[i] = 1;
    }
  }

  // Pass 2: if fewer than `limit` passed spacing (e.g. compact downtown), fill remaining slots deterministically.
  for (let i = 0; i < candidates.length && selected.length < limit; i++) {
    if (picked[i] === 0) selected.push(candidates[i]);
  }

  return selected;
}

/**
 * Builds the reusable 3-fin star prism shaft geometry (6 triangles total).
 * Local `+Y` runs `[0..1]` along the light ray (flaring gently from `0.55` at the crown to `1.15` downstream).
 * Horizontal fin normals lie purely in XZ, so uniform XZ scale preserves exact unit normal direction.
 */
function createSunbeamGeometry(): THREE.BufferGeometry {
  const finCount = 3;
  const positions = new Float32Array(finCount * 4 * 3);
  const normals = new Float32Array(finCount * 4 * 3);
  const uvs = new Float32Array(finCount * 4 * 2);
  const indices = new Uint16Array(finCount * 6);

  const halfNear = 0.275;
  const halfFar = 0.575;

  let vp = 0;
  let vn = 0;
  let vu = 0;
  let ii = 0;

  for (let f = 0; f < finCount; f++) {
    const ang = (f * Math.PI) / finCount;
    const tx = Math.cos(ang);
    const tz = Math.sin(ang);
    const nx = -tz;
    const nz = tx;
    const baseV = f * 4;

    // 4 vertices: bottom-left (v=0,u=-1), bottom-right (v=0,u=+1), top-right (v=1,u=+1), top-left (v=1,u=-1)
    const verts: Array<[number, number, number, number, number]> = [
      [-tx * halfNear, 0, -tz * halfNear, -1, 0],
      [tx * halfNear, 0, tz * halfNear, 1, 0],
      [tx * halfFar, 1, tz * halfFar, 1, 1],
      [-tx * halfFar, 1, -tz * halfFar, -1, 1],
    ];
    for (const [px, py, pz, u, v] of verts) {
      positions[vp++] = px;
      positions[vp++] = py;
      positions[vp++] = pz;
      normals[vn++] = nx;
      normals[vn++] = 0;
      normals[vn++] = nz;
      uvs[vu++] = u;
      uvs[vu++] = v;
    }

    indices[ii++] = baseV;
    indices[ii++] = baseV + 1;
    indices[ii++] = baseV + 2;
    indices[ii++] = baseV;
    indices[ii++] = baseV + 2;
    indices[ii++] = baseV + 3;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeBoundingSphere();
  return geo;
}

const SUNBEAM_VERT = /* glsl */ `
attribute float aSeed;
attribute float aWeight;
varying vec2 vUv;
varying vec3 vViewNormal;
varying float vSeed;
varying float vWeight;

void main() {
  vUv = uv;
  vSeed = aSeed;
  vWeight = aWeight;
  vec3 worldN = mat3(instanceMatrix) * normal;
  vViewNormal = normalize(normalMatrix * worldN);
  vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SUNBEAM_FRAG = /* glsl */ `
uniform float uTime;
uniform float uStrength;
uniform vec3 uColor;
uniform float uDim;
varying vec2 vUv;
varying vec3 vViewNormal;
varying float vSeed;
varying float vWeight;

void main() {
  float v = clamp(vUv.y, 0.0, 1.0);
  float u = abs(vUv.x);

  // Soft volumetric cross-section and smooth entry/exit fade (zero hard quad edges).
  float crossProfile = pow(max(0.0, 1.0 - u), 2.15);
  float alongFade = smoothstep(0.0, 0.18, v) * pow(max(0.0, 1.0 - v), 1.65);

  // Orthographic camera view ray is always +Z in view space; graze-out edge-on fins seamlessly.
  float facing = abs(normalize(vViewNormal).z);
  float edgeFade = smoothstep(0.14, 0.62, facing);

  // Subtle fine atmospheric striations and gentle sunlit dust drift.
  float rays = 0.80 + 0.20 * sin(vUv.x * 8.5 + vSeed * 21.3);
  float drift = 0.90 + 0.10 * sin(uTime * 0.55 + v * 4.2 + vSeed * 13.7);

  float alpha = uStrength * vWeight * crossProfile * alongFade * edgeFade * rays * drift * mix(1.0, 0.25, uDim);
  if (alpha < 0.001) discard;

  // Slightly warmer near the building crown, softer pale gold downstream.
  vec3 tint = mix(uColor * 1.12, uColor * 0.88 + vec3(0.06, 0.04, 0.01), v);
  gl_FragColor = vec4(tint * alpha, 1.0);
}
`;

export class Sunbeams3D {
  public readonly mesh: THREE.InstancedMesh;
  private readonly mat: THREE.ShaderMaterial;
  private readonly seedArr = new Float32Array(MAX_SUNBEAMS_HIGH);
  private readonly seedAttr: THREE.InstancedBufferAttribute;
  private readonly weightArr = new Float32Array(MAX_SUNBEAMS_HIGH);
  private readonly weightAttr: THREE.InstancedBufferAttribute;

  private cachedCasters: SunbeamCaster[] = [];
  private lastTilesRef: unknown = null;
  private lastMapVersion = -1;
  private lastQuality: Quality3D = 'high';
  private lastSunX = NaN;
  private lastSunY = NaN;
  private lastSunZ = NaN;
  private lastTargetX = NaN;
  private lastTargetZ = NaN;
  private lastCullR = NaN;
  private builtCount = 0;
  private instancesDirty = true;

  private readonly _rayDir = new THREE.Vector3();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _twistQuat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat4 = new THREE.Matrix4();
  private readonly _tint = new THREE.Color();

  constructor(scene: THREE.Scene) {
    const geo = createSunbeamGeometry();
    this.seedAttr = new THREE.InstancedBufferAttribute(this.seedArr, 1);
    this.seedAttr.setUsage(THREE.DynamicDrawUsage);
    this.weightAttr = new THREE.InstancedBufferAttribute(this.weightArr, 1);
    this.weightAttr.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('aSeed', this.seedAttr);
    geo.setAttribute('aWeight', this.weightAttr);

    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uStrength: { value: 0 },
        uColor: { value: DUSK_BEAM_COLOR.clone() },
        uDim: getDimUniform(),
      },
      vertexShader: SUNBEAM_VERT,
      fragmentShader: SUNBEAM_FRAG,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });

    this.mesh = new THREE.InstancedMesh(geo, this.mat, MAX_SUNBEAMS_HIGH);
    this.mesh.name = 'golden-hour-sunbeams-3d';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(this.mesh);
  }

  public getMaxInstances(quality: Quality3D): number {
    if (quality === 'low') return 0;
    return quality === 'medium' ? MAX_SUNBEAMS_MEDIUM : MAX_SUNBEAMS_HIGH;
  }

  public getTriangleCount(): number {
    return this.mesh.visible && this.mesh.count > 0 ? this.mesh.count * TRIS_PER_SUNBEAM : 0;
  }

  public getDrawCallCount(): number {
    return this.mesh.visible && this.mesh.count > 0 ? 1 : 0;
  }

  public setQuality(quality: Quality3D): void {
    if (quality !== this.lastQuality) {
      this.lastQuality = quality;
      this.instancesDirty = true;
      this.builtCount = 0;
    }
    if (quality === 'low') {
      this.mesh.count = 0;
      this.mesh.visible = false;
    }
  }

  public update(frame: SunbeamsFrame): void {
    const quality = frame.quality;
    if (quality !== this.lastQuality) {
      this.lastQuality = quality;
      this.instancesDirty = true;
    }

    const cap = this.getMaxInstances(quality);
    if (cap === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }

    const golden = computeGoldenHourFactor(frame.dayTime, frame.rainIntensity);
    if (golden <= 0.004) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }

    const mapVer = frame.mapVersion ?? 0;
    if (frame.tiles !== this.lastTilesRef || mapVer !== this.lastMapVersion) {
      this.lastTilesRef = frame.tiles ?? null;
      this.lastMapVersion = mapVer;
      this.cachedCasters = collectSunbeamCasters(frame.tiles, MAX_CACHED_SUNBEAM_CASTERS);
      this.instancesDirty = true;
    }

    if (this.cachedCasters.length === 0) {
      this.mesh.count = 0;
      this.mesh.visible = false;
      return;
    }

    const sunDir = frame.sunDirection;
    const sx = Number.isFinite(sunDir.x) ? sunDir.x : -0.7;
    const sy = Number.isFinite(sunDir.y) ? Math.max(0.18, sunDir.y) : 0.35;
    const sz = Number.isFinite(sunDir.z) ? sunDir.z : -0.6;
    const tx = frame.target && Number.isFinite(frame.target.x) ? frame.target.x : NaN;
    const tz = frame.target && Number.isFinite(frame.target.z) ? frame.target.z : NaN;
    const cullR = Number.isFinite(frame.cullRadius) && (frame.cullRadius ?? 0) > 0 ? frame.cullRadius! : Infinity;

    const sunChanged =
      Math.abs(sx - this.lastSunX) > 0.002 ||
      Math.abs(sy - this.lastSunY) > 0.002 ||
      Math.abs(sz - this.lastSunZ) > 0.002;
    const viewChanged =
      (Number.isFinite(tx) &&
        (!Number.isFinite(this.lastTargetX) ||
          Math.abs(tx - this.lastTargetX) > 2.5 ||
          Math.abs(tz - this.lastTargetZ) > 2.5)) ||
      Math.abs(cullR - this.lastCullR) > 4.0;

    if (this.instancesDirty || sunChanged || viewChanged) {
      this.lastSunX = sx;
      this.lastSunY = sy;
      this.lastSunZ = sz;
      this.lastTargetX = tx;
      this.lastTargetZ = tz;
      this.lastCullR = cullR;
      this.instancesDirty = false;

      // Light ray travels away from the sun (-sunDir), angling softly down from each tower crown.
      this._rayDir.set(-sx, -sy, -sz).normalize();
      const horizLen = Math.hypot(sx, sz) || 1;
      const shx = sx / horizLen;
      const shz = sz / horizLen;
      const cullRSq = Number.isFinite(cullR) ? cullR * cullR : Infinity;
      const hasTarget = Number.isFinite(tx) && Number.isFinite(tz) && Number.isFinite(cullRSq);

      let count = 0;
      for (let i = 0; i < this.cachedCasters.length && count < cap; i++) {
        const c = this.cachedCasters[i];
        if (hasTarget) {
          const dx = c.x - tx;
          const dz = c.z - tz;
          if (dx * dx + dz * dz > cullRSq) continue;
        }

        // Start near the sunlit upper shoulder of the building and stream past it toward the street canopy.
        const beamLen = Math.min(9.5, Math.max(3.2, (c.height * 0.92) / Math.max(sy, 0.28)));
        const beamWidth = Math.min(2.1, Math.max(0.75, c.width * 0.88));

        this._pos.set(
          c.x + shx * (c.width * 0.14),
          c.baseY + c.height * 0.88,
          c.z + shz * (c.width * 0.14)
        );
        this._quat.setFromUnitVectors(UP_AXIS, this._rayDir);
        this._twistQuat.setFromAxisAngle(this._rayDir, c.seed * Math.PI);
        this._quat.premultiply(this._twistQuat);
        this._scale.set(beamWidth, beamLen, beamWidth);
        this._mat4.compose(this._pos, this._quat, this._scale);
        this.mesh.setMatrixAt(count, this._mat4);

        this.seedArr[count] = c.seed;
        // Wonders & tallest towers carry slightly richer shafts than mid-rise apartments.
        this.weightArr[count] = 0.72 + 0.38 * clamp01((c.priority - 50) / 50);
        count++;
      }

      this.builtCount = count;
      this.mesh.count = count;
      if (count > 0) {
        this.mesh.instanceMatrix.needsUpdate = true;
        this.seedAttr.needsUpdate = true;
        this.weightAttr.needsUpdate = true;
      }
    }

    const active = this.builtCount > 0;
    this.mesh.count = active ? this.builtCount : 0;
    this.mesh.visible = active;
    if (!active) return;

    const qualityOpacity = quality === 'medium' ? 0.088 : 0.128;
    this.mat.uniforms.uTime.value = Number.isFinite(frame.timeSec) ? frame.timeSec : 0;
    this.mat.uniforms.uStrength.value = golden * qualityOpacity;
    computeGoldenHourTint(frame.dayTime, this._tint);
    (this.mat.uniforms.uColor.value as THREE.Color).copy(this._tint);
  }

  public dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mat.dispose();
    this.mesh.dispose();
    this.cachedCasters = [];
    this.builtCount = 0;
    this.lastTilesRef = null;
  }
}
