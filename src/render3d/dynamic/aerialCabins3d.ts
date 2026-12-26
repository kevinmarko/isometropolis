/**
 * 3D Aerial Transit Cabins (`src/render3d/dynamic/aerialCabins3d.ts`):
 * Zero-idle-cost InstancedMesh pools sharing getDynamicVehicleMaterial / getDynamicDepthMaterial:
 * - `gondola`: multi-cabin panoramic suspended gondolas riding the dual parabolic catenary loop
 * - `cable_car`: twin large counterbalanced alpine aerial tramway cabins
 * - `funicular`: twin stepped-floor inclined cog cars passing at midpoint turnout
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { AERIAL_MODE_SPECS, sampleAerialCatenary } from '../../sim/aerialTransit.ts';
import type { AerialLineKind } from '../../types.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { WATER_Y, computeSeaLevelLift, groundHeightAt } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { computeAirShadow } from './contactShadows.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import type { DynamicEmitter, LinePose } from './types.ts';

const CAPS = {
  gondola: 96,
  cableCar: 32,
  funicular: 32,
} as const;

/**
 * Map speed by kind, in tiles per second, the same on a short line and a long one. It follows the minutes per tile the
 * headway uses, so a cable car is quicker than a gondola and a funicular slower.
 */
const tilesPerSecond = (kind: AerialLineKind): number => 0.16 / AERIAL_MODE_SPECS[kind].minutesPerTile;

/** How far a second pair of cars trails the first, as a share of the line. */
const TRAIL_GAP = { cable_car: 0.22, funicular: 0.2 } as const;

type ShuttleKind = keyof typeof TRAIL_GAP;

/** Where the swing of a cable car or funicular line is. */
interface ShuttleRun {
  /** 0 at one end of the swing, π at the other. Added up frame by frame, so nothing about the line makes it jump. */
  angle: number;
  /** Share of the line the leading cars swing over. */
  travel: number;
}

/** A second pair takes up room at the far end, so both pairs travel a shorter stretch without bunching. */
const shuttleTravel = (kind: ShuttleKind, cabinCount: number): number => 0.88 - TRAIL_GAP[kind] * (Math.ceil(cabinCount / 2) - 1);

/** A swing that has been running for `phase` seconds. */
function shuttleAt(kind: ShuttleKind, phase: number, cabinCount: number, lengthTiles: number): ShuttleRun {
  const travel = shuttleTravel(kind, cabinCount);
  return { travel, angle: (Math.PI * tilesPerSecond(kind) * phase) / (travel * Math.max(1, lengthTiles)) };
}

/**
 * Moves a swing on by `dt` seconds. When cars are added or taken off, the swing shortens or lengthens at the cars' own
 * speed, so the ones already there glide to their new stretch.
 */
function advanceShuttle(kind: ShuttleKind, run: ShuttleRun, dt: number, cabinCount: number, lengthTiles: number): void {
  const length = Math.max(1, lengthTiles);
  const speed = tilesPerSecond(kind);
  const ease = (speed * dt) / length;
  run.travel += Math.max(-ease, Math.min(ease, shuttleTravel(kind, cabinCount) - run.travel));
  run.angle += (Math.PI * speed * dt) / (run.travel * length);
}

/** Share of its track a car of a swing has covered. */
function shuttleAlong(kind: ShuttleKind, run: ShuttleRun, cabinIndex: number): number {
  const along = 0.06 + run.travel * (0.5 - 0.5 * Math.cos(run.angle)) + TRAIL_GAP[kind] * Math.floor(cabinIndex / 2);
  // The limit only bites just after a car is added, before the swing has shortened to make room for it
  return Math.min(0.94, along);
}

/** Where one car of a swing is, as in `aerialCabinProgress`. */
function shuttleCar(kind: ShuttleKind, run: ShuttleRun, cabinIndex: number): { t: number; heading: 1 | -1 } {
  const at = shuttleAlong(kind, run, cabinIndex);
  const out = Math.sin(run.angle) >= 0 ? 1 : -1;
  return cabinIndex % 2 === 1 ? { t: at, heading: out } : { t: 1 - at, heading: out === 1 ? -1 : 1 };
}

/**
 * Where cabin `cabinIndex` of `cabinCount` is after `phase` seconds of running: `t` from 0 at `from` to 1 at `to`,
 * and `heading` 1 on the way to `to`, -1 on the way back.
 *
 * Gondolas circle one endless loop, out on one cable and back on the other. Cable cars and funiculars shuttle: even
 * cabins on one track, odd cabins on the other, always mirrored, easing into the stations.
 */
export function aerialCabinProgress(
  kind: AerialLineKind,
  phase: number,
  cabinIndex: number,
  cabinCount: number,
  lengthTiles: number
): { t: number; heading: 1 | -1 } {
  const count = Math.max(1, cabinCount);
  if (kind === 'gondola') {
    const lap = cabinIndex / count + (phase * tilesPerSecond(kind)) / (2 * Math.max(1, lengthTiles));
    const p = lap - Math.floor(lap);
    return p < 0.5 ? { t: p * 2, heading: 1 } : { t: 2 - p * 2, heading: -1 };
  }
  return shuttleCar(kind, shuttleAt(kind, phase, count, lengthTiles), cabinIndex);
}

const CABIN_TINT = rgb('#f8fafc');
const CABIN_GOLD = rgb('#eab308');
const CABIN_SILVER = rgb('#e2e8f0');
const CABIN_GLASS = rgb('#7dd3fc');
const HANGER_STEEL = rgb('#334155');

/** Ride: the first cabin of a line in frame `stamp`, on the line's centre (the two cables are a little either side). */
interface CabinPose extends LinePose {
  stamp: number;
}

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
  private readonly shuttles = new Map<string, ShuttleRun>();
  private readonly liveIds = new Set<string>();
  private readonly poses = new Map<string, CabinPose>();
  private frameStamp = 0;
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
    this.shuttles.clear();
    this.poses.clear();
    this.lastSec = -1;
  }

  /**
   * Where the first cabin of an aerial line was in the last frame, drawn or not; null for a line that is not running
   * and for any other cabin. The object is the line's own and changes every frame.
   */
  public cabinPose(lineId: string, cabinIdx: number): LinePose | null {
    const p = cabinIdx === 0 ? this.poses.get(lineId) : undefined;
    return p && p.stamp === this.frameStamp ? p : null;
  }

  /** Records the first cabin, `t` of the way from `from` to `to`. Its height is only known while it is drawn. */
  private recordPose(line: WorldState['aerialLines'][number], key: string, t: number, heading: number): void {
    const dx = line.to.x - line.from.x;
    const dz = line.to.y - line.from.y;
    const x = line.from.x + 0.5 + dx * t;
    const z = line.from.y + 0.5 + dz * t;
    let p = this.poses.get(key);
    if (!p) this.poses.set(key, (p = { x, y: this.sampleGround(x, z), z, hx: 1, hz: 0, stamp: 0 }));
    const len = Math.hypot(dx, dz) || 1;
    p.x = x;
    p.z = z;
    p.hx = (dx / len) * heading;
    p.hz = (dz / len) * heading;
    p.stamp = this.frameStamp;
  }

  public update(state: WorldState, timeSec: number, targetX: number, targetZ: number, cullR: number, emitter?: DynamicEmitter): void {
    if (this.disposed) return;
    this.gondolaPool.count = 0;
    this.cableCarPool.count = 0;
    this.funicularPool.count = 0;
    this.frameStamp++;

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
        // Lines start out of step with each other.
        phase = li * 7.3;
      } else if (!line.windHold) {
        phase += dtSec;
      }
      this.linePhase.set(lineKey, phase);

      const length = Math.hypot(line.to.x - line.from.x, line.to.y - line.from.y);
      // Cable cars and funiculars run 2 to 4 cars, and keep their swing from frame to frame
      const shuttleCars = Math.max(2, Math.min(4, Math.round(line.cabins || 2)));
      let shuttle = this.shuttles.get(lineKey);
      if (line.kind !== 'gondola') {
        if (!shuttle) this.shuttles.set(lineKey, (shuttle = shuttleAt(line.kind, phase, shuttleCars, length)));
        else advanceShuttle(line.kind, shuttle, line.windHold ? 0 : dtSec, shuttleCars, length);
      }

      const tA = tiles[line.from.y]?.[line.from.x];
      const tB = tiles[line.to.y]?.[line.to.x];
      if (
        !tA ||
        !tB ||
        tA.buildProgress < 80 ||
        tB.buildProgress < 80 ||
        tA.powered === false ||
        tB.powered === false ||
        tA.missingUtility === 'power' ||
        tB.missingUtility === 'power'
      ) continue;

      if (line.kind === 'gondola') {
        const lap = (phase * tilesPerSecond(line.kind)) / (2 * Math.max(1, length));
        const p = lap - Math.floor(lap);
        this.recordPose(line, lineKey, p < 0.5 ? p * 2 : 2 - p * 2, p < 0.5 ? 1 : -1);
      } else {
        this.recordPose(line, lineKey, 1 - shuttleAlong(line.kind, shuttle!, 0), Math.sin(shuttle!.angle) >= 0 ? -1 : 1);
      }
      const pose = this.poses.get(lineKey)!;

      const midX = (line.from.x + line.to.x) * 0.5 - targetX;
      const midZ = (line.from.y + line.to.y) * 0.5 - targetZ;
      if (midX * midX + midZ * midZ > cull2) continue;

      const lineColor = line.color || (line.kind === 'funicular' ? '#0284c7' : '#d93829');
      this._color.set(lineColor);
      const windSway = line.windHold ? Math.sin(timeSec * 3.8 + li * 1.7) * 0.09 : 0;

      if (line.kind === 'gondola') {
        const cars = 2 * Math.max(1, Math.min(8, Math.round((line.cabins || 4) / 2)));
        for (let ci = 0; ci < cars; ci++) {
          if (this.gondolaPool.count >= this.gondolaPool.cap) break;
          const { t, heading } = aerialCabinProgress(line.kind, phase, ci, cars, length);
          const pt = sampleAerialCatenary(tiles, line, t, heading * 0.14, sampler);
          if (ci === 0) pose.y = pt.y;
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
      } else if (line.kind === 'cable_car') {
        for (let ci = 0; ci < shuttleCars; ci++) {
          if (this.cableCarPool.count >= this.cableCarPool.cap) break;
          const { t } = shuttleCar(line.kind, shuttle!, ci);
          const pt = sampleAerialCatenary(tiles, line, t, ci % 2 === 0 ? -0.18 : 0.18, sampler);
          if (ci === 0) pose.y = pt.y;
          const yaw = Math.atan2(pt.tx, pt.tz);
          this._pos.set(pt.x, pt.y, pt.z);
          this._euler.set(0, yaw, windSway, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._mat.compose(this._pos, this._quat, this._scale);
          const idx = this.cableCarPool.count++;
          this.cableCarPool.mesh.setMatrixAt(idx, this._mat);
          this.cableCarPool.mesh.setColorAt(idx, this._color);
          const gy = Math.max(waterSurfaceY, sampler(pt.x, pt.z));
          const sh = computeAirShadow(pt.y - gy, 0.22, 0.34, 0.30);
          emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, 0, pt.tz, sh.w, sh.l, sh.alpha);
        }
      } else {
        // Funicular: counterbalanced rack cars pitching with hillside rail slope
        for (let ci = 0; ci < shuttleCars; ci++) {
          if (this.funicularPool.count >= this.funicularPool.cap) break;
          const { t } = shuttleCar(line.kind, shuttle!, ci);
          const pt = sampleAerialCatenary(tiles, line, t, ci % 2 === 0 ? -1 : 1, sampler);
          if (ci === 0) pose.y = pt.y;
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
          const gy = sampler(pt.x, pt.z);
          emitter?.emitContactShadow?.(pt.x, gy + 0.012, pt.z, pt.tx, pt.ty, pt.tz, 0.20, 0.38, 0.42);
        }
      }
    }
    if (this.linePhase.size > liveIds.size + 8) {
      for (const key of this.linePhase.keys()) {
        if (liveIds.has(key)) continue;
        this.linePhase.delete(key);
        this.shuttles.delete(key);
        this.poses.delete(key);
      }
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
    this.shuttles.clear();
    this.poses.clear();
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
