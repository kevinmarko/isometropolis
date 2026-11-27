/**
 * Elevated Highways (2-wide with partnerOffset & 2x2 swept corners),
 * El-Rail brick arcade viaducts, Highway Ramps, and 4x4/3x3 Interchanges.
 *
 * Decks are extruded from a single closed cross-section (soffit, fascia, jersey barriers,
 * asphalt) along mitred "deck frames", so consecutive tiles share identical edge profiles
 * and join without seams. Loop ramps may bank (inner edge lower) via per-frame `bank`.
 */
import { CardinalDir8, Tile } from '../../types.ts';
import { isMultiTilePrimary, overpassAxis } from '../../sim/constants.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { RAIL_HEAD_Y, RAIL_WIRE_H, railEdgeFactor } from './railGeom.ts';
import { emitCatenaryPortal, emitDoubleTrackAlong } from './railTrack.ts';
import { HIGHWAY_DECK_H, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { emitConifer } from '../vegetation3d.ts';
import {
  OVERPASS_RAMP,
  computeRoadTileTopology,
  getCloverleafPaths,
  getRampHeightAt,
  getRoadDeckHeightAt,
  isSpannedOverpass,
  overpassLiftAt,
  surfaceRoadYAt,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';
import { elRailRampFraction } from '../../sim/elRailRamps.ts';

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
  coolLamp: rgb('#e0f2fe'),
  warmLamp: rgb('#fde68a'),
  // El-rail brick arcade viaduct (ref4)
  brick: rgb('#9a5638'),
  brickDark: rgb('#7c4129'),
  brickRing: rgb('#b8724c'),
  archSoffit: rgb('#5a3424'),
  stoneLight: rgb('#d3c7ae'),
  stoneMid: rgb('#b3a68b'),
  ballast: rgb('#6b6660'),
  ballastTop: rgb('#7a756e'),
  tieWood: rgb('#5c3a21'),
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
 */
export function buildDeckFrames(pts: V3[], bankK = 0, maxBank = 0.12): DeckFrame[] {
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
  return {
    x: a.x + (b.x - a.x) * u,
    y: a.y + (b.y - a.y) * u,
    z: a.z + (b.z - a.z) * u,
    nx: a.nx + (b.nx - a.nx) * u,
    nz: a.nz + (b.nz - a.nz) * u,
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
}

const BARRIER_TW = 0.024;

/**
 * Concrete box-girder deck with jersey barriers on both edges. Solid parts go to `solid`,
 * the running surface + lane paint to `ground`.
 */
export function emitHighwayDeck(gSolid: GeoBatch, gGround: GeoBatch, F: DeckFrame[], s: DeckStyle): void {
  if (F.length < 2) return;
  const hw = s.width * 0.5;
  const D = s.depth;
  const H = s.barrierH;
  const tw = BARRIER_TW;
  const prof: Prof[] = [
    [-hw, -D],
    [hw, -D],
    [hw, 0],
    [hw, H],
    [hw - tw, H],
    [hw - 0.035, H * 0.32],
    [hw - 0.055, 0],
    [-hw + 0.055, 0],
    [-hw + 0.035, H * 0.32],
    [-hw + tw, H],
    [-hw, H],
    [-hw, 0],
  ];
  emitProfile(gSolid, F, prof, [
    C.soffit, // bottom
    C.fascia, // right fascia
    C.barrier, // right barrier outer
    C.barrierCap, // right barrier top
    C.barrier, // right barrier inner upper
    C.barrierShade, // right barrier inner toe
    null, // running surface (ground batch)
    C.barrierShade,
    C.barrier,
    C.barrierCap,
    C.barrier,
    C.fascia,
  ]);
  emitProfileEdge(gGround, F, [hw - 0.055, 0], [-hw + 0.055, 0], s.asphalt);

  if (s.median) {
    const med: Prof[] = [
      [0.05, 0],
      [0.03, H * 0.3],
      [0.014, H * 0.95],
      [-0.014, H * 0.95],
      [-0.03, H * 0.3],
      [-0.05, 0],
    ];
    emitProfile(gSolid, F, med, [C.barrierShade, C.barrier, C.barrierCap, C.barrier, C.barrierShade], false);
  }

  const ph = s.dashPhase ?? 0;
  if (s.paint === 'hwy2') {
    for (const sg of [-1, 1]) {
      emitPaintStrip(gGround, F, sg > 0 ? 0.075 : -0.091, sg > 0 ? 0.091 : -0.075, C.yellow);
      const eo = sg * (hw - 0.095);
      emitPaintStrip(gGround, F, eo - 0.008, eo + 0.008, C.white);
      emitPaintDashes(gGround, F, sg * (hw * 0.5 + 0.02), 0.016, C.white, 0.1, 0.1, ph);
    }
  } else if (s.paint === 'single') {
    for (const sg of [-1, 1]) {
      const eo = sg * (hw - 0.09);
      emitPaintStrip(gGround, F, eo - 0.008, eo + 0.008, C.white);
    }
    emitPaintDashes(gGround, F, 0, 0.016, C.white, 0.1, 0.1, ph);
  } else if (s.paint === 'edges') {
    for (const sg of [-1, 1]) {
      const eo = sg * (hw - 0.075);
      emitPaintStrip(gGround, F, eo - 0.007, eo + 0.007, C.white);
    }
  }

  const capBox: Prof[] = [
    [-hw, -D],
    [hw, -D],
    [hw, 0],
    [-hw, 0],
  ];
  const capR: Prof[] = [
    [hw, 0],
    [hw, H],
    [hw - tw, H],
    [hw - 0.055, 0],
  ];
  const capL: Prof[] = [
    [-hw + 0.055, 0],
    [-hw + tw, H],
    [-hw, H],
    [-hw, 0],
  ];
  for (const atEnd of [false, true]) {
    if (atEnd ? !s.capEnd : !s.capStart) continue;
    emitProfileCap(gSolid, F, capBox, atEnd, C.fascia);
    emitProfileCap(gSolid, F, capR, atEnd, C.barrier);
    emitProfileCap(gSolid, F, capL, atEnd, C.barrier);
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

/** Twin-arm median lamp (both carriageways). */
function emitMedianLamp(ctx: ChunkBuildContext, x: number, y: number, z: number, lx: number, lz: number): void {
  const gM = ctx.batches.metal;
  gM.cylinder(x, y, z, 0.013, 0.28, C.pole, 6);
  gM.box(x, y + 0.27, z, Math.abs(lx) * 0.34 + 0.018, 0.012, Math.abs(lz) * 0.34 + 0.018, C.pole);
  for (const s of [-1, 1]) {
    ctx.batches.emissive.box(x + lx * 0.16 * s, y + 0.256, z + lz * 0.16 * s, 0.05, 0.014, 0.05, C.coolLamp, { e: 1.0 });
  }
}

function isElevHwy(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp && t.structure !== 'highway_interchange');
}

function isElevHwyOrBridge(t: Tile | undefined): boolean {
  if (!t) return false;
  if (isElevHwy(t)) return true;
  return t.structure === 'bridge' && (t.bridgeKind === 'suspension' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated');
}

/** Tiles a highway deck runs straight into (no end cap needed). */
function continuesDeck(t: Tile | undefined): boolean {
  if (!t) return false;
  return Boolean(
    t.elevatedDeck?.kind === 'highway' ||
      t.structure === 'highway_interchange' ||
      t.structure === 'highway_ramp' ||
      t.structure === 'bridge' ||
      t.tunnelTube?.isPortal
  );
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
  g.cylinder(x, y0, z, radius, h, C.pier, 10, radius * 0.94);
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
  g.box(x, deckBot - capH, z, 0.17, capH, capLen, C.pierCap, { rotY });
}

const HWY2: Omit<DeckStyle, 'capStart' | 'capEnd'> = {
  width: 1.88,
  depth: 0.1,
  barrierH: 0.075,
  asphalt: C.asphalt,
  median: true,
  paint: 'hwy2',
};

/** Deck top for an elevated highway tile (matches getRoadDeckHeightAt used by traffic). */
function hwyTileDeckY(ctx: ChunkBuildContext, tx: number, ty: number): number {
  const t = ctx.tiles[ty]?.[tx];
  if (!t) return HIGHWAY_DECK_H;
  let y = getRoadDeckHeightAt(ctx.mesh, ctx.tiles, tx + 0.5, ty + 0.5, 'highway');
  const p = t.elevatedDeck?.partnerOffset;
  if (p && (p.x !== 0 || p.y !== 0) && isElevHwy(ctx.tiles[ty + p.y]?.[tx + p.x])) {
    y = Math.max(y, getRoadDeckHeightAt(ctx.mesh, ctx.tiles, tx + p.x + 0.5, ty + p.y + 0.5, 'highway'));
  }
  return y;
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
      const a = th0 + dTh * (i / segs);
      pts.push([pivX + Math.cos(a), deckY, pivZ + Math.sin(a)]);
    }
    const F = buildDeckFrames(pts);
    emitHighwayDeck(gSolid, gGround, F, { ...HWY2, capStart: false, capEnd: false });
    for (const fi of [4, 12]) {
      const f = F[fi];
      emitBent(ctx, f.x, f.z, f.nx, f.nz, deckY - HWY2.depth, [-0.48, 0.48], 1.62);
    }
    const mid = F[8];
    emitMedianLamp(ctx, mid.x, deckY + 0.07, mid.z, mid.nx, mid.nz);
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
    const prevT = tiles[ty - sz]?.[tx - sx];
    const nextT = tiles[ty + sz]?.[tx + sx];
    // Smooth the deck height across tile edges when elevation changes between tiles
    const yPrev = isElevHwy(prevT) ? (deckY + hwyTileDeckY(ctx, tx - sx, ty - sz)) * 0.5 : deckY;
    const yNext = isElevHwy(nextT) ? (deckY + hwyTileDeckY(ctx, tx + sx, ty + sz)) * 0.5 : deckY;
    const ax = isNS ? tx + 1.0 : tx;
    const az = isNS ? ty : ty + 1.0;
    const pts: V3[] = [
      [ax, yPrev, az],
      [ax + sx * 0.5, deckY, az + sz * 0.5],
      [ax + sx, yNext, az + sz],
    ];
    const F = buildDeckFrames(pts);
    emitHighwayDeck(gSolid, gGround, F, {
      ...HWY2,
      capStart: !continuesDeck(prevT),
      capEnd: !continuesDeck(nextT),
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
      emitMedianLamp(ctx, seamX, deckY + 0.07, seamZ, isNS ? 1 : 0, isNS ? 0 : 1);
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
  const F = buildDeckFrames(pts);
  emitHighwayDeck(gSolid, gGround, F, {
    width: 0.9,
    depth: 0.09,
    barrierH: 0.07,
    asphalt: C.asphalt,
    median: false,
    paint: 'single',
    capStart: !continuesDeck(prevT),
    capEnd: !continuesDeck(nextT),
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

/**
 * Brick arcade railway viaduct (ref4): three round arches per tile on slender brick piers
 * (one wide segmental arch where a street passes beneath), a stone cornice, brick parapets,
 * and a ballasted double-rail track on top.
 */
export function emitElRailViaductTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const hasN = isElRailNeighbor(tiles[ty - 1]?.[tx]);
  const hasS = isElRailNeighbor(tiles[ty + 1]?.[tx]);
  const hasE = isElRailNeighbor(tiles[ty]?.[tx + 1]);
  const hasW = isElRailNeighbor(tiles[ty]?.[tx - 1]);

  let isNS = true;
  if ((hasE || hasW) && !(hasN || hasS)) isNS = false;
  else if (!(hasN || hasS) && (t.elevatedDeck?.roadDir === 2 || t.elevatedDeck?.roadDir === 6)) isNS = false;

  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const groundY = groundHeightAt(mesh, tiles, cx, cz);
  const deckY = Math.max(tileBaseY(t), groundY) + HIGHWAY_DECK_H;
  const hasPrev = isNS ? hasN : hasW;
  const hasNext = isNS ? hasS : hasE;

  // Along-axis unit d, lateral normal n (matches buildDeckFrames convention n = (-dz, dx))
  const dX = isNS ? 0 : 1;
  const dZ = isNS ? 1 : 0;
  const nX = -dZ;
  const nZ = dX;
  const ox0 = isNS ? cx : tx;
  const oz0 = isNS ? ty : cz;
  const W = (a: number, o: number, y: number): V3 => [ox0 + dX * a + nX * o, y, oz0 + dZ * a + nZ * o];
  const gyAt = (a: number): number => {
    const p = W(a, 0, 0);
    return groundHeightAt(mesh, tiles, p[0], p[2]) - 0.04;
  };

  // --- Deck slab with stone cornice + brick parapets -------------------------------------
  const D = 0.075;
  const hwD = 0.41;
  const parH = 0.075;
  const parT = 0.05;
  const F = buildDeckFrames([W(0, 0, deckY), W(0.5, 0, deckY), W(1, 0, deckY)]);
  const deckProf: Prof[] = [
    [-hwD, -D],
    [hwD, -D],
    [hwD, 0],
    [hwD, parH],
    [hwD - parT, parH],
    [hwD - parT, 0],
    [-hwD + parT, 0],
    [-hwD + parT, parH],
    [-hwD, parH],
    [-hwD, 0],
  ];
  emitProfile(gSolid, F, deckProf, [
    C.stoneMid,
    C.stoneLight,
    C.brick,
    C.stoneLight,
    C.brickDark,
    null,
    C.brickDark,
    C.stoneLight,
    C.brick,
    C.stoneLight,
  ]);
  emitProfileEdge(gGround, F, [hwD - parT, 0], [-hwD + parT, 0], C.ballast);
  for (const atEnd of [false, true]) {
    if (atEnd ? hasNext : hasPrev) continue;
    emitProfileCap(gSolid, F, [[-hwD, -D], [hwD, -D], [hwD, 0], [-hwD, 0]], atEnd, C.stoneMid);
    emitProfileCap(gSolid, F, [[hwD - parT, 0], [hwD, 0], [hwD, parH], [hwD - parT, parH]], atEnd, C.brick);
    emitProfileCap(gSolid, F, [[-hwD, 0], [-hwD + parT, 0], [-hwD + parT, parH], [-hwD, parH]], atEnd, C.brick);
  }

  // --- AD9 double track: ballast shoulder, two tracks (closing to one at single-track ends), catenary -----------
  emitProfile(
    gSolid,
    F,
    [
      [0.335, 0],
      [0.3, 0.03],
      [-0.3, 0.03],
      [-0.335, 0],
    ],
    [C.ballast, C.ballastTop, C.ballast],
    false
  );
  const rotY = Math.atan2(dZ, dX);
  const fPrev = railEdgeFactor(tiles, tx, ty, isNS ? 0 : 3);
  const fNext = railEdgeFactor(tiles, tx, ty, isNS ? 2 : 1);
  const trackPts = [W(0, 0, deckY + 0.004), W(0.25, 0, deckY + 0.004), W(0.5, 0, deckY + 0.004), W(0.75, 0, deckY + 0.004), W(1, 0, deckY + 0.004)];
  emitDoubleTrackAlong(ctx, trackPts, (u) => (u < 0.5 ? fPrev + (1 - fPrev) * (u / 0.5) : 1 + (fNext - 1) * ((u - 0.5) / 0.5)), true, false);
  if ((tx + ty) % 2 === 1) {
    const mp = W(0.5, 0, deckY);
    emitCatenaryPortal(gMetal, mp, dX, dZ, hwD - parT * 0.5, deckY + parH, deckY + 0.004 + RAIL_HEAD_Y + RAIL_WIRE_H);
  }

  // --- Brick arcade underneath -------------------------------------------------------------
  const deckBot = deckY - D;
  const hwW = 0.335; // arcade wall half-width (cornice overhangs it)
  const underRoad = t.structure === 'road' || t.structure === 'rail_track';
  const n = underRoad ? 1 : 3;
  const pt = n === 3 ? 0.08 : 0.12;
  const halfSpan = (1 / n - pt) * 0.5;
  const crownGap = 0.045;
  const rise = Math.max(0.06, Math.min(halfSpan, deckBot - crownGap - (groundY + (n === 3 ? 0.2 : 0.16))));
  const springY = deckBot - crownGap - rise;
  const segs = n === 3 ? 6 : 8;
  const ringW = n === 3 ? 0.028 : 0.04;

  // Piers (outer faces both sides), including half-piers at tile ends
  for (let k = 0; k <= n; k++) {
    const a0 = Math.max(0, k / n - pt / 2);
    const a1 = Math.min(1, k / n + pt / 2);
    if (a1 - a0 < 1e-4) continue;
    const g0 = gyAt(a0);
    const g1 = gyAt(a1);
    for (const s of [-1, 1]) {
      const o = s * hwW;
      orientedQuad(gSolid, W(a0, o, g0), W(a1, o, g1), W(a1, o, deckBot), W(a0, o, deckBot), C.brick, [nX * s, 0, nZ * s]);
    }
    // Stone impost blocks at the springing line
    const impA0 = Math.max(0, k / n - pt / 2 - 0.012);
    const impA1 = Math.min(1, k / n + pt / 2 + 0.012);
    const ic = W((impA0 + impA1) * 0.5, 0, springY - 0.018);
    gSolid.box(ic[0], ic[1], ic[2], impA1 - impA0, 0.026, hwW * 2 + 0.02, C.stoneLight, { rotY, noBottom: true });
  }
  // Tile-end faces when the viaduct terminates
  for (const [a, has, sg] of [
    [0, hasPrev, -1],
    [1, hasNext, 1],
  ] as const) {
    if (has) continue;
    const gy = gyAt(a);
    orientedQuad(gSolid, W(a, -hwW, gy), W(a, hwW, gy), W(a, hwW, deckBot), W(a, -hwW, deckBot), C.brickDark, [dX * sg, 0, dZ * sg]);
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
    orientedQuad(gSolid, W(aL, -hwW, gL), W(aL, hwW, gL), W(aL, hwW, springY), W(aL, -hwW, springY), C.brickDark, [dX, 0, dZ]);
    orientedQuad(gSolid, W(aR, -hwW, gR), W(aR, hwW, gR), W(aR, hwW, springY), W(aR, -hwW, springY), C.brickDark, [-dX, 0, -dZ]);
    for (let j = 0; j < segs; j++) {
      const [a0, y0] = arch[j];
      const [a1, y1] = arch[j + 1];
      // Intrados (vault soffit), facing the arch centre
      const midA = (a0 + a1) * 0.5;
      const midY = (y0 + y1) * 0.5;
      const hint: V3 = [dX * (ac - midA), springY - midY, dZ * (ac - midA)];
      orientedQuad(gSolid, W(a0, -hwW, y0), W(a1, -hwW, y1), W(a1, hwW, y1), W(a0, hwW, y0), C.archSoffit, hint);
      for (const s of [-1, 1]) {
        const o = s * hwW;
        const nh: V3 = [nX * s, 0, nZ * s];
        // Spandrel wall above the arch
        orientedQuad(gSolid, W(a0, o, y0), W(a1, o, y1), W(a1, o, deckBot), W(a0, o, deckBot), C.brick, nh);
        // Lighter voussoir ring proud of the wall face
        const [r0a, r0y] = ring[j];
        const [r1a, r1y] = ring[j + 1];
        const oo = s * (hwW + 0.006);
        orientedQuad(gSolid, W(a0, oo, y0), W(a1, oo, y1), W(r1a, oo, r1y), W(r0a, oo, r0y), C.brickRing, nh);
      }
    }
  }

  // Warm viaduct lanterns every 2 tiles (ref4_night_station.jpg)
  if ((tx + ty) % 2 === 0) {
    const side = (tx + ty) % 4 === 0 ? hwD - parT * 0.5 : -(hwD - parT * 0.5);
    const lp = W(0.5, side, deckY + parH);
    gMetal.cylinder(lp[0], lp[1], lp[2], 0.011, 0.17, C.pole, 5);
    gEmis.box(lp[0], lp[1] + 0.17, lp[2], 0.036, 0.036, 0.036, C.warmLamp, { e: 1.0 });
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
  const F = buildDeckFrames(pts);
  emitHighwayDeck(gSolid, gGround, F, {
    width: 0.56,
    depth: 0.075,
    barrierH: 0.065,
    asphalt: C.asphaltRamp,
    median: false,
    paint: 'edges',
    capStart: true,
    capEnd: !continuesDeck(highT),
  });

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

  // 1. Landscaped grass infield across full multi-tile footprint
  gGround.quad(
    [ox, baseY + 0.004, oz],
    [ox, baseY + 0.004, oz + h],
    [ox + w, baseY + 0.004, oz + h],
    [ox + w, baseY + 0.004, oz],
    C.infieldGrass
  );

  // Small trees in the eye of each loop (4x4)
  if (w >= 4 && h >= 4) {
    for (const [sx, sz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      const [wx, wz] = atGrade ? toWorld(sx * 0.99, sz * 0.91) : toWorld(sx * 1.47, sz * 0.96);
      // Lawn pad plus three pines in each loop eye
      gSolid.cylinder(wx, baseY + 0.004, wz, 0.28, 0.012, rgb('#7fb55a'), 10);
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * Math.PI * 2 + 0.5;
        emitConifer(gSolid, wx + Math.cos(a) * 0.12, baseY + 0.016, wz + Math.sin(a) * 0.12, 0.3 + 0.05 * k, rgb('#2f6b3a'));
      }
    }
  }

  // 2. Lower cross road (at grade, flush with surface streets)
  const lowerWidth = w >= 4 || atGrade ? 0.84 : 0.72;
  gGround.ribbon(lowerDeck, lowerWidth, C.asphalt, 0);
  emitSlopedCurb(gSolid, lowerDeck, lowerWidth * 0.5 - 0.03, 0.03, -0.005, 0.055, C.barrier, C.barrierCap);
  emitSlopedCurb(gSolid, lowerDeck, -(lowerWidth * 0.5 - 0.03), 0.03, -0.005, 0.055, C.barrier, C.barrierCap);
  const FL = buildDeckFrames(lowerDeck);
  emitPaintDashes(gGround, FL, 0, 0.016, C.white, 0.1, 0.1, 0, 0.002);
  for (const sg of [-1, 1]) {
    const eo = sg * (lowerWidth * 0.5 - 0.1);
    emitPaintStrip(gGround, FL, eo - 0.007, eo + 0.007, C.white, 0.002);
  }

  // 3. Banked loop ramps climbing from grade to the flyover
  const loopStyle: DeckStyle = {
    width: 0.38,
    depth: 0.06,
    barrierH: 0.055,
    asphalt: C.asphaltRamp,
    median: false,
    paint: 'edges',
    capStart: true,
    capEnd: true,
  };
  for (const loopPts of loops) {
    const F = buildDeckFrames(loopPts, 0.035, 0.11);
    emitHighwayDeck(gSolid, gGround, F, loopStyle);
    // Columns every ~0.42 along the loop where it is clear of the ground
    let acc = 0;
    let next = 0.3;
    for (let i = 1; i < F.length; i++) {
      acc += Math.hypot(F[i].x - F[i - 1].x, F[i].z - F[i - 1].z);
      if (acc < next) continue;
      next += 0.42;
      const f = F[i];
      const gy = groundHeightAt(mesh, tiles, f.x, f.z);
      if (f.y - gy > 0.2) emitRoundPier(gSolid, f.x, gy, f.z, f.y - loopStyle.depth, 0.05);
    }
  }

  // 4. Outer perimeter slip connectors aligning flush with adjacent highway_ramp tiles
  for (const slipPts of slipConnectors) {
    const F = buildDeckFrames(slipPts, 0.02, 0.06);
    emitHighwayDeck(gSolid, gGround, F, {
      width: 0.56,
      depth: 0.075,
      barrierH: 0.065,
      asphalt: C.asphaltRamp,
      median: false,
      paint: 'edges',
      capStart: false,
      capEnd: true,
    });
    const mid = F[Math.floor(F.length * 0.45)];
    emitRoundPier(gSolid, mid.x, groundHeightAt(mesh, tiles, mid.x, mid.z), mid.z, mid.y - 0.075, 0.07);
  }

  // 5. Upper 2-wide flyover deck
  const uA = upperDeck[0];
  const uB = upperDeck[upperDeck.length - 1];
  const nA = tiles[Math.floor(uA[2] - (uB[2] - uA[2]) * 0.05)]?.[Math.floor(uA[0] - (uB[0] - uA[0]) * 0.05)];
  const nB = tiles[Math.floor(uB[2] + (uB[2] - uA[2]) * 0.05)]?.[Math.floor(uB[0] + (uB[0] - uA[0]) * 0.05)];
  const FU = buildDeckFrames(upperDeck);
  if (atGrade) {
    // One carriageway, like the expressways it joins; an end that has come down to grade needs no cap
    const lowEnd = (p: V3): boolean => p[1] - baseY < 0.05;
    emitHighwayDeck(gSolid, gGround, FU, { ...HWY2, width: 0.94, capStart: !lowEnd(uA), capEnd: !lowEnd(uB) });
  } else {
    emitHighwayDeck(gSolid, gGround, FU, {
      ...HWY2,
      capStart: !continuesDeck(nA) || nA?.structure === 'highway_interchange',
      capEnd: !continuesDeck(nB) || nB?.structure === 'highway_interchange',
    });
  }

  // Flyover bents clear of the lower cross road, lamps over the crossing approaches. Over ground expressways the
  // deck is only up near the middle, so one bent each side of the lower road, at the deck's height there.
  const fU = FU[Math.floor(FU.length / 2)];
  const deckYAt = (wx: number, wz: number): number => {
    let best = upperDeck[0];
    for (const p of upperDeck) if (Math.hypot(p[0] - wx, p[2] - wz) < Math.hypot(best[0] - wx, best[2] - wz)) best = p;
    return best[1];
  };
  const bentOffsets = atGrade ? [-0.62, 0.62] : w >= 4 ? [-1.6, -0.82, 0.82, 1.6] : [-1.1, 1.1];
  for (const off of bentOffsets) {
    const [bx, bz] = toWorld(0, off);
    if (atGrade) emitBent(ctx, bx, bz, fU.nx, fU.nz, deckYAt(bx, bz) - HWY2.depth, [-0.26, 0.26], 0.8);
    else emitBent(ctx, bx, bz, fU.nx, fU.nz, upperY - HWY2.depth, [-0.48, 0.48], 1.6);
  }
  for (const off of atGrade ? [-0.62, 0.62] : w >= 4 ? [-0.82, 0.82] : [-1.1, 1.1]) {
    const [lx, lz] = toWorld(0, off);
    emitMedianLamp(ctx, lx, (atGrade ? deckYAt(lx, lz) : upperY) + 0.07, lz, fU.nx, fU.nz);
  }
}

/**
 * Expressway overpass: the highway's deck stays level over the street or rail crossing this tile and eases back to
 * grade across each approach tile (overpassLiftAt), on a bent each side of the cross road. Only for tiles
 * isSpannedOverpass accepts; the cross road under it is drawn by emitOverpassUnderpass / the rail track kit.
 */
export function emitOverpassDeck(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const axis = overpassAxis(t);
  if (!axis) return;
  const ns = axis === 'NS';
  // How far the deck reaches past this tile on side s: nothing towards another overpass (it draws its own tile),
  // the middle of a one-tile gap before the next span, or the whole ramp
  const reach = (s: -1 | 1): number => {
    const nx = tx + (ns ? 0 : s);
    const ny = ty + (ns ? s : 0);
    if (overpassAxis(tiles[ny]?.[nx]) === axis) return 0;
    const fx = nx + (ns ? 0 : s);
    const fy = ny + (ns ? s : 0);
    return overpassAxis(tiles[fy]?.[fx]) === axis && isSpannedOverpass(tiles, fx, fy) ? 0.5 : OVERPASS_RAMP;
  };
  const a = -reach(-1);
  const b = 1 + reach(1);
  const pts: V3[] = [];
  const steps = Math.max(2, Math.round((b - a) / 0.08));
  for (let i = 0; i <= steps; i++) {
    const u = a + ((b - a) * i) / steps;
    // Sample a hair inside the span so the ends read the approach tile, not the tile beyond
    const su = Math.min(b - 1e-4, Math.max(a + 1e-4, u));
    const wx = ns ? tx + 0.5 : tx + su;
    const wz = ns ? ty + su : ty + 0.5;
    pts.push([wx, surfaceRoadYAt(mesh, tiles, wx, wz) + overpassLiftAt(tiles, wx, wz) + 0.004, wz]);
  }
  const F = buildDeckFrames(pts);
  emitHighwayDeck(ctx.batches.solid, ctx.batches.ground, F, {
    ...HWY2,
    width: 0.94,
    depth: 0.07,
    capStart: false,
    capEnd: false,
  });
  // A bent at each edge of the tile, clear of the cross road
  const f = F[Math.floor(F.length / 2)];
  for (const u of [0.02, 0.98]) {
    const wx = ns ? tx + 0.5 : tx + u;
    const wz = ns ? ty + u : ty + 0.5;
    const deckBot = surfaceRoadYAt(mesh, tiles, wx, wz) + overpassLiftAt(tiles, wx, wz) - 0.07;
    emitBent(ctx, wx, wz, f.nx, f.nz, deckBot, [-0.3, 0.3], 0.9, 0.06);
  }
}
