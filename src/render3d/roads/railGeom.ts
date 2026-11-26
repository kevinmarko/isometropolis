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
import type { Tile } from '../../types.ts';
import type { GeoBatch } from '../geoKit.ts';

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
export function railTrackFactorAt(tiles: Tile[][], x: number, z: number, dx = 0, dz = 1): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  if (!isDoubleTrackTile(t)) return 0;
  let f = 1;
  const fx = x - tx;
  const fz = z - ty;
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

/** Railhead height the rolling stock rides on at a tile: every drawn track piece puts its railhead at RAIL_HEAD_Y. */
export function railHeadLiftAt(tiles: Tile[][], x: number, z: number): number {
  const t = tiles[Math.floor(z)]?.[Math.floor(x)];
  if (!t) return 0;
  // Level crossings: rails sit flush with the road planks
  if (t.hasRailCrossing && t.structure === 'road') return RAIL_HEAD_CROSSING_Y;
  if (isDoubleTrackTile(t) || t.tunnelTube?.kind === 'rail') return RAIL_HEAD_Y;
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
export function offsetPolyline(pts: ReadonlyArray<readonly [number, number, number]>, lat: (u: number) => number): Array<[number, number, number]> {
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
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const o = lat(cum[i] / total);
    out.push([pts[i][0] - dz * o, pts[i][1], pts[i][2] + dx * o]);
  }
  return out;
}
