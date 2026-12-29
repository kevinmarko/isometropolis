/**
 * Elevated Highways (2-wide with partnerOffset & 2x2 swept corners),
 * El-Rail brick arcade viaducts, Highway Ramps, and 4x4/3x3 Interchanges.
 *
 * Decks are extruded from a single closed cross-section (soffit, fascia, jersey barriers,
 * asphalt) along mitred "deck frames", so consecutive tiles share identical edge profiles
 * and join without seams. Loop ramps may bank (inner edge lower) via per-frame `bank`.
 */
import { CardinalDir8, type CurveTileGeom, MAP_SIZE, Tile, getElRailCurveGeom } from '../../types.ts';
import { getEffectiveRoadStyle, isMultiTilePrimary } from '../../sim/constants.ts';
import { emitViaductHaltTopside } from '../buildings/viaductHalt.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import {
  RAIL_HEAD_Y,
  RAIL_WIRE_H,
  bezierEndCurvatures,
  railCurveEdgeFactors,
  railDiagEdgeFactor,
  railEdgeFactor,
} from './railGeom.ts';
import {
  clampOffset,
  emitCatenaryPortal,
  emitClampedBallast,
  emitDoubleTrackAlong,
  emitUpQuad,
  frameCurvatures,
} from './railTrack.ts';
import { HIGHWAY_DECK_H, WATER_Y, groundHeightAt, isWaterTile } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { emitConifer } from '../vegetation3d.ts';
import {
  computeRoadTileTopology,
  getCloverleafPaths,
  getRampHeightAt,
  getRoadDeckHeightAt,
  roadWidthSpec,
} from './splines.ts';
import { SIDEWALK_BASE, emitSlopedCurb } from './surfaceRoads.ts';
import { elRailRampFraction } from '../../sim/elRailRamps.ts';
import { perfOn } from '../perf/perfFlags.ts';
import {
  ARM_STEPS,
  DIAG_STEPS,
  elRailArms,
  elRailBranchY,
  elRailDiagMask,
  elRailNodeY,
  elRailRunY,
  elRailSeamYAtWorld,
  elRailTileProfile,
  type ElRailTileProfile,
} from './elRailProfile.ts';
import { nearOnly } from './railGeom.ts';

/** Highway deck surface colour; shared by tunnel approach roads so the tones match. */
export const HIGHWAY_DECK_ASPHALT = rgb('#55524e');

const C = {
  // AD round 3 R2 / AD6: warm the deck toward ref3 (#7d7670) without going pale; concrete stays warm-cream
  asphalt: HIGHWAY_DECK_ASPHALT,
  asphaltRamp: rgb('#5a5753'),
  girder: rgb('#6a6f76'),
  fascia: rgb('#c4bdb0'),
  soffit: rgb('#5e5c5a'),
  barrier: rgb('#cfc8bb'),
  barrierShade: rgb('#bab3a6'),
  barrierCap: rgb('#e4ded2'),
  pier: rgb('#aaa499'),
  pierCap: rgb('#bdb6aa'),
  footing: rgb('#8e8a82'),
  white: rgb('#eef1f4'),
  yellow: rgb('#e2b23a'),
  pole: rgb('#94a3b8'),
  // [gfxRoads] deck detail: pale coping over a shadowed girder, concrete hard shoulders, darker slow lane, joints
  coping: rgb('#dcd6ca'),
  girderFace: rgb('#857f75'),
  shoulder: rgb('#8a847a'),
  joint: rgb('#45423e'),
  coolLamp: rgb('#e0f2fe'),
  warmLamp: rgb('#fde68a'),
  // El-rail brick arcade viaduct (ref4)
  brick: rgb('#9a5638'),
  brickDark: rgb('#7c4129'),
  brickRing: rgb('#b8724c'),
  archSoffit: rgb('#5a3424'),
  stoneLight: rgb('#d3c7ae'),
  stoneMid: rgb('#b3a68b'),
  // [ad11] Viaduct deck value: the bed read as a dark brown band through the bright core (dark ties on dark gravel).
  // Lighter warm gravel and weathered ties bring it up beside the pale parapets without losing the rails.
  ballast: rgb('#7f7971'),
  ballastTop: rgb('#948d83'),
  tieWood: rgb('#6b4a2e'),
  railSteel: rgb('#cfd6de'),
  // Cloverleaf infield
  infieldGrass: rgb('#6cb048'),
  leaf: rgb('#45963a'),
};

// ---------------------------------------------------------------------------
// Deck frame toolkit (exported for tunnelsRail / bridges reuse)
// ---------------------------------------------------------------------------

/** A centreline sample with its horizontal lateral normal and a bank slope (dy per unit offset). */
export interface DeckFrame {
  x: number;
  y: number;
  z: number;
  nx: number;
  nz: number;
  bank: number;
}

/** Profile vertex: lateral offset along the frame normal, height above the centreline. */
export type Prof = [number, number];

/**
 * Mitred frames along a 3D polyline. `bankK` > 0 tilts the deck into curves (inner edge
 * lower) proportionally to curvature, clamped to `maxBank` (slope).
 * Optional `startTan` / `endTan` pin exact horizontal endpoint tangents `[dx, dz]` so curved
 * segments meet straight abutting tiles with zero normal/miter kink.
 */
export function buildDeckFrames(
  pts: V3[],
  bankK = 0,
  maxBank = 0.12,
  startTan?: [number, number],
  endTan?: [number, number]
): DeckFrame[] {
  const clean: V3[] = [];
  for (const p of pts) {
    const q = clean[clean.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[2] - q[2]) > 1e-5) clean.push(p);
  }
  const n = clean.length;
  const F: DeckFrame[] = [];
  if (n < 2) return F;
  const curv: number[] = new Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    const a = clean[Math.max(0, i - 1)];
    const b = clean[i];
    const c = clean[Math.min(n - 1, i + 1)];
    let dx = c[0] - a[0];
    let dz = c[2] - a[2];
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
    F.push({ x: b[0], y: b[1], z: b[2], nx: -dz, nz: dx, bank: 0 });
    if (bankK > 0 && i > 0 && i < n - 1) {
      const d1x = b[0] - a[0], d1z = b[2] - a[2];
      const d2x = c[0] - b[0], d2z = c[2] - b[2];
      const l1 = Math.hypot(d1x, d1z) || 1;
      const l2 = Math.hypot(d2x, d2z) || 1;
      const cross = Math.max(-1, Math.min(1, (d1x * d2z - d1z * d2x) / (l1 * l2)));
      curv[i] = Math.asin(cross) / ((l1 + l2) * 0.5);
    }
  }
  if (bankK > 0) {
    for (let i = 0; i < n; i++) {
      const k = (curv[Math.max(0, i - 1)] + curv[i] * 2 + curv[Math.min(n - 1, i + 1)]) * 0.25;
      F[i].bank = Math.max(-maxBank, Math.min(maxBank, -bankK * k));
    }
  }
  return F;
}

function fp(f: DeckFrame, o: number, y: number): V3 {
  return [f.x + f.nx * o, f.y + y + f.bank * o, f.z + f.nz * o];
}

function lerpFrame(a: DeckFrame, b: DeckFrame, u: number): DeckFrame {
  let nx = a.nx + (b.nx - a.nx) * u;
  let nz = a.nz + (b.nz - a.nz) * u;
  const nl = Math.hypot(nx, nz) || 1;
  nx /= nl;
  nz /= nl;
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
    nx,
    nz,
    bank: a.bank + (b.bank - a.bank) * u,
  };
}

/**
 * Extrudes the profile edge A->B along the frames. With the cross-section traversed
 * counter-clockwise in (offset, y), every face points outward.
 */
export function emitProfileEdge(g: GeoBatch, F: DeckFrame[], A: Prof, B: Prof, col: RGB, e = 0): void {
  for (let i = 0; i < F.length - 1; i++) {
    g.quad(fp(F[i], A[0], A[1]), fp(F[i + 1], A[0], A[1]), fp(F[i + 1], B[0], B[1]), fp(F[i], B[0], B[1]), col, e);
  }
}

/** Extrudes a CCW cross-section; `cols[k]` colours edge k (null = skip that edge). */
export function emitProfile(g: GeoBatch, F: DeckFrame[], prof: Prof[], cols: Array<RGB | null>, closed = true): void {
  const m = prof.length;
  const edges = closed ? m : m - 1;
  for (let k = 0; k < edges; k++) {
    const col = cols[k];
    if (!col) continue;
    emitProfileEdge(g, F, prof[k], prof[(k + 1) % m], col);
  }
}

/** Fan-caps a convex CCW cross-section at the first (start) or last (end) frame. */
export function emitProfileCap(g: GeoBatch, F: DeckFrame[], poly: Prof[], atEnd: boolean, col: RGB): void {
  if (F.length < 2 || poly.length < 3) return;
  const f = atEnd ? F[F.length - 1] : F[0];
  const P = poly.map(([o, y]) => fp(f, o, y));
  for (let k = 1; k < P.length - 1; k++) {
    if (atEnd) g.tri(P[0], P[k + 1], P[k], col);
    else g.tri(P[0], P[k], P[k + 1], col);
  }
}

/** Painted strip [o0, o1] lying on the (possibly banked) deck. */
function emitPaintStrip(g: GeoBatch, F: DeckFrame[], o0: number, o1: number, col: RGB, lift = 0.003): void {
  for (let i = 0; i < F.length - 1; i++) {
    g.quad(fp(F[i], o0, lift), fp(F[i], o1, lift), fp(F[i + 1], o1, lift), fp(F[i + 1], o0, lift), col);
  }
}

/** Dashed paint along the frames; dash/gap measured in world units, phase continuous from `phase0`. */
function emitPaintDashes(
  g: GeoBatch,
  F: DeckFrame[],
  off: number,
  w: number,
  col: RGB,
  dash = 0.1,
  gap = 0.1,
  phase0 = 0,
  lift = 0.003
): void {
  const cycle = dash + gap;
  if (!(cycle > 1e-4) || F.length < 2) return;
  // Cumulative arc length; dashes are generated by index so the loop always terminates.
  const cum: number[] = [0];
  for (let i = 1; i < F.length; i++) cum.push(cum[i - 1] + Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z));
  const total = cum[cum.length - 1];
  const frameAt = (s: number): DeckFrame => {
    let i = 0;
    while (i < F.length - 2 && cum[i + 1] < s) i++;
    const len = cum[i + 1] - cum[i];
    return lerpFrame(F[i], F[i + 1], len > 1e-9 ? Math.max(0, Math.min(1, (s - cum[i]) / len)) : 0);
  };
  const ph = ((phase0 % cycle) + cycle) % cycle;
  const kMax = Math.ceil((total + ph) / cycle) + 1;
  for (let k = 0; k <= kMax; k++) {
    const s0 = Math.max(0, k * cycle - ph);
    const s1 = Math.min(total, k * cycle - ph + dash);
    if (s1 - s0 < 0.004) continue;
    // Split at frame vertices so dashes follow curves
    let sa = s0;
    let fa = frameAt(sa);
    for (let i = 1; i < F.length && sa < s1 - 1e-6; i++) {
      if (cum[i] <= sa + 1e-6) continue;
      const sb = Math.min(s1, cum[i]);
      const fb = frameAt(sb);
      g.quad(fp(fa, off - w / 2, lift), fp(fa, off + w / 2, lift), fp(fb, off + w / 2, lift), fp(fb, off - w / 2, lift), col);
      sa = sb;
      fa = fb;
    }
  }
}

/** Triangle whose winding is flipped if needed so its normal faces `hint`. */
export function orientedTri(g: GeoBatch, a: V3, b: V3, c: V3, col: RGB, hint: V3, e = 0): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const d = (uy * vz - uz * vy) * hint[0] + (uz * vx - ux * vz) * hint[1] + (ux * vy - uy * vx) * hint[2];
  if (d >= 0) g.tri(a, b, c, col, e);
  else g.tri(a, c, b, col, e);
}

/** Quad whose winding is flipped if needed so its normal faces `hint`. */
export function orientedQuad(g: GeoBatch, a: V3, b: V3, c: V3, d: V3, col: RGB, hint: V3): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  if (nx * hint[0] + ny * hint[1] + nz * hint[2] >= 0) g.quad(a, b, c, d, col);
  else g.quad(a, d, c, b, col);
}

export interface DeckStyle {
  width: number;
  depth: number;
  barrierH: number;
  asphalt: RGB;
  median: boolean;
  paint: 'hwy2' | 'single' | 'edges' | 'none';
  capStart: boolean;
  capEnd: boolean;
  /** Dash phase offset (world units) for continuity across tiles. */
  dashPhase?: number;
  /** Normalized [u0, u1] intervals along F where right (+hw) barrier opens for ramp/loop merges. */
  openRight?: Array<[number, number]>;
  /** Normalized [u0, u1] intervals along F where left (-hw) barrier opens for ramp/loop merges. */
  openLeft?: Array<[number, number]>;
  /** Normalized [0, taperStartBarrier] fraction tapering barrier height & slab depth from 0 at start. */
  taperStartBarrier?: number;
  /** Normalized [1 - taperEndBarrier, 1] fraction tapering barrier height down to 0 at end. */
  taperEndBarrier?: number;
  /** Optional ending deck width at u = 1 for smooth merge tapers. */
  endWidth?: number;
  /** [gfxRoads] Expansion joints as u positions along F (default: one at the start of a median deck). */
  joints?: number[];
}

/** [gfxRoads] Hard-shoulder width inside the edge of a two-carriageway deck (barrier foot included). */
export const HWY_SHOULDER_W = 0.19;
/** [gfxRoads] Deck length covered by one expansion joint. */
const JOINT_LEN = 0.022;
/** [gfxRoads] Value of the darker slow lane relative to the deck asphalt. */
const SLOW_LANE_SHADE = 0.84;

/**
 * [gfxRoads] Soft shade under the deck: darkens the vertices of `g` from index `from` by height, `k` at `yTop` for a
 * column (`upwards`) or at `yBot` for a cap beam. Colour only.
 */
export function shadeUnderDeck(g: GeoBatch, from: number, yBot: number, yTop: number, k: number, upwards: boolean): void {
  if (!perfOn('gfxRoads') || yTop - yBot <= 1e-4) return;
  const pos = g.pos;
  const col = g.col;
  for (let i = from; i < g.vertexCount; i++) {
    const u = Math.max(0, Math.min(1, (pos[i * 3 + 1] - yBot) / (yTop - yBot)));
    const f = 1 - k * (upwards ? u : 1 - u);
    col[i * 3] *= f;
    col[i * 3 + 1] *= f;
    col[i * 3 + 2] *= f;
  }
}

const BARRIER_TW = 0.024;

function mergeIntervals(raw?: Array<[number, number]>): Array<[number, number]> {
  if (!raw || raw.length === 0) return [];
  const valid: Array<[number, number]> = [];
  for (const [a, b] of raw) {
    const lo = Math.max(0, Math.min(1, Math.min(a, b)));
    const hi = Math.max(0, Math.min(1, Math.max(a, b)));
    if (hi - lo > 1e-3) valid.push([lo, hi]);
  }
  valid.sort((p, q) => p[0] - q[0]);
  const out: Array<[number, number]> = [];
  for (const iv of valid) {
    const prev = out[out.length - 1];
    if (prev && iv[0] <= prev[1] + 0.008) prev[1] = Math.max(prev[1], iv[1]);
    else out.push([iv[0], iv[1]]);
  }
  return out;
}

function inIntervals(u: number, ivs: ReadonlyArray<[number, number]>): boolean {
  for (const [lo, hi] of ivs) {
    if (u >= lo - 1e-5 && u <= hi + 1e-5) return true;
  }
  return false;
}

/**
 * [gfxRoads] Expansion joint: a dark seam across both carriageways and a short pilaster on each parapet, the rhythm
 * that breaks a long deck into spans. Near-only (a hairline at wide zoom).
 */
function emitDeckJoint(
  gSolid: GeoBatch,
  gGround: GeoBatch,
  f0: DeckFrame,
  f1: DeckFrame,
  at: { hw: number; barH: number; median: boolean; openR: boolean; openL: boolean }
): void {
  const { hw, barH, median } = at;
  const outerR = at.openR ? hw : hw - 0.055;
  const outerL = at.openL ? hw : hw - 0.055;
  const inner = median ? 0.052 : 0;
  nearOnly(gGround, () => {
    for (const [a, b] of [[outerR, inner], [-inner, -outerL]] as const) {
      gGround.quad(fp(f0, a, 0.0048), fp(f1, a, 0.0048), fp(f1, b, 0.0048), fp(f0, b, 0.0048), C.joint);
    }
  });
  if (barH < 0.03) return;
  const rotY = Math.atan2(-f0.nx, f0.nz);
  nearOnly(gSolid, () => {
    for (const side of [1, -1]) {
      if (side > 0 ? at.openR : at.openL) continue;
      const [x, y, z] = fp(f0, side * (hw - 0.006), 0);
      gSolid.box(x, y - 0.045, z, 0.05, 0.061 + barH, 0.04, C.coping, { rotY, noBottom: true });
    }
  });
}

/**
 * Concrete box-girder deck with jersey barriers on both edges. Solid parts go to `solid`,
 * the running surface + lane paint to `ground`. Supports gore merge openings (`openRight` / `openLeft`)
 * and smooth ramp entrance/exit barrier tapers.
 */
export function emitHighwayDeck(gSolid: GeoBatch, gGround: GeoBatch, F: DeckFrame[], s: DeckStyle): void {
  if (F.length < 2) return;
  const openR = mergeIntervals(s.openRight);
  const openL = mergeIntervals(s.openLeft);
  const tw = BARRIER_TW;

  // Parameterize F by cumulative horizontal arc length u in [0, 1] and split at barrier gap boundaries
  const cum: number[] = [0];
  for (let i = 1; i < F.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z));
  }
  const totalLen = cum[cum.length - 1];
  const baseU: number[] = cum.map((c, idx) => (totalLen > 1e-6 ? c / totalLen : idx / (F.length - 1)));
  const frameAtU = (u: number): DeckFrame => {
    if (u <= 0) return F[0];
    if (u >= 1) return F[F.length - 1];
    let i = 0;
    while (i < F.length - 2 && baseU[i + 1] < u) i++;
    const du = baseU[i + 1] - baseU[i];
    return lerpFrame(F[i], F[i + 1], du > 1e-8 ? Math.max(0, Math.min(1, (u - baseU[i]) / du)) : 0);
  };

  const splitSet: number[] = [...baseU];
  for (const [lo, hi] of [...openR, ...openL]) {
    if (lo > 1e-4 && lo < 1 - 1e-4) splitSet.push(lo);
    if (hi > 1e-4 && hi < 1 - 1e-4) splitSet.push(hi);
  }
  if (s.taperStartBarrier && s.taperStartBarrier > 1e-3 && s.taperStartBarrier < 1 - 1e-3) {
    splitSet.push(s.taperStartBarrier);
  }
  if (s.taperEndBarrier && s.taperEndBarrier > 1e-3 && s.taperEndBarrier < 1 - 1e-3) {
    splitSet.push(1 - s.taperEndBarrier);
  }
  splitSet.sort((a, b) => a - b);
  const U: number[] = [];
  for (const u of splitSet) {
    if (U.length === 0 || u - U[U.length - 1] > 1e-4) U.push(u);
  }
  if (U.length < 2) return;
  const FR: DeckFrame[] = U.map(frameAtU);

  const wEnd = s.endWidth ?? s.width;
  const hwAt = (u: number): number => 0.5 * (s.width + (wEnd - s.width) * u);
  const dAt = (u: number): number => {
    let sc = 1;
    if (s.taperStartBarrier && s.taperStartBarrier > 1e-4 && u < s.taperStartBarrier) {
      sc = Math.min(sc, 0.12 + 0.88 * (u / s.taperStartBarrier));
    }
    if (s.taperEndBarrier && s.taperEndBarrier > 1e-4 && u > 1 - s.taperEndBarrier) {
      sc = Math.min(sc, 0.14 + 0.86 * ((1 - u) / s.taperEndBarrier));
    }
    return s.depth * sc;
  };
  const hAt = (u: number): number => {
    let sc = 1;
    if (s.taperStartBarrier && s.taperStartBarrier > 1e-4 && u < s.taperStartBarrier) {
      sc = Math.min(sc, u / s.taperStartBarrier);
    }
    if (s.taperEndBarrier && s.taperEndBarrier > 1e-4 && u > 1 - s.taperEndBarrier) {
      sc = Math.min(sc, (1 - u) / s.taperEndBarrier);
    }
    return s.barrierH * Math.max(0.06, sc);
  };

  const detailed = perfOn('gfxRoads');
  // shoulders and a darker slow lane only where there is room for them (the 2-wide deck)
  const laneTones = detailed && s.paint === 'hwy2' && s.width >= 1.5;
  const slowLane = shade(s.asphalt, SLOW_LANE_SHADE);
  const m = FR.length;
  const segROpen: boolean[] = [];
  const segLOpen: boolean[] = [];
  for (let i = 0; i < m - 1; i++) {
    const uMid = (U[i] + U[i + 1]) * 0.5;
    const rO = inIntervals(uMid, openR);
    const lO = inIntervals(uMid, openL);
    segROpen.push(rO);
    segLOpen.push(lO);

    const f0 = FR[i];
    const f1 = FR[i + 1];
    const hw0 = hwAt(U[i]);
    const hw1 = hwAt(U[i + 1]);
    const D0 = dAt(U[i]);
    const D1 = dAt(U[i + 1]);
    const H0 = hAt(U[i]);
    const H1 = hAt(U[i + 1]);

    // Continuous box-girder soffit and side fascias
    gSolid.quad(fp(f0, -hw0, -D0), fp(f1, -hw1, -D1), fp(f1, hw1, -D1), fp(f0, hw0, -D0), C.soffit);
    if (detailed) {
      const c0 = -D0 * 0.38;
      const c1 = -D1 * 0.38;
      gSolid.quad(fp(f0, hw0, -D0), fp(f1, hw1, -D1), fp(f1, hw1, c1), fp(f0, hw0, c0), C.girderFace);
      gSolid.quad(fp(f0, hw0, c0), fp(f1, hw1, c1), fp(f1, hw1, 0), fp(f0, hw0, 0), C.coping);
      gSolid.quad(fp(f0, -hw0, c0), fp(f1, -hw1, c1), fp(f1, -hw1, -D1), fp(f0, -hw0, -D0), C.girderFace);
      gSolid.quad(fp(f0, -hw0, 0), fp(f1, -hw1, 0), fp(f1, -hw1, c1), fp(f0, -hw0, c0), C.coping);
    } else {
      gSolid.quad(fp(f0, hw0, -D0), fp(f1, hw1, -D1), fp(f1, hw1, 0), fp(f0, hw0, 0), C.fascia);
      gSolid.quad(fp(f0, -hw0, 0), fp(f1, -hw1, 0), fp(f1, -hw1, -D1), fp(f0, -hw0, -D0), C.fascia);
    }

    // Asphalt extends flush to deck edge wherever barrier is open or tapered flat
    const rBar0 = !rO && (H0 > 1e-4 || H1 > 1e-4);
    const lBar0 = !lO && (H0 > 1e-4 || H1 > 1e-4);
    const rAsph0 = rBar0 ? hw0 - 0.055 : hw0;
    const rAsph1 = rBar0 ? hw1 - 0.055 : hw1;
    const lAsph0 = lBar0 ? -hw0 + 0.055 : -hw0;
    const lAsph1 = lBar0 ? -hw1 + 0.055 : -hw1;
    if (laneTones) {
      // bands across the deck, +hw to -hw: shoulder | slow lane | fast lanes | slow lane | shoulder
      const lane0 = hw0 * 0.5 + 0.02;
      const lane1 = hw1 * 0.5 + 0.02;
      const sh0 = hw0 - HWY_SHOULDER_W;
      const sh1 = hw1 - HWY_SHOULDER_W;
      const band = (a0: number, a1: number, b0: number, b1: number, col: RGB): void => {
        gGround.quad(fp(f0, a0, 0), fp(f1, a1, 0), fp(f1, b1, 0), fp(f0, b0, 0), col);
      };
      band(rAsph0, rAsph1, sh0, sh1, rO ? slowLane : C.shoulder);
      band(sh0, sh1, lane0, lane1, slowLane);
      band(lane0, lane1, -lane0, -lane1, s.asphalt);
      band(-lane0, -lane1, -sh0, -sh1, slowLane);
      band(-sh0, -sh1, lAsph0, lAsph1, lO ? slowLane : C.shoulder);
    } else {
      gGround.quad(fp(f0, rAsph0, 0), fp(f1, rAsph1, 0), fp(f1, lAsph1, 0), fp(f0, lAsph0, 0), s.asphalt);
    }

    if (rBar0) {
      gSolid.quad(fp(f0, hw0, 0), fp(f1, hw1, 0), fp(f1, hw1, H1), fp(f0, hw0, H0), C.barrier);
      gSolid.quad(fp(f0, hw0, H0), fp(f1, hw1, H1), fp(f1, hw1 - tw, H1), fp(f0, hw0 - tw, H0), C.barrierCap);
      gSolid.quad(fp(f0, hw0 - tw, H0), fp(f1, hw1 - tw, H1), fp(f1, hw1 - 0.035, H1 * 0.32), fp(f0, hw0 - 0.035, H0 * 0.32), C.barrier);
      gSolid.quad(fp(f0, hw0 - 0.035, H0 * 0.32), fp(f1, hw1 - 0.035, H1 * 0.32), fp(f1, hw1 - 0.055, 0), fp(f0, hw0 - 0.055, 0), C.barrierShade);
    }
    if (lBar0) {
      gSolid.quad(fp(f0, -hw0 + 0.055, 0), fp(f1, -hw1 + 0.055, 0), fp(f1, -hw1 + 0.035, H1 * 0.32), fp(f0, -hw0 + 0.035, H0 * 0.32), C.barrierShade);
      gSolid.quad(fp(f0, -hw0 + 0.035, H0 * 0.32), fp(f1, -hw1 + 0.035, H1 * 0.32), fp(f1, -hw1 + tw, H1), fp(f0, -hw0 + tw, H0), C.barrier);
      gSolid.quad(fp(f0, -hw0 + tw, H0), fp(f1, -hw1 + tw, H1), fp(f1, -hw1, H1), fp(f0, -hw0, H0), C.barrierCap);
      gSolid.quad(fp(f0, -hw0, H0), fp(f1, -hw1, H1), fp(f1, -hw1, 0), fp(f0, -hw0, 0), C.barrier);
    }
  }

  // Cap interior jersey barrier noses cleanly wherever a gore merge opening starts or ends
  for (let i = 1; i < m - 1; i++) {
    const Hk = hAt(U[i]);
    if (Hk <= 0.004) continue;
    const hwk = hwAt(U[i]);
    const cR: Prof[] = [
      [hwk, 0],
      [hwk, Hk],
      [hwk - tw, Hk],
      [hwk - 0.055, 0],
    ];
    const cL: Prof[] = [
      [-hwk + 0.055, 0],
      [-hwk + tw, Hk],
      [-hwk, Hk],
      [-hwk, 0],
    ];
    if (!segROpen[i - 1] && segROpen[i]) emitProfileCap(gSolid, [FR[i - 1], FR[i]], cR, true, C.barrier);
    else if (segROpen[i - 1] && !segROpen[i]) emitProfileCap(gSolid, [FR[i], FR[i + 1]], cR, false, C.barrier);
    if (!segLOpen[i - 1] && segLOpen[i]) emitProfileCap(gSolid, [FR[i - 1], FR[i]], cL, true, C.barrier);
    else if (segLOpen[i - 1] && !segLOpen[i]) emitProfileCap(gSolid, [FR[i], FR[i + 1]], cL, false, C.barrier);
  }

  const medProf: Prof[] = [
    [0.05, 0],
    [0.03, s.barrierH * 0.3],
    [0.014, s.barrierH * 0.95],
    [-0.014, s.barrierH * 0.95],
    [-0.03, s.barrierH * 0.3],
    [-0.05, 0],
  ];
  if (s.median) {
    emitProfile(gSolid, FR, medProf, [C.barrierShade, C.barrier, C.barrierCap, C.barrier, C.barrierShade], false);
  }

  const ph = s.dashPhase ?? 0;
  const hwBase = s.width * 0.5;
  if (s.paint === 'hwy2') {
    for (const sg of [-1, 1]) {
      emitPaintStrip(gGround, FR, sg > 0 ? 0.075 : -0.091, sg > 0 ? 0.091 : -0.075, C.yellow);
      emitPaintDashes(gGround, FR, sg * (hwBase * 0.5 + 0.02), 0.016, C.white, 0.1, 0.1, ph);
      const eo = sg * (hwBase - (laneTones ? HWY_SHOULDER_W : 0.095));
      const sideOpen = sg > 0 ? segROpen : segLOpen;
      for (let i = 0; i < m - 1; i++) {
        const pair = [FR[i], FR[i + 1]];
        if (sideOpen[i]) {
          emitPaintDashes(gGround, pair, eo, 0.016, C.white, 0.055, 0.055, ph + U[i] * totalLen);
        } else {
          emitPaintStrip(gGround, pair, eo - 0.008, eo + 0.008, C.white);
        }
      }
    }
  } else if (s.paint === 'single') {
    for (let i = 0; i < m - 1; i++) {
      const f0 = FR[i];
      const f1 = FR[i + 1];
      const eo0 = hwAt(U[i]) - 0.09;
      const eo1 = hwAt(U[i + 1]) - 0.09;
      for (const sg of [-1, 1]) {
        gGround.quad(
          fp(f0, sg * eo0 - 0.008, 0.003),
          fp(f0, sg * eo0 + 0.008, 0.003),
          fp(f1, sg * eo1 + 0.008, 0.003),
          fp(f1, sg * eo1 - 0.008, 0.003),
          C.white
        );
      }
    }
    emitPaintDashes(gGround, FR, 0, 0.016, C.white, 0.1, 0.1, ph);
  } else if (s.paint === 'edges') {
    for (let i = 0; i < m - 1; i++) {
      const f0 = FR[i];
      const f1 = FR[i + 1];
      const eo0 = Math.max(0.06, hwAt(U[i]) - 0.075);
      const eo1 = Math.max(0.06, hwAt(U[i + 1]) - 0.075);
      for (const sg of [-1, 1]) {
        gGround.quad(
          fp(f0, sg * eo0 - 0.007, 0.003),
          fp(f0, sg * eo0 + 0.007, 0.003),
          fp(f1, sg * eo1 + 0.007, 0.003),
          fp(f1, sg * eo1 - 0.007, 0.003),
          C.white
        );
      }
    }
  }

  if (detailed && s.paint === 'hwy2' && totalLen > 0.3) {
    for (const u of s.joints ?? [0]) {
      emitDeckJoint(gSolid, gGround, frameAtU(u), frameAtU(u + JOINT_LEN / totalLen), {
        hw: hwAt(u),
        barH: hAt(u),
        median: s.median,
        openR: inIntervals(u, openR),
        openL: inIntervals(u, openL),
      });
    }
  }

  for (const atEnd of [false, true]) {
    if (atEnd ? !s.capEnd : !s.capStart) continue;
    const uEnd = atEnd ? 1 : 0;
    const hwk = hwAt(uEnd);
    const Dk = dAt(uEnd);
    const Hk = hAt(uEnd);
    const capBox: Prof[] = [
      [-hwk, -Dk],
      [hwk, -Dk],
      [hwk, 0],
      [-hwk, 0],
    ];
    emitProfileCap(gSolid, FR, capBox, atEnd, C.fascia);
    if (Hk > 0.004) {
      const rO = atEnd ? segROpen[m - 2] : segROpen[0];
      const lO = atEnd ? segLOpen[m - 2] : segLOpen[0];
      if (!rO) {
        emitProfileCap(
          gSolid,
          FR,
          [
            [hwk, 0],
            [hwk, Hk],
            [hwk - tw, Hk],
            [hwk - 0.055, 0],
          ],
          atEnd,
          C.barrier
        );
      }
      if (!lO) {
        emitProfileCap(
          gSolid,
          FR,
          [
            [-hwk + 0.055, 0],
            [-hwk + tw, Hk],
            [-hwk, Hk],
            [-hwk, 0],
          ],
          atEnd,
          C.barrier
        );
      }
    }
    if (s.median) {
      emitProfileCap(gSolid, FR, medProf, atEnd, C.barrier);
    }
  }
}

/**
 * Watertight sloped box-girder soffit along a 3D polyline (kept for bridges.ts / tunnels).
 */
export function emitSlopedBoxSoffit(
  g: GeoBatch,
  pts: V3[],
  width: number,
  depth: number,
  col: RGB,
  topLift = -0.002
): void {
  if (pts.length < 2) return;
  const hw = width * 0.5;
  const lTop: V3[] = [];
  const rTop: V3[] = [];
  const lBot: V3[] = [];
  const rBot: V3[] = [];
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const pPrev = pts[Math.max(0, i - 1)];
    const pNext = pts[Math.min(pts.length - 1, i + 1)];
    let dx = pNext[0] - pPrev[0];
    let dz = pNext[2] - pPrev[2];
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const nx = -dz;
    const nz = dx;
    const yT = p[1] + topLift;
    const yB = p[1] - depth;
    lTop.push([p[0] + nx * hw, yT, p[2] + nz * hw]);
    rTop.push([p[0] - nx * hw, yT, p[2] - nz * hw]);
    lBot.push([p[0] + nx * hw, yB, p[2] + nz * hw]);
    rBot.push([p[0] - nx * hw, yB, p[2] - nz * hw]);
  }
  const sideCol = shade(col, 0.9);
  const botCol = shade(col, 0.78);
  for (let i = 0; i < pts.length - 1; i++) {
    g.quad(rTop[i], lTop[i], lTop[i + 1], rTop[i + 1], col);
    g.quad(lBot[i], rBot[i], rBot[i + 1], lBot[i + 1], botCol);
    g.quad(lBot[i], lBot[i + 1], lTop[i + 1], lTop[i], sideCol);
    g.quad(rBot[i + 1], rBot[i], rTop[i], rTop[i + 1], sideCol);
  }
  g.quad(lBot[0], lTop[0], rTop[0], rBot[0], sideCol);
  const last = pts.length - 1;
  g.quad(rBot[last], rTop[last], lTop[last], lBot[last], sideCol);
}

/** Twin-arm median lamp (both carriageways; electric: off when unpowered). */
function emitMedianLamp(ctx: ChunkBuildContext, x: number, y: number, z: number, lx: number, lz: number, powered = true): void {
  const gM = ctx.batches.metal;
  gM.cylinder(x, y, z, 0.013, 0.28, C.pole, 6);
  gM.box(x, y + 0.27, z, Math.abs(lx) * 0.34 + 0.018, 0.012, Math.abs(lz) * 0.34 + 0.018, C.pole);
  for (const s of [-1, 1]) {
    if (powered) {
      ctx.batches.emissive.box(x + lx * 0.16 * s, y + 0.256, z + lz * 0.16 * s, 0.05, 0.014, 0.05, C.coolLamp, { e: 2.75 });
    } else {
      ctx.batches.solid.box(x + lx * 0.16 * s, y + 0.256, z + lz * 0.16 * s, 0.05, 0.014, 0.05, C.pole);
    }
  }
}

function isElevHwy(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp && t.structure !== 'highway_interchange');
}

function isElevHwyOrBridge(t: Tile | undefined): boolean {
  if (!t) return false;
  if (isElevHwy(t)) return true;
  return t.structure === 'bridge' && (t.bridgeKind === 'suspension' || t.bridgeKind === 'cable_stayed' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated');
}

/** Tiles a full-width highway deck runs straight into (no abutment end cap needed). */
function continuesFullDeck(t: Tile | undefined): boolean {
  if (!t) return false;
  return Boolean(
    (t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp) ||
      t.structure === 'highway_interchange' ||
      t.structure === 'bridge' ||
      t.tunnelTube?.isPortal
  );
}

/** Tiles a 0.56-wide highway ramp runs into without needing a dead-end wall. */
function continuesRampDeck(t: Tile | undefined): boolean {
  if (!t) return false;
  return Boolean(
    t.elevatedDeck?.kind === 'highway' ||
      t.structure === 'highway_interchange' ||
      t.structure === 'highway_ramp' ||
      t.structure === 'bridge' ||
      t.tunnelTube?.isPortal
  );
}

function hasSideRampPointingInto(tiles: Tile[][], rx: number, ry: number, expectedDir: CardinalDir8): boolean {
  const nt = tiles[ry]?.[rx];
  if (!nt) return false;
  if (nt.structure !== 'highway_ramp' && !(nt.elevatedDeck?.isRamp && nt.elevatedDeck.kind !== 'el_rail')) {
    return false;
  }
  const rDir = nt.elevatedDeck?.rampConnectDir;
  if (rDir !== undefined) return rDir === expectedDir;
  const dirs: ReadonlyArray<{ dx: number; dy: number; dir: CardinalDir8 }> = [
    { dx: 0, dy: -1, dir: 0 },
    { dx: 1, dy: 0, dir: 2 },
    { dx: 0, dy: 1, dir: 4 },
    { dx: -1, dy: 0, dir: 6 },
  ];
  for (const d of dirs) {
    const adj = tiles[ry + d.dy]?.[rx + d.dx];
    if (adj && (adj.elevatedDeck?.kind === 'highway' || adj.structure === 'highway_interchange' || adj.structure === 'bridge')) {
      return d.dir === expectedDir;
    }
  }
  return false;
}

interface CornerBlockMatch {
  bx: number;
  bz: number;
  hasN: boolean;
  hasE: boolean;
  hasS: boolean;
  hasW: boolean;
}

/**
 * Checks if (tx, ty) lies inside a 2x2 elevated highway corner elbow block [bx..bx+1] x [bz..bz+1].
 * Returns the 2x2 origin & the two perpendicular outgoing directions when matched.
 */
function find2x2CornerBlock(tiles: Tile[][], tx: number, ty: number): CornerBlockMatch | null {
  for (const [ox, oz] of [
    [tx, ty],
    [tx - 1, ty],
    [tx, ty - 1],
    [tx - 1, ty - 1],
  ]) {
    if (
      !isElevHwy(tiles[oz]?.[ox]) ||
      !isElevHwy(tiles[oz]?.[ox + 1]) ||
      !isElevHwy(tiles[oz + 1]?.[ox]) ||
      !isElevHwy(tiles[oz + 1]?.[ox + 1])
    ) {
      continue;
    }
    const hasN = isElevHwyOrBridge(tiles[oz - 1]?.[ox]) && isElevHwyOrBridge(tiles[oz - 1]?.[ox + 1]);
    const hasS = isElevHwyOrBridge(tiles[oz + 2]?.[ox]) && isElevHwyOrBridge(tiles[oz + 2]?.[ox + 1]);
    const hasW = isElevHwyOrBridge(tiles[oz]?.[ox - 1]) && isElevHwyOrBridge(tiles[oz + 1]?.[ox - 1]);
    const hasE = isElevHwyOrBridge(tiles[oz]?.[ox + 2]) && isElevHwyOrBridge(tiles[oz + 1]?.[ox + 2]);
    if (hasN !== hasS && hasE !== hasW) {
      return { bx: ox, bz: oz, hasN, hasE, hasS, hasW };
    }
  }
  return null;
}

/** Round concrete column with a footing, from below ground up to `topY`. */
function emitRoundPier(g: GeoBatch, x: number, groundY: number, z: number, topY: number, radius = 0.1): void {
  const y0 = groundY - 0.05;
  const h = topY - y0;
  if (h <= 0.04) return;
  const from = g.vertexCount;
  g.cylinder(x, y0, z, radius, h, C.pier, 10, radius * 0.94);
  shadeUnderDeck(g, from, y0, topY, 0.42, true);
  g.cylinder(x, y0, z, radius * 1.45, 0.07, C.footing, 8);
}

/**
 * Hammerhead bent: columns at the given lateral offsets under a frame-aligned cap beam
 * whose top sits at `deckBot`.
 */
function emitBent(
  ctx: ChunkBuildContext,
  x: number,
  z: number,
  nx: number,
  nz: number,
  deckBot: number,
  offsets: number[],
  capLen: number,
  radius = 0.085
): void {
  const { tiles, mesh } = ctx;
  const g = ctx.batches.solid;
  const capH = 0.075;
  for (const o of offsets) {
    const px = x + nx * o;
    const pz = z + nz * o;
    emitRoundPier(g, px, groundHeightAt(mesh, tiles, px, pz), pz, deckBot - capH + 0.01, radius);
  }
  // Cap beam: local X along the deck direction (= normal rotated -90deg), local Z lateral
  const rotY = Math.atan2(-nx, nz);
  const from = g.vertexCount;
  g.box(x, deckBot - capH, z, 0.17, capH, capLen, C.pierCap, { rotY });
  shadeUnderDeck(g, from, deckBot - capH, deckBot, 0.26, false);
}

const HWY2: Omit<DeckStyle, 'capStart' | 'capEnd'> = {
  width: 1.88,
  depth: 0.1,
  barrierH: 0.075,
  asphalt: C.asphalt,
  median: true,
  paint: 'hwy2',
};

function rawHwyPairDeckY(ctx: ChunkBuildContext, tx: number, ty: number): number {
  const t = ctx.tiles[ty]?.[tx];
  if (!t) return HIGHWAY_DECK_H;
  let y = getRoadDeckHeightAt(ctx.mesh, ctx.tiles, tx + 0.5, ty + 0.5, 'highway');
  const p = t.elevatedDeck?.partnerOffset;
  if (p && (p.x !== 0 || p.y !== 0) && isElevHwy(ctx.tiles[ty + p.y]?.[tx + p.x])) {
    y = Math.max(y, getRoadDeckHeightAt(ctx.mesh, ctx.tiles, tx + p.x + 0.5, ty + p.y + 0.5, 'highway'));
  }
  return y;
}

/** Deck top for an elevated highway tile (unified across 2x2 corners so straight legs join without vertical steps). */
function hwyTileDeckY(ctx: ChunkBuildContext, tx: number, ty: number): number {
  const c = find2x2CornerBlock(ctx.tiles, tx, ty);
  if (c) {
    return Math.max(
      rawHwyPairDeckY(ctx, c.bx, c.bz),
      rawHwyPairDeckY(ctx, c.bx + 1, c.bz),
      rawHwyPairDeckY(ctx, c.bx, c.bz + 1),
      rawHwyPairDeckY(ctx, c.bx + 1, c.bz + 1)
    );
  }
  return rawHwyPairDeckY(ctx, tx, ty);
}

export function emitElevatedHighwayTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gGround = ctx.batches.ground;

  // 1. Check if part of a 2x2 corner elbow
  const corner = find2x2CornerBlock(tiles, tx, ty);
  if (corner) {
    if (tx !== corner.bx || ty !== corner.bz) return;
    const { bx, bz, hasN, hasE, hasS, hasW } = corner;
    const deckY = hwyTileDeckY(ctx, bx, bz);
    const nsRow = hasN ? bz - 1 : bz + 2;
    const ewCol = hasW ? bx - 1 : bx + 2;
    const yStart = isElevHwy(tiles[nsRow]?.[bx]) ? (deckY + hwyTileDeckY(ctx, bx, nsRow)) * 0.5 : deckY;
    const yEnd = isElevHwy(tiles[bz]?.[ewCol]) ? (deckY + hwyTileDeckY(ctx, ewCol, bz)) * 0.5 : deckY;
    const pivX = hasE ? bx + 2 : bx;
    const pivZ = hasS ? bz + 2 : bz;
    const mNS: [number, number] = [bx + 1.0, hasN ? bz : bz + 2.0];
    const mEW: [number, number] = [hasW ? bx : bx + 2.0, bz + 1.0];
    const th0 = Math.atan2(mNS[1] - pivZ, mNS[0] - pivX);
    let dTh = Math.atan2(mEW[1] - pivZ, mEW[0] - pivX) - th0;
    while (dTh > Math.PI) dTh -= Math.PI * 2;
    while (dTh < -Math.PI) dTh += Math.PI * 2;

    const segs = 16;
    const pts: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const a = th0 + dTh * u;
      const y = u < 0.5 ? yStart + (deckY - yStart) * (u / 0.5) : deckY + (yEnd - deckY) * ((u - 0.5) / 0.5);
      pts.push([pivX + Math.cos(a), y, pivZ + Math.sin(a)]);
    }
    const sgn = dTh >= 0 ? 1 : -1;
    const startTan: [number, number] = [-Math.sin(th0) * sgn, Math.cos(th0) * sgn];
    const endTan: [number, number] = [-Math.sin(th0 + dTh) * sgn, Math.cos(th0 + dTh) * sgn];
    const F = buildDeckFrames(pts, 0, 0.12, startTan, endTan);
    emitHighwayDeck(gSolid, gGround, F, { ...HWY2, capStart: false, capEnd: false, joints: [0, 0.5] });
    for (const fi of [4, 12]) {
      const f = F[fi];
      emitBent(ctx, f.x, f.z, f.nx, f.nz, f.y - HWY2.depth, [-0.48, 0.48], 1.62);
    }
    const mid = F[8];
    emitMedianLamp(ctx, mid.x, mid.y + 0.07, mid.z, mid.nx, mid.nz, t.powered !== false);
    return;
  }

  // 2. Straight 2-wide paired highway
  const pOff = t.elevatedDeck?.partnerOffset;
  if (pOff && (pOff.x !== 0 || pOff.y !== 0)) {
    // Emit only from the primary tile (positive partnerOffset)
    if (pOff.x < 0 || pOff.y < 0) return;

    const isNS = pOff.x !== 0; // partner is +X -> carriageway runs N-S
    const seamX = isNS ? tx + 1.0 : tx + 0.5;
    const seamZ = isNS ? ty + 0.5 : ty + 1.0;
    const deckY = hwyTileDeckY(ctx, tx, ty);
    const sx = isNS ? 0 : 1;
    const sz = isNS ? 1 : 0;
    const prevA = tiles[ty - sz]?.[tx - sx];
    const prevB = tiles[ty + pOff.y - sz]?.[tx + pOff.x - sx];
    const nextA = tiles[ty + sz]?.[tx + sx];
    const nextB = tiles[ty + pOff.y + sz]?.[tx + pOff.x + sx];
    // Smooth the deck height across tile edges when elevation changes between tiles
    const yPrev = isElevHwy(prevA) ? (deckY + hwyTileDeckY(ctx, tx - sx, ty - sz)) * 0.5 : deckY;
    const yNext = isElevHwy(nextA) ? (deckY + hwyTileDeckY(ctx, tx + sx, ty + sz)) * 0.5 : deckY;
    const ax = isNS ? tx + 1.0 : tx;
    const az = isNS ? ty : ty + 1.0;
    const pts: V3[] = [
      [ax, yPrev, az],
      [ax + sx * 0.5, deckY, az + sz * 0.5],
      [ax + sx, yNext, az + sz],
    ];
    const F = buildDeckFrames(pts);

    // Open outer barrier where a side-on highway_ramp merges into this carriageway:
    // isNS -> F runs +Z, so +hw (right) faces West (tx - 1, ty) and -hw (left) faces East (tx + 2, ty)
    // !isNS -> F runs +X, so -hw (left) faces North (tx, ty - 1) and +hw (right) faces South (tx, ty + 2)
    const openRight: Array<[number, number]> = [];
    const openLeft: Array<[number, number]> = [];
    if (isNS) {
      if (hasSideRampPointingInto(tiles, tx - 1, ty, 2)) openRight.push([0.14, 0.86]);
      if (hasSideRampPointingInto(tiles, tx + 2, ty, 6)) openLeft.push([0.14, 0.86]);
    } else {
      if (hasSideRampPointingInto(tiles, tx, ty + 2, 0)) openRight.push([0.14, 0.86]);
      if (hasSideRampPointingInto(tiles, tx, ty - 1, 4)) openLeft.push([0.14, 0.86]);
    }

    emitHighwayDeck(gSolid, gGround, F, {
      ...HWY2,
      capStart: !(continuesFullDeck(prevA) || continuesFullDeck(prevB)),
      capEnd: !(continuesFullDeck(nextA) || continuesFullDeck(nextB)),
      openRight,
      openLeft,
    });

    // One hammerhead bent per tile, skipping perpendicular cross-streets underneath
    const partnerTile = tiles[ty + pOff.y]?.[tx + pOff.x];
    const crossesRoad = t.structure === 'road' || partnerTile?.structure === 'road';
    let hasPerpCrossRoad = false;
    if (crossesRoad) {
      const perpMask = isNS ? 10 : 5;
      if (t.structure === 'road' && (computeRoadTileTopology(tiles, tx, ty).orthoMask & perpMask) !== 0) {
        hasPerpCrossRoad = true;
      }
      if (
        !hasPerpCrossRoad &&
        partnerTile?.structure === 'road' &&
        (computeRoadTileTopology(tiles, tx + pOff.x, ty + pOff.y).orthoMask & perpMask) !== 0
      ) {
        hasPerpCrossRoad = true;
      }
    }
    const f = F[1];
    if (!hasPerpCrossRoad) {
      if (crossesRoad) {
        emitBent(ctx, seamX, seamZ, f.nx, f.nz, deckY - HWY2.depth, [-0.82, 0.82], 1.82, 0.08);
      } else {
        emitBent(ctx, seamX, seamZ, f.nx, f.nz, deckY - HWY2.depth, [-0.48, 0.48], 1.6);
      }
    }
    if ((tx + ty) % 2 === 0) {
      emitMedianLamp(ctx, seamX, deckY + 0.07, seamZ, isNS ? 1 : 0, isNS ? 0 : 1, t.powered !== false);
    }
    return;
  }

  // 3. Unpaired single-tile elevated highway fallback
  const dir = t.elevatedDeck?.roadDir ?? 2;
  const isNS = dir === 0 || dir === 4;
  const deckY = hwyTileDeckY(ctx, tx, ty);
  const pts: V3[] = isNS
    ? [[tx + 0.5, deckY, ty], [tx + 0.5, deckY, ty + 0.5], [tx + 0.5, deckY, ty + 1]]
    : [[tx, deckY, ty + 0.5], [tx + 0.5, deckY, ty + 0.5], [tx + 1, deckY, ty + 0.5]];
  const prevT = isNS ? tiles[ty - 1]?.[tx] : tiles[ty]?.[tx - 1];
  const nextT = isNS ? tiles[ty + 1]?.[tx] : tiles[ty]?.[tx + 1];
  const openRight: Array<[number, number]> = [];
  const openLeft: Array<[number, number]> = [];
  if (isNS) {
    if (hasSideRampPointingInto(tiles, tx - 1, ty, 2)) openRight.push([0.14, 0.86]);
    if (hasSideRampPointingInto(tiles, tx + 1, ty, 6)) openLeft.push([0.14, 0.86]);
  } else {
    if (hasSideRampPointingInto(tiles, tx, ty + 1, 0)) openRight.push([0.14, 0.86]);
    if (hasSideRampPointingInto(tiles, tx, ty - 1, 4)) openLeft.push([0.14, 0.86]);
  }
  const F = buildDeckFrames(pts);
  emitHighwayDeck(gSolid, gGround, F, {
    width: 0.9,
    depth: 0.09,
    barrierH: 0.07,
    asphalt: C.asphalt,
    median: false,
    paint: 'single',
    capStart: !continuesFullDeck(prevT),
    capEnd: !continuesFullDeck(nextT),
    openRight,
    openLeft,
  });
  if (t.structure !== 'road') {
    const f = F[1];
    emitBent(ctx, f.x, f.z, f.nx, f.nz, deckY - 0.09, [0], 0.6, 0.09);
  }
}

function isElRailNeighbor(t: Tile | undefined): boolean {
  if (!t) return false;
  return (
    t.elevatedDeck?.kind === 'el_rail' ||
    t.structure === 'train_station' ||
    t.structure === 'grand_central' ||
    t.structure === 'rail_bridge' ||
    t.structure === 'rail_track' ||
    t.structure === 'transit_portal'
  );
}

/** The running line of one viaduct piece: world point, unit tangent and deck height a fraction `a` (0..1) along it. */
type ElRailPath = (a: number) => { x: number; z: number; dx: number; dz: number; y: number };

const EL_D = 0.075;
const EL_HW_DECK = 0.41;
const EL_HW_WALL = 0.335; // arcade wall half-width (cornice overhangs it)
const EL_PAR_H = 0.075;
const EL_PAR_T = 0.05;
/** Columns of a viaduct running along a street stand this far either side of the centreline, clear of the traffic. */
const EL_COLUMN_OFFSET = 0.42;

/** What passes under a viaduct tile at ground level, if anything. */
function elRailUnderFamily(t: Tile | undefined): 'road' | 'rail' | 'water' | null {
  if (!t) return null;
  if (t.tunnelTube?.isPortal) return t.tunnelTube.kind === 'rail' ? 'rail' : 'road';
  if (t.hasRailCrossing && t.structure === 'road') return 'road';
  switch (t.structure) {
    case 'road':
    case 'roundabout':
    case 'pedestrian_street':
    case 'bridge':
    case 'drawbridge':
      return 'road';
    case 'rail_track':
    case 'rail_bridge':
      return 'rail';
    case 'canal':
    case 'quay':
    case 'aqueduct':
      return 'water';
    default:
      return null;
  }
}

/** Straight edge-to-edge line, or a quarter circle about the tile corner shared by two perpendicular arms. */
function elRailRunPath(p: ElRailTileProfile, tx: number, ty: number): ElRailPath {
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const [fx, fz] = ARM_STEPS[p.from];
  const [ex, ez] = ARM_STEPS[p.to];
  if (p.shape === 'corner') {
    const ox = cx + (fx + ex) * 0.5;
    const oz = cz + (fz + ez) * 0.5;
    return (a) => {
      const th = (a * Math.PI) / 2;
      const c = Math.cos(th);
      const s = Math.sin(th);
      return {
        x: ox - (ex * c + fx * s) * 0.5,
        z: oz - (ez * c + fz * s) * 0.5,
        dx: ex * s - fx * c,
        dz: ez * s - fz * c,
        y: elRailRunY(p, a),
      };
    };
  }
  return (a) => ({ x: cx + fx * (0.5 - a), z: cz + fz * (0.5 - a), dx: -fx, dz: -fz, y: elRailRunY(p, a) });
}

/** Deck slab with stone cornice; a brick parapet on each side that asks for one. */
function elRailDeckProfile(left: boolean, right: boolean): { prof: Prof[]; cols: Array<RGB | null> } {
  const prof: Prof[] = [
    [-EL_HW_DECK, -EL_D],
    [EL_HW_DECK, -EL_D],
    [EL_HW_DECK, 0],
  ];
  const cols: Array<RGB | null> = [C.stoneMid, C.stoneLight];
  if (right) {
    prof.push([EL_HW_DECK, EL_PAR_H], [EL_HW_DECK - EL_PAR_T, EL_PAR_H], [EL_HW_DECK - EL_PAR_T, 0]);
    cols.push(C.brick, C.stoneLight, C.brickDark);
  }
  cols.push(null); // deck top (ballast covers it)
  if (left) {
    prof.push([-EL_HW_DECK + EL_PAR_T, 0], [-EL_HW_DECK + EL_PAR_T, EL_PAR_H], [-EL_HW_DECK, EL_PAR_H], [-EL_HW_DECK, 0]);
    cols.push(C.brickDark, C.stoneLight, C.brick, C.stoneLight);
  } else {
    prof.push([-EL_HW_DECK, 0]);
    cols.push(C.stoneLight);
  }
  return { prof, cols };
}

type ViaductUnderHazard = 'road' | 'rail' | 'canal' | 'water' | null;

function elRailPointHazard(tiles: Tile[][], wx: number, wz: number): ViaductUnderHazard {
  const tx = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wx)));
  const ty = Math.max(0, Math.min(MAP_SIZE - 1, Math.floor(wz)));
  const ut = tiles[ty]?.[tx];
  if (!ut) return 'water';
  if (ut.structure === 'canal' || Boolean(ut.underCanal) || ut.structure === 'quay' || ut.structure === 'aqueduct') {
    return 'canal';
  }
  const fam = elRailUnderFamily(ut);
  if (fam === 'road') return 'road';
  if (fam === 'rail') return 'rail';
  if (isWaterTile(ut)) return 'water';
  return null;
}

/** Checks whether a viaduct pier footprint centred at `(wx, wz)` with lateral normal `(nx, nz)` encroaches on any street/rail/canal/water. */
function pierFootprintHazard(tiles: Tile[][], wx: number, wz: number, nx: number, nz: number, halfW: number): ViaductUnderHazard {
  const c = elRailPointHazard(tiles, wx, wz);
  if (c && c !== 'water') return c;
  const l = elRailPointHazard(tiles, wx - nx * halfW, wz - nz * halfW);
  if (l && l !== 'water') return l;
  const r = elRailPointHazard(tiles, wx + nx * halfW, wz + nz * halfW);
  if (r && r !== 'water') return r;
  return c ?? l ?? r;
}

function hasElRailSeamContinuation(
  tiles: Tile[][],
  tx: number,
  ty: number,
  wx: number,
  wz: number,
  outDx: number,
  outDz: number
): boolean {
  const lx = wx - tx;
  const lz = wz - ty;
  const cands: Array<[number, number]> = [];
  if (lx <= 0.14) cands.push([-1, 0]);
  if (lx >= 0.86) cands.push([1, 0]);
  if (lz <= 0.14) cands.push([0, -1]);
  if (lz >= 0.86) cands.push([0, 1]);
  if (lx <= 0.18 && lz <= 0.18) cands.push([-1, -1]);
  if (lx >= 0.82 && lz <= 0.18) cands.push([1, -1]);
  if (lx >= 0.82 && lz >= 0.82) cands.push([1, 1]);
  if (lx <= 0.18 && lz >= 0.82) cands.push([-1, 1]);
  if (cands.length === 0) {
    const sx = Math.round(outDx);
    const sz = Math.round(outDz);
    if (sx !== 0 || sz !== 0) cands.push([sx, sz]);
  }
  for (const [dx, dy] of cands) {
    if (isElRailNeighbor(tiles[ty + dy]?.[tx + dx])) return true;
  }
  return false;
}

/** Curvature-clamped stone-cornice & brick-parapet viaduct deck extrusion (never bow-ties on tight Bezier bends). */
function emitClampedElRailDeck(
  gSolid: GeoBatch,
  gGround: GeoBatch,
  F: DeckFrame[],
  endCurv: [number, number] | undefined,
  leftParapet: boolean,
  rightParapet: boolean,
  capStart: boolean,
  capEnd: boolean
): void {
  if (F.length < 2) return;
  const { kPos, kNeg } = frameCurvatures(F, endCurv);
  const n = F.length;
  const oROut = new Array<number>(n);
  const oRIn = new Array<number>(n);
  const oLOut = new Array<number>(n);
  const oLIn = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    const kp = kPos[i];
    const kn = kNeg[i];
    const ro = Math.max(0.08, clampOffset(EL_HW_DECK, kp, kn, 0.78));
    const ri = Math.max(0.04, Math.min(ro - 0.032, clampOffset(EL_HW_DECK - EL_PAR_T, kp, kn, 0.78)));
    const lo = Math.min(-0.08, clampOffset(-EL_HW_DECK, kp, kn, 0.78));
    const li = Math.min(-0.04, Math.max(lo + 0.032, clampOffset(-(EL_HW_DECK - EL_PAR_T), kp, kn, 0.78)));
    oROut[i] = ro;
    oRIn[i] = ri;
    oLOut[i] = lo;
    oLIn[i] = li;
  }

  for (let i = 0; i < n - 1; i++) {
    const f0 = F[i];
    const f1 = F[i + 1];
    // Soffit & outer stone cornice fascia
    gSolid.quad(fp(f0, oLOut[i], -EL_D), fp(f1, oLOut[i + 1], -EL_D), fp(f1, oROut[i + 1], -EL_D), fp(f0, oROut[i], -EL_D), C.stoneMid);
    gSolid.quad(fp(f0, oROut[i], -EL_D), fp(f1, oROut[i + 1], -EL_D), fp(f1, oROut[i + 1], 0), fp(f0, oROut[i], 0), C.stoneLight);
    if (rightParapet) {
      gSolid.quad(fp(f0, oROut[i], 0), fp(f1, oROut[i + 1], 0), fp(f1, oROut[i + 1], EL_PAR_H), fp(f0, oROut[i], EL_PAR_H), C.brick);
      emitUpQuad(gSolid, fp(f0, oROut[i], EL_PAR_H), fp(f1, oROut[i + 1], EL_PAR_H), fp(f1, oRIn[i + 1], EL_PAR_H), fp(f0, oRIn[i], EL_PAR_H), C.stoneLight);
      gSolid.quad(fp(f0, oRIn[i], EL_PAR_H), fp(f1, oRIn[i + 1], EL_PAR_H), fp(f1, oRIn[i + 1], 0), fp(f0, oRIn[i], 0), C.brickDark);
    }
    const rDeck0 = rightParapet ? oRIn[i] : oROut[i];
    const rDeck1 = rightParapet ? oRIn[i + 1] : oROut[i + 1];
    const lDeck0 = leftParapet ? oLIn[i] : oLOut[i];
    const lDeck1 = leftParapet ? oLIn[i + 1] : oLOut[i + 1];
    emitUpQuad(gGround, fp(f0, rDeck0, 0), fp(f1, rDeck1, 0), fp(f1, lDeck1, 0), fp(f0, lDeck0, 0), C.ballast);
    if (leftParapet) {
      gSolid.quad(fp(f0, oLIn[i], 0), fp(f1, oLIn[i + 1], 0), fp(f1, oLIn[i + 1], EL_PAR_H), fp(f0, oLIn[i], EL_PAR_H), C.brickDark);
      emitUpQuad(gSolid, fp(f0, oLIn[i], EL_PAR_H), fp(f1, oLIn[i + 1], EL_PAR_H), fp(f1, oLOut[i + 1], EL_PAR_H), fp(f0, oLOut[i], EL_PAR_H), C.stoneLight);
      gSolid.quad(fp(f0, oLOut[i], EL_PAR_H), fp(f1, oLOut[i + 1], EL_PAR_H), fp(f1, oLOut[i + 1], 0), fp(f0, oLOut[i], 0), C.brick);
    }
    gSolid.quad(fp(f0, oLOut[i], 0), fp(f1, oLOut[i + 1], 0), fp(f1, oLOut[i + 1], -EL_D), fp(f0, oLOut[i], -EL_D), C.stoneLight);
  }

  for (const atEnd of [false, true]) {
    if (atEnd ? !capEnd : !capStart) continue;
    const idx = atEnd ? n - 1 : 0;
    const ro = oROut[idx];
    const ri = oRIn[idx];
    const lo = oLOut[idx];
    const li = oLIn[idx];
    emitProfileCap(gSolid, F, [[lo, -EL_D], [ro, -EL_D], [ro, 0], [lo, 0]], atEnd, C.stoneMid);
    if (rightParapet) {
      emitProfileCap(gSolid, F, [[ri, 0], [ro, 0], [ro, EL_PAR_H], [ri, EL_PAR_H]], atEnd, C.brick);
    }
    if (leftParapet) {
      emitProfileCap(gSolid, F, [[lo, 0], [li, 0], [li, EL_PAR_H], [lo, EL_PAR_H]], atEnd, C.brick);
    }
  }
}

interface DiagArmEndpoint {
  pt: [number, number];
  tan: [number, number];
  factor: number;
}

function emitCurvedOrDiagElRailViaductTile(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  cg: CurveTileGeom | undefined,
  diagMask: number
): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const node = elRailNodeY(mesh, tiles, tx, ty);
  const orthoArms = elRailArms(tiles, tx, ty);

  let inPt: [number, number];
  let ctrlPt: [number, number];
  let outPt: [number, number];
  let startTan: [number, number];
  let endTan: [number, number];
  let endCurv: [number, number] | undefined;
  let fStart = 1;
  let fEnd = 1;
  let extraArms: DiagArmEndpoint[] = [];

  if (cg) {
    inPt = [cg.inPt[0], cg.inPt[1]];
    ctrlPt = [cg.ctrlPt[0], cg.ctrlPt[1]];
    outPt = [cg.outPt[0], cg.outPt[1]];
    startTan = [cg.tIn[0], cg.tIn[1]];
    endTan = [cg.tOut[0], cg.tOut[1]];

    // Extend start/end interior endpoints cleanly to an abutting viaduct/ramp/station edge if one joins inline
    if (Math.hypot(inPt[0] - 0.5, inPt[1] - 0.5) < 0.14) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = ARM_STEPS[k];
        if (-startTan[0] * ax + -startTan[1] * az > 0.35 && (orthoArms[k] || isElRailNeighbor(tiles[ty + az]?.[tx + ax]))) {
          inPt = [0.5 + ax * 0.5, 0.5 + az * 0.5];
          ctrlPt = [0.5, 0.5];
          startTan = [-ax, -az];
          break;
        }
      }
    }
    if (Math.hypot(outPt[0] - 0.5, outPt[1] - 0.5) < 0.14) {
      for (let k = 0; k < 4; k++) {
        const [ax, az] = ARM_STEPS[k];
        if (endTan[0] * ax + endTan[1] * az > 0.35 && (orthoArms[k] || isElRailNeighbor(tiles[ty + az]?.[tx + ax]))) {
          outPt = [0.5 + ax * 0.5, 0.5 + az * 0.5];
          ctrlPt = [0.5, 0.5];
          endTan = [ax, az];
          break;
        }
      }
    }

    const effectiveCg: CurveTileGeom = {
      ...cg,
      inPt,
      ctrlPt,
      outPt,
      tIn: startTan,
      tOut: endTan,
    };
    endCurv = bezierEndCurvatures(effectiveCg);
    [fStart, fEnd] = railCurveEdgeFactors(tiles, tx, ty, effectiveCg);

    // Collect any orthogonal T-junction viaduct arms not already served by inPt / outPt
    for (let k = 0; k < 4; k++) {
      if (!orthoArms[k]) continue;
      const ep: [number, number] = [0.5 + ARM_STEPS[k][0] * 0.5, 0.5 + ARM_STEPS[k][1] * 0.5];
      if (Math.hypot(ep[0] - inPt[0], ep[1] - inPt[1]) < 0.25 || Math.hypot(ep[0] - outPt[0], ep[1] - outPt[1]) < 0.25) {
        continue;
      }
      extraArms.push({
        pt: ep,
        tan: [ARM_STEPS[k][0], ARM_STEPS[k][1]],
        factor: railEdgeFactor(tiles, tx, ty, k as 0 | 1 | 2 | 3),
      });
    }
  } else {
    // Pure 45-degree diagonal viaduct (or diagonal-to-orthogonal junction) without curveGeom
    const active: DiagArmEndpoint[] = [];
    for (const { dx, dy, bit } of DIAG_STEPS) {
      if ((diagMask & bit) === 0) continue;
      const inv = Math.SQRT1_2;
      active.push({
        pt: [dx > 0 ? 1 : 0, dy > 0 ? 1 : 0],
        tan: [dx * inv, dy * inv],
        factor: railDiagEdgeFactor(tiles, tx, ty, dx, dy),
      });
    }
    for (let k = 0; k < 4; k++) {
      if (!orthoArms[k]) continue;
      active.push({
        pt: [0.5 + ARM_STEPS[k][0] * 0.5, 0.5 + ARM_STEPS[k][1] * 0.5],
        tan: [ARM_STEPS[k][0], ARM_STEPS[k][1]],
        factor: railEdgeFactor(tiles, tx, ty, k as 0 | 1 | 2 | 3),
      });
    }
    if (active.length === 0) {
      const inv = Math.SQRT1_2;
      inPt = [0, 0];
      ctrlPt = [0.5, 0.5];
      outPt = [1, 1];
      startTan = [inv, inv];
      endTan = [inv, inv];
    } else if (active.length === 1) {
      const a0 = active[0];
      inPt = [0.5, 0.5];
      outPt = a0.pt;
      ctrlPt = [(0.5 + outPt[0]) * 0.5, (0.5 + outPt[1]) * 0.5];
      startTan = a0.tan;
      endTan = a0.tan;
      fStart = 1;
      fEnd = a0.factor;
    } else {
      // Pick the most collinear opposing pair as the primary through deck
      let bestI = 0;
      let bestJ = 1;
      let bestDot = Infinity;
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const d = active[i].tan[0] * active[j].tan[0] + active[i].tan[1] * active[j].tan[1];
          if (d < bestDot) {
            bestDot = d;
            bestI = i;
            bestJ = j;
          }
        }
      }
      const aS = active[bestI];
      const aE = active[bestJ];
      inPt = aS.pt;
      ctrlPt = [0.5, 0.5];
      outPt = aE.pt;
      startTan = [-aS.tan[0], -aS.tan[1]];
      endTan = aE.tan;
      fStart = aS.factor;
      fEnd = aE.factor;
      const synthCg: CurveTileGeom = {
        inPt,
        ctrlPt,
        outPt,
        tIn: startTan,
        tOut: endTan,
        tangent: endTan,
        curvature: 0,
        t0: 0,
        t1: 1,
      };
      endCurv = bezierEndCurvatures(synthCg);
      extraArms = active.filter((_, idx) => idx !== bestI && idx !== bestJ);
    }
  }

  const p0x = tx + inPt[0];
  const p0z = ty + inPt[1];
  const p1x = tx + ctrlPt[0];
  const p1z = ty + ctrlPt[1];
  const p2x = tx + outPt[0];
  const p2z = ty + outPt[1];

  const y0 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, p0x, p0z);
  const y2 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, p2x, p2z);

  const tanDot = startTan[0] * endTan[0] + startTan[1] * endTan[1];
  const maxEndK = endCurv ? Math.max(Math.abs(cg?.curvature ?? 0), Math.abs(endCurv[0]), Math.abs(endCurv[1])) : 0;
  const steps = tanDot < 0.2 ? 24 : maxEndK > 2.0 ? 16 : 10;

  const path: ElRailPath = (a) => {
    const u = Math.max(0, Math.min(1, a));
    const mu = 1 - u;
    const x = mu * mu * p0x + 2 * mu * u * p1x + u * u * p2x;
    const z = mu * mu * p0z + 2 * mu * u * p1z + u * u * p2z;
    let dx: number;
    let dz: number;
    if (u <= 1e-5) {
      dx = startTan[0];
      dz = startTan[1];
    } else if (u >= 1 - 1e-5) {
      dx = endTan[0];
      dz = endTan[1];
    } else {
      dx = 2 * mu * (p1x - p0x) + 2 * u * (p2x - p1x);
      dz = 2 * mu * (p1z - p0z) + 2 * u * (p2z - p1z);
      const dl = Math.hypot(dx, dz);
      if (dl > 1e-6) {
        dx /= dl;
        dz /= dl;
      } else {
        dx = endTan[0];
        dz = endTan[1];
      }
    }
    const y = mu * mu * y0 + 2 * mu * u * node + u * u * y2;
    return { x, z, dx, dz, y };
  };

  const pts: V3[] = [];
  let arcLen = 0;
  for (let i = 0; i <= steps; i++) {
    const q = path(i / steps);
    if (i > 0) {
      const prev = pts[i - 1];
      arcLen += Math.hypot(q.x - prev[0], q.z - prev[2]);
    }
    pts.push([q.x, q.y, q.z]);
  }

  const F = buildDeckFrames(pts, 0, 0.12, startTan, endTan);
  if (F.length < 2) return;

  const hasPrev = hasElRailSeamContinuation(tiles, tx, ty, p0x, p0z, -startTan[0], -startTan[1]);
  const hasNext = hasElRailSeamContinuation(tiles, tx, ty, p2x, p2z, endTan[0], endTan[1]);
  const midQ = path(0.5);
  const openSide = (side: number): boolean =>
    extraArms.some((arm) => (-midQ.dz * arm.tan[0] + midQ.dx * arm.tan[1]) * side > 0.25);

  // 1. Curvature-clamped stone-cornice & brick-parapet viaduct deck
  emitClampedElRailDeck(gSolid, gGround, F, endCurv, !openSide(-1), !openSide(1), !hasPrev, !hasNext);

  // 2. Raised gravel ballast bed + twin standard-gauge tracks + sleepers + overhead catenary wires
  emitClampedBallast(gSolid, F, endCurv, {
    outerHalf: 0.335,
    innerHalf: 0.3,
    yTop: 0.03,
    yBot: 0,
    sideCol: C.ballast,
    topCol: C.ballastTop,
  });
  const trackPts = pts.map(([x, y, z]): V3 => [x, y + 0.004, z]);
  emitDoubleTrackAlong(
    ctx,
    trackPts,
    (u) => (u < 0.5 ? fStart + (1 - fStart) * (u / 0.5) : 1 + (fEnd - 1) * ((u - 0.5) / 0.5)),
    true,
    false,
    undefined,
    startTan,
    endTan,
    cg?.s0 ?? 0,
    endCurv
  );

  // Side branches if an orthogonal/diagonal viaduct joins this curved viaduct
  for (const arm of extraArms) {
    const ax = tx + arm.pt[0];
    const az = ty + arm.pt[1];
    const ay = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, ax, az);
    const branchPts: V3[] = [
      [midQ.x, midQ.y, midQ.z],
      [(midQ.x + ax) * 0.5, (midQ.y + ay) * 0.5, (midQ.z + az) * 0.5],
      [ax, ay, az],
    ];
    const mouthPts: V3[] = [
      [midQ.x + arm.tan[0] * EL_HW_DECK * 0.75, midQ.y + (ay - midQ.y) * 0.35, midQ.z + arm.tan[1] * EL_HW_DECK * 0.75],
      [ax, ay, az],
    ];
    const mF = buildDeckFrames(mouthPts, 0, 0.12, arm.tan, arm.tan);
    if (mF.length >= 2) {
      emitClampedElRailDeck(gSolid, gGround, mF, undefined, true, true, false, false);
    }
    const bF = buildDeckFrames(branchPts, 0, 0.12, arm.tan, arm.tan);
    if (bF.length >= 2) {
      emitClampedBallast(gSolid, bF, undefined, {
        outerHalf: 0.335,
        innerHalf: 0.3,
        yTop: 0.028,
        yBot: -0.002,
        sideCol: C.ballast,
        topCol: C.ballastTop,
      });
    }
    emitDoubleTrackAlong(
      ctx,
      branchPts.map(([x, y, z]): V3 => [x, y + 0.002, z]),
      (u) => 1 + (arm.factor - 1) * u,
      true,
      false,
      undefined,
      arm.tan,
      arm.tan
    );
  }

  const seqParity = (cg?.seq ?? (tx + ty)) & 1;
  if (extraArms.length === 0 && seqParity === 1 && arcLen >= 0.28) {
    emitCatenaryPortal(
      gMetal,
      [midQ.x, midQ.y, midQ.z],
      midQ.dx,
      midQ.dz,
      EL_HW_DECK - EL_PAR_T * 0.5,
      midQ.y + EL_PAR_H,
      midQ.y + 0.004 + RAIL_HEAD_Y + RAIL_WIRE_H
    );
  }

  // 3. Arched masonry/concrete support piers & spans underneath the curve centerline
  const { kPos: wallKPos, kNeg: wallKNeg } = frameCurvatures(F, endCurv);
  const kAt = (a: number): { kp: number; kn: number } => {
    const idx = Math.max(0, Math.min(F.length - 1, Math.round(a * (F.length - 1))));
    return { kp: wallKPos[idx], kn: wallKNeg[idx] };
  };
  const W = (a: number, o: number, y: number): V3 => {
    const q = path(a);
    const { kp, kn } = kAt(a);
    const co = clampOffset(o, kp, kn, 0.76);
    return [q.x - q.dz * co, y, q.z + q.dx * co];
  };
  const Wraw = (a: number, o: number, y: number): V3 => {
    const q = path(a);
    return [q.x - q.dz * o, y, q.z + q.dx * o];
  };
  const deckBot = (a: number): number => path(a).y - EL_D;
  const gyAt = (a: number): number => {
    const q = path(a);
    return groundHeightAt(mesh, tiles, q.x, q.z) - 0.04;
  };
  const normal = (a: number, s: number): V3 => {
    const q = path(a);
    return [-q.dz * s, 0, q.dx * s];
  };
  const along = (a: number, s: number): V3 => {
    const q = path(a);
    return [q.dx * s, 0, q.dz * s];
  };

  if (arcLen >= 0.16) {
    const hwW = EL_HW_WALL;
    let spanHazard: ViaductUnderHazard = elRailPointHazard(tiles, tx + 0.5, ty + 0.5);
    for (const sa of [0.15, 0.5, 0.85]) {
      const q = path(sa);
      const hz = pierFootprintHazard(tiles, q.x, q.z, -q.dz, q.dx, hwW);
      if (hz && hz !== 'water') {
        spanHazard = hz;
        break;
      }
      if (hz === 'water' && !spanHazard) spanHazard = 'water';
    }

    if (spanHazard === null) {
      // Open land: curved brick-and-stone railway arcade scaled to sub-Bezier arc length
      const n = arcLen >= 1.15 ? 3 : arcLen >= 0.62 ? 2 : 1;
      const pt = n === 3 ? 0.08 : n === 2 ? 0.1 : 0.14;
      const halfSpan = (1 / n - pt) * 0.5;
      const lowBot = Math.min(deckBot(0), deckBot(0.5), deckBot(1));
      const midGround = groundHeightAt(mesh, tiles, midQ.x, midQ.z);
      const crownGap = 0.045;
      const rise = Math.max(0.055, Math.min(halfSpan * arcLen, lowBot - crownGap - (midGround + 0.18)));
      const springY = Math.min(lowBot - crownGap - 0.04, lowBot - crownGap - rise);
      const segs = n === 3 ? 6 : 8;
      const ringW = n === 3 ? 0.026 : 0.036;

      for (let k = 0; k <= n; k++) {
        const a0 = Math.max(0, k / n - pt / 2);
        const a1 = Math.min(1, k / n + pt / 2);
        if (a1 - a0 < 1e-4) continue;
        const midA = (a0 + a1) * 0.5;
        const qm = path(midA);
        if (pierFootprintHazard(tiles, qm.x, qm.z, -qm.dz, qm.dx, hwW) !== null) continue;
        const g0 = gyAt(a0);
        const g1 = gyAt(a1);
        const top0 = Math.max(g0 + 0.02, deckBot(a0));
        const top1 = Math.max(g1 + 0.02, deckBot(a1));
        for (const s of [-1, 1]) {
          const o = s * hwW;
          orientedQuad(gSolid, W(a0, o, g0), W(a1, o, g1), W(a1, o, top1), W(a0, o, top0), C.brick, normal(midA, s));
        }
        const impLen = Math.max(0.03, (a1 - a0 + 0.02) * arcLen);
        const ic = W(midA, 0, Math.max(Math.min(g0, g1) + 0.04, springY - 0.018));
        gSolid.box(ic[0], ic[1], ic[2], impLen, 0.026, hwW * 2 + 0.02, C.stoneLight, {
          rotY: Math.atan2(qm.dz, qm.dx),
          noBottom: true,
        });
      }

      for (const [a, has, sg] of [
        [0, hasPrev, -1],
        [1, hasNext, 1],
      ] as const) {
        if (has) continue;
        const gy = gyAt(a);
        const top = Math.max(gy + 0.02, deckBot(a));
        orientedQuad(gSolid, W(a, -hwW, gy), W(a, hwW, gy), W(a, hwW, top), W(a, -hwW, top), C.brickDark, along(a, sg));
      }

      for (let k = 0; k < n; k++) {
        const ac = (k + 0.5) / n;
        const aL = ac - halfSpan;
        const aR = ac + halfSpan;
        const arch: Array<[number, number]> = [];
        const ring: Array<[number, number]> = [];
        for (let j = 0; j <= segs; j++) {
          const th = Math.PI - (j / segs) * Math.PI;
          arch.push([ac + Math.cos(th) * halfSpan, springY + Math.sin(th) * rise]);
          ring.push([ac + Math.cos(th) * (halfSpan + ringW), springY + Math.sin(th) * (rise + ringW)]);
        }
        const qL = path(aL);
        if (pierFootprintHazard(tiles, qL.x, qL.z, -qL.dz, qL.dx, hwW) === null && springY > gyAt(aL) + 0.02) {
          const gL = gyAt(aL);
          orientedQuad(gSolid, W(aL, -hwW, gL), W(aL, hwW, gL), W(aL, hwW, springY), W(aL, -hwW, springY), C.brickDark, along(aL, 1));
        }
        const qR = path(aR);
        if (pierFootprintHazard(tiles, qR.x, qR.z, -qR.dz, qR.dx, hwW) === null && springY > gyAt(aR) + 0.02) {
          const gR = gyAt(aR);
          orientedQuad(gSolid, W(aR, -hwW, gR), W(aR, hwW, gR), W(aR, hwW, springY), W(aR, -hwW, springY), C.brickDark, along(aR, -1));
        }
        for (let j = 0; j < segs; j++) {
          const [a0, y0a] = arch[j];
          const [a1, y1a] = arch[j + 1];
          const midA = (a0 + a1) * 0.5;
          const midY = (y0a + y1a) * 0.5;
          const dir = path(midA);
          const b0 = Math.max(y0a + 0.008, deckBot(a0));
          const b1 = Math.max(y1a + 0.008, deckBot(a1));
          const hint: V3 = [dir.dx * (ac - midA), springY - midY - 0.05, dir.dz * (ac - midA)];
          orientedQuad(gSolid, W(a0, -hwW, y0a), W(a1, -hwW, y1a), W(a1, hwW, y1a), W(a0, hwW, y0a), C.archSoffit, hint);
          for (const s of [-1, 1]) {
            const o = s * hwW;
            const nh = normal(midA, s);
            orientedQuad(gSolid, W(a0, o, y0a), W(a1, o, y1a), W(a1, o, b1), W(a0, o, b0), C.brick, nh);
            const [r0a, r0y] = ring[j];
            const [r1a, r1y] = ring[j + 1];
            const cr0a = Math.max(0, Math.min(1, r0a));
            const cr1a = Math.max(0, Math.min(1, r1a));
            const oo = s * (hwW + 0.006);
            orientedQuad(
              gSolid,
              W(a0, oo, y0a),
              W(a1, oo, y1a),
              W(cr1a, oo, Math.min(b1, r1y)),
              W(cr0a, oo, Math.min(b0, r0y)),
              C.brickRing,
              nh
            );
          }
        }
      }
    } else {
      // Crossing over road, ground rail, canal, or open water: wide clear-span segmental arch fascia + hazard-free supports
      const lowBot = Math.min(deckBot(0), deckBot(0.5), deckBot(1));
      const archRise = 0.085;
      const crownGap = 0.04;
      const springY = lowBot - crownGap - archRise;
      const segs = 8;
      for (let j = 0; j < segs; j++) {
        const a0 = j / segs;
        const a1 = (j + 1) / segs;
        const th0 = Math.PI - a0 * Math.PI;
        const th1 = Math.PI - a1 * Math.PI;
        const y0a = springY + Math.sin(th0) * archRise;
        const y1a = springY + Math.sin(th1) * archRise;
        const b0 = Math.max(y0a + 0.01, deckBot(a0));
        const b1 = Math.max(y1a + 0.01, deckBot(a1));
        const midA = (a0 + a1) * 0.5;
        orientedQuad(gSolid, W(a0, -hwW, y0a), W(a1, -hwW, y1a), W(a1, hwW, y1a), W(a0, hwW, y0a), C.archSoffit, [0, -1, 0]);
        for (const s of [-1, 1]) {
          const o = s * hwW;
          const nh = normal(midA, s);
          orientedQuad(gSolid, W(a0, o, y0a), W(a1, o, y1a), W(a1, o, b1), W(a0, o, b0), C.brick, nh);
          const oo = s * (hwW + 0.006);
          orientedQuad(
            gSolid,
            W(a0, oo, y0a),
            W(a1, oo, y1a),
            W(a1, oo, Math.min(b1, y1a + 0.032)),
            W(a0, oo, Math.min(b0, y0a + 0.032)),
            C.brickRing,
            nh
          );
        }
      }

      if (spanHazard === 'water') {
        // Wide navigable water span: place a cutwater masonry pier only on alternate corridor tiles
        if (seqParity === 0 && arcLen >= 0.35 && elRailPointHazard(tiles, midQ.x, midQ.z) === 'water') {
          const baseW = WATER_Y - 0.14;
          const topP = Math.max(WATER_Y + 0.05, springY + 0.01);
          const rotY = Math.atan2(midQ.dz, midQ.dx);
          gSolid.box(midQ.x, baseW, midQ.z, 0.19, WATER_Y + 0.09 - baseW, hwW * 2 + 0.08, C.stoneMid, { rotY, noBottom: true });
          gSolid.box(midQ.x, WATER_Y + 0.06, midQ.z, 0.14, Math.max(0.04, topP - (WATER_Y + 0.06)), hwW * 2, C.brick, {
            rotY,
            noBottom: true,
          });
          gSolid.box(midQ.x, topP - 0.024, midQ.z, 0.17, 0.028, hwW * 2 + 0.04, C.stoneLight, { rotY, noBottom: true });
        }
      } else {
        // Road / rail / canal underneath: test candidate stations near ends; never drop piers inside carriageways or channels
        for (const a of arcLen >= 0.65 ? [0.06, 0.94] : [0.5]) {
          const q = path(a);
          const rotY = Math.atan2(q.dz, q.dx);
          const topB = deckBot(a);
          if (pierFootprintHazard(tiles, q.x, q.z, -q.dz, q.dx, hwW) === null) {
            const gy = groundHeightAt(mesh, tiles, q.x, q.z) - 0.04;
            if (topB - gy > 0.06) {
              gSolid.box(q.x, gy, q.z, 0.12, topB - gy, hwW * 2, C.brick, { rotY, noBottom: true });
              gSolid.box(q.x, Math.max(gy + 0.04, springY - 0.02), q.z, 0.15, 0.026, hwW * 2 + 0.03, C.stoneLight, {
                rotY,
                noBottom: true,
              });
            }
            continue;
          }
          // Try straddle portal bent with columns outside the underlying carriageway
          const straddleOff = EL_COLUMN_OFFSET + 0.06;
          const footL = Wraw(a, -straddleOff, 0);
          const footR = Wraw(a, straddleOff, 0);
          if (elRailPointHazard(tiles, footL[0], footL[2]) === null && elRailPointHazard(tiles, footR[0], footR[2]) === null) {
            for (const foot of [footL, footR]) {
              const gy = groundHeightAt(mesh, tiles, foot[0], foot[2]) - 0.04;
              if (topB - gy > 0.06) {
                gSolid.box(foot[0], gy, foot[2], 0.08, topB - gy, 0.08, C.brick, { rotY, noBottom: true });
              }
            }
            gSolid.box(q.x, topB - 0.055, q.z, 0.085, 0.055, straddleOff * 2 + 0.09, C.stoneMid, { rotY });
          }
        }
      }
    }
  }

  if (extraArms.length === 0 && seqParity === 0 && arcLen >= 0.25) {
    const side = ((cg?.seq ?? (tx + ty)) & 3) === 0 ? EL_HW_DECK - EL_PAR_T * 0.5 : -(EL_HW_DECK - EL_PAR_T * 0.5);
    const lp = W(0.5, side, midQ.y + EL_PAR_H);
    ctx.batches.metal.cylinder(lp[0], lp[1], lp[2], 0.011, 0.17, C.pole, 5);
    if (tiles[ty]?.[tx]?.powered !== false) {
      ctx.batches.emissive.box(lp[0], lp[1] + 0.17, lp[2], 0.036, 0.036, 0.036, C.warmLamp, { e: 2.65 });
    }
  }
}

/**
 * Brick arcade railway viaduct (ref4): three round arches per tile on slender brick piers
 * (one wide segmental arch where a street passes beneath), a stone cornice, brick parapets,
 * and a ballasted double-rail track on top. The deck follows the shared el-rail profile (elRailProfile.ts), so it
 * climbs over higher ground in one smooth line, and turns on a curve at corners.
 */
export function emitElRailViaductTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const cg = getElRailCurveGeom(t);
  const diagMask = elRailDiagMask(tiles, tx, ty);
  if (cg || diagMask !== 0) {
    emitCurvedOrDiagElRailViaductTile(ctx, tx, ty, cg, diagMask);
    return;
  }
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const profile = elRailTileProfile(mesh, tiles, tx, ty);
  const path = elRailRunPath(profile, tx, ty);
  const { from, to, shape } = profile;
  const beyond = (k: number): boolean => profile.arms[k] || isElRailNeighbor(tiles[ty + ARM_STEPS[k][1]]?.[tx + ARM_STEPS[k][0]]);
  const hasPrev = beyond(from);
  const hasNext = beyond(to);
  const branches = shape === 'junction' ? [0, 1, 2, 3].filter((k) => k !== from && k !== to && profile.arms[k]) : [];
  // Viaduct Station (tile flag `viaductHalt`): straight tiles only; the -offset parapet makes room for the platform.
  const haltOn = t.viaductHalt === true && shape === 'straight' && branches.length === 0;

  const W = (a: number, o: number, y: number): V3 => {
    const q = path(a);
    return [q.x - q.dz * o, y, q.z + q.dx * o];
  };
  const deckY = (a: number): number => path(a).y;
  const deckBot = (a: number): number => deckY(a) - EL_D;
  const gyAt = (a: number): number => {
    const p = W(a, 0, 0);
    return groundHeightAt(mesh, tiles, p[0], p[2]) - 0.04;
  };

  // --- Deck slab with stone cornice + brick parapets -------------------------------------
  const steps = shape === 'corner' ? 8 : 4;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) pts.push(W(i / steps, 0, deckY(i / steps)));
  const q0 = path(0);
  const q1 = path(1);
  const F = buildDeckFrames(pts, 0, 0.12, [q0.dx, q0.dz], [q1.dx, q1.dz]);
  // The +offset side of the run faces (-dz, dx): no parapet across the mouth of a branch on that side.
  const open = (side: number): boolean => branches.some((k) => (-q0.dz * ARM_STEPS[k][0] + q0.dx * ARM_STEPS[k][1]) * side > 0);
  const deck = elRailDeckProfile(!open(-1) && !haltOn, !open(1) && !haltOn);
  emitProfile(gSolid, F, deck.prof, deck.cols);
  emitProfileEdge(gGround, F, [EL_HW_DECK - EL_PAR_T, 0], [-EL_HW_DECK + EL_PAR_T, 0], C.ballast);
  for (const atEnd of [false, true]) {
    if (atEnd ? hasNext : hasPrev) continue;
    emitProfileCap(gSolid, F, [[-EL_HW_DECK, -EL_D], [EL_HW_DECK, -EL_D], [EL_HW_DECK, 0], [-EL_HW_DECK, 0]], atEnd, C.stoneMid);
    emitProfileCap(gSolid, F, [[EL_HW_DECK - EL_PAR_T, 0], [EL_HW_DECK, 0], [EL_HW_DECK, EL_PAR_H], [EL_HW_DECK - EL_PAR_T, EL_PAR_H]], atEnd, C.brick);
    emitProfileCap(gSolid, F, [[-EL_HW_DECK, 0], [-EL_HW_DECK + EL_PAR_T, 0], [-EL_HW_DECK + EL_PAR_T, EL_PAR_H], [-EL_HW_DECK, EL_PAR_H]], atEnd, C.brick);
  }

  // --- AD9 double track: ballast shoulder, two tracks (closing to one at single-track ends), catenary -----------
  const shoulder: Prof[] = [
    [0.335, 0],
    [0.3, 0.03],
    [-0.3, 0.03],
    [-0.335, 0],
  ];
  emitProfile(gSolid, F, shoulder, [C.ballast, C.ballastTop, C.ballast], false);
  const fPrev = railEdgeFactor(tiles, tx, ty, from as 0 | 1 | 2 | 3);
  const fNext = railEdgeFactor(tiles, tx, ty, to as 0 | 1 | 2 | 3);
  const trackPts = pts.map(([x, y, z]): V3 => [x, y + 0.004, z]);
  emitDoubleTrackAlong(ctx, trackPts, (u) => (u < 0.5 ? fPrev + (1 - fPrev) * (u / 0.5) : 1 + (fNext - 1) * ((u - 0.5) / 0.5)), true, false);
  // Side branches of a junction: a half-length deck and track from the middle out to the edge
  for (const k of branches) {
    const [bx, bz] = ARM_STEPS[k];
    const arm: V3[] = [0, 0.25, 0.5].map((r): V3 => [tx + 0.5 + bx * r, elRailBranchY(profile, k, r), ty + 0.5 + bz * r]);
    const mouth: V3[] = [
      [tx + 0.5 + bx * EL_HW_DECK, elRailBranchY(profile, k, EL_HW_DECK), ty + 0.5 + bz * EL_HW_DECK],
      arm[2],
    ];
    const slab = elRailDeckProfile(true, true);
    emitProfile(gSolid, buildDeckFrames(mouth), slab.prof, slab.cols);
    const under = arm.map(([x, y, z]): V3 => [x, y - 0.003, z]);
    emitProfile(gSolid, buildDeckFrames(under), shoulder, [C.ballast, C.ballastTop, C.ballast], false);
    const fEdge = railEdgeFactor(tiles, tx, ty, k as 0 | 1 | 2 | 3);
    emitDoubleTrackAlong(ctx, arm.map(([x, y, z]): V3 => [x, y + 0.002, z]), (u) => 1 + (fEdge - 1) * u, true, false);
  }
  if (!branches.length && !haltOn && (tx + ty) % 2 === 1) {
    const m = path(0.5);
    emitCatenaryPortal(gMetal, [m.x, m.y, m.z], m.dx, m.dz, EL_HW_DECK - EL_PAR_T * 0.5, m.y + EL_PAR_H, m.y + 0.004 + RAIL_HEAD_Y + RAIL_WIRE_H);
  }

  if (haltOn) {
    const fam = elRailUnderFamily(t);
    const neighbourFam = (k: number): boolean => elRailUnderFamily(tiles[ty + ARM_STEPS[k][1]]?.[tx + ARM_STEPS[k][0]]) === fam;
    const q = path(0.5);
    emitViaductHaltTopside(ctx, tx, ty, t, {
      dirX: q.dx,
      dirZ: q.dz,
      deckY: q.y,
      under: fam ?? (isWaterTile(t) ? 'water' : null),
      along: fam !== null && [from, to].some(neighbourFam),
      cross: fam !== null && [0, 1, 2, 3].some((k) => k !== from && k !== to && neighbourFam(k)),
      laneHalf: fam === 'road' ? roadWidthSpec(getEffectiveRoadStyle(t), t.level).kRoad + 0.012 : fam === 'rail' ? 0.17 : 0,
    });
  }

  // --- Brick arcade underneath -------------------------------------------------------------
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const groundY = groundHeightAt(mesh, tiles, cx, cz);
  const lowBot = Math.min(deckBot(0), deckBot(0.5), deckBot(1));
  const hwW = EL_HW_WALL;
  // A street, track or channel running the same way as the viaduct passes between columns at the tile corners; one
  // crossing underneath goes through a single wide arch; open ground gets the three-arch arcade.
  const family = elRailUnderFamily(t);
  if (family && [from, to].some((k) => elRailUnderFamily(tiles[ty + ARM_STEPS[k][1]]?.[tx + ARM_STEPS[k][0]]) === family)) {
    for (const a of [0.045, 0.955]) {
      const q = path(a);
      const rotY = Math.atan2(q.dz, q.dx);
      for (const s of [-1, 1]) {
        const foot = W(a, s * EL_COLUMN_OFFSET, 0);
        const gy = groundHeightAt(mesh, tiles, foot[0], foot[2]) - 0.04;
        gSolid.box(foot[0], gy, foot[2], 0.075, deckBot(a) - gy, 0.07, C.brick, { rotY, noBottom: true });
      }
      const beam = W(a, 0, deckBot(a) - 0.05);
      gSolid.box(beam[0], beam[1], beam[2], 0.075, 0.05, EL_COLUMN_OFFSET * 2 + 0.07, C.stoneMid, { rotY });
    }
    emitElRailLantern(ctx, tx, ty, branches.length > 0 || haltOn, W, deckY(0.5));
    return;
  }
  const underRoad = family !== null;
  const n = underRoad ? 1 : 3;
  const pt = n === 3 ? 0.08 : 0.12;
  const halfSpan = (1 / n - pt) * 0.5;
  const crownGap = 0.045;
  const rise = Math.max(0.06, Math.min(halfSpan, lowBot - crownGap - (groundY + (n === 3 ? 0.2 : 0.16))));
  const springY = lowBot - crownGap - rise;
  const segs = n === 3 ? 6 : 8;
  const ringW = n === 3 ? 0.028 : 0.04;
  const normal = (a: number, s: number): V3 => {
    const q = path(a);
    return [-q.dz * s, 0, q.dx * s];
  };
  const along = (a: number, s: number): V3 => {
    const q = path(a);
    return [q.dx * s, 0, q.dz * s];
  };

  // Piers (outer faces both sides), including half-piers at tile ends
  for (let k = 0; k <= n; k++) {
    const a0 = Math.max(0, k / n - pt / 2);
    const a1 = Math.min(1, k / n + pt / 2);
    if (a1 - a0 < 1e-4) continue;
    const g0 = gyAt(a0);
    const g1 = gyAt(a1);
    for (const s of [-1, 1]) {
      const o = s * hwW;
      orientedQuad(gSolid, W(a0, o, g0), W(a1, o, g1), W(a1, o, deckBot(a1)), W(a0, o, deckBot(a0)), C.brick, normal((a0 + a1) * 0.5, s));
    }
    // Stone impost blocks at the springing line
    const impA0 = Math.max(0, k / n - pt / 2 - 0.012);
    const impA1 = Math.min(1, k / n + pt / 2 + 0.012);
    const mid = (impA0 + impA1) * 0.5;
    const ic = W(mid, 0, springY - 0.018);
    const q = path(mid);
    gSolid.box(ic[0], ic[1], ic[2], impA1 - impA0, 0.026, hwW * 2 + 0.02, C.stoneLight, { rotY: Math.atan2(q.dz, q.dx), noBottom: true });
  }
  // Tile-end faces when the viaduct terminates
  for (const [a, has, sg] of [
    [0, hasPrev, -1],
    [1, hasNext, 1],
  ] as const) {
    if (has) continue;
    const gy = gyAt(a);
    orientedQuad(gSolid, W(a, -hwW, gy), W(a, hwW, gy), W(a, hwW, deckBot(a)), W(a, -hwW, deckBot(a)), C.brickDark, along(a, sg));
  }

  for (let k = 0; k < n; k++) {
    const ac = (k + 0.5) / n;
    const aL = ac - halfSpan;
    const aR = ac + halfSpan;
    const arch: Array<[number, number]> = [];
    const ring: Array<[number, number]> = [];
    for (let j = 0; j <= segs; j++) {
      const th = Math.PI - (j / segs) * Math.PI;
      arch.push([ac + Math.cos(th) * halfSpan, springY + Math.sin(th) * rise]);
      ring.push([ac + Math.cos(th) * (halfSpan + ringW), springY + Math.sin(th) * (rise + ringW)]);
    }
    // Jambs (pier faces inside the opening) from ground to springing
    const gL = gyAt(aL);
    const gR = gyAt(aR);
    orientedQuad(gSolid, W(aL, -hwW, gL), W(aL, hwW, gL), W(aL, hwW, springY), W(aL, -hwW, springY), C.brickDark, along(aL, 1));
    orientedQuad(gSolid, W(aR, -hwW, gR), W(aR, hwW, gR), W(aR, hwW, springY), W(aR, -hwW, springY), C.brickDark, along(aR, -1));
    for (let j = 0; j < segs; j++) {
      const [a0, y0] = arch[j];
      const [a1, y1] = arch[j + 1];
      // Intrados (vault soffit), facing the arch centre
      const midA = (a0 + a1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const dir = path(midA);
      const hint: V3 = [dir.dx * (ac - midA), springY - midY, dir.dz * (ac - midA)];
      orientedQuad(gSolid, W(a0, -hwW, y0), W(a1, -hwW, y1), W(a1, hwW, y1), W(a0, hwW, y0), C.archSoffit, hint);
      for (const s of [-1, 1]) {
        const o = s * hwW;
        const nh = normal(midA, s);
        // Spandrel wall above the arch
        orientedQuad(gSolid, W(a0, o, y0), W(a1, o, y1), W(a1, o, deckBot(a1)), W(a0, o, deckBot(a0)), C.brick, nh);
        // Lighter voussoir ring proud of the wall face
        const [r0a, r0y] = ring[j];
        const [r1a, r1y] = ring[j + 1];
        const oo = s * (hwW + 0.006);
        orientedQuad(gSolid, W(a0, oo, y0), W(a1, oo, y1), W(r1a, oo, r1y), W(r0a, oo, r0y), C.brickRing, nh);
      }
    }
  }

  emitElRailLantern(ctx, tx, ty, branches.length > 0 || haltOn, W, deckY(0.5));
}

/** Warm viaduct lanterns every 2 tiles (ref4_night_station.jpg). */
function emitElRailLantern(ctx: ChunkBuildContext, tx: number, ty: number, junction: boolean, W: (a: number, o: number, y: number) => V3, midY: number): void {
  if (junction || (tx + ty) % 2 !== 0) return;
  const side = (tx + ty) % 4 === 0 ? EL_HW_DECK - EL_PAR_T * 0.5 : -(EL_HW_DECK - EL_PAR_T * 0.5);
  const lp = W(0.5, side, midY + EL_PAR_H);
  ctx.batches.metal.cylinder(lp[0], lp[1], lp[2], 0.011, 0.17, C.pole, 5);
  if (ctx.tiles[ty]?.[tx]?.powered !== false) {
    ctx.batches.emissive.box(lp[0], lp[1] + 0.17, lp[2], 0.036, 0.036, 0.036, C.warmLamp, { e: 2.65 });
  }
}

/**
 * AD9 el-rail ramp (sim/elRailRamps.ts): the deck slopes from the viaduct down to grade on an eased vertical curve,
 * carried by brick retaining walls that close the embankment (full height under the high end, down to nothing at
 * the low end), with stone-capped parapets that fade out as the deck reaches the ground. Ballast, double track,
 * sleepers and contact wire follow the slope; a mast portal stands mid-ramp on alternate tiles.
 */
export function emitElRailRampTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const down = (t.elevatedDeck?.rampConnectDir ?? 4) as 0 | 2 | 4 | 6;
  const ux = down === 2 ? 1 : down === 6 ? -1 : 0;
  const uz = down === 4 ? 1 : down === 0 ? -1 : 0;
  const nX = -uz;
  const nZ = ux;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  // a = 0 at the uphill edge (towards the viaduct), 1 at the downhill edge (towards the ground track)
  const W = (a: number, o: number, y: number): V3 => [cx + ux * (a - 0.5) + nX * o, y, cz + uz * (a - 0.5) + nZ * o];
  const N = 8;
  const pts: V3[] = [];
  const frac: number[] = [];
  for (let i = 0; i <= N; i++) {
    const a = Math.min(1 - 1e-4, Math.max(1e-4, i / N));
    const p = W(a, 0, 0);
    const y = getRoadDeckHeightAt(mesh, tiles, p[0], p[2], 'surface');
    pts.push([p[0], y, p[2]]);
    frac.push(elRailRampFraction(t, p[0] - tx, p[2] - ty));
  }
  const F = buildDeckFrames(pts);
  if (F.length < 2) return;

  const D = 0.075;
  const hwD = 0.41;
  const hwW = 0.335;
  const parH = 0.075;
  const parT = 0.05;
  // Deck slab with a stone cornice edge
  emitProfile(gSolid, F, [[-hwD, -D], [hwD, -D], [hwD, 0], [-hwD, 0]], [C.stoneMid, C.stoneLight, null, C.stoneLight]);

  for (const s of [-1, 1]) {
    const nh: V3 = [nX * s, 0, nZ * s];
    for (let i = 0; i < N; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const a0 = i / N;
      const a1 = (i + 1) / N;
      // Retaining wall from the ground up to the deck soffit
      const g0 = groundHeightAt(mesh, tiles, W(a0, s * hwW, 0)[0], W(a0, s * hwW, 0)[2]) - 0.04;
      const g1 = groundHeightAt(mesh, tiles, W(a1, s * hwW, 0)[0], W(a1, s * hwW, 0)[2]) - 0.04;
      const top0 = p0[1] - D;
      const top1 = p1[1] - D;
      if (top0 > g0 + 0.002 || top1 > g1 + 0.002) {
        orientedQuad(gSolid, W(a0, s * hwW, g0), W(a1, s * hwW, g1), W(a1, s * hwW, Math.max(g1, top1)), W(a0, s * hwW, Math.max(g0, top0)), C.brick, nh);
      }
      // Parapet fading out towards the ground
      const h0 = parH * Math.min(1, frac[i] * 1.6);
      const h1 = parH * Math.min(1, frac[i + 1] * 1.6);
      if (h0 + h1 < 0.004) continue;
      const oOut = s * hwD;
      const oIn = s * (hwD - parT);
      orientedQuad(gSolid, W(a0, oOut, p0[1]), W(a1, oOut, p1[1]), W(a1, oOut, p1[1] + h1), W(a0, oOut, p0[1] + h0), C.brick, nh);
      orientedQuad(gSolid, W(a0, oIn, p0[1]), W(a1, oIn, p1[1]), W(a1, oIn, p1[1] + h1), W(a0, oIn, p0[1] + h0), C.brickDark, [-nh[0], 0, -nh[2]]);
      orientedQuad(gSolid, W(a0, oIn, p0[1] + h0), W(a1, oIn, p1[1] + h1), W(a1, oOut, p1[1] + h1), W(a0, oOut, p0[1] + h0), C.stoneLight, [0, 1, 0]);
    }
  }
  // Taper into a single-track neighbour (station, depot, portal) exactly like viaduct and track tiles do, so the
  // drawn rails match railTrackFactorAt (the vehicles' lateral offset). pts run uphill edge -> downhill edge.
  const fUp = railEdgeFactor(tiles, tx, ty, (((down + 4) % 8) / 2) as 0 | 1 | 2 | 3);
  const fDown = railEdgeFactor(tiles, tx, ty, (down / 2) as 0 | 1 | 2 | 3);
  emitDoubleTrackAlong(ctx, pts, (u) => (u < 0.5 ? fUp + (1 - fUp) * (u / 0.5) : 1 + (fDown - 1) * ((u - 0.5) / 0.5)), true, true);
  if ((tx + ty) % 2 === 0) {
    const mid = pts[N >> 1];
    const fm = frac[N >> 1];
    emitCatenaryPortal(gMetal, mid, ux, uz, hwD - parT * 0.5, mid[1] + parH * Math.min(1, fm * 1.6), mid[1] + RAIL_HEAD_Y + RAIL_WIRE_H);
  }
}

function emitSegmentedCurb(
  g: GeoBatch,
  pts: V3[],
  offset: number,
  hTop: number,
  hBot: number,
  thick: number,
  sideCol: RGB,
  topCol: RGB,
  openRaw?: Array<[number, number]>
): void {
  if (pts.length < 2) return;
  const open = mergeIntervals(openRaw);
  if (open.length === 0) {
    emitSlopedCurb(g, pts, offset, hTop, hBot, thick, sideCol, topCol);
    return;
  }
  const cum: number[] = [0];
  for (let i = 1; i < pts.length; i++) {
    cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]));
  }
  const total = cum[cum.length - 1];
  if (total < 1e-5) return;
  const ptAtU = (u: number): V3 => {
    if (u <= 0) return pts[0];
    if (u >= 1) return pts[pts.length - 1];
    const target = u * total;
    let i = 0;
    while (i < pts.length - 2 && cum[i + 1] < target) i++;
    const seg = cum[i + 1] - cum[i];
    const f = seg > 1e-8 ? Math.max(0, Math.min(1, (target - cum[i]) / seg)) : 0;
    const a = pts[i];
    const b = pts[i + 1];
    return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f];
  };

  let cur = 0;
  for (const [lo, hi] of open) {
    if (lo - cur > 0.015) {
      const sub: V3[] = [ptAtU(cur)];
      for (let i = 1; i < pts.length - 1; i++) {
        const u = cum[i] / total;
        if (u > cur + 1e-4 && u < lo - 1e-4) sub.push(pts[i]);
      }
      sub.push(ptAtU(lo));
      emitSlopedCurb(g, sub, offset, hTop, hBot, thick, sideCol, topCol);
    }
    cur = Math.max(cur, hi);
  }
  if (1 - cur > 0.015) {
    const sub: V3[] = [ptAtU(cur)];
    for (let i = 1; i < pts.length - 1; i++) {
      const u = cum[i] / total;
      if (u > cur + 1e-4 && u < 1 - 1e-4) sub.push(pts[i]);
    }
    sub.push(ptAtU(1));
    emitSlopedCurb(g, sub, offset, hTop, hBot, thick, sideCol, topCol);
  }
}

function minDistToPolyline2D(px: number, pz: number, poly: ReadonlyArray<V3>): number {
  let best = Infinity;
  for (let i = 0; i < poly.length - 1; i++) {
    const ax = poly[i][0];
    const az = poly[i][2];
    const vx = poly[i + 1][0] - ax;
    const vz = poly[i + 1][2] - az;
    const l2 = vx * vx + vz * vz;
    const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / l2)) : 0;
    const d = Math.hypot(px - (ax + vx * t), pz - (az + vz * t));
    if (d < best) best = d;
  }
  return best;
}

export function emitHighwayRampTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;

  const dir: CardinalDir8 = t.elevatedDeck?.rampConnectDir ?? 2;
  const dirVecs: Record<CardinalDir8, [number, number]> = {
    0: [0, -1],
    1: [1, -1],
    2: [1, 0],
    3: [1, 1],
    4: [0, 1],
    5: [-1, 1],
    6: [-1, 0],
    7: [-1, -1],
  };
  const [dx, dz] = dirVecs[dir];
  const steps = 10;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const fx = Math.max(0, Math.min(1, 0.5 + dx * (u - 0.5)));
    const fz = Math.max(0, Math.min(1, 0.5 + dz * (u - 0.5)));
    // Sample a hair inside the tile so edge samples never read the neighbour
    const sfx = Math.max(0.0005, Math.min(0.9995, fx));
    const sfz = Math.max(0.0005, Math.min(0.9995, fz));
    pts.push([tx + fx, getRampHeightAt(mesh, tiles, tx, ty, sfx, sfz), ty + fz]);
  }
  const highT = tiles[ty + dz]?.[tx + dx];
  let sideOnHwy = false;
  if (highT && isElevHwy(highT) && (dir === 0 || dir === 2 || dir === 4 || dir === 6)) {
    const pOff = highT.elevatedDeck?.partnerOffset;
    const hwyIsNS =
      pOff && (pOff.x !== 0 || pOff.y !== 0)
        ? pOff.x !== 0
        : ((highT.elevatedDeck?.roadDir ?? 2) % 4) === 0;
    const rampIsNS = dir === 0 || dir === 4;
    if (rampIsNS !== hwyIsNS) {
      sideOnHwy = true;
      // Bridge the 0.06 inset of the 1.88-wide highway deck through the opened barrier gap
      const top = pts[pts.length - 1];
      pts.push([top[0] + dx * 0.068, top[1] - 0.001, top[2] + dz * 0.068]);
    }
  }

  const F = buildDeckFrames(pts);

  // Flared sidewalk/asphalt entrance apron when the low end meets a surface street (avoids exposed wide sidewalk corners)
  const lowT = tiles[ty - dz]?.[tx - dx];
  if (
    lowT &&
    (lowT.structure === 'road' || lowT.structure === 'roundabout' || lowT.structure === 'toll_booth' || lowT.structure === 'pedestrian_street') &&
    (dir === 0 || dir === 2 || dir === 4 || dir === 6)
  ) {
    const f0 = F[0];
    const fApron = lerpFrame(F[0], F[Math.min(F.length - 1, 3)], 0.85);
    const y0 = f0.y - 0.0015;
    const y1 = fApron.y - 0.002;
    gGround.quad(
      [f0.x + f0.nx * 0.44, y0, f0.z + f0.nz * 0.44],
      [fApron.x + fApron.nx * 0.28, y1, fApron.z + fApron.nz * 0.28],
      [fApron.x - fApron.nx * 0.28, y1, fApron.z - fApron.nz * 0.28],
      [f0.x - f0.nx * 0.44, y0, f0.z - f0.nz * 0.44],
      SIDEWALK_BASE // the sidewalk it flares out of (was the pale deck fascia tone)
    );
    gGround.quad(
      [f0.x + f0.nx * 0.31, y0 + 0.0008, f0.z + f0.nz * 0.31],
      [fApron.x + fApron.nx * 0.27, y1 + 0.0008, fApron.z + fApron.nz * 0.27],
      [fApron.x - fApron.nx * 0.27, y1 + 0.0008, fApron.z - fApron.nz * 0.27],
      [f0.x - f0.nx * 0.31, y0 + 0.0008, f0.z - f0.nz * 0.31],
      C.asphaltRamp
    );
  }

  emitHighwayDeck(gSolid, gGround, F, {
    width: 0.56,
    depth: 0.075,
    barrierH: 0.065,
    asphalt: C.asphaltRamp,
    median: false,
    paint: 'edges',
    capStart: false,
    capEnd: !continuesRampDeck(highT),
    taperStartBarrier: 0.28,
    taperEndBarrier: sideOnHwy ? 0.12 : undefined,
  });

  // Subtle center lane guide dashes along the ramp
  emitPaintDashes(gGround, F, 0, 0.012, C.white, 0.08, 0.1, 0, 0.003);

  // Round pier under the high end
  const hp = pts[Math.round(steps * 0.72)];
  const gY = groundHeightAt(mesh, tiles, hp[0], hp[2]);
  if (hp[1] - gY > 0.2) emitRoundPier(gSolid, hp[0], gY, hp[2], hp[1] - 0.075, 0.075);
}

export function emitInterchangeTile(ctx: ChunkBuildContext, _tx: number, _ty: number, t: Tile): void {
  if (!isMultiTilePrimary(t)) return;
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;

  const paths = getCloverleafPaths(t, mesh, tiles);
  const { origin, w, h, baseY, upperAxis, upperDeck, lowerDeck, loops, slipConnectors, atGrade } = paths;
  const ox = origin.x;
  const oz = origin.y;
  const cx = paths.centre.x;
  const cz = paths.centre.z;
  const upperY = baseY + HIGHWAY_DECK_H;
  const toWorld = (lx: number, lz: number): [number, number] =>
    upperAxis === 'NS' ? [cx + lx, cz + lz] : [cx - lz, cz + lx];
  const toLocal = (wx: number, wz: number): [number, number] =>
    upperAxis === 'NS' ? [wx - cx, wz - cz] : [wz - cz, cx - wx];

  // 1. Landscaped grass infield across full multi-tile footprint (skip for DDI so terrain shows seamlessly)
  if (!paths.isDdi) {
    gGround.quad(
      [ox, baseY + 0.004, oz],
      [ox, baseY + 0.004, oz + h],
      [ox + w, baseY + 0.004, oz + h],
      [ox + w, baseY + 0.004, oz],
      C.infieldGrass
    );
  }

  // Compact conifer inside each cloverleaf loop eye (strictly within clear inner loop radius)
  const eyes = paths.loopEyes ?? [];
  const eyeR = paths.loopEyeRadius ?? 0.11;
  for (let idx = 0; idx < eyes.length; idx++) {
    const [wx, wz] = eyes[idx];
    gSolid.cylinder(wx, baseY + 0.004, wz, eyeR, 0.01, rgb('#7fb55a'), 10);
    emitConifer(gSolid, wx, baseY + 0.014, wz, 0.24 + (idx % 2) * 0.03, rgb('#2f6b3a'));
  }

  // Additional perimeter lawn pines in open corners far from all roadways & slip ramps
  if (Math.max(w, h) >= 4 && !atGrade) {
    const allRoadPolys: V3[][] = [upperDeck, lowerDeck, ...loops, ...slipConnectors];
    for (const [fx, fz] of [
      [ox + 0.42, oz + 0.42],
      [ox + w - 0.42, oz + 0.42],
      [ox + 0.42, oz + h - 0.42],
      [ox + w - 0.42, oz + h - 0.42],
    ]) {
      let clear = true;
      for (const poly of allRoadPolys) {
        if (minDistToPolyline2D(fx, fz, poly) < 0.62) {
          clear = false;
          break;
        }
      }
      if (clear) {
        emitConifer(gSolid, fx, baseY + 0.008, fz, 0.28, rgb('#35743e'));
      }
    }
  }

  // Precompute exact asymmetric gore barrier trim intervals for every loop and slip connector,
  // plus the exact matching barrier/curb openings on upperDeck and lowerDeck!
  const lowerWidth = Math.max(w, h) >= 4 || atGrade || paths.isDdi ? 0.84 : 0.72;
  const hwU = (atGrade ? 0.94 : HWY2.width) * 0.5;
  const hwL = lowerWidth * 0.5;
  const [uStartLx, uStartLz] = toLocal(upperDeck[0][0], upperDeck[0][2]);
  const [, uEndLz] = toLocal(upperDeck[upperDeck.length - 1][0], upperDeck[upperDeck.length - 1][2]);
  void uStartLx;
  const [lStartLx] = toLocal(lowerDeck[0][0], lowerDeck[0][2]);
  const [lEndLx] = toLocal(lowerDeck[lowerDeck.length - 1][0], lowerDeck[lowerDeck.length - 1][2]);
  const lxMin = Math.min(lStartLx, lEndLx);
  const lxMax = Math.max(lStartLx, lEndLx);
  const upperUFromLz = (lz: number): number => (lz - uStartLz) / Math.max(1e-6, uEndLz - uStartLz);
  const lowerUFromLx = (lx: number): number => (lx - lStartLx) / Math.max(1e-6, lEndLx - lStartLx);

  const exactUpperOpenR: Array<[number, number]> = [...(paths.upperOpenRight ?? [])];
  const exactUpperOpenL: Array<[number, number]> = [...(paths.upperOpenLeft ?? [])];
  const exactLowerOpenPos: Array<[number, number]> = [...(paths.lowerOpenPos ?? [])];
  const exactLowerOpenNeg: Array<[number, number]> = [...(paths.lowerOpenNeg ?? [])];

  const analyzeRampGore = (
    F: DeckFrame[],
    w0: number,
    w1: number
  ): { openRight: Array<[number, number]>; openLeft: Array<[number, number]> } => {
    const openRight: Array<[number, number]> = [];
    const openLeft: Array<[number, number]> = [];
    if (F.length < 2) return { openRight, openLeft };
    const cum: number[] = [0];
    for (let i = 1; i < F.length; i++) {
      cum.push(cum[i - 1] + Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z));
    }
    const total = cum[cum.length - 1];
    if (total < 1e-5) return { openRight, openLeft };
    const fAt = (u: number): DeckFrame => {
      const s = u * total;
      let i = 0;
      while (i < F.length - 2 && cum[i + 1] < s) i++;
      const seg = cum[i + 1] - cum[i];
      return lerpFrame(F[i], F[i + 1], seg > 1e-8 ? Math.max(0, Math.min(1, (s - cum[i]) / seg)) : 0);
    };

    const S = 96;
    let rStart: number | null = null;
    let lStart: number | null = null;
    for (let k = 0; k <= S; k++) {
      const u = k / S;
      const f = fAt(u);
      const hw = 0.5 * (w0 + (w1 - w0) * u);
      const [rx, rz] = toLocal(f.x + f.nx * hw, f.z + f.nz * hw);
      const [lx, lz] = toLocal(f.x - f.nx * hw, f.z - f.nz * hw);
      const nearUpper = f.y > baseY + HIGHWAY_DECK_H * 0.52;
      const nearLower = f.y < baseY + 0.16;

      const rInside =
        (nearUpper && Math.abs(rx) <= hwU + 0.018) ||
        (nearLower && Math.abs(rz) <= hwL + 0.018 && rx >= lxMin - 0.04 && rx <= lxMax + 0.04);
      const lInside =
        (nearUpper && Math.abs(lx) <= hwU + 0.018) ||
        (nearLower && Math.abs(lz) <= hwL + 0.018 && lx >= lxMin - 0.04 && lx <= lxMax + 0.04);

      if (rInside && rStart === null) rStart = u;
      else if (!rInside && rStart !== null) {
        openRight.push([Math.max(0, rStart - 0.008), Math.min(1, u + 0.008)]);
        rStart = null;
      }
      if (lInside && lStart === null) lStart = u;
      else if (!lInside && lStart !== null) {
        openLeft.push([Math.max(0, lStart - 0.008), Math.min(1, u + 0.008)]);
        lStart = null;
      }

      if (nearUpper) {
        const minX = Math.min(rx, lx);
        const maxX = Math.max(rx, lx);
        const uA0 = upperUFromLz(Math.min(rz, lz) - 0.025);
        const uA1 = upperUFromLz(Math.max(rz, lz) + 0.025);
        if (minX <= -hwU + 0.03 && maxX >= -hwU - 0.04) exactUpperOpenR.push([uA0, uA1]);
        if (minX <= hwU + 0.04 && maxX >= hwU - 0.03) exactUpperOpenL.push([uA0, uA1]);
      }
      if (nearLower && Math.max(rx, lx) >= lxMin && Math.min(rx, lx) <= lxMax) {
        const minZ = Math.min(rz, lz);
        const maxZ = Math.max(rz, lz);
        const lA0 = lowerUFromLx(Math.min(rx, lx) - 0.025);
        const lA1 = lowerUFromLx(Math.max(rx, lx) + 0.025);
        if (minZ <= hwL + 0.04 && maxZ >= hwL - 0.03) exactLowerOpenPos.push([lA0, lA1]);
        if (minZ <= -hwL + 0.03 && maxZ >= -hwL - 0.04) exactLowerOpenNeg.push([lA0, lA1]);
      }
    }
    if (rStart !== null) openRight.push([Math.max(0, rStart - 0.008), 1]);
    if (lStart !== null) openLeft.push([Math.max(0, lStart - 0.008), 1]);
    return { openRight, openLeft };
  };

  const loopWidth = atGrade ? 0.36 : 0.34;
  const builtLoops = loops.map((loopPts) => {
    const F = buildDeckFrames(loopPts, 0.035, 0.11);
    const gore = analyzeRampGore(F, loopWidth, loopWidth);
    return { F, gore };
  });
  const builtSlips = slipConnectors.map((slipPts) => {
    const F = buildDeckFrames(slipPts, 0.02, 0.06);
    const gore = analyzeRampGore(F, 0.56, 0.38);
    return { F, gore };
  });

  // 2. Lower cross road (at grade, flush with surface streets, with exact open curb gaps at loop merges)
  gGround.ribbon(lowerDeck, lowerWidth, C.asphalt, 0);
  emitSegmentedCurb(
    gSolid,
    lowerDeck,
    lowerWidth * 0.5 - 0.03,
    0.03,
    -0.005,
    0.055,
    C.barrier,
    C.barrierCap,
    exactLowerOpenPos
  );
  emitSegmentedCurb(
    gSolid,
    lowerDeck,
    -(lowerWidth * 0.5 - 0.03),
    0.03,
    -0.005,
    0.055,
    C.barrier,
    C.barrierCap,
    exactLowerOpenNeg
  );
  const FL = buildDeckFrames(lowerDeck);
  if (FL.length >= 2) {
    if (paths.isDdi && paths.ddiCrossovers && paths.ddiCrossovers.length >= 2) {
      // Diverging Diamond Interchange (DDI): braided X-crossover lane dividers & bright concrete splitter medians
      const modConcrete = rgb('#cfd5db');
      const modConcreteCap = rgb('#e2e8f0');
      const modSteel = rgb('#828d98');
      const modAmber = rgb('#facc15');
      const [lStartLx] = toLocal(lowerDeck[0][0], lowerDeck[0][2]);
      const [lEndLx] = toLocal(lowerDeck[lowerDeck.length - 1][0], lowerDeck[lowerDeck.length - 1][2]);
      const lxLo = Math.min(lStartLx, lEndLx);
      const lxHi = Math.max(lStartLx, lEndLx);
      const xCross = paths.ddiCrossX ?? Math.max(0.58, Math.min(1.06, Math.min(Math.abs(lxLo), Math.abs(lxHi)) * 0.62));
      const crossHalf = paths.ddiCrossHalf ?? 0.26;
      const crossClip = crossHalf * 0.7;
      // Opposing-direction yellow/white lane guides along each braid spline (staggered lifts -> zero coplanar overlap)
      for (let bi = 0; bi < 2; bi++) {
        const FB = buildDeckFrames(paths.ddiCrossovers[bi]);
        if (FB.length < 2) continue;
        const innerLift = bi === 0 ? 0.0042 : 0.0062;
        const outerLift = bi === 0 ? 0.0046 : 0.0066;
        emitPaintDashes(gGround, FB, 0, 0.013, C.white, 0.11, 0.11, 0, innerLift);
        for (let i = 0; i < FB.length - 1; i++) {
          const [mx] = toLocal((FB[i].x + FB[i + 1].x) * 0.5, (FB[i].z + FB[i + 1].z) * 0.5);
          if (Math.abs(Math.abs(mx) - xCross) < crossClip) continue;
          gGround.quad(
            fp(FB[i], -0.115, outerLift),
            fp(FB[i], -0.102, outerLift),
            fp(FB[i + 1], -0.102, outerLift),
            fp(FB[i + 1], -0.115, outerLift),
            C.yellow
          );
          gGround.quad(
            fp(FB[i], 0.102, outerLift),
            fp(FB[i], 0.115, outerLift),
            fp(FB[i + 1], 0.115, outerLift),
            fp(FB[i + 1], 0.102, outerLift),
            C.white
          );
        }
      }
      // Bright concrete central braid island & approach splitter islands (strictly clear of X crossover nodes)
      const emitIsland = (x0: number, x1: number, halfW: number, noseAtStart: boolean, noseAtEnd: boolean): void => {
        if (x1 - x0 < 0.12) return;
        const [wx0, wz0] = toWorld(x0, 0);
        const [wx1, wz1] = toWorld(x1, 0);
        const iPts: V3[] = [
          [wx0, baseY + 0.002, wz0],
          [wx1, baseY + 0.002, wz1],
        ];
        emitSlopedCurb(gSolid, iPts, 0, 0.036, -0.004, halfW * 2, modConcrete, modConcreteCap);
        // Subtle brushed-steel guardrail cap down the center of the central island
        if (!noseAtStart || !noseAtEnd || x1 - x0 >= 0.45) {
          const [rx0, rz0] = toWorld(x0 + 0.06, 0);
          const [rx1, rz1] = toWorld(x1 - 0.06, 0);
          emitSlopedCurb(
            ctx.batches.metal,
            [
              [rx0, baseY + 0.038, rz0],
              [rx1, baseY + 0.038, rz1],
            ],
            0,
            0.030,
            0,
            0.020,
            modSteel,
            modConcreteCap
          );
        }
        nearOnly(gSolid, () => {
          const noses: number[] = [];
          if (noseAtStart) noses.push(x0 + 0.045);
          if (noseAtEnd) noses.push(x1 - 0.045);
          for (const nxLocal of noses) {
            const [bx, bz] = toWorld(nxLocal, 0);
            gSolid.cylinder(bx, baseY + 0.038, bz, 0.012, 0.044, modSteel, 6);
          }
        });
        const ddiPowered = t.powered !== false;
        nearOnly(ddiPowered ? ctx.batches.emissive : gSolid, () => {
          const noses: number[] = [];
          if (noseAtStart) noses.push(x0 + 0.045);
          if (noseAtEnd) noses.push(x1 - 0.045);
          for (const nxLocal of noses) {
            const [bx, bz] = toWorld(nxLocal, 0);
            if (ddiPowered) {
              ctx.batches.emissive.cylinder(bx, baseY + 0.082, bz, 0.022, 0.022, modAmber, 6, 0.022, modAmber, 2.85);
            } else {
              gSolid.cylinder(bx, baseY + 0.082, bz, 0.022, 0.022, modAmber, 6, 0.022, modAmber, 0);
            }
          }
        });
      };
      // Central braided median (between the two X crossovers)
      const cSpan = xCross - crossHalf - 0.04;
      emitIsland(-cSpan, cSpan, 0.065, true, true);
      // Approach splitter medians (outside each X crossover)
      emitIsland(lxLo + 0.06, -(xCross + crossHalf + 0.04), 0.055, false, true);
      emitIsland(xCross + crossHalf + 0.04, lxHi - 0.06, 0.055, true, false);
    } else {
      emitPaintDashes(gGround, FL, 0, 0.016, C.white, 0.1, 0.1, 0, 0.002);
      for (const sg of [-1, 1]) {
        const eo = sg * (lowerWidth * 0.5 - 0.1);
        emitPaintStrip(gGround, FL, eo - 0.007, eo + 0.007, C.white, 0.002);
      }
    }
    const capHW = paths.isDdi ? lowerWidth * 0.5 - 0.058 : lowerWidth * 0.5;
    const endCurbProf: Prof[] = [
      [-capHW, -0.005],
      [capHW, -0.005],
      [capHW, 0.03],
      [-capHW, 0.03],
    ];
    if (paths.lowerCapStart) emitProfileCap(gSolid, FL, endCurbProf, false, C.barrier);
    if (paths.lowerCapEnd) emitProfileCap(gSolid, FL, endCurbProf, true, C.barrier);
  }

  // 3. Banked loop ramps with exact asymmetric gore barrier trimming
  for (const { F, gore } of builtLoops) {
    const startLow = F.length > 0 && F[0].y < baseY + 0.12;
    const endLow = F.length > 0 && F[F.length - 1].y < baseY + 0.12;
    emitHighwayDeck(gSolid, gGround, F, {
      width: loopWidth,
      depth: 0.056,
      barrierH: 0.052,
      asphalt: C.asphaltRamp,
      median: false,
      paint: 'edges',
      capStart: false,
      capEnd: false,
      openRight: gore.openRight,
      openLeft: gore.openLeft,
      taperStartBarrier: startLow ? 0.22 : undefined,
      taperEndBarrier: endLow ? 0.22 : undefined,
    });
    let acc = 0;
    let next = 0.34;
    for (let i = 1; i < F.length - 1; i++) {
      acc += Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z);
      if (acc < next) continue;
      next += 0.44;
      const f = F[i];
      if (minDistToPolyline2D(f.x, f.z, lowerDeck) < lowerWidth * 0.5 + 0.14) continue;
      if (minDistToPolyline2D(f.x, f.z, upperDeck) < (atGrade ? 0.52 : 0.98)) continue;
      const gy = groundHeightAt(mesh, tiles, f.x, f.z);
      if (f.y - gy > 0.18) emitRoundPier(gSolid, f.x, gy, f.z, f.y - 0.056, 0.048);
    }
  }

  // 4. Outer perimeter slip connectors with exact asymmetric gore barrier trimming
  for (const { F, gore } of builtSlips) {
    emitHighwayDeck(gSolid, gGround, F, {
      width: 0.56,
      endWidth: 0.38,
      depth: 0.072,
      barrierH: 0.065,
      asphalt: C.asphaltRamp,
      median: false,
      paint: 'edges',
      capStart: false,
      capEnd: false,
      openRight: gore.openRight,
      openLeft: gore.openLeft,
    });
    const mid = F[Math.floor(F.length * 0.36)];
    if (
      mid &&
      minDistToPolyline2D(mid.x, mid.z, lowerDeck) > lowerWidth * 0.5 + 0.14 &&
      minDistToPolyline2D(mid.x, mid.z, upperDeck) > 1.0
    ) {
      emitRoundPier(gSolid, mid.x, groundHeightAt(mesh, tiles, mid.x, mid.z), mid.z, mid.y - 0.072, 0.068);
    }
  }

  // 5. Upper 2-wide flyover deck with exact gore barrier openings
  const uA = upperDeck[0];
  const uB = upperDeck[upperDeck.length - 1];
  const stepX = Math.sign(uB[0] - uA[0]) * 0.25;
  const stepZ = Math.sign(uB[2] - uA[2]) * 0.25;
  const latX = upperAxis === 'NS' ? 0.45 : 0;
  const latZ = upperAxis === 'NS' ? 0 : 0.45;
  const endContinues = (ep: V3, sx: number, sz: number): boolean => {
    for (const ls of [-1, 1]) {
      const nt = tiles[Math.floor(ep[2] + sz + latZ * ls)]?.[Math.floor(ep[0] + sx + latX * ls)];
      if (continuesFullDeck(nt) && nt?.structure !== 'highway_interchange') return true;
    }
    return false;
  };
  const FU = buildDeckFrames(upperDeck);
  if (atGrade) {
    const lowStart = uA[1] - baseY < 0.05;
    const lowEnd = uB[1] - baseY < 0.05;
    emitHighwayDeck(gSolid, gGround, FU, {
      ...HWY2,
      width: 0.94,
      capStart: !lowStart,
      capEnd: !lowEnd,
      openRight: exactUpperOpenR,
      openLeft: exactUpperOpenL,
      taperStartBarrier: lowStart ? 0.14 : undefined,
      taperEndBarrier: lowEnd ? 0.14 : undefined,
    });
  } else {
    emitHighwayDeck(gSolid, gGround, FU, {
      ...HWY2,
      capStart: !endContinues(uA, -stepX, -stepZ),
      capEnd: !endContinues(uB, stepX, stepZ),
      openRight: exactUpperOpenR,
      openLeft: exactUpperOpenL,
    });
  }

  // Flyover bents clear of lowerDeck, loops, and slipConnectors
  const fU = FU[Math.floor(FU.length / 2)];
  const deckYAt = (wx: number, wz: number): number => {
    let best = upperDeck[0];
    for (const p of upperDeck) if (Math.hypot(p[0] - wx, p[2] - wz) < Math.hypot(best[0] - wx, best[2] - wz)) best = p;
    return best[1];
  };
  const upperSpanLen = Math.abs(uEndLz - uStartLz);
  const bentOffsets = atGrade ? [-0.62, 0.62] : upperSpanLen >= 4 ? [-1.35, -0.64, 0.64, 1.35] : [-0.95, 0.95];
  for (const off of bentOffsets) {
    const [bx, bz] = toWorld(0, off);
    if (minDistToPolyline2D(bx, bz, lowerDeck) < lowerWidth * 0.5 + 0.14) continue;
    if (atGrade) emitBent(ctx, bx, bz, fU.nx, fU.nz, deckYAt(bx, bz) - HWY2.depth, [-0.26, 0.26], 0.8);
    else emitBent(ctx, bx, bz, fU.nx, fU.nz, upperY - HWY2.depth, [-0.48, 0.48], 1.6);
  }
  for (const off of atGrade ? [-0.62, 0.62] : upperSpanLen >= 4 ? [-0.82, 0.82] : [-0.95, 0.95]) {
    const [lx, lz] = toWorld(0, off);
    emitMedianLamp(ctx, lx, (atGrade ? deckYAt(lx, lz) : upperY) + 0.07, lz, fU.nx, fU.nz, t.powered !== false);
  }
}
