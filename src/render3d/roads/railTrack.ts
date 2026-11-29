/**
 * AD9 rail track pieces shared by plain rail_track tiles (tunnelsRail.ts) and the el-rail viaduct (elevated.ts):
 * double track with gauntlet tapers, sleepers, railheads at RAIL_HEAD_Y and overhead catenary (near-only).
 * Kept apart from tunnelsRail.ts so elevated.ts can use it without an import cycle through tunnelsRail's palette.
 */
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { GeoBatch, V3, rgb } from '../geoKit.ts';
import { buildDeckFrames, emitProfile } from './elevated.ts';
import { RAIL_GAUGE_HALF, RAIL_HEAD_Y, RAIL_TRACK_OFFSET, RAIL_WIRE_H, nearOnly, offsetPolyline } from './railGeom.ts';

const C = {
  ballast: rgb('#6b6964'),
  ballastTop: rgb('#7d7a73'),
  railTop: rgb('#eef2f6'),
  tieWood: rgb('#5a381e'),
  railSteel: rgb('#dce2ea'),
};

export function emitSleepersAlong(g: GeoBatch, pts: V3[], spacing = 0.15, length = 0.34): void {
  if (pts.length < 2) return;
  let nextD = 0.075;
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const dz = b[2] - a[2];
    const len = Math.hypot(dx, dz);
    if (len < 1e-4) continue;
    const rotY = Math.atan2(dz, dx);
    while (nextD <= acc + len) {
      const u = (nextD - acc) / len;
      const px = a[0] + dx * u;
      const py = a[1] + dy * u;
      const pz = a[2] + dz * u;
      g.box(px, py - 0.004, pz, 0.04, 0.018, length, C.tieWood, { rotY, noBottom: true });
      nextD += spacing;
    }
    acc += len;
  }
}

/** Catenary colours (AD9): galvanised masts, dark contact wire. */
const CAT = {
  mast: rgb('#7d8794'),
  beam: rgb('#6b7480'),
  wire: rgb('#2d3238'),
};

/**
 * AD9 double-track bed along `pts`: wide ballast with sloped shoulders, a sleeper row and two raised rails per track.
 * `factor(u)` (u = arc fraction) is the double-track factor: the two tracks sit at +-RAIL_TRACK_OFFSET * factor, so a
 * tile next to a single-track piece (portal, station, depot) closes them into one track (a gauntlet).
 * `wires` adds the overhead contact wire above each track (near-only).
 */
export function emitDoubleTrackAlong(
  ctx: ChunkBuildContext,
  pts: V3[],
  factor: (u: number) => number,
  wires: boolean,
  ballast = true,
  groundYAt?: (x: number, z: number) => number
): void {
  if (pts.length < 2) return;
  const F = buildDeckFrames(pts);
  if (F.length < 2) return;
  if (groundYAt) {
    for (const f of F) {
      const yPos = groundYAt(f.x + f.nx * 0.34, f.z + f.nz * 0.34);
      const yNeg = groundYAt(f.x - f.nx * 0.34, f.z - f.nz * 0.34);
      f.y = Math.max(f.y, (yPos + yNeg) * 0.5);
      f.bank = (yPos - yNeg) / 0.68;
    }
  }
  if (ballast) {
    emitProfile(
      ctx.batches.ground,
      F,
      [
        [0.37, -0.008],
        [0.3, 0.026],
        [-0.3, 0.026],
        [-0.37, -0.008],
      ],
      [C.ballast, C.ballastTop, C.ballast],
      false
    );
  }
  for (const side of [-1, 1]) {
    const rawTrack = offsetPolyline(pts, (u) => side * RAIL_TRACK_OFFSET * factor(u));
    const track: V3[] = groundYAt
      ? rawTrack.map(([px, py, pz]) => [px, Math.max(py, groundYAt(px, pz)), pz])
      : rawTrack;
    const lifted = track.map((p): V3 => [p[0], p[1] + 0.024, p[2]]);
    nearOnly(ctx.batches.solid, () => emitSleepersAlong(ctx.batches.solid, lifted, 0.11, 0.19));
    const TF = buildDeckFrames(track);
    if (TF.length < 2) continue;
    if (groundYAt) {
      for (const tf of TF) {
        const yPos = groundYAt(tf.x + tf.nx * 0.1, tf.z + tf.nz * 0.1);
        const yNeg = groundYAt(tf.x - tf.nx * 0.1, tf.z - tf.nz * 0.1);
        tf.bank = (yPos - yNeg) / 0.2;
      }
    }
    for (const ro of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
      emitProfile(
        ctx.batches.metal,
        TF,
        [
          [ro + 0.009, RAIL_HEAD_Y - 0.018],
          [ro + 0.009, RAIL_HEAD_Y],
          [ro - 0.009, RAIL_HEAD_Y],
          [ro - 0.009, RAIL_HEAD_Y - 0.018],
        ],
        [C.railSteel, C.railTop, C.railSteel],
        false
      );
    }
    if (wires) {
      nearOnly(ctx.batches.metal, () => ctx.batches.metal.ribbon(track, 0.007, CAT.wire, RAIL_HEAD_Y + RAIL_WIRE_H));
    }
  }
}

/**
 * Portal mast pair with a headspan beam across both tracks at world point `p`, track direction (dx, dz).
 * `halfSpan` is the mast distance from the centreline, `baseY` the mast foot, `wireY` the contact wire. Near-only.
 */
export function emitCatenaryPortal(
  g: GeoBatch,
  p: V3,
  dx: number,
  dz: number,
  halfSpan: number,
  baseY: number,
  wireY: number,
  trackOffset = RAIL_TRACK_OFFSET
): void {
  const nx = -dz;
  const nz = dx;
  const topY = wireY + 0.045;
  const rotY = Math.atan2(dz, dx);
  nearOnly(g, () => {
    for (const s of [-1, 1]) {
      g.box(p[0] + nx * halfSpan * s, baseY, p[2] + nz * halfSpan * s, 0.022, topY - baseY, 0.022, CAT.mast, { noBottom: true });
    }
    // Headspan beam across the tracks, and droppers down to each contact wire
    g.box(p[0], topY - 0.014, p[2], 0.018, 0.016, halfSpan * 2 + 0.03, CAT.beam, { rotY, noBottom: true });
    for (const s of [-1, 1]) {
      const o = trackOffset * s;
      g.box(p[0] + nx * o, wireY, p[2] + nz * o, 0.006, topY - 0.014 - wireY, 0.006, CAT.wire, { noBottom: true });
    }
  });
}

