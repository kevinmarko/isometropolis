/**
 * Deterministic transport heights, right-hand lane offsets, 8.4s traffic signal cycle,
 * and zero-allocation filleted spline path sampling for DynamicLayer3D.
 */
import { MAP_SIZE, Tile, getElRailCurveGeom, getRailCurveGeom } from '../../types.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, SEA_RISE_MAX_Y, WATER_Y, groundHeightAt, isWaterTile, tileBaseY } from '../coords3d.ts';
import { resolveBuildingFootprint, resolveStationElevationMode } from '../../sim/stationAlignment.ts';
import { getRoadDeckHeightAt } from '../roads/splines.ts';
import { overpassLift } from '../roads/overpassGeometry.ts';
import { getWaterSeaRise } from '../water3d.ts';
import { DIR8_VEC, LayerHint } from './types.ts';

export interface HeightSample {
  y: number;
  hidden: boolean;
}

/** How a sampled vehicle meets an expressway overpass: always under it (true), always on it (false), or by heading [dx, dz]. */
export type AtGrade = boolean | readonly [number, number];

/** Spline builder mode: like AtGrade, or 'auto' to take the heading from the polyline itself at each point. */
export type SplineGrade = AtGrade | 'auto';

export function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Sample world Y height at continuous tile coord (x, z) matching PROJECT.md §3.
 * Uses an optional pre-allocated `out` object to avoid per-frame allocations.
 *
 * `atGrade` marks a vehicle that passes UNDER an expressway overpass (street cars, trams): it stays on the road
 * surface instead of riding the raised deck. Pass a heading `[dx, dz]` instead of `true` for a vehicle that may be
 * either way (buses, units): it stays at grade only while moving across the deck, and rides the lift along the
 * expressway. Rail-layer samples are always at grade.
 */
export function sampleWorldHeight(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  x: number,
  z: number,
  layerHint: LayerHint,
  out?: HeightSample,
  atGrade: AtGrade = false
): HeightSample {
  const res = out ?? { y: 0, hidden: false };
  res.hidden = false;

  const tx = clamp(Math.floor(x), 0, MAP_SIZE - 1);
  const ty = clamp(Math.floor(z), 0, MAP_SIZE - 1);
  const t = tiles[ty]?.[tx];

  if (layerHint === 'water') {
    if (
      t &&
      t.elevation > 0 &&
      (t.structure === 'canal' ||
        t.structure === 'canal_footbridge' ||
        t.structure === 'drawbridge' ||
        (t.structure === 'rail_bridge' && Boolean(t.underCanal)))
    ) {
      res.y = tileBaseY(t) + 0.016;
      return res;
    }
    res.y = WATER_Y + getWaterSeaRise() * SEA_RISE_MAX_Y;
    return res;
  }

  if (layerHint === 'air') {
    res.y = groundHeightAt(mesh, tiles, x, z) + 1.45;
    return res;
  }

  if (!t) {
    res.y = ROAD_LIFT;
    return res;
  }

  // Water tiles without a bridge default to water level
  if (
    isWaterTile(t) &&
    t.structure !== 'bridge' &&
    t.structure !== 'rail_bridge' &&
    t.structure !== 'drawbridge' &&
    !t.elevatedDeck
  ) {
    res.y = WATER_Y + getWaterSeaRise() * SEA_RISE_MAX_Y;
    return res;
  }

  // Sunken highway ("Big Dig"): hide vehicles under capped park lids, lower by 0.24 inside open trenches
  if (t.structure === 'road' && t.sunkenHighway) {
    if (t.parkCapStyle) {
      res.y = tileBaseY(t) - 0.24;
      res.hidden = true;
      return res;
    }
    res.y = tileBaseY(t) - 0.24 + 0.004;
    return res;
  }

  // Interior mountain / underwater tunnels: hide vehicles inside bores
  if (
    (t.isTunnel || t.tunnelTube) &&
    !(t.elevatedDeck && (layerHint === 'elevated' || (layerHint === 'rail' && (t.elevatedDeck.kind === 'el_rail' || t.elevatedDeck.kind === 'hsr'))))
  ) {
    if (!t.tunnelTube?.isPortal) {
      res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'auto');
      res.hidden = true;
      return res;
    }
    // At portal tiles, hide once past halfway into the mountain bore
    const pDir = t.tunnelTube.portalDir ?? 4;
    const [dx, dz] = DIR8_VEC[pDir];
    const u = (x - (tx + 0.5)) * dx + (z - (ty + 0.5)) * dz;
    res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'auto');
    res.hidden = u < -0.15;
    return res;
  }

  // Highway ramps: smooth interpolation matching M1 ramp geometry
  if (t.structure === 'highway_ramp' || t.elevatedDeck?.isRamp) {
    res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'highway');
    return res;
  }

  // Bridges (suspension, steel_truss, stone_arch, causeway, wooden_trestle, drawbridge, rail_bridge)
  if (t.structure === 'bridge' || t.structure === 'rail_bridge' || t.structure === 'drawbridge') {
    res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'bridge');
    return res;
  }

  // Underground subway tunnels (without surface/elevated rail on top): hide 3D subway cars while underground
  if (
    layerHint === 'rail' &&
    t.subwayTunnel &&
    t.structure !== 'rail_track' &&
    t.structure !== 'transit_portal' &&
    t.structure !== 'train_station' &&
    t.structure !== 'grand_central' &&
    t.elevatedDeck?.kind !== 'el_rail' &&
    !t.hasRailCrossing
  ) {
    res.y = tileBaseY(t);
    res.hidden = true;
    return res;
  }

  // NYC-style Subway-to-Rail / Viaduct Portal Ramp: pitch smoothly down into the portal mouth and hide inside the bore
  if (layerHint === 'rail' && t.structure === 'transit_portal') {
    const rot = t.buildingRot ?? 0;
    const vLocal =
      rot === 0
        ? z - (ty + 0.5)
        : rot === 1
          ? x - (tx + 0.5)
          : rot === 2
            ? ty + 0.5 - z
            : tx + 0.5 - x;
    const fp = resolveBuildingFootprint(tiles, t);
    const mode = fp ? resolveStationElevationMode(tiles, fp.ox, fp.oy, fp.w, fp.h) : 'ground';
    const baseY = tileBaseY(t);
    if (mode === 'elevated') {
      if (vLocal < 0.0) {
        res.y = baseY + 0.21;
        res.hidden = true;
        return res;
      }
      const frac = clamp((vLocal - 0.03) / (0.38 - 0.03), 0, 1);
      res.y = baseY + 0.21 + (HIGHWAY_DECK_H - 0.21) * frac;
      return res;
    }
    if (vLocal < 0.04) {
      res.y = baseY + 0.01;
      res.hidden = true;
      return res;
    }
    const surfY = getRoadDeckHeightAt(mesh, tiles, x, z, 'surface');
    const frac = clamp((vLocal - 0.04) / (0.44 - 0.04), 0, 1);
    res.y = baseY + 0.01 + (surfY - (baseY + 0.01)) * frac;
    return res;
  }

  // Elevated highway or el-rail deck (only when traversing elevated network on an elevated/interchange tile)
  if (
    layerHint === 'elevated' &&
    (t.elevatedDeck?.kind === 'highway' || t.structure === 'highway_interchange')
  ) {
    res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'highway');
    return res;
  }
  if (layerHint === 'rail' && (t.elevatedDeck?.kind === 'el_rail' || t.elevatedDeck?.kind === 'hsr')) {
    res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'el_rail');
    return res;
  }
  if (
    layerHint === 'rail' &&
    (t.structure === 'train_station' ||
      t.structure === 'grand_central' ||
      t.structure === 'grand_central_hall' ||
      t.structure === 'freight_depot' ||
      t.structure === 'transit_portal')
  ) {
    const fp = resolveBuildingFootprint(tiles, t);
    if (fp) {
      const mode = resolveStationElevationMode(tiles, fp.ox, fp.oy, fp.w, fp.h);
      if (mode === 'elevated' || mode === 'dual') {
        res.y = tileBaseY(fp.primary) + HIGHWAY_DECK_H;
        return res;
      }
    }
  }
  if (t.elevatedDeck && !t.elevatedDeck.isRamp && t.structure === 'none') {
    res.y = getRoadDeckHeightAt(
      mesh,
      tiles,
      x,
      z,
      t.elevatedDeck.kind === 'el_rail' || t.elevatedDeck.kind === 'hsr' ? 'el_rail' : 'highway'
    );
    return res;
  }

  // Surface roads, rails, roundabouts, toll booths, pedestrian streets. Expressway traffic rides up over an
  // overpass deck; whatever crosses under it (street cars, trams, trains) stays at grade.
  res.y = getRoadDeckHeightAt(mesh, tiles, x, z, 'surface');
  if (atGrade !== true && layerHint === 'surface' && t.roadStyle === 'highway' && t.structure === 'road') {
    res.y += overpassLift(tiles, x, z, atGrade === false ? undefined : atGrade);
  }
  return res;
}

/**
 * Right-hand drive lateral offset along `(rx, rz) = (-dz, dx)`.
 */
export function getRightHandLaneOffset(
  t: Tile | undefined,
  layerHint: LayerHint,
  laneSlot = 1
): number {
  if (layerHint === 'water' || layerHint === 'air' || layerHint === 'rail') return 0;
  if (!t) return 0.16;
  if (t.structure === 'rail_track' || t.structure === 'rail_bridge') return 0;
  if (
    (layerHint === 'elevated' && t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) ||
    (t.roadStyle === 'highway' && (t.roadDir !== undefined || layerHint === 'elevated'))
  ) {
    // 2-wide elevated/bridge/shore highway: directional carriageway with fast (-0.18) and slow (+0.18) lanes
    return laneSlot === 0 ? -0.18 : 0.18;
  }
  if (t.roadStyle === 'highway') return 0.18;
  if (t.roadStyle === 'one_way') return laneSlot === 0 ? -0.12 : 0.12;
  return 0.16;
}

/** Signal mask encoding stored in `buildSignalMask` bytes. */
export const SIGNAL_MODE_CODE = {
  none: 0,
  auto: 1,
  transit_priority: 2,
  ns_priority: 3,
  ew_priority: 4,
  all_way_stop: 5,
} as const;

/**
 * Synchronized signal cycle supporting per-intersection timing modes:
 * - auto / transit_priority (1, 2): 8.4s cycle, E-W 0..0.45, N-S 0.50..0.95
 * - ns_priority (3): 8.4s cycle, N-S 0.35..0.95 (60%), E-W 0..0.30 (30%)
 * - ew_priority (4): 8.4s cycle, E-W 0..0.60 (60%), N-S 0.65..0.95 (30%)
 * - all_way_stop (5): quick 4.8s alternating cycle
 */
export function isTrafficAxisGreen(timeSec: number, isEastWest: boolean, mode = 1): boolean {
  if (mode === SIGNAL_MODE_CODE.all_way_stop) {
    const c = (((timeSec % 4.8) + 4.8) % 4.8) / 4.8;
    return isEastWest ? c < 0.44 : c >= 0.5 && c < 0.94;
  }
  const cycle = (((timeSec % 8.4) + 8.4) % 8.4) / 8.4;
  if (mode === SIGNAL_MODE_CODE.ns_priority) {
    return isEastWest ? cycle < 0.30 : cycle >= 0.35 && cycle < 0.95;
  }
  if (mode === SIGNAL_MODE_CODE.ew_priority) {
    return isEastWest ? cycle < 0.60 : cycle >= 0.65 && cycle < 0.95;
  }
  return isEastWest ? cycle < 0.45 : cycle >= 0.50 && cycle < 0.95;
}

function isPavedRoadNeighbor(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.isTunnel || t.tunnelTube) return false;
  return (
    (t.structure === 'road' && t.roadStyle !== 'dirt') ||
    t.structure === 'roundabout' ||
    t.structure === 'toll_booth' ||
    t.structure === 'bridge' ||
    t.structure === 'drawbridge'
  );
}

/**
 * Builds a fast flat lookup of paved 3/4-way intersection tiles carrying signal mode codes (0 = none, 1..5 = mode).
 */
export function buildSignalMask(tiles: Tile[][], out?: Uint8Array): Uint8Array {
  const mask = out ?? new Uint8Array(MAP_SIZE * MAP_SIZE);
  mask.fill(0);
  for (let y = 1; y < MAP_SIZE - 1; y++) {
    const row = tiles[y];
    for (let x = 1; x < MAP_SIZE - 1; x++) {
      const t = row[x];
      if (!t || (t.structure !== 'road' && t.structure !== 'toll_booth')) continue;
      if (t.roadStyle === 'dirt' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated') continue;
      if (t.isTunnel || t.tunnelTube || t.elevatedDeck) continue;
      let deg = 0;
      if (isPavedRoadNeighbor(tiles[y - 1][x])) deg++;
      if (isPavedRoadNeighbor(tiles[y + 1][x])) deg++;
      if (isPavedRoadNeighbor(row[x - 1])) deg++;
      if (isPavedRoadNeighbor(row[x + 1])) deg++;
      if (deg >= 3) {
        const ic = t.intersectionControl;
        mask[y * MAP_SIZE + x] = ic ? (SIGNAL_MODE_CODE[ic] ?? 1) : 1;
      }
    }
  }
  return mask;
}

/**
 * Arc-length parameterized 3D polyline with filleted corners for smooth motion and curved trails.
 */
export class SplinePath {
  public readonly xs: Float32Array;
  public readonly ys: Float32Array;
  public readonly zs: Float32Array;
  public readonly cumS: Float32Array;
  public readonly count: number;
  public readonly totalLen: number;
  public readonly closed: boolean;

  constructor(ptsX: number[], ptsY: number[], ptsZ: number[], closed = false) {
    this.closed = closed;
    this.count = ptsX.length;
    this.xs = new Float32Array(ptsX);
    this.ys = new Float32Array(ptsY);
    this.zs = new Float32Array(ptsZ);
    this.cumS = new Float32Array(this.count);
    let s = 0;
    for (let i = 1; i < this.count; i++) {
      s += Math.hypot(ptsX[i] - ptsX[i - 1], ptsY[i] - ptsY[i - 1], ptsZ[i] - ptsZ[i - 1]);
      this.cumS[i] = s;
    }
    this.totalLen = s;
  }

  /**
   * Sample position + unit tangent at arc-length `dist` into `out = [x, y, z, dx, dy, dz]`.
   */
  public sampleAt(dist: number, out: Float64Array): void {
    const n = this.count;
    if (n === 0) return;
    if (n === 1 || this.totalLen <= 1e-5) {
      out[0] = this.xs[0];
      out[1] = this.ys[0];
      out[2] = this.zs[0];
      out[3] = 0;
      out[4] = 0;
      out[5] = 1;
      return;
    }
    let d = dist;
    if (this.closed) {
      d = ((d % this.totalLen) + this.totalLen) % this.totalLen;
    } else {
      d = clamp(d, 0, this.totalLen);
    }

    // Binary search cumS
    let lo = 0;
    let hi = n - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (this.cumS[mid] <= d) lo = mid;
      else hi = mid - 1;
    }

    const s0 = this.cumS[lo];
    const s1 = this.cumS[lo + 1];
    const segLen = Math.max(1e-6, s1 - s0);
    const t = clamp((d - s0) / segLen, 0, 1);

    const x0 = this.xs[lo], x1 = this.xs[lo + 1];
    const y0 = this.ys[lo], y1 = this.ys[lo + 1];
    const z0 = this.zs[lo], z1 = this.zs[lo + 1];

    out[0] = x0 + (x1 - x0) * t;
    out[1] = y0 + (y1 - y0) * t;
    out[2] = z0 + (z1 - z0) * t;

    let dx = (x1 - x0) / segLen;
    let dy = (y1 - y0) / segLen;
    let dz = (z1 - z0) / segLen;
    const hl = Math.hypot(dx, dy, dz) || 1;
    out[3] = dx / hl;
    out[4] = dy / hl;
    out[5] = dz / hl;
  }
}

/**
 * Expand a tile coordinate polyline into smooth world-XZ waypoints, subdividing any tile that carries `curveGeom`
 * in the exact traversal direction (forward or reverse) so vehicles and trains hug curved roads and tracks.
 */
export function expandCurveTilePoints(
  tiles: Tile[][],
  tileCoords: ReadonlyArray<{ x: number; y: number }>,
  ptsOut: Array<[number, number]>,
  stepsPerCurveTile = 4,
  isRail = false,
  /** Packed `y * MAP_SIZE + x` tiles a ground-level train passes UNDER an el_rail deck (see `railUnderDeckTiles`). */
  underDeck?: ReadonlySet<number>
): void {
  const push = (wx: number, wz: number): void => {
    const last = ptsOut[ptsOut.length - 1];
    if (last && Math.hypot(wx - last[0], wz - last[1]) < 1e-4) return;
    ptsOut.push([wx, wz]);
  };
  const n = tileCoords.length;
  const steps = Math.max(2, stepsPerCurveTile);
  for (let k = 0; k < n; k++) {
    const curr = tileCoords[k];
    const t = tiles[curr.y]?.[curr.x];
    // Rail trains follow a curved viaduct (isolated `elevatedDeck.curveGeom`) unless they pass under it at grade.
    const cg = isRail
      ? underDeck?.has(curr.y * MAP_SIZE + curr.x)
        ? getRailCurveGeom(t)
        : (getElRailCurveGeom(t) ?? getRailCurveGeom(t))
      : t?.curveGeom;
    if (!cg) {
      push(curr.x + 0.5, curr.y + 0.5);
      continue;
    }
    const inWX = curr.x + cg.inPt[0];
    const inWZ = curr.y + cg.inPt[1];
    const outWX = curr.x + cg.outPt[0];
    const outWZ = curr.y + cg.outPt[1];
    let forward = true;
    if (k > 0) {
      const prev = tileCoords[k - 1];
      const px = prev.x + 0.5;
      const pz = prev.y + 0.5;
      const dIn = Math.hypot(px - inWX, pz - inWZ);
      const dOut = Math.hypot(px - outWX, pz - outWZ);
      forward = dIn <= dOut;
    } else if (k + 1 < n) {
      const next = tileCoords[k + 1];
      const nx = next.x + 0.5;
      const nz = next.y + 0.5;
      const dIn = Math.hypot(nx - inWX, nz - inWZ);
      const dOut = Math.hypot(nx - outWX, nz - outWZ);
      forward = dOut <= dIn;
    }
    for (let s = 0; s <= steps; s++) {
      const u = forward ? s / steps : 1 - s / steps;
      const mu = 1 - u;
      const lx = mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0];
      const lz = mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1];
      push(curr.x + lx, curr.y + lz);
    }
  }
}

/**
 * Build a filleted `SplinePath` from raw XZ waypoints `[x0, z0, x1, z1, ...]` and sample Y
 * from `sampleWorldHeight` (`atGrade`: a street or rail passing under an overpass, see there). Rounds 90° turns with a 0.28-tile quadratic corner bevel.
 */
export function buildFilletedSpline(
  rawXZ: Array<readonly [number, number]>,
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  layerHint: LayerHint,
  closed = false,
  filletR = 0.28,
  explicitYs?: number[],
  atGrade: SplineGrade = false
): SplinePath {
  const xs: number[] = [];
  const ys: number[] = [];
  const zs: number[] = [];
  const hScratch: HeightSample = { y: 0, hidden: false };
  const fixedY = new Set<number>();

  const pushPt = (px: number, pz: number, py?: number): void => {
    const lastIdx = xs.length - 1;
    if (lastIdx >= 0 && Math.hypot(px - xs[lastIdx], pz - zs[lastIdx]) < 0.01) return;
    const h =
      py !== undefined ? py : sampleWorldHeight(mesh, tiles, px, pz, layerHint, hScratch, atGrade === 'auto' ? false : atGrade).y;
    if (py !== undefined) fixedY.add(xs.length);
    xs.push(px);
    ys.push(h);
    zs.push(pz);
  };

  const n = rawXZ.length;
  if (n <= 2) {
    for (let i = 0; i < n; i++) pushPt(rawXZ[i][0], rawXZ[i][1], explicitYs?.[i]);
    if (closed && n === 2) pushPt(rawXZ[0][0], rawXZ[0][1], explicitYs?.[0]);
    return new SplinePath(xs, ys, zs, closed);
  }

  for (let i = 0; i < n; i++) {
    if (!closed && (i === 0 || i === n - 1)) {
      pushPt(rawXZ[i][0], rawXZ[i][1], explicitYs?.[i]);
      continue;
    }
    const prev = rawXZ[(i - 1 + n) % n];
    const curr = rawXZ[i];
    const next = rawXZ[(i + 1) % n];

    let dx0 = curr[0] - prev[0];
    let dz0 = curr[1] - prev[1];
    const l0 = Math.hypot(dx0, dz0);
    let dx1 = next[0] - curr[0];
    let dz1 = next[1] - curr[1];
    const l1 = Math.hypot(dx1, dz1);

    if (l0 < 1e-4 || l1 < 1e-4) {
      pushPt(curr[0], curr[1], explicitYs?.[i]);
      continue;
    }
    dx0 /= l0;
    dz0 /= l0;
    dx1 /= l1;
    dz1 /= l1;

    const dot = dx0 * dx1 + dz0 * dz1;
    // Straight or near-straight: no bevel needed
    if (dot > 0.96) {
      pushPt(curr[0], curr[1], explicitYs?.[i]);
      continue;
    }

    const r = Math.min(filletR, l0 * 0.42, l1 * 0.42);
    const ax = curr[0] - dx0 * r;
    const az = curr[1] - dz0 * r;
    const bx = curr[0] + dx1 * r;
    const bz = curr[1] + dz1 * r;
    const cy = explicitYs?.[i];

    // 4-step quadratic Bezier bevel across the corner
    for (let s = 0; s <= 3; s++) {
      const u = s / 3;
      const iu = 1 - u;
      const px = iu * iu * ax + 2 * iu * u * curr[0] + u * u * bx;
      const pz = iu * iu * az + 2 * iu * u * curr[1] + u * u * bz;
      pushPt(px, pz, cy);
    }
  }

  // 'auto': a vehicle on this line is at grade only where it crosses an overpass deck, so resample the heights
  // with the heading each point actually has along the line
  if (atGrade === 'auto' && layerHint === 'surface') {
    const m = xs.length;
    for (let i = 0; i < m; i++) {
      if (fixedY.has(i)) continue;
      const a = Math.max(0, i - 1);
      const b = Math.min(m - 1, i + 1);
      const heading: [number, number] = [xs[b] - xs[a], zs[b] - zs[a]];
      ys[i] = sampleWorldHeight(mesh, tiles, xs[i], zs[i], layerHint, hScratch, heading).y;
    }
  }

  if (closed && xs.length > 0) {
    xs.push(xs[0]);
    ys.push(ys[0]);
    zs.push(zs[0]);
  }
  return new SplinePath(xs, ys, zs, closed);
}
