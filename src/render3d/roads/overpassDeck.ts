/**
 * Expressway overpass deck and rail-over-road overpass deck: the raised span an expressway or rail takes over a
 * crossing street or rail. The path, ramps and lift come from overpassGeometry.ts so decks, cars, trains and chunk
 * signatures agree.
 */
import { type BridgeKind, type Tile, getRailCurveGeom } from '../../types.ts';
import { getEffectiveRoadStyle } from '../../sim/constants.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { groundHeightAt } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import { HIGHWAY_DECK_ASPHALT, buildDeckFrames, emitHighwayDeck, emitSlopedBoxSoffit, shadeUnderDeck, type DeckStyle } from './elevated.ts';
import { type Arm, overpassDeckPoints, overpassSpanAt, railOverpassSpanAt, railSpanLift } from './overpassGeometry.ts';
import {
  RAIL_HEAD_Y,
  RAIL_TRACK_OFFSET,
  RAIL_WIRE_H,
  bezierEndCurvatures,
  railCurveEdgeFactors,
  railDiagEdgeFactor,
  railEdgeFactor,
} from './railGeom.ts';
import { emitCatenaryPortal, emitDoubleTrackAlong } from './railTrack.ts';
import { roadWidthSpec, surfaceRoadYAt } from './splines.ts';

const PIER = rgb('#aaa499');
const PIER_CAP = rgb('#bdb6aa');
const FOOTING = rgb('#8e8a82');
const DECK_DEPTH = 0.07;

function emitDeckCurb(
  g: GeoBatch,
  pts: V3[],
  offset: number,
  hTop: number,
  hBot: number,
  thick: number,
  sideCol: RGB,
  topCol: RGB = shade(sideCol, 1.08)
): void {
  if (pts.length < 2) return;
  const hw = thick * 0.5;
  const outerHi: V3[] = [];
  const innerHi: V3[] = [];
  const outerLo: V3[] = [];
  const innerLo: V3[] = [];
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
    const oOff = offset + hw;
    const iOff = offset - hw;
    outerHi.push([p[0] + nx * oOff, p[1] + hTop, p[2] + nz * oOff]);
    innerHi.push([p[0] + nx * iOff, p[1] + hTop, p[2] + nz * iOff]);
    outerLo.push([p[0] + nx * oOff, p[1] + hBot, p[2] + nz * oOff]);
    innerLo.push([p[0] + nx * iOff, p[1] + hBot, p[2] + nz * iOff]);
  }
  const darkSide = shade(sideCol, 0.88);
  for (let i = 0; i < pts.length - 1; i++) {
    g.quad(innerHi[i], outerHi[i], outerHi[i + 1], innerHi[i + 1], topCol);
    g.quad(outerLo[i], outerLo[i + 1], outerHi[i + 1], outerHi[i], sideCol);
    g.quad(innerLo[i + 1], innerLo[i], innerHi[i], innerHi[i + 1], darkSide);
  }
  g.quad(outerLo[0], outerHi[0], innerHi[0], innerLo[0], darkSide);
  const last = pts.length - 1;
  g.quad(innerLo[last], innerHi[last], outerHi[last], outerLo[last], darkSide);
}

function getHighwayOverpassDeckBase(): Omit<DeckStyle, 'capStart' | 'capEnd'> {
  return {
    width: 0.94,
    depth: DECK_DEPTH,
    barrierH: 0.075,
    asphalt: HIGHWAY_DECK_ASPHALT,
    median: true,
    paint: 'hwy2',
  };
}

function emitBent(
  ctx: ChunkBuildContext,
  x: number,
  z: number,
  nx: number,
  nz: number,
  deckBot: number,
  offsets: readonly number[] = [-0.41, 0.41]
): void {
  const { tiles, mesh } = ctx;
  const g: GeoBatch = ctx.batches.solid;
  const capH = 0.06;
  for (const o of offsets) {
    const px = x + nx * o;
    const pz = z + nz * o;
    const y0 = groundHeightAt(mesh, tiles, px, pz) - 0.05;
    const h = deckBot - capH + 0.01 - y0;
    if (h > 0.04) {
      const from = g.vertexCount;
      g.cylinder(px, y0, pz, 0.06, h, PIER, 10, 0.06 * 0.94);
      shadeUnderDeck(g, from, y0, y0 + h, 0.42, true);
      g.cylinder(px, y0, pz, 0.06 * 1.45, 0.07, FOOTING, 8);
    }
  }
  const capFrom = g.vertexCount;
  g.box(x, deckBot - capH, z, 0.17, capH, 0.96, PIER_CAP, { rotY: Math.atan2(-nx, nz) });
  shadeUnderDeck(g, capFrom, deckBot - capH, deckBot, 0.26, false);
}

/**
 * Draws the deck of overpass tile (tx, ty) and a bent each side of the street under it. The deck ends capped where it
 * lands inside its own tile (nothing to ramp down onto) and runs on, uncapped, where it meets an approach tile or
 * another overpass.
 */
export function emitOverpassDeck(ctx: ChunkBuildContext, tx: number, ty: number, _t: Tile): void {
  const { tiles, mesh } = ctx;
  const span = overpassSpanAt(tiles, tx, ty);
  const lifted = overpassDeckPoints(tiles, tx, ty);
  if (!span || !lifted) return;
  const pts: V3[] = lifted.map(([x, lift, z]) => [x, surfaceRoadYAt(mesh, tiles, x, z) + lift + 0.004, z]);
  const F = buildDeckFrames(pts);
  if (F.length < 2) return;
  emitHighwayDeck(ctx.batches.solid, ctx.batches.ground, F, {
    ...getHighwayOverpassDeckBase(),
    capStart: span.sideA === 'end',
    capEnd: span.sideB === 'end',
  });
  // A bent each side of the crossing: placed near the outer edges of the tile so wide avenue cross-streets stay clear;
  // diagonal spans use a hammerhead mono-pier near the corner so columns stay clear of orthogonal ±0.37 rail ballast.
  const total = span.cum[span.cum.length - 1];
  const isDiagSpan =
    Math.abs(span.armA.dx) + Math.abs(span.armA.dy) === 2 &&
    Math.abs(span.armB.dx) + Math.abs(span.armB.dy) === 2;
  const fracs = isDiagSpan ? [0.04, 0.96] : [0.06, 0.94];
  for (const frac of fracs) {
    const d = total * frac;
    let k = 1;
    while (k < span.cum.length - 1 && span.cum[k] < d) k++;
    const u = (d - span.cum[k - 1]) / Math.max(1e-6, span.cum[k] - span.cum[k - 1]);
    const wx = span.path[k - 1][0] + (span.path[k][0] - span.path[k - 1][0]) * u;
    const wz = span.path[k - 1][1] + (span.path[k][1] - span.path[k - 1][1]) * u;
    // Frame normal from the path direction here
    const dx = span.path[k][0] - span.path[k - 1][0];
    const dz = span.path[k][1] - span.path[k - 1][1];
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    // Deck height here, found from the deck points themselves
    let best = pts[0];
    for (const p of pts) if (Math.hypot(p[0] - wx, p[2] - wz) < Math.hypot(best[0] - wx, best[2] - wz)) best = p;
    const isDiagBent = Math.abs(nx) > 0.25 && Math.abs(nz) > 0.25;
    emitBent(ctx, wx, wz, nx, nz, best[1] - DECK_DEPTH, isDiagBent ? [0] : [-0.41, 0.41]);
  }
}

const RAIL_OV_C = {
  steelLight: rgb('#a8b3bf'),
  steelMid: rgb('#8e9aa8'),
  steelDark: rgb('#7a8694'),
  stoneLight: rgb('#c9bfa9'),
  stoneMid: rgb('#a39985'),
  stoneDark: rgb('#787061'),
  woodDeck: rgb('#8b5a2b'),
  woodBent: rgb('#693f1c'),
  woodRail: rgb('#9c6836'),
  girder: rgb('#7f8895'),
  ggRed: rgb('#c93d26'),
  ggEdge: rgb('#e0674c'),
  ggTower: rgb('#c0362c'),
  ggCable: rgb('#a8321f'),
  beaconRed: rgb('#ef4444'),
};

function emitStrut3D(g: GeoBatch, a: V3, b: V3, radius: number, col: RGB): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;
  let px = -uz;
  let py = 0;
  let pz = ux;
  let plen = Math.hypot(px, pz);
  if (plen < 1e-4) {
    px = 1;
    py = 0;
    pz = 0;
    plen = 1;
  } else {
    px /= plen;
    pz /= plen;
  }
  const qx = uy * pz - uz * py;
  const qy = uz * px - ux * pz;
  const qz = ux * py - uy * px;
  const off = (s1: number, s2: number, p: V3): V3 => [
    p[0] + (px * s1 + qx * s2) * radius,
    p[1] + (py * s1 + qy * s2) * radius,
    p[2] + (pz * s1 + qz * s2) * radius,
  ];
  const a0 = off(1, 1, a), a1 = off(-1, 1, a), a2 = off(-1, -1, a), a3 = off(1, -1, a);
  const b0 = off(1, 1, b), b1 = off(-1, 1, b), b2 = off(-1, -1, b), b3 = off(1, -1, b);
  const dark = shade(col, 0.88);
  g.quad(a0, a1, b1, b0, col);
  g.quad(a1, a2, b2, b1, dark);
  g.quad(a2, a3, b3, b2, dark);
  g.quad(a3, a0, b0, b3, col);
}

function railArmFactor(tiles: Tile[][], tx: number, ty: number, arm: Arm): number {
  if (arm.dx !== 0 && arm.dy !== 0) return railDiagEdgeFactor(tiles, tx, ty, arm.dx, arm.dy);
  const d: 0 | 1 | 2 | 3 = arm.dy === -1 ? 0 : arm.dx === 1 ? 1 : arm.dy === 1 ? 2 : 3;
  return railEdgeFactor(tiles, tx, ty, d);
}

/**
 * Renders a grade-separated rail overpass span (double track, ballast, sleepers, bridge superstructure matching
 * `t.bridgeKind`, and street-clearing piers) above a non-highway surface road tile.
 */
export function emitRailOverpassSpan(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const span = railOverpassSpanAt(tiles, tx, ty);
  if (!span) return;

  const rcg = getRailCurveGeom(t);
  const total = span.cum[span.cum.length - 1];
  const hasEndRamp = span.sideA === 'end' || span.sideB === 'end';
  const segs = hasEndRamp ? 12 : rcg ? 12 : 4;
  const pts: V3[] = [];
  for (let i = 0; i <= segs; i++) {
    const d = (total * i) / segs;
    let k = 1;
    while (k < span.cum.length - 1 && span.cum[k] < d) k++;
    const u = (d - span.cum[k - 1]) / Math.max(1e-6, span.cum[k] - span.cum[k - 1]);
    const px = span.path[k - 1][0] + (span.path[k][0] - span.path[k - 1][0]) * u;
    const pz = span.path[k - 1][1] + (span.path[k][1] - span.path[k - 1][1]) * u;
    const sx = rcg ? px : Math.max(tx, Math.min(tx + 1 - 1e-5, px));
    const sz = rcg ? pz : Math.max(ty, Math.min(ty + 1 - 1e-5, pz));
    pts.push([px, surfaceRoadYAt(mesh, tiles, sx, sz) + railSpanLift(span, px, pz), pz]);
  }
  if (pts.length < 2) return;

  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const [f0, f1] = rcg ? railCurveEdgeFactors(tiles, tx, ty, rcg) : [railArmFactor(tiles, tx, ty, span.armA), railArmFactor(tiles, tx, ty, span.armB)];
  const hasOverheadElRail = Boolean(t.elevatedDeck);
  const kind: BridgeKind = t.bridgeKind === 'drawbridge' || t.bridgeKind === 'covered_bridge' ? 'steel_truss' : (t.bridgeKind ?? 'steel_truss');

  emitDoubleTrackAlong(
    ctx,
    pts,
    (u) => (u < 0.5 ? f0 + (1 - f0) * (u / 0.5) : 1 + (f1 - 1) * ((u - 0.5) / 0.5)),
    !hasOverheadElRail,
    true,
    undefined,
    rcg?.tIn,
    rcg?.tOut,
    rcg?.s0 ?? 0,
    rcg ? bezierEndCurvatures(rcg) : undefined
  );

  let soffitDepth = 0.068;
  const emitMidPortal = (halfSpan: number): void => {
    if (hasOverheadElRail || (tx + ty) % 2 !== 0 || pts.length < 2) return;
    const i = Math.floor(pts.length / 2);
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const p = pts[i];
    emitCatenaryPortal(gMetal, p, (b[0] - a[0]) / l, (b[2] - a[2]) / l, halfSpan, p[1], p[1] + RAIL_HEAD_Y + RAIL_WIRE_H);
  };

  if (kind === 'wooden_trestle') {
    soffitDepth = 0.055;
    emitSlopedBoxSoffit(gSolid, pts, 0.76, soffitDepth, RAIL_OV_C.woodBent, -0.004);
    emitDeckCurb(gSolid, pts, 0.36, 0.05, -0.004, 0.045, RAIL_OV_C.woodRail, RAIL_OV_C.woodDeck);
    emitDeckCurb(gSolid, pts, -0.36, 0.05, -0.004, 0.045, RAIL_OV_C.woodRail, RAIL_OV_C.woodDeck);
    // Longitudinal timber stringer beams beneath soffit
    for (const sOff of [-0.24, 0.24]) {
      emitDeckCurb(gSolid, pts, sOff, -0.04, -0.08, 0.05, RAIL_OV_C.woodBent, RAIL_OV_C.woodDeck);
    }
    emitMidPortal(0.34);
  } else if (kind === 'causeway') {
    soffitDepth = 0.075;
    emitSlopedBoxSoffit(gSolid, pts, 0.84, soffitDepth, RAIL_OV_C.stoneDark, -0.004);
    emitDeckCurb(gSolid, pts, 0.39, 0.06, -0.004, 0.07, RAIL_OV_C.stoneMid, RAIL_OV_C.stoneLight);
    emitDeckCurb(gSolid, pts, -0.39, 0.06, -0.004, 0.07, RAIL_OV_C.stoneMid, RAIL_OV_C.stoneLight);
    emitMidPortal(0.37);
  } else if (kind === 'stone_arch') {
    soffitDepth = 0.075;
    emitSlopedBoxSoffit(gSolid, pts, 0.84, soffitDepth, RAIL_OV_C.stoneMid, -0.004);
    emitDeckCurb(gSolid, pts, 0.39, 0.07, -0.004, 0.08, RAIL_OV_C.stoneMid, RAIL_OV_C.stoneLight);
    emitDeckCurb(gSolid, pts, -0.39, 0.07, -0.004, 0.08, RAIL_OV_C.stoneMid, RAIL_OV_C.stoneLight);
    // Stone spandrel arch haunches flanking the span
    const pFirst = pts[0];
    const pLast = pts[pts.length - 1];
    const l = Math.hypot(pLast[0] - pFirst[0], pLast[2] - pFirst[2]) || 1;
    const fx = (pLast[0] - pFirst[0]) / l;
    const fz = (pLast[2] - pFirst[2]) / l;
    const rx = -fz;
    const rz = fx;
    for (const endIdx of [0, pts.length - 1]) {
      const ep = pts[endIdx];
      const inward = endIdx === 0 ? 1 : -1;
      for (const side of [-0.36, 0.36]) {
        gSolid.box(
          ep[0] + fx * inward * 0.08 + rx * side,
          ep[1] - soffitDepth - 0.06,
          ep[2] + fz * inward * 0.08 + rz * side,
          0.14,
          0.06,
          0.08,
          RAIL_OV_C.stoneLight,
          { rotY: Math.atan2(fz, fx) }
        );
      }
    }
    emitMidPortal(0.37);
  } else if (kind === 'suspension') {
    soffitDepth = 0.075;
    emitSlopedBoxSoffit(gSolid, pts, 0.82, soffitDepth, RAIL_OV_C.girder, -0.004);
    emitDeckCurb(gSolid, pts, 0.37, 0.06, -0.004, 0.06, RAIL_OV_C.ggRed, RAIL_OV_C.ggEdge);
    emitDeckCurb(gSolid, pts, -0.37, 0.06, -0.004, 0.06, RAIL_OV_C.ggRed, RAIL_OV_C.ggEdge);
    const mid = pts[Math.floor(pts.length / 2)];
    const p0 = pts[0];
    const p1 = pts[pts.length - 1];
    const l = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]) || 1;
    const dx = (p1[0] - p0[0]) / l;
    const dz = (p1[2] - p0[2]) / l;
    const nx = -dz;
    const nz = dx;
    const rotY = Math.atan2(dz, dx);
    const towerH = hasOverheadElRail ? 0.16 : 0.44;
    const halfW = 0.37;
    for (const side of [-1, 1]) {
      const txP = mid[0] + nx * side * halfW;
      const tzP = mid[2] + nz * side * halfW;
      gMetal.box(txP, mid[1], tzP, 0.07, towerH, 0.07, RAIL_OV_C.ggTower, { rotY });
      const topPt: V3 = [txP, mid[1] + towerH, tzP];
      const aPt: V3 = [p0[0] + nx * side * halfW, p0[1] + 0.06, p0[2] + nz * side * halfW];
      const bPt: V3 = [p1[0] + nx * side * halfW, p1[1] + 0.06, p1[2] + nz * side * halfW];
      emitStrut3D(gMetal, aPt, topPt, 0.015, RAIL_OV_C.ggCable);
      emitStrut3D(gMetal, topPt, bPt, 0.015, RAIL_OV_C.ggCable);
      if (!hasOverheadElRail && t.powered !== false) {
        gEmis.box(txP, mid[1] + towerH + 0.02, tzP, 0.032, 0.032, 0.032, RAIL_OV_C.beaconRed, { e: AVIATION_BEACON_EMIS });
      }
    }
    if (!hasOverheadElRail) {
      gMetal.box(mid[0], mid[1] + towerH - 0.04, mid[2], 0.055, 0.045, halfW * 2, RAIL_OV_C.ggTower, { rotY });
    }
  } else {
    // 'steel_truss' (default rail-over-road overpass style)
    soffitDepth = 0.068;
    emitSlopedBoxSoffit(gSolid, pts, 0.80, soffitDepth, RAIL_OV_C.steelDark, -0.004);
    const halfTruss = 0.38;
    const trussH = hasOverheadElRail ? 0.14 : 0.34;
    const wireYOffset = RAIL_HEAD_Y + RAIL_WIRE_H;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const segDx = b[0] - a[0];
      const segDz = b[2] - a[2];
      const segL = Math.hypot(segDx, segDz) || 1;
      const snx = -segDz / segL;
      const snz = segDx / segL;
      const aL: V3 = [a[0] - snx * halfTruss, a[1] + trussH, a[2] - snz * halfTruss];
      const aR: V3 = [a[0] + snx * halfTruss, a[1] + trussH, a[2] + snz * halfTruss];
      const bL: V3 = [b[0] - snx * halfTruss, b[1] + trussH, b[2] - snz * halfTruss];
      const bR: V3 = [b[0] + snx * halfTruss, b[1] + trussH, b[2] + snz * halfTruss];
      const aBotL: V3 = [a[0] - snx * halfTruss, a[1] + 0.01, a[2] - snz * halfTruss];
      const aBotR: V3 = [a[0] + snx * halfTruss, a[1] + 0.01, a[2] + snz * halfTruss];

      emitStrut3D(gMetal, aL, bL, 0.018, RAIL_OV_C.steelLight);
      emitStrut3D(gMetal, aR, bR, 0.018, RAIL_OV_C.steelLight);
      emitStrut3D(gMetal, aBotL, aL, 0.015, RAIL_OV_C.steelMid);
      emitStrut3D(gMetal, aBotR, aR, 0.015, RAIL_OV_C.steelMid);
      emitStrut3D(gMetal, aBotL, bL, 0.012, RAIL_OV_C.steelDark);
      emitStrut3D(gMetal, aBotR, bR, 0.012, RAIL_OV_C.steelDark);

      if (!hasOverheadElRail && i % 2 === 0) {
        emitStrut3D(gMetal, aL, aR, 0.014, RAIL_OV_C.steelLight);
        emitStrut3D(gMetal, aL, bR, 0.009, RAIL_OV_C.steelMid);
        for (const tOff of [-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]) {
          emitStrut3D(
            gMetal,
            [a[0] + snx * tOff, a[1] + wireYOffset, a[2] + snz * tOff],
            [a[0] + snx * tOff, a[1] + trussH, a[2] + snz * tOff],
            0.006,
            RAIL_OV_C.steelDark
          );
        }
      }
    }
    const lastP = pts[pts.length - 1];
    const prevP = pts[Math.max(0, pts.length - 2)];
    const ldx = lastP[0] - prevP[0];
    const ldz = lastP[2] - prevP[2];
    const ll = Math.hypot(ldx, ldz) || 1;
    const lastSnx = -ldz / ll;
    const lastSnz = ldx / ll;
    emitStrut3D(
      gMetal,
      [lastP[0] - lastSnx * halfTruss, lastP[1] + 0.01, lastP[2] - lastSnz * halfTruss],
      [lastP[0] - lastSnx * halfTruss, lastP[1] + trussH, lastP[2] - lastSnz * halfTruss],
      0.015,
      RAIL_OV_C.steelMid
    );
    emitStrut3D(
      gMetal,
      [lastP[0] + lastSnx * halfTruss, lastP[1] + 0.01, lastP[2] + lastSnz * halfTruss],
      [lastP[0] + lastSnx * halfTruss, lastP[1] + trussH, lastP[2] + lastSnz * halfTruss],
      0.015,
      RAIL_OV_C.steelMid
    );
  }

  // Street-clearing piers/bents on outer borders (outside carriageways, never on shared 'span' boundaries)
  const roadStyle = getEffectiveRoadStyle(t);
  const kRoad = roadWidthSpec(roadStyle, t.level).kRoad;
  const clearLim = kRoad + 0.03;
  const roadNS = (span.crossMask & 5) !== 0;
  const roadEW = (span.crossMask & 10) !== 0;
  const bentSpecs: Array<{ frac: number; active: boolean }> = [
    { frac: 0.05, active: span.sideA !== 'span' },
    { frac: 0.95, active: span.sideB !== 'span' },
  ];
  const capH = 0.05;
  for (const { frac, active } of bentSpecs) {
    if (!active) continue;
    const d = total * frac;
    let k = 1;
    while (k < span.cum.length - 1 && span.cum[k] < d) k++;
    const u = (d - span.cum[k - 1]) / Math.max(1e-6, span.cum[k] - span.cum[k - 1]);
    const wx = span.path[k - 1][0] + (span.path[k][0] - span.path[k - 1][0]) * u;
    const wz = span.path[k - 1][1] + (span.path[k][1] - span.path[k - 1][1]) * u;
    const dx = span.path[k][0] - span.path[k - 1][0];
    const dz = span.path[k][1] - span.path[k - 1][1];
    const l = Math.hypot(dx, dz) || 1;
    const nx = -dz / l;
    const nz = dx / l;
    let best = pts[0];
    for (const p of pts) if (Math.hypot(p[0] - wx, p[2] - wz) < Math.hypot(best[0] - wx, best[2] - wz)) best = p;
    const deckBot = best[1] - soffitDepth - 0.004;
    const isDiagBent = Math.abs(nx) > 0.25 && Math.abs(nz) > 0.25;
    const colOffsets = isDiagBent ? [0] : [-0.39, 0.39];
    let emittedCol = false;
    for (const o of colOffsets) {
      const px = wx + nx * o;
      const pz = wz + nz * o;
      if ((roadNS && Math.abs(px - (tx + 0.5)) < clearLim) || (roadEW && Math.abs(pz - (ty + 0.5)) < clearLim)) {
        continue;
      }
      const y0 = groundHeightAt(mesh, tiles, px, pz) - 0.04;
      const h = deckBot - capH + 0.01 - y0;
      if (h > 0.04) {
        gSolid.cylinder(px, y0, pz, 0.052, h, PIER, 10, 0.052 * 0.94);
        gSolid.cylinder(px, y0, pz, 0.075, 0.06, FOOTING, 8);
        emittedCol = true;
      }
    }
    if (emittedCol) {
      gSolid.box(wx, deckBot - capH, wz, 0.14, capH, 0.84, PIER_CAP, { rotY: Math.atan2(-nx, nz) });
    }
  }
}
