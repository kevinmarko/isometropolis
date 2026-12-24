/**
 * AD9 rail track pieces shared by plain rail_track tiles (tunnelsRail.ts) and the el-rail viaduct (elevated.ts):
 * double track with gauntlet tapers, sleepers, railheads at RAIL_HEAD_Y and overhead catenary (near-only).
 * Kept apart from tunnelsRail.ts so elevated.ts can use it without an import cycle through tunnelsRail's palette.
 */
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { GeoBatch, RGB, V3, rgb } from '../geoKit.ts';
import { type DeckFrame, buildDeckFrames } from './elevated.ts';
import { RAIL_GAUGE_HALF, RAIL_HEAD_Y, RAIL_TRACK_OFFSET, RAIL_WIRE_H, nearOnly } from './railGeom.ts';

const C = {
  // [ad11] Same lift as the el-rail viaduct bed (elevated.ts): lighter gravel, weathered ties, less hatching
  ballast: rgb('#7c7a73'),
  ballastTop: rgb('#908c83'),
  railTop: rgb('#eef2f6'),
  tieWood: rgb('#6b4a2e'),
  railSteel: rgb('#dce2ea'),
};

export function emitSleepersAlong(g: GeoBatch, pts: V3[], spacing = 0.15, length = 0.34, initialPhase = 0): void {
  if (pts.length < 2) return;
  const phase = initialPhase > 0 && Number.isFinite(initialPhase) ? initialPhase % spacing : 0;
  let nextD = (spacing * 1.5 - phase) % spacing;
  if (nextD < 1e-4) nextD += spacing;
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

/** Per-frame lateral curvature bounds { kPos, kNeg } derived from segment normal rotation and optional Bezier endpoint curvatures. */
export function frameCurvatures(
  F: ReadonlyArray<DeckFrame>,
  endCurv?: [number, number]
): { kPos: number[]; kNeg: number[] } {
  const n = F.length;
  const kPos = new Array<number>(n).fill(0);
  const kNeg = new Array<number>(n).fill(0);
  if (n < 2) return { kPos, kNeg };
  const segK = new Array<number>(n - 1).fill(0);
  for (let i = 0; i < n - 1; i++) {
    const a = F[i];
    const b = F[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const ds = Math.hypot(dx, dz);
    if (ds > 1e-5) {
      const ux = dx / ds;
      const uz = dz / ds;
      segK[i] = -((b.nx - a.nx) * ux + (b.nz - a.nz) * uz) / ds;
    }
  }
  for (let i = 1; i < n - 1; i++) {
    kPos[i] = Math.max(0, segK[i - 1], segK[i]);
    kNeg[i] = Math.max(0, -segK[i - 1], -segK[i]);
  }
  if (endCurv) {
    kPos[0] = Math.max(0, endCurv[0], segK[0]);
    kNeg[0] = Math.max(0, -endCurv[0], -segK[0]);
    kPos[n - 1] = Math.max(0, endCurv[1], segK[n - 2]);
    kNeg[n - 1] = Math.max(0, -endCurv[1], -segK[n - 2]);
  } else {
    kPos[0] = Math.max(0, segK[0]);
    kNeg[0] = Math.max(0, -segK[0]);
    kPos[n - 1] = Math.max(0, segK[n - 2]);
    kNeg[n - 1] = Math.max(0, -segK[n - 2]);
  }
  return { kPos, kNeg };
}

/** Clamp lateral offset `o` away from the evolute `1 / |kappa|` using safety factor `< 1`. */
export function clampOffset(o: number, kp: number, kn: number, safety = 0.72): number {
  if (o > 0 && kp > 0.2) return Math.min(o, safety / kp);
  if (o < 0 && kn > 0.2) return -Math.min(-o, safety / kn);
  return o;
}

function emitUpTri(g: GeoBatch, a: V3, b: V3, c: V3, col: RGB): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (Math.hypot(nx, ny, nz) <= 1e-8) return;
  if (ny >= 0) g.tri(a, b, c, col);
  else g.tri(a, c, b, col);
}

export function emitUpQuad(g: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB): void {
  emitUpTri(g, a, b, c, col);
  emitUpTri(g, a, c, d, col);
}

/** Upward-facing flat ribbon safe against sharp curvature / cusp folds. */
export function emitUpRibbon(g: GeoBatch, pts: V3[], width: number, col: RGB, lift = 0): void {
  if (pts.length < 2) return;
  const clean: V3[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const prev = clean[clean.length - 1];
    if (Math.hypot(pts[i][0] - prev[0], pts[i][2] - prev[2]) > 1e-6) clean.push(pts[i]);
  }
  if (clean.length < 2) return;
  const hw = width * 0.5;
  const left: V3[] = [];
  const right: V3[] = [];
  for (let i = 0; i < clean.length; i++) {
    const p = clean[i];
    const pPrev = clean[Math.max(0, i - 1)];
    const pNext = clean[Math.min(clean.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[2] - pPrev[2];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const nx = -dz;
    const nz = dx;
    left.push([p[0] + nx * hw, p[1] + lift, p[2] + nz * hw]);
    right.push([p[0] - nx * hw, p[1] + lift, p[2] - nz * hw]);
  }
  for (let i = 0; i < clean.length - 1; i++) {
    emitUpQuad(g, right[i], left[i], left[i + 1], right[i + 1], col);
  }
}

/** Curvature-clamped rail ballast strip along `F` with upward-guaranteed faces. */
export function emitClampedBallast(
  g: GeoBatch,
  F: ReadonlyArray<DeckFrame>,
  endCurv?: [number, number],
  opts?: { outerHalf?: number; innerHalf?: number; yTop?: number; yBot?: number; sideCol?: RGB; topCol?: RGB }
): void {
  if (F.length < 2) return;
  const outerW = opts?.outerHalf ?? 0.37;
  const innerW = opts?.innerHalf ?? 0.30;
  const yTop = opts?.yTop ?? 0.026;
  const yBot = opts?.yBot ?? -0.008;
  const sideCol = opts?.sideCol ?? C.ballast;
  const topCol = opts?.topCol ?? C.ballastTop;
  const { kPos, kNeg } = frameCurvatures(F, endCurv);
  const pt = (f: DeckFrame, o: number, y: number): V3 => [f.x + f.nx * o, f.y + y + f.bank * o, f.z + f.nz * o];
  const pA: V3[] = [];
  const pB: V3[] = [];
  const pC: V3[] = [];
  const pD: V3[] = [];
  for (let i = 0; i < F.length; i++) {
    const f = F[i];
    const kp = kPos[i];
    const kn = kNeg[i];
    const oOuter = clampOffset(outerW, kp, kn, 0.72);
    const oInner = innerW < outerW ? Math.min(clampOffset(innerW, kp, kn, 0.72), oOuter * 0.82) : oOuter;
    const nOuter = clampOffset(-outerW, kp, kn, 0.72);
    const nInner = innerW < outerW ? Math.max(clampOffset(-innerW, kp, kn, 0.72), nOuter * 0.82) : nOuter;
    pA.push(pt(f, oOuter, yBot));
    pB.push(pt(f, oInner, yTop));
    pC.push(pt(f, nInner, yTop));
    pD.push(pt(f, nOuter, yBot));
  }
  for (let i = 0; i < F.length - 1; i++) {
    if (innerW < outerW) {
      emitUpQuad(g, pA[i], pA[i + 1], pB[i + 1], pB[i], sideCol);
    } else {
      g.quad(pA[i], pA[i + 1], pB[i + 1], pB[i], sideCol);
    }
    emitUpQuad(g, pB[i], pB[i + 1], pC[i + 1], pC[i], topCol);
    if (innerW < outerW) {
      emitUpQuad(g, pC[i], pC[i + 1], pD[i + 1], pD[i], sideCol);
    } else {
      g.quad(pC[i], pC[i + 1], pD[i + 1], pD[i], sideCol);
    }
  }
}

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
  groundYAt?: (x: number, z: number) => number,
  startTan?: [number, number],
  endTan?: [number, number],
  initialPhase = 0,
  endCurvatures?: [number, number]
): void {
  if (pts.length < 2) return;
  let polyLen = 0;
  for (let i = 1; i < pts.length; i++) {
    polyLen += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
  }
  const workPts: V3[] = polyLen < 0.01 && pts.length > 2 ? [pts[0], pts[pts.length - 1]] : pts;
  const effEndCurv: [number, number] | undefined = polyLen < 0.01 ? [0, 0] : endCurvatures;
  const F = buildDeckFrames(workPts, 0, 0.12, startTan, endTan);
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
    emitClampedBallast(ctx.batches.ground, F, effEndCurv);
  }
  const cum: number[] = [0];
  for (let i = 1; i < F.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z));
  }
  const totalF = cum[F.length - 1] || 1;
  const { kPos, kNeg } = frameCurvatures(F, effEndCurv);

  for (const side of [-1, 1]) {
    const trackOffs: number[] = [];
    const rawTrack: V3[] = [];
    for (let i = 0; i < F.length; i++) {
      const u = cum[i] / totalF;
      const o = clampOffset(side * RAIL_TRACK_OFFSET * factor(u), kPos[i], kNeg[i], 0.65);
      trackOffs.push(o);
      rawTrack.push([F[i].x + F[i].nx * o, F[i].y, F[i].z + F[i].nz * o]);
    }
    const track: V3[] = groundYAt
      ? rawTrack.map(([px, py, pz]) => [px, Math.max(py, groundYAt(px, pz)), pz])
      : rawTrack;
    const lifted = track.map((p): V3 => [p[0], p[1] + 0.024, p[2]]);
    nearOnly(ctx.batches.solid, () => emitSleepersAlong(ctx.batches.solid, lifted, 0.11, 0.19, initialPhase));
    const TF = buildDeckFrames(track, 0, 0.12, startTan, endTan);
    if (TF.length < 2) continue;
    if (groundYAt) {
      for (const tf of TF) {
        const yPos = groundYAt(tf.x + tf.nx * 0.1, tf.z + tf.nz * 0.1);
        const yNeg = groundYAt(tf.x - tf.nx * 0.1, tf.z - tf.nz * 0.1);
        tf.bank = (yPos - yNeg) / 0.2;
      }
    }
    const scaledEndCurv: [number, number] | undefined = effEndCurv
      ? [
          effEndCurv[0] / Math.max(0.2, 1 - trackOffs[0] * effEndCurv[0]),
          effEndCurv[1] / Math.max(0.2, 1 - trackOffs[trackOffs.length - 1] * effEndCurv[1]),
        ]
      : undefined;
    const { kPos: tkPos, kNeg: tkNeg } = frameCurvatures(TF, scaledEndCurv);
    const pt = (f: DeckFrame, o: number, y: number): V3 => [f.x + f.nx * o, f.y + y + f.bank * o, f.z + f.nz * o];
    for (const ro of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
      const rOuterBot: V3[] = [];
      const rOuterTop: V3[] = [];
      const rInnerTop: V3[] = [];
      const rInnerBot: V3[] = [];
      for (let i = 0; i < TF.length; i++) {
        const oHi = clampOffset(ro + 0.009, tkPos[i], tkNeg[i], 0.72);
        const oLo = clampOffset(ro - 0.009, tkPos[i], tkNeg[i], 0.72);
        const a = Math.max(oHi, oLo);
        const b = Math.min(oHi, oLo);
        const f = TF[i];
        rOuterBot.push(pt(f, a, RAIL_HEAD_Y - 0.018));
        rOuterTop.push(pt(f, a, RAIL_HEAD_Y));
        rInnerTop.push(pt(f, b, RAIL_HEAD_Y));
        rInnerBot.push(pt(f, b, RAIL_HEAD_Y - 0.018));
      }
      for (let i = 0; i < TF.length - 1; i++) {
        ctx.batches.metal.quad(rOuterBot[i], rOuterBot[i + 1], rOuterTop[i + 1], rOuterTop[i], C.railSteel);
        emitUpQuad(ctx.batches.metal, rOuterTop[i], rOuterTop[i + 1], rInnerTop[i + 1], rInnerTop[i], C.railTop);
        ctx.batches.metal.quad(rInnerTop[i], rInnerTop[i + 1], rInnerBot[i + 1], rInnerBot[i], C.railSteel);
      }
    }
    if (wires) {
      nearOnly(ctx.batches.metal, () => emitUpRibbon(ctx.batches.metal, track, 0.007, CAT.wire, RAIL_HEAD_Y + RAIL_WIRE_H));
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

