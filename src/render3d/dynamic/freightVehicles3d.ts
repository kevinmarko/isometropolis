/**
 * 3D Chain-Tagged Semi-Trailer Freight Trucks (zero-idle-cost InstancedMesh pools).
 * Distinct silhouettes per `SupplyChainId`:
 *  - `food`: Refrigerated white/emerald reefer trailer
 *  - `timber`: Heavy steel-stake flatbed hauling cut pine logs
 *  - `steel_auto`: Double-deck steel/auto carrier hauler
 *  - `clean_tech`: Aerodynamic cyan/white precision clean-tech semi
 */
import * as THREE from 'three';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import type { WorldState } from '../../sim/engine.ts';
import { MAP_SIZE, type SupplyChainId, type UnitAgent } from '../../types.ts';
import { ROAD_LIFT, tileBaseY } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import {
  type BridgeSpanInfo,
  getBridgeDeckHeightWithInfo,
  getBridgeSpanInfo,
  surfaceRoadYAt,
} from '../roads/splines.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import type { DynamicEmitter } from './types.ts';

export const FREIGHT_VEHICLE_CAPS: Record<SupplyChainId, number> = {
  food: 32,
  timber: 32,
  steel_auto: 32,
  clean_tech: 32,
};

const CAB_WHITE = rgb('#f1f5f9');
const CAB_SLATE = rgb('#334155');
const GLASS_CAB = rgb('#67e8f9');
const CHASSIS = rgb('#1f2937');
const WHEEL = rgb('#111827');

const FOOD_GREEN = rgb('#16a34a');
const TIMBER_CAB = rgb('#b45309');
const LOG_BROWN = rgb('#854d0e');
const LOG_END = rgb('#d9a066');
const STEEL_BLUE = rgb('#1d4ed8');
const STEEL_COIL = rgb('#cbd5e1');
const TECH_CYAN = rgb('#0891b2');
const TECH_GLOW = rgb('#a5f3fc');

export function buildFreightTruckGeometry(chain: SupplyChainId): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const cabCol =
    chain === 'timber'
      ? TIMBER_CAB
      : chain === 'steel_auto'
        ? STEEL_BLUE
        : chain === 'clean_tech'
          ? TECH_CYAN
          : FOOD_GREEN;

  // Tractor chassis + cab + windshield + wheels
  b.box(0, 0.018, -0.02, 0.072, 0.014, 0.27, CHASSIS);
  b.box(0, 0.044, 0.085, 0.068, 0.042, 0.064, cabCol);
  b.box(0, 0.052, 0.114, 0.058, 0.022, 0.012, GLASS_CAB);
  for (const wz of [0.092, -0.025, -0.11]) {
    b.box(0, 0.01, wz, 0.08, 0.02, 0.026, WHEEL);
  }

  // Chain-specific semi-trailer cargo body
  if (chain === 'food') {
    // Refrigerated box van + front chiller unit
    b.box(0, 0.052, -0.045, 0.074, 0.054, 0.175, CAB_WHITE);
    b.box(0, 0.052, -0.045, 0.076, 0.014, 0.165, FOOD_GREEN);
    b.box(0, 0.066, 0.044, 0.048, 0.022, 0.018, CAB_SLATE);
  } else if (chain === 'timber') {
    // Stake flatbed with stacked timber logs
    b.box(0, 0.028, -0.045, 0.072, 0.01, 0.175, CAB_SLATE);
    for (const sx of [-0.028, 0.028]) {
      for (const sz of [-0.11, -0.045, 0.02]) {
        b.box(sx, 0.048, sz, 0.008, 0.036, 0.008, CAB_SLATE);
      }
    }
    b.box(0, 0.042, -0.045, 0.052, 0.022, 0.165, LOG_BROWN);
    b.box(0, 0.058, -0.045, 0.038, 0.016, 0.165, LOG_END);
  } else if (chain === 'steel_auto') {
    // Open steel/auto rack carrier with steel coils & upper ramp deck
    b.box(0, 0.028, -0.045, 0.074, 0.012, 0.175, STEEL_BLUE);
    b.box(0, 0.064, -0.05, 0.068, 0.008, 0.155, CAB_SLATE);
    b.box(0, 0.046, -0.01, 0.046, 0.024, 0.052, STEEL_COIL);
    b.box(0, 0.08, -0.075, 0.048, 0.022, 0.055, rgb('#ef4444'));
  } else {
    // Aerodynamic Clean-Tech wafer & electronics semi
    b.box(0, 0.052, -0.045, 0.074, 0.052, 0.175, CAB_WHITE);
    b.box(0, 0.079, -0.038, 0.06, 0.008, 0.155, TECH_CYAN);
    b.box(0, 0.052, -0.045, 0.076, 0.012, 0.165, TECH_GLOW);
  }

  return b.toGeometry();
}

interface FreightPool {
  mesh: THREE.InstancedMesh;
  geo: THREE.BufferGeometry;
  cap: number;
  count: number;
}

interface Track {
  px: number;
  pz: number;
  hx: number;
  hz: number;
  lastStamp: number;
}

export class FreightVehicles3D {
  private readonly group = new THREE.Group();
  private readonly pools: Record<SupplyChainId, FreightPool>;
  private readonly allPools: FreightPool[];
  private readonly tracks = new Map<number, Track>();
  private readonly spans = new Map<number, BridgeSpanInfo>();
  private lastTilesRef: WorldState['tiles'] | null = null;
  private lastDirtyVersion = -1;
  private frameStamp = 0;
  private disposed = false;

  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1.15, 1.15, 1.15);
  private readonly _euler = new THREE.Euler();
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Object3D) {
    this.group.name = 'freight-vehicles-3d';
    parent.add(this.group);

    const mat = getDynamicVehicleMaterial();
    const depthMat = getDynamicDepthMaterial();

    const makePool = (name: string, geo: THREE.BufferGeometry, cap: number): FreightPool => {
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.customDepthMaterial = depthMat;
      mesh.name = name;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      return { mesh, geo, cap, count: 0 };
    };

    this.pools = {
      food: makePool('freight-food', buildFreightTruckGeometry('food'), FREIGHT_VEHICLE_CAPS.food),
      timber: makePool('freight-timber', buildFreightTruckGeometry('timber'), FREIGHT_VEHICLE_CAPS.timber),
      steel_auto: makePool('freight-steel-auto', buildFreightTruckGeometry('steel_auto'), FREIGHT_VEHICLE_CAPS.steel_auto),
      clean_tech: makePool('freight-clean-tech', buildFreightTruckGeometry('clean_tech'), FREIGHT_VEHICLE_CAPS.clean_tech),
    };
    this.allPools = Object.values(this.pools);
  }

  public invalidate(): void {
    this.tracks.clear();
    this.spans.clear();
    this.lastTilesRef = null;
    this.lastDirtyVersion = -1;
  }

  public update(
    state: WorldState,
    targetX: number,
    targetZ: number,
    cullR: number,
    mesh?: TerrainMeshCache,
    emitter?: DynamicEmitter
  ): void {
    if (this.disposed) return;

    for (const p of this.allPools) p.count = 0;

    if (cullR <= 0) {
      for (const p of this.allPools) {
        p.mesh.count = 0;
        p.mesh.visible = false;
      }
      return;
    }

    if (this.lastTilesRef !== state.tiles || this.lastDirtyVersion !== state.renderDirtyVersion) {
      this.spans.clear();
      this.lastTilesRef = state.tiles;
      this.lastDirtyVersion = state.renderDirtyVersion;
    }

    const stamp = ++this.frameStamp;
    const cull2 = cullR * cullR;
    const tiles = state.tiles;
    const units = state.units;

    for (let i = 0; i < units.length; i++) {
      const u: UnitAgent = units[i];
      if (u.hp <= 0 || u.role !== 'freight_truck') continue;
      const dxC = u.x - targetX;
      const dzC = u.y - targetZ;
      if (dxC * dxC + dzC * dzC > cull2) continue;

      let tr = this.tracks.get(u.id);
      if (!tr) {
        const hx0 = u.tx - u.x;
        const hz0 = u.ty - u.y;
        const hl = Math.hypot(hx0, hz0) || 1;
        tr = { px: u.x, pz: u.y, hx: hx0 / hl, hz: hz0 / hl, lastStamp: stamp };
        this.tracks.set(u.id, tr);
      } else {
        tr.lastStamp = stamp;
        const mx = u.x - tr.px;
        const mz = u.y - tr.pz;
        const md = Math.hypot(mx, mz);
        if (md > 0.002) {
          const blend = 0.3;
          tr.hx = tr.hx * (1 - blend) + (mx / md) * blend;
          tr.hz = tr.hz * (1 - blend) + (mz / md) * blend;
          const hl = Math.hypot(tr.hx, tr.hz) || 1;
          tr.hx /= hl;
          tr.hz /= hl;
        }
        tr.px = u.x;
        tr.pz = u.y;
      }

      const chain: SupplyChainId = u.cargoChain ?? 'food';
      const pool = this.pools[chain];
      if (pool.count >= pool.cap) continue;

      const tx = Math.floor(u.x);
      const ty = Math.floor(u.y);
      const curTile = tiles[ty]?.[tx];
      let surfaceY = ROAD_LIFT;
      if (mesh && curTile) {
        if (curTile.structure === 'bridge' || curTile.structure === 'drawbridge') {
          const spanKey = ty * MAP_SIZE + tx;
          let info = this.spans.get(spanKey);
          if (!info) {
            info = getBridgeSpanInfo(tiles, tx, ty);
            this.spans.set(spanKey, info);
          }
          surfaceY = getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, u.x - tx, u.y - ty, info) + 0.008;
        } else {
          surfaceY = surfaceRoadYAt(mesh, tiles, u.x, u.y);
        }
      } else if (curTile) {
        surfaceY = tileBaseY(curTile) + ROAD_LIFT + (curTile.structure === 'bridge' || curTile.structure === 'drawbridge' ? 0.015 : 0);
      }
      const yaw = Math.atan2(tr.hx, tr.hz);
      this._pos.set(u.x, surfaceY, u.y);
      this._euler.set(0, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(pool.count++, this._mat);
      emitter?.emitContactShadow?.(u.x, surfaceY + 0.009, u.y, tr.hx, 0, tr.hz, 0.21, 0.44, 0.45);
    }

    if (stamp % 120 === 0 || this.tracks.size > 96) {
      for (const [id, tr] of this.tracks) {
        if (tr.lastStamp !== stamp) this.tracks.delete(id);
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
    this.tracks.clear();
    this.spans.clear();
    this.group.removeFromParent();
    this.group.clear();
  }
}
