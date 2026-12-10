/**
 * Pedestrians that follow the simulation's real walk trips (`state.odFlowIndex`, primaryMode 'walk').
 * Each walker keeps to the right-hand sidewalk of its direction of travel, pauses at the destination, walks
 * back on the other sidewalk, and stops at the kerb before a signalised junction whose street it would cross
 * has a green light for traffic. Per-frame update is allocation-free.
 */
import { MAP_SIZE, type Coord, type Tile } from '../../types.ts';
import type { WorldState } from '../../sim/engine.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { isWalkableRoad } from '../../sim/pedestrianNet.ts';
import { roadWidthSpec, surfaceRoadYAt } from '../roads/splines.ts';
import { hash01 } from '../coords3d.ts';
import { clamp, buildSignalMask, isTrafficAxisGreen } from './paths.ts';
import { packPersonTint, type CivilianArch } from './peopleLook.ts';
import type { ArchetypeId, DynamicEmitter } from './types.ts';

export const MAX_WALK_TRIP_WALKERS = 240;
export const WALK_TRIP_REBUILD_MIN_SEC = 2.5;
/** How far before the junction tile edge a waiting walker stands (tiles). */
export const KERB_MARGIN = 0.12;
const KEEP_BINS = 512;
const MAX_STEP_DT = 0.1;

/** Person look as produced by the manager's `makePerson`. */
export interface WalkerPersonSpec {
  archetype: ArchetypeId;
  coatHex: number;
  skin: number;
  hair: number;
  look: number;
  rainLook: number;
}
export type PersonFactory = (arch: CivilianArch, R: (salt: number) => number) => WalkerPersonSpec;

/** One direction of travel along a route: sidewalk-offset polyline plus junction entry gates. */
export interface WalkDir {
  /** Vertex count. */
  n: number;
  xs: Float32Array;
  zs: Float32Array;
  /** Sidewalk height above the road surface at each vertex. */
  ys: Float32Array;
  /** Cumulative arc length at each vertex. */
  cum: Float32Array;
  /** Unit heading of segment i (vertex i to i+1). */
  hx: Float32Array;
  hz: Float32Array;
  len: number;
  /** Arc positions where the walker enters a signalised junction tile (ascending). */
  gates: Float32Array;
  /** 1 when the walker travels east-west at that gate. */
  gateEW: Uint8Array;
}

export interface WalkRoute {
  fwd: WalkDir;
  rev: WalkDir;
  key: string;
}

export interface TripWalker {
  route: WalkRoute;
  /** 0 = origin to destination, 1 = back. */
  dir: 0 | 1;
  /** Arc position along the current direction. */
  s: number;
  seg: number;
  /** Seconds left standing at an end of the route. */
  pause: number;
  waiting: boolean;
  speed: number;
  cadence: number;
  phase: number;
  keep: number;
  scale: number;
  spec: WalkerPersonSpec;
  key: string;
  /** True for tourism / leisure sightseeing trips (livelier casual pedestrian mix & longer photo pauses). */
  sightseeing?: boolean;
}

export interface WalkPose {
  x: number;
  z: number;
  dx: number;
  dz: number;
  lift: number;
}

function sidewalkLat(t: Tile | undefined): { lat: number; h: number } {
  const spec = roadWidthSpec(t?.roadStyle ?? 'cobble', t?.level);
  return { lat: spec.kRoad + (0.5 - spec.kRoad) * 0.34, h: spec.sidewalkH };
}

/** Walkable road arms (bit 1 N, 2 E, 4 S, 8 W) around a tile. */
function walkArms(tiles: Tile[][], x: number, y: number): number {
  let m = 0;
  if (isWalkableRoad(tiles[y - 1]?.[x])) m |= 1;
  if (isWalkableRoad(tiles[y]?.[x + 1])) m |= 2;
  if (isWalkableRoad(tiles[y + 1]?.[x])) m |= 4;
  if (isWalkableRoad(tiles[y]?.[x - 1])) m |= 8;
  return m;
}

function armBit(dx: number, dz: number): number {
  if (dz < -0.5) return 1;
  if (dx > 0.5) return 2;
  if (dz > 0.5) return 4;
  return 8;
}

/** Length of the step down from the kerb to the carriageway (tiles). */
const KERB_STEP = 0.02;

/**
 * Offsets the tile-centre polyline of `path` to the right-hand sidewalk (right normal of heading (dx, dz)
 * is (-dz, dx) in map space, x east / z south: facing east, right is south). Corners are mitred, except at a
 * junction (3+ walkable arms), where the walker goes round the junction box from corner to corner, crossing each
 * street on its zebra (pedestrianNet crosswalk sites sit on the junction's arm edges) and stepping down to the road
 * while it crosses. Each crossing of a signalised junction is a gate: the walker waits at the kerb until the street
 * it crosses has a red light (a left turn crosses two streets and waits for each).
 */
export function buildWalkDir(tiles: Tile[][], path: readonly Coord[], signalMask: Uint8Array): WalkDir {
  const n = path.length;
  const sx: number[] = [];
  const sz: number[] = [];
  const sy: number[] = [];
  // Crossings to gate: index of the kerb point where the walker steps off, and its walking axis
  const gateAt: number[] = [];
  const gateE: number[] = [];
  const hx0 = new Float32Array(Math.max(1, n - 1));
  const hz0 = new Float32Array(Math.max(1, n - 1));
  for (let i = 0; i < n - 1; i++) {
    const dx = path[i + 1].x - path[i].x;
    const dy = path[i + 1].y - path[i].y;
    const l = Math.hypot(dx, dy) || 1;
    hx0[i] = dx / l;
    hz0[i] = dy / l;
  }
  const push = (x: number, z: number, y: number): void => {
    sx.push(x);
    sz.push(z);
    sy.push(y);
  };
  for (let i = 0; i < n; i++) {
    const c = path[i];
    const t = tiles[c.y]?.[c.x];
    const sw = sidewalkLat(t);
    const cx = c.x + 0.5;
    const cz = c.y + 0.5;
    if (i > 0 && i < n - 1 && t?.structure !== 'roundabout') {
      const ax = hx0[i - 1];
      const az = hz0[i - 1];
      const bx = hx0[i];
      const bz = hz0[i];
      const axisAligned = (ax === 0 || az === 0) && (bx === 0 || bz === 0);
      const arms = walkArms(tiles, c.x, c.y);
      const armCount = (arms & 1) + ((arms >> 1) & 1) + ((arms >> 2) & 1) + ((arms >> 3) & 1);
      if (axisAligned && armCount >= 3) {
        const L = sw.lat;
        const k = roadWidthSpec(t?.roadStyle ?? 'cobble', t?.level).kRoad;
        const signal = signalMask[c.y * MAP_SIZE + c.x] === 1;
        // Entry corner (near side of the box, on the incoming right-hand sidewalk) and exit corner
        const Ax = (-az - ax) * L;
        const Az = (ax - az) * L;
        const Bx = (-bz + bx) * L;
        const Bz = (bx + bz) * L;
        const corners: number[] = [Ax, Az];
        if (Ax !== Bx && Az !== Bz) {
          // Two streets to cross (a left turn): go straight on first, then turn
          corners.push(Ax + ax * 2 * L, Az + az * 2 * L);
        }
        if (Ax !== Bx || Az !== Bz) corners.push(Bx, Bz);
        push(cx + corners[0], cz + corners[1], sw.h);
        for (let q = 2; q < corners.length; q += 2) {
          const px = corners[q - 2];
          const pz = corners[q - 1];
          const qx = corners[q];
          const qz = corners[q + 1];
          const ux = Math.sign(qx - px);
          const uz = Math.sign(qz - pz);
          // The side of the box this crossing runs along: the arm across it (south side for an east-west crossing at +z)
          const arm = ux !== 0 ? armBit(0, Math.sign(pz)) : armBit(Math.sign(px), 0);
          if (arms & arm) {
            const off = Math.max(0, L - k);
            if (signal) {
              gateAt.push(sx.length);
              gateE.push(ux !== 0 ? 1 : 0);
            }
            push(cx + px + ux * off, cz + pz + uz * off, sw.h);
            push(cx + px + ux * (off + KERB_STEP), cz + pz + uz * (off + KERB_STEP), 0);
            push(cx + qx - ux * (off + KERB_STEP), cz + qz - uz * (off + KERB_STEP), 0);
            push(cx + qx - ux * off, cz + qz - uz * off, sw.h);
          }
          push(cx + qx, cz + qz, sw.h);
        }
        continue;
      }
    }
    let nx: number;
    let nz: number;
    if (i === 0) {
      nx = -hz0[0];
      nz = hx0[0];
    } else if (i === n - 1) {
      nx = -hz0[n - 2];
      nz = hx0[n - 2];
    } else {
      const n0x = -hz0[i - 1];
      const n0z = hx0[i - 1];
      const n1x = -hz0[i];
      const n1z = hx0[i];
      const dot = n0x * n1x + n0z * n1z;
      if (dot < -0.9) {
        nx = n0x;
        nz = n0z;
      } else {
        const kk = 1 / (1 + dot);
        nx = (n0x + n1x) * kk;
        nz = (n0z + n1z) * kk;
      }
    }
    push(cx + nx * sw.lat, cz + nz * sw.lat, sw.h);
    if (i === n - 1 && n > 1) {
      // At the destination, cross to the other sidewalk (where the walk back starts) instead of jumping there
      const k = roadWidthSpec(t?.roadStyle ?? 'cobble', t?.level).kRoad;
      const off = Math.max(0, sw.lat - k);
      const ux = -nx;
      const uz = -nz;
      const px = cx + nx * sw.lat;
      const pz = cz + nz * sw.lat;
      const qx = cx - nx * sw.lat;
      const qz = cz - nz * sw.lat;
      push(px + ux * off, pz + uz * off, sw.h);
      push(px + ux * (off + KERB_STEP), pz + uz * (off + KERB_STEP), 0);
      push(qx - ux * (off + KERB_STEP), qz - uz * (off + KERB_STEP), 0);
      push(qx - ux * off, qz - uz * off, sw.h);
      push(qx, qz, sw.h);
    }
  }
  const m = sx.length;
  const xs = Float32Array.from(sx);
  const zs = Float32Array.from(sz);
  const ys = Float32Array.from(sy);
  const cum = new Float32Array(m);
  const hx = new Float32Array(Math.max(1, m - 1));
  const hz = new Float32Array(Math.max(1, m - 1));
  for (let i = 0; i < m - 1; i++) {
    const dx = xs[i + 1] - xs[i];
    const dz = zs[i + 1] - zs[i];
    const l = Math.hypot(dx, dz);
    cum[i + 1] = cum[i] + l;
    if (l > 1e-6) {
      hx[i] = dx / l;
      hz[i] = dz / l;
    } else if (i > 0) {
      hx[i] = hx[i - 1];
      hz[i] = hz[i - 1];
    } else {
      hx[i] = n > 1 ? hx0[0] : 1;
      hz[i] = n > 1 ? hz0[0] : 0;
    }
  }
  // Gate = the kerb line plus KERB_MARGIN, so the walker waits KERB_MARGIN short of the kerb (stepWalker)
  const gates = new Float32Array(gateAt.length);
  for (let g = 0; g < gateAt.length; g++) gates[g] = cum[gateAt[g]] + KERB_MARGIN - 0.03;
  return {
    n: m,
    xs,
    zs,
    ys,
    cum,
    hx,
    hz,
    len: cum[m - 1] ?? 0,
    gates,
    gateEW: Uint8Array.from(gateE),
  };
}

/** True when every tile is a walkable road and steps are contiguous (or a short 2-point across-the-street trip). */
export function isWalkablePath(tiles: Tile[][], path: readonly Coord[]): boolean {
  if (path.length < 2) return false;
  for (let i = 0; i < path.length; i++) {
    const c = path[i];
    if (c.x < 0 || c.y < 0 || c.x >= MAP_SIZE || c.y >= MAP_SIZE) return false;
    const t = tiles[c.y]?.[c.x];
    if (!isWalkableRoad(t) || t?.hasRailCrossing) return false;
    if (i > 0) {
      const step = Math.max(Math.abs(c.x - path[i - 1].x), Math.abs(c.y - path[i - 1].y));
      if (step === 0) return false;
      if (step > 1 && !(path.length === 2 && step <= 2)) return false;
    }
  }
  return true;
}

/** Builds both directions of a walk route, or null when it is not walkable. */
export function buildWalkRoute(tiles: Tile[][], path: readonly Coord[], signalMask: Uint8Array, key = ''): WalkRoute | null {
  if (!isWalkablePath(tiles, path)) return null;
  const fwd = buildWalkDir(tiles, path, signalMask);
  const rev = buildWalkDir(tiles, [...path].reverse(), signalMask);
  if (fwd.len < 0.2) return null;
  return { fwd, rev, key };
}

export function walkersPerFlow(trips: number): number {
  return clamp(Math.round(trips / 25), 1, 4);
}

function curDir(w: TripWalker): WalkDir {
  return w.dir === 0 ? w.route.fwd : w.route.rev;
}

/**
 * Advances one walker by `dt` seconds. Before a signalised junction it stops at the kerb while the light is
 * against its walking axis (w.waiting = true) and carries on when green.
 */
export function stepWalker(w: TripWalker, dt: number, timeSec: number): void {
  if (w.pause > 0) {
    w.pause -= dt;
    w.waiting = false;
    if (w.pause > 0) return;
    w.pause = 0;
    w.dir = w.dir === 0 ? 1 : 0; // turn round and head back on the other sidewalk
    w.s = 0;
    w.seg = 0;
    return;
  }
  const d = curDir(w);
  const next = w.s + w.speed * dt;
  let target = next;
  w.waiting = false;
  const gates = d.gates;
  for (let g = 0; g < gates.length; g++) {
    const stop = gates[g] - KERB_MARGIN;
    if (w.s <= stop + 1e-4 && next > stop && !isTrafficAxisGreen(timeSec, d.gateEW[g] === 1)) {
      target = stop;
      w.waiting = true;
      break;
    }
  }
  w.s = target;
  if (w.s >= d.len) {
    w.s = d.len;
    w.pause = (w.sightseeing ? 3 : 2) + w.phase * (w.sightseeing ? 5 : 4);
  }
}

/** Position, heading and sidewalk lift at the walker's arc position. Writes into `out`. */
export function walkerPose(w: TripWalker, out: WalkPose): void {
  const d = curDir(w);
  let seg = w.seg;
  if (seg > d.n - 2) seg = d.n - 2;
  while (seg > 0 && d.cum[seg] > w.s) seg--;
  while (seg < d.n - 2 && d.cum[seg + 1] < w.s) seg++;
  w.seg = seg;
  const l = d.cum[seg + 1] - d.cum[seg] || 1;
  const u = clamp((w.s - d.cum[seg]) / l, 0, 1);
  out.x = d.xs[seg] + (d.xs[seg + 1] - d.xs[seg]) * u;
  out.z = d.zs[seg] + (d.zs[seg + 1] - d.zs[seg]) * u;
  out.dx = d.hx[seg];
  out.dz = d.hz[seg];
  // Interpolated so the walker steps down off the kerb and up again across a street
  out.lift = d.ys[seg] + (d.ys[seg + 1] - d.ys[seg]) * u;
}

interface FlowCandidate {
  key: string;
  path: Coord[];
  trips: number;
  sightseeing: boolean;
}

export class WalkTripManager {
  public walkers: TripWalker[] = [];
  private lastIndex: unknown = null;
  private lastTiles: unknown = null;
  private lastDirty = -1;
  private lastRebuildSec = -Infinity;
  private readonly mask = new Uint8Array(MAP_SIZE * MAP_SIZE);
  private lastTimeSec = Number.NaN;
  private readonly pose: WalkPose = { x: 0, z: 0, dx: 0, dz: 1, lift: 0 };
  private readonly _x = new Float32Array(MAX_WALK_TRIP_WALKERS);
  private readonly _z = new Float32Array(MAX_WALK_TRIP_WALKERS);
  private readonly _dx = new Float32Array(MAX_WALK_TRIP_WALKERS);
  private readonly _dz = new Float32Array(MAX_WALK_TRIP_WALKERS);
  private readonly _lift = new Float32Array(MAX_WALK_TRIP_WALKERS);
  private readonly _ok = new Uint8Array(MAX_WALK_TRIP_WALKERS);
  private readonly _bins = new Uint16Array(KEEP_BINS);
  /** Walkers inside the view last frame, before thinning (tests / debugging). */
  public lastInView = 0;

  constructor(private readonly makePerson: PersonFactory) {}

  public invalidate(): void {
    this.lastIndex = null;
    this.lastTiles = null;
    this.lastDirty = -1;
    this.lastRebuildSec = -Infinity;
  }

  public dispose(): void {
    this.walkers = [];
    this.invalidate();
  }

  /** Rebuilds the walker set when the flow index or tiles changed (throttled). Returns true when it rebuilt. */
  public rebuildIfNeeded(state: WorldState, timeSec: number, deferRebuild = false): boolean {
    if (deferRebuild && this.lastTiles === state.tiles && this.lastDirty >= 0) return false;
    const index = state.odFlowIndex;
    const sameWorld = this.lastIndex === index && this.lastTiles === state.tiles;
    if (sameWorld && this.lastDirty === state.renderDirtyVersion) return false;
    const since = timeSec - this.lastRebuildSec;
    if (this.lastRebuildSec !== -Infinity && since >= 0 && since < WALK_TRIP_REBUILD_MIN_SEC) return false;
    this.lastRebuildSec = timeSec;
    this.lastIndex = index;
    this.lastTiles = state.tiles;
    this.lastDirty = state.renderDirtyVersion;
    this.rebuild(state);
    return true;
  }

  private rebuild(state: WorldState): void {
    const old = new Map<string, TripWalker>();
    for (const w of this.walkers) old.set(w.key, w);

    const byKey = new Map<string, FlowCandidate>();
    if (state.odFlowIndex) {
      for (const flows of state.odFlowIndex.values()) {
        for (const f of flows) {
          if (f.primaryMode !== 'walk' || !f.path || f.path.length < 2) continue;
          const isSightseeing = f.purpose === 'tourism' || f.purpose === 'leisure' || f.category === 'leisure';
          const key = `${f.origin.x},${f.origin.y}>${f.dest.x},${f.dest.y}`;
          const prev = byKey.get(key);
          if (prev) {
            prev.trips += f.trips;
            if (isSightseeing) prev.sightseeing = true;
          } else {
            byKey.set(key, { key, path: f.path, trips: f.trips, sightseeing: isSightseeing });
          }
        }
      }
    }
    const cands = [...byKey.values()].sort((a, b) => b.trips - a.trips || (a.key < b.key ? -1 : 1));
    const out: TripWalker[] = [];
    if (cands.length > 0) {
      buildSignalMask(state.tiles, this.mask);
      for (const c of cands) {
        if (out.length >= MAX_WALK_TRIP_WALKERS) break;
        const route = buildWalkRoute(state.tiles, c.path, this.mask, c.key);
        if (!route) continue;
        const count = Math.min(walkersPerFlow(c.trips), MAX_WALK_TRIP_WALKERS - out.length);
        for (let k = 0; k < count; k++) out.push(this.makeWalker(route, c.key, k, old, c.sightseeing));
      }
    }
    this.walkers = out;
  }

  private makeWalker(route: WalkRoute, flowKey: string, k: number, old: Map<string, TripWalker>, sightseeing = false): TripWalker {
    const key = `${flowKey}#${k}`;
    const hx = (route.fwd.xs[0] * 131) | 0;
    const hz = (route.fwd.zs[0] * 131) | 0;
    const R = (s: number): number => hash01(hx + k * 17, hz, 700 + s);
    // Sightseeing / leisure flows favor colorful casual walkers over suit commuters
    const arch: CivilianArch = R(1) < (sightseeing ? 0.12 : 0.4) ? 'commuter' : 'pedestrian';
    const spec = this.makePerson(arch, (s) => R(10 + s));
    const speed = sightseeing ? 0.26 + R(2) * 0.14 : 0.3 + R(2) * 0.15;
    const w: TripWalker = {
      route,
      dir: R(3) < 0.5 ? 0 : 1,
      s: R(4) * route.fwd.len,
      seg: 0,
      pause: 0,
      waiting: false,
      speed,
      cadence: 8.2 * clamp(speed / 0.4, 0.8, 1.45),
      phase: R(5),
      keep: R(6),
      scale: 1,
      spec,
      key,
      sightseeing,
    };
    const prev = old.get(key);
    if (prev && Math.abs(prev.route.fwd.len - route.fwd.len) < 1e-3) {
      // Same trip as before the rebuild: carry on from where it was
      w.dir = prev.dir;
      w.s = prev.s;
      w.seg = prev.seg;
      w.pause = prev.pause;
      w.waiting = prev.waiting;
    }
    return w;
  }

  /**
   * Advances and emits the walkers inside `viewR` of (targetX, targetZ). `budget` caps the drawn count and
   * `keepFrac` thins sparse views; both use the same keep-hash cutoff scheme as the ambient crowd.
   */
  public update(
    state: WorldState,
    mesh: TerrainMeshCache,
    timeSec: number,
    targetX: number,
    targetZ: number,
    viewR: number,
    budget: number,
    keepFrac: number,
    raining: boolean,
    emitter: DynamicEmitter,
    deferRebuild = false
  ): void {
    this.rebuildIfNeeded(state, timeSec, deferRebuild);
    const walkers = this.walkers;
    if (walkers.length === 0) return;
    const dt = Number.isNaN(this.lastTimeSec) ? 0 : clamp(timeSec - this.lastTimeSec, 0, MAX_STEP_DT);
    this.lastTimeSec = timeSec;
    const viewR2 = viewR * viewR;
    const bins = this._bins;
    bins.fill(0);
    const pose = this.pose;
    let inView = 0;
    for (let i = 0; i < walkers.length; i++) {
      const w = walkers[i];
      stepWalker(w, dt, timeSec);
      this._ok[i] = 0;
      walkerPose(w, pose);
      const ddx = pose.x - targetX;
      const ddz = pose.z - targetZ;
      if (ddx * ddx + ddz * ddz > viewR2) continue;
      this._x[i] = pose.x;
      this._z[i] = pose.z;
      this._dx[i] = pose.dx;
      this._dz[i] = pose.dz;
      this._lift[i] = pose.lift;
      this._ok[i] = 1;
      inView++;
      bins[(w.keep * KEEP_BINS) | 0]++;
    }
    this.lastInView = inView;
    const limit = Math.min(budget, Math.ceil(inView * keepFrac));
    let cutoff = 0;
    for (let acc = 0; cutoff < KEEP_BINS && acc + bins[cutoff] <= limit; cutoff++) acc += bins[cutoff];
    const tiles = state.tiles;
    for (let i = 0; i < walkers.length; i++) {
      if (this._ok[i] === 0) continue;
      const w = walkers[i];
      if (((w.keep * KEEP_BINS) | 0) >= cutoff) continue;
      const px = this._x[i];
      const pz = this._z[i];
      let y = surfaceRoadYAt(mesh, tiles, px, pz) + this._lift[i];
      let swing: number;
      if (w.waiting || w.pause > 0) {
        swing = 0.14 * Math.sin(timeSec * 1.7 + w.phase * 23.0 + i * 1.3);
      } else {
        const ph = timeSec * w.cadence + w.phase * 19.0 + i * 0.7;
        swing = Math.sin(ph);
        y += Math.abs(Math.cos(ph)) * 0.0022 * w.scale;
      }
      const look = raining && w.spec.rainLook >= 0 ? w.spec.rainLook : w.spec.look;
      const tint = packPersonTint(w.spec.coatHex, w.spec.skin, w.spec.hair, look);
      emitter.emitVehicle(w.spec.archetype, px, y, pz, this._dx[i], 0, this._dz[i], tint, w.scale, swing);
    }
  }
}
