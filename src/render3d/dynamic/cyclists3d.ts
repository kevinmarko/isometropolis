/**
 * 3D Cyclists & E-Scooter Commuters (`src/render3d/dynamic/cyclists3d.ts`):
 * Zero-idle-cost InstancedMesh pools gliding smoothly along continuous multi-tile bike-lane splines
 * (`hasBikeLane`, `bike_green`, painted canals/quays) with pedaling legs, varied commuter colors,
 * slope pitch, and night handlebar lamps.
 */
import * as THREE from 'three';
import type { WorldState } from '../../sim/engine.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import { computeBikeShareCoverage } from '../../sim/microMobility.ts';
import { getTerrainMeshCache } from '../../render/sprites.ts';
import type { Tile } from '../../types.ts';
import { tileBaseY } from '../coords3d.ts';
import { rgb } from '../geoKit.ts';
import { markUsedRange } from '../instanceUpload.ts';
import { isDrawbridgeBlocked } from './drawbridgeState.ts';
import { precipitationAt } from '../fx/weather3d.ts';
import { getLiveWeatherState } from '../materials3d.ts';
import { getDynamicDepthMaterial, getDynamicVehicleMaterial } from './materials.ts';
import { VehicleGeoBuilder } from './models.ts';
import { buildFilletedSpline, sampleWorldHeight, type SplinePath } from './paths.ts';
import { pedestrianCadenceFactor } from './pedestrians.ts';
import { nightLightLevel } from './vehicleLights.ts';
import type { DynamicEmitter } from './types.ts';

const CAPS = {
  cyclist: 96,
  escooter: 64,
} as const;

const WHEEL_DARK = rgb('#1f2937');
const WHITE = rgb('#ffffff');
const RIDER_HELMET = rgb('#f8fafc');
const SCOOTER_DECK = rgb('#06b6d4');
const LAMP_WHITE = rgb('#fef08a');
const TAIL_RED = rgb('#ef4444');
const SKIN = rgb('#eab696');

const COMMUTER_COLORS = [
  0x10b981, // emerald
  0x2563eb, // cobalt blue
  0xf59e0b, // amber
  0xe11d48, // crimson
  0x8b5cf6, // violet
  0x06b6d4, // cyan
  0xf97316, // tangerine
  0x14b8a6, // teal
] as const;

export interface BikeSplineRoute {
  spline: SplinePath;
  isCanal: boolean;
  isScooter: boolean;
  laneOff: number;
  riders: number;
  seed: number;
}

interface MicroPool {
  geo: THREE.BufferGeometry;
  mesh: THREE.InstancedMesh;
  swingArr: Float32Array;
  swingAttr: THREE.InstancedBufferAttribute;
  cap: number;
  count: number;
}

function buildCyclistGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  const hubSilver = rgb('#cbd5e1');
  // Circular bicycle wheels + silver hubs (wheel centers at y = 0.016)
  b.wheelX(0, 0.016, -0.044, 0.016, 0.007, WHEEL_DARK, 8);
  b.wheelX(0, 0.016, 0.044, 0.016, 0.007, WHEEL_DARK, 8);
  b.wheelX(0, 0.016, -0.044, 0.009, 0.008, hubSilver, 6);
  b.wheelX(0, 0.016, 0.044, 0.009, 0.008, hubSilver, 6);
  // Angled diamond frame: seat tube, top tube, down tube, front fork, saddle & handlebars
  b.taperedBox(0, 0.015, -0.012, 0.007, 0.008, 0.007, 0.008, 0.025, -0.005, WHITE, { t: 1 });
  b.box(0, 0.036, 0.008, 0.007, 0.006, 0.048, WHITE, { t: 1 });
  b.taperedBox(0, 0.015, 0.006, 0.007, 0.008, 0.007, 0.008, 0.024, 0.028, WHITE, { t: 1 });
  b.taperedBox(0, 0.016, 0.041, 0.009, 0.008, 0.008, 0.008, 0.030, -0.006, WHITE, { t: 1 });
  b.box(0, 0.040, -0.017, 0.013, 0.005, 0.016, WHEEL_DARK);
  b.box(0, 0.046, 0.034, 0.038, 0.007, 0.009, WHEEL_DARK);
  // Articulated pedaling legs (via aLimb + aSwing)
  b.box(-0.010, 0.012, -0.005, 0.009, 0.028, 0.011, WHEEL_DARK, { limb: [1, 0.038, -0.006] });
  b.box(0.010, 0.012, -0.005, 0.009, 0.028, 0.011, WHEEL_DARK, { limb: [-1, 0.038, -0.006] });
  // Forward-leaning commuter torso + arms gripping handlebars + visible face + sleek tapered helmet
  b.box(0, 0.042, -0.006, 0.026, 0.022, 0.022, WHITE, { t: 1 });
  b.box(0, 0.058, 0.002, 0.024, 0.018, 0.020, WHITE, { t: 1 });
  b.box(-0.014, 0.052, 0.018, 0.007, 0.007, 0.032, WHITE, { t: 1 });
  b.box(0.014, 0.052, 0.018, 0.007, 0.007, 0.032, WHITE, { t: 1 });
  b.box(0, 0.075, 0.007, 0.016, 0.014, 0.016, SKIN);
  b.taperedBox(0, 0.083, 0.006, 0.021, 0.022, 0.015, 0.016, 0.011, -0.002, RIDER_HELMET);
  // Front headlamp & rear red reflector
  b.box(0, 0.044, 0.044, 0.009, 0.009, 0.007, LAMP_WHITE, { e: 2.0 });
  b.box(0, 0.033, -0.056, 0.008, 0.008, 0.006, TAIL_RED, { e: 1.7 });
  return b.toGeometry();
}

function buildEscooterGeo(): THREE.BufferGeometry {
  const b = new VehicleGeoBuilder();
  // Grounded e-scooter tires + deck + stem + handlebars
  b.wheelX(0, 0.008, -0.032, 0.008, 0.009, WHEEL_DARK, 6);
  b.wheelX(0, 0.008, 0.032, 0.008, 0.009, WHEEL_DARK, 6);
  b.box(0, 0.011, 0, 0.024, 0.008, 0.074, SCOOTER_DECK);
  b.taperedBox(0, 0.015, 0.032, 0.009, 0.009, 0.008, 0.008, 0.068, -0.003, SCOOTER_DECK);
  b.box(0, 0.081, 0.029, 0.034, 0.007, 0.009, WHEEL_DARK);
  // Grounded rider legs/boots + standing torso + gripping arms + face + sleek helmet
  b.box(-0.006, 0.016, -0.010, 0.009, 0.028, 0.011, WHEEL_DARK);
  b.box(0.006, 0.016, 0.004, 0.009, 0.028, 0.011, WHEEL_DARK);
  b.box(0, 0.043, -0.004, 0.024, 0.036, 0.021, WHITE, { t: 1 });
  b.box(-0.013, 0.064, 0.013, 0.007, 0.007, 0.030, WHITE, { t: 1 });
  b.box(0.013, 0.064, 0.013, 0.007, 0.007, 0.030, WHITE, { t: 1 });
  b.box(0, 0.079, -0.001, 0.016, 0.013, 0.016, SKIN);
  b.taperedBox(0, 0.087, -0.002, 0.021, 0.021, 0.015, 0.016, 0.010, -0.002, RIDER_HELMET);
  // Handlebar headlamp & rear fender reflector
  b.box(0, 0.077, 0.035, 0.009, 0.009, 0.007, LAMP_WHITE, { e: 2.0 });
  b.box(0, 0.014, -0.038, 0.007, 0.007, 0.006, TAIL_RED, { e: 1.7 });
  return b.toGeometry();
}

function makePool(root: THREE.Group, name: string, geo: THREE.BufferGeometry, cap: number): MicroPool {
  const swingArr = new Float32Array(cap);
  const swingAttr = new THREE.InstancedBufferAttribute(swingArr, 1);
  swingAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('aSwing', swingAttr);

  const mesh = new THREE.InstancedMesh(geo, getDynamicVehicleMaterial(), cap);
  mesh.name = `dynamic-${name}`;
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.customDepthMaterial = getDynamicDepthMaterial();
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.setColorAt(0, new THREE.Color(0xffffff));
  if (mesh.instanceColor) mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  mesh.count = 0;
  mesh.visible = false;
  root.add(mesh);
  return { geo, mesh, swingArr, swingAttr, cap, count: 0 };
}

function isBikeTile(t: Tile | undefined): { ok: boolean; isCanal: boolean } {
  if (!t || t.isTunnel || t.tunnelTube || t.sunkenHighway) return { ok: false, isCanal: false };
  const rs = getEffectiveRoadStyle(t);
  const isCanal = (t.structure === 'canal' || t.structure === 'quay') && Boolean(t.hasBikeLane);
  const isBikeRoad =
    (t.structure === 'road' ||
      t.structure === 'bridge' ||
      t.structure === 'drawbridge' ||
      t.structure === 'pedestrian_street') &&
    (t.hasBikeLane || rs === 'bike_green');
  return { ok: isCanal || isBikeRoad, isCanal };
}

const CARDINAL: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 0],
  [0, -1],
];

/** Traces connected bike-lane tiles into continuous multi-tile spline routes. */
export function buildBikeLaneRoutes(tiles: Tile[][]): BikeSplineRoute[] {
  const h = tiles.length;
  const w = tiles[0]?.length ?? 0;
  if (h === 0 || w === 0) return [];

  const bikeMask = new Uint8Array(w * h);
  const canalMask = new Uint8Array(w * h);
  let anyBike = false;
  for (let y = 0; y < h; y++) {
    const row = tiles[y];
    for (let x = 0; x < w; x++) {
      const info = isBikeTile(row[x]);
      if (info.ok) {
        bikeMask[y * w + x] = 1;
        canalMask[y * w + x] = info.isCanal ? 1 : 0;
        anyBike = true;
      }
    }
  }
  if (!anyBike) return [];

  const bikeShareCov = computeBikeShareCoverage(tiles);
  const meshCache = getTerrainMeshCache();
  const visited = new Uint8Array(w * h);
  const routes: BikeSplineRoute[] = [];

  const traceFrom = (sx: number, sy: number): void => {
    const chain: Array<{ x: number; y: number }> = [{ x: sx, y: sy }];
    visited[sy * w + sx] = 1;
    let cx = sx;
    let cy = sy;
    let prevDx = 0;
    let prevDy = 0;

    while (chain.length < 48) {
      let bestX = -1;
      let bestY = -1;
      let bestScore = -1;
      for (const [dx, dy] of CARDINAL) {
        const nx = cx + dx;
        const ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        const nIdx = ny * w + nx;
        if (!bikeMask[nIdx] || visited[nIdx]) continue;
        const straight = dx === prevDx && dy === prevDy ? 2 : 1;
        if (straight > bestScore) {
          bestScore = straight;
          bestX = nx;
          bestY = ny;
        }
      }
      if (bestX < 0) break;
      visited[bestY * w + bestX] = 1;
      prevDx = bestX - cx;
      prevDy = bestY - cy;
      cx = bestX;
      cy = bestY;
      chain.push({ x: cx, y: cy });
    }

    const rawXZ: Array<readonly [number, number]> = [];
    const ys: number[] = [];
    let canalCount = 0;
    let scooterCount = 0;

    if (chain.length === 1) {
      const p = chain[0];
      const t = tiles[p.y][p.x];
      const nN = tiles[p.y - 1]?.[p.x];
      const nS = tiles[p.y + 1]?.[p.x];
      const axisNS = Boolean(
        (nN && (nN.hasBikeLane || nN.structure === 'road' || nN.structure === 'canal' || nN.structure === 'quay')) ||
          (nS && (nS.hasBikeLane || nS.structure === 'road' || nS.structure === 'canal' || nS.structure === 'quay'))
      );
      rawXZ.push(axisNS ? [p.x + 0.5, p.y + 0.08] : [p.x + 0.08, p.y + 0.5]);
      rawXZ.push(axisNS ? [p.x + 0.5, p.y + 0.92] : [p.x + 0.92, p.y + 0.5]);
      if (canalMask[p.y * w + p.x]) {
        const cy0 = tileBaseY(t) + 0.067;
        ys.push(cy0, cy0);
        canalCount = 1;
      }
      if (bikeShareCov[p.y * w + p.x] === 1) scooterCount = 1;
    } else {
      for (let i = 0; i < chain.length; i++) {
        const p = chain[i];
        const t = tiles[p.y][p.x];
        rawXZ.push([p.x + 0.5, p.y + 0.5]);
        if (canalMask[p.y * w + p.x]) {
          canalCount++;
          ys.push(tileBaseY(t) + 0.067);
        } else {
          const hs = sampleWorldHeight(meshCache, tiles, p.x + 0.5, p.y + 0.5, 'surface', undefined, true);
          ys.push(hs.y + 0.005);
        }
        if (bikeShareCov[p.y * w + p.x] === 1) scooterCount++;
      }
    }

    const first = chain[0];
    const last = chain[chain.length - 1];
    const isClosed =
      chain.length >= 4 && Math.abs(first.x - last.x) + Math.abs(first.y - last.y) === 1;
    const isCanal = canalCount > chain.length * 0.5;
    const spline = buildFilletedSpline(
      rawXZ,
      meshCache,
      tiles,
      'surface',
      isClosed,
      0.24,
      ys.length === rawXZ.length ? ys : undefined,
      true
    );
    const firstTile = tiles[chain[0].y][chain[0].x];
    const laneOff = firstTile?.structure === 'quay' ? 0.03 : isCanal ? 0.42 : 0.24;
    const riders = Math.max(1, Math.min(8, Math.ceil(chain.length / 2.5)));
    routes.push({
      spline,
      isCanal,
      isScooter: scooterCount > chain.length * 0.45,
      laneOff,
      riders,
      seed: sx * 31 + sy * 97,
    });
  };

  // Prefer starting at degree-1 endpoints so multi-tile corridors trace end-to-end
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (!bikeMask[idx] || visited[idx]) continue;
        if (pass === 0) {
          let deg = 0;
          for (const [dx, dy] of CARDINAL) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx >= 0 && ny >= 0 && nx < w && ny < h && bikeMask[ny * w + nx]) deg++;
          }
          if (deg > 1) continue;
        }
        traceFrom(x, y);
      }
    }
  }

  return routes;
}

export class Cyclists3D {
  public readonly group = new THREE.Group();
  private readonly cyclistPool: MicroPool;
  private readonly scooterPool: MicroPool;
  private routes: BikeSplineRoute[] = [];
  private lastTilesRef: WorldState['tiles'] | null = null;
  private lastScanTick = -1;
  private lastDirty = -1;
  private lastTimeSec = -1;
  private rideClock = 0;
  private disposed = false;

  private readonly _sample = new Float64Array(6);
  private readonly _pos = new THREE.Vector3();
  private readonly _euler = new THREE.Euler();
  private readonly _quat = new THREE.Quaternion();
  private readonly _scale = new THREE.Vector3(1.18, 1.18, 1.18);
  private readonly _mat = new THREE.Matrix4();
  private readonly _col = new THREE.Color();

  constructor(parent: THREE.Scene | THREE.Group) {
    this.group.name = 'cyclists3d';
    parent.add(this.group);
    this.cyclistPool = makePool(this.group, 'cyclist', buildCyclistGeo(), CAPS.cyclist);
    this.scooterPool = makePool(this.group, 'escooter', buildEscooterGeo(), CAPS.escooter);
  }

  public getRouteCount(): number {
    return this.routes.length;
  }

  public invalidate(): void {
    this.lastTilesRef = null;
    this.lastDirty = -1;
  }

  public update(
    state: WorldState,
    timeSec: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter?: DynamicEmitter,
    nightFactor = 0,
    dt?: number
  ): void {
    if (this.disposed) return;
    this.cyclistPool.count = 0;
    this.scooterPool.count = 0;

    const stepDt =
      dt !== undefined && Number.isFinite(dt)
        ? Math.min(0.1, Math.max(0, dt))
        : this.lastTimeSec >= 0 && Number.isFinite(timeSec)
          ? Math.min(0.1, Math.max(0, timeSec - this.lastTimeSec))
          : 0;
    this.lastTimeSec = Number.isFinite(timeSec) ? timeSec : 0;

    if (cullR <= 0) {
      this.cyclistPool.mesh.count = 0;
      this.cyclistPool.mesh.visible = false;
      this.scooterPool.mesh.count = 0;
      this.scooterPool.mesh.visible = false;
      return;
    }

    const dirtyVer = state.structureDirtyVersion ?? state.renderDirtyVersion ?? 0;
    if (
      this.lastTilesRef !== state.tiles ||
      dirtyVer !== this.lastDirty ||
      Math.abs(state.totalTicks - this.lastScanTick) >= 10
    ) {
      this.lastTilesRef = state.tiles;
      this.lastDirty = dirtyVer;
      this.lastScanTick = state.totalTicks;
      this.routes = buildBikeLaneRoutes(state.tiles);
    }

    if (this.routes.length === 0) {
      this.cyclistPool.mesh.count = 0;
      this.cyclistPool.mesh.visible = false;
      this.scooterPool.mesh.count = 0;
      this.scooterPool.mesh.visible = false;
      return;
    }

    const tiles = state.tiles;
    const cull2 = cullR * cullR;
    const lightLevel = nightLightLevel(nightFactor);
    const liveWx = getLiveWeatherState();
    const precip = precipitationAt(state.weather, targetX, targetZ, 6);
    const season = state.season ?? 'Summer';
    const rainLvl = season === 'Winter' ? 0 : Math.max(precip, liveWx.rain);
    const snowLvl = season === 'Winter' ? Math.max(precip, liveWx.snow) : 0;
    const cadence = pedestrianCadenceFactor(season, nightFactor, rainLvl, snowLvl, state.activeDisaster);
    const speedMult = snowLvl > 0.2 || rainLvl > 0.4 ? Math.min(1, cadence.speedMult * 0.88) : cadence.speedMult;
    if (this.rideClock <= 0 && timeSec > 0 && stepDt === 0) {
      this.rideClock = timeSec * speedMult;
    } else {
      this.rideClock += stepDt * speedMult;
    }
    const clockBase = stepDt > 0 ? this.rideClock : timeSec * speedMult;

    for (let ri = 0; ri < this.routes.length; ri++) {
      const route = this.routes[ri];
      const spl = route.spline;
      if (spl.totalLen <= 0.05) continue;
      const baseSpeed = route.isScooter ? 0.56 : 0.48;
      const activeRiders = Math.max(cadence.streetKeep > 0.2 ? 1 : 0, Math.round(route.riders * cadence.streetKeep));
      const roundLen = spl.totalLen * 2;

      for (let k = 0; k < route.riders; k++) {
        if (k >= activeRiders) continue;
        const useScooter = route.isScooter && ((k + ri) & 1) === 0;
        const pool = useScooter ? this.scooterPool : this.cyclistPool;
        if (pool.count >= pool.cap) continue;

        let dir = 1;
        let s = 0;
        if (spl.closed) {
          s = (clockBase * baseSpeed + (k / route.riders) * spl.totalLen + route.seed * 0.17) % spl.totalLen;
        } else {
          const rawS = (clockBase * baseSpeed + (k / route.riders) * roundLen + route.seed * 0.17) % roundLen;
          dir = rawS <= spl.totalLen ? 1 : -1;
          s = dir > 0 ? rawS : roundLen - rawS;
        }

        spl.sampleAt(s, this._sample);
        const cx = this._sample[0];
        const cy = this._sample[1];
        const cz = this._sample[2];
        const tx = this._sample[3] * dir;
        const ty = this._sample[4] * dir;
        const tz = this._sample[5] * dir;

        const horiz = Math.hypot(tx, tz) || 1;
        const wx = cx + (-tz / horiz) * route.laneOff;
        const wz = cz + (tx / horiz) * route.laneOff;
        const dxC = wx - targetX;
        const dzC = wz - targetZ;
        if (dxC * dxC + dzC * dzC > cull2) continue;

        const tileX = Math.floor(wx);
        const tileY = Math.floor(wz);
        const t = tiles[tileY]?.[tileX];
        if (!t || t.sunkenHighway || t.isTunnel || t.tunnelTube || isDrawbridgeBlocked(t, tileX, tileY)) continue;

        const yaw = Math.atan2(tx, tz);
        const pitch = -Math.atan2(ty, horiz);

        const idx = pool.count++;
        this._pos.set(wx, cy, wz);
        this._euler.set(pitch, yaw, 0, 'YXZ');
        this._quat.setFromEuler(this._euler);
        this._mat.compose(this._pos, this._quat, this._scale);
        pool.mesh.setMatrixAt(idx, this._mat);
        pool.mesh.setColorAt(idx, this._col.setHex(COMMUTER_COLORS[(route.seed + k * 3 + ri) % COMMUTER_COLORS.length]));
        pool.swingArr[idx] = useScooter ? 0 : Math.sin(timeSec * 10.5 + k * 1.9 + route.seed) * 0.58;

        emitter?.emitContactShadow?.(wx, cy + 0.006, wz, tx, ty, tz, 0.12, 0.20, 0.36);
        if (lightLevel > 0.01) {
          const fw = (useScooter ? 0.038 : 0.048) * 1.18;
          const lh = (useScooter ? 0.080 : 0.048) * 1.18;
          const bw = (useScooter ? 0.042 : 0.058) * 1.18;
          const rh = (useScooter ? 0.016 : 0.035) * 1.18;
          emitter?.emitLight?.(wx + tx * fw, cy + lh, wz + tz * fw, 1.4 * lightLevel, 1.32 * lightLevel, 0.9 * lightLevel, 0.022);
          emitter?.emitLight?.(wx - tx * bw, cy + rh, wz - tz * bw, 1.2 * lightLevel, 0.18 * lightLevel, 0.14 * lightLevel, 0.015);
        }
      }
    }

    for (const p of [this.cyclistPool, this.scooterPool]) {
      p.mesh.count = p.count;
      p.mesh.visible = p.count > 0;
      if (p.count > 0) {
        markUsedRange(p.mesh.instanceMatrix, p.count);
        markUsedRange(p.swingAttr, p.count);
        if (p.mesh.instanceColor) markUsedRange(p.mesh.instanceColor, p.count);
      }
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
    this.routes = [];
    this.group.removeFromParent();
    this.group.clear();
  }
}
