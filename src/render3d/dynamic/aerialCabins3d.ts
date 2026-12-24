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
import { WATER_Y, computeSeaLevelLift, groundHeightAt } from '../coords3d.ts';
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

const CABIN_TINT = rgb('#f8fafc');
const CABIN_GOLD = rgb('#eab308');
const CABIN_SILVER = rgb('#e2e8f0');
const CABIN_GLASS = rgb('#7dd3fc');
const HANGER_STEEL = rgb('#334155');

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
  // Panoramic glass window pod (soft night interior glow) + tinted lower body skirt
  b.box(0, -0.104, 0, 0.072, 0.044, 0.092, CABIN_GLASS, { e: 0.65 });
  b.box(0, -0.134, 0, 0.076, 0.032, 0.098, CABIN_TINT, { t: 1 });
  return b.toGeometry();
}

function buildCableCarGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Dual-bogie carriage clamp & steel hanger struts from cable at y = 0
  b.box(0, -0.021, 0, 0.024, 0.022, 0.14, HANGER_STEEL);
  b.box(0, -0.079, 0, 0.018, 0.068, 0.028, HANGER_STEEL);
  // Wide alpine aerial tramway cabin
  b.box(0, -0.091, 0, 0.105, 0.014, 0.17, CABIN_GOLD);
  b.box(0, -0.145, 0, 0.108, 0.054, 0.165, CABIN_GLASS, { e: 0.65 });
  b.box(0, -0.175, 0, 0.112, 0.034, 0.174, CABIN_TINT, { t: 1 });
  return b.toGeometry();
}

function buildFunicularCarGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Inclined chassis frame + cog bogie riding above rail
  b.box(0, 0.004, 0, 0.092, 0.024, 0.24, HANGER_STEEL);
  // Tinted alpine funicular body + panoramic windows
  b.box(0, 0.026, 0, 0.098, 0.036, 0.22, CABIN_TINT, { t: 1 });
  b.box(0, 0.057, 0, 0.092, 0.034, 0.20, CABIN_GLASS, { e: 0.65 });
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
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  mesh.instanceColor?.setUsage(THREE.DynamicDrawUsage);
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
  private readonly _color = new THREE.Color();
  private readonly linePhase = new Map<string, number>();
  private readonly liveIds = new Set<string>();
  private samplerTiles: WorldState['tiles'] | null = null;
  private samplerMesh = getTerrainMeshCache();
  private readonly sampleGround = (wx: number, wz: number): number =>
    this.samplerTiles ? groundHeightAt(this.samplerMesh, this.samplerTiles, wx, wz) : 0;
  private lastSec = -1;

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'aerialCabins3d';
    parent.add(this.group);
    this.gondolaPool = makePool(this.group, 'aerial-gondola', buildGondolaCabinGeo(), CAPS.gondola);
    this.cableCarPool = makePool(this.group, 'aerial-cable-car', buildCableCarGeo(), CAPS.cableCar);
    this.funicularPool = makePool(this.group, 'aerial-funicular', buildFunicularCarGeo(), CAPS.funicular);
    this.allPools = [this.gondolaPool, this.cableCarPool, this.funicularPool];
  }

  public invalidate(): void {
    this.linePhase.clear();
    this.lastSec = -1;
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
    this.samplerTiles = tiles;
    this.samplerMesh = getTerrainMeshCache();
    const sampler = this.sampleGround;
    const waterSurfaceY = WATER_Y + computeSeaLevelLift(state.seaLevelCm);
    const cull2 = (cullR + 18) * (cullR + 18);
    const dtSec = this.lastSec < 0 ? 0 : Math.min(0.25, Math.max(0, timeSec - this.lastSec));
    this.lastSec = timeSec;
    const liveIds = this.liveIds;
    liveIds.clear();

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const lineKey = String(line.id ?? li);
      liveIds.add(lineKey);
      let phase = this.linePhase.get(lineKey);
      if (phase === undefined) {
        phase = li * 0.37;
      } else if (!line.windHold) {
        phase += dtSec;
      }
      this.linePhase.set(lineKey, phase);

      const tA = tiles[line.from.y]?.[line.from.x];
      const tB = tiles[line.to.y]?.[line.to.x];
      if (!tA || !tB || tA.buildProgress < 80 || tB.buildProgress < 80 || tA.powered === false || tB.powered === false) continue;

      const midX = (line.from.x + line.to.x) * 0.5 - targetX;
      const midZ = (line.from.y + line.to.y) * 0.5 - targetZ;
      if (midX * midX + midZ * midZ > cull2) continue;

      const lineColor = line.color || (line.kind === 'funicular' ? '#0284c7' : '#d93829');
      this._color.set(lineColor);
      const windSway = line.windHold ? Math.sin(timeSec * 3.8 + li * 1.7) * 0.09 : 0;

      if (line.kind === 'gondola') {
        const perSide = Math.max(1, Math.min(8, Math.round((line.cabins || 4) / 2)));
        const cycle = (phase * 0.028 + li * 0.17) % 1;
        for (const side of [-1, 1] as const) {
          for (let ci = 0; ci < perSide; ci++) {
            if (this.gondolaPool.count >= this.gondolaPool.cap) break;
            const rawU = (ci / perSide + (side > 0 ? cycle : 1 - cycle)) % 1;
            const pt = sampleAerialCatenary(tiles, line, rawU, side * 0.14, sampler);
            const yaw = Math.atan2(pt.tx, pt.tz);
            this._pos.set(pt.x, pt.y, pt.z);
            // Suspended gondolas stay level by gravity except under gusty wind holds
            this._euler.set(0, yaw, windSway, 'YXZ');
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale);
            const idx = this.gondolaPool.count++;
            this.gondolaPool.mesh.setMatrixAt(idx, this._mat);
            this.gondolaPool.mesh.setColorAt(idx, this._color);
            const gy = Math.max(waterSurfaceY, sampler(pt.x, pt.z));
            const sh = computeAirShadow(pt.y - gy, 0.16, 0.20, 0.28);
            emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, 0, pt.tz, sh.w, sh.l, sh.alpha);
          }
        }
      } else if (line.kind === 'cable_car') {
        const totalCars = Math.max(2, Math.min(4, Math.round(line.cabins || 2)));
        const ping = 0.5 - 0.44 * Math.cos(phase * 0.11 + li * 1.1);
        let placed = 0;
        for (let pass = 0; pass < 2 && placed < totalCars; pass++) {
          const offset = pass === 0 ? 0 : 0.22;
          for (const side of [-1, 1] as const) {
            if (placed >= totalCars || this.cableCarPool.count >= this.cableCarPool.cap) break;
            const rawS = side > 0 ? ping + offset : 1 - ping - offset;
            const s = Math.max(0.04, Math.min(0.96, rawS));
            const pt = sampleAerialCatenary(tiles, line, s, side * 0.18, sampler);
            const yaw = Math.atan2(pt.tx, pt.tz);
            this._pos.set(pt.x, pt.y, pt.z);
            this._euler.set(0, yaw, windSway, 'YXZ');
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale);
            const idx = this.cableCarPool.count++;
            this.cableCarPool.mesh.setMatrixAt(idx, this._mat);
            this.cableCarPool.mesh.setColorAt(idx, this._color);
            placed++;
            const gy = Math.max(waterSurfaceY, sampler(pt.x, pt.z));
            const sh = computeAirShadow(pt.y - gy, 0.22, 0.34, 0.30);
            emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, 0, pt.tz, sh.w, sh.l, sh.alpha);
          }
        }
      } else {
        // Funicular: counterbalanced rack cars pitching with hillside rail slope
        const totalCars = Math.max(2, Math.min(4, Math.round(line.cabins || 2)));
        const ping = 0.5 - 0.44 * Math.cos(phase * 0.13 + li * 0.9);
        let placed = 0;
        for (let pass = 0; pass < 2 && placed < totalCars; pass++) {
          const offset = pass === 0 ? 0 : 0.2;
          for (const side of [-1, 1] as const) {
            if (placed >= totalCars || this.funicularPool.count >= this.funicularPool.cap) break;
            const rawS = side > 0 ? ping + offset : 1 - ping - offset;
            const s = Math.max(0.04, Math.min(0.96, rawS));
            const pt = sampleAerialCatenary(tiles, line, s, side, sampler);
            const yaw = Math.atan2(pt.tx, pt.tz);
            const horiz = Math.hypot(pt.tx, pt.tz) || 1;
            const pitch = -Math.atan2(pt.ty, horiz);
            this._pos.set(pt.x, pt.y - 0.004, pt.z);
            this._euler.set(pitch, yaw, 0, 'YXZ');
            this._quat.setFromEuler(this._euler);
            this._mat.compose(this._pos, this._quat, this._scale);
            const idx = this.funicularPool.count++;
            this.funicularPool.mesh.setMatrixAt(idx, this._mat);
            this.funicularPool.mesh.setColorAt(idx, this._color);
            placed++;
            emitter?.emitContactShadow?.(pt.x, pt.y - 0.018, pt.z, pt.tx, pt.ty, pt.tz, 0.20, 0.38, 0.42);
          }
        }
      }
    }
    if (this.linePhase.size > liveIds.size + 8) {
      for (const key of this.linePhase.keys()) if (!liveIds.has(key)) this.linePhase.delete(key);
    }

    for (const p of this.allPools) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) {
        markUsedRange(p.mesh.instanceMatrix, p.count);
        if (p.mesh.instanceColor) markUsedRange(p.mesh.instanceColor, p.count);
      }
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.linePhase.clear();
    this.liveIds.clear();
    this.samplerTiles = null;
    for (const p of this.allPools) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.group.removeFromParent();
    this.group.clear();
  }
}
