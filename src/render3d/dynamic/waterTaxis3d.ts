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
import { nightLightLevel } from './vehicleLights.ts';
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
const BUS_GLASS = rgb('#1e3347');
const NAV_GREEN = rgb('#22c55e');
const NAV_RED = rgb('#ef4444');

export function buildGondolaGeometry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Sleek tapered Venetian gondola hull with sheer risers + stern standing deck
  b.box(0, 0, 0, 0.070, 0.026, 0.30, HULL_BLACK);
  b.taperedBox(0, 0.008, 0.175, 0.060, 0.09, 0.024, 0.07, 0.030, 0.02, HULL_BLACK);
  b.taperedBox(0, 0.008, -0.175, 0.060, 0.09, 0.024, 0.07, 0.030, -0.02, HULL_BLACK);
  b.box(0, 0.026, -0.132, 0.044, 0.008, 0.056, OAR_WOOD);
  // S-curve silver ferro prow with sestieri teeth & stern ornament
  b.taperedBox(0, 0.022, 0.228, 0.012, 0.022, 0.014, 0.030, 0.044, 0.006, FERRO);
  b.box(0, 0.052, 0.242, 0.012, 0.005, 0.022, FERRO);
  b.box(0, 0.042, 0.240, 0.012, 0.005, 0.018, FERRO);
  b.box(0, 0.026, -0.224, 0.018, 0.028, 0.02, GOLD_TRIM);
  // Velvet midship seating + bolsters + gold trim
  b.box(0, 0.022, -0.02, 0.056, 0.022, 0.115, CRIMSON);
  b.box(0, 0.034, -0.052, 0.058, 0.015, 0.028, GOLD_TRIM);
  // Wooden starboard forcola oarlock post
  b.box(-0.034, 0.026, -0.110, 0.007, 0.016, 0.009, OAR_WOOD);
  // Warm bow lantern (night glow band 1.8)
  b.box(0, 0.044, 0.202, 0.016, 0.018, 0.016, BOW_LANTERN, { e: 1.8 });
  return b.toGeometry();
}

/** Articulated gondolier + starboard-aft oar pivoted around the stern standing platform (0, 0, 0). */
export function buildGondolierGeometry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Dark trousers, Venetian striped shirt + crimson waist sash + straw boater hat with crimson ribbon
  b.box(0, 0.0, 0, 0.020, 0.022, 0.018, HULL_BLACK);
  b.box(0, 0.022, 0, 0.022, 0.024, 0.019, BUS_WHITE);
  b.box(0, 0.031, 0, 0.023, 0.005, 0.020, BUS_HULL);
  b.box(0, 0.020, 0, 0.023, 0.005, 0.020, CRIMSON);
  b.box(0, 0.047, 0, 0.018, 0.012, 0.018, rgb('#eab696'));
  b.box(0, 0.056, 0, 0.030, 0.006, 0.030, OAR_WOOD);
  b.box(0, 0.062, 0, 0.020, 0.006, 0.020, CRIMSON);
  // Reaching striped arms toward starboard oar (-X)
  b.box(-0.014, 0.032, 0.008, 0.018, 0.008, 0.010, BUS_WHITE);
  b.box(-0.018, 0.026, -0.006, 0.016, 0.008, 0.010, BUS_WHITE);
  // Diagonal stern rowing oar angling starboard-aft (-X, -Z) down into the water
  for (let s = 0; s < 4; s++) {
    const f = s / 3;
    b.box(-0.022 - f * 0.022, 0.024 - f * 0.052, 0.010 - f * 0.145, 0.007, 0.007, 0.042, OAR_WOOD);
  }
  b.box(-0.046, -0.032, -0.150, 0.014, 0.005, 0.046, OAR_WOOD);
  return b.toGeometry();
}

export function buildWaterBusGeometry(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Pointed Amsterdam glass-top canal cruiser hull & superstructure (bottom-Y coordinates)
  b.shipHull(0.36, 0.115, 0.0, 0.034, 0.72, 0.85, BUS_HULL, BUS_WHITE);
  b.box(0, 0.032, -0.02, 0.106, 0.006, 0.28, BUS_WHITE);
  // Panoramic dark smoked glazed passenger cabin (e = 0.95) with white roof mullions
  b.box(0, 0.036, -0.01, 0.096, 0.044, 0.23, BUS_GLASS, { e: 0.95 });
  b.box(0, 0.080, -0.01, 0.098, 0.009, 0.24, BUS_WHITE);
  for (const mz of [-0.09, -0.03, 0.03, 0.09]) {
    b.box(0, 0.038, mz, 0.099, 0.042, 0.006, BUS_WHITE);
  }
  // Forward wheelhouse + Port (+X) red & Starboard (-X) green navigation lights
  b.box(0, 0.036, 0.132, 0.082, 0.034, 0.048, BUS_WHITE);
  b.box(0, 0.048, 0.156, 0.070, 0.016, 0.008, BUS_GLASS, { e: 0.75 });
  b.box(0.052, 0.041, 0.140, 0.01, 0.01, 0.012, NAV_RED, { e: 1.8 });
  b.box(-0.052, 0.041, 0.140, 0.01, 0.01, 0.012, NAV_GREEN, { e: 1.8 });
  b.box(0, 0.038, 0.180, 0.022, 0.011, 0.01, BOW_LANTERN, { e: 1.8 });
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
  public readonly gondolaPool: TaxiPool;
  public readonly gondolierPool: TaxiPool;
  public readonly waterBusPool: TaxiPool;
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
    this.gondolierPool = makePool('water-taxi-gondoliers', buildGondolierGeometry(), WATER_TAXI_CAPS.gondola);
    this.waterBusPool = makePool('water-taxi-buses', buildWaterBusGeometry(), WATER_TAXI_CAPS.waterBus);
    this.allPools = [this.gondolaPool, this.gondolierPool, this.waterBusPool];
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
    emitter: DynamicEmitter,
    nightFactor = 0,
    seaRiseY = 0
  ): void {
    if (this.disposed) return;

    this.gondolaPool.count = 0;
    this.gondolierPool.count = 0;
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
    const dis = state.activeDisaster;
    const severeStorm =
      (dis?.kind === 'hurricane' || dis?.kind === 'blizzard' || dis?.kind === 'earthquake') && dis.stage === 'impact';
    const lightLevel = nightLightLevel(nightFactor);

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
        if (stepDt > 0) {
          const instSpd = md / stepDt;
          tr.speed = tr.speed * 0.78 + instSpd * 0.22;
        }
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
          : WATER_Y + seaRiseY;

      const bob = Math.sin(timeSec * 2.2 + u.id * 1.3) * 0.003;
      const yaw = Math.atan2(tr.hx, tr.hz);
      const isGondola = this.usesGondolaLook(state, u);
      if (isGondola && severeStorm) continue;
      const rowPhase = timeSec * (tr.speed > 0.05 ? 3.8 : 1.1) + u.id * 1.7;
      const hullPitch = isGondola ? Math.sin(rowPhase) * (tr.speed > 0.05 ? 0.04 : 0.01) : 0;
      this._pos.set(u.x, waterY + bob, u.y);
      this._euler.set(hullPitch, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);

      const pool = isGondola ? this.gondolaPool : this.waterBusPool;
      if (pool.count >= pool.cap) continue;

      const sc = isGondola ? 1.1 : 1.15;
      this._scale.set(sc, sc, sc);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(pool.count++, this._mat);

      if (isGondola && this.gondolierPool.count < this.gondolierPool.cap) {
        const sternDist = -0.132 * sc;
        const rowAmp = tr.speed > 0.05 ? 0.28 : 0.06;
        const rowPitch = Math.sin(rowPhase) * rowAmp;
        const rowYaw = Math.cos(rowPhase) * rowAmp * 0.45;
        this._pos.set(u.x + tr.hx * sternDist, waterY + bob + 0.034 * sc, u.y + tr.hz * sternDist);
        this._euler.set(rowPitch, yaw + rowYaw, 0, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._mat.compose(this._pos, this._quat, this._scale);
        this.gondolierPool.mesh.setMatrixAt(this.gondolierPool.count++, this._mat);
      }

      emitter.emitContactShadow?.(u.x, waterY + 0.006, u.y, tr.hx, 0, tr.hz, isGondola ? 0.16 : 0.24, isGondola ? 0.36 : 0.48, 0.32);

      if (lightLevel > 0.01) {
        const bowDist = (isGondola ? 0.205 : 0.18) * sc;
        const flicker = isGondola ? 0.9 + 0.1 * Math.sin(timeSec * 8.5 + u.id * 2.3) : 1.0;
        const kL = lightLevel * flicker;
        emitter.emitLight?.(
          u.x + tr.hx * bowDist,
          waterY + bob + 0.055 * sc,
          u.y + tr.hz * bowDist,
          1.45 * kL,
          1.08 * kL,
          0.42 * kL,
          isGondola ? 0.027 : 0.024
        );
        if (!isGondola) {
          // Starboard (-X) green at (-tr.hz, tr.hx); Port (+X) red at (+tr.hz, -tr.hx)
          const stX = -tr.hz;
          const stZ = tr.hx;
          emitter.emitLight?.(
            u.x + tr.hx * 0.14 + stX * 0.055,
            waterY + bob + 0.05,
            u.y + tr.hz * 0.14 + stZ * 0.055,
            0.25 * lightLevel,
            1.35 * lightLevel,
            0.45 * lightLevel,
            0.018
          );
          emitter.emitLight?.(
            u.x + tr.hx * 0.14 - stX * 0.055,
            waterY + bob + 0.05,
            u.y + tr.hz * 0.14 - stZ * 0.055,
            1.35 * lightLevel,
            0.22 * lightLevel,
            0.18 * lightLevel,
            0.018
          );
        }
      }

      if (tr.speed > 0.1 && curTile && isWaterTaxiNavigable(curTile)) {
        emitter.emitWake(u.x + tr.hx * 0.14, u.y + tr.hz * 0.14, tr.hx, tr.hz, 0.36, 0.18, 0.42, waterY);
        if (isGondola && Math.sin(rowPhase) < -0.35) {
          const stX = -tr.hz;
          const stZ = tr.hx;
          emitter.emitWake(
            u.x - tr.hx * 0.18 + stX * 0.06,
            u.y - tr.hz * 0.18 + stZ * 0.06,
            -tr.hx,
            -tr.hz,
            0.18,
            0.11,
            0.28,
            waterY
          );
        }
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
