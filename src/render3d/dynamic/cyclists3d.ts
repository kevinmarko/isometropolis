/**
 * 3D Cyclists & E-Scooter Commuters (`src/render3d/dynamic/cyclists3d.ts`):
 * Zero-idle-cost InstancedMesh pools gliding smoothly along painted `hasBikeLane` streets,
 * `bike_green` greenways, painted canals/quays, and active `bike_share_dock` radii.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { computeBikeShareCoverage } from '../../sim/microMobility.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { tileBaseY } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { isDrawbridgeBlocked } from './drawbridgeState.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { sampleWorldHeight, type HeightSample } from './paths.ts';
import type { DynamicEmitter } from './types.ts';

const CAPS = {
  cyclist: 96,
  escooter: 64,
} as const;

const WHEEL_DARK = rgb('#1f2937');
const FRAME_EMERALD = rgb('#10b981');
const RIDER_JACKET = rgb('#2563eb');
const RIDER_HELMET = rgb('#f8fafc');
const SCOOTER_CYAN = rgb('#06b6d4');
const LAMP_WHITE = rgb('#fef08a');

interface BikeLaneSegment {
  tx: number;
  ty: number;
  axisNS: boolean;
  isCanal: boolean;
  isScooter: boolean;
}

interface MicroPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  cap: number;
  count: number;
}

function buildCyclistGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Front & rear bicycle tires (bottom-Y coordinates)
  b.box(0, 0, -0.045, 0.012, 0.030, 0.030, WHEEL_DARK);
  b.box(0, 0, 0.045, 0.012, 0.030, 0.030, WHEEL_DARK);
  // Emerald diamond frame & handlebars
  b.box(0, 0.024, 0, 0.012, 0.016, 0.072, FRAME_EMERALD);
  b.box(0, 0.044, 0.034, 0.036, 0.008, 0.010, FRAME_EMERALD);
  // Rider torso + white safety helmet
  b.box(0, 0.039, -0.008, 0.028, 0.038, 0.026, RIDER_JACKET);
  b.box(0, 0.075, -0.002, 0.022, 0.018, 0.022, RIDER_HELMET);
  b.box(0, 0.043, 0.044, 0.010, 0.010, 0.008, LAMP_WHITE, { e: 2.0 });
  return b.toGeometry();
}

function buildEscooterGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Scooter deck & small tires (bottom-Y coordinates)
  b.box(0, 0.006, 0, 0.024, 0.012, 0.076, SCOOTER_CYAN);
  b.box(0, 0.015, 0.030, 0.010, 0.070, 0.010, SCOOTER_CYAN);
  b.box(0, 0.082, 0.030, 0.034, 0.008, 0.010, WHEEL_DARK);
  // Upright standing commuter
  b.box(0, 0.032, -0.004, 0.024, 0.052, 0.022, FRAME_EMERALD);
  b.box(0, 0.083, -0.002, 0.020, 0.018, 0.020, RIDER_HELMET);
  return b.toGeometry();
}

function makePool(root: THREE.Group, name: string, geo: THREE.BufferGeometry, cap: number): MicroPool {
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

export class Cyclists3D {
  public readonly group = new THREE.Group();
  private readonly cyclistPool: MicroPool;
  private readonly scooterPool: MicroPool;
  private segments: BikeLaneSegment[] = [];
  private lastTilesRef: WorldState['tiles'] | null = null;
  private lastScanTick = -1;
  private lastDirty = -1;
  private disposed = false;

  private readonly _heightSample: HeightSample = { y: 0, hidden: false };
  private readonly _pos = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _mat = new THREE.Matrix4();

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'cyclists3d';
    parent.add(this.group);
    this.cyclistPool = makePool(this.group, 'cyclist', buildCyclistGeo(), CAPS.cyclist);
    this.scooterPool = makePool(this.group, 'escooter', buildEscooterGeo(), CAPS.escooter);
  }

  public invalidate(): void {
    this.lastTilesRef = null;
    this.lastDirty = -1;
  }

  public update(state: WorldState, timeSec: number, targetX: number, targetZ: number, cullR: number, emitter?: DynamicEmitter): void {
    if (this.disposed) return;
    this.cyclistPool.count = 0;
    this.scooterPool.count = 0;

    if (cullR <= 0) {
      this.cyclistPool.mesh.count = 0;
      this.cyclistPool.mesh.visible = false;
      this.scooterPool.mesh.count = 0;
      this.scooterPool.mesh.visible = false;
      return;
    }

    // `structureDirtyVersion` skips the construction-progress marks that bump `renderDirtyVersion` ~7 times a second in
    // a growing city. Lanes, docks and power all mark non-progress kinds; the one input that moves on progress marks
    // alone (a dock passing buildProgress 80) is picked up by the 10-tick refresh below.
    const dirtyVer = state.structureDirtyVersion ?? state.renderDirtyVersion ?? 0;
    if (this.lastTilesRef !== state.tiles || dirtyVer !== this.lastDirty || Math.abs(state.totalTicks - this.lastScanTick) >= 10) {
      this.lastTilesRef = state.tiles;
      this.lastDirty = dirtyVer;
      this.lastScanTick = state.totalTicks;
      const segs: BikeLaneSegment[] = [];
      const tiles = state.tiles;
      // Only needed to flag scooter segments, so a city with no bike lane skips its 65k-tile pass and allocation.
      let bikeShareCov: Uint8Array | null = null;
      const h = tiles.length;
      const w = tiles[0]?.length ?? 0;
      for (let y = 0; y < h; y++) {
        const row = tiles[y];
        for (let x = 0; x < w; x++) {
          const t = row[x];
          if (!t || t.isTunnel || t.tunnelTube) continue;
          const rs = getEffectiveRoadStyle(t);
          const isCanal = (t.structure === 'canal' || t.structure === 'quay') && Boolean(t.hasBikeLane);
          const isBikeRoad = (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'drawbridge' || t.structure === 'pedestrian_street') && (t.hasBikeLane || rs === 'bike_green');
          if (!isCanal && !isBikeRoad) continue;
          const nN = tiles[y - 1]?.[x];
          const nS = tiles[y + 1]?.[x];
          const axisNS = Boolean(
            (nN && (nN.hasBikeLane || nN.structure === 'road' || nN.structure === 'canal' || nN.structure === 'quay')) ||
              (nS && (nS.hasBikeLane || nS.structure === 'road' || nS.structure === 'canal' || nS.structure === 'quay'))
          );
          bikeShareCov ??= computeBikeShareCoverage(tiles);
          segs.push({
            tx: x,
            ty: y,
            axisNS,
            isCanal,
            isScooter: bikeShareCov[y * w + x] === 1 && ((x + y) & 1) === 0,
          });
        }
      }
      this.segments = segs;
    }

    if (this.segments.length === 0) {
      this.cyclistPool.mesh.count = 0;
      this.cyclistPool.mesh.visible = false;
      this.scooterPool.mesh.count = 0;
      this.scooterPool.mesh.visible = false;
      return;
    }

    const tiles = state.tiles;
    const meshCache = getTerrainMeshCache();
    const cull2 = cullR * cullR;

    for (let i = 0; i < this.segments.length; i++) {
      const seg = this.segments[i];
      const dxC = seg.tx + 0.5 - targetX;
      const dzC = seg.ty + 0.5 - targetZ;
      if (dxC * dxC + dzC * dzC > cull2) continue;

      const t = tiles[seg.ty]?.[seg.tx];
      if (!t || t.sunkenHighway || t.isTunnel || t.tunnelTube || isDrawbridgeBlocked(t, seg.tx, seg.ty)) continue;

      const dir = (i & 1) === 0 ? 1 : -1;
      const progress = ((timeSec * 0.32 + i * 0.37) % 1);
      const u = dir > 0 ? progress : 1 - progress;
      const laneOff = t.structure === 'quay' ? 0.03 * dir : seg.isCanal ? 0.42 * dir : 0.24 * dir;
      const wx = seg.axisNS ? seg.tx + 0.5 + laneOff : seg.tx + u;
      const wz = seg.axisNS ? seg.ty + u : seg.ty + 0.5 + laneOff;

      let y: number;
      if (seg.isCanal) {
        y = tileBaseY(t) + 0.067;
      } else {
        const hs = sampleWorldHeight(meshCache, tiles, wx, wz, 'surface', this._heightSample, true);
        if (hs.hidden) continue;
        y = hs.y + 0.005;
      }

      const dx = seg.axisNS ? 0 : dir;
      const dz = seg.axisNS ? dir : 0;
      const yaw = Math.atan2(dx, dz);
      const pool = seg.isScooter ? this.scooterPool : this.cyclistPool;
      if (pool.count >= pool.cap) continue;

      this._pos.set(wx, y, wz);
      this._euler.set(0, yaw, 0, 'YXZ');
      this._quat.setFromEuler(this._euler);
      this._mat.compose(this._pos, this._quat, this._scale);
      pool.mesh.setMatrixAt(pool.count++, this._mat);
      emitter?.emitContactShadow?.(wx, y + 0.006, wz, dx, 0, dz, 0.11, 0.18, 0.36);
    }

    for (const p of [this.cyclistPool, this.scooterPool]) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) markUsedRange(p.mesh.instanceMatrix, p.count);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of [this.cyclistPool, this.scooterPool]) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.segments = [];
    this.group.removeFromParent();
    this.group.clear();
  }
}
