/**
 * Dynamic per-frame 3D layer: instanced vehicles, transit rolling stock, ships, wakes,
 * and curved night light trails (M8.3).
 */
import * as THREE from 'three';
import type { WorldState } from '../sim/engine.ts';
import { computeLightingRig } from '../render/lighting.ts';
import { getTerrainMeshCache } from '../render/sprites.ts';
import type { TerrainMeshCache } from '../render/terrainMesh.ts';
import { WATER_Y, groundHeightAt } from './coords3d.ts';
import { terrainSurfaceHeightAt } from './terrainField.ts';
import type { HeightSample } from './dynamic/paths.ts';
import type { Tile, UnitAgent } from '../types.ts';
import { getWeatherUniforms } from './materials3d.ts';
import { perfOn } from './perf/perfFlags.ts';
import {
  ARCHETYPE_ANIMATED,
  ARCHETYPE_IDS,
  ARCHETYPE_TINTABLE,
  ArchetypeId,
  DynamicEmitter,
  LinePose,
  POOL_CAPS,
} from './dynamic/types.ts';
import {
  acquireDynamicMaterials,
  getDynamicDepthMaterial,
  getDynamicVehicleMaterial,
  releaseDynamicMaterials,
} from './dynamic/materials.ts';
import { createArchetypeGeometries } from './dynamic/models.ts';
import { WakePool } from './dynamic/wakes.ts';
import { NightTrailPool } from './dynamic/trails.ts';
import { LightDotPool } from './dynamic/lightDots.ts';
import { HeadlightPool } from './dynamic/headlightPools.ts';
import { CONTACT_SHADOW_SPEC, ContactShadowPool, computeAirShadow } from './dynamic/contactShadows.ts';
import { nightLightLevel } from './dynamic/vehicleLights.ts';
import { TrafficManager } from './dynamic/traffic.ts';
import { TransitManager, isVehicleRole } from './dynamic/transit.ts';
import { DRAGON_FLY_H, PedestrianManager, sampleUnitGroundY } from './dynamic/pedestrians.ts';
import { BirdFlocks } from './dynamic/birds.ts';
import { BoatFleet } from './dynamic/boats.ts';
import { HotAirBalloons3D } from './dynamic/hotAirBalloons.ts';
import { LighthouseBeams } from './dynamic/lighthouseBeams.ts';
import { IncidentFx } from './dynamic/incidentFx.ts';
import { createBattleLayers, type BattleFxFrame, type BattleFxLayer } from './fx/battleLayers.ts';
import { EventFx } from './dynamic/eventFx.ts';
import { DecayFx } from './dynamic/decayFx.ts';
import { ThemeParkRides3D } from './dynamic/themeParkRides.ts';
import { ConstructionAnim3D } from './dynamic/constructionAnim.ts';
import { KineticInfra3D, type RescanFrameBudget } from './dynamic/kineticInfra.ts';
import { LandmarksAnim3D } from './dynamic/landmarksAnim.ts';
import { StreetLife3D } from './dynamic/streetLife.ts';
import { TourismVehicles3D } from './dynamic/tourismVehicles.ts';
import { WaterTaxis3D } from './dynamic/waterTaxis3d.ts';
import { FreightVehicles3D, sampleTruckHeight } from './dynamic/freightVehicles3d.ts';
// [feat-aviation]
import { AviationPlanes3D } from './dynamic/aviation.ts';
// [/feat-aviation]
import { AerialCabins3D } from './dynamic/aerialCabins3d.ts';
import { BulletTrains3D } from './dynamic/bulletTrains3d.ts';
import { Cyclists3D } from './dynamic/cyclists3d.ts';
import { HarborTugboats3D } from './dynamic/tugboats.ts';
import { markUsedRange } from './instanceUpload.ts';

export class DynamicLayer3D {
  private readonly root = new THREE.Group();
  private readonly vehicleMat: THREE.MeshStandardMaterial;
  private readonly geometries: Record<ArchetypeId, THREE.BufferGeometry>;
  private readonly pools: Record<ArchetypeId, THREE.InstancedMesh>;
  private readonly activeCounts: Record<ArchetypeId, number>;
  private readonly swingArrays: Record<ArchetypeId, Float32Array>;
  private readonly swingAttrs: Record<ArchetypeId, THREE.InstancedBufferAttribute>;
  private readonly wakes: WakePool;
  private readonly trails: NightTrailPool;
  private readonly lightDots: LightDotPool;
  private readonly headlights: HeadlightPool;
  private readonly contactShadows: ContactShadowPool;
  private readonly traffic = new TrafficManager();
  private readonly transit = new TransitManager();
  private readonly aimScratch: HeightSample = { y: 0, hidden: false };
  private readonly pedestrians = new PedestrianManager();
  private readonly birds: BirdFlocks;
  private readonly boats: BoatFleet;
  public readonly balloons: HotAirBalloons3D;
  private readonly beams: LighthouseBeams;
  private readonly incidentFx: IncidentFx;
  /** Arrows, impacts and night battle light (Phase 3 battle effects). */
  private readonly battleLayers: BattleFxLayer[];
  private readonly battleFrame: BattleFxFrame;
  private readonly eventFx: EventFx;
  public readonly decayFx: DecayFx;
  public readonly themeParkRides: ThemeParkRides3D;
  public readonly constructionAnim: ConstructionAnim3D;
  public readonly kineticInfra: KineticInfra3D;
  public readonly landmarksAnim: LandmarksAnim3D;
  public readonly streetLife: StreetLife3D;
  public readonly tourismVehicles: TourismVehicles3D;
  public readonly waterTaxis: WaterTaxis3D;
  public readonly freightVehicles: FreightVehicles3D;
  // [feat-aviation] planes for modular airports (render-only instanced pool)
  public readonly aviation: AviationPlanes3D;
  // [/feat-aviation]
  public readonly aerialCabins: AerialCabins3D;
  public readonly bulletTrains: BulletTrains3D;
  public readonly cyclists: Cyclists3D;
  public readonly tugboats: HarborTugboats3D;
  private readonly emitTourBusFn: (
    x: number,
    y: number,
    z: number,
    dx: number,
    dy: number,
    dz: number,
    tintHex: number
  ) => void;

  private lastTimeSec = -1;
  /** Shared per-frame rescan token for the living-world systems (one full-map rescan per frame at most). */
  private readonly rescanBudget: RescanFrameBudget = { nowSec: 0, used: false };
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private currentMesh: TerrainMeshCache | null = null;
  private currentFarLod = false;
  private currentOvercast = 0;
  private seaRiseY = 0;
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
    const swingArrays = {} as Record<ArchetypeId, Float32Array>;
    const swingAttrs = {} as Record<ArchetypeId, THREE.InstancedBufferAttribute>;

    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      const id = ARCHETYPE_IDS[i];
      const cap = POOL_CAPS[id];
      const geo = this.geometries[id];
      const swingArr = new Float32Array(cap);
      const swingAttr = new THREE.InstancedBufferAttribute(swingArr, 1);
      swingAttr.setUsage(THREE.DynamicDrawUsage);
      geo.setAttribute('aSwing', swingAttr);

      const mesh = new THREE.InstancedMesh(geo, this.vehicleMat, cap);
      mesh.name = `dynamic-${id}`;
      mesh.frustumCulled = false;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      // Shadows follow limb swing and hide parts not worn in a person's look (see peopleLook.ts)
      mesh.customDepthMaterial = getDynamicDepthMaterial();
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
      swingArrays[id] = swingArr;
      swingAttrs[id] = swingAttr;
    }

    this.pools = pools;
    this.activeCounts = counts;
    this.swingArrays = swingArrays;
    this.swingAttrs = swingAttrs;
    this.wakes = new WakePool(this.root);
    this.trails = new NightTrailPool(this.root);
    this.lightDots = new LightDotPool(this.root);
    this.headlights = new HeadlightPool(this.root);
    this.contactShadows = new ContactShadowPool(this.root);
    this.birds = new BirdFlocks(this.root);
    this.boats = new BoatFleet(this.root);
    this.balloons = new HotAirBalloons3D(this.root);
    this.beams = new LighthouseBeams(this.root);
    this.incidentFx = new IncidentFx(this.root, scene);
    this.battleLayers = createBattleLayers(this.root, scene);
    this.battleFrame = {
      state: undefined as unknown as WorldState,
      mesh: undefined as unknown as BattleFxFrame['mesh'],
      timeSec: 0,
      nightFactor: 0,
      camX: 0,
      camZ: 0,
      cullR: 0,
      farLod: false,
    };
    this.eventFx = new EventFx(this.root, scene);
    this.decayFx = new DecayFx(this.root, scene);
    this.themeParkRides = new ThemeParkRides3D(this.root);
    this.constructionAnim = new ConstructionAnim3D(this.root);
    this.kineticInfra = new KineticInfra3D(this.root);
    this.landmarksAnim = new LandmarksAnim3D(this.root);
    this.streetLife = new StreetLife3D(this.root);
    this.tourismVehicles = new TourismVehicles3D(this.root);
    this.waterTaxis = new WaterTaxis3D(this.root);
    this.freightVehicles = new FreightVehicles3D(this.root);
    this.aviation = new AviationPlanes3D(this.root); // [feat-aviation]
    this.aerialCabins = new AerialCabins3D(this.root);
    this.bulletTrains = new BulletTrains3D(this.root);
    this.cyclists = new Cyclists3D(this.root);
    this.tugboats = new HarborTugboats3D(this.root);
    this.emitTourBusFn = (x, y, z, dx, dy, dz, tintHex) => {
      this.tourismVehicles.emitTourBus(x, y, z, dx, dy, dz, tintHex);
    };

    this.emitter = {
      emitVehicle: (id, x, y, z, dx, dy, dz, tintHex, scale = 1, swing = 0) => {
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
        this.swingArrays[id][idx] = swing;
        if (ARCHETYPE_TINTABLE[id]) {
          this._col.setHex(tintHex);
          mesh.setColorAt(idx, this._col);
        }
        if (!this.currentFarLod && perfOn('contactShadows')) {
          const spec = CONTACT_SHADOW_SPEC[id];
          if (spec) {
            if (spec.air && this.lastStateRef && this.currentMesh) {
              const groundY = Math.max(WATER_Y + this.seaRiseY, groundHeightAt(this.currentMesh, this.lastStateRef.tiles, x, z));
              const sh = computeAirShadow(y - groundY, spec.w * scale, spec.l * scale, spec.alpha);
              this.contactShadows.add(x, groundY + spec.lift, z, dx, 0, dz, sh.w, sh.l, sh.alpha);
            } else if (!spec.air) {
              this.contactShadows.add(x, y + spec.lift, z, dx, dy, dz, spec.w * scale, spec.l * scale, spec.alpha);
            }
          }
        }
      },
      emitWake: (x, z, dx, dz, length, width, intensity = 1, y) => {
        this.wakes.add(x, z, dx, dz, length, width, intensity, y ?? WATER_Y + this.seaRiseY);
      },
      emitTrailFromPoints: (pts, count, r, g, b, width = 0.032) => {
        this.trails.addFromPoints(pts, count, r, g, b, width);
      },
      emitLight: (x, y, z, r, g, b, size) => {
        this.lightDots.add(x, y, z, r, g, b, size);
      },
      emitHeadlightPool: (x, y, z, dx, dy, dz, nose) => {
        this.headlights.add(x, y, z, dx, dy, dz, nose);
      },
      emitEmergencyStrobePool: (x, y, z, dx, dy, dz, r, g, b) => {
        this.headlights.addStrobe(x, y, z, dx, dy, dz, r, g, b);
      },
      emitSignalReflection: (x, y, z, dx, dz, r, g, b, dy = 0) => {
        this.headlights.addSignalReflection(x, y, z, dx, dz, r, g, b, dy);
      },
      emitContactShadow: (x, y, z, dx, dy, dz, w, l, alpha = 0.42) => {
        if (!this.currentFarLod && perfOn('contactShadows')) {
          this.contactShadows.add(x, y, z, dx, dy, dz, w, l, alpha);
        }
      },
    };
  }

  /** Feeds weather overcast `[0..1]` and 3D sea-level rise offset so shadows and sea-level vessels stay synchronized. */
  public setOvercast(overcast: number, seaRiseY = 0): void {
    this.currentOvercast = Number.isFinite(overcast) ? overcast : 0;
    this.seaRiseY = Number.isFinite(seaRiseY) ? seaRiseY : 0;
  }

  /**
   * Ride: where a line's vehicle was in the last frame, drawn or not; null when no layer draws one for it. Read it
   * before the next call (the object is reused).
   */
  public lineVehiclePose(lineId: string, vehicleIdx: number): LinePose | null {
    return (
      this.bulletTrains.trainPose(lineId, vehicleIdx) ??
      this.aerialCabins.cabinPose(lineId, vehicleIdx) ??
      this.transit.lineVehiclePose(lineId, vehicleIdx)
    );
  }

  /**
   * The height sim unit `u` is drawn at, by the rule of whichever layer draws it, in view or not. The follow camera and
   * click picking aim with it, so under a viaduct they stay with the vehicle and not on the deck above.
   */
  public unitDrawnHeight(tiles: Tile[][], u: UnitAgent): number {
    const mesh = getTerrainMeshCache();
    if (isVehicleRole(u.role)) return this.transit.unitDrawnHeight(mesh, tiles, u);
    if (u.role === 'freight_truck') return sampleTruckHeight(mesh, tiles, u.x, u.y, this.aimScratch).y;
    if (u.role === 'dragon') return terrainSurfaceHeightAt(mesh, tiles, u.x, u.y) + DRAGON_FLY_H; // without the bob
    return sampleUnitGroundY(mesh, tiles, u, u.x, u.y, 0).y;
  }

  /** Legacy 5/6/7-arg call from current Renderer3D (`renderer3d.ts:3673`). */
  public update(
    state: WorldState,
    timeSec: number,
    nightFactor: number,
    target: THREE.Vector3,
    cullR: number,
    deferRebuild?: boolean,
    farLod?: boolean,
    fxFarLod?: boolean
  ): void;
  /** PROJECT.md §4 6/7/8/9-arg contract. */
  public update(
    state: WorldState,
    dt: number,
    timeSec: number,
    dayTime: number,
    target: THREE.Vector3,
    cullR: number,
    nightFactor?: number,
    deferRebuild?: boolean,
    farLod?: boolean,
    fxFarLod?: boolean
  ): void;
  public update(
    state: WorldState,
    arg1: number,
    arg2: number,
    arg3: number | THREE.Vector3,
    arg4: number | THREE.Vector3,
    arg5?: number | boolean,
    arg6?: number | boolean,
    arg7?: boolean,
    arg8?: boolean
  ): void {
    if (this.disposed) return;

    let dt: number;
    let timeSec: number;
    let nightFactor: number;
    let target: THREE.Vector3;
    let cullR: number;
    let deferRebuild = false;
    let farLod = false;
    let fxFarLod = false;

    if (arg3 instanceof THREE.Vector3) {
      // 5/6/7-arg legacy signature: (state, timeSec, nightFactor, target, cullR, deferRebuild?, farLod?, fxFarLod?)
      timeSec = arg1;
      nightFactor = arg2;
      target = arg3;
      cullR = arg4 as number;
      deferRebuild = Boolean(arg5);
      farLod = Boolean(arg6);
      fxFarLod = arg7 !== undefined ? Boolean(arg7) : farLod;
      dt = this.lastTimeSec >= 0 ? Math.min(0.1, Math.max(0, timeSec - this.lastTimeSec)) : 0.016;
    } else {
      // 6/7/8/9-arg PROJECT.md §4 signature: (state, dt, timeSec, dayTime, target, cullR, nightFactor?, deferRebuild?, farLod?)
      dt = arg1;
      timeSec = arg2;
      const dayTime = arg3;
      target = arg4 as THREE.Vector3;
      cullR = (arg5 as number | undefined) ?? 64;
      nightFactor = typeof arg6 === 'number' ? arg6 : computeLightingRig(dayTime, 'Summer').nightFactor;
      deferRebuild = Boolean(arg7);
      farLod = Boolean(arg8);
      fxFarLod = farLod;
    }
    this.lastTimeSec = timeSec;
    this.currentFarLod = farLod;
    cullR = Math.max(0, Number.isFinite(cullR) ? cullR : 0);

    // Reset write cursors
    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      this.activeCounts[ARCHETYPE_IDS[i]] = 0;
    }
    this.wakes.reset();
    this.trails.reset();
    this.lightDots.reset();
    this.headlights.reset();
    this.contactShadows.reset();

    const mesh = getTerrainMeshCache();
    if (this.lastStateRef !== state || this.lastTilesRef !== state.tiles) {
      this.lastStateRef = state;
      this.lastTilesRef = state.tiles;
      mesh.invalidate();
      this.traffic.invalidate();
      this.transit.invalidate();
      this.pedestrians.invalidate();
      this.birds.invalidate();
      this.boats.invalidate();
      this.balloons.invalidate();
      this.beams.invalidate();
      this.incidentFx.invalidate();
      for (const layer of this.battleLayers) layer.invalidate();
      this.eventFx.invalidate();
      this.decayFx.invalidate();
      this.themeParkRides.invalidate();
      this.constructionAnim.invalidate();
      this.kineticInfra.invalidate();
      this.landmarksAnim.invalidate();
      this.streetLife.invalidate();
      this.tourismVehicles.invalidate();
      this.waterTaxis.invalidate();
      this.freightVehicles.invalidate();
      this.aviation.invalidate(); // [feat-aviation]
      this.aerialCabins.invalidate();
      this.bulletTrains.invalidate();
      this.cyclists.invalidate();
      this.tugboats.invalidate();
    }
    mesh.rebuildIfNeeded(
      state.tiles,
      state.renderDirtyVersion,
      state.dirtyTileCoords,
      state.dirtyTileOverflow,
      state.renderFullDirtyVersion,
      state.dirtyTileSeqBase
    );
    this.currentMesh = mesh;

    // Living-world systems (tourism, kinetic infra, landmarks, street life) share one full-map rescan per frame,
    // throttled on a wall clock that keeps running when the animation clock is frozen (see kineticInfra.ts).
    const rescanBudget = this.rescanBudget;
    rescanBudget.nowSec = performance.now() / 1000;
    rescanBudget.used = false;

    // Cars see last frame's buses (transit updates after traffic, reading this frame's cars)
    this.tourismVehicles.beginFrame(this.emitter);
    this.traffic.update(state, mesh, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, this.transit.busOccupancy, deferRebuild);
    this.transit.update(state, mesh, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, this.traffic.occupancy, this.emitTourBusFn);
    this.tourismVehicles.update(state, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, deferRebuild, rescanBudget, this.seaRiseY);
    this.waterTaxis.update(state, dt, timeSec, target.x, target.z, cullR, this.emitter, nightFactor, this.seaRiseY);
    this.tugboats.update(state, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, this.seaRiseY);
    this.freightVehicles.update(state, target.x, target.z, cullR, mesh, this.emitter, nightFactor, dt);
    this.aviation.update(state, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, farLod, deferRebuild, rescanBudget); // [feat-aviation]
    this.aerialCabins.update(state, timeSec, target.x, target.z, cullR, this.emitter);
    this.bulletTrains.update(state, timeSec, target.x, target.z, cullR, this.emitter, nightFactor);
    this.cyclists.update(state, timeSec, target.x, target.z, cullR, this.emitter, nightFactor, dt);
    // Fires / crimes before the people so the suspect always gets a slot in the shared pedestrian pool
    this.incidentFx.update(state, mesh, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    // Blight, broken-down/damaged buildings, abandoned debris, smoldering ruins, and tile fires
    this.decayFx.update(state, mesh, timeSec, nightFactor, target.x, target.z, cullR);
    // City events (crowds, parade, glow, fireworks) also before the people, for the same reason
    this.eventFx.update(state, mesh, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    // Arrows, stones, impacts and night battle light. One frame object is reused (no per-frame allocation).
    const bf = this.battleFrame;
    bf.state = state;
    bf.mesh = mesh;
    bf.timeSec = timeSec;
    bf.nightFactor = nightFactor;
    bf.camX = target.x;
    bf.camZ = target.z;
    bf.cullR = cullR;
    bf.farLod = fxFarLod;
    for (const layer of this.battleLayers) layer.update(bf);
    this.pedestrians.update(state, mesh, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, deferRebuild, this.activeCounts.pedestrian);

    this.birds.update(state.tiles, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, mesh, this.seaRiseY);
    this.boats.update(state.tiles, timeSec, target.x, target.z, cullR, this.emitter, state.season, this.seaRiseY, nightFactor, state.activeDisaster);
    this.balloons.update(state, mesh, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    this.beams.update(state, timeSec, nightFactor, target.x, target.z, cullR);
    this.themeParkRides.update(state, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    this.constructionAnim.update(state, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter);
    this.kineticInfra.update(state, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, farLod, deferRebuild, rescanBudget);
    this.landmarksAnim.update(state, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, farLod, deferRebuild, rescanBudget);
    this.streetLife.update(state, dt, timeSec, nightFactor, target.x, target.z, cullR, this.emitter, farLod, deferRebuild, rescanBudget);

    // Commit GPU buffers only for active pools
    for (let i = 0; i < ARCHETYPE_IDS.length; i++) {
      const id = ARCHETYPE_IDS[i];
      const count = this.activeCounts[id];
      const inst = this.pools[id];
      inst.count = count;
      inst.visible = count > 0;
      if (count > 0) {
        // Upload only the used prefix of each instance buffer, not the whole pool capacity
        markUsedRange(inst.instanceMatrix, count);
        if (ARCHETYPE_ANIMATED[id]) {
          markUsedRange(this.swingAttrs[id], count);
        }
        if (ARCHETYPE_TINTABLE[id] && inst.instanceColor) {
          markUsedRange(inst.instanceColor, count);
        }
      }
    }

    this.wakes.commit();
    this.trails.commit(nightFactor);
    this.lightDots.commit();
    this.headlights.commit(nightLightLevel(nightFactor), getWeatherUniforms().uWet.value);
    this.contactShadows.commit(nightFactor, this.currentOvercast, !farLod && perfOn('contactShadows'));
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
    this.lightDots.dispose();
    this.headlights.dispose();
    this.contactShadows.dispose();
    releaseDynamicMaterials();
    this.traffic.dispose();
    this.transit.dispose();
    this.pedestrians.dispose();
    this.birds.dispose();
    this.boats.dispose();
    this.balloons.dispose();
    this.beams.dispose();
    this.incidentFx.dispose();
    for (const layer of this.battleLayers) layer.dispose();
    this.eventFx.dispose();
    this.decayFx.dispose();
    this.themeParkRides.dispose();
    this.constructionAnim.dispose();
    this.kineticInfra.dispose();
    this.landmarksAnim.dispose();
    this.streetLife.dispose();
    this.tourismVehicles.dispose();
    this.waterTaxis.dispose();
    this.freightVehicles.dispose();
    this.aviation.dispose(); // [feat-aviation]
    this.aerialCabins.dispose();
    this.bulletTrains.dispose();
    this.cyclists.dispose();
    this.tugboats.dispose();
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.root.removeFromParent();
    this.root.clear();
  }
}
