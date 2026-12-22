/**
 * 3D Streamlined High-Speed Bullet Trains (Shinkansen / TGV) for `mode === 'hsr'` lines:
 * Dedicated zero-idle-cost InstancedMesh pools (`hsrNose` & `hsrCoach`) gliding smoothly
 * along HSR viaducts at `cruise: 5.8` with glowing window bands & head/tail lights at night.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { getRoadDeckHeightAt } from '../roads/splines.ts';
import { RAIL_HEAD_Y, RAIL_TRACK_OFFSET } from '../roads/railGeom.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { planLineRoute } from './transitService.ts';
import type { DynamicEmitter } from './types.ts';

const CAPS = {
  nose: 40,
  coach: 80,
} as const;

const SHINKANSEN_WHITE = rgb('#f1f5f9');
const COBALT_STRIPE = rgb('#0284c7');
const BOGIE_DARK = rgb('#1e293b');
const CAB_GLASS = rgb('#0f172a');
const WIN_GLOW = rgb('#e0f2fe');
const HEADLIGHT = rgb('#fef9c3');

interface TrainPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  cap: number;
  count: number;
}

function buildHsrNoseGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Chassis bogie skirt (bottom-Y coordinates)
  b.box(0, 0.004, -0.02, 0.145, 0.036, 0.42, BOGIE_DARK);
  // Aerodynamic rear body + cobalt stripe
  b.box(0, 0.037, -0.05, 0.156, 0.062, 0.34, SHINKANSEN_WHITE);
  b.box(0, 0.050, -0.04, 0.160, 0.016, 0.34, COBALT_STRIPE);
  // Illuminated side passenger window band
  b.box(0, 0.068, -0.06, 0.159, 0.020, 0.24, WIN_GLOW, { e: 1.5 });
  // Tapered stepped aerodynamic Shinkansen duckbill nose (+Z forward)
  b.box(0, 0.035, 0.16, 0.132, 0.042, 0.12, SHINKANSEN_WHITE);
  b.box(0, 0.033, 0.24, 0.098, 0.026, 0.08, SHINKANSEN_WHITE);
  b.box(0, 0.071, 0.12, 0.112, 0.022, 0.09, CAB_GLASS);
  b.box(0, 0.036, 0.278, 0.075, 0.012, 0.012, HEADLIGHT, { e: 2.2 });
  return b.toGeometry();
}

function buildHsrCoachGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  b.box(0, 0.004, 0, 0.145, 0.036, 0.44, BOGIE_DARK);
  b.box(0, 0.036, 0, 0.156, 0.064, 0.45, SHINKANSEN_WHITE);
  b.box(0, 0.050, 0, 0.160, 0.016, 0.45, COBALT_STRIPE);
  b.box(0, 0.068, 0, 0.159, 0.020, 0.38, WIN_GLOW, { e: 1.5 });
  b.box(0, 0.099, 0, 0.12, 0.010, 0.40, SHINKANSEN_WHITE);
  return b.toGeometry();
}

function makePool(root: THREE.Group, name: string, geo: THREE.BufferGeometry, cap: number): TrainPool {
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

export class BulletTrains3D {
  public readonly group = new THREE.Group();
  private readonly nosePool: TrainPool;
  private readonly coachPool: TrainPool;
  private disposed = false;

  private readonly _pos = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'bulletTrains3d';
    parent.add(this.group);
    this.nosePool = makePool(this.group, 'hsr-nose', buildHsrNoseGeo(), CAPS.nose);
    this.coachPool = makePool(this.group, 'hsr-coach', buildHsrCoachGeo(), CAPS.coach);
  }

  public invalidate(): void {
    // Route planning uses live lines
  }

  public update(
    state: WorldState,
    timeSec: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter
  ): void {
    if (this.disposed) return;
    this.nosePool.count = 0;
    this.coachPool.count = 0;

    const hsrLines = state.transitLines.filter((l) => l.mode === 'hsr');
    if (hsrLines.length === 0 || cullR <= 0) {
      this.nosePool.mesh.count = 0;
      this.nosePool.mesh.visible = false;
      this.coachPool.mesh.count = 0;
      this.coachPool.mesh.visible = false;
      return;
    }

    const tiles = state.tiles;
    const meshCache = getTerrainMeshCache();
    const cull2 = (cullR + 12) * (cullR + 12);

    for (let li = 0; li < hsrLines.length; li++) {
      const line = hsrLines[li];
      const planned = planLineRoute(line, tiles);
      if (!planned || planned.pts.length < 2) continue;

      const pts = planned.pts;
      const totalPts = pts.length - 1;
      if (totalPts <= 0) continue;

      const trains = Math.max(1, Math.min(3, line.fleetSize ?? 1));
      const speedTilesPerSec = 3.1;
      const roundTripLen = Math.max(2, totalPts * 2);

      for (let ti = 0; ti < trains; ti++) {
        const headS = ((timeSec * speedTilesPerSec + ti * (roundTripLen / trains) + li * 3.1) % roundTripLen) / totalPts;
        const dir = headS <= 1 ? 1 : -1;
        const rawFrac = headS <= 1 ? headS : 2 - headS;
        const spanScale = totalPts >= 3.8 ? 1 : totalPts / 3.8;
        const minCenter = 1.88 * spanScale;
        const maxCenter = Math.max(minCenter, totalPts - minCenter);
        const basePos = minCenter + rawFrac * (maxCenter - minCenter);

        // 5-car Shinkansen consist: Lead nose, 3 coaches, Trailing reversed nose
        const baseOffsets = [0, -0.47, -0.94, -1.41, -1.88];
        for (let ci = 0; ci < baseOffsets.length; ci++) {
          const distTiles = basePos + dir * baseOffsets[ci] * spanScale;
          const clampedIdx = Math.max(0, Math.min(totalPts - 0.001, distTiles));
          const i0 = Math.floor(clampedIdx);
          const frac = clampedIdx - i0;
          const p0 = pts[i0];
          const p1 = pts[Math.min(totalPts, i0 + 1)];
          const wx = p0.x + 0.5 + (p1.x - p0.x) * frac;
          const wz = p0.y + 0.5 + (p1.y - p0.y) * frac;

          const dxC = wx - targetX;
          const dzC = wz - targetZ;
          if (dxC * dxC + dzC * dzC > cull2) continue;

          const tx = (p1.x - p0.x) * dir;
          const tz = (p1.y - p0.y) * dir;
          const len = Math.hypot(tx, tz) || 1;
          const dx = tx / len;
          const dz = tz / len;

          const rx = wx + -dz * RAIL_TRACK_OFFSET;
          const rz = wz + dx * RAIL_TRACK_OFFSET;
          const y = getRoadDeckHeightAt(meshCache, tiles, rx, rz, 'el_rail') + 0.008 + RAIL_HEAD_Y;
          const isNose = ci === 0 || ci === 4;
          const isTailNose = ci === 4;
          const pool = isNose ? this.nosePool : this.coachPool;
          if (pool.count >= pool.cap) continue;

          const yaw = Math.atan2(dx, dz) + (isTailNose ? Math.PI : 0);
          this._pos.set(rx, y, rz);
          this._euler.set(0, yaw, 0, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._mat.compose(this._pos, this._quat, this._scale);
          pool.mesh.setMatrixAt(pool.count++, this._mat);
          emitter.emitContactShadow?.(rx, y + 0.008, rz, dx, 0, dz, 0.22, 0.56, 0.45);

          if (ci === 0) {
            emitter.emitHeadlightPool?.(rx + dx * 0.28, y + 0.04, rz + dz * 0.28, dx, 0, dz, 0.28);
          }
        }
      }
    }

    for (const p of [this.nosePool, this.coachPool]) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) markUsedRange(p.mesh.instanceMatrix, p.count);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of [this.nosePool, this.coachPool]) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.group.removeFromParent();
    this.group.clear();
  }
}
