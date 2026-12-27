/**
 * Live UnitAgent & continuous TransitLine rolling stock, trams, buses, vessels, wakes,
 * and curved night light trails for DynamicLayer3D.
 */
import { MAP_SIZE, Tile, TransitLine, UnitAgent, UnitRole } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import { pendingHitHp, stillDying } from '../../sim/war/hitHold.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { hash01, isWaterTile } from '../coords3d.ts';
import { bridgeTowerLayout, getBridgeSpanInfo, roadWidthSpec, surfaceRoadYAt } from '../roads/splines.ts';
import { ArchetypeId, DynamicEmitter, LayerHint, LinePose } from './types.ts';
import {
  HeightSample,
  SplinePath,
  buildFilletedSpline,
  buildSignalMask,
  clamp,
  expandCurveTilePoints,
  getRightHandLaneOffset,
  isTrafficAxisGreen,
  sampleWorldHeight,
} from './paths.ts';
import { CarOccupancy } from './carOccupancy.ts';
import { BUS_LOOKAHEAD, BusHold, busRateTarget, busStopsForSignal, makeBusHold, stepBusHold } from './busHold.ts';
import { WALK_LOOKS, packPersonTint } from './peopleLook.ts';
import { TURN_LOOKAHEAD, VEHICLE_LIGHTS, VehicleLightSpec, isBraking, nextBrakeHold, turnSignalSide } from './vehicleLights.ts';
import { emitVehicleLights } from './traffic.ts';
import { emitEmergencyBar, isRespondingUnit } from './emergencyLights.ts'; // [review-fix]
import { RAIL_HEAD_Y, RAIL_TRACK_OFFSET, TRAM_TRACK_OFFSET, railHeadLiftAt, railTrackFactorAt } from '../roads/railGeom.ts';
import { isElRailRamp } from '../../sim/elRailRamps.ts';
import {
  CAR_LENGTH,
  ConsistCar,
  ServiceProfile,
  TRANSIT_MODE_SPECS,
  buildServiceProfile,
  buildStopList,
  consistFor,
  isRailMode,
  makeServiceSample,
  metroComesUp,
  planLineRoute,
  projectOntoPolyline,
  sampleServiceProfile,
  transitLineColorHex,
  railUnderDeckTiles,
} from './transitService.ts';

interface UnitTrack {
  hx: number;
  hz: number;
  lastX: number;
  lastZ: number;
  lastAnimPhase: number;
  wakeActive: number;
  lastSeenStamp: number;
  /** Circular history of world positions [x0,y0,z0,...] for curved night trails */
  hist: Float32Array;
  histHead: number;
  histCount: number;
  histAccum: number;
}

const ARCH_MAP: Partial<Record<UnitRole, ArchetypeId>> = {
  bus: 'bus',
  tram: 'tram',
  fire_engine: 'fire_engine',
  police_car: 'police_car',
  medic_cart: 'medic_cart',
  // [feat-budget-emergency]
  repair_crew: 'repair_crew',
  // [/feat-budget-emergency]
  hearse: 'hearse',
  sanitation_truck: 'sanitation_truck',
  dump_truck: 'dump_truck',
  school_bus: 'school_bus',
  delivery_van: 'delivery_van',
  ferry: 'ferry',
  cargo_ship: 'cargo_ship',
  boat: 'boat',
  airship: 'airship',
};

function isCanalWaterTile(t: Tile | undefined | null): boolean {
  return (
    !!t &&
    t.elevation > 0 &&
    t.terrain !== 'lava' &&
    (t.structure === 'canal' || t.structure === 'drawbridge' || (t.structure === 'rail_bridge' && Boolean(t.underCanal)))
  );
}

function isBlockedWaterBridgeRaw(
  tiles: Tile[][],
  tx: number,
  ty: number,
  strictTowers: boolean,
  allowCanal = false
): boolean {
  const t = tiles[ty]?.[tx];
  if (!t || (!isWaterTile(t) && !(allowCanal && isCanalWaterTile(t)))) return true;
  if (
    t.structure === 'dock' ||
    t.structure === 'ferry_terminal' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'quay' ||
    t.structure === 'sea_fort' ||
    t.structure === 'poseidon_harbor'
  ) {
    return true;
  }
  if (t.structure === 'drawbridge' && !t.drawbridgeOpen) return true;
  if (allowCanal && t.structure === 'rail_bridge' && Boolean(t.underCanal)) return false;
  if (t.structure === 'bridge' || t.structure === 'rail_bridge') {
    if (t.bridgeKind === 'causeway' || t.bridgeKind === 'wooden_trestle' || t.bridgeKind === 'covered_bridge') return true;
    if (strictTowers) {
      if (t.bridgeKind === 'stone_arch') return true;
      const info = getBridgeSpanInfo(tiles, tx, ty);
      // Tower-bearing kinds (suspension, steel arch, cantilever, cable-stayed) block exactly the tiles their emitter
      // stands a tower / pylon / river pier on; other kinds keep the generic span-info tower slots.
      const layout = bridgeTowerLayout(t.bridgeKind, info.spanLen, t.structure === 'rail_bridge');
      if ((layout ? layout.pierTiles : info.towerIndices).includes(info.indexInSpan)) return true;
      if ((info.isStartShore && info.indexInSpan === 0) || (info.isEndShore && info.indexInSpan === info.spanLen - 1)) {
        return true;
      }
    }
  }
  return false;
}

/*
 * Per-search memo of isBlockedWaterBridge. A water route search asks about the same tile many times (every neighbour
 * of every expanded tile, the diagonal corner tests, then the line-of-sight smoothing) with the same flags and an
 * unchanged grid, so inside runWaterAStar each tile is judged once. Reads go through the same tiles, so the set of
 * tiles a search touches (the spline footprint recorder watches it) is unchanged. Outside a search the memo is off.
 */
const WB_N = MAP_SIZE * MAP_SIZE;
const WB_STAMP = new Uint32Array(WB_N);
const WB_BLOCKED = new Uint8Array(WB_N);
let wbSearchStamp = 0;
let wbActive = false;

function isBlockedWaterBridge(
  tiles: Tile[][],
  tx: number,
  ty: number,
  strictTowers: boolean,
  allowCanal = false
): boolean {
  if (!wbActive || tx < 0 || ty < 0 || tx >= MAP_SIZE || ty >= MAP_SIZE) {
    return isBlockedWaterBridgeRaw(tiles, tx, ty, strictTowers, allowCanal);
  }
  const idx = ty * MAP_SIZE + tx;
  if (WB_STAMP[idx] === wbSearchStamp) return WB_BLOCKED[idx] === 1;
  const b = isBlockedWaterBridgeRaw(tiles, tx, ty, strictTowers, allowCanal);
  WB_STAMP[idx] = wbSearchStamp;
  WB_BLOCKED[idx] = b ? 1 : 0;
  return b;
}

export function isNavigableWaterForVessel(tiles: Tile[][], wx: number, wz: number): boolean {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (wx < 0 || wx >= MAP_SIZE || wz < 0 || wz >= MAP_SIZE) return false;
  const tx = Math.floor(wx);
  const ty = Math.floor(wz);
  const t = tiles[ty]?.[tx];
  if (!t || !isWaterTile(t)) return false;
  return !isBlockedWaterBridge(tiles, tx, ty, true, false);
}

export function isFerryNavigableForLine(tiles: Tile[][], wx: number, wz: number): boolean {
  if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (wx < 0 || wx >= MAP_SIZE || wz < 0 || wz >= MAP_SIZE) return false;
  const tx = Math.floor(wx);
  const ty = Math.floor(wz);
  return !isBlockedWaterBridge(tiles, tx, ty, true, true);
}

function isVesselHullNavigable(
  tiles: Tile[][],
  px: number,
  pz: number,
  dx: number,
  dz: number,
  clearance: number,
  allowCanal = false
): boolean {
  const check = allowCanal ? isFerryNavigableForLine : isNavigableWaterForVessel;
  if (!check(tiles, px, pz)) return false;
  const hLen = Math.hypot(dx, dz) || 1;
  const ndx = dx / hLen;
  const ndz = dz / hLen;
  return (
    check(tiles, px + ndx * clearance, pz + ndz * clearance) &&
    check(tiles, px - ndx * clearance, pz - ndz * clearance)
  );
}

function findNearestWaterCoord(tiles: Tile[][], cx: number, cy: number, allowCanal = false): { x: number; y: number } | null {
  const sx = clamp(Math.floor(cx), 0, MAP_SIZE - 1);
  const sy = clamp(Math.floor(cy), 0, MAP_SIZE - 1);
  if (!isBlockedWaterBridge(tiles, sx, sy, true, allowCanal)) return { x: sx, y: sy };
  for (let r = 1; r <= 4; r++) {
    let best: { x: number; y: number } | null = null;
    let bestD2 = Infinity;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = sx + dx;
        const ny = sy + dy;
        if (nx < 0 || nx >= MAP_SIZE || ny < 0 || ny >= MAP_SIZE) continue;
        if (!isBlockedWaterBridge(tiles, nx, ny, true, allowCanal)) {
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = { x: nx, y: ny };
          }
        }
      }
    }
    if (best) return best;
  }
  return null;
}

function hasWaterLineOfSight(
  tiles: Tile[][],
  ax: number,
  az: number,
  bx: number,
  bz: number,
  strictTowers: boolean,
  allowCanal = false
): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  if (dist < 1e-4) return true;
  const steps = Math.max(2, Math.ceil(dist * 4));
  const rx = -(bz - az) / dist;
  const rz = (bx - ax) / dist;
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const x = ax + (bx - ax) * u;
    const z = az + (bz - az) * u;
    const tx = clamp(Math.floor(x), 0, MAP_SIZE - 1);
    const ty = clamp(Math.floor(z), 0, MAP_SIZE - 1);
    if (isBlockedWaterBridge(tiles, tx, ty, strictTowers, allowCanal)) return false;
    // Check lateral hull clearance (±0.28) so chords don't clip shorelines or piers
    for (const side of [-0.28, 0.28]) {
      const lx = clamp(Math.floor(x + rx * side), 0, MAP_SIZE - 1);
      const lz = clamp(Math.floor(z + rz * side), 0, MAP_SIZE - 1);
      if (isBlockedWaterBridge(tiles, lx, lz, strictTowers, allowCanal)) return false;
    }
  }
  return true;
}

/** Scratch for runWaterAStar: valid where the stamp matches the current search, so a call allocates and clears nothing. */
const WA_G = new Float32Array(WB_N);
const WA_PARENT = new Int32Array(WB_N);
const WA_G_STAMP = new Uint32Array(WB_N);
const WA_CLOSED = new Uint32Array(WB_N);
const WA_PEN = new Float64Array(WB_N);
const WA_PEN_STAMP = new Uint32Array(WB_N);
const WA_HEAP_IDX: number[] = [];
const WA_HEAP_F: number[] = [];
const WA_DX = [1, -1, 0, 0, 1, -1, 1, -1];
const WA_DY = [0, 0, 1, -1, 1, 1, -1, -1];
const WA_COST = [1, 1, 1, 1, Math.SQRT2, Math.SQRT2, Math.SQRT2, Math.SQRT2];

function runWaterAStar(
  tiles: Tile[][],
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  strictTowers: boolean,
  allowCanal = false
): Array<readonly [number, number]> | null {
  if (++wbSearchStamp >= 0xfffffffe) {
    WB_STAMP.fill(0);
    WA_G_STAMP.fill(0);
    WA_CLOSED.fill(0);
    WA_PEN_STAMP.fill(0);
    wbSearchStamp = 1;
  }
  const stamp = wbSearchStamp;
  wbActive = true;
  try {
    return runWaterAStarScoped(tiles, sx, sy, gx, gy, strictTowers, allowCanal, stamp);
  } finally {
    wbActive = false;
  }
}

function runWaterAStarScoped(
  tiles: Tile[][],
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  strictTowers: boolean,
  allowCanal: boolean,
  stamp: number
): Array<readonly [number, number]> | null {
  const N = MAP_SIZE;
  const total = N * N;
  const gScore = WA_G;
  const parent = WA_PARENT;

  // Binary min-heap of [f, idx]
  const heapIdx = WA_HEAP_IDX;
  const heapF = WA_HEAP_F;
  heapIdx.length = 0;
  heapF.length = 0;
  const pushHeap = (idx: number, f: number): void => {
    let i = heapIdx.length;
    heapIdx.push(idx);
    heapF.push(f);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapF[p] <= f) break;
      heapIdx[i] = heapIdx[p];
      heapF[i] = heapF[p];
      i = p;
    }
    heapIdx[i] = idx;
    heapF[i] = f;
  };
  const popHeap = (): number => {
    const top = heapIdx[0];
    const lastIdx = heapIdx.pop()!;
    const lastF = heapF.pop()!;
    if (heapIdx.length > 0) {
      let i = 0;
      const n = heapIdx.length;
      while (true) {
        const l = i * 2 + 1;
        const r = l + 1;
        let sm = i;
        if (l < n && heapF[l] < lastF) sm = l;
        if (r < n && heapF[r] < (sm === i ? lastF : heapF[sm])) sm = r;
        if (sm === i) break;
        heapIdx[i] = heapIdx[sm];
        heapF[i] = heapF[sm];
        i = sm;
      }
      heapIdx[i] = lastIdx;
      heapF[i] = lastF;
    }
    return top;
  };

  const startIdx = sy * N + sx;
  const goalIdx = gy * N + gx;
  WA_G_STAMP[startIdx] = stamp;
  gScore[startIdx] = 0;
  parent[startIdx] = -1;
  pushHeap(startIdx, Math.hypot(gx - sx, gy - sy));

  let found = false;
  let expanded = 0;
  while (heapIdx.length > 0 && expanded++ < total) {
    const cur = popHeap();
    if (cur === goalIdx) {
      found = true;
      break;
    }
    if (WA_CLOSED[cur] === stamp) continue;
    WA_CLOSED[cur] = stamp;
    const cx = cur % N;
    const cy = (cur / N) | 0;
    const curG = gScore[cur];

    for (let d = 0; d < 8; d++) {
      const dx = WA_DX[d];
      const dy = WA_DY[d];
      const nx = cx + dx;
      const ny = cy + dy;
      if (nx < 0 || nx >= N || ny < 0 || ny >= N) continue;
      const nIdx = ny * N + nx;
      if (WA_CLOSED[nIdx] === stamp) continue;
      if (isBlockedWaterBridge(tiles, nx, ny, strictTowers, allowCanal)) continue;
      // Prevent diagonal corner-cutting across land or piers
      if (dx !== 0 && dy !== 0) {
        if (
          isBlockedWaterBridge(tiles, cx + dx, cy, strictTowers, allowCanal) ||
          isBlockedWaterBridge(tiles, cx, cy + dy, strictTowers, allowCanal)
        ) {
          continue;
        }
      }

      // Shoreline clearance penalty so vessels prefer open water away from beaches/quays (one value per tile)
      let penalty: number;
      if (WA_PEN_STAMP[nIdx] === stamp) {
        penalty = WA_PEN[nIdx];
      } else {
        penalty = 0;
        if (
          !isWaterTile(tiles[ny - 1]?.[nx]) ||
          !isWaterTile(tiles[ny + 1]?.[nx]) ||
          !isWaterTile(tiles[ny]?.[nx - 1]) ||
          !isWaterTile(tiles[ny]?.[nx + 1])
        ) {
          penalty += 2.2;
        }
        const nt = tiles[ny][nx];
        if (nt.structure === 'bridge' || nt.structure === 'rail_bridge') {
          penalty += strictTowers ? 1.5 : 40;
        }
        WA_PEN[nIdx] = penalty;
        WA_PEN_STAMP[nIdx] = stamp;
      }

      const ng = curG + WA_COST[d] + penalty;
      if (WA_G_STAMP[nIdx] !== stamp || ng < gScore[nIdx]) {
        WA_G_STAMP[nIdx] = stamp;
        gScore[nIdx] = ng;
        parent[nIdx] = cur;
        pushHeap(nIdx, ng + Math.hypot(gx - nx, gy - ny));
      }
    }
  }

  if (!found) return null;
  const raw: Array<readonly [number, number]> = [];
  let p = goalIdx;
  while (p !== -1) {
    const px = p % N;
    const py = (p / N) | 0;
    raw.push([px + 0.5, py + 0.5]);
    p = parent[p];
  }
  raw.reverse();
  if (raw.length <= 2) return raw;

  // String-pull / smooth grid path into clean maritime chords
  const smoothed: Array<readonly [number, number]> = [raw[0]];
  let i = 0;
  while (i < raw.length - 1) {
    let farthest = i + 1;
    for (let j = raw.length - 1; j > i + 1; j--) {
      if (hasWaterLineOfSight(tiles, raw[i][0], raw[i][1], raw[j][0], raw[j][1], strictTowers, allowCanal)) {
        farthest = j;
        break;
      }
    }
    smoothed.push(raw[farthest]);
    i = farthest;
  }
  return smoothed;
}

export function findWaterRoute(
  tiles: Tile[][],
  from: { x: number; y: number },
  to: { x: number; y: number },
  allowCanal = false
): Array<readonly [number, number]> {
  const s = findNearestWaterCoord(tiles, from.x, from.y, allowCanal);
  const g = findNearestWaterCoord(tiles, to.x, to.y, allowCanal);
  if (!s || !g) return [];
  return (
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, true, allowCanal) ??
    runWaterAStar(tiles, s.x, s.y, g.x, g.y, false, allowCanal) ??
    []
  );
}

function isValidFerryPath(tiles: Tile[][], path: Array<{ x: number; y: number }> | undefined): boolean {
  if (!path || path.length < 2) return false;
  for (let i = 0; i < path.length; i++) {
    const px = path[i].x + 0.5;
    const pz = path[i].y + 0.5;
    if (!isFerryNavigableForLine(tiles, px, pz)) return false;
    if (i > 0) {
      const prev = path[i - 1];
      if (!hasWaterLineOfSight(tiles, prev.x + 0.5, prev.y + 0.5, px, pz, true, true)) {
        return false;
      }
    }
  }
  return true;
}

function distToSplineXZ(px: number, pz: number, spl: SplinePath): number {
  let best2 = Infinity;
  const n = spl.count;
  for (let i = 0; i < n - 1; i++) {
    const ax = spl.xs[i];
    const az = spl.zs[i];
    const bx = spl.xs[i + 1];
    const bz = spl.zs[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const l2 = dx * dx + dz * dz;
    const t = l2 > 1e-6 ? clamp(((px - ax) * dx + (pz - az) * dz) / l2, 0, 1) : 0;
    const cx = ax + dx * t - px;
    const cz = az + dz * t - pz;
    const d2 = cx * cx + cz * cz;
    if (d2 < best2) best2 = d2;
  }
  return Math.sqrt(best2);
}

interface CachedTransitSpline {
  line: TransitLine;
  spline: SplinePath;
  layerHint: LayerHint;
  tintHex: number;
  /** AD9: stop-and-dwell service profile along the spline (consist centre arc positions). */
  profile: ServiceProfile;
  /** Cars of one vehicle, front (+s) first, offsets from the consist centre. */
  cars: ConsistCar[];
  consistLen: number;
  minS: number;
  maxS: number;
  /** Vehicles turn round at the termini (buses, ferries) rather than changing ends (trains, trams). */
  turnsAtTerminus: boolean;
  /**
   * Lines running the same route (e.g. an auto-generated station pair and a custom line over the same viaduct) share
   * one timetable: their vehicles are spaced evenly across the combined fleet so they never stack on one track.
   */
  routeKey: string;
  /** True when the line runs the canonical route backwards (its endpoints sort after the far end's). */
  reversed: boolean;
  groupBase: number;
  groupTotal: number;
  groupPhase: number;
  /** Stop arc positions (consist centre), termini first and last. */
  stops: number[];
  /** Buses: each vehicle's hold state (signals, the car ahead), carried across rebuilds by line id. */
  holds: BusHold[];
  /** Bus and tram lines: riders waiting at each stop (see StopWaiting). */
  wait: StopWaiting | null;
  /** Buses: lamp positions relative to the front car (an articulated bus has its tail lamps on the trailer). */
  lightSpec: VehicleLightSpec | null;
  /**
   * Ride: this frame's centre of each timetable vehicle (x, y, z, heading x, heading z), written before the distance
   * cull, so the camera can be sent to one that is too far away to be drawn. `poseCount` of them are in use.
   */
  poses: Float64Array;
  poseCount: number;
  /** Ride: a sim unit that serves the line without carrying its id, and the frame it was last seen in. */
  boundPose: Float64Array;
  boundStamp: number;
}

/** A bus's lamps relative to its front car; an articulated bus's tail lamps sit at the back of the trailer. */
function busLightSpec(cars: readonly ConsistCar[], length: number): VehicleLightSpec | null {
  const base = VEHICLE_LIGHTS.bus;
  if (!base || cars.length === 0) return null;
  if (cars.length === 1) return base;
  // Front car centre is `cars[0].offset` from the consist centre; the consist ends `length / 2` behind that centre
  return { ...base, rear: -(cars[0].offset + length * 0.5) + 0.002 };
}

/** Most riders drawn waiting at one stop for one direction. */
const MAX_WAITING = 6;
/** Most waiting / boarding riders drawn per frame, all lines together. */
const MAX_WAITING_DRAWN = 140;
const NOT_BOARDING = 255;
const RIDER_COATS = [0x2c3e50, 0x45494f, 0xb58a5a, 0x7a2e3a, 0xd8ccb2, 0x3d5a73, 0xd9654b, 0xe3a83a, 0x7fa36b, 0x2f8f8a, 0x6fa8d6, 0x9a5a86];

/**
 * Riders waiting at a line's stops, one group per (stop, direction it leaves in): group `k * 2 + (dir > 0 ? 1 : 0)`.
 * The crowd grows between vehicles up to a size set by the stop's boardings, then walks to the door during the dwell.
 */
interface StopWaiting {
  waiting: Float32Array;
  cap: Float32Array;
  boardStamp: Int32Array;
  boardP: Float32Array;
  boardS: Float32Array;
  boardN: Uint8Array;
  batch: Uint16Array;
  /** Kerb spot (sidewalk on the departure side), its height above the road, facing (towards the road) and along. */
  gx: Float32Array;
  gz: Float32Array;
  gyOff: Float32Array;
  fx: Float32Array;
  fz: Float32Array;
  /** Seconds between vehicles at a stop. */
  headway: number;
}

/**
 * Every tile field the spline build (route planning, ferry water routing, height sampling, bridge spans) reads.
 * A rebuild is skipped while these fields are unchanged on every tile the last build read; see
 * `TransitManager.rebuildTransitSplinesIfNeeded`. transitSplineCache.test.ts fails when the build starts reading a
 * field that is not listed here.
 */
export const SPLINE_TILE_FIELDS = [
  'structure',
  'terrain',
  'elevation',
  'elevatedDeck',
  'tunnelTube',
  'isTunnel',
  'bridgeKind',
  'bridgeGroupId',
  'hasRailCrossing',
  'underCanal',
  'hasBusStop',
  'hasTourBusStop',
  'manualStopKind',
  'roadStyle',
  'level',
  'roadDir',
  'drawbridgeOpen',
  'multiTileOrigin',
  'multiTileSize',
  'diagEdges',
  'curveGeom',
  'railCurveGeom',
  'subwayTunnel',
  'hasSubwayStation',
  'viaductHalt',
  'hasOverpass',
  'sunkenHighway',
  'parkCapStyle',
  'buildingRot',
  'intersectionControl',
] as const satisfies ReadonlyArray<keyof Tile>;

function splineFieldKey(v: unknown): string {
  if (v === undefined) return 'u';
  if (v === null) return 'n';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/**
 * The values of SPLINE_TILE_FIELDS on one tile ('' for no tile). Terrain only counts as water, deep water, lava or
 * land: the build only tests for those (isWaterTile, the el-rail ramp test), and land terrain changes all the time
 * (grass regrowing into forest under a viaduct, scorched land recovering).
 */
export function splineTileKey(t: Tile | undefined): string {
  if (!t) return '';
  let key = '';
  for (let i = 0; i < SPLINE_TILE_FIELDS.length; i++) {
    const f = SPLINE_TILE_FIELDS[i];
    if (f === 'terrain') {
      const tr = t.terrain;
      key += (tr === 'water' || tr === 'deep_water' || tr === 'lava' ? tr : 'land') + '|';
    } else {
      key += splineFieldKey(t[f]) + '|';
    }
  }
  return key;
}

/**
 * The terrain mesh values the spline height sampling reads for each footprint tile: its pad flag and its four corner
 * heights (coords3d.ts tileCornerHeights, which groundHeightAt and the road / bridge deck heights go through). A
 * height sample only reads these for the tile under it, and that tile is read through the grid too, so it is in the
 * footprint. `mesh.geoVersion` moves with any building pad anywhere, so it cannot key this on its own.
 */
function readFootprintMesh(footprint: readonly number[], mesh: TerrainMeshCache): Float64Array {
  const out = new Float64Array(footprint.length * 5);
  const N = mesh.size;
  const S = mesh.stride;
  for (let i = 0; i < footprint.length; i++) {
    const x = footprint[i] & 0xffff;
    const y = footprint[i] >>> 16;
    const o = i * 5;
    if (x >= N || y >= N) {
      out[o] = -1;
      continue;
    }
    out[o] = mesh.isPad[y * N + x];
    out[o + 1] = mesh.vertexH[y * S + x];
    out[o + 2] = mesh.vertexH[y * S + x + 1];
    out[o + 3] = mesh.vertexH[(y + 1) * S + x + 1];
    out[o + 4] = mesh.vertexH[(y + 1) * S + x];
  }
  return out;
}

const isIndexKey = (p: string | symbol): p is string => {
  if (typeof p !== 'string' || p.length === 0) return false;
  const c = p.charCodeAt(0);
  return c >= 48 && c <= 57;
};

/**
 * A view of `tiles` that records which tiles are read through it (packed `y * 65536 + x`): a plain array of row
 * proxies, so only the `row[x]` access goes through a trap. Only used while the splines are built, so the footprint
 * is exact whatever helper reads the grid.
 */
const FOOTPRINT_MARK = new Uint32Array(MAP_SIZE * MAP_SIZE);
let footprintMarkStamp = 0;

function recordingTileGrid(tiles: Tile[][], read: number[]): Tile[][] {
  footprintMarkStamp++;
  if (footprintMarkStamp >= 0xfffffffe) {
    FOOTPRINT_MARK.fill(0);
    footprintMarkStamp = 1;
  }
  const stamp = footprintMarkStamp;
  const seenOther = new Set<number>(); // tiles outside MAP_SIZE x MAP_SIZE (never in a real world)
  const view: Tile[][] = new Array(tiles.length);
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    if (!row) {
      view[y] = row;
      continue;
    }
    const rowBase = y * 65536;
    const markBase = y * MAP_SIZE;
    view[y] = new Proxy(row, {
      get(rowTarget, q, rowReceiver) {
        if (!isIndexKey(q)) return Reflect.get(rowTarget, q, rowReceiver);
        const x = Number(q);
        if (x < rowTarget.length) {
          if (x < MAP_SIZE && y < MAP_SIZE) {
            if (FOOTPRINT_MARK[markBase + x] !== stamp) {
              FOOTPRINT_MARK[markBase + x] = stamp;
              read.push(rowBase + x);
            }
          } else if (!seenOther.has(rowBase + x)) {
            seenOther.add(rowBase + x);
            read.push(rowBase + x);
          }
        }
        return rowTarget[x];
      },
    });
  }
  return view;
}

/** Distance over which a train / tram crosses from its running track to the centreline at a terminus. */
const TERMINUS_CROSSOVER = 0.9;

const TRAIL_SLOTS = 9;

function parseHexColor(hex: string | undefined, fallback: number): number {
  if (!hex || !hex.startsWith('#')) return fallback;
  const n = Number.parseInt(hex.slice(1), 16);
  return Number.isFinite(n) ? n : fallback;
}

function is3DRenderedUnitRole(role: UnitRole): boolean {
  return (
    role === 'bus' ||
    role === 'tour_bus' ||
    role === 'tram' ||
    role === 'train' ||
    role === 'freight_train' ||
    role === 'fire_engine' ||
    role === 'police_car' ||
    role === 'medic_cart' ||
    // [feat-budget-emergency]
    role === 'repair_crew' ||
    // [/feat-budget-emergency]
    role === 'hearse' ||
    role === 'sanitation_truck' ||
    role === 'dump_truck' ||
    role === 'school_bus' ||
    role === 'delivery_van' ||
    role === 'ferry' ||
    role === 'cargo_ship' ||
    role === 'boat' ||
    role === 'airship'
  );
}

/**
 * A train on track that runs under a viaduct is drawn on the ground ('surface'), not on the deck above it.
 * `under` holds the tile indices where it does that: its line's, or a free-roaming train's own (`railUnder`).
 */
function railHintAt(x: number, z: number, under: ReadonlySet<number> | undefined, own?: readonly number[]): LayerHint {
  const idx = Math.floor(z) * MAP_SIZE + Math.floor(x);
  return under?.has(idx) || own?.includes(idx) ? 'surface' : 'rail';
}

/** Sim units drawn as vehicles (here, or by the water-taxi and cruise layers on the same water). */
export function isVehicleRole(role: UnitRole): boolean {
  return role === 'water_taxi' || role === 'cruise_ship' || is3DRenderedUnitRole(role);
}

function getUnitLayerHint(u: UnitAgent, t: Tile | undefined): LayerHint {
  if (u.role === 'ferry' || u.role === 'cargo_ship' || u.role === 'boat' || u.role === 'water_taxi' || u.role === 'cruise_ship') return 'water';
  if (u.role === 'airship') return 'air';
  if (u.role === 'train' || u.role === 'freight_train') return 'rail';
  if (u.role === 'tram') return 'surface';
  if (t?.elevatedDeck?.kind === 'highway' && t.structure === 'none') return 'elevated';
  return 'surface';
}

export class TransitManager {
  private readonly unitTracks = new Map<number, UnitTrack>();
  private transitSplines: CachedTransitSpline[] = [];
  private lastLineCount = -1;
  private lastLinesVersion = -1;
  private lastDirtyVersion = -1;
  private lastStateRef: WorldState | null = null;
  private lastTilesRef: unknown = null;
  private lastMeshRef: TerrainMeshCache | null = null;
  private lastMeshGeoVersion = -1;
  /** Per line: its `overcrowded` flag at the last build. See `crowdingUnchanged`. */
  private lastCrowding = new Uint8Array(0);
  /** Tiles the last spline build read (packed `y * 65536 + x`) and their `splineTileKey` at that time. */
  private footprint: number[] = [];
  private footprintKeys: string[] = [];
  /** Per footprint tile, the terrain mesh values the height sampling reads (see `readFootprintMesh`). */
  private footprintMesh: Float64Array = new Float64Array(0);
  private frameStamp = 0;

  private readonly sampleOut = new Float64Array(6);
  private readonly carSampleOut = new Float64Array(6);
  /** This frame's drawn bus sections (rear end, heading, speed) so road cars queue behind buses. */
  public readonly busOccupancy = new CarOccupancy(256);
  private readonly trailPts = new Float32Array(TRAIL_SLOTS * 3);
  private readonly heightScratch: HeightSample = { y: 0, hidden: false };
  private readonly aimScratch: HeightSample = { y: 0, hidden: false };
  private readonly unitLightState = { brakeHold: 0, signalPhase: 0 };
  private readonly lineUnitCounts = new Map<string, number>();
  private readonly lineTint = new Map<string, number>();
  /** Rail lines that run under a viaduct somewhere: line id to the tiles where they stay on the ground. */
  private readonly lineUnderDeck = new Map<string, Set<number>>();
  private readonly svc = makeServiceSample();
  /** The built lines by id, and the one pose object `lineVehiclePose` hands out (no garbage while riding). */
  private readonly splineByLine = new Map<string, CachedTransitSpline>();
  private readonly poseOut: LinePose = { x: 0, y: 0, z: 0, hx: 1, hz: 0 };
  /** Bus hold states by line id (see CachedTransitSpline.holds). */
  private readonly busHolds = new Map<string, BusHold[]>();
  private readonly signalMask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  private signalTilesRef: unknown = null;
  private signalDirtyVersion = -1;
  private waitingDrawn = 0;

  /**
   * Where vehicle `vehicleIdx` of a line was in the last frame, drawn or not; null when the line has no such vehicle
   * in this layer (an underground metro, a ferry line past the drawn ones, a line run by sim units with its id).
   * The same object is returned every time: read it before the next call.
   */
  public lineVehiclePose(lineId: string, vehicleIdx: number): LinePose | null {
    if (this.lastStateRef === null) return null;
    const ts = this.splineByLine.get(lineId);
    if (!ts || vehicleIdx < 0) return null;
    let from: Float64Array;
    let o = 0;
    if (vehicleIdx < ts.poseCount) {
      from = ts.poses;
      o = vehicleIdx * 5;
    } else if (vehicleIdx === 0 && ts.boundStamp === this.frameStamp) {
      from = ts.boundPose;
    } else {
      return null;
    }
    const p = this.poseOut;
    p.x = from[o];
    p.y = from[o + 1];
    p.z = from[o + 2];
    p.hx = from[o + 3];
    p.hz = from[o + 4];
    return p;
  }

  /** The layer a vehicle unit is drawn on: a train running under a viaduct stays on the ground. */
  private unitLayer(u: UnitAgent, t: Tile | undefined): LayerHint {
    const hint = getUnitLayerHint(u, t);
    if (hint !== 'rail') return hint;
    return u.lineId !== undefined ? railHintAt(u.x, u.y, this.lineUnderDeck.get(u.lineId)) : railHintAt(u.x, u.y, undefined, u.railUnder);
  }

  /** The height vehicle unit `u` is drawn at, whether it was in view last frame or not. */
  public unitDrawnHeight(mesh: TerrainMeshCache, tiles: Tile[][], u: UnitAgent): number {
    const t = tiles[clamp(Math.floor(u.y), 0, MAP_SIZE - 1)]?.[clamp(Math.floor(u.x), 0, MAP_SIZE - 1)];
    const track = this.unitTracks.get(u.id);
    const heading: readonly [number, number] = track ? [track.hx, track.hz] : [u.tx - u.x, u.ty - u.y];
    return sampleWorldHeight(mesh, tiles, u.x, u.y, this.unitLayer(u, t), this.aimScratch, heading).y;
  }

  /** Records a timetable vehicle's centre from `sampleOut` (position, tangent) for `lineVehiclePose`. */
  private recordPose(ts: CachedTransitSpline, v: number, dir: number, mesh: TerrainMeshCache, tiles: Tile[][]): void {
    const o = v * 5;
    if (o + 5 > ts.poses.length) return;
    const at = this.sampleOut;
    const hl = Math.hypot(at[3], at[5]) || 1;
    ts.poses[o] = at[0];
    ts.poses[o + 1] = at[1];
    ts.poses[o + 2] = at[2];
    ts.poses[o + 3] = (at[3] / hl) * dir;
    ts.poses[o + 4] = (at[5] / hl) * dir;
    ts.poseCount = v + 1;
    // The spline runs on the deck even where the line stays on the ground below it
    const under = this.lineUnderDeck.get(ts.line.id);
    if (under) {
      sampleWorldHeight(mesh, tiles, at[0], at[2], railHintAt(at[0], at[2], under), this.heightScratch);
      if (!this.heightScratch.hidden) ts.poses[o + 1] = this.heightScratch.y;
    }
  }

  public invalidate(): void {
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastMeshRef = null;
    this.lastDirtyVersion = -1;
    this.lastLinesVersion = -1;
  }

  public dispose(): void {
    this.unitTracks.clear();
    this.transitSplines.length = 0;
    this.splineByLine.clear();
    this.lineUnitCounts.clear();
    this.busHolds.clear();
    this.signalTilesRef = null;
    this.lastStateRef = null;
    this.lastTilesRef = null;
    this.lastMeshRef = null;
    this.lastDirtyVersion = -1;
    this.lastLinesVersion = -1;
    this.footprint = [];
    this.footprintKeys = [];
    this.footprintMesh = new Float64Array(0);
  }

  /**
   * The traffic solver sets `overcrowded` on the lines after evaluateCitySystems has compared them for
   * `transitLinesVersion`, so a crowding change alone does not move the version; the bus consist (articulated or not)
   * depends on it, so it is compared here, every frame (one flag per line).
   */
  private crowdingUnchanged(lines: readonly TransitLine[]): boolean {
    const prev = this.lastCrowding;
    if (prev.length !== lines.length) return false;
    for (let i = 0; i < lines.length; i++) if (prev[i] !== (lines[i].overcrowded ? 1 : 0)) return false;
    return true;
  }

  /**
   * True when every tile the last build read still has the same SPLINE_TILE_FIELDS values and the same terrain mesh
   * values under it.
   */
  private footprintUnchanged(tiles: Tile[][], mesh: TerrainMeshCache): boolean {
    const now = readFootprintMesh(this.footprint, mesh);
    const was = this.footprintMesh;
    if (now.length !== was.length) return false;
    for (let i = 0; i < now.length; i++) {
      if (now[i] !== was[i] && !(Number.isNaN(now[i]) && Number.isNaN(was[i]))) return false;
    }
    const fp = this.footprint;
    const keys = this.footprintKeys;
    for (let i = 0; i < fp.length; i++) {
      const packed = fp[i];
      if (splineTileKey(tiles[packed >>> 16]?.[packed & 0xffff]) !== keys[i]) return false;
    }
    return true;
  }

  /**
   * Rebuilds the line splines only when something they are built from changed: the world / tile grid / terrain
   * mesh objects (new game, load), the lines themselves (`transitLinesVersion`, bumped by every line edit and every
   * visible change of the auto-generated lines, the line count and the crowding flags), or, on a tile the last build
   * read, a SPLINE_TILE_FIELDS value or the terrain height under it. `renderDirtyVersion` moves on almost every sim
   * tick (any tile anywhere), so it only triggers that footprint check (a few hundred tiles), not a rebuild. It used
   * to rebuild every spline on every tick.
   */
  private rebuildTransitSplinesIfNeeded(state: WorldState, mesh: TerrainMeshCache): void {
    const lineCount = state.transitLines.length;
    // Line edits (colour, fleet, stops, consist) change no tile; WorldState.transitLinesVersion marks them
    const linesVersion = (state as { transitLinesVersion?: number }).transitLinesVersion ?? 0;
    if (
      this.lastStateRef === state &&
      this.lastLinesVersion === linesVersion &&
      this.lastTilesRef === state.tiles &&
      this.lastMeshRef === mesh &&
      this.lastLineCount === lineCount &&
      this.crowdingUnchanged(state.transitLines)
    ) {
      // The mesh can be rebuilt a frame after the tiles changed, so a height-field change re-checks too
      if (this.lastDirtyVersion === state.renderDirtyVersion && this.lastMeshGeoVersion === mesh.geoVersion) return;
      this.lastDirtyVersion = state.renderDirtyVersion;
      this.lastMeshGeoVersion = mesh.geoVersion;
      if (this.footprintUnchanged(state.tiles, mesh)) return;
    }
    this.lastStateRef = state;
    this.lastTilesRef = state.tiles;
    this.lastMeshRef = mesh;
    this.lastMeshGeoVersion = mesh.geoVersion;
    this.lastDirtyVersion = state.renderDirtyVersion;
    this.lastLineCount = lineCount;
    this.lastLinesVersion = linesVersion;
    this.lastCrowding = new Uint8Array(lineCount);
    for (let i = 0; i < lineCount; i++) this.lastCrowding[i] = state.transitLines[i].overcrowded ? 1 : 0;
    this.transitSplines.length = 0;
    this.splineByLine.clear();
    this.lineTint.clear();
    this.lineUnderDeck.clear();

    const fp: number[] = [];
    this.buildTransitSplines(state, mesh, recordingTileGrid(state.tiles, fp));
    const keys: string[] = new Array(fp.length);
    for (let i = 0; i < fp.length; i++) keys[i] = splineTileKey(state.tiles[fp[i] >>> 16]?.[fp[i] & 0xffff]);
    this.footprint = fp;
    this.footprintKeys = keys;
    this.footprintMesh = readFootprintMesh(fp, mesh);
  }

  private buildTransitSplines(state: WorldState, mesh: TerrainMeshCache, tiles: Tile[][]): void {
    let autoFerryCount = 0;
    for (let i = 0; i < state.transitLines.length; i++) {
      const line = state.transitLines[i];
      const tintHex = transitLineColorHex(line);
      this.lineTint.set(line.id, tintHex);
      // Underground-only metro lines render in X-Ray; NYC-style hybrid metro lines that emerge through a
      // transit_portal onto surface rail or elevated viaducts ALSO render live 3D stainless-steel subway cars!
      if (line.mode === 'metro' && !metroComesUp(line, tiles)) continue;
      // Bullet trains have their own cars (bulletTrains3d.ts). Built here they fell through to the default consist,
      // which put a bus on the viaduct alongside the train
      if (line.mode === 'hsr') continue;
      // Avoid flooding the bay with duplicate auto-generated dock-to-dock ferry lines
      if (line.mode === 'ferry' && !line.customEdited) {
        autoFerryCount++;
        if (autoFerryCount > 3) continue;
      }

      let pts: Array<readonly [number, number]>;
      let stopTiles: Array<{ x: number; y: number }> = [];
      if (line.mode === 'ferry') {
        if (isValidFerryPath(tiles, line.path) && line.path) {
          pts = [];
          for (let k = 0; k < line.path.length; k++) {
            pts.push([line.path[k].x + 0.5, line.path[k].y + 0.5]);
          }
        } else {
          // Compute water-only maritime path avoiding dry land, docks, beaches, quays, and bridge piers
          pts = findWaterRoute(tiles, line.from, line.to, true);
        }
      } else {
        // AD9: routed, contiguous path only (no straight lines through buildings), endpoint buildings trimmed
        const route = planLineRoute(line, tiles);
        if (!route) continue;
        const railRunning = isRailMode(line.mode) || line.mode === 'metro';
        const under = railUnderDeckTiles(line.mode, tiles, route.pts);
        const expandedPts: Array<[number, number]> = [];
        expandCurveTilePoints(tiles, route.pts, expandedPts, 4, railRunning, under);
        pts = expandedPts;
        stopTiles = route.stopIdx.map((k) => route.pts[k]);
        if (under) this.lineUnderDeck.set(line.id, under);
      }
      if (pts.length < 2) continue;
      const first = pts[0];
      const last = pts[pts.length - 1];
      // Route shape hash too, so two different routes between the same endpoints never share a timetable.
      // Direction-independent: A->B and B->A on one track hash alike and share one timetable (see `reversed`).
      const reversed = first[0] > last[0] || (first[0] === last[0] && first[1] > last[1]);
      const ea = reversed ? last : first;
      const eb = reversed ? first : last;
      let shape = 0;
      for (let k = 0; k < pts.length; k++) {
        const p = pts[reversed ? pts.length - 1 - k : k];
        shape = (Math.imul(shape, 31) + Math.round(p[0] * 2) * 1031 + Math.round(p[1] * 2)) | 0;
      }
      const routeKey = `${line.mode}|${ea[0]},${ea[1]}|${eb[0]},${eb[1]}|${pts.length}|${shape}`;

      const layerHint: LayerHint =
        line.mode === 'ferry' ? 'water' : isRailMode(line.mode) || line.mode === 'metro' ? 'rail' : 'surface';

      const spl = buildFilletedSpline(pts, mesh, tiles, layerHint, false, line.mode === 'ferry' ? 0.35 : 0.28, undefined, 'auto');
      if (spl.totalLen < 0.5) continue;

      const isBusLike = line.mode === 'bus' || line.mode === 'tour_bus';
      const articulated = line.mode === 'bus' && (Boolean(line.overcrowded) || (line.fleetSize ?? 1) >= 3);
      const { cars, length } = consistFor(line.mode, articulated, Math.max(0.3, spl.totalLen - 0.3));
      const half = length * 0.5;
      const minS = Math.min(half + 0.06, spl.totalLen * 0.5);
      const maxS = Math.max(minS, spl.totalLen - minS);
      const stopS: number[] = [];
      for (const st of stopTiles) {
        stopS.push(projectOntoPolyline(spl.xs, spl.zs, spl.cumS, spl.count, st.x + 0.5, st.y + 0.5));
      }
      const stops = buildStopList(stopS, minS, maxS, Math.max(0.6, half));
      const profile = buildServiceProfile(stops, TRANSIT_MODE_SPECS[line.mode], Boolean(line.loop));
      let holds: BusHold[] = [];
      if (isBusLike) {
        holds = this.busHolds.get(line.id) ?? [];
        this.busHolds.set(line.id, holds);
      }

      this.transitSplines.push({
        line,
        spline: spl,
        layerHint,
        tintHex,
        profile,
        cars,
        consistLen: length,
        minS,
        maxS,
        turnsAtTerminus: isBusLike || line.mode === 'ferry',
        routeKey,
        reversed,
        groupBase: 0,
        groupTotal: 1,
        groupPhase: i * 0.37,
        stops,
        holds,
        wait: isBusLike || line.mode === 'tram' ? this.buildStopWaiting(line, spl, stops, profile.cycle, tiles) : null,
        lightSpec: isBusLike ? busLightSpec(cars, length) : null,
        poses: new Float64Array(Math.max(1, line.fleetSize ?? 1) * 5),
        poseCount: 0,
        boundPose: new Float64Array(5),
        boundStamp: -1,
      });
      this.splineByLine.set(line.id, this.transitSplines[this.transitSplines.length - 1]);
    }
    // Shared timetables for lines on the same route (see CachedTransitSpline.routeKey)
    const groups = new Map<string, { total: number; phase: number }>();
    for (const ts of this.transitSplines) {
      const g = groups.get(ts.routeKey);
      const fleet = Math.max(1, ts.line.fleetSize ?? 1);
      if (g) {
        ts.groupBase = g.total;
        ts.groupPhase = g.phase;
        g.total += fleet;
      } else {
        ts.groupBase = 0;
        groups.set(ts.routeKey, { total: fleet, phase: ts.groupPhase });
      }
    }
    for (const ts of this.transitSplines) ts.groupTotal = groups.get(ts.routeKey)!.total;
  }

  /** Kerb spots and crowd sizes for a bus / tram line's stops. */
  private buildStopWaiting(line: TransitLine, spl: SplinePath, stops: readonly number[], cycle: number, tiles: Tile[][]): StopWaiting {
    const g = stops.length * 2;
    const w: StopWaiting = {
      waiting: new Float32Array(g),
      cap: new Float32Array(g),
      boardStamp: new Int32Array(g),
      boardP: new Float32Array(g),
      boardS: new Float32Array(g),
      boardN: new Uint8Array(g).fill(NOT_BOARDING),
      batch: new Uint16Array(g),
      gx: new Float32Array(g),
      gz: new Float32Array(g),
      gyOff: new Float32Array(g),
      fx: new Float32Array(g),
      fz: new Float32Array(g),
      headway: Math.max(4, cycle / Math.max(1, line.fleetSize ?? 1)),
    };
    const out = new Float64Array(6);
    const last = stops.length - 1;
    for (let k = 0; k < stops.length; k++) {
      spl.sampleAt(stops[k], out);
      const tx = clamp(Math.floor(out[0]), 0, MAP_SIZE - 1);
      const ty = clamp(Math.floor(out[2]), 0, MAP_SIZE - 1);
      const t = tiles[ty]?.[tx];
      let boardings = -1;
      for (const sb of line.stopBoardings ?? []) {
        if (Math.abs(sb.x - tx) + Math.abs(sb.y - ty) <= 1) boardings = Math.max(boardings, sb.boardings);
      }
      const cap = boardings < 0 ? 2 : clamp(Math.round(1 + boardings / 30), 1, MAX_WAITING);
      let lat = 0.36;
      let yOff = 0;
      if (t && (t.structure === 'road' || t.structure === 'bridge')) {
        const spec = roadWidthSpec(t.roadStyle ?? 'cobble', t.level);
        if (spec.hasSidewalk) {
          lat = spec.kRoad + (0.5 - spec.kRoad) * 0.4;
          yOff = spec.sidewalkH;
        }
      }
      const hl = Math.hypot(out[3], out[5]) || 1;
      for (let d = 0; d < 2; d++) {
        const dir = d === 1 ? 1 : -1;
        const gi = k * 2 + d;
        // Nobody boards at a terminus in the direction that ends there
        if ((k === 0 && dir < 0) || (k === last && dir > 0)) continue;
        const hx = (out[3] / hl) * dir;
        const hz = (out[5] / hl) * dir;
        // Right of the departure heading: the kerb the vehicle pulls up at
        const rx = -hz;
        const rz = hx;
        w.cap[gi] = cap;
        w.waiting[gi] = cap * hash01(k, d, 913);
        w.gx[gi] = out[0] + rx * lat;
        w.gz[gi] = out[2] + rz * lat;
        w.gyOff[gi] = yOff;
        w.fx[gi] = -rx;
        w.fz[gi] = -rz;
      }
    }
    return w;
  }

  private refreshSignalMask(state: WorldState): void {
    // The mask reads only structure, roadStyle and the tunnel / deck flags (paths.ts buildSignalMask), never
    // buildProgress, so the construction-progress marks that bump `renderDirtyVersion` several times a second in a
    // growing city need not rebuild it.
    const version = state.structureDirtyVersion ?? state.renderDirtyVersion;
    if (this.signalTilesRef === state.tiles && this.signalDirtyVersion === version) return;
    this.signalTilesRef = state.tiles;
    this.signalDirtyVersion = version;
    buildSignalMask(state.tiles, this.signalMask);
  }

  /**
   * Distance (tiles) from a bus front at arc `headS`, heading `dir`, to the stop line of a red signal within
   * BUS_LOOKAHEAD; Infinity when the way is clear or the front is already in the junction.
   */
  private signalStopDistance(spl: SplinePath, headS: number, dir: number, timeSec: number): number {
    if (headS < 0 || headS > spl.totalLen) return Infinity;
    spl.sampleAt(headS, this.carSampleOut);
    const headIdx = clamp(Math.floor(this.carSampleOut[2]), 0, MAP_SIZE - 1) * MAP_SIZE + clamp(Math.floor(this.carSampleOut[0]), 0, MAP_SIZE - 1);
    if (this.signalMask[headIdx] > 0) return Infinity;
    const step = 0.05;
    for (let k = 1; k * step <= BUS_LOOKAHEAD; k++) {
      const s = headS + dir * k * step;
      if (s < 0 || s > spl.totalLen) break;
      spl.sampleAt(s, this.carSampleOut);
      const idx = clamp(Math.floor(this.carSampleOut[2]), 0, MAP_SIZE - 1) * MAP_SIZE + clamp(Math.floor(this.carSampleOut[0]), 0, MAP_SIZE - 1);
      const mode = this.signalMask[idx];
      if (idx === headIdx || mode === 0) continue;
      // Transit signal priority (mode 2) grants buses & trams green preemption!
      if (mode === 2) continue;
      const isEW = Math.abs(this.carSampleOut[3]) > Math.abs(this.carSampleOut[5]);
      if (isTrafficAxisGreen(timeSec, isEW, mode)) return Infinity;
      return Math.max(0, (k - 0.5) * step - 0.06);
    }
    return Infinity;
  }

  /** A vehicle dwelling at one of the line's stops: the riders waiting for its direction board. */
  private markBoarding(ts: CachedTransitSpline, stamp: number): void {
    const w = ts.wait;
    if (!w) return;
    const s = this.svc.s;
    for (let k = 0; k < ts.stops.length; k++) {
      if (Math.abs(ts.stops[k] - s) > 1e-3) continue;
      const gi = k * 2 + (this.svc.departDir > 0 ? 1 : 0);
      if (w.cap[gi] <= 0) return;
      if (w.boardN[gi] === NOT_BOARDING) w.boardN[gi] = Math.min(MAX_WAITING, Math.floor(w.waiting[gi]));
      w.boardStamp[gi] = stamp;
      w.boardP[gi] = this.svc.dwellP;
      w.boardS[gi] = s;
      return;
    }
  }

  /** Grows each stop's crowd, resets it after a vehicle leaves, and draws the riders (walking to the door while boarding). */
  private updateStopWaiting(
    ts: CachedTransitSpline,
    li: number,
    stamp: number,
    dt: number,
    timeSec: number,
    mesh: TerrainMeshCache,
    tiles: Tile[][],
    targetX: number,
    targetZ: number,
    viewR2: number,
    emitter: DynamicEmitter
  ): void {
    const w = ts.wait;
    if (!w) return;
    const spl = ts.spline;
    const doorLat = ts.line.mode === 'tram' ? TRAM_TRACK_OFFSET + 0.06 : 0.22;
    for (let gi = 0; gi < w.cap.length; gi++) {
      const cap = w.cap[gi];
      if (cap <= 0) continue;
      const boarding = w.boardStamp[gi] === stamp;
      if (!boarding && w.boardN[gi] !== NOT_BOARDING) {
        // The vehicle has left with everyone who was waiting
        w.waiting[gi] = 0;
        w.boardN[gi] = NOT_BOARDING;
        w.batch[gi] = (w.batch[gi] + 1) & 0xffff;
      }
      if (!boarding) w.waiting[gi] = Math.min(cap, w.waiting[gi] + (dt * cap) / w.headway);
      const n = boarding ? w.boardN[gi] : Math.floor(w.waiting[gi]);
      if (n <= 0) continue;
      const gx = w.gx[gi];
      const gz = w.gz[gi];
      const ddx = gx - targetX;
      const ddz = gz - targetZ;
      if (viewR2 < 0 || ddx * ddx + ddz * ddz > viewR2) continue;
      const fx = w.fx[gi];
      const fz = w.fz[gi];
      // Along the kerb: the departure heading is (fz, -fx) rotated from the facing (towards the road)
      const ax = -fz;
      const az = fx;
      let doorX = 0;
      let doorZ = 0;
      const dir = (gi & 1) === 1 ? 1 : -1;
      if (boarding) {
        const sDoor = clamp(w.boardS[gi] + dir * Math.max(0, ts.consistLen * 0.5 - 0.09), 0, spl.totalLen);
        spl.sampleAt(sDoor, this.carSampleOut);
        const hl = Math.hypot(this.carSampleOut[3], this.carSampleOut[5]) || 1;
        doorX = this.carSampleOut[0] + (-this.carSampleOut[5] / hl) * dir * doorLat;
        doorZ = this.carSampleOut[2] + (this.carSampleOut[3] / hl) * dir * doorLat;
      }
      const batch = w.batch[gi];
      for (let i = 0; i < n; i++) {
        if (this.waitingDrawn >= MAX_WAITING_DRAWN) return;
        const r1 = hash01(li * 131 + gi, i + batch * 7, 401);
        const r2 = hash01(li * 131 + gi, i + batch * 7, 402);
        const spread = (i - (n - 1) * 0.5) * 0.075 + (r1 - 0.5) * 0.025;
        const back = r2 * 0.05;
        let px = gx + ax * spread - fx * back;
        let pz = gz + az * spread - fz * back;
        let hx = fx + ax * (r1 - 0.5) * 0.6;
        let hz = fz + az * (r1 - 0.5) * 0.6;
        let swing = 0.14 * Math.sin(timeSec * 1.6 + r1 * 20);
        let yOff = w.gyOff[gi];
        if (boarding) {
          const q = clamp((w.boardP[gi] - 0.08 - i * 0.1) / 0.3, 0, 1);
          if (q >= 1) continue; // on board
          if (q > 0) {
            const ox = doorX - px;
            const oz = doorZ - pz;
            px += ox * q;
            pz += oz * q;
            hx = ox;
            hz = oz;
            swing = Math.sin(timeSec * 5.4 + r2 * 20);
            yOff *= 1 - clamp((q - 0.4) / 0.4, 0, 1); // step off the kerb onto the road
          }
        }
        const y = surfaceRoadYAt(mesh, tiles, px, pz) + yOff;
        const arch = r2 < 0.55 ? 'commuter' : 'pedestrian';
        const looks = WALK_LOOKS[arch];
        const look = looks[Math.min(looks.length - 1, Math.floor(hash01(li, gi * 8 + i, 403) * looks.length))];
        const coat = RIDER_COATS[Math.floor(r1 * RIDER_COATS.length) % RIDER_COATS.length];
        const tint = packPersonTint(coat, Math.floor(r2 * 8) & 7, Math.floor(r1 * 7) & 7, look);
        emitter.emitVehicle(arch, px, y, pz, hx, 0, hz, tint, 1, swing);
        this.waitingDrawn++;
      }
    }
  }

  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    dt: number,
    timeSec: number,
    nightFactor: number,
    targetX: number,
    targetZ: number,
    cullR: number,
    emitter: DynamicEmitter,
    occupancy?: CarOccupancy,
    emitTourBus?: (x: number, y: number, z: number, dx: number, dy: number, dz: number, tintHex: number) => void
  ): void {
    this.rebuildTransitSplinesIfNeeded(state, mesh);
    this.refreshSignalMask(state);
    this.waitingDrawn = 0;
    this.busOccupancy.reset();
    const tiles = state.tiles;
    const cullR2 = cullR <= 0 ? -1 : cullR * cullR;
    // Waiting riders use the trimmed people radius (pedestrians.ts PEOPLE_MARGIN_TRIM)
    const peopleR = Math.max(8, cullR - 22);
    const peopleR2 = cullR <= 0 ? -1 : peopleR * peopleR;
    const drawTrails = nightFactor > 0.15;
    const stepDt = clamp(dt, 0, 0.1);
    const stamp = ++this.frameStamp;

    this.lineUnitCounts.clear();

    // 1. Live UnitAgents, then the casualties of a shot that has not landed (sim/war/hitHold.ts): the sim removed them when
    //    the shot was fired, and they are drawn until it touches down (a shot-down airship, for one)
    const dying = state.dyingUnits;
    const inAir = dying.length > 0 ? pendingHitHp(state.effects) : null;
    const liveCount = state.units.length;
    for (let i = 0; i < liveCount + dying.length; i++) {
      const isDying = i >= liveCount;
      const u = isDying ? dying[i - liveCount] : state.units[i];
      if (isDying && !stillDying(u, inAir!)) continue;
      if (!is3DRenderedUnitRole(u.role)) continue;
      let boundTo: CachedTransitSpline | null = null;

      // Track line occupancy so TransitLine fleet doesn't duplicate live UnitAgents
      if (u.lineId !== undefined) {
        this.lineUnitCounts.set(u.lineId, (this.lineUnitCounts.get(u.lineId) ?? 0) + 1);
      } else if (u.role === 'bus' || u.role === 'tour_bus' || u.role === 'tram' || u.role === 'train' || u.role === 'freight_train' || u.role === 'ferry') {
        // Match showcase/sim units spawned with homeX/homeY matching a line's endpoints,
        // even when u.tx/u.ty shifts to intermediate waypoints as sim advances
        for (let li = 0; li < this.transitSplines.length; li++) {
          const ts = this.transitSplines[li];
          const line = ts.line;
          const roleMatch =
            (u.role === 'tram' && line.mode === 'tram') ||
            (u.role === 'bus' && line.mode === 'bus') ||
            (u.role === 'tour_bus' && line.mode === 'tour_bus') ||
            (u.role === 'ferry' && line.mode === 'ferry') ||
            (u.role === 'train' && (line.mode === 'rail' || line.mode === 'el_rail')) ||
            (u.role === 'freight_train' && line.mode === 'freight_rail');
          if (!roleMatch) continue;
          const homeAtFrom = Math.hypot(u.homeX - line.from.x, u.homeY - line.from.y) <= 2.5;
          const homeAtTo = Math.hypot(u.homeX - line.to.x, u.homeY - line.to.y) <= 2.5;
          if (!homeAtFrom && !homeAtTo) continue;

          const other = homeAtFrom ? line.to : line.from;
          const destMatchesOther =
            (u.railDestX !== undefined &&
              u.railDestY !== undefined &&
              Math.hypot(u.railDestX - other.x, u.railDestY - other.y) <= 2.5) ||
            Math.hypot(u.tx - other.x, u.ty - other.y) <= 2.5 ||
            distToSplineXZ(u.x, u.y, ts.spline) <= 3.0;
          if (destMatchesOther) {
            this.lineUnitCounts.set(line.id, (this.lineUnitCounts.get(line.id) ?? 0) + 1);
            if (ts.boundStamp !== stamp) {
              ts.boundStamp = stamp;
              ts.boundPose[0] = u.x;
              ts.boundPose[2] = u.y;
              const toGo = Math.hypot(u.tx - u.x, u.ty - u.y);
              if (toGo > 0.02) {
                ts.boundPose[3] = (u.tx - u.x) / toGo;
                ts.boundPose[4] = (u.ty - u.y) / toGo;
              }
              boundTo = ts;
            }
            break;
          }
        }
      }

      // Compute smoothed heading, motion wake gating & history ring buffer
      const distToTarget = Math.hypot(u.tx - u.x, u.ty - u.y);
      let track = this.unitTracks.get(u.id);
      if (!track) {
        let ix = u.tx - u.x;
        let iz = u.ty - u.y;
        const il = Math.hypot(ix, iz);
        if (il > 0.01) {
          ix /= il;
          iz /= il;
        } else {
          ix = 1;
          iz = 0;
        }
        track = {
          hx: ix,
          hz: iz,
          lastX: u.x,
          lastZ: u.y,
          lastAnimPhase: u.animPhase,
          wakeActive: u.state !== 'idle' && distToTarget > 0.05 ? 1 : 0,
          lastSeenStamp: stamp,
          hist: new Float32Array(TRAIL_SLOTS * 3),
          histHead: 0,
          histCount: 0,
          histAccum: 0,
        };
        this.unitTracks.set(u.id, track);
      } else {
        track.lastSeenStamp = stamp;
        const mdx = u.x - track.lastX;
        const mdz = u.y - track.lastZ;
        const mLen = Math.hypot(mdx, mdz);
        let targetHx = track.hx;
        let targetHz = track.hz;
        if (mLen > 0.002) {
          targetHx = mdx / mLen;
          targetHz = mdz / mLen;
        } else {
          if (distToTarget > 0.05) {
            targetHx = (u.tx - u.x) / distToTarget;
            targetHz = (u.ty - u.y) / distToTarget;
          }
        }
        const blend = clamp(stepDt * 8.0, 0.08, 0.35);
        track.hx += (targetHx - track.hx) * blend;
        track.hz += (targetHz - track.hz) * blend;
        const hl = Math.hypot(track.hx, track.hz) || 1;
        track.hx /= hl;
        track.hz /= hl;

        // Gate water wakes on actual movement or active moving state when sim is paused (shotMode)
        if (mLen > 0.0005) {
          track.wakeActive = 1;
        } else if (u.state === 'idle' || distToTarget <= 0.02) {
          track.wakeActive = 0;
        } else if (u.animPhase !== track.lastAnimPhase) {
          track.wakeActive = Math.max(0, track.wakeActive - stepDt * 3.0);
        }

        track.lastX = u.x;
        track.lastZ = u.y;
        track.lastAnimPhase = u.animPhase;
      }

      // Cull by distance to target
      const ddx = u.x - targetX;
      const ddz = u.y - targetZ;
      if (ddx * ddx + ddz * ddz > cullR2) continue;

      const tileX = clamp(Math.floor(u.x), 0, MAP_SIZE - 1);
      const tileY = clamp(Math.floor(u.y), 0, MAP_SIZE - 1);
      const tile = tiles[tileY]?.[tileX];
      const layerHint = this.unitLayer(u, tile);
      const underDeck = u.lineId !== undefined ? this.lineUnderDeck.get(u.lineId) : undefined;
      const ownUnder = u.lineId === undefined ? u.railUnder : undefined;

      // Right-hand lane offset for road vehicles (not trams, trains, ships, airships)
      let laneOff = 0;
      if (
        u.role === 'bus' ||
        u.role === 'tour_bus' ||
        u.role === 'fire_engine' ||
        u.role === 'police_car' ||
        u.role === 'medic_cart' ||
        // [feat-budget-emergency]
        u.role === 'repair_crew' ||
        // [/feat-budget-emergency]
        u.role === 'hearse' ||
        u.role === 'sanitation_truck' ||
        u.role === 'dump_truck' ||
        u.role === 'school_bus' ||
        u.role === 'delivery_van'
      ) {
        laneOff = getRightHandLaneOffset(tile, layerHint, 1);
      }

      const rx = -track.hz;
      const rz = track.hx;
      const px = u.x + rx * laneOff;
      const pz = u.y + rz * laneOff;

      // Validate navigable water bounds (center + bow/stern hull clearance) before emitting maritime vessels or wakes
      const isWater = layerHint === 'water';
      const hullClearance = u.role === 'boat' ? 0.16 : 0.28;
      if (isWater && !isVesselHullNavigable(tiles, px, pz, track.hx, track.hz, hullClearance, u.role === 'ferry' || u.role === 'cargo_ship')) continue;

      sampleWorldHeight(mesh, tiles, px, pz, layerHint, this.heightScratch, [track.hx, track.hz]);
      if (this.heightScratch.hidden) continue;
      if (boundTo) boundTo.boundPose[1] = this.heightScratch.y;

      let py = this.heightScratch.y;
      const isAir = layerHint === 'air';
      if (isWater) {
        py = this.heightScratch.y + Math.sin(timeSec * 2.2 + u.id * 1.3 + u.animPhase) * 0.008;
      } else if (isAir) {
        py += Math.sin(timeSec * 2.5 + u.id + u.animPhase) * 0.06;
      }

      const civ = state.getCiv(u.civId);
      const civColor = parseHexColor(civ?.color, 0x2563eb);

      // Record position ring buffer for night trails on road/tram units
      if (
        drawTrails &&
        (u.role === 'bus' ||
          u.role === 'tour_bus' ||
          u.role === 'tram' ||
          u.role === 'fire_engine' ||
          u.role === 'police_car' ||
          u.role === 'medic_cart' ||
          // [feat-budget-emergency]
          u.role === 'repair_crew' ||
          // [/feat-budget-emergency]
          u.role === 'hearse' ||
          u.role === 'sanitation_truck' ||
          u.role === 'dump_truck' ||
          u.role === 'school_bus' ||
          u.role === 'delivery_van')
      ) {
        track.histAccum += stepDt;
        if (track.histCount === 0 || track.histAccum >= 0.08) {
          track.histAccum = 0;
          track.histHead = (track.histHead + 1) % TRAIL_SLOTS;
          const off = track.histHead * 3;
          track.hist[off] = px;
          track.hist[off + 1] = py + 0.022;
          track.hist[off + 2] = pz;
          if (track.histCount < TRAIL_SLOTS) track.histCount++;
        }
        if (track.histCount >= 2) {
          for (let k = 0; k < track.histCount; k++) {
            const idx = ((track.histHead - k + TRAIL_SLOTS) % TRAIL_SLOTS) * 3;
            this.trailPts[k * 3] = track.hist[idx];
            this.trailPts[k * 3 + 1] = track.hist[idx + 1];
            this.trailPts[k * 3 + 2] = track.hist[idx + 2];
          }
          emitter.emitTrailFromPoints(this.trailPts, track.histCount, 2.1, 1.5, 0.58, 0.032);
        }
      }

      // Emit 3D vehicle / consist / vessel (line livery when the unit belongs to a line)
      const unitTint =
        u.lineId !== undefined
          ? u.lineId.startsWith('regional_edge:')
            ? 0x1d4ed8
            : this.lineTint.get(u.lineId)
          : undefined;
      if (u.role === 'train' || u.role === 'freight_train') {
        const freight = u.role === 'freight_train';
        const tint = unitTint ?? (freight ? 0xc2410c : 0xa83a2f);
        const lead: ArchetypeId = freight ? 'freight_loco' : 'train_loco';
        const liftHead = railHeadLiftAt(tiles, px, pz);
        emitter.emitVehicle(lead, px, py + liftHead, pz, track.hx, 0, track.hz, tint, 1);
        let back = (CAR_LENGTH[lead] ?? 0.38) * 0.5;
        for (let c = 1; c <= 2; c++) {
          const arch: ArchetypeId = freight ? (c === 1 ? 'tank_car' : 'freight_car') : c === 1 ? 'train_coach' : 'train_cab';
          const len = CAR_LENGTH[arch] ?? 0.36;
          back += len * 0.5 + 0.014;
          const cx = px - track.hx * back;
          const cz = pz - track.hz * back;
          back += len * 0.5;
          sampleWorldHeight(mesh, tiles, cx, cz, railHintAt(cx, cz, underDeck, ownUnder), this.heightScratch);
          if (!this.heightScratch.hidden) {
            const carColor = freight ? (c === 1 ? 0x8a9099 : 0x3d6f9c) : tint;
            const flip = arch === 'train_cab' ? -1 : 1;
            emitter.emitVehicle(arch, cx, this.heightScratch.y + railHeadLiftAt(tiles, cx, cz), cz, track.hx * flip, 0, track.hz * flip, carColor, 1);
          }
        }
      } else if (u.role === 'tour_bus') {
        const tint = unitTint ?? 0xc42636;
        if (emitTourBus) emitTourBus(px, py, pz, track.hx, 0, track.hz, tint);
      } else {
        let arch = ARCH_MAP[u.role];
        if (!arch) continue;
        // Police only run the light bar while answering a call; on patrol it stays dark.
        if (arch === 'police_car' && u.orderTargetId !== undefined) arch = 'police_car_code3';
        if (arch === 'dump_truck' && u.carryType !== 'none') arch = 'dump_truck_loaded';
        const tint = unitTint ?? (u.role === 'tram' ? 0xe6b333 : civColor);
        let hy = 0;
        if (!isWater && !isAir && laneOff !== 0) {
          sampleWorldHeight(mesh, tiles, px + track.hx * 0.18, pz + track.hz * 0.18, layerHint, this.heightScratch);
          if (!this.heightScratch.hidden) {
            hy = clamp((this.heightScratch.y - py) / 0.18, -0.45, 0.45);
          }
        }
        emitter.emitVehicle(arch, px, py, pz, track.hx, hy, track.hz, tint, 1);
        const uls = !isWater && !isAir ? VEHICLE_LIGHTS[arch] : undefined;
        if (uls) {
          this.unitLightState.brakeHold = u.state === 'work' || u.state === 'idle' ? 0.2 : 0;
          this.unitLightState.signalPhase = u.id * 0.41;
          emitVehicleLights(emitter, this.unitLightState, uls, px, py, pz, track.hx, hy, track.hz, 0, timeSec, nightFactor);
        }
        const stopNear = Math.hypot(u.tx - u.x, u.ty - u.y) < 3.0;
        const beaconActive =
          isRespondingUnit(u.orderTargetId) ||
          ((u.role === 'sanitation_truck' || u.role === 'dump_truck') && (u.state === 'work' || u.carryType !== 'none')) ||
          (u.role === 'school_bus' && (u.state === 'work' || u.state === 'return') && stopNear);
        const withStrobePool = u.role !== 'dump_truck' || u.state === 'work';
        if (beaconActive) emitEmergencyBar(emitter, arch, px, py, pz, track.hx, track.hz, timeSec, u.id * 0.37, nightFactor, withStrobePool);
        if (nightFactor > 0.2 && laneOff !== 0) {
          emitter.emitHeadlightPool?.(px, py, pz, track.hx, hy, track.hz, 0.05);
        }

        // Emit Kelvin V-wakes behind moving water vessels only (validating wake emission coord in navigable water)
        if (isWater && track.wakeActive > 0.1) {
          const wInt = track.wakeActive;
          const bowOffset = u.role === 'cargo_ship' ? 0.28 : u.role === 'ferry' ? 0.12 : 0.06;
          const wakeX = px + track.hx * bowOffset;
          const wakeZ = pz + track.hz * bowOffset;
          if (isNavigableWaterForVessel(tiles, wakeX, wakeZ)) {
            if (u.role === 'cargo_ship') {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 1.7, 0.78, 0.92 * wInt);
            } else if (u.role === 'ferry') {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 1.05, 0.58, 0.88 * wInt);
            } else {
              emitter.emitWake(wakeX, wakeZ, track.hx, track.hz, 0.6, 0.32, 0.72 * wInt);
            }
          }
        }
      }
    }

    // Periodically prune stale unitTracks entries for despawned UnitAgents
    if (this.unitTracks.size > state.units.length + 16 || stamp % 120 === 0) {
      for (const [id, tr] of this.unitTracks) {
        if (tr.lastSeenStamp !== stamp) {
          this.unitTracks.delete(id);
        }
      }
    }

    // 2. Continuous TransitLine fleets (rail, el_rail, freight_rail, tram, bus, ferry): AD9 stop-and-dwell service
    for (let li = 0; li < this.transitSplines.length; li++) {
      const ts = this.transitSplines[li];
      const line = ts.line;
      const spl = ts.spline;
      const desired = Math.max(1, line.fleetSize ?? 1);
      const alreadyBound = this.lineUnitCounts.get(line.id) ?? 0;
      const remaining = desired - alreadyBound;
      ts.poseCount = 0;
      if (remaining <= 0) continue;

      const mode = line.mode;
      const isBusLike = mode === 'bus' || mode === 'tour_bus';
      const rail = isRailMode(mode) || mode === 'metro';
      const cycle = ts.profile.cycle;
      // Even headway: vehicles share one timetable offset by cycle / fleet (never bunch); lines are de-synced.
      // A reversed line on the same corridor runs half a cycle behind so the two directions never bunch
      const lineOffset = (ts.groupPhase + (ts.reversed ? 0.5 : 0)) * cycle;
      const slots = Math.max(ts.groupTotal, ts.groupBase + desired);

      for (let v = 0; v < remaining; v++) {
        let hold: BusHold | null = null;
        if (isBusLike) {
          while (ts.holds.length <= v) ts.holds.push(makeBusHold(hash01(li, ts.holds.length, 4243)));
          hold = ts.holds[v];
        }
        sampleServiceProfile(ts.profile, timeSec + lineOffset + ((ts.groupBase + v) / slots) * cycle - (hold ? hold.lag : 0), this.svc);
        const sC = this.svc.s;
        const dir = this.svc.dir;
        if (this.svc.dwelling) this.markBoarding(ts, stamp);

        spl.sampleAt(sC, this.sampleOut);
        this.recordPose(ts, v, dir, mesh, tiles);
        const ddx = this.sampleOut[0] - targetX;
        const ddz = this.sampleOut[2] - targetZ;
        if (ddx * ddx + ddz * ddz > cullR2) {
          if (hold) stepBusHold(hold, busRateTarget(Infinity, this.svc.speed, hold.lag), stepDt, false);
          continue;
        }
        if (hold) {
          // Hold for a red signal or the car in front (not while dwelling or turning round at a terminus)
          let obstacle = Infinity;
          let byCar = false;
          if (this.svc.dwelling) hold.sigHold = false;
          else {
            const headS = sC + dir * ts.consistLen * 0.5;
            const v0 = this.svc.speed * hold.rate;
            const dSig = this.signalStopDistance(spl, headS, dir, timeSec);
            if (dSig < Infinity && (hold.sigHold || busStopsForSignal(dSig, v0))) {
              obstacle = dSig;
              hold.sigHold = true;
            } else {
              hold.sigHold = false;
            }
            if (occupancy && hold.squeeze <= 0 && headS >= 0 && headS <= spl.totalLen) {
              spl.sampleAt(headS, this.carSampleOut);
              const hl = Math.hypot(this.carSampleOut[3], this.carSampleOut[5]) || 1;
              const hx = (this.carSampleOut[3] / hl) * dir;
              const hz = (this.carSampleOut[5] / hl) * dir;
              const tX = clamp(Math.floor(this.carSampleOut[0]), 0, MAP_SIZE - 1);
              const tY = clamp(Math.floor(this.carSampleOut[2]), 0, MAP_SIZE - 1);
              const lat = getRightHandLaneOffset(tiles[tY]?.[tX], ts.layerHint, 1);
              const fx = this.carSampleOut[0] - hz * lat;
              const fz = this.carSampleOut[2] + hx * lat;
              // Car centre minus half a car and a small gap
              const dCar = occupancy.aheadDistance(fx, fz, hx, hz, BUS_LOOKAHEAD + 0.2, 0.09) - 0.09 - 0.07;
              if (dCar < obstacle) {
                obstacle = Math.max(0, dCar);
                byCar = true;
              }
            }
          }
          stepBusHold(hold, busRateTarget(obstacle, this.svc.speed, hold.lag), stepDt, byCar);
          const eff = this.svc.dwelling ? 0 : this.svc.speed * hold.rate;
          hold.brakeHold = nextBrakeHold(hold.brakeHold, stepDt, isBraking(hold.prevSpeed, eff, eff, this.svc.dwelling || hold.rate < 0.05, stepDt));
          hold.prevSpeed = eff;
        }

        // Right-hand running: forward trips on one track, return trips on the other; trains and trams cross to
        // the centreline over the last TERMINUS_CROSSOVER tiles so changing ends at a terminus has no jump.
        // Buses and ferries swing to the centre the same way before turning round at a terminus.
        const dEnd = Math.min(sC - ts.minS, ts.maxS - sC);
        let fade = clamp(dEnd / TERMINUS_CROSSOVER, 0, 1);
        fade = fade * fade * (3 - 2 * fade);

        // Turning vehicles (bus, ferry) turn round during the terminus dwell: the whole formation (an articulated
        // bus and its trailer) swings 180 degrees about the stop point, from the arrival layout to the departure
        // layout, instead of the halves swapping ends in one frame when `dir` flips.
        const turning = ts.turnsAtTerminus && this.svc.turn > 0;
        let cosT = 1;
        let sinT = 0;
        let arrive = dir;
        let pvx = 0;
        let pvz = 0;
        if (turning) {
          const u = clamp((this.svc.turn - 0.15) / 0.7, 0, 1);
          const th = Math.PI * u * u * (3 - 2 * u);
          cosT = Math.cos(th);
          sinT = Math.sin(th);
          arrive = this.svc.turn < 0.5 ? dir : -dir;
          spl.sampleAt(sC, this.carSampleOut);
          pvx = this.carSampleOut[0];
          pvz = this.carSampleOut[2];
        }

        let headS = sC;
        for (let c = 0; c < ts.cars.length; c++) {
          const car = ts.cars[c];
          // Turning vehicles (bus, ferry) lead with their front car; fixed-formation trains keep their order.
          const carS = turning ? sC + arrive * car.offset : ts.turnsAtTerminus ? sC + dir * car.offset : sC + car.offset;
          if (c === 0) headS = carS;
          if (carS < 0 || carS > spl.totalLen) continue;
          spl.sampleAt(carS, this.carSampleOut);
          let cx0 = this.carSampleOut[0];
          let cz0 = this.carSampleOut[2];
          let tx = this.carSampleOut[3];
          let ty = this.carSampleOut[4];
          let tz = this.carSampleOut[5];
          if (turning) {
            // Arrival layout rotated about the stop point; the tangent carries the heading (face below is +1).
            const ox = cx0 - pvx;
            const oz = cz0 - pvz;
            cx0 = pvx + ox * cosT - oz * sinT;
            cz0 = pvz + ox * sinT + oz * cosT;
            const ax = tx * arrive;
            const az = tz * arrive;
            tx = ax * cosT - az * sinT;
            tz = ax * sinT + az * cosT;
            ty = ty * arrive * cosT;
          }
          const hLen = Math.hypot(tx, tz) || 1;
          const rx = -tz / hLen;
          const rz = tx / hLen;

          let lat = 0;
          if (rail) {
            lat = dir * RAIL_TRACK_OFFSET * fade * railTrackFactorAt(tiles, cx0, cz0, tx, tz);
          } else if (mode === 'tram') {
            lat = dir * TRAM_TRACK_OFFSET * fade;
          } else if (isBusLike) {
            const tileX = clamp(Math.floor(cx0), 0, MAP_SIZE - 1);
            const tileY = clamp(Math.floor(cz0), 0, MAP_SIZE - 1);
            lat = dir * fade * getRightHandLaneOffset(tiles[tileY]?.[tileX], ts.layerHint, 1);
          } else if (mode === 'ferry') {
            lat = dir * 0.24 * fade;
          }
          const px = cx0 + rx * lat;
          const pz = cz0 + rz * lat;
          // Facing: trains / trams keep orientation (flip = rear cab or rear section); buses and ferries turn.
          const face = turning ? 1 : ts.turnsAtTerminus ? dir : car.flip ? -1 : 1;
          const hx = tx * face;
          const hy = ty * face;
          const hz = tz * face;

          if (mode === 'ferry') {
            if (!isVesselHullNavigable(tiles, px, pz, hx, hz, 0.28, true)) continue;
            sampleWorldHeight(mesh, tiles, px, pz, 'water', this.heightScratch);
            const wy = this.heightScratch.y + Math.sin(timeSec * 2.2 + li + v * 1.7) * 0.008;
            emitter.emitVehicle('ferry', px, wy, pz, hx, 0, hz, ts.tintHex, 1);
            if (!this.svc.dwelling) {
              const wakeX = px + hx * 0.12;
              const wakeZ = pz + hz * 0.12;
              if (isNavigableWaterForVessel(tiles, wakeX, wakeZ)) {
                emitter.emitWake(wakeX, wakeZ, hx, hz, 1.05, 0.58, 0.88 * clamp(this.svc.speed / 0.6, 0.2, 1));
              }
            }
            continue;
          }

          const underLine = rail ? this.lineUnderDeck.get(line.id) : undefined;
          const hint = underLine ? railHintAt(px, pz, underLine) : ts.layerHint;
          sampleWorldHeight(mesh, tiles, px, pz, hint, this.heightScratch, [hx, hz]);
          if (this.heightScratch.hidden) continue;
          const wy = this.heightScratch.y + (rail ? railHeadLiftAt(tiles, px, pz) : 0);
          let pitchY = hy;
          if (rail) {
            // AD9 el-rail ramps & M5a rail-over-road overpass ramps: pitch from the deck + railhead lift under
            // both bogies so cars tilt smoothly across viaduct ramps and overpass approaches.
            const hl = Math.hypot(hx, hz) || 1;
            const fx = px + (hx / hl) * 0.12;
            const fz = pz + (hz / hl) * 0.12;
            const bx = px - (hx / hl) * 0.12;
            const bz = pz - (hz / hl) * 0.12;
            const fTile = tiles[Math.floor(fz)]?.[Math.floor(fx)];
            const bTile = tiles[Math.floor(bz)]?.[Math.floor(bx)];
            const fLift = railHeadLiftAt(tiles, fx, fz);
            const bLift = railHeadLiftAt(tiles, bx, bz);
            if (
              isElRailRamp(fTile) ||
              isElRailRamp(bTile) ||
              fTile?.structure === 'transit_portal' ||
              bTile?.structure === 'transit_portal' ||
              Math.abs(fLift - bLift) > 1e-4
            ) {
              const fHint = underLine ? railHintAt(fx, fz, underLine) : ts.layerHint;
              const bHint = underLine ? railHintAt(bx, bz, underLine) : ts.layerHint;
              sampleWorldHeight(mesh, tiles, fx, fz, fHint, this.heightScratch, [hx, hz]);
              const yf = this.heightScratch.y + fLift;
              sampleWorldHeight(mesh, tiles, bx, bz, bHint, this.heightScratch, [hx, hz]);
              const yb = this.heightScratch.y + bLift;
              pitchY = ((yf - yb) / 0.24) * hl;
            }
          }
          const carTint = car.tint >= 0 ? car.tint : ts.tintHex;
          if (mode === 'tour_bus') {
            if (emitTourBus) emitTourBus(px, wy, pz, hx, pitchY, hz, carTint);
          } else {
            emitter.emitVehicle(car.arch, px, wy, pz, hx, pitchY, hz, carTint, 1);
          }
          if (hold && !turning) {
            // Road cars queue behind each bus section (read by TrafficManager next frame): its rear end and speed.
            const hl = Math.hypot(hx, hz) || 1;
            const back = (CAR_LENGTH[car.arch] ?? 0.33) * 0.5;
            this.busOccupancy.add(px - (hx / hl) * back, pz - (hz / hl) * back, hx, hz, hold.prevSpeed);
          }
          if (c === 0 && hold && ts.lightSpec) {
            let turn: -1 | 0 | 1 = 0;
            const aheadS = carS + dir * TURN_LOOKAHEAD;
            if (!turning && !this.svc.dwelling && aheadS >= 0 && aheadS <= spl.totalLen) {
              spl.sampleAt(aheadS, this.sampleOut);
              turn = turnSignalSide(hx, hz, this.sampleOut[3] * dir, this.sampleOut[5] * dir);
            }
            emitVehicleLights(emitter, hold, ts.lightSpec, px, wy, pz, hx, pitchY, hz, turn, timeSec, nightFactor);
          }
        }

        // Curved night light trail behind the leading end of passenger vehicles
        if (drawTrails && mode !== 'freight_rail' && mode !== 'ferry' && !this.svc.dwelling && (!hold || hold.rate > 0.05)) {
          const front = ts.turnsAtTerminus ? headS : sC + dir * ts.consistLen * 0.5;
          const trailLen = rail ? 1.35 : mode === 'tram' ? 0.95 : 0.85;
          const width = rail ? 0.036 : mode === 'tram' ? 0.032 : 0.03;
          const laneOff = mode === 'tram' ? TRAM_TRACK_OFFSET * fade : rail ? RAIL_TRACK_OFFSET * fade : isBusLike ? 0.16 * fade : 0;
          this.emitSplineTrail(spl, clamp(front, 0, spl.totalLen), dir, laneOff, trailLen, 2.2, 1.5, 0.56, width, ts.layerHint, mesh, tiles, emitter, this.lineUnderDeck.get(line.id));
        }
      }
      if (ts.wait) this.updateStopWaiting(ts, li, stamp, stepDt, timeSec, mesh, tiles, targetX, targetZ, peopleR2, emitter);
    }
  }

  private emitSplineTrail(
    spl: SplinePath,
    s: number,
    dir: number,
    laneOff: number,
    trailLen: number,
    r: number,
    g: number,
    b: number,
    width: number,
    layerHint: LayerHint,
    mesh: TerrainMeshCache,
    tiles: Tile[][],
    emitter: DynamicEmitter,
    under?: ReadonlySet<number>
  ): void {
    const step = trailLen / (TRAIL_SLOTS - 1);
    let count = 0;
    for (let k = 0; k < TRAIL_SLOTS; k++) {
      let ts = s - dir * k * step;
      let clampedEnd = false;
      if (ts <= 0) {
        ts = 0;
        clampedEnd = true;
      } else if (ts >= spl.totalLen) {
        ts = spl.totalLen;
        clampedEnd = true;
      }
      spl.sampleAt(ts, this.carSampleOut);
      const tdx = this.carSampleOut[3] * dir;
      const tdz = this.carSampleOut[5] * dir;
      const tHLen = Math.hypot(tdx, tdz) || 1;
      const px = this.carSampleOut[0] + (-tdz / tHLen) * laneOff;
      const pz = this.carSampleOut[2] + (tdx / tHLen) * laneOff;
      const hint = under ? railHintAt(px, pz, under) : layerHint;
      sampleWorldHeight(mesh, tiles, px, pz, hint, this.heightScratch, [tdx, tdz]);
      if (this.heightScratch.hidden) break;
      const railOvLift = layerHint === 'rail' || under !== undefined ? Math.max(0, railHeadLiftAt(tiles, px, pz) - RAIL_HEAD_Y) : 0;
      this.trailPts[count * 3] = px;
      this.trailPts[count * 3 + 1] = this.heightScratch.y + railOvLift + 0.022;
      this.trailPts[count * 3 + 2] = pz;
      count++;
      if (clampedEnd) break;
    }
    if (count >= 2) {
      emitter.emitTrailFromPoints(this.trailPts, count, r, g, b, width);
    }
  }
}
