/**
 * Dynamic per-frame 3D layer: instanced vehicles, transit rolling stock, ships, wakes,
 * and curved night light trails (M8.3).
 */
import * as THREE from 'three';
import type { WorldState } from '../sim/engine.ts';
import { computeLightingRig } from '../render/lighting.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import {
  ARCHETYPE_IDS,
  ARCHETYPE_TINTABLE,
  ArchetypeId,
  DynamicEmitter,
  POOL_CAPS,
} from './dynamic/types.ts';
import {
  acquireDynamicMaterials,
  getDynamicVehicleMaterial,
  releaseDynamicMaterials,
} from './dynamic/materials.ts';
import { createArchetypeGeometries } from './dynamic/models.ts';
import { WakePool } from './dynamic/wakes.ts';
import { NightTrailPool } from './dynamic/trails.ts';
import { TrafficManager } from './dynamic/traffic.ts';
import { TransitManager } from './dynamic/transit.ts';

export class DynamicLayer3D {
  private readonly root = new THREE.Group();
  private readonly vehicleMat: THREE.MeshStandardMaterial;
  private readonly geometries: Record<ArchetypeId, THREE.BufferGeometry>;
  private readonly pools: Record<ArchetypeId, THREE.InstancedMesh>;
  private readonly activeCounts: Record<ArchetypeId, number>;
  private readonly wakes: WakePool;
  private readonly trails: NightTrailPool;
  private readonly traffic = new TrafficManager();
  private readonly transit = new TransitManager();

  private lastTimeSec = -1;
  private disposed = false;

  // Pre-allocated math scratch (zero per-frame heap allocations)
  private readonly _mat = new THREE.Matrix4();
  private readonly _pos = new THREE.Vector3();
  private readonly _quat = new THREE.Quaternion();
  private readonly _euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly _scale = new THREE.Vector3();
  private readonly _col = new THREE.Color();

  private readonly emitter: DynamicEmitter;

  constructor(scene: THREE.Scene) {
    this.root.name = 'dynamic-layer-3d';
    scene.add(this.root);

    acquireDynamicMaterials();
    this.vehicleMat = getDynamicVehicleMaterial();
    this.geometries = createArchetypeGeometries();

    const pools = {} as Record<ArchetypeId, THREE.InstancedMesh>;
    const counts = {} as Record<ArchetypeId, number>;

    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      const id = ARCHETYPE_IDS[i];
      const cap = POOL_CAPS[id];
      const geo = this.geometries[id];
      const mesh = new THREE.InstancedMesh(geo, this.vehicleMat, cap);
      mesh.name = `dynamic-${id}`;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (ARCHETYPE_TINTABLE[id]) {
        // Initialize instanceColor buffer at construction so DynamicDrawUsage is ready
        mesh.setColorAt(0, this._col.setHex(0xffffff));
        if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
      }
      mesh.count = 0;
      mesh.visible = false;
      this.root.add(mesh);
      pools[id] = mesh;
      counts[id] = 0;
    }

    this.pools = pools;
    this.activeCounts = counts;
    this.wakes = new WakePool(this.root);
    this.trails = new NightTrailPool(this.root);

    this.emitter = {
      emitVehicle: (id, x, y, z, dx, dy, dz, tintHex, scale = 1) => {
        const idx = this.activeCounts[id];
        if (idx >= POOL_CAPS[id]) return;
        this.activeCounts[id] = idx + 1;

        const yaw = Math.atan2(dx, dz);
        const horiz = Math.hypot(dx, dz) || 1;
        const pitch = -Math.atan2(dy, horiz);

        this._pos.set(x, y, z);
        this._euler.set(pitch, yaw, 0, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._scale.set(scale, scale, scale);
        this._mat.compose(this._pos, this._quat, this._scale);

        const mesh = this.pools[id];
        mesh.setMatrixAt(idx, this._mat);
        if (ARCHETYPE_TINTABLE[id]) {
          this._col.setHex(tintHex);
          mesh.setColorAt(idx, this._col);
        }
      },
      emitWake: (x, z, dx, dz, length, width, intensity = 1) => {
        this.wakes.add(x, z, dx, dz, length, width, intensity);
      },
      emitTrailFromPoints: (pts, count, r, g, b, width = 0.032) => {
        this.trails.addFromPoints(pts, count, r, g, b, width);
      },
    };
  }

  /** Legacy 5-arg call from current Renderer3D (`renderer3d.ts:396`). */
  public update(
    state: WorldState,
    timeSec: number,
    nightFactor: number,
    target: THREE.Vector3,
    cullR: number
  ): void;
  /** PROJECT.md §4 6/7-arg contract. */
  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    dayTime: number,
    target: THREE.Vector3,
    cullR: number,
    nightFactor?: number
  ): void;
  public update(
    state: WorldState,
    arg1: number,
    arg2: number,
    arg3: number | THREE.Vector3,
    arg4: number | THREE.Vector3,
    arg5?: number,
    arg6?: number
  ): void {
    if (this.disposed) return;

    let dt: number;
    let timeSec: number;
    let nightFactor: number;
    let target: THREE.Vector3;
    let cullR: number;

    if (arg3 instanceof THREE.Vector3) {
      // 5-arg legacy signature: (state, timeSec, nightFactor, target, cullR)
      timeSec = arg1;
      nightFactor = arg2;
      target = arg3;
      cullR = arg4 as number;
      dt = this.lastTimeSec >= 0 ? Math.min(0.1, Math.max(0, timeSec - this.lastTimeSec)) : 0.016;
    } else {
      // 6/7-arg PROJECT.md §4 signature: (state, dt, timeSec, dayTime, target, cullR, nightFactor?)
      dt = arg1;
      timeSec = arg2;
      const dayTime = arg3;
      target = arg4 as THREE.Vector3;
      cullR = arg5 ?? 64;
      nightFactor = arg6 !== undefined ? arg6 : computeLightingRig(dayTime, 'Summer').nightFactor;
    }
    this.lastTimeSec = timeSec;
    cullR = Math.max(0, Number.isFinite(cullR) ? cullR : 0);

    // Reset write cursors
    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      this.activeCounts[ARCHETYPE_IDS[i]] = 0;
    }
    this.wakes.reset();
    this.trails.reset();

    const mesh = getTerrainMeshCache();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

    this.traffic.update(state, mesh, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    this.transit.update(state, mesh, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);

    // Commit GPU buffers only for active pools
    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      const id = ARCHETYPE_IDS[i];
      const count = this.activeCounts[id];
      const inst = this.pools[id];
      inst.count = count;
      inst.visible = count > 0;
      if (count > 0) {
        inst.instanceMatrix.needsUpdate = true;
        if (ARCHETYPE_TINTABLE[id] && inst.instanceColor) {
          inst.instanceColor.needsUpdate = true;
        }
      }
    }

    this.wakes.commit();
    this.trails.commit(nightFactor);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      const id = ARCHETYPE_IDS[i];
      this.pools[id].dispose();
      this.geometries[id].dispose();
    }
    this.wakes.dispose();
    this.trails.dispose();
    releaseDynamicMaterials();
    this.traffic.dispose();
    this.transit.dispose();
    this.root.removeFromParent();
    this.root.clear();
  }
}
