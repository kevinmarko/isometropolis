/**
 * 3D Streamlined High-Speed Bullet Trains (Shinkansen / TGV) for `mode === 'hsr'` lines:
 * Dedicated zero-idle-cost InstancedMesh pools (`hsrNose`, `hsrTail`, `hsrCoach`) gliding smoothly
 * along HSR viaducts with red taillights on the trailing end, station dwell, slope pitch,
 * and night speed light trails.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import { getRoadDeckHeightAt } from '../roads/splines.ts';
import { RAIL_HEAD_Y, RAIL_TRACK_OFFSET, RAIL_WIRE_H } from '../roads/railGeom.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { buildStopList, buildServiceProfile, makeServiceSample, planLineRoute, sampleServiceProfile, TRANSIT_MODE_SPECS, type ServiceProfile } from './transitService.ts';
import { nightLightLevel } from './vehicleLights.ts';
import type { DynamicEmitter, LinePose } from './types.ts';

const CAPS = {
  nose: 40,
  tail: 40,
  coach: 80,
} as const;

const SHINKANSEN_WHITE = rgb('#f1f5f9');
const COBALT_STRIPE = rgb('#0284c7');
const BOGIE_DARK = rgb('#1e293b');
const CAB_GLASS = rgb('#0f172a');
const WIN_GLOW = rgb('#1e293b');
const PANTO_GRAY = rgb('#475569');
const BELLOWS = rgb('#0f172a');
const HEADLIGHT = rgb('#fef9c3');
const TAILLIGHT = rgb('#ef4444');

interface TrainPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  cap: number;
  count: number;
}

function buildHsrEndGeo(isTail: boolean): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Chassis bogie skirt (bottom-Y coordinates)
  b.box(0, 0.004, -0.02, 0.145, 0.036, 0.42, BOGIE_DARK);
  // Aerodynamic rear body + cobalt stripe + matching roof crown + rear gangway bellows
  b.box(0, 0.037, -0.05, 0.156, 0.062, 0.34, SHINKANSEN_WHITE);
  b.box(0, 0.099, -0.05, 0.120, 0.010, 0.32, SHINKANSEN_WHITE);
  b.box(0, 0.050, -0.04, 0.160, 0.016, 0.34, COBALT_STRIPE);
  b.box(0, 0.040, -0.232, 0.118, 0.056, 0.024, BELLOWS);
  // Smoked segmented passenger windows
  for (const wz of [-0.14, -0.075, -0.01, 0.05]) {
    b.box(0, 0.068, wz, 0.159, 0.020, 0.046, WIN_GLOW, { e: 0.95 });
  }
  // Tapered 2-stage Shinkansen duckbill nose (+Z forward) & dark wraparound cab glass
  b.taperedBox(0, 0.036, 0.16, 0.154, 0.12, 0.116, 0.09, 0.052, -0.01, SHINKANSEN_WHITE);
  b.taperedBox(0, 0.034, 0.245, 0.114, 0.09, 0.068, 0.045, 0.026, -0.015, SHINKANSEN_WHITE);
  b.taperedBox(0, 0.072, 0.122, 0.124, 0.085, 0.096, 0.052, 0.022, -0.01, CAB_GLASS, { e: 0.45 });
  if (isTail) {
    b.box(-0.024, 0.040, 0.275, 0.018, 0.011, 0.012, TAILLIGHT, { e: 2.1 });
    b.box(0.024, 0.040, 0.275, 0.018, 0.011, 0.012, TAILLIGHT, { e: 2.1 });
  } else {
    b.box(-0.024, 0.040, 0.275, 0.018, 0.011, 0.012, HEADLIGHT, { e: 2.2 });
    b.box(0.024, 0.040, 0.275, 0.018, 0.011, 0.012, HEADLIGHT, { e: 2.2 });
  }
  return b.toGeometry();
}

function buildHsrCoachGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const wireLocalY = RAIL_WIRE_H - (0.008 + RAIL_HEAD_Y);
  b.box(0, 0.004, 0, 0.145, 0.036, 0.44, BOGIE_DARK);
  b.box(0, 0.036, 0, 0.156, 0.064, 0.45, SHINKANSEN_WHITE);
  b.box(0, 0.050, 0, 0.160, 0.016, 0.45, COBALT_STRIPE);
  for (const wz of [-0.165, -0.10, -0.035, 0.035, 0.10, 0.165]) {
    b.box(0, 0.068, wz, 0.159, 0.020, 0.048, WIN_GLOW, { e: 0.95 });
  }
  b.box(0, 0.099, 0, 0.12, 0.010, 0.42, SHINKANSEN_WHITE);
  // Roof acoustic shroud + single-arm pantograph reaching contact wire
  b.box(0, 0.109, 0.06, 0.092, 0.009, 0.085, BOGIE_DARK);
  b.taperedBox(0, 0.114, 0.05, 0.022, 0.035, 0.016, 0.016, Math.max(0.016, wireLocalY - 0.114), -0.018, PANTO_GRAY);
  b.box(0, wireLocalY - 0.004, 0.032, 0.056, 0.005, 0.014, PANTO_GRAY);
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

export interface BulletScheduleSample {
  /** Normalized progress along route [0..1] (0 = start terminus, 1 = end terminus). */
  frac: number;
  dir: 1 | -1;
  /** Normalized speed [0..1] (0 while dwelling at a terminus). */
  speedFrac: number;
}

/**
 * Pure Shinkansen schedule with smooth terminus station dwell and acceleration/deceleration ramps.
 */
export function bulletTrainSchedule(
  timeSec: number,
  phaseOffsetSec: number,
  totalPts: number,
  speedTilesPerSec = 1.5,
  dwellSec = 2.6
): BulletScheduleSample {
  const legSec = Math.max(1.2, totalPts / Math.max(0.5, speedTilesPerSec));
  const halfCycle = legSec + dwellSec;
  const fullCycle = halfCycle * 2;
  const raw = (((timeSec + phaseOffsetSec) % fullCycle) + fullCycle) % fullCycle;
  const forward = raw < halfCycle;
  const tHalf = forward ? raw : raw - halfCycle;
  if (tHalf >= legSec) {
    return { frac: forward ? 1 : 0, dir: forward ? 1 : -1, speedFrac: 0 };
  }
  const u = tHalf / legSec;
  // Smooth cubic accel/decel ease in-out
  const fracLeg = u * u * (3 - 2 * u);
  const speedFrac = Math.min(1, 6 * u * (1 - u) * 1.15);
  return {
    frac: forward ? fracLeg : 1 - fracLeg,
    dir: forward ? 1 : -1,
    speedFrac,
  };
}

interface CachedHsrProfile {
  key: string;
  profile: ServiceProfile;
  minCenter: number;
  maxCenter: number;
  /** Ride: each train's lead car (x, y, z, heading x, heading z) in frame `stamp`, drawn or not. */
  poses: Float64Array;
  trains: number;
  stamp: number;
}

const MAX_TRAINS = 3;

export class BulletTrains3D {
  public readonly group = new THREE.Group();
  public readonly nosePool: TrainPool;
  public readonly tailPool: TrainPool;
  public readonly coachPool: TrainPool;
  private disposed = false;

  private readonly profiles = new Map<string, CachedHsrProfile>();
  private readonly _svcSample = makeServiceSample();
  private readonly _pos = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1, 1, 1);
  private readonly _mat = new THREE.Matrix4();
  private readonly _trailPts = new Float32Array(6 * 3);
  private frameStamp = 0;
  private readonly poseOut: LinePose = { x: 0, y: 0, z: 0, hx: 1, hz: 0 };

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'bulletTrains3d';
    parent.add(this.group);
    this.nosePool = makePool(this.group, 'hsr-nose', buildHsrEndGeo(false), CAPS.nose);
    this.tailPool = makePool(this.group, 'hsr-tail', buildHsrEndGeo(true), CAPS.tail);
    this.coachPool = makePool(this.group, 'hsr-coach', buildHsrCoachGeo(), CAPS.coach);
  }

  public invalidate(): void {
    this.profiles.clear();
  }

  /**
   * Where the lead car of a line's train was in the last frame, drawn or not; null for anything but a bullet train
   * line. The same object is returned every time: read it before the next call.
   */
  public trainPose(lineId: string, trainIdx: number): LinePose | null {
    const c = this.profiles.get(lineId);
    if (!c || c.stamp !== this.frameStamp || trainIdx < 0 || trainIdx >= c.trains) return null;
    const o = trainIdx * 5;
    const p = this.poseOut;
    p.x = c.poses[o];
    p.y = c.poses[o + 1];
    p.z = c.poses[o + 2];
    p.hx = c.poses[o + 3];
    p.hz = c.poses[o + 4];
    return p;
  }

  public update(
    state: WorldState,
    timeSec: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    nightFactor = 0
  ): void {
    if (this.disposed) return;
    this.nosePool.count = 0;
    this.tailPool.count = 0;
    this.coachPool.count = 0;
    this.frameStamp++;

    const hsrLines = state.transitLines.filter((l) => l.mode === 'hsr');
    if (hsrLines.length === 0 || cullR <= 0) {
      for (const p of [this.nosePool, this.tailPool, this.coachPool]) {
        p.mesh.count = 0;
        p.mesh.visible = false;
      }
      return;
    }

    const tiles = state.tiles;
    const meshCache = getTerrainMeshCache();
    const lightLevel = nightLightLevel(nightFactor);
    const cull2 = (cullR + 12) * (cullR + 12);
    const samplePosOnPts = (pts: ReadonlyArray<{ x: number; y: number }>, distIdx: number, dir: number): [number, number, number, number] => {
      const maxI = pts.length - 1;
      const cl = Math.max(0, Math.min(maxI - 0.001, distIdx));
      const i0 = Math.floor(cl);
      const frac = cl - i0;
      const p0 = pts[i0];
      const p1 = pts[Math.min(maxI, i0 + 1)];
      const wx = p0.x + 0.5 + (p1.x - p0.x) * frac;
      const wz = p0.y + 0.5 + (p1.y - p0.y) * frac;
      const tx = (p1.x - p0.x) * dir;
      const tz = (p1.y - p0.y) * dir;
      const len = Math.hypot(tx, tz) || 1;
      return [wx, wz, tx / len, tz / len];
    };

    for (let li = 0; li < hsrLines.length; li++) {
      const line = hsrLines[li];
      const planned = planLineRoute(line, tiles);
      if (!planned || planned.pts.length < 2) continue;

      const pts = planned.pts;
      const totalPts = pts.length - 1;
      if (totalPts <= 0) continue;

      const trains = Math.max(1, Math.min(MAX_TRAINS, line.fleetSize ?? 1));
      const spanScale = totalPts >= 3.8 ? 1 : totalPts / 3.8;
      const minCenter = 1.88 * spanScale;
      const maxCenter = Math.max(minCenter, totalPts - minCenter);
      const profKey = `${totalPts}:${planned.stopIdx.join(',')}:${spanScale.toFixed(3)}`;
      let cached = this.profiles.get(line.id);
      if (!cached || cached.key !== profKey) {
        const stops = buildStopList(planned.stopIdx, minCenter, maxCenter, 1.8);
        cached = {
          key: profKey,
          profile: buildServiceProfile(stops, TRANSIT_MODE_SPECS.hsr, false),
          minCenter,
          maxCenter,
          poses: new Float64Array(MAX_TRAINS * 5),
          trains: 0,
          stamp: 0,
        };
        this.profiles.set(line.id, cached);
      }
      const { profile, poses } = cached;
      cached.trains = trains;
      cached.stamp = this.frameStamp;

      for (let ti = 0; ti < trains; ti++) {
        sampleServiceProfile(profile, timeSec + (ti * profile.cycle) / trains + li * 3.1, this._svcSample);
        const dir = this._svcSample.dir >= 0 ? 1 : -1;
        const speedFrac = this._svcSample.speed / TRANSIT_MODE_SPECS.hsr.cruise;
        const basePos = this._svcSample.s;

        // 5-car Shinkansen consist: Lead nose, 3 coaches, Trailing reversed tail car
        const baseOffsets = [0, -0.47, -0.94, -1.41, -1.88];
        for (let ci = 0; ci < baseOffsets.length; ci++) {
          const distTiles = basePos + dir * baseOffsets[ci] * spanScale;
          const [wx, wz, dx, dz] = samplePosOnPts(pts, distTiles, dir);
          if (ci === 0) {
            const o = ti * 5;
            poses[o] = wx;
            poses[o + 1] = getRoadDeckHeightAt(meshCache, tiles, wx, wz, 'el_rail') + 0.008 + RAIL_HEAD_Y;
            poses[o + 2] = wz;
            poses[o + 3] = dx;
            poses[o + 4] = dz;
          }

          const dxC = wx - targetX;
          const dzC = wz - targetZ;
          if (dxC * dxC + dzC * dzC > cull2) continue;

          const rx = wx + -dz * RAIL_TRACK_OFFSET;
          const rz = wz + dx * RAIL_TRACK_OFFSET;
          const y = getRoadDeckHeightAt(meshCache, tiles, rx, rz, 'el_rail') + 0.008 + RAIL_HEAD_Y;
          const yAhead = getRoadDeckHeightAt(meshCache, tiles, rx + dx * 0.24, rz + dz * 0.24, 'el_rail') + 0.008 + RAIL_HEAD_Y;
          const yBehind = getRoadDeckHeightAt(meshCache, tiles, rx - dx * 0.24, rz - dz * 0.24, 'el_rail') + 0.008 + RAIL_HEAD_Y;
          const slopeDy = (yAhead - yBehind) / 0.48;
          const pitch = -Math.atan2(yAhead - yBehind, 0.48);

          const isLead = ci === 0;
          const isTailNose = ci === 4;
          const pool = isLead ? this.nosePool : isTailNose ? this.tailPool : this.coachPool;
          if (pool.count >= pool.cap) continue;

          const yaw = Math.atan2(dx, dz) + (isTailNose ? Math.PI : 0);
          const carPitch = isTailNose ? -pitch : pitch;
          this._pos.set(rx, y, rz);
          this._euler.set(carPitch, yaw, 0, 'YXZ');
          this._quat.setFromEuler(this._euler);
          this._mat.compose(this._pos, this._quat, this._scale);
          pool.mesh.setMatrixAt(pool.count++, this._mat);
          emitter.emitContactShadow?.(rx, y + 0.008, rz, dx, slopeDy, dz, 0.22, 0.56, 0.45);

          if (isLead) {
            if (lightLevel > 0.01) {
              emitter.emitHeadlightPool?.(rx, y - 0.006, rz, dx, slopeDy, dz, 0.14);
              const rlx = -dz;
              const rlz = dx;
              // Twin warm-white front headlight dots
              emitter.emitLight?.(rx + dx * 0.275 + rlx * 0.024, y + 0.042, rz + dz * 0.275 + rlz * 0.024, 1.6 * lightLevel, 1.5 * lightLevel, 1.1 * lightLevel, 0.024);
              emitter.emitLight?.(rx + dx * 0.275 - rlx * 0.024, y + 0.042, rz + dz * 0.275 - rlz * 0.024, 1.6 * lightLevel, 1.5 * lightLevel, 1.1 * lightLevel, 0.024);
              if (speedFrac === 0) {
                emitter.emitLight?.(rx, y + 0.075, rz, 0.9 * lightLevel, 1.0 * lightLevel, 1.2 * lightLevel, 0.024);
              }
            }
          } else if (isTailNose) {
            if (lightLevel > 0.01) {
              const rlx = -dz;
              const rlz = dx;
              // Twin ruby taillight dots on trailing car
              emitter.emitLight?.(rx - dx * 0.275 + rlx * 0.024, y + 0.042, rz - dz * 0.275 + rlz * 0.024, 1.6 * lightLevel, 0.22 * lightLevel, 0.18 * lightLevel, 0.022);
              emitter.emitLight?.(rx - dx * 0.275 - rlx * 0.024, y + 0.042, rz - dz * 0.275 - rlz * 0.024, 1.6 * lightLevel, 0.22 * lightLevel, 0.18 * lightLevel, 0.022);
              if (speedFrac === 0) {
                emitter.emitLight?.(rx, y + 0.075, rz, 0.9 * lightLevel, 1.0 * lightLevel, 1.2 * lightLevel, 0.022);
              } else if (speedFrac > 0.25 && emitter.emitTrailFromPoints) {
                // Trail behind the rear consist nose so the ribbon never clips inside coaches
                for (let k = 0; k < 6; k++) {
                  const backS = distTiles - dir * (0.28 + k * 0.22);
                  const [txp, tzp, tdx, tdz] = samplePosOnPts(pts, backS, dir);
                  const trx = txp + -tdz * RAIL_TRACK_OFFSET;
                  const trz = tzp + tdx * RAIL_TRACK_OFFSET;
                  const ty = getRoadDeckHeightAt(meshCache, tiles, trx, trz, 'el_rail') + 0.036 + RAIL_HEAD_Y;
                  this._trailPts[k * 3] = trx;
                  this._trailPts[k * 3 + 1] = ty;
                  this._trailPts[k * 3 + 2] = trz;
                }
                emitter.emitTrailFromPoints(this._trailPts, 6, 2.2 * lightLevel, 0.35 * lightLevel, 0.28 * lightLevel, 0.030);
              }
            }
          } else if (lightLevel > 0.01 && speedFrac === 0) {
            emitter.emitLight?.(rx, y + 0.075, rz, 0.85 * lightLevel, 0.95 * lightLevel, 1.15 * lightLevel, 0.022);
          }
        }
      }
    }

    for (const p of [this.nosePool, this.tailPool, this.coachPool]) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) markUsedRange(p.mesh.instanceMatrix, p.count);
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.profiles.clear();
    for (const p of [this.nosePool, this.tailPool, this.coachPool]) {
      p.mesh.dispose();
      p.mesh.removeFromParent();
      p.geo.dispose();
    }
    this.group.removeFromParent();
    this.group.clear();
  }
}
