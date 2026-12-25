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
import { type SupplyChainId, type Tile, type UnitAgent } from '../../types.ts';
import { ROAD_LIFT, tileBaseY } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { isDrawbridgeBlocked } from './drawbridgeState.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { getRightHandLaneOffset, sampleWorldHeight, type HeightSample } from './paths.ts';
import { nightLightLevel } from './vehicleLights.ts';
import type { DynamicEmitter } from './types.ts';

export const FREIGHT_VEHICLE_CAPS: Record<SupplyChainId, number> = {
  food: 32,
  timber: 32,
  steel_auto: 32,
  clean_tech: 32,
};

const CAB_WHITE = rgb('#f1f5f9');
const CAB_SLATE = rgb('#334155');
const GLASS_CAB = rgb('#243648');
const CHROME = rgb('#cbd5e1');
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
const HL_WHITE = rgb('#fef9c3');
const TL_RED = rgb('#ef4444');
const MARKER_AMBER = rgb('#f59e0b');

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

  // Flush tractor-trailer chassis (ends cleanly at z = -0.137 under trailer tail)
  b.box(0, 0.011, -0.012, 0.072, 0.014, 0.250, CHASSIS);
  // Tractor cab, smoked windshield & side windows, chrome front bumper & vertical exhaust stack
  b.box(0, 0.023, 0.085, 0.068, 0.042, 0.064, cabCol);
  b.box(0, 0.041, 0.114, 0.058, 0.020, 0.012, GLASS_CAB, { e: 0.42 });
  b.box(0, 0.042, 0.082, 0.070, 0.018, 0.034, GLASS_CAB, { e: 0.42 });
  b.box(0, 0.016, 0.120, 0.072, 0.010, 0.008, CHROME);
  b.box(-0.028, 0.030, 0.052, 0.007, 0.048, 0.007, CHROME);
  // Twin front headlights + cab-roof amber clearance lights + flush rear red taillights & DOT bumper
  b.box(-0.024, 0.029, 0.118, 0.012, 0.008, 0.005, HL_WHITE, { e: 2.2 });
  b.box(0.024, 0.029, 0.118, 0.012, 0.008, 0.005, HL_WHITE, { e: 2.2 });
  b.box(0, 0.066, 0.102, 0.038, 0.006, 0.007, MARKER_AMBER, { e: 1.7 });
  b.box(-0.024, 0.020, -0.136, 0.013, 0.008, 0.005, TL_RED, { e: 1.8 });
  b.box(0.024, 0.020, -0.136, 0.013, 0.008, 0.005, TL_RED, { e: 1.8 });
  b.box(0, 0.012, -0.136, 0.066, 0.006, 0.006, CHROME);
  // Circular 18-wheeler steer, drive & tandem rear tires + silver wheel hubs
  const rW = 0.012;
  for (const wz of [0.092, 0.032, -0.086, -0.116]) {
    b.wheelX(-0.036, rW, wz, rW, 0.011, WHEEL, 8);
    b.wheelX(0.036, rW, wz, rW, 0.011, WHEEL, 8);
    b.wheelX(-0.042, rW, wz, rW * 0.52, 0.002, CHROME, 6);
    b.wheelX(0.042, rW, wz, rW * 0.52, 0.002, CHROME, 6);
  }

  // Chain-specific semi-trailer cargo body
  if (chain === 'food') {
    b.box(0, 0.025, -0.045, 0.074, 0.054, 0.175, CAB_WHITE);
    b.box(0, 0.045, -0.045, 0.076, 0.014, 0.165, FOOD_GREEN);
    b.box(0, 0.055, 0.044, 0.048, 0.022, 0.018, CAB_SLATE);
  } else if (chain === 'timber') {
    b.box(0, 0.023, -0.045, 0.072, 0.01, 0.175, CAB_SLATE);
    for (const sx of [-0.028, 0.028]) {
      for (const sz of [-0.11, -0.045, 0.02]) {
        b.box(sx, 0.030, sz, 0.008, 0.038, 0.008, CAB_SLATE);
      }
    }
    // 5 staggered chamfered logs with lighter cut end-caps
    for (const [lx, ly] of [[-0.018, 0.033], [0.0, 0.033], [0.018, 0.033], [-0.009, 0.047], [0.009, 0.047]]) {
      b.box(lx, ly, -0.045, 0.016, 0.015, 0.164, LOG_BROWN);
      b.box(lx, ly + 0.002, -0.045, 0.011, 0.011, 0.168, LOG_END);
    }
  } else if (chain === 'steel_auto') {
    // Open carrier with 4 steel rack stanchion posts, steel coil & upper mini-sedan
    b.box(0, 0.022, -0.045, 0.074, 0.012, 0.175, STEEL_BLUE);
    for (const sx of [-0.031, 0.031]) {
      for (const sz of [-0.12, 0.03]) {
        b.box(sx, 0.028, sz, 0.007, 0.034, 0.007, STEEL_BLUE);
      }
    }
    b.box(0, 0.060, -0.05, 0.068, 0.008, 0.155, CAB_SLATE);
    b.box(0, 0.034, -0.01, 0.046, 0.024, 0.052, STEEL_COIL);
    b.box(0, 0.068, -0.075, 0.042, 0.014, 0.062, rgb('#ef4444'));
    b.taperedBox(0, 0.082, -0.077, 0.036, 0.036, 0.030, 0.024, 0.012, -0.002, GLASS_CAB);
  } else {
    // Aerodynamic Clean-Tech wafer semi with cab roof fairing & glowing cyan strip
    b.taperedBox(0, 0.065, 0.082, 0.066, 0.058, 0.062, 0.032, 0.016, -0.010, TECH_CYAN);
    b.box(0, 0.026, -0.045, 0.074, 0.052, 0.175, CAB_WHITE);
    b.box(0, 0.075, -0.038, 0.06, 0.008, 0.155, TECH_CYAN);
    b.box(0, 0.046, -0.045, 0.076, 0.012, 0.165, TECH_GLOW, { e: 1.45 });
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
  speed: number;
  lastStamp: number;
}

/** Where a truck's wheels are: on the road surface, so under viaducts and overpasses, and on bridge decks. */
export function sampleTruckHeight(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number, out: HeightSample): HeightSample {
  return sampleWorldHeight(mesh, tiles, x, z, 'surface', out, true);
}

export class FreightVehicles3D {
  private readonly group = new THREE.Group();
  private readonly pools: Record<SupplyChainId, FreightPool>;
  private readonly allPools: FreightPool[];
  private readonly tracks = new Map<number, Track>();
  private frameStamp = 0;
  private disposed = false;

  private readonly _heightSample: HeightSample = { y: 0, hidden: false };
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
      mesh.castShadow = true;
      mesh.receiveShadow = true;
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
  }

  public update(
    state: WorldState,
    targetX: number,
    targetZ: number,
    cullR: number,
    mesh?: TerrainMeshCache,
    emitter?: DynamicEmitter,
    nightFactor = 0,
    dt = 0.016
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

    const stamp = ++this.frameStamp;
    const stepDt = dt > 0 && Number.isFinite(dt) ? Math.min(0.1, dt) : 0.016;
    const lightLevel = nightLightLevel(nightFactor);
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
        tr = { px: u.x, pz: u.y, hx: hx0 / hl, hz: hz0 / hl, speed: 0.45, lastStamp: stamp };
        this.tracks.set(u.id, tr);
      } else {
        tr.lastStamp = stamp;
        const mx = u.x - tr.px;
        const mz = u.y - tr.pz;
        const md = Math.hypot(mx, mz);
        const instSpeed = md / stepDt;
        tr.speed = tr.speed * 0.72 + instSpeed * 0.28;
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

      let drawX = u.x;
      let drawZ = u.y;
      let tx = Math.floor(drawX);
      let ty = Math.floor(drawZ);
      let curTile = tiles[ty]?.[tx];
      if (!curTile) continue;
      let isSlowing = tr.speed < 0.25;
      if (isDrawbridgeBlocked(curTile, tx, ty)) {
        // Clamp truck to the approach road just short of the raised bridge rather than culling it invisible
        drawX = tx + 0.5 - tr.hx * 0.46;
        drawZ = ty + 0.5 - tr.hz * 0.46;
        tx = Math.floor(drawX);
        ty = Math.floor(drawZ);
        curTile = tiles[ty]?.[tx];
        if (!curTile || isDrawbridgeBlocked(curTile, tx, ty)) continue;
        isSlowing = true;
      }
      const laneOff = getRightHandLaneOffset(curTile, 'surface');
      const wx = drawX + -tr.hz * laneOff;
      const wz = drawZ + tr.hx * laneOff;
      let surfaceY = ROAD_LIFT;
      let pitch = 0;
      let slopeDy = 0;
      if (mesh) {
        const hs = sampleTruckHeight(mesh, tiles, wx, wz, this._heightSample);
        if (hs.hidden) continue;
        surfaceY = hs.y;
        const hsF = sampleTruckHeight(mesh, tiles, wx + tr.hx * 0.14, wz + tr.hz * 0.14, this._heightSample);
        const yF = hsF.hidden ? surfaceY : hsF.y;
        const hsB = sampleTruckHeight(mesh, tiles, wx - tr.hx * 0.14, wz - tr.hz * 0.14, this._heightSample);
        const yB = hsB.hidden ? surfaceY : hsB.y;
        slopeDy = (yF - yB) / 0.28;
        pitch = Math.max(-0.45, Math.min(0.45, -Math.atan2(yF - yB, 0.28)));
      } else {
        if (curTile.isTunnel || curTile.tunnelTube || curTile.sunkenHighway) continue;
        surfaceY = tileBaseY(curTile) + ROAD_LIFT + (curTile.structure === 'bridge' || curTile.structure === 'drawbridge' ? 0.015 : 0);
      }
      const yaw = Math.atan2(tr.hx, tr.hz);
      this._pos.set(wx, surfaceY, wz);
      this._euler.set(pitch, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(pool.count++, this._mat);
      emitter?.emitContactShadow?.(wx, surfaceY + 0.009, wz, tr.hx, slopeDy, tr.hz, 0.21, 0.44, 0.45);
      if (lightLevel > 0.01) {
        emitter?.emitHeadlightPool?.(wx, surfaceY, wz, tr.hx, slopeDy, tr.hz, 0.07);
        const rlx = -tr.hz;
        const rlz = tr.hx;
        // Twin warm headlights at cab nose
        emitter?.emitLight?.(wx + tr.hx * 0.135 + rlx * 0.028, surfaceY + 0.034, wz + tr.hz * 0.135 + rlz * 0.028, 1.55 * lightLevel, 1.45 * lightLevel, 1.05 * lightLevel, 0.022);
        emitter?.emitLight?.(wx + tr.hx * 0.135 - rlx * 0.028, surfaceY + 0.034, wz + tr.hz * 0.135 - rlz * 0.028, 1.55 * lightLevel, 1.45 * lightLevel, 1.05 * lightLevel, 0.022);
        // Twin crimson taillights at flush trailer tail (brighter when slowing or stopped)
        const tlBoost = (isSlowing ? 1.85 : 1.15) * lightLevel;
        const tlSize = isSlowing ? 0.024 : 0.018;
        emitter?.emitLight?.(wx - tr.hx * 0.158 + rlx * 0.028, surfaceY + 0.024, wz - tr.hz * 0.158 + rlz * 0.028, tlBoost, 0.16 * lightLevel, 0.12 * lightLevel, tlSize);
        emitter?.emitLight?.(wx - tr.hx * 0.158 - rlx * 0.028, surfaceY + 0.024, wz - tr.hz * 0.158 - rlz * 0.028, tlBoost, 0.16 * lightLevel, 0.12 * lightLevel, tlSize);
        // 3 amber cab-roof clearance marker dots
        for (const latOff of [-0.018, 0, 0.018]) {
          emitter?.emitLight?.(wx + tr.hx * 0.118 + rlx * latOff, surfaceY + 0.078, wz + tr.hz * 0.118 + rlz * latOff, 1.35 * lightLevel, 0.85 * lightLevel, 0.16 * lightLevel, 0.013);
        }
      }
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
    this.group.removeFromParent();
    this.group.clear();
  }
}
