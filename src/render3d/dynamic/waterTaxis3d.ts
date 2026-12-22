/**
 * 3D Water Taxis & Venetian Gondolas (zero-idle-cost InstancedMesh pools, sharing getDynamicVehicleMaterial).
 *  - `gondola`: Venetian black-lacquered curved hull, silver ferro prow, crimson velvet seats, gondolier & bow lantern
 *  - `water_bus`: Amsterdam glass-top panoramic canal cruiser with illuminated cabin & navigation lights
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { isWaterTaxiNavigable } from '../../sim/canalsAndFlood.ts';
import type { UnitAgent } from '../../types.ts';
import { WATER_Y, tileBaseY } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import type { DynamicEmitter } from './types.ts';

export const WATER_TAXI_CAPS = {
  gondola: 48,
  waterBus: 48,
} as const;

const HULL_BLACK = rgb('#1f2329');
const CRIMSON = rgb('#b91c1c');
const GOLD_TRIM = rgb('#eab308');
const FERRO = rgb('#d1d5db');
const OAR_WOOD = rgb('#926239');
const BOW_LANTERN = rgb('#fde047');

const BUS_HULL = rgb('#1e3a5f');
const BUS_WHITE = rgb('#f1f5f9');
const BUS_GLASS = rgb('#7dd3fc');
const BUS_CABIN_GLOW = rgb('#fef08a');
const NAV_GREEN = rgb('#22c55e');
const NAV_RED = rgb('#ef4444');

export function buildGondolaGeometry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Sleek tapered Venetian gondola hull (bottom-Y coordinates)
  b.box(0, 0, 0, 0.072, 0.028, 0.34, HULL_BLACK);
  b.box(0, 0.01, 0.19, 0.042, 0.032, 0.09, HULL_BLACK);
  b.box(0, 0.01, -0.19, 0.042, 0.032, 0.09, HULL_BLACK);
  // Upturned bow ferro & stern ornament
  b.box(0, 0.023, 0.232, 0.014, 0.046, 0.026, FERRO);
  b.box(0, 0.026, -0.228, 0.02, 0.028, 0.02, GOLD_TRIM);
  // Velvet midship seating + gold trim
  b.box(0, 0.022, -0.02, 0.056, 0.024, 0.12, CRIMSON);
  b.box(0, 0.035, -0.05, 0.058, 0.014, 0.03, GOLD_TRIM);
  // Gondolier standing astern with oar
  b.box(0, 0.034, -0.13, 0.022, 0.048, 0.02, BUS_WHITE);
  b.box(0, 0.086, -0.13, 0.028, 0.008, 0.028, OAR_WOOD);
  b.box(0.032, 0.032, -0.07, 0.008, 0.008, 0.18, OAR_WOOD);
  // Warm bow lantern (night glow band 1.8)
  b.box(0, 0.045, 0.205, 0.016, 0.018, 0.016, BOW_LANTERN, { e: 1.8 });
  return b.toGeometry();
}

export function buildWaterBusGeometry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Amsterdam glass-top canal cruiser hull & superstructure (bottom-Y coordinates)
  b.box(0, -0.001, 0, 0.115, 0.034, 0.36, BUS_HULL);
  b.box(0, 0.032, 0.01, 0.118, 0.012, 0.35, BUS_WHITE);
  // Panoramic glazed passenger cabin with proud glowing night window band
  b.box(0, 0.035, -0.01, 0.098, 0.046, 0.24, BUS_GLASS);
  b.box(0, 0.051, -0.01, 0.100, 0.026, 0.21, BUS_CABIN_GLOW, { e: 1.5 });
  b.box(0, 0.081, -0.01, 0.096, 0.01, 0.24, BUS_WHITE);
  // Wheelhouse & navigation lights
  b.box(0, 0.036, 0.135, 0.086, 0.036, 0.05, BUS_WHITE);
  b.box(0.052, 0.041, 0.145, 0.01, 0.01, 0.012, NAV_GREEN, { e: 1.8 });
  b.box(-0.052, 0.041, 0.145, 0.01, 0.01, 0.012, NAV_RED, { e: 1.8 });
  b.box(0, 0.038, 0.184, 0.024, 0.012, 0.01, BOW_LANTERN, { e: 1.8 });
  return b.toGeometry();
}

interface TaxiPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  count: number;
  cap: number;
}

interface TaxiTrack {
  px: number;
  pz: number;
  hx: number;
  hz: number;
  speed: number;
  lastStamp: number;
}

export class WaterTaxis3D {
  private readonly group = new THREE.Group();
  private readonly gondolaPool: TaxiPool;
  private readonly waterBusPool: TaxiPool;
  private readonly allPools: TaxiPool[];
  private readonly tracks = new Map<number, TaxiTrack>();
  private frameStamp = 0;
  private disposed = false;
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler();
  private readonly _scale = new THREE.Vector3();
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Object3D) {
    this.group.name = 'water-taxis-3d';
    parent.add(this.group);

    const mat = getDynamicVehicleMaterial();
    const depthMat = getDynamicDepthMaterial();

    const makePool = (name: string, geo: THREE.BufferGeometry, cap: number): TaxiPool => {
      const mesh = new THREE.InstancedMesh(geo, mat, cap);
      mesh.name = name;
      mesh.count = 0;
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = false;
      mesh.customDepthMaterial = depthMat;
      this.group.add(mesh);
      return { geo, mesh, count: 0, cap };
    };

    this.gondolaPool = makePool('water-taxi-gondolas', buildGondolaGeometry(), WATER_TAXI_CAPS.gondola);
    this.waterBusPool = makePool('water-taxi-buses', buildWaterBusGeometry(), WATER_TAXI_CAPS.waterBus);
    this.allPools = [this.gondolaPool, this.waterBusPool];
  }

  public invalidate(): void {
    this.tracks.clear();
  }

  private usesGondolaLook(state: WorldState, u: UnitAgent): boolean {
    const t = state.tiles[Math.floor(u.y)]?.[Math.floor(u.x)];
    if (t?.canalStyle === 'venetian') return true;
    if (t?.canalStyle === 'dutch' || t?.canalStyle === 'modern') return false;
    const dist = t?.districtId != null ? state.districts?.find((d) => d.id === t.districtId) : undefined;
    if (dist?.archTheme === 'venetian_waterfront') return true;
    if (dist?.archTheme === 'dutch_canal') return false;
    return u.era <= 2;
  }

  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    if (this.disposed) return;

    this.gondolaPool.count = 0;
    this.waterBusPool.count = 0;

    if (cullR <= 0) {
      for (const p of this.allPools) {
        p.mesh.count = 0;
        p.mesh.visible = false;
      }
      return;
    }

    const stamp = ++this.frameStamp;
    const cull2 = cullR * cullR;
    const stepDt = dt > 0 && Number.isFinite(dt) ? Math.min(dt, 0.2) : 0;
    const tiles = state.tiles;
    const units = state.units;

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      if (u.hp <= 0 || u.role !== 'water_taxi') continue;
      const dxC = u.x - targetX;
      const dzC = u.y - targetZ;
      if (dxC * dxC + dzC * dzC > cull2) continue;

      let tr = this.tracks.get(u.id);
      if (!tr) {
        const hx0 = u.tx - u.x;
        const hz0 = u.ty - u.y;
        const hl = Math.hypot(hx0, hz0) || 1;
        tr = { px: u.x, pz: u.y, hx: hx0 / hl, hz: hz0 / hl, speed: 0, lastStamp: stamp };
        this.tracks.set(u.id, tr);
      } else {
        tr.lastStamp = stamp;
        const mx = u.x - tr.px;
        const mz = u.y - tr.pz;
        const md = Math.hypot(mx, mz);
        if (stepDt > 0) tr.speed = md / stepDt;
        if (md > 0.002) {
          const blend = 0.25;
          tr.hx = tr.hx * (1 - blend) + (mx / md) * blend;
          tr.hz = tr.hz * (1 - blend) + (mz / md) * blend;
          const hl = Math.hypot(tr.hx, tr.hz) || 1;
          tr.hx /= hl;
          tr.hz /= hl;
        } else {
          const tx = u.tx - u.x;
          const tz = u.ty - u.y;
          const td = Math.hypot(tx, tz);
          if (td > 0.05) {
            tr.hx = tx / td;
            tr.hz = tz / td;
          }
        }
        tr.px = u.x;
        tr.pz = u.y;
      }

      const tx = Math.floor(u.x);
      const ty = Math.floor(u.y);
      const curTile = tiles[ty]?.[tx];
      const waterY =
        curTile && curTile.elevation > 0 && isWaterTaxiNavigable(curTile)
          ? tileBaseY(curTile) + 0.016
          : WATER_Y;

      const bob = Math.sin(timeSec * 2.2 + u.id * 1.3) * 0.003;
      const yaw = Math.atan2(tr.hx, tr.hz);
      this._pos.set(u.x, waterY + bob, u.y);
      this._euler.set(0, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);

      const isGondola = this.usesGondolaLook(state, u);
      const pool = isGondola ? this.gondolaPool : this.waterBusPool;
      if (pool.count >= pool.cap) continue;

      const sc = isGondola ? 1.1 : 1.15;
      this._scale.set(sc, sc, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(pool.count++, this._mat);
      emitter.emitContactShadow?.(u.x, waterY + 0.006, u.y, tr.hx, 0, tr.hz, isGondola ? 0.16 : 0.24, isGondola ? 0.36 : 0.48, 0.32);

      if (tr.speed > 0.1 && curTile && isWaterTaxiNavigable(curTile)) {
        emitter.emitWake(u.x + tr.hx * 0.14, u.y + tr.hz * 0.14, tr.hx, tr.hz, 0.36, 0.18, 0.42, waterY);
      }
    }

    if (stamp % 120 === 0 || this.tracks.size > 64) {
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
    this.group.removeFromParent();
    this.group.clear();
  }
}
