/**
 * AD9 transit: shared track geometry constants and helpers, used by BOTH the static chunk builders (rail track,
 * el-rail viaduct, rail bridge, level crossing, tramway) and the moving vehicles in dynamic/transit.ts, so trains
 * and trams sit exactly on the rails that are drawn.
 *
 * Double track: plain rail_track, el-rail viaduct, rail bridge and level-crossing tiles carry two tracks, centred
 * RAIL_TRACK_OFFSET either side of the tile's rail centreline. Single-track pieces (tunnel portals, stations, depots,
 * transit portals) keep one track on the centreline, and a double-track tile tapers its two tracks into the single
 * one over the half tile that faces it (a gauntlet). `railTrackFactorAt` returns that same taper (1 = full double
 * track, 0 = centreline) so a vehicle's lateral offset follows the drawn rails.
 */
import { type CurveTileGeom, type Tile, getRailCurveGeom } from '../../types.ts';
import { ROAD_LIFT } from '../coords3d.ts';
import type { GeoBatch } from '../geoKit.ts';
import { railOverpassLift } from './overpassGeometry.ts';

/** Lateral offset of each running track from the rail centreline (tile units). */
export const RAIL_TRACK_OFFSET = 0.125;
/** Half gauge: each running rail sits this far either side of its track centre. */
export const RAIL_GAUGE_HALF = 0.058;
/** Railhead height above the ballast base on double-track tiles (rolling stock rides on this). */
export const RAIL_HEAD_Y = 0.05;
/** Railhead on a level crossing (flush rails on the timber apron, surfaceRoads.ts). */
export const RAIL_HEAD_CROSSING_Y = 0.028;
/** Contact wire height above the railhead (main line and el-rail). Pantographs on the models reach it. */
export const RAIL_WIRE_H = 0.19;

/** Canonical ground surface rail elevation & rail-section dimensions (shared with railTrack.ts & freight sidings). */
export const RAIL_SURFACE_LIFT = ROAD_LIFT;
export const RAIL_SURFACE_HEAD_Y = RAIL_SURFACE_LIFT + RAIL_HEAD_Y;
export const RAIL_RAIL_HALF_W = 0.009;
export const RAIL_RAIL_HEIGHT = 0.018;
export const RAIL_SLEEPER_Y = RAIL_SURFACE_LIFT + 0.024;
export const RAIL_BALLAST_TOP_Y = RAIL_SURFACE_LIFT + 0.026;

/** Street tram double track: each track this far either side of the road centreline. */
export const TRAM_TRACK_OFFSET = 0.105;
export const TRAM_GAUGE_HALF = 0.04;
/** Tram contact wire height above the road surface. */
export const TRAM_WIRE_H = 0.2;

/** Tram route bits stored in `Tile.tramRouteMask` (same order as the road topology ortho mask). */
export const TRAM_N = 1;
export const TRAM_E = 2;
export const TRAM_S = 4;
export const TRAM_W = 8;

/** Rail pieces that connect to a track at all (mirrors splines.ts `isRailConnectable`). */
export function isRailConnectTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if ((t.isTunnel || t.tunnelTube) && !t.tunnelTube?.isPortal) return t.tunnelTube?.kind === 'rail';
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'freight_depot' ||
    t.structure === 'cargo_seaport' ||
    t.structure === 'transit_portal' ||
    Boolean(t.hasRailCrossing) ||
    t.elevatedDeck?.kind === 'el_rail' ||
    t.tunnelTube?.kind === 'rail'
  );
}

/** Tiles drawn with two running tracks. */
export function isDoubleTrackTile(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.isTunnel || t.tunnelTube) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    Boolean(t.hasRailCrossing && t.structure === 'road') ||
    t.elevatedDeck?.kind === 'el_rail'
  );
}

/**
 * Double-track factor (0..1) at world (x, z) for a vehicle heading along (dx, dz): 1 on a double-track tile,
 * tapering linearly to 0 over the half tile that faces a single-track rail neighbour, 0 on single-track pieces.
 * Only tapers along the direction of travel (a station or stub beside a through line does not pinch it), which
 * matches the static geometry: tapers live on the arm that leads into the single-track neighbour.
 */
export function railCurveEdgeFactors(
  tiles: Tile[][],
  tx: number,
  ty: number,
  cg: CurveTileGeom
): [number, number] {
  const neighborFactor = (dirX: number, dirY: number, pt: [number, number]): number => {
    const sx = Math.round(-dirX);
    const sy = Math.round(-dirY);
    const px = pt[0] <= 0.15 ? -1 : pt[0] >= 0.85 ? 1 : 0;
    const py = pt[1] <= 0.15 ? -1 : pt[1] >= 0.85 ? 1 : 0;
    const candidates: Array<[number, number]> = [
      [px, py],
      [sx, sy],
      [Math.sign(sx), 0],
      [0, Math.sign(sy)],
    ];
    for (const [dx, dy] of candidates) {
      if (dx === 0 && dy === 0) continue;
      const n = tiles[ty + dy]?.[tx + dx];
      if (isRailConnectTile(n)) return isDoubleTrackTile(n) ? 1 : 0;
    }
    return 1;
  };
  return [
    neighborFactor(cg.tIn[0], cg.tIn[1], cg.inPt),
    neighborFactor(-cg.tOut[0], -cg.tOut[1], cg.outPt),
  ];
}

/** Signed curvature kappa(u) of a quadratic Bezier tile curve at parameter u in [0, 1]. */
export function bezierCurvatureAt(cg: CurveTileGeom, u: number): number {
  const mu = 1 - u;
  const dx = 2 * mu * (cg.ctrlPt[0] - cg.inPt[0]) + 2 * u * (cg.outPt[0] - cg.ctrlPt[0]);
  const dz = 2 * mu * (cg.ctrlPt[1] - cg.inPt[1]) + 2 * u * (cg.outPt[1] - cg.ctrlPt[1]);
  const ddx = 2 * (cg.outPt[0] - 2 * cg.ctrlPt[0] + cg.inPt[0]);
  const ddz = 2 * (cg.outPt[1] - 2 * cg.ctrlPt[1] + cg.inPt[1]);
  const v2 = dx * dx + dz * dz;
  const denom = Math.pow(v2, 1.5);
  if (!Number.isFinite(denom) || denom < 1e-6) return 0;
  const k = (dx * ddz - dz * ddx) / denom;
  return Number.isFinite(k) ? k : 0;
}

/** Endpoint curvatures [kappa(0), kappa(1)] of a quadratic Bezier tile curve. */
export function bezierEndCurvatures(cg: CurveTileGeom): [number, number] {
  return [bezierCurvatureAt(cg, 0), bezierCurvatureAt(cg, 1)];
}

export function railTrackFactorAt(tiles: Tile[][], x: number, z: number, dx = 0, dz = 1): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  if (!isDoubleTrackTile(t)) return 0;
  const fx = x - tx;
  const fz = z - ty;
  const cg = getRailCurveGeom(t);
  if (cg) {
    const [fS, fE] = railCurveEdgeFactors(tiles, tx, ty, cg);
    const cdx = cg.outPt[0] - cg.inPt[0];
    const cdz = cg.outPt[1] - cg.inPt[1];
    const len2 = cdx * cdx + cdz * cdz;
    const u = len2 > 1e-6 ? Math.max(0, Math.min(1, ((fx - cg.inPt[0]) * cdx + (fz - cg.inPt[1]) * cdz) / len2)) : 0.5;
    const f = u < 0.5 ? fS + (1 - fS) * (u / 0.5) : 1 + (fE - 1) * ((u - 0.5) / 0.5);
    return f < 0 ? 0 : f > 1 ? 1 : f;
  }
  let f = 1;
  const alongZ = Math.abs(dz) >= Math.abs(dx);
  // N (-z), E (+x), S (+z), W (-x): distance from the edge that faces a single-track neighbour.
  if (alongZ) {
    const n = tiles[ty - 1]?.[tx];
    if (isRailConnectTile(n) && !isDoubleTrackTile(n)) f = Math.min(f, fz / 0.5);
    const s = tiles[ty + 1]?.[tx];
    if (isRailConnectTile(s) && !isDoubleTrackTile(s)) f = Math.min(f, (1 - fz) / 0.5);
  } else {
    const e = tiles[ty]?.[tx + 1];
    if (isRailConnectTile(e) && !isDoubleTrackTile(e)) f = Math.min(f, (1 - fx) / 0.5);
    const w = tiles[ty]?.[tx - 1];
    if (isRailConnectTile(w) && !isDoubleTrackTile(w)) f = Math.min(f, fx / 0.5);
  }
  return f < 0 ? 0 : f > 1 ? 1 : f;
}

/** Edge factor for a tile edge in direction d (0=N,1=E,2=S,3=W): 1 if the neighbour there is double track. */
export function railEdgeFactor(tiles: Tile[][], tx: number, ty: number, d: 0 | 1 | 2 | 3): number {
  const nx = d === 1 ? tx + 1 : d === 3 ? tx - 1 : tx;
  const ny = d === 0 ? ty - 1 : d === 2 ? ty + 1 : ty;
  const n = tiles[ny]?.[nx];
  if (!isRailConnectTile(n)) return 1; // open end: keep both tracks (buffer stop)
  return isDoubleTrackTile(n) ? 1 : 0;
}

/** Edge factor for a diagonal corner step (dx, dy in {-1, 1}): 1 if double track or open end, 0 if single-track terminal. */
export function railDiagEdgeFactor(tiles: Tile[][], tx: number, ty: number, dx: number, dy: number): number {
  const n = tiles[ty + dy]?.[tx + dx];
  if (!isRailConnectTile(n)) return 1;
  return isDoubleTrackTile(n) ? 1 : 0;
}

/** Railhead height the rolling stock rides on at a tile: every drawn track piece puts its railhead at RAIL_HEAD_Y. */
export function railHeadLiftAt(tiles: Tile[][], x: number, z: number): number {
  const t = tiles[Math.floor(z)]?.[Math.floor(x)];
  if (!t) return 0;
  // Level crossings: rails sit flush with the road planks (overpass crossings keep ground rail at RAIL_HEAD_Y + overpass lift)
  if (t.hasRailCrossing && t.structure === 'road' && !t.hasOverpass) return RAIL_HEAD_CROSSING_Y;
  if (isDoubleTrackTile(t) || t.tunnelTube?.kind === 'rail') {
    const ovLift = t.elevatedDeck?.kind === 'el_rail' ? 0 : railOverpassLift(tiles, x, z);
    return RAIL_HEAD_Y + ovLift;
  }
  return 0;
}

/**
 * Runs `fn` with everything `g` receives redirected to its near-only LOD child (thin wires, masts, sleepers that are
 * sub-pixel at city scale). Without LOD batches (tests, tools) or inside another scope it draws into `g` itself.
 */
export function nearOnly(g: GeoBatch, fn: () => void): void {
  if (!g.lodNear || g.sink) {
    fn();
    return;
  }
  g.sink = g.lodNear;
  try {
    fn();
  } finally {
    g.sink = null;
  }
}

/** Offsets a polyline sideways by `lat(u)` (u = arc fraction 0..1) along its left normal (-dz, dx). */
export function offsetPolyline(
  pts: ReadonlyArray<readonly [number, number, number]>,
  lat: (u: number) => number,
  startTan?: [number, number],
  endTan?: [number, number]
): Array<[number, number, number]> {
  const n = pts.length;
  const cum: number[] = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
  const total = cum[n - 1] || 1;
  const out: Array<[number, number, number]> = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(n - 1, i + 1)];
    let dx = b[0] - a[0];
    let dz = b[2] - a[2];
    if (i === 0 && startTan) {
      dx = startTan[0];
      dz = startTan[1];
    } else if (i === n - 1 && endTan) {
      dx = endTan[0];
      dz = endTan[1];
    }
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const o = lat(cum[i] / total);
    out.push([pts[i][0] - dz * o, pts[i][1], pts[i][2] + dx * o]);
  }
  return out;
}

/** Lateral track centerlines relative to a tile-edge socket midpoint for a given double-track factor. */
export function railSocketTrackCenters(factor: number): readonly number[] {
  return factor <= 1e-4 ? [0] : [-RAIL_TRACK_OFFSET * factor, RAIL_TRACK_OFFSET * factor];
}

export interface LotRailSocket {
  /** Lot border tile coordinate. */
  bx: number;
  by: number;
  /** Adjacent ground rail neighbor tile coordinate. */
  nx: number;
  ny: number;
  /** World-space shared tile-edge midpoint. */
  wx: number;
  wz: number;
  /** World perimeter side of the lot: 0=+Z, 1=+X, 2=-Z, 3=-X. */
  worldSide: 0 | 1 | 2 | 3;
  /** Outward unit normal pointing from the lot edge into the rail neighbor. */
  owx: number;
  owz: number;
  /** Double-track factor on the neighbor edge (0 for single-track terminal join). */
  factor: number;
}

export interface LocalRailSocket {
  u: number;
  v: number;
  ou: number;
  ov: number;
  factor: number;
  worldSide: 0 | 1 | 2 | 3;
}

function isGroundSocketTrack(t: Tile | undefined): boolean {
  if (!t) return false;
  if (t.isTunnel && !t.tunnelTube?.isPortal) return false;
  return (
    t.structure === 'rail_track' ||
    t.structure === 'rail_bridge' ||
    Boolean(t.hasRailCrossing) ||
    Boolean(t.tunnelTube?.isPortal && t.tunnelTube.kind === 'rail')
  );
}

/**
 * Collects every ground-accessible rail boundary socket around a lot footprint `[tx..tx+w-1] × [ty..ty+h-1]`.
 * Excludes non-ramp overhead `el_rail` decks so building sidings only hook to surface/grade-accessible tracks.
 */
export function collectLotRailSockets(
  tiles: Tile[][] | undefined,
  tx: number,
  ty: number,
  w: number,
  h: number
): LotRailSocket[] {
  if (!tiles || tiles.length === 0) return [];
  const out: LotRailSocket[] = [];
  const at = (x: number, y: number): Tile | undefined => tiles[y]?.[x];

  // World side 0 (+Z) and 2 (-Z)
  for (let i = 0; i < w; i++) {
    const bx = tx + i;
    const ns = at(bx, ty + h);
    if (isGroundSocketTrack(ns)) {
      out.push({
        bx,
        by: ty + h - 1,
        nx: bx,
        ny: ty + h,
        wx: bx + 0.5,
        wz: ty + h,
        worldSide: 0,
        owx: 0,
        owz: 1,
        factor: railEdgeFactor(tiles, bx, ty + h, 0),
      });
    }
    const nn = at(bx, ty - 1);
    if (isGroundSocketTrack(nn)) {
      out.push({
        bx,
        by: ty,
        nx: bx,
        ny: ty - 1,
        wx: bx + 0.5,
        wz: ty,
        worldSide: 2,
        owx: 0,
        owz: -1,
        factor: railEdgeFactor(tiles, bx, ty - 1, 2),
      });
    }
  }

  // World side 1 (+X) and 3 (-X)
  for (let j = 0; j < h; j++) {
    const by = ty + j;
    const ne = at(tx + w, by);
    if (isGroundSocketTrack(ne)) {
      out.push({
        bx: tx + w - 1,
        by,
        nx: tx + w,
        ny: by,
        wx: tx + w,
        wz: by + 0.5,
        worldSide: 1,
        owx: 1,
        owz: 0,
        factor: railEdgeFactor(tiles, tx + w, by, 3),
      });
    }
    const nw = at(tx - 1, by);
    if (isGroundSocketTrack(nw)) {
      out.push({
        bx: tx,
        by,
        nx: tx - 1,
        ny: by,
        wx: tx,
        wz: by + 0.5,
        worldSide: 3,
        owx: -1,
        owz: 0,
        factor: railEdgeFactor(tiles, tx - 1, by, 1),
      });
    }
  }

  return out;
}

/** Projects a world-space `LotRailSocket` into a `Frame`'s local `(u, v)` coordinates. */
export function toLocalSocket(
  s: LotRailSocket,
  cx: number,
  cz: number,
  Ux: number,
  Uz: number,
  Vx: number,
  Vz: number
): LocalRailSocket {
  const dx = s.wx - cx;
  const dz = s.wz - cz;
  return {
    u: dx * Ux + dz * Uz,
    v: dx * Vx + dz * Vz,
    ou: s.owx * Ux + s.owz * Uz,
    ov: s.owx * Vx + s.owz * Vz,
    factor: s.factor,
    worldSide: s.worldSide,
  };
}
