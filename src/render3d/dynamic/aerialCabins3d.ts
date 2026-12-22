/**
 * 3D Aerial Transit Cabins (`src/render3d/dynamic/aerialCabins3d.ts`):
 * Zero-idle-cost InstancedMesh pools sharing getDynamicVehicleMaterial / getDynamicDepthMaterial:
 * - `gondola`: multi-cabin panoramic suspended gondolas riding the dual parabolic catenary loop
 * - `cable_car`: twin large counterbalanced alpine aerial tramway cabins
 * - `funicular`: twin stepped-floor inclined cog cars passing at midpoint turnout
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { sampleAerialCatenary } from '../../sim/aerialTransit.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { WATER_Y, groundHeightAt } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { computeAirShadow } from './contactShadows.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import type { DynamicEmitter } from './types.ts';

const CAPS = {
  gondola: 96,
  cableCar: 32,
  funicular: 32,
} as const;

const CABIN_RED = rgb('#d93829');
const CABIN_GOLD = rgb('#eab308');
const CABIN_SILVER = rgb('#e2e8f0');
const CABIN_GLASS = rgb('#7dd3fc');
const CABIN_GLOW = rgb('#fef08a');
const HANGER_STEEL = rgb('#334155');
const FUNICULAR_BLUE = rgb('#0284c7');

interface CabinPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  cap: number;
  count: number;
}

function buildGondolaCabinGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Grip hanger arm reaching down from cable at y = 0 (bottom-Y coordinates)
  b.box(0, -0.051, 0, 0.014, 0.052, 0.018, HANGER_STEEL);
  b.box(0, -0.060, 0, 0.068, 0.012, 0.095, CABIN_SILVER);
  // Panoramic glass window pod + proud warm interior night glow + red lower body skirt
  b.box(0, -0.104, 0, 0.072, 0.044, 0.092, CABIN_GLASS);
  b.box(0, -0.096, 0, 0.074, 0.028, 0.094, CABIN_GLOW, { e: 1.5 });
  b.box(0, -0.134, 0, 0.076, 0.032, 0.098, CABIN_RED);
  return b.toGeometry();
}

function buildCableCarGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Dual-bogie carriage clamp & steel hanger struts from cable at y = 0
  b.box(0, -0.021, 0, 0.024, 0.022, 0.14, HANGER_STEEL);
  b.box(0, -0.079, 0, 0.018, 0.068, 0.028, HANGER_STEEL);
  // Wide alpine aerial tramway cabin
  b.box(0, -0.091, 0, 0.105, 0.014, 0.17, CABIN_GOLD);
  b.box(0, -0.145, 0, 0.108, 0.054, 0.165, CABIN_GLASS);
  b.box(0, -0.135, 0, 0.110, 0.034, 0.167, CABIN_GLOW, { e: 1.5 });
  b.box(0, -0.175, 0, 0.112, 0.034, 0.174, CABIN_RED);
  return b.toGeometry();
}

function buildFunicularCarGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Inclined chassis frame + cog bogie riding above rail
  b.box(0, 0.004, 0, 0.092, 0.024, 0.24, HANGER_STEEL);
  // Cobalt & white alpine funicular body + panoramic windows
  b.box(0, 0.026, 0, 0.098, 0.036, 0.22, FUNICULAR_BLUE);
  b.box(0, 0.057, 0, 0.092, 0.034, 0.20, CABIN_GLASS);
  b.box(0, 0.063, 0, 0.094, 0.022, 0.202, CABIN_GLOW, { e: 1.5 });
  b.box(0, 0.088, 0, 0.096, 0.014, 0.21, CABIN_SILVER);
  return b.toGeometry();
}

function makePool(root: THREE.Group, name: string, geo: THREE.BufferGeometry, cap: number): CabinPool {
  const mesh = new THREE.InstancedMesh(geo, getDynamicVehicleMaterial(), cap);
  mesh.name = `dynamic-${name}`;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = getDynamicDepthMaterial();
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  root.add(mesh);
  return { geo, mesh, cap, count: 0 };
}

export class AerialCabins3D {
  public readonly group = new THREE.Group();
  private readonly gondolaPool: CabinPool;
  private readonly cableCarPool: CabinPool;
  private readonly funicularPool: CabinPool;
  private readonly allPools: CabinPool[];
  private disposed = false;

  private readonly _pos = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'aerialCabins3d';
    parent.add(this.group);
    this.gondolaPool = makePool(this.group, 'aerial-gondola', buildGondolaCabinGeo(), CAPS.gondola);
    this.cableCarPool = makePool(this.group, 'aerial-cable-car', buildCableCarGeo(), CAPS.cableCar);
    this.funicularPool = makePool(this.group, 'aerial-funicular', buildFunicularCarGeo(), CAPS.funicular);
    this.allPools = [this.gondolaPool, this.cableCarPool, this.funicularPool];
  }

  public invalidate(): void {
    // Re-reads live state.aerialLines every frame
  }

  public update(state: WorldState, timeSec: number, targetX: number, targetZ: number, cullR: number, emitter?: DynamicEmitter): void {
    if (this.disposed) return;
    this.gondolaPool.count = 0;
    this.cableCarPool.count = 0;
    this.funicularPool.count = 0;

    const lines = state.aerialLines;
    if (!lines || lines.length === 0 || cullR <= 0) {
      for (const p of this.allPools) {
        p.mesh.count = 0;
        p.mesh.visible = false;
      }
      return;
    }

    const tiles = state.tiles;
    const meshCache = getTerrainMeshCache();
    const sampler = (wx: number, wz: number): number => groundHeightAt(meshCache, tiles, wx, wz);
    const cull2 = (cullR + 18) * (cullR + 18);

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const tA = tiles[line.from.y]?.[line.from.x];
      const tB = tiles[line.to.y]?.[line.to.x];
      if (!tA || !tB || tA.buildProgress < 80 || tB.buildProgress < 80 || tA.powered === false || tB.powered === false) continue;

      const midX = (line.from.x + line.to.x) * 0.5 - targetX;
      const midZ = (line.from.y + line.to.y) * 0.5 - targetZ;
      if (midX * midX + midZ * midZ > cull2) continue;

      if (line.kind === 'gondola') {
        const span = Math.max(3, Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y));
        const perSide = Math.max(2, Math.min(6, Math.round(span / 4)));
        const cycle = (timeSec * 0.052 + li * 0.17) % 1;
        for (const side of [-1, 1] as const) {
          for (let ci = 0; ci < perSide; ci++) {
            if (this.gondolaPool.count >= this.gondolaPool.cap) break;
            const rawU = (ci / perSide + (side > 0 ? cycle : 1 - cycle)) % 1;
            const pt = sampleAerialCatenary(tiles, line, rawU, side * 0.14, sampler);
            const yaw = Math.atan2(pt.tx, pt.tz);
            this._pos.set(pt.x, pt.y, pt.z);
            // Suspended gondolas stay level by gravity (only yaw aligned with line chord)
            this._euler.set(0, yaw, 0, 'YXZ');
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale);
            this.gondolaPool.mesh.setMatrixAt(this.gondolaPool.count++, this._mat);
            const gy = Math.max(WATER_Y, sampler(pt.x, pt.z));
            const sh = computeAirShadow(pt.y - gy, 0.16, 0.20, 0.28);
            emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, 0, pt.tz, sh.w, sh.l, sh.alpha);
          }
        }
      } else if (line.kind === 'cable_car') {
        const ping = 0.5 - 0.44 * Math.cos(timeSec * 0.22 + li * 1.1);
        for (const side of [-1, 1] as const) {
          if (this.cableCarPool.count >= this.cableCarPool.cap) break;
          const s = side > 0 ? ping : 1 - ping;
          const pt = sampleAerialCatenary(tiles, line, s, side * 0.18, sampler);
          const yaw = Math.atan2(pt.tx, pt.tz);
          this._pos.set(pt.x, pt.y, pt.z);
          this._euler.set(0, yaw, 0, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._mat.compose(this._pos, this._quat, this._scale);
          this.cableCarPool.mesh.setMatrixAt(this.cableCarPool.count++, this._mat);
          const gy = Math.max(WATER_Y, sampler(pt.x, pt.z));
          const sh = computeAirShadow(pt.y - gy, 0.22, 0.34, 0.30);
          emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, 0, pt.tz, sh.w, sh.l, sh.alpha);
        }
      } else {
        // Funicular: counterbalanced twin cars pitching with hillside rack rail slope
        const ping = 0.5 - 0.44 * Math.cos(timeSec * 0.26 + li * 0.9);
        for (const side of [-1, 1] as const) {
          if (this.funicularPool.count >= this.funicularPool.cap) break;
          const s = side > 0 ? ping : 1 - ping;
          const pt = sampleAerialCatenary(tiles, line, s, side, sampler);
          const yaw = Math.atan2(pt.tx, pt.tz);
          const horiz = Math.hypot(pt.tx, pt.tz) || 1;
          const pitch = -Math.atan2(pt.ty, horiz);
          this._pos.set(pt.x, pt.y - 0.04, pt.z);
          this._euler.set(pitch, yaw, 0, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._mat.compose(this._pos, this._quat, this._scale);
          this.funicularPool.mesh.setMatrixAt(this.funicularPool.count++, this._mat);
          emitter?.emitContactShadow?.(pt.x, pt.y - 0.032, pt.z, pt.tx, pt.ty, pt.tz, 0.20, 0.38, 0.42);
        }
      }
    }

    for (const p of this.allPools) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) markUsedRange(p.mesh.instanceMatrix, p.count);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of this.allPools) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.group.removeFromParent();
    this.group.clear();
  }
}
