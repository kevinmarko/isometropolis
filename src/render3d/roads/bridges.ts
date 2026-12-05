/**
 * All 6 BridgeKind archetypes (suspension, steel_truss, stone_arch, causeway,
 * wooden_trestle, drawbridge) plus rail_bridge and canal drawbridges.
 */
import { BridgeKind, CurveTileGeom, Tile, getRailCurveGeom } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';
import {
  RAIL_GAUGE_HALF,
  RAIL_HEAD_CROSSING_Y,
  RAIL_HEAD_Y,
  RAIL_TRACK_OFFSET,
  RAIL_WIRE_H,
  bezierEndCurvatures,
  railCurveEdgeFactors,
  railDiagEdgeFactor,
  railEdgeFactor,
} from './railGeom.ts';
import { emitCatenaryPortal, emitClampedBallast, emitDoubleTrackAlong } from './railTrack.ts';
import { WATER_Y, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { buildDeckFrames, emitSlopedBoxSoffit } from './elevated.ts';
import {
  type BridgeSpanInfo,
  computeRoadTileTopology,
  getBridgeDeckHeightWithInfo,
  getBridgeSpanInfo,
  getRoadDeckHeightAt,
  rawRailDiagMask,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';

const C = {
  asphalt: rgb('#3f454f'),
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  concrete: rgb('#9ca3af'),
  concreteLight: rgb('#cbd5e1'),
  concreteCap: rgb('#e2e8f0'),
  girder: rgb('#7f8895'),
  caisson: rgb('#8f96a0'),
  // Golden Gate suspension
  ggRed: rgb('#c93d26'),
  ggBright: rgb('#e25238'),
  ggTower: rgb('#c0362c'),
  ggEdge: rgb('#e0674c'),
  ggHanger: rgb('#b02f1c'),
  ggCable: rgb('#a8321f'),
  beaconRed: rgb('#ef4444'),
  // Steel truss & real-world railroad bridges (Hell Gate arch / Pratt-Warren truss)
  steelLight: rgb('#a8b3bf'),
  steelMid: rgb('#8e9aa8'),
  steelDark: rgb('#7a8694'),
  trussSteel: rgb('#525e6b'),
  trussSteelLight: rgb('#768596'),
  trussSteelDark: rgb('#3b444f'),
  graniteTower: rgb('#928e84'),
  graniteCap: rgb('#bbb5a7'),
  graniteDark: rgb('#6c6860'),
  // Stone arch / causeway / drawbridge
  stoneAbut: rgb('#bfb8a8'),
  stoneLight: rgb('#c9bfa9'),
  stoneMid: rgb('#a39985'),
  stoneDark: rgb('#787061'),
  archVault: rgb('#4e473c'),
  slateRoof: rgb('#334155'),
  warmLamp: rgb('#fde68a'),
  cableLight: rgb('#ffe3a6'),
  // Timber
  woodDeck: rgb('#8b5a2b'),
  woodBent: rgb('#693f1c'),
  woodRail: rgb('#9c6836'),
  // Rail
  ballast: rgb('#524e48'),
  tieWood: rgb('#5a381e'),
  railSteel: rgb('#dce2ea'),
  // Canal water under elevated drawbridge
  canalWater: rgb('#0e7490'),
  canalStone: rgb('#8d8980'),
  canalCoping: rgb('#d8d2c2'),
};

/** Emits a 3D strut/cable cylinder-like box between two 3D points `a` and `b`. */
function emitStrut3D(g: GeoBatch, a: V3, b: V3, radius: number, col: RGB): void {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  const ux = dx / len;
  const uy = dy / len;
  const uz = dz / len;

  // Orthonormal basis perpendicular to u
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
  // q = u x p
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

function bridgeFootingBottomY(mesh: TerrainMeshCache, tiles: Tile[][], t: Tile, px: number, pz: number): number {
  if (t.elevation > 0) return groundHeightAt(mesh, tiles, px, pz) - 0.12;
  return WATER_Y - 0.18;
}

function emitBridgePier(
  g: GeoBatch,
  cx: number,
  cz: number,
  deckBottomY: number,
  widthX: number,
  widthZ: number,
  bot = WATER_Y - 0.18,
  rotY = 0
): void {
  const h = deckBottomY - bot;
  if (h <= 0.02) return;
  g.box(cx, bot, cz, widthX, h, widthZ, C.caisson, { top: C.concreteLight, noBottom: true, rotY });
  g.box(cx, bot, cz, widthX + 0.08, 0.22, widthZ + 0.08, shade(C.caisson, 0.86), { noBottom: true, rotY });
}

function bridgeTileCurveGeom(t: Tile | undefined): CurveTileGeom | undefined {
  return t?.structure === 'rail_bridge' ? getRailCurveGeom(t) : t?.curveGeom;
}

function sampleBridgeTileLine(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  info: BridgeSpanInfo,
  latCenter: number,
  segs = 4
): V3[] {
  const { mesh, tiles } = ctx;
  const pts: V3[] = [];
  const cg = bridgeTileCurveGeom(tiles[ty]?.[tx]);
  if (cg) {
    const n = Math.max(6, segs);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const mu = 1 - u;
      const lx = mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0];
      const lz = mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1];
      pts.push([tx + lx, getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, lx, lz, info), ty + lz]);
    }
    return pts;
  }
  if (info.diagAxis) {
    const nwSe = info.diagAxis === 'NW_SE';
    for (let i = 0; i <= segs; i++) {
      const u = i / segs;
      const uSample = i === segs ? 1 - 1e-5 : u;
      const fx = uSample;
      const fz = nwSe ? uSample : Math.max(1e-5, 1 - uSample);
      const x = tx + u;
      const z = nwSe ? ty + u : ty + 1 - u;
      pts.push([x, getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, fx, fz, info), z]);
    }
    return pts;
  }
  // L-bridge bend: turn the deck through the tile centre (quad bezier between the two joined edge midpoints), like a ground road corner.
  const corner = info.cornerArms;
  if (corner) {
    const edge = (d: number): [number, number] =>
      d === 0 ? [tx + 0.5, ty] : d === 2 ? [tx + 1, ty + 0.5] : d === 4 ? [tx + 0.5, ty + 1] : [tx, ty + 0.5];
    const [a, b] = [edge(corner[0]), edge(corner[1])];
    const n = Math.max(3, segs);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const mt = 1 - t;
      const x = mt * mt * a[0] + 2 * mt * t * (tx + 0.5) + t * t * b[0];
      const z = mt * mt * a[1] + 2 * mt * t * (ty + 0.5) + t * t * b[1];
      // keep the height sample strictly inside the tile so it never reads the neighbour's span
      const fx = Math.min(1 - 1e-5, Math.max(1e-5, x - tx));
      const fz = Math.min(1 - 1e-5, Math.max(1e-5, z - ty));
      pts.push([x, getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, fx, fz, info), z]);
    }
    return pts;
  }
  const axis = info.axis;
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const x = axis === 'EW' ? tx + u : latCenter;
    const z = axis === 'NS' ? ty + u : latCenter;
    const uSample = i === segs ? 1 - 1e-5 : u;
    const fx = axis === 'EW' ? uSample : Math.max(0, Math.min(1 - 1e-5, latCenter - tx));
    const fz = axis === 'NS' ? uSample : Math.max(0, Math.min(1 - 1e-5, latCenter - ty));
    const y = getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, fx, fz, info);
    pts.push([x, y, z]);
  }
  return pts;
}

function emitDashedBridge(g: GeoBatch, pts: V3[], width: number, col: RGB, lift: number, offset = 0, initialPhase = 0): void {
  const dashLen = 0.16;
  const gapLen = 0.14;
  const cycle = dashLen + gapLen;
  let acc = initialPhase > 0 && Number.isFinite(initialPhase) ? initialPhase % cycle : 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    if (len < 1e-4) continue;
    let d = 0;
    while (d < len) {
      const mod = (acc + d) % cycle;
      if (mod < dashLen) {
        const take = Math.min(len - d, dashLen - mod);
        const u0 = d / len;
        const u1 = (d + take) / len;
        g.ribbon(
          [
            [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0, a[2] + (b[2] - a[2]) * u0],
            [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1, a[2] + (b[2] - a[2]) * u1],
          ],
          width,
          col,
          lift,
          offset
        );
        d += take;
      } else {
        d += Math.min(len - d, cycle - mod);
      }
    }
    acc += len;
  }
}

/** Fractions of the whole span (0..1) where the two Golden Gate-style towers stand. */
export const SUSP_TOWER_FRAC: [number, number] = [0.22, 0.78];

function emitSuspensionTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = t?.curveGeom;
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  // For 2-wide suspension bridge, emit unified structure from latPrimary only
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const cableHalfOff = latCount >= 2 ? 0.90 : 0.42;
  const EW = info.axis === 'EW';

  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);
  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.09, C.girder, -0.005);
  gGround.ribbon(pts, deckW, C.asphalt, 0);

  // Stiffening-truss edge rails (orange) with a lighter top line, median if 2-wide
  emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.07, -0.005, 0.065, C.ggRed, C.ggEdge, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.07, -0.005, 0.065, C.ggRed, C.ggEdge, cg?.tIn, cg?.tOut, Boolean(cg));
  if (latCount >= 2) {
    emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.065, C.concreteLight, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
    gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
    gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46, cg?.s0 ?? 0);
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46, cg?.s0 ?? 0);
  } else {
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
  }

  // ---- geometry shared by every tile of the span (pure function of span info) ----
  const L = Math.max(1, info.spanLen);
  const tileAt = (i: number): [number, number] =>
    info.spanCoords?.[i]
      ? [info.spanCoords[i].x, info.spanCoords[i].y]
      : EW
        ? [tx - info.indexInSpan + i, ty]
        : [tx, ty - info.indexInSpan + i];
  const hasTowers = L >= 5;
  const sT0 = hasTowers ? SUSP_TOWER_FRAC[0] : 0.5;
  const sT1 = hasTowers ? SUSP_TOWER_FRAC[1] : 0.5;
  const towerTileIdx = [Math.min(L - 1, Math.floor(sT0 * L))];
  if (hasTowers) towerTileIdx.push(Math.min(L - 1, Math.floor(sT1 * L)));
  const deckAtTower = (k: number): number => {
    const [ttx, tty] = tileAt(towerTileIdx[k]);
    const f = Math.min(0.9999, Math.max(0, (k === 0 ? sT0 : sT1) * L - towerTileIdx[k]));
    if (info.spanCoords) {
      return getRoadDeckHeightAt(mesh, tiles, ttx + 0.5, tty + 0.5, 'bridge');
    }
    return getRoadDeckHeightAt(mesh, tiles, ttx + (EW ? f : latCenter), tty + (EW ? latCenter : f), 'bridge');
  };
  const deckRef = deckAtTower(0);
  const deckRef1 = hasTowers ? deckAtTower(1) : deckRef;
  // Towers rise ~3 tile-heights on screen above the (level) main-span deck; scales down on short spans.
  const towerH = Math.min(2.2, Math.max(1.3, 0.2 * L));
  const towerTopY = Math.max(deckRef, deckRef1) + towerH;
  // Main-cable sag ~0.15 of the tower-to-tower span, but never lower than just above the deck.
  const mainSpan = hasTowers ? (sT1 - sT0) * L : L;
  const sag = Math.max(0.3, towerTopY - deckRef - 0.15 * mainSpan); // mid-span cable height above deck
  const anchor0 = (info.startElevY ?? deckRef) + 0.09;
  const anchor1 = (info.endElevY ?? deckRef) + 0.09;

  const cableYAtS = (s: number): number => {
    if (!hasTowers) {
      const u = (s - 0.5) / 0.5;
      return deckRef + sag + (towerTopY - deckRef - sag) * u * u;
    }
    if (s < sT0) return anchor0 + (towerTopY - anchor0) * (s / sT0); // straight backstay
    if (s > sT1) return anchor1 + (towerTopY - anchor1) * ((1 - s) / (1 - sT1));
    const mid = (sT0 + sT1) * 0.5;
    const half = (sT1 - sT0) * 0.5;
    const u = (s - mid) / half;
    return deckRef + sag + (towerTopY - deckRef - sag) * u * u; // true parabola
  };

  const sampleCurveDeckAt = (u: number): { x: number; y: number; z: number; nx: number; nz: number } => {
    const clamped = Math.max(0, Math.min(1, u));
    if (!info.spanCoords && !cg) {
      const wx = EW ? tx + clamped : latCenter;
      const wz = EW ? latCenter : ty + clamped;
      const wy = getRoadDeckHeightAt(mesh, tiles, Math.min(tx + 0.9999, Math.max(tx, wx)), Math.min(ty + 0.9999, Math.max(ty, wz)), 'bridge');
      return { x: wx, y: wy, z: wz, nx: EW ? 0 : 1, nz: EW ? 1 : 0 };
    }
    const fMax = deckF.length - 1;
    const pos = clamped * fMax;
    const idx = Math.min(fMax - 1, Math.floor(pos));
    const frac = pos - idx;
    const a = deckF[idx];
    const b = deckF[idx + 1];
    let nx = a.nx + (b.nx - a.nx) * frac;
    let nz = a.nz + (b.nz - a.nz) * frac;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    return {
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      z: a.z + (b.z - a.z) * frac,
      nx,
      nz,
    };
  };

  // Main cables: finely sampled so the parabola reads smooth
  const CSEG = 12;
  const cableAt = (u: number, side: number, y: number): V3 => {
    const bp = sampleCurveDeckAt(u);
    return [bp.x + bp.nx * side * cableHalfOff, y, bp.z + bp.nz * side * cableHalfOff];
  };
  for (const side of [-1, 1]) {
    let prev: V3 | null = null;
    for (let i = 0; i <= CSEG; i++) {
      const u = i / CSEG;
      const s = (info.indexInSpan + u) / L;
      const p = cableAt(u, side, cableYAtS(s));
      if (prev) emitStrut3D(gMetal, prev, p, 0.024, C.ggCable);
      prev = p;
    }
  }

  // Vertical hangers: fixed world spacing, skipping the stretch where the cable meets the deck/towers
  const HANGER = 0.2;
  for (let k = Math.ceil(info.indexInSpan / HANGER - 1e-6); k * HANGER < info.indexInSpan + 1 - 1e-6; k++) {
    const u = k * HANGER - info.indexInSpan;
    if (u < 0) continue;
    const s = (info.indexInSpan + u) / L;
    if (hasTowers && (Math.abs(s - sT0) < 0.02 || Math.abs(s - sT1) < 0.02)) continue;
    const bp = sampleCurveDeckAt(u);
    const dy = bp.y;
    const cy = cableYAtS(s);
    if (cy < dy + 0.12) continue;
    for (const side of [-1, 1]) {
      const a = cableAt(u, side, dy + 0.06);
      const b = cableAt(u, side, cy);
      emitStrut3D(gMetal, a, b, 0.0085, C.ggHanger);
      // String of small warm lights along the main cable (night glow, `aEmis` 1.0 so the window schedule leaves it lit).
      gEmis.box(b[0], b[1] + 0.016, b[2], 0.032, 0.032, 0.032, C.cableLight, { e: 1.0 });
    }
  }

  // Towers (each stands in exactly one tile, at its fractional position)
  let hasTowerHere = false;
  for (let k = 0; k < towerTileIdx.length; k++) {
    if (towerTileIdx[k] !== info.indexInSpan) continue;
    hasTowerHere = true;
    const f = (k === 0 ? sT0 : sT1) * L - info.indexInSpan;
    const bp = sampleCurveDeckAt(f);
    const txC = bp.x;
    const tzC = bp.z;
    const deckY = bp.y;
    const baseY = WATER_Y - 0.2;
    const legs: [number, number][] = [-1, 1].map((s) => [txC + bp.nx * s * cableHalfOff, tzC + bp.nz * s * cableHalfOff]);
    const tRot = info.spanCoords || cg ? Math.atan2(bp.nx, -bp.nz) : EW ? 0 : Math.PI * 0.5;

    // Piers: a stout tapered column under each leg plus a cap beam under the deck
    for (const [lx, lz] of legs) {
      gSolid.box(lx, baseY, lz, 0.40, 0.2, 0.40, shade(C.caisson, 0.86), { rotY: tRot }); // fender footing
      gSolid.box(lx, baseY + 0.2, lz, 0.30, Math.max(0.05, deckY - 0.10 - baseY - 0.2), 0.30, C.caisson, { top: C.concreteLight, rotY: tRot });
    }
    gSolid.box(
      txC,
      deckY - 0.2,
      tzC,
      0.32,
      0.11,
      deckW + 0.34,
      C.concrete,
      { top: C.concreteCap, rotY: tRot }
    );

    // Legs: 0.14 at deck tapering to 0.10 at crown, in three tiers; Art-Deco setbacks
    const legH = towerTopY - deckY;
    for (const [lx, lz] of legs) {
      gMetal.box(lx, deckY - 0.1, lz, 0.15, legH * 0.34 + 0.1, 0.15, C.ggTower, { rotY: tRot });
      gMetal.box(lx, deckY + legH * 0.34, lz, 0.125, legH * 0.34, 0.125, C.ggTower, { rotY: tRot });
      gMetal.box(lx, deckY + legH * 0.68, lz, 0.10, legH * 0.32, 0.10, C.ggTower, { rotY: tRot });
      gMetal.box(lx, towerTopY, lz, 0.13, 0.03, 0.13, shade(C.ggTower, 0.85), { rotY: tRot }); // saddle cap
      gEmis.box(lx, towerTopY + 0.03, lz, 0.04, 0.04, 0.04, C.beaconRed, { e: 1.0 });
    }
    // Portal cross-bracing: 4 struts, with X diagonals between the lower ones (up to ~70% height)
    const ys = [deckY + 0.12, deckY + legH * 0.36, deckY + legH * 0.68, towerTopY - 0.07];
    const L0 = legs[0];
    const L1 = legs[1];
    for (const sy of ys) {
      gMetal.box(txC, sy - 0.035, tzC, 0.085, 0.07, cableHalfOff * 2, C.ggTower, { rotY: tRot });
    }
    for (let i = 0; i < 2; i++) {
      const y0 = ys[i] + 0.035;
      const y1 = ys[i + 1] - 0.035;
      emitStrut3D(gMetal, [L0[0], y0, L0[1]], [L1[0], y1, L1[1]], 0.012, C.ggTower);
      emitStrut3D(gMetal, [L1[0], y0, L1[1]], [L0[0], y1, L0[1]], 0.010, C.ggTower);
    }
  }
  if (hasTowerHere) return;
  if (info.indexInSpan === info.spanLen - 1 && !info.isEndElevated) {
    // Support pier under the far-shore approach ramp
    const p = pts[Math.floor(pts.length / 2)];
    emitBridgePier(gSolid, p[0], p[2], p[1] - 0.09, 0.24, deckW * 0.75, undefined, rotY);
  } else if (hasTowers) {
    // Slender approach piers in the side spans where the deck stands well above the water
    const s = (info.indexInSpan + 0.5) / L;
    if (s < sT0 - 0.04 || s > sT1 + 0.04) {
      const p = pts[Math.floor(pts.length / 2)];
      if (p[1] - WATER_Y > 0.45) emitBridgePier(gSolid, p[0], p[2], p[1] - 0.09, 0.2, deckW * 0.7, undefined, rotY);
    }
  }
}

function emitSteelTrussTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cg = tiles[ty]?.[tx]?.curveGeom;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);
  const deckW = 0.88;

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.08, C.girder, -0.005);
  gGround.ribbon(pts, deckW, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.41, 0.055, -0.005, 0.055, C.concrete, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.41, 0.055, -0.005, 0.055, C.concrete, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);

  // Arch covers central navigable channel (s in [0.18, 0.82] for long spans, or [0, 1] for short spans)
  const spanLen = Math.max(1, info.spanLen);
  const archStartS = spanLen >= 6 ? 0.18 : 0.0;
  const archEndS = spanLen >= 6 ? 0.82 : 1.0;
  const sMidTile = (info.indexInSpan + 0.5) / spanLen;
  const ribHalfOff = 0.42;

  const archYAtS = (s: number, baseDeckY: number): number => {
    if (s < archStartS || s > archEndS) return baseDeckY;
    const u = (s - archStartS) / Math.max(0.1, archEndS - archStartS);
    return baseDeckY + Math.sin(u * Math.PI) * 1.05;
  };

  if (sMidTile >= archStartS - 0.04 && sMidTile <= archEndS + 0.04) {
    const ribL: V3[] = [];
    const ribR: V3[] = [];
    const lowerChordL: V3[] = [];
    const lowerChordR: V3[] = [];

    for (let i = 0; i < deckF.length; i++) {
      const f = deckF[i];
      const u = i / Math.max(1, deckF.length - 1);
      const s = (info.indexInSpan + u) / spanLen;
      const clampedS = Math.max(archStartS, Math.min(archEndS, s));
      const ay = archYAtS(clampedS, f.y);
      ribL.push([f.x - f.nx * ribHalfOff, ay, f.z - f.nz * ribHalfOff]);
      ribR.push([f.x + f.nx * ribHalfOff, ay, f.z + f.nz * ribHalfOff]);
      lowerChordL.push([f.x - f.nx * ribHalfOff, f.y + 0.05, f.z - f.nz * ribHalfOff]);
      lowerChordR.push([f.x + f.nx * ribHalfOff, f.y + 0.05, f.z + f.nz * ribHalfOff]);
    }

    // Parabolic arch ribs, lower tie chord, vertical hangers, Warren diagonals & overhead wind bracing
    for (let i = 0; i < ribL.length - 1; i++) {
      emitStrut3D(gMetal, ribL[i], ribL[i + 1], 0.05, C.steelLight);
      emitStrut3D(gMetal, ribR[i], ribR[i + 1], 0.05, C.steelLight);
      emitStrut3D(gMetal, lowerChordL[i], lowerChordL[i + 1], 0.035, C.steelMid);
      emitStrut3D(gMetal, lowerChordR[i], lowerChordR[i + 1], 0.035, C.steelMid);

      // Vertical posts & diagonals
      emitStrut3D(gMetal, lowerChordL[i], ribL[i], 0.015, C.steelMid);
      emitStrut3D(gMetal, lowerChordR[i], ribR[i], 0.015, C.steelMid);
      emitStrut3D(gMetal, lowerChordL[i], ribL[i + 1], 0.016, C.steelLight);
      emitStrut3D(gMetal, lowerChordR[i], ribR[i + 1], 0.016, C.steelLight);

      // Overhead lateral wind bracing where arch is high enough for vehicles underneath
      if (ribL[i][1] > deckF[i].y + 0.34) {
        emitStrut3D(gMetal, ribL[i], ribR[i], 0.016, C.steelLight);
        if (i + 1 < ribR.length) {
          emitStrut3D(gMetal, ribL[i], ribR[i + 1], 0.011, C.steelMid);
        }
      }
    }
    emitStrut3D(gMetal, lowerChordL[ribL.length - 1], ribL[ribL.length - 1], 0.015, C.steelMid);
    emitStrut3D(gMetal, lowerChordR[ribR.length - 1], ribR[ribR.length - 1], 0.015, C.steelMid);
  }

  // Piers at arch abutments & approach viaducts
  const pierInterval = Math.floor(info.indexInSpan) % 2 === 0;
  const isArchAbutment =
    Math.abs((info.indexInSpan + 0.5) / spanLen - archStartS) < 0.08 ||
    Math.abs((info.indexInSpan + 0.5) / spanLen - archEndS) < 0.08;
  const midP = pts[Math.floor(pts.length / 2)];
  if (info.indexInSpan < 0.5 || info.indexInSpan > spanLen - 1.5) {
    // Stone abutment block where the deck meets land
    const bot = Math.min(WATER_Y - 0.1, midP[1] - 0.3);
    gSolid.box(midP[0], bot, midP[2], 0.98, midP[1] - 0.085 - bot, 0.98, C.stoneAbut, { top: C.stoneLight, rotY });
  }
  if (isArchAbutment || (pierInterval && (sMidTile < archStartS || sMidTile > archEndS))) {
    emitBridgePier(
      gSolid,
      midP[0],
      midP[2],
      midP[1] - 0.08,
      isArchAbutment ? 0.34 : 0.20,
      0.82,
      undefined,
      rotY
    );
  }
}

function emitStoneArchTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cg = tiles[ty]?.[tx]?.curveGeom;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, cg ? 6 : 4);
  const deckW = 0.88;

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.08, C.stoneMid, -0.005);
  gGround.ribbon(pts, 0.72, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.39, 0.075, -0.005, 0.08, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.39, 0.075, -0.005, 0.08, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);

  // Masonry piers & semicircular arch underneath
  const mid = pts[Math.floor(pts.length / 2)];
  const mx = mid[0];
  const mz = mid[2];
  const { fwdX, fwdZ, latX, latZ, rotY } = lineTangent(pts);
  const deckBot = mid[1] - 0.08;
  const bot = WATER_Y - 0.18;
  const halfW = 0.38;
  const pierThick = 0.15;
  for (const s of [-1, 1]) {
    const off = 0.415 * s;
    const px = mx + fwdX * off;
    const pz = mz + fwdZ * off;
    gSolid.box(px, bot, pz, pierThick, deckBot - bot, 0.80, C.stoneMid, { rotY });
  }
  const springY = WATER_Y + 0.06;
  const rise = Math.max(0.06, deckBot - 0.02 - springY);
  const segs = 6;
  const hw = 0.34;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const u0 = Math.cos(a0) * hw;
    const u1 = Math.cos(a1) * hw;
    const y0 = springY + Math.sin(a0) * rise;
    const y1 = springY + Math.sin(a1) * rise;
    const pt = (u: number, side: number, y: number): V3 => [mx + fwdX * u + latX * side, y, mz + fwdZ * u + latZ * side];
    gSolid.quad(pt(u0, halfW, y0), pt(u1, halfW, y1), pt(u1, halfW, deckBot), pt(u0, halfW, deckBot), C.stoneLight);
    gSolid.quad(pt(u1, -halfW, y1), pt(u0, -halfW, y0), pt(u0, -halfW, deckBot), pt(u1, -halfW, deckBot), C.stoneMid);
    gSolid.quad(pt(u0, -halfW, y0), pt(u1, -halfW, y1), pt(u1, halfW, y1), pt(u0, halfW, y0), C.archVault);
  }
}

function emitCausewayTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cg = tiles[ty]?.[tx]?.curveGeom;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, cg ? 6 : 4);
  const deckY = pts[Math.floor(pts.length / 2)][1];
  const bot = WATER_Y - 0.18;

  // Solid stone embankment down to seabed
  emitSlopedBoxSoffit(gSolid, pts, 0.92, Math.max(0.1, deckY - bot), C.stoneDark, -0.005);
  gGround.ribbon(pts, 0.74, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.41, 0.055, -0.005, 0.07, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.41, 0.055, -0.005, 0.07, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
}

function emitWoodenTrestleTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cg = tiles[ty]?.[tx]?.curveGeom;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, cg ? 6 : 4);

  emitSlopedBoxSoffit(gSolid, pts, 0.74, 0.045, C.woodBent, -0.005);
  gGround.ribbon(pts, 0.68, C.woodDeck, 0);
  emitSlopedCurb(gSolid, pts, 0.34, 0.065, -0.005, 0.04, C.woodRail, C.woodDeck, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.34, 0.065, -0.005, 0.04, C.woodRail, C.woodDeck, cg?.tIn, cg?.tOut, Boolean(cg));

  // Timber pile bents with diagonal X-bracing
  const mid = pts[Math.floor(pts.length / 2)];
  const { fwdX, fwdZ, latX, latZ, rotY } = lineTangent(pts);
  const deckBot = mid[1] - 0.045;
  const bot = WATER_Y - 0.18;
  for (const u of [-0.25, 0.25]) {
    const bx = mid[0] + fwdX * u;
    const bz = mid[2] + fwdZ * u;
    for (const side of [-0.28, 0.28]) {
      const px = bx + latX * side;
      const pz = bz + latZ * side;
      gSolid.cylinder(px, bot, pz, 0.032, deckBot - bot, C.woodBent, 6);
    }
    // Cap beam & X-brace
    gSolid.box(bx, deckBot - 0.04, bz, 0.07, 0.045, 0.68, C.woodDeck, { rotY });
    const pA: V3 = [bx - latX * 0.26, bot + 0.08, bz - latZ * 0.26];
    const pB: V3 = [bx + latX * 0.26, deckBot - 0.04, bz + latZ * 0.26];
    const pC: V3 = [bx + latX * 0.26, bot + 0.08, bz + latZ * 0.26];
    const pD: V3 = [bx - latX * 0.26, deckBot - 0.04, bz - latZ * 0.26];
    emitStrut3D(gSolid, pA, pB, 0.016, C.woodBent);
    emitStrut3D(gSolid, pC, pD, 0.016, C.woodBent);
  }
}

function emitCanalChannelUnderBridge(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gGlass = ctx.batches.glass;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const baseY = tileBaseY(t);
  const wy = baseY + 0.016;
  gGlass.quad([tx, wy, ty], [tx, wy, ty + 1], [tx + 1, wy, ty + 1], [tx + 1, wy, ty], C.canalWater, 0.08);
  const topo = computeRoadTileTopology(tiles, tx, ty);
  const m = topo.canalMask;
  const wallTop = baseY + 0.055;
  const wallBot = baseY - 0.15;
  if ((m & 1) === 0) gSolid.box(cx, wallBot, ty + 0.06, 1.0, wallTop - wallBot, 0.12, C.canalStone, { top: C.canalCoping });
  if ((m & 4) === 0) gSolid.box(cx, wallBot, ty + 0.94, 1.0, wallTop - wallBot, 0.12, C.canalStone, { top: C.canalCoping });
  if ((m & 8) === 0) gSolid.box(tx + 0.06, wallBot, cz, 0.12, wallTop - wallBot, 1.0, C.canalStone, { top: C.canalCoping });
  if ((m & 2) === 0) gSolid.box(tx + 0.94, wallBot, cz, 0.12, wallTop - wallBot, 1.0, C.canalStone, { top: C.canalCoping });
}

function emitDrawbridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const latCount = info.latMax - info.latMin + 1;
  if (latCount >= 2 && !info.isLatPrimary) return;
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, 4);
  const deckY = pts[2][1];
  const isOpen = Boolean(t.drawbridgeOpen);

  // If placed on dry land/canal (elevation > 0), emit recessed canal water & bank walls under the drawbridge
  if (t.structure === 'drawbridge' && t.elevation > 0) {
    emitCanalChannelUnderBridge(ctx, tx, ty, t);
  }

  // Twin stone/masonry operator towers on piers at outer span ends (or both sides on 1-tile drawbridge)
  const emitTowerAt = (px: number, pz: number): void => {
    const bot = t.elevation > 0 ? tileBaseY(t) - 0.12 : WATER_Y - 0.18;
    const pierH = deckY - bot;
    gSolid.box(px, bot, pz, 0.18, pierH, 0.18, C.stoneDark, { top: C.stoneLight });
    gSolid.box(px, deckY, pz, 0.14, 0.36, 0.14, C.stoneMid, { top: C.stoneLight });
    gSolid.hipRoof(px, deckY + 0.36, pz, 0.17, 0.17, 0.10, C.slateRoof);
    gEmis.box(px, deckY + 0.24, pz, 0.15, 0.06, 0.08, C.warmLamp, { e: 0.9 });
    gEmis.box(px, deckY + 0.47, pz, 0.032, 0.032, 0.032, isOpen ? C.beaconRed : C.warmLamp, { e: 1.0 });
  };

  if (info.indexInSpan === 0 || info.spanLen === 1) {
    const ax = info.axis === 'EW' ? tx + 0.10 : cx;
    const az = info.axis === 'NS' ? ty + 0.10 : cz;
    emitTowerAt(ax + (info.axis === 'EW' ? 0 : 0.42), az + (info.axis === 'NS' ? 0 : 0.42));
    emitTowerAt(ax - (info.axis === 'EW' ? 0 : 0.42), az - (info.axis === 'NS' ? 0 : 0.42));
  }
  if (info.indexInSpan === info.spanLen - 1 && info.spanLen > 1) {
    const ax = info.axis === 'EW' ? tx + 0.90 : cx;
    const az = info.axis === 'NS' ? ty + 0.90 : cz;
    emitTowerAt(ax + (info.axis === 'EW' ? 0 : 0.42), az + (info.axis === 'NS' ? 0 : 0.42));
    emitTowerAt(ax - (info.axis === 'EW' ? 0 : 0.42), az - (info.axis === 'NS' ? 0 : 0.42));
  }

  // Bascule leaves: flat when closed, pivoted ~52° open when drawbridgeOpen === true
  const leafSides: Array<-1 | 1> = [];
  if (info.spanLen === 1 || (info.spanLen % 2 === 1 && info.indexInSpan === Math.floor(info.spanLen / 2))) {
    leafSides.push(-1, 1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2 - 1) {
    // Left/start side of central opening: hinge at -0.46 (s = +1) rising toward center gap
    leafSides.push(1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2) {
    // Right/end side of central opening: hinge at +0.46 (s = -1) rising toward center gap
    leafSides.push(-1);
  }
  if (isOpen && leafSides.length > 0) {
    const ang = (52 * Math.PI) / 180;
    const leafLen = 0.44;
    const cosA = Math.cos(ang);
    const sinA = Math.sin(ang);
    for (const s of leafSides) {
      const hingeU = -0.46 * s;
      const tipU = hingeU + s * leafLen * cosA;
      const tipY = deckY + leafLen * sinA;
      const pHinge: V3 = info.axis === 'EW' ? [cx + hingeU, deckY, cz] : [cx, deckY, cz + hingeU];
      const pTip: V3 = info.axis === 'EW' ? [cx + tipU, tipY, cz] : [cx, tipY, cz + tipU];
      emitSlopedBoxSoffit(gMetal, [pHinge, pTip], 0.74, 0.04, C.steelDark, -0.002);
      gMetal.ribbon([pHinge, pTip], 0.72, C.steelMid, 0);
      emitStrut3D(
        gMetal,
        info.axis === 'EW' ? [pHinge[0], deckY + 0.04, cz - 0.36] : [cx - 0.36, deckY + 0.04, pHinge[2]],
        info.axis === 'EW' ? [pTip[0], tipY + 0.04, cz - 0.36] : [cx - 0.36, tipY + 0.04, pTip[2]],
        0.02,
        C.steelLight
      );
      emitStrut3D(
        gMetal,
        info.axis === 'EW' ? [pHinge[0], deckY + 0.04, cz + 0.36] : [cx + 0.36, deckY + 0.04, pHinge[2]],
        info.axis === 'EW' ? [pTip[0], tipY + 0.04, cz + 0.36] : [cx + 0.36, tipY + 0.04, pTip[2]],
        0.02,
        C.steelLight
      );
    }
    return;
  }

  // Closed road deck
  emitSlopedBoxSoffit(gSolid, pts, 0.80, 0.06, C.steelDark, -0.005);
  gGround.ribbon(pts, 0.72, C.asphalt, 0);
  emitSlopedCurb(gMetal, pts, 0.37, 0.055, -0.005, 0.05, C.steelMid, C.steelLight);
  emitSlopedCurb(gMetal, pts, -0.37, 0.055, -0.005, 0.05, C.steelMid, C.steelLight);
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0);
}

function lineTangent(pts: V3[]): { fwdX: number; fwdZ: number; latX: number; latZ: number; rotY: number } {
  const a = pts[0];
  const b = pts[pts.length - 1];
  const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
  const fwdX = (b[0] - a[0]) / l;
  const fwdZ = (b[2] - a[2]) / l;
  return { fwdX, fwdZ, latX: -fwdZ, latZ: fwdX, rotY: Math.atan2(fwdZ, fwdX) };
}

function railBridgeEdgeFactors(tiles: Tile[][], tx: number, ty: number, info: BridgeSpanInfo): [number, number] {
  if (info.diagAxis === 'NW_SE') {
    return [railDiagEdgeFactor(tiles, tx, ty, -1, -1), railDiagEdgeFactor(tiles, tx, ty, 1, 1)];
  }
  if (info.diagAxis === 'NE_SW') {
    return [railDiagEdgeFactor(tiles, tx, ty, -1, 1), railDiagEdgeFactor(tiles, tx, ty, 1, -1)];
  }
  if (info.cornerArms) {
    return [
      railEdgeFactor(tiles, tx, ty, (info.cornerArms[0] / 2) as 0 | 1 | 2 | 3),
      railEdgeFactor(tiles, tx, ty, (info.cornerArms[1] / 2) as 0 | 1 | 2 | 3),
    ];
  }
  const along0 = info.axis === 'NS' ? 0 : 3;
  const along1 = info.axis === 'NS' ? 2 : 1;
  return [railEdgeFactor(tiles, tx, ty, along0), railEdgeFactor(tiles, tx, ty, along1)];
}

function emitRailBridgeTrackAndCatenary(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  t: Tile,
  info: BridgeSpanInfo,
  pts: V3[],
  includeCatenary: boolean,
  halfSpan = 0.36
): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const cg = getRailCurveGeom(t);
  const endCurv = cg ? bezierEndCurvatures(cg) : undefined;
  const F = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  if (F.length >= 2) {
    emitClampedBallast(gGround, F, endCurv, {
      outerHalf: 0.32,
      innerHalf: 0.32,
      yTop: 0.022,
      yBot: 0.014,
      sideCol: C.ballast,
      topCol: C.ballast,
    });
  } else {
    gGround.ribbon(pts, 0.64, C.ballast, 0.02);
  }

  const [f0, f1] = cg ? railCurveEdgeFactors(tiles, tx, ty, cg) : railBridgeEdgeFactors(tiles, tx, ty, info);
  emitDoubleTrackAlong(
    ctx,
    pts,
    (u) => (u < 0.5 ? f0 + (1 - f0) * (u / 0.5) : 1 + (f1 - 1) * ((u - 0.5) / 0.5)),
    true,
    false,
    undefined,
    cg?.tIn,
    cg?.tOut,
    cg?.s0 ?? 0,
    endCurv
  );

  const mastEveryOther = cg ? (cg.seq ?? (tx + ty)) % 2 === 0 : (tx + ty) % 2 === 0;
  if (includeCatenary && !t.hasOverpass && mastEveryOther && pts.length >= 2) {
    const i = Math.floor(pts.length / 2);
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const dx = (b[0] - a[0]) / l;
    const dz = (b[2] - a[2]) / l;
    const p = pts[i];
    emitCatenaryPortal(ctx.batches.metal, p, dx, dz, halfSpan, p[1], p[1] + RAIL_HEAD_Y + RAIL_WIRE_H);
  }
}

function emitRailWoodenTrestleTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, info: BridgeSpanInfo, pts: V3[]): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const { fwdX, fwdZ, latX, latZ, rotY } = lineTangent(pts);

  const cg = getRailCurveGeom(t);
  emitSlopedBoxSoffit(gSolid, pts, 0.72, 0.055, C.woodBent, -0.005);
  gGround.ribbon(pts, 0.68, C.woodDeck, 0.004);
  emitSlopedCurb(gSolid, pts, 0.33, 0.05, -0.004, 0.045, C.woodRail, C.woodDeck, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.33, 0.05, -0.004, 0.045, C.woodRail, C.woodDeck, cg?.tIn, cg?.tOut, Boolean(cg));

  emitRailBridgeTrackAndCatenary(ctx, tx, ty, t, info, pts, true, 0.33);

  const mid = pts[Math.floor(pts.length / 2)];
  const bentUs = t.underCanal ? [-0.40, 0.40] : [-0.25, 0.25];
  for (const u of bentUs) {
    const bx = mid[0] + fwdX * u;
    const bz = mid[2] + fwdZ * u;
    const deckBot = mid[1] - 0.055;
    const bot = bridgeFootingBottomY(mesh, tiles, t, bx, bz);
    if (deckBot - bot <= 0.03) continue;
    for (const side of [-0.28, 0.28]) {
      const px = bx + latX * side;
      const pz = bz + latZ * side;
      gSolid.cylinder(px, bot, pz, 0.032, deckBot - bot, C.woodBent, 6);
    }
    gSolid.box(bx, deckBot - 0.04, bz, 0.07, 0.045, 0.68, C.woodDeck, { rotY });
    const pA: V3 = [bx - latX * 0.26, bot + 0.08, bz - latZ * 0.26];
    const pB: V3 = [bx + latX * 0.26, deckBot - 0.04, bz + latZ * 0.26];
    const pC: V3 = [bx + latX * 0.26, bot + 0.08, bz + latZ * 0.26];
    const pD: V3 = [bx - latX * 0.26, deckBot - 0.04, bz - latZ * 0.26];
    emitStrut3D(gSolid, pA, pB, 0.016, C.woodBent);
    emitStrut3D(gSolid, pC, pD, 0.016, C.woodBent);
  }
}

function emitRailCausewayTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, info: BridgeSpanInfo, pts: V3[]): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const mid = pts[Math.floor(pts.length / 2)];
  const bot = bridgeFootingBottomY(mesh, tiles, t, mid[0], mid[2]);

  if (t.underCanal) {
    emitSlopedBoxSoffit(gSolid, pts, 0.84, 0.085, C.stoneDark, -0.005);
    const { fwdX, fwdZ, rotY } = lineTangent(pts);
    for (const u of [-0.41, 0.41]) {
      const px = mid[0] + fwdX * u;
      const pz = mid[2] + fwdZ * u;
      const wallBot = bridgeFootingBottomY(mesh, tiles, t, px, pz);
      const h = mid[1] - 0.085 - wallBot;
      if (h > 0.02) gSolid.box(px, wallBot, pz, 0.16, h, 0.84, C.stoneDark, { rotY, noBottom: true });
    }
  } else {
    emitSlopedBoxSoffit(gSolid, pts, 0.86, Math.max(0.12, mid[1] - bot), C.stoneDark, -0.005);
  }
  const cg = getRailCurveGeom(t);
  emitSlopedCurb(gSolid, pts, 0.39, 0.06, -0.005, 0.075, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.39, 0.06, -0.005, 0.075, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));

  emitRailBridgeTrackAndCatenary(ctx, tx, ty, t, info, pts, true, 0.37);
}

function emitRailStoneArchTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, info: BridgeSpanInfo, pts: V3[]): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const { fwdX, fwdZ, latX, latZ, rotY } = lineTangent(pts);
  const mid = pts[Math.floor(pts.length / 2)];
  const cx = mid[0];
  const cz = mid[2];

  const cg = getRailCurveGeom(t);
  emitSlopedBoxSoffit(gSolid, pts, 0.84, 0.08, C.stoneMid, -0.005);
  emitSlopedCurb(gSolid, pts, 0.39, 0.07, -0.005, 0.08, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.39, 0.07, -0.005, 0.08, C.stoneMid, C.stoneLight, cg?.tIn, cg?.tOut, Boolean(cg));

  emitRailBridgeTrackAndCatenary(ctx, tx, ty, t, info, pts, true, 0.37);

  const deckBot = mid[1] - 0.08;
  const bot = bridgeFootingBottomY(mesh, tiles, t, cx, cz);
  const halfW = 0.36;
  const pierThick = 0.14;
  for (const s of [-1, 1]) {
    const off = 0.42 * s;
    const px = cx + fwdX * off;
    const pz = cz + fwdZ * off;
    const pBot = bridgeFootingBottomY(mesh, tiles, t, px, pz);
    if (deckBot - pBot > 0.02) {
      gSolid.box(px, pBot, pz, pierThick, deckBot - pBot, 0.78, C.stoneMid, { rotY, noBottom: true });
    }
  }
  const springY = t.elevation > 0 ? Math.max(bot + 0.14, tileBaseY(t) + 0.06) : WATER_Y + 0.06;
  const rise = Math.max(0.06, deckBot - 0.02 - springY);
  const segs = 6;
  const hw = 0.34;
  for (let i = 0; i < segs; i++) {
    const a0 = Math.PI - (i / segs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / segs) * Math.PI;
    const u0 = Math.cos(a0) * hw;
    const u1 = Math.cos(a1) * hw;
    const y0 = springY + Math.sin(a0) * rise;
    const y1 = springY + Math.sin(a1) * rise;
    const pt = (u: number, side: number, y: number): V3 => [cx + fwdX * u + latX * side, y, cz + fwdZ * u + latZ * side];
    gSolid.quad(pt(u0, halfW, y0), pt(u1, halfW, y1), pt(u1, halfW, deckBot), pt(u0, halfW, deckBot), C.stoneLight);
    gSolid.quad(pt(u1, -halfW, y1), pt(u0, -halfW, y0), pt(u0, -halfW, deckBot), pt(u1, -halfW, deckBot), C.stoneMid);
    gSolid.quad(pt(u0, -halfW, y0), pt(u1, -halfW, y1), pt(u1, halfW, y1), pt(u0, halfW, y0), C.archVault);
  }
}

function emitRailSteelTrussTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, info: BridgeSpanInfo, pts: V3[]): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const cg = getRailCurveGeom(t);
  const F = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);

  emitSlopedBoxSoffit(gSolid, pts, 0.78, 0.085, C.trussSteelDark, -0.005);
  emitSlopedCurb(gSolid, pts, 0.37, 0.045, -0.005, 0.055, C.trussSteelDark, C.trussSteelLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.37, 0.045, -0.005, 0.055, C.trussSteelDark, C.trussSteelLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitRailBridgeTrackAndCatenary(ctx, tx, ty, t, info, pts, false);

  // Heavy riveted Pratt/Warren railroad through-truss clearing contact wire (trussH = 0.36 > RAIL_HEAD_Y + RAIL_WIRE_H = 0.24)
  const trussH = 0.36;
  const halfTruss = 0.36;
  const wireYOffset = RAIL_HEAD_Y + RAIL_WIRE_H;
  const isStartTile = info.indexInSpan === 0;
  const isEndTile = info.indexInSpan === info.spanLen - 1;
  for (let i = 0; i < F.length - 1; i++) {
    const a = F[i];
    const b = F[i + 1];
    // Iconic sloped portal end-posts (Parker/Pratt railroad truss silhouette) at span entrances
    const hA = isStartTile && i === 0 ? 0.06 : trussH;
    const hB = isEndTile && i === F.length - 2 ? 0.06 : trussH;
    const aL: V3 = [a.x - a.nx * halfTruss, a.y + hA, a.z - a.nz * halfTruss];
    const aR: V3 = [a.x + a.nx * halfTruss, a.y + hA, a.z + a.nz * halfTruss];
    const bL: V3 = [b.x - b.nx * halfTruss, a.y + (b.y - a.y) + hB, b.z - b.nz * halfTruss];
    const bR: V3 = [b.x + b.nx * halfTruss, a.y + (b.y - a.y) + hB, b.z + b.nz * halfTruss];
    const aBotL: V3 = [a.x - a.nx * halfTruss, a.y + 0.015, a.z - a.nz * halfTruss];
    const aBotR: V3 = [a.x + a.nx * halfTruss, a.y + 0.015, a.z + a.nz * halfTruss];
    const bBotL: V3 = [b.x - b.nx * halfTruss, b.y + 0.015, b.z - b.nz * halfTruss];
    const bBotR: V3 = [b.x + b.nx * halfTruss, b.y + 0.015, b.z + b.nz * halfTruss];

    // Heavy riveted top chord & bottom chord flanges
    emitStrut3D(gMetal, aL, bL, 0.022, C.trussSteelLight);
    emitStrut3D(gMetal, aR, bR, 0.022, C.trussSteelLight);
    emitStrut3D(gMetal, aBotL, bBotL, 0.018, C.trussSteelDark);
    emitStrut3D(gMetal, aBotR, bBotR, 0.018, C.trussSteelDark);
    // Vertical web posts
    if (hA > 0.12) {
      emitStrut3D(gMetal, aBotL, aL, 0.016, C.trussSteel);
      emitStrut3D(gMetal, aBotR, aR, 0.016, C.trussSteel);
    }
    // Alternating Warren/Pratt web diagonals
    if ((info.indexInSpan + i) % 2 === 0) {
      emitStrut3D(gMetal, aBotL, bL, 0.013, C.trussSteelDark);
      emitStrut3D(gMetal, aBotR, bR, 0.013, C.trussSteelDark);
    } else {
      emitStrut3D(gMetal, aL, bBotL, 0.013, C.trussSteelDark);
      emitStrut3D(gMetal, aR, bBotR, 0.013, C.trussSteelDark);
    }

    // Overhead lateral cross-portal & wind bracing above contact wire
    if (hA > 0.28 && hB > 0.28 && i % 2 === 0) {
      emitStrut3D(gMetal, aL, aR, 0.016, C.trussSteelLight);
      emitStrut3D(gMetal, aL, bR, 0.010, C.trussSteel);
      emitStrut3D(gMetal, aR, bL, 0.010, C.trussSteel);
      for (const tOff of [-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]) {
        emitStrut3D(
          gMetal,
          [a.x + a.nx * tOff, a.y + wireYOffset, a.z + a.nz * tOff],
          [a.x + a.nx * tOff, a.y + trussH, a.z + a.nz * tOff],
          0.006,
          C.trussSteelDark
        );
      }
    }
  }
  if (F.length >= 2 && !isEndTile) {
    const lastF = F[F.length - 1];
    emitStrut3D(
      gMetal,
      [lastF.x - lastF.nx * halfTruss, lastF.y + 0.015, lastF.z - lastF.nz * halfTruss],
      [lastF.x - lastF.nx * halfTruss, lastF.y + trussH, lastF.z - lastF.nz * halfTruss],
      0.016,
      C.trussSteel
    );
    emitStrut3D(
      gMetal,
      [lastF.x + lastF.nx * halfTruss, lastF.y + 0.015, lastF.z + lastF.nz * halfTruss],
      [lastF.x + lastF.nx * halfTruss, lastF.y + trussH, lastF.z + lastF.nz * halfTruss],
      0.016,
      C.trussSteel
    );
  }

  // Shore-edge masonry headwalls on water ends (never blocking canals or underpasses)
  const p = pts[Math.floor(pts.length / 2)];
  if (!t.underCanal && t.elevation === 0 && F.length >= 2 && (info.indexInSpan === 0 || info.indexInSpan === info.spanLen - 1)) {
    const endFrame = info.indexInSpan === 0 ? F[0] : F[F.length - 1];
    const endFwdX = endFrame.nz;
    const endFwdZ = -endFrame.nx;
    const endSign = info.indexInSpan === 0 ? 0.10 : -0.10;
    const ax = endFrame.x + endFwdX * endSign;
    const az = endFrame.z + endFwdZ * endSign;
    const endRot = Math.atan2(endFwdZ, endFwdX);
    const bot = bridgeFootingBottomY(mesh, tiles, t, ax, az);
    const h = endFrame.y - 0.075 - bot;
    if (h > 0.02) gSolid.box(ax, bot, az, 0.16, h, 0.78, C.stoneAbut, { top: C.stoneLight, rotY: endRot, noBottom: true });
  }

  if (info.indexInSpan % 2 === 0 && !t.underCanal) {
    const bot = bridgeFootingBottomY(mesh, tiles, t, p[0], p[2]);
    emitBridgePier(gSolid, p[0], p[2], p[1] - 0.07, 0.22, 0.68, bot, rotY);
  }
}

/**
 * Real-world heavy railroad through-arch bridge inspired by NYC's Hell Gate Bridge (and Sydney Harbour / Bayonne
 * steel arch rail spans): monumental dressed-granite masonry abutment towers flanking a sweeping riveted steel
 * spandrel-braced parabolic through-arch with vertical steel tension hangers, overhead wind-bracing portals, and
 * stone approach viaduct piers — replacing the Golden Gate suspension look that railroads do not use in real life.
 */
function emitRailHellGateArchTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, info: BridgeSpanInfo): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const cg = getRailCurveGeom(t);
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  if (!info.spanCoords && !info.diagAxis && latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = info.spanCoords || info.diagAxis ? (info.axis === 'EW' ? ty + 0.5 : tx + 0.5) : (info.latMin + info.latMax + 1) * 0.5;
  const deckPts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 20 : 4);
  const deckF = buildDeckFrames(deckPts, 0, 0, cg?.tIn, cg?.tOut);
  const deckW = latCount >= 2 ? latCount - 0.14 : 0.82;
  const archHalfOff = deckW * 0.5 - 0.015;
  const { rotY } = lineTangent(deckPts);

  // Heavy riveted steel plate deck girder & flange curbs (gunmetal bridge steel, never Golden Gate red)
  emitSlopedBoxSoffit(gSolid, deckPts, deckW, 0.095, C.trussSteelDark, -0.005);
  emitSlopedCurb(gSolid, deckPts, deckW * 0.5 - 0.03, 0.06, -0.005, 0.068, C.trussSteelDark, C.trussSteelLight, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, deckPts, -(deckW * 0.5 - 0.03), 0.06, -0.005, 0.068, C.trussSteelDark, C.trussSteelLight, cg?.tIn, cg?.tOut, Boolean(cg));

  const L = Math.max(1, info.spanLen);
  const stepX = info.diagAxis ? 1 : info.axis === 'EW' ? 1 : 0;
  const stepY = info.diagAxis ? (info.diagAxis === 'NW_SE' ? 1 : -1) : info.axis === 'NS' ? 1 : 0;
  const tileAt = (i: number): [number, number] =>
    info.spanCoords?.[i]
      ? [info.spanCoords[i].x, info.spanCoords[i].y]
      : [info.startCoord.x + stepX * i, info.startCoord.y + stepY * i];

  // Long spans (L >= 5) frame the main steel arch between two monumental Hell Gate granite abutment towers;
  // shorter spans (L < 5) span end-to-end as a single riveted steel tied-arch (bowstring) railroad bridge.
  const hasTowers = L >= 5;
  const sT0 = hasTowers ? SUSP_TOWER_FRAC[0] : 0.0;
  const sT1 = hasTowers ? SUSP_TOWER_FRAC[1] : 1.0;
  const towerTileIdx: number[] = hasTowers
    ? [Math.min(L - 1, Math.floor(sT0 * L)), Math.min(L - 1, Math.floor(sT1 * L))]
    : [];

  const deckAtFrac = (sFrac: number): number => {
    const idx = Math.min(L - 1, Math.max(0, Math.floor(sFrac * L)));
    const [ttx, tty] = tileAt(idx);
    const f = Math.min(0.9999, Math.max(0, sFrac * L - idx));
    if (info.spanCoords) {
      return getRoadDeckHeightAt(mesh, tiles, ttx + 0.5, tty + 0.5, 'bridge');
    }
    const wx = info.diagAxis ? ttx + f : info.axis === 'EW' ? ttx + f : latCenter;
    const wz = info.diagAxis ? (info.diagAxis === 'NW_SE' ? tty + f : tty + 1 - f) : info.axis === 'NS' ? tty + f : latCenter;
    return getRoadDeckHeightAt(mesh, tiles, wx, wz, 'bridge');
  };

  const deckRef0 = deckAtFrac(hasTowers ? sT0 : 0.5);
  const deckRef1 = hasTowers ? deckAtFrac(sT1) : deckRef0;
  const deckRef = Math.max(deckRef0, deckRef1);
  const mainSpan = hasTowers ? (sT1 - sT0) * L : L;
  // Sweeping Hell Gate arch crown: scales naturally with span length, always clearing catenary overhead
  const archCrownH = Math.min(1.95, Math.max(0.92, 0.25 * mainSpan));
  const springDrop = hasTowers ? 0.16 : 0.02;
  const towerH = archCrownH + 0.36;
  const towerTopY = deckRef + towerH;

  // Lower parabolic steel arch rib & upper Hell Gate reverse-curved spandrel chord (parameterized by uArch in [-1, 1])
  const archLowerY = (s: number): number => {
    const mid = (sT0 + sT1) * 0.5;
    const half = Math.max(0.05, (sT1 - sT0) * 0.5);
    const u = Math.max(-1, Math.min(1, (s - mid) / half));
    return deckRef - springDrop + (archCrownH + springDrop) * (1 - u * u);
  };
  const archUpperY = (s: number): number => {
    const mid = (sT0 + sT1) * 0.5;
    const half = Math.max(0.05, (sT1 - sT0) * 0.5);
    const u = Math.max(-1, Math.min(1, (s - mid) / half));
    const low = archLowerY(s);
    // Hell Gate hallmark: deep truss depth near the stone towers (~0.42), sleek crown depth (~0.18), slight upward flare at tower portal
    const depth = 0.18 + 0.24 * u * u + (hasTowers ? 0.14 * Math.pow(Math.abs(u), 4) : 0);
    return low + depth;
  };

  const ptAlong = (u: number): { x: number; y: number; z: number; nx: number; nz: number } => {
    const clamped = Math.max(0, Math.min(1, u));
    const fMax = deckF.length - 1;
    const pos = clamped * fMax;
    const idx = Math.min(fMax - 1, Math.floor(pos));
    const frac = pos - idx;
    const a = deckF[idx];
    const b = deckF[idx + 1];
    let nx = a.nx + (b.nx - a.nx) * frac;
    let nz = a.nz + (b.nz - a.nz) * frac;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;
    return {
      x: a.x + (b.x - a.x) * frac,
      y: a.y + (b.y - a.y) * frac,
      z: a.z + (b.z - a.z) * frac,
      nx,
      nz,
    };
  };
  const archPt = (u: number, side: number, y: number): V3 => {
    const base = ptAlong(u);
    return [base.x + base.nx * side * archHalfOff, y, base.z + base.nz * side * archHalfOff];
  };

  // Emit twin spandrel-braced riveted steel arch ribs + web truss posts/diagonals + hangers on the main span [sT0, sT1]
  const tileS0 = info.indexInSpan / L;
  const tileS1 = (info.indexInSpan + 1) / L;
  const spanOverlap0 = Math.max(tileS0, sT0);
  const spanOverlap1 = Math.min(tileS1, sT1);
  if (spanOverlap1 - spanOverlap0 > 1e-4) {
    const ASEG = 6;
    const u0 = (spanOverlap0 - tileS0) * L;
    const u1 = (spanOverlap1 - tileS0) * L;
    for (let i = 0; i < ASEG; i++) {
      const f0 = i / ASEG;
      const f1 = (i + 1) / ASEG;
      const ua = u0 + (u1 - u0) * f0;
      const ub = u0 + (u1 - u0) * f1;
      const sa = (info.indexInSpan + ua) / L;
      const sb = (info.indexInSpan + ub) / L;
      const lowA = archLowerY(sa);
      const lowB = archLowerY(sb);
      const upA = archUpperY(sa);
      const upB = archUpperY(sb);
      const deckA = ptAlong(ua).y;
      const deckB = ptAlong(ub).y;

      for (const side of [-1, 1]) {
        const pLowA = archPt(ua, side, lowA);
        const pLowB = archPt(ub, side, lowB);
        const pUpA = archPt(ua, side, upA);
        const pUpB = archPt(ub, side, upB);
        // Heavy main parabolic arch rib & upper spandrel chord
        emitStrut3D(gMetal, pLowA, pLowB, 0.030, C.trussSteelDark);
        emitStrut3D(gMetal, pUpA, pUpB, 0.022, C.trussSteelLight);
        // Spandrel vertical post & alternating diagonal web strut
        emitStrut3D(gMetal, pLowA, pUpA, 0.013, C.trussSteel);
        if ((info.indexInSpan * ASEG + i) % 2 === 0) {
          emitStrut3D(gMetal, pLowA, pUpB, 0.011, C.trussSteel);
        } else {
          emitStrut3D(gMetal, pUpA, pLowB, 0.011, C.trussSteel);
        }
        // Vertical steel tension hanger suspending the deck girder where the arch rises above the deck
        if (i % 2 === 0 && lowA > deckA + 0.10) {
          emitStrut3D(gMetal, archPt(ua, side, deckA + 0.055), pLowA, 0.010, C.trussSteel);
        }
        // Under-deck spandrel strut where the arch rib springs below deck near the granite towers
        if (i % 2 === 0 && lowA < deckA - 0.06) {
          emitStrut3D(gMetal, pLowA, archPt(ua, side, deckA - 0.02), 0.012, C.trussSteelDark);
        }
      }

      // Overhead arched lateral cross-bracing & wind portals clearing the catenary wire
      const minClear = Math.max(deckA, deckB) + RAIL_HEAD_Y + RAIL_WIRE_H + 0.14;
      if (i % 2 === 0 && upA > minClear) {
        const uL = archPt(ua, -1, upA);
        const uR = archPt(ua, 1, upA);
        emitStrut3D(gMetal, uL, uR, 0.016, C.trussSteelLight);
        if (upB > minClear) {
          emitStrut3D(gMetal, uL, archPt(ub, 1, upB), 0.010, C.trussSteel);
          emitStrut3D(gMetal, uR, archPt(ub, -1, upB), 0.010, C.trussSteel);
        }
      }
      if (i % 2 === 0 && lowA > minClear) {
        emitStrut3D(gMetal, archPt(ua, -1, lowA), archPt(ua, 1, lowA), 0.014, C.trussSteelDark);
      }
    }
  } else {
    // Approach viaduct spans outside the stone towers: classic riveted deck-girder steel safety railings
    for (const side of [-1, 1]) {
      for (let i = 0; i < deckF.length - 1; i++) {
        const a = deckF[i];
        const b = deckF[i + 1];
        const pA: V3 = [a.x + a.nx * side * archHalfOff, a.y + 0.11, a.z + a.nz * side * archHalfOff];
        const pB: V3 = [b.x + b.nx * side * archHalfOff, b.y + 0.11, b.z + b.nz * side * archHalfOff];
        emitStrut3D(gMetal, pA, pB, 0.010, C.trussSteelLight);
        if (i % 2 === 0) {
          emitStrut3D(gMetal, [pA[0], a.y + 0.04, pA[2]], pA, 0.008, C.trussSteel);
        }
      }
    }
  }

  // Monumental Hell Gate dressed-granite masonry abutment towers flanking the main steel arch
  let hasTowerHere = false;
  for (let k = 0; k < towerTileIdx.length; k++) {
    if (towerTileIdx[k] !== info.indexInSpan) continue;
    hasTowerHere = true;
    const f = Math.min(0.9999, Math.max(0, (k === 0 ? sT0 : sT1) * L - info.indexInSpan));
    const tc = ptAlong(f);
    const txC = tc.x;
    const tzC = tc.z;
    const deckY = tc.y;
    const tRot = Math.atan2(tc.nx, -tc.nz);
    const pylonOff = archHalfOff + 0.09;
    const pylons: [number, number][] = [-1, 1].map((s) => [txC + tc.nx * s * pylonOff, tzC + tc.nz * s * pylonOff]);

    // Heavy stepped granite caisson piers rising from riverbed to deck
    for (const [lx, lz] of pylons) {
      const baseY = bridgeFootingBottomY(mesh, tiles, t, lx, lz);
      gSolid.box(lx, baseY, lz, 0.44, 0.24, 0.40, C.graniteDark, { rotY: tRot, noBottom: true });
      const shaftH = Math.max(0.06, deckY - 0.08 - (baseY + 0.24));
      gSolid.box(lx, baseY + 0.24, lz, 0.34, shaftH, 0.32, C.graniteTower, { top: C.graniteCap, rotY: tRot, noBottom: true });
    }
    // Granite cross-pier beam supporting the rail deck between the twin pylons
    gSolid.box(txC, deckY - 0.24, tzC, 0.36, 0.15, deckW + 0.38, C.graniteTower, { top: C.graniteCap, rotY: tRot });

    // Twin monumental granite masonry tower pylons rising above the arch springings
    const upperH = Math.max(0.75, towerTopY - deckY);
    for (const [lx, lz] of pylons) {
      gSolid.box(lx, deckY - 0.08, lz, 0.30, upperH * 0.48 + 0.08, 0.26, C.graniteTower, { top: C.graniteCap, rotY: tRot });
      gSolid.box(lx, deckY + upperH * 0.48, lz, 0.26, upperH * 0.34, 0.22, C.graniteTower, { top: C.graniteCap, rotY: tRot });
      gSolid.box(lx, deckY + upperH * 0.82, lz, 0.22, upperH * 0.18, 0.19, shade(C.graniteTower, 1.05), { top: C.graniteCap, rotY: tRot });
      // Stepped Beaux-Arts granite cornice cap & architectural lantern
      gSolid.box(lx, towerTopY, lz, 0.26, 0.055, 0.23, C.graniteCap, { rotY: tRot });
      gSolid.box(lx, towerTopY + 0.055, lz, 0.18, 0.05, 0.16, C.graniteDark, { rotY: tRot });
      gEmis.box(lx, towerTopY + 0.105, lz, 0.042, 0.042, 0.042, C.warmLamp, { e: 0.9 });
    }

    // Dressed-granite overhead portal lintel & parapet cornice clearing the rail catenary (deckY + 0.42)
    const portalClearY = deckY + 0.42;
    if (towerTopY > portalClearY + 0.14) {
      gSolid.box(txC, portalClearY, tzC, 0.26, 0.11, pylonOff * 2 - 0.14, C.graniteTower, { top: C.graniteCap, rotY: tRot });
      // Subtle keystone & cornice band on the masonry portal
      gSolid.box(txC, portalClearY + 0.11, tzC, 0.28, 0.03, pylonOff * 2 - 0.10, C.graniteCap, { rotY: tRot });
    }
  }

  // Emit ballast, double track & catenary portals for EVERY parallel track lane in the span
  for (let lane = 0; lane < latCount; lane++) {
    const laneCenter = info.latMin + 0.5 + lane;
    const laneTx = info.spanCoords || info.diagAxis ? tx : info.axis === 'NS' ? info.latMin + lane : tx;
    const laneTy = info.spanCoords || info.diagAxis ? ty : info.axis === 'EW' ? info.latMin + lane : ty;
    const laneTile = tiles[laneTy]?.[laneTx] ?? t;
    const lanePts = info.spanCoords || info.diagAxis ? deckPts : sampleBridgeTileLine(ctx, laneTx, laneTy, info, laneCenter, 4);
    const laneInfo = info.spanCoords || info.diagAxis ? info : getBridgeSpanInfo(tiles, laneTx, laneTy);
    emitRailBridgeTrackAndCatenary(ctx, laneTx, laneTy, laneTile, laneInfo, lanePts, !hasTowerHere, 0.34);
  }

  // Stone approach viaduct piers outside the main arch towers (or shore abutments on short bowstring arches)
  if (!hasTowerHere && !t.underCanal) {
    const p = deckPts[Math.floor(deckPts.length / 2)];
    const bot = bridgeFootingBottomY(mesh, tiles, t, p[0], p[2]);
    if (!hasTowers && (info.indexInSpan === 0 || info.indexInSpan === L - 1) && !info.isEndElevated) {
      emitBridgePier(gSolid, p[0], p[2], p[1] - 0.095, 0.28, deckW * 0.85, bot, rotY);
    } else if (hasTowers) {
      const s = (info.indexInSpan + 0.5) / L;
      if ((s < sT0 - 0.04 || s > sT1 + 0.04) && p[1] - bot > 0.32) {
        emitBridgePier(gSolid, p[0], p[2], p[1] - 0.095, 0.24, deckW * 0.78, bot, rotY);
      }
    }
  }
}

function emitRailBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const kind: BridgeKind = t.bridgeKind === 'drawbridge' ? 'steel_truss' : (t.bridgeKind ?? 'steel_truss');

  if (t.underCanal && t.elevation > 0) {
    emitCanalChannelUnderBridge(ctx, tx, ty, t);
  }

  if (kind === 'suspension') {
    emitRailHellGateArchTile(ctx, tx, ty, t, info);
    return;
  }

  const cg = getRailCurveGeom(t);
  let segs = 4;
  if (cg) {
    const tanDot = cg.tIn[0] * cg.tOut[0] + cg.tIn[1] * cg.tOut[1];
    const [k0, k1] = bezierEndCurvatures(cg);
    const maxEndK = Math.max(Math.abs(cg.curvature), Math.abs(k0), Math.abs(k1));
    segs = tanDot < 0.2 ? 32 : maxEndK > 2.0 ? 20 : 8;
  }
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, segs);
  switch (kind) {
    case 'wooden_trestle':
      emitRailWoodenTrestleTile(ctx, tx, ty, t, info, pts);
      return;
    case 'causeway':
      emitRailCausewayTile(ctx, tx, ty, t, info, pts);
      return;
    case 'stone_arch':
      emitRailStoneArchTile(ctx, tx, ty, t, info, pts);
      return;
    case 'steel_truss':
    default:
      emitRailSteelTrussTile(ctx, tx, ty, t, info, pts);
      return;
  }
}

function sampleCrossBridgeLine(
  ctx: ChunkBuildContext,
  tx: number,
  ty: number,
  info: BridgeSpanInfo,
  dir: 'EW' | 'NS' | 'NW_SE' | 'NE_SW',
  segs = 4
): V3[] {
  const { mesh, tiles } = ctx;
  const pts: V3[] = [];
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    const us = i === segs ? 1 - 1e-5 : u;
    const x = dir === 'NS' ? tx + 0.5 : tx + u;
    const z = dir === 'EW' ? ty + 0.5 : dir === 'NE_SW' ? ty + 1 - u : ty + u;
    const fx = dir === 'NS' ? 0.5 : us;
    const fz = dir === 'EW' ? 0.5 : dir === 'NE_SW' ? Math.max(1e-5, 1 - us) : us;
    pts.push([x, getBridgeDeckHeightWithInfo(mesh, tiles, tx, ty, fx, fz, info), z]);
  }
  return pts;
}

export function emitBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.structure === 'rail_bridge') {
    emitRailBridgeTile(ctx, tx, ty, t);
    return;
  }
  if (t.structure === 'drawbridge' || t.bridgeKind === 'drawbridge') {
    emitDrawbridgeTile(ctx, tx, ty, t);
    return;
  }
  const kind: BridgeKind = t.bridgeKind ?? 'stone_arch';
  switch (kind) {
    case 'suspension':
      emitSuspensionTile(ctx, tx, ty);
      break;
    case 'steel_truss':
      emitSteelTrussTile(ctx, tx, ty);
      break;
    case 'stone_arch':
      emitStoneArchTile(ctx, tx, ty);
      break;
    case 'causeway':
      emitCausewayTile(ctx, tx, ty);
      break;
    case 'wooden_trestle':
      emitWoodenTrestleTile(ctx, tx, ty);
      break;
  }
  if (t.structure === 'bridge' && t.hasRailCrossing) {
    const info = getBridgeSpanInfo(ctx.tiles, tx, ty);
    const topo = computeRoadTileTopology(ctx.tiles, tx, ty);
    const diagMask = rawRailDiagMask(ctx.tiles, tx, ty);
    const ewBoth = (topo.railMask & 10) === 10;
    const nsBoth = (topo.railMask & 5) === 5;
    let hasEW = ewBoth || ((topo.railMask & 10) !== 0 && (topo.railMask & 5) === 0);
    let hasNS = nsBoth || ((topo.railMask & 5) !== 0 && (topo.railMask & 10) === 0);
    const hasDiagNWSE = (diagMask & 10) !== 0;
    const hasDiagNESW = (diagMask & 5) !== 0;
    if (!hasEW && !hasNS && !hasDiagNWSE && !hasDiagNESW) {
      hasEW = info.axis === 'EW';
      hasNS = info.axis === 'NS';
    }
    const emitRails = (pts: V3[]): void => {
      for (const tOff of [-RAIL_TRACK_OFFSET, RAIL_TRACK_OFFSET]) {
        for (const g of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
          ctx.batches.metal.ribbon(pts, 0.018, C.railSteel, RAIL_HEAD_CROSSING_Y, tOff + g);
        }
      }
    };
    const rcg = getRailCurveGeom(t);
    if (rcg) {
      const railPts: V3[] = [];
      const segs = 6;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs;
        const mu = 1 - u;
        const lx = mu * mu * rcg.inPt[0] + 2 * mu * u * rcg.ctrlPt[0] + u * u * rcg.outPt[0];
        const lz = mu * mu * rcg.inPt[1] + 2 * mu * u * rcg.ctrlPt[1] + u * u * rcg.outPt[1];
        railPts.push([tx + lx, getBridgeDeckHeightWithInfo(ctx.mesh, ctx.tiles, tx, ty, lx, lz, info), ty + lz]);
      }
      emitRails(railPts);
    } else {
      if (hasEW) {
        emitRails(info.axis === 'EW' ? sampleBridgeTileLine(ctx, tx, ty, info, ty + 0.5, 4) : sampleCrossBridgeLine(ctx, tx, ty, info, 'EW'));
      }
      if (hasNS) {
        emitRails(info.axis === 'NS' ? sampleBridgeTileLine(ctx, tx, ty, info, tx + 0.5, 4) : sampleCrossBridgeLine(ctx, tx, ty, info, 'NS'));
      }
      if (hasDiagNWSE) emitRails(sampleCrossBridgeLine(ctx, tx, ty, info, 'NW_SE'));
      if (hasDiagNESW) emitRails(sampleCrossBridgeLine(ctx, tx, ty, info, 'NE_SW'));
    }
  }
}
