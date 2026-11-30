/**
 * AD9 street tramway: wherever a tram line runs (Tile.tramRouteMask, stamped by evaluateCitySystems), the road gets
 * a grooved double track (TRAM_TRACK_OFFSET either side of the centreline, matching where dynamic/transit.ts drives
 * the trams) and an overhead contact wire per track, hung from span-wire poles on the pavements every other tile.
 * Wires and poles are near-only detail; the rail strips stay at every zoom so the route still reads from afar.
 */
import type { Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { V3, rgb } from '../geoKit.ts';
import { TRAM_E, TRAM_GAUGE_HALF, TRAM_N, TRAM_S, TRAM_TRACK_OFFSET, TRAM_W, TRAM_WIRE_H, nearOnly, offsetPolyline } from './railGeom.ts';
import { emitCatenaryPortal } from './railTrack.ts';
import { roadWidthSpec, surfaceRoadYAt } from './splines.ts';
import { emitConformingTrackRibbon } from './surfaceRoads.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';

const TC = {
  bed: rgb('#5d6470'),
  rail: rgb('#c9d2dc'),
  wire: rgb('#2d3238'),
};

/** Lift of the tram bed and rail strips above the road surface. */
export const TRAM_BED_Y = 0.0062;
export const TRAM_RAIL_Y = 0.0076;
/** Cap on the extra curvature-proportional lift of interior tram track points. */
const TRAM_SLOPE_LIFT_MAX = 0.02;

const EDGE: Record<number, [number, number]> = {
  [TRAM_N]: [0.5, 0],
  [TRAM_E]: [1, 0.5],
  [TRAM_S]: [0.5, 1],
  [TRAM_W]: [0, 0.5],
};

/** Centre polylines (tile-local XZ in 0..1) the tram track follows on a tile with route mask `mask`. */
export function tramCentrePaths(mask: number): Array<Array<[number, number]>> {
  const bits = [TRAM_N, TRAM_E, TRAM_S, TRAM_W].filter((b) => mask & b);
  if (bits.length === 0) return [];
  if (bits.length === 2) {
    const [a, b] = [EDGE[bits[0]], EDGE[bits[1]]];
    const opposite = (bits[0] | bits[1]) === (TRAM_N | TRAM_S) || (bits[0] | bits[1]) === (TRAM_E | TRAM_W);
    const pts: Array<[number, number]> = [];
    const n = opposite ? 4 : 6;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      if (opposite) {
        pts.push([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
      } else {
        // Quadratic curve through the tile centre (control point) between the two edge midpoints
        const iu = 1 - u;
        pts.push([iu * iu * a[0] + 2 * iu * u * 0.5 + u * u * b[0], iu * iu * a[1] + 2 * iu * u * 0.5 + u * u * b[1]]);
      }
    }
    return [pts];
  }
  // Stub, tee or crossing: one arm from the centre to each connected edge
  return bits.map((bit) => {
    const e = EDGE[bit];
    const arm: Array<[number, number]> = [];
    for (let i = 0; i <= 3; i++) {
      const u = i / 3;
      arm.push([0.5 + (e[0] - 0.5) * u, 0.5 + (e[1] - 0.5) * u]);
    }
    return arm;
  });
}

export function emitTramwayTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const mask = t.tramRouteMask ?? 0;
  if (!mask) return;
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gMetal = ctx.batches.metal;
  const yAt = (x: number, z: number): number =>
    surfaceRoadYAt(mesh, tiles, Math.max(tx, Math.min(tx + 1 - 1e-5, x)), Math.max(ty, Math.min(ty + 1 - 1e-5, z)));

  for (const local of tramCentrePaths(mask)) {
    const centre: V3[] = local.map(([lx, lz]) => [tx + lx, yAt(tx + lx, ty + lz), ty + lz]);
    // The road ribbon interpolates linearly between its own vertices, so on a curved slope it can rise above our
    // sampled points. Lift interior points by the second difference (the chord-sag bound); endpoints stay put so
    // neighbouring tiles still meet at the shared edge.
    const ys = centre.map((p) => p[1]);
    for (let i = 1; i < centre.length - 1; i++) {
      centre[i][1] += Math.min(TRAM_SLOPE_LIFT_MAX, Math.abs(ys[i - 1] - 2 * ys[i] + ys[i + 1]) * 0.5);
    }
    for (const side of [-1, 1]) {
      const rawTrack = offsetPolyline(centre, () => side * TRAM_TRACK_OFFSET);
      const track: V3[] = rawTrack.map(([px, , pz], idx) => {
        const lift = idx > 0 && idx < centre.length - 1
          ? Math.min(TRAM_SLOPE_LIFT_MAX, Math.abs(ys[idx - 1] - 2 * ys[idx] + ys[idx + 1]) * 0.5)
          : 0;
        return [px, yAt(px, pz) + lift, pz];
      });
      // Bed and rails sit above everything the street draws (cobble pavers reach +0.004, zebra stripes +0.0038),
      // and bank/clip across sloped & diagonal-creased terrain so neither side dips below the road surface.
      emitConformingTrackRibbon(gGround, mesh, tiles, tx, ty, track, TRAM_GAUGE_HALF * 2 + 0.03, TC.bed, TRAM_BED_Y);
      emitConformingTrackRibbon(gMetal, mesh, tiles, tx, ty, track, 0.012, TC.rail, TRAM_RAIL_Y, TRAM_GAUGE_HALF);
      emitConformingTrackRibbon(gMetal, mesh, tiles, tx, ty, track, 0.012, TC.rail, TRAM_RAIL_Y, -TRAM_GAUGE_HALF);
      nearOnly(gMetal, () => gMetal.ribbon(track, 0.006, TC.wire, TRAM_WIRE_H));
    }
    // Span-wire poles sample pavement height at each kerb pole position rather than tile centre
  }

  // Span-wire poles on the pavements, every other tile along straight runs
  const straight = mask === (TRAM_N | TRAM_S) || mask === (TRAM_E | TRAM_W);
  if (straight && (tx + ty) % 2 === 0) {
    const ns = mask === (TRAM_N | TRAM_S);
    const raw = getEffectiveRoadStyle(t);
    const spec = roadWidthSpec(raw === 'highway_elevated' ? 'highway' : raw, t.level);
    const half = Math.min(0.42, spec.kRoad + 0.06);
    const y = yAt(tx + 0.5, ty + 0.5);
    const yMastMin = ns
      ? Math.min(yAt(tx + 0.5 - half, ty + 0.5), yAt(tx + 0.5 + half, ty + 0.5))
      : Math.min(yAt(tx + 0.5, ty + 0.5 - half), yAt(tx + 0.5, ty + 0.5 + half));
    emitCatenaryPortal(gMetal, [tx + 0.5, y, ty + 0.5], ns ? 0 : 1, ns ? 1 : 0, half, yMastMin + spec.sidewalkH - 0.01, y + TRAM_WIRE_H, TRAM_TRACK_OFFSET);
  }
}
