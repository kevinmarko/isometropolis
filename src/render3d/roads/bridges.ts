/**
 * All 10 BridgeKind archetypes (suspension, cable_stayed, steel_arch, cantilever_truss,
 * steel_truss, stone_arch, causeway, wooden_trestle, covered_bridge, drawbridge)
 * plus rail_bridge and canal drawbridges.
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
import { type DeckFrame, buildDeckFrames, emitSlopedBoxSoffit } from './elevated.ts';
import { DRAWBRIDGE_HINGE_U, drawbridgeLeafRun, drawbridgeLeafSeat } from '../dynamic/drawbridgeState.ts';
import { ledTag } from '../infraLights.ts'; // [feat-infra-lighting]
import { AVIATION_BEACON_EMIS } from '../materials3d.ts';
import {
  type BridgeSpanInfo,
  SUSP_TOWER_FRAC,
  bridgeTowerLayout,
  computeRoadTileTopology,
  getBridgeDeckHeightWithInfo,
  getBridgeSpanInfo,
  getRoadDeckHeightAt,
  rawRailDiagMask,
} from './splines.ts';
import { emitAcousticBarrierSpan, emitNoTrucksSign, emitSlopedCurb } from './surfaceRoads.ts';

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
  // Timber & Covered Bridge
  woodDeck: rgb('#8b5a2b'),
  woodBent: rgb('#693f1c'),
  woodRail: rgb('#9c6836'),
  barnRed: rgb('#9c332c'),
  barnRedDark: rgb('#7a241f'),
  cedarRoof: rgb('#5a4334'),
  cedarDark: rgb('#463226'),
  // Harbour Steel Arch (Sydney / Bayonne gunmetal blue-silver)
  archBlue: rgb('#54687d'),
  archBlueHi: rgb('#8297ad'),
  archBlueDark: rgb('#384654'),
  // Forth Cantilever Truss (oxide crimson steel)
  forthRed: rgb('#a63b2d'),
  forthRedHi: rgb('#c75243'),
  forthRedDark: rgb('#79271d'),
  // Cable-Stayed Harp Span (sleek architectural white concrete & silver cables)
  stayWhite: rgb('#e8edf2'),
  stayShade: rgb('#cdd6e0'),
  stayCable: rgb('#c5d0dc'),
  stayLed: rgb('#dceeff'),
  // [feat-infra-lighting] Tied-arch bowstring (teal ribs, white hangers) and the LED show line housing
  tiedTeal: rgb('#2e7f86'),
  tiedHi: rgb('#5fb0b6'),
  tiedDark: rgb('#1d4e55'),
  tiedBearing: rgb('#a7aeb6'),
  ledLit: rgb('#dceeff'),
  ledOff: rgb('#2a313a'),
  // [/feat-infra-lighting]
  // Rail
  ballast: rgb('#6a665f'), // [ad11] was #524e48: a near-black bed on the rail bridges
  tieWood: rgb('#6b4a2e'),
  railSteel: rgb('#dce2ea'),
  // Canal water under elevated drawbridge
  canalWater: rgb('#0e7490'),
  canalStone: rgb('#8d8980'),
  canalCoping: rgb('#d8d2c2'),
};

/** Emits a 3D strut/cable cylinder-like box between two 3D points `a` and `b`. */
function emitStrut3D(g: GeoBatch, a: V3, b: V3, radius: number, col: RGB, e = 0 /* [feat-infra-lighting] emissive tag */): void {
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
  g.quad(a0, a1, b1, b0, col, e);
  g.quad(a1, a2, b2, b1, dark, e);
  g.quad(a2, a3, b3, b2, dark, e);
  g.quad(a3, a0, b0, b3, col, e);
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

/** Fractions of the whole span (0..1) where the two Golden Gate-style towers stand (defined beside `bridgeTowerLayout`). */
export { SUSP_TOWER_FRAC };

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
  // Tower tiles come from the shared layout so boats (dynamic/transit.ts) steer around exactly these piers.
  const layout = bridgeTowerLayout('suspension', L, false)!;
  // [feat-infra-lighting] deck-edge LED show line (GPU animated; dark housing when the tile is unpowered)
  emitBridgeLedEdge(ctx, deckF, deckW, info.indexInSpan, t?.powered !== false, 1);
  // [/feat-infra-lighting]
  const hasTowers = L >= 5;
  const sT0 = layout.fracs[0];
  const sT1 = layout.fracs[layout.fracs.length - 1];
  const towerTileIdx = layout.tiles;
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
      // String of small warm lights along the main cable (electric: off when unpowered).
      if (t?.powered !== false) {
        gEmis.box(b[0], b[1] + 0.016, b[2], 0.032, 0.032, 0.032, C.cableLight, { e: 2.68 });
      }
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
      if (t?.powered !== false) {
        gEmis.box(lx, towerTopY + 0.03, lz, 0.04, 0.04, 0.04, C.beaconRed, { e: AVIATION_BEACON_EMIS });
      }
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
    if (layout.pierTiles.includes(info.indexInSpan)) {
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
  // [gfxRoads] Night identity: the long bridges beside it carry LED lines and this one stood dark. Same deck-edge line,
  // plus a light line along the top of each arch rib (the rib is what the eye follows over the water at night).
  const powered = tiles[ty]?.[tx]?.powered !== false;
  const spanKey = bridgeSpanKey(info, tx, ty);
  // Calm shows for a classic steel arch (slow cool pulse or warm marquee, never the rainbow chase): the rib is the
  // largest lit shape on the water, so a rainbow chase read as a nightclub next to the other bridges.
  const archMode = spanKey % 2 === 0 ? 1 : 2;
  // (dropped 0.062 instead of 0.04: where the ribs run at deck level near the arch feet, their undersides share the 0.04 plane)
  emitBridgeLedEdge(ctx, deckF, deckW, info.indexInSpan, powered, archMode === 1 ? 2 : 1, 0.062);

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
      // light line only where the rib has left the deck, so it never runs along the approach
      if (ribL[i][1] > deckF[i].y + 0.08 && ribL[i + 1][1] > deckF[i + 1].y + 0.08) {
        const cell = info.indexInSpan * (deckF.length - 1) + i;
        emitRibLedLine(ctx, ribL[i], ribL[i + 1], 0.05, powered, archMode, cell);
        emitRibLedLine(ctx, ribR[i], ribR[i + 1], 0.05, powered, archMode, cell);
      }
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

function emitCanalChannelUnderBridge(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, roadAxis?: 'EW' | 'NS'): void {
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
  // A bank the road crosses would stand proud of the deck as a kerb across both lanes (the road meets the tile edge at
  // ground level), so it is sunk under the road. The drawbridge's tower plinths close the corners.
  const bank = (bx: number, bz: number, sx: number, sz: number, crossed: boolean): void => {
    gSolid.box(bx, wallBot, bz, sx, (crossed ? baseY + 0.004 : wallTop) - wallBot, sz, C.canalStone, { top: C.canalCoping });
  };
  if ((m & 1) === 0) bank(cx, ty + 0.06, 1.0, 0.12, roadAxis === 'NS');
  if ((m & 4) === 0) bank(cx, ty + 0.94, 1.0, 0.12, roadAxis === 'NS');
  if ((m & 8) === 0) bank(tx + 0.06, cz, 0.12, 1.0, roadAxis === 'EW');
  if ((m & 2) === 0) bank(tx + 0.94, cz, 0.12, 1.0, roadAxis === 'EW');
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
    emitCanalChannelUnderBridge(ctx, tx, ty, t, info.axis);
  }

  // Twin stone/masonry operator towers on piers at outer span ends (mirrored on both ends for 1-tile drawbridge)
  const emitTowerAt = (px: number, pz: number): void => {
    const bot = t.elevation > 0 ? tileBaseY(t) - 0.12 : WATER_Y - 0.18;
    const pierH = deckY - bot;
    gSolid.box(px, bot, pz, 0.16, pierH, 0.16, C.stoneDark, { top: C.stoneLight });
    gSolid.box(px, deckY, pz, 0.13, 0.36, 0.13, C.stoneMid, { top: C.stoneLight });
    gSolid.hipRoof(px, deckY + 0.36, pz, 0.16, 0.16, 0.10, C.slateRoof);
    if (t.powered !== false) {
      gEmis.box(px, deckY + 0.24, pz, 0.14, 0.06, 0.075, C.warmLamp, { e: 2.65 });
      gEmis.box(px, deckY + 0.47, pz, 0.032, 0.032, 0.032, isOpen ? C.beaconRed : C.warmLamp, { e: 2.72 });
    } else {
      gSolid.box(px, deckY + 0.24, pz, 0.14, 0.06, 0.075, C.slateRoof);
    }
  };

  if (info.indexInSpan === 0 || info.spanLen === 1) {
    const ax = info.axis === 'EW' ? tx + 0.08 : cx;
    const az = info.axis === 'NS' ? ty + 0.08 : cz;
    emitTowerAt(ax + (info.axis === 'EW' ? 0 : 0.46), az + (info.axis === 'NS' ? 0 : 0.46));
    emitTowerAt(ax - (info.axis === 'EW' ? 0 : 0.46), az - (info.axis === 'NS' ? 0 : 0.46));
  }
  if (info.indexInSpan === info.spanLen - 1) {
    const ax = info.axis === 'EW' ? tx + 0.92 : cx;
    const az = info.axis === 'NS' ? ty + 0.92 : cz;
    emitTowerAt(ax + (info.axis === 'EW' ? 0 : 0.46), az + (info.axis === 'NS' ? 0 : 0.46));
    emitTowerAt(ax - (info.axis === 'EW' ? 0 : 0.46), az - (info.axis === 'NS' ? 0 : 0.46));
  }

  // Bascule leaves: flat when closed, pivoted ~52° open when drawbridgeOpen === true
  const leafSides: Array<-1 | 1> = [];
  if (info.spanLen === 1 || (info.spanLen % 2 === 1 && info.indexInSpan === Math.floor(info.spanLen / 2))) {
    leafSides.push(-1, 1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2 - 1) {
    // Left/start side of central opening: hinge at -0.38 (s = +1) rising toward center gap
    leafSides.push(1);
  } else if (info.spanLen % 2 === 0 && info.indexInSpan === info.spanLen / 2) {
    // Right/end side of central opening: hinge at +0.38 (s = -1) rising toward center gap
    leafSides.push(-1);
  }
  // When the live 3D renderer drives animated bascule leaves & traffic gates via KineticInfra3D,
  // emit flush abutment deck aprons from ±0.50 to ±0.38 on each hinge side (zero slit behind raised leaves)
  // and omit static leaf slabs (keeping canal channel, piers, masonry operator towers & approach decks).
  if (ctx.dynamicDrawbridgeLeaves && leafSides.length > 0) {
    const apronAsphalt = rgb('#495059');
    const isEW = info.axis === 'EW';
    const deckYAt = (u: number): number =>
      getBridgeDeckHeightWithInfo(ctx.mesh, tiles, tx, ty, isEW ? 0.5 + u : 0.5, isEW ? 0.5 : 0.5 + u, info);
    for (const s of leafSides) {
      // Fixed approach apron from the tile edge to the hinge, sloped to meet the road on short bridges
      const seat = drawbridgeLeafSeat(deckYAt, s, drawbridgeLeafRun(leafSides.length));
      const at = (u: number, y: number): V3 => (isEW ? [cx + u, y, cz] : [cx, y, cz + u]);
      const apron = [at(-0.5 * s, seat.edgeY), at(-DRAWBRIDGE_HINGE_U * s, seat.hingeY)];
      emitSlopedBoxSoffit(gSolid, apron, 0.74, 0.044, C.steelDark, -0.002);
      // Matte asphalt matching surfaceRoads.ts (#495059)
      gGround.ribbon(apron, 0.64, apronAsphalt, 0.004);
      // Raised steel/stone curb shoulders supporting traffic barrier pedestals at lat = +-0.345
      for (const sg of [-1, 1]) {
        emitSlopedCurb(gSolid, apron, sg * 0.345, 0.02, -0.002, 0.05, C.steelMid, C.steelLight);
      }
    }
    return;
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
  const layout = bridgeTowerLayout('suspension', L, true)!;
  const towerTileIdx = layout.tiles;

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
      if (t?.powered !== false) {
        gEmis.box(lx, towerTopY + 0.105, lz, 0.042, 0.042, 0.042, C.warmLamp, { e: 2.65 });
      }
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
    const isPierTile = layout.pierTiles.includes(info.indexInSpan);
    if (!hasTowers && isPierTile && !info.isEndElevated) {
      emitBridgePier(gSolid, p[0], p[2], p[1] - 0.095, 0.28, deckW * 0.85, bot, rotY);
    } else if (hasTowers) {
      if (isPierTile && p[1] - bot > 0.32) {
        emitBridgePier(gSolid, p[0], p[2], p[1] - 0.095, 0.24, deckW * 0.78, bot, rotY);
      }
    }
  }
}

/**
 * 1. Timber Covered Bridge (New England / Kissing Bridge): barn-red planked walls, pitched cedar
 * gable roof, white portal trim, cut-stone river piers, and warm amber lantern windows at night.
 */
function emitCoveredBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = t?.curveGeom;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);
  const deckW = 0.86;
  const wallHalf = 0.41;
  const wallH = 0.29;
  const ridgeH = 0.49;
  const eaveHalf = 0.47;

  // Heavy timber stringers & plank roadway deck
  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.07, C.woodBent, -0.005);
  gGround.ribbon(pts, 0.72, C.woodDeck, 0);
  emitSlopedCurb(gSolid, pts, 0.37, 0.04, -0.004, 0.04, C.woodBent, C.woodRail, cg?.tIn, cg?.tOut, Boolean(cg));
  emitSlopedCurb(gSolid, pts, -0.37, 0.04, -0.004, 0.04, C.woodBent, C.woodRail, cg?.tIn, cg?.tOut, Boolean(cg));

  // Continuous barn-red enclosed side walls, white fascia eaves & steep pitched cedar gable roof
  for (let i = 0; i < deckF.length - 1; i++) {
    const a = deckF[i];
    const b = deckF[i + 1];
    for (const side of [-1, 1]) {
      const aBot: V3 = [a.x + a.nx * side * wallHalf, a.y, a.z + a.nz * side * wallHalf];
      const bBot: V3 = [b.x + b.nx * side * wallHalf, b.y, b.z + b.nz * side * wallHalf];
      const aTop: V3 = [a.x + a.nx * side * wallHalf, a.y + wallH, a.z + a.nz * side * wallHalf];
      const bTop: V3 = [b.x + b.nx * side * wallHalf, b.y + wallH, b.z + b.nz * side * wallHalf];
      // Outer & inner side boarding (barn red)
      if (side > 0) {
        gSolid.quad(aBot, bBot, bTop, aTop, C.barnRed);
        gSolid.quad(bBot, aBot, aTop, bTop, C.barnRedDark);
      } else {
        gSolid.quad(bBot, aBot, aTop, bTop, C.barnRed);
        gSolid.quad(aBot, bBot, bTop, aTop, C.barnRedDark);
      }
      // Pitched cedar gable roof slope with generous overhang eaves
      const aEave: V3 = [a.x + a.nx * side * eaveHalf, a.y + wallH - 0.015, a.z + a.nz * side * eaveHalf];
      const bEave: V3 = [b.x + b.nx * side * eaveHalf, b.y + wallH - 0.015, b.z + b.nz * side * eaveHalf];
      const aRidge: V3 = [a.x, a.y + ridgeH, a.z];
      const bRidge: V3 = [b.x, b.y + ridgeH, b.z];
      if (side > 0) {
        gSolid.quad(aEave, bEave, bRidge, aRidge, C.cedarRoof);
        gSolid.quad(bEave, aEave, aRidge, bRidge, C.cedarDark);
      } else {
        gSolid.quad(bEave, aEave, aRidge, bRidge, shade(C.cedarRoof, 0.92));
        gSolid.quad(aEave, bEave, bRidge, aRidge, C.cedarDark);
      }
    }
    // Crisp white timber roof ridge cap
    emitStrut3D(gSolid, [a.x, a.y + ridgeH + 0.008, a.z], [b.x, b.y + ridgeH + 0.008, b.z], 0.016, C.white);
  }

  // Side clerestory window cutouts glowing warm amber lantern light at night
  for (const wIdx of [1, deckF.length - 2]) {
    if (wIdx <= 0 || wIdx >= deckF.length - 1) continue;
    const f = deckF[wIdx];
    for (const side of [-1, 1]) {
      const wx = f.x + f.nx * side * (wallHalf + 0.008);
      const wz = f.z + f.nz * side * (wallHalf + 0.008);
      gSolid.box(wx, f.y + 0.145, wz, 0.13, 0.09, 0.018, C.white, { rotY });
      if (t?.powered !== false) {
        gEmis.box(wx + f.nx * side * 0.005, f.y + 0.155, wz + f.nz * side * 0.005, 0.095, 0.068, 0.012, C.warmLamp, { e: 2.62, rotY });
      } else {
        gEmis.box(wx + f.nx * side * 0.005, f.y + 0.155, wz + f.nz * side * 0.005, 0.095, 0.068, 0.012, C.warmLamp, { e: 2.42, rotY });
      }
    }
  }

  // White timber entrance portal gable frames & hanging brass lantern at span ends
  const L = Math.max(1, info.spanLen);
  // One portal per span end: the start portal on tile 0's near edge, the end portal on tile L-1's far edge
  // (a one-tile bridge gets both).
  for (const [isEndHere, endIdx] of [
    [info.indexInSpan === 0, 0],
    [info.indexInSpan === L - 1, deckF.length - 1],
  ] as const) {
    if (!isEndHere) continue;
    const ef = deckF[endIdx];
    const fL: V3 = [ef.x - ef.nx * eaveHalf, ef.y + wallH - 0.01, ef.z - ef.nz * eaveHalf];
    const fR: V3 = [ef.x + ef.nx * eaveHalf, ef.y + wallH - 0.01, ef.z + ef.nz * eaveHalf];
    const fTop: V3 = [ef.x, ef.y + ridgeH + 0.008, ef.z];
    emitStrut3D(gSolid, fL, fTop, 0.022, C.white);
    emitStrut3D(gSolid, fR, fTop, 0.022, C.white);
    emitStrut3D(gSolid, [ef.x - ef.nx * wallHalf, ef.y + wallH - 0.01, ef.z - ef.nz * wallHalf], [ef.x + ef.nx * wallHalf, ef.y + wallH - 0.01, ef.z + ef.nz * wallHalf], 0.024, C.white);
    // Triangular barn-red gable tympanum above the roadway clearance portal
    gSolid.tri(fL, fR, fTop, C.barnRed);
    gSolid.tri(fR, fL, fTop, C.barnRedDark);
    // Hanging warm brass portal lantern (electric when powered, dim oil flame when unpowered)
    gEmis.box(ef.x, ef.y + wallH - 0.03, ef.z, 0.036, 0.036, 0.036, C.warmLamp, { e: t?.powered !== false ? 2.65 : 2.48 });
  }

  // Cut-stone river piers every 2 tiles & shore abutments at ends
  const midP = pts[Math.floor(pts.length / 2)];
  const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
  if (info.indexInSpan === 0 || info.indexInSpan === L - 1 || info.indexInSpan % 2 === 1) {
    const h = midP[1] - 0.075 - bot;
    if (h > 0.03) {
      gSolid.box(midP[0], bot, midP[2], 0.24, h, 0.86, C.stoneMid, { top: C.stoneLight, noBottom: true, rotY });
      gSolid.box(midP[0], bot, midP[2], 0.30, 0.16, 0.92, C.stoneDark, { noBottom: true, rotY });
    }
  }
}

/**
 * 2. Harbour Steel Through-Arch Bridge (Sydney Harbour / Bayonne): twin-chord parabolic gunmetal-blue
 * steel compression arch with radial lattice bracing, vertical tension hangers & stepped Art-Deco granite
 * abutment pylons. Supports 1-wide & 2-wide spans for BOTH roads and heavy rail!
 */
function emitSteelArchTile(ctx: ChunkBuildContext, tx: number, ty: number, isRail: boolean): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = isRail ? getRailCurveGeom(t) : t?.curveGeom;
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const archHalfOff = latCount >= 2 ? 0.91 : 0.43;
  const EW = info.axis === 'EW';
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);

  // Deck soffit + road markings OR rail ballast/double-track/catenary
  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.095, C.archBlueDark, -0.005);
  if (!isRail) {
    gGround.ribbon(pts, deckW, C.asphalt, 0);
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.06, -0.005, 0.06, C.archBlue, C.archBlueHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.06, -0.005, 0.06, C.archBlue, C.archBlueHi, cg?.tIn, cg?.tOut, Boolean(cg));
    if (latCount >= 2) {
      emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.06, C.concreteLight, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46, cg?.s0 ?? 0);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46, cg?.s0 ?? 0);
    } else {
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
    }
  } else {
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.065, C.archBlueDark, C.archBlueHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.065, C.archBlueDark, C.archBlueHi, cg?.tIn, cg?.tOut, Boolean(cg));
  }

  const L = Math.max(1, info.spanLen);
  // Pylon / pier tiles come from the shared layout so boats (dynamic/transit.ts) steer around exactly these piers.
  const layout = bridgeTowerLayout('steel_arch', L, isRail)!;
  const hasPylons = L >= 5;
  const sT0 = hasPylons ? layout.fracs[0] : 0.0;
  const sT1 = hasPylons ? layout.fracs[1] : 1.0;
  const pylonTileIdx = layout.tiles;
  const deckRef = pts[Math.floor(pts.length / 2)][1];
  const archRise = Math.min(1.85, Math.max(0.85, 0.17 * L));
  const crownDepth = 0.19;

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
    return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac, z: a.z + (b.z - a.z) * frac, nx: nx / nl, nz: nz / nl };
  };
  const archPt = (u: number, side: number, y: number): V3 => {
    const bp = ptAlong(u);
    return [bp.x + bp.nx * side * archHalfOff, y, bp.z + bp.nz * side * archHalfOff];
  };

  // Twin concentric Sydney Harbour-style parabolic arch ribs across [sT0, sT1]
  const tileS0 = info.indexInSpan / L;
  const tileS1 = (info.indexInSpan + 1) / L;
  const ov0 = Math.max(tileS0, sT0);
  const ov1 = Math.min(tileS1, sT1);
  if (ov1 - ov0 > 1e-4) {
    const ASEG = 6;
    const u0 = (ov0 - tileS0) * L;
    const u1 = (ov1 - tileS0) * L;
    const lowArchY = (s: number, dy: number): number => {
      const tNorm = ((s - sT0) / Math.max(0.1, sT1 - sT0)) * 2 - 1; // -1..1
      return dy - 0.12 + (archRise + 0.12) * (1 - tNorm * tNorm);
    };
    const upArchY = (s: number, dy: number): number => {
      const tNorm = ((s - sT0) / Math.max(0.1, sT1 - sT0)) * 2 - 1;
      const depth = crownDepth + 0.22 * tNorm * tNorm;
      return lowArchY(s, dy) + depth;
    };
    for (let i = 0; i < ASEG; i++) {
      const ua = u0 + (u1 - u0) * (i / ASEG);
      const ub = u0 + (u1 - u0) * ((i + 1) / ASEG);
      const sa = (info.indexInSpan + ua) / L;
      const sb = (info.indexInSpan + ub) / L;
      const dA = ptAlong(ua).y;
      const dB = ptAlong(ub).y;
      const lA = lowArchY(sa, dA);
      const lB = lowArchY(sb, dB);
      const uAy = upArchY(sa, dA);
      const uBy = upArchY(sb, dB);

      for (const side of [-1, 1]) {
        const pLA = archPt(ua, side, lA);
        const pLB = archPt(ub, side, lB);
        const pUA = archPt(ua, side, uAy);
        const pUB = archPt(ub, side, uBy);
        emitStrut3D(gMetal, pLA, pLB, 0.032, C.archBlueDark);
        emitStrut3D(gMetal, pUA, pUB, 0.025, C.archBlueHi);
        emitStrut3D(gMetal, pLA, pUA, 0.013, C.archBlue);
        if ((info.indexInSpan * ASEG + i) % 2 === 0) emitStrut3D(gMetal, pLA, pUB, 0.011, C.archBlue);
        else emitStrut3D(gMetal, pUA, pLB, 0.011, C.archBlue);
        // Vertical tension hangers suspending the deck
        if (i % 2 === 0 && lA > dA + 0.09) {
          emitStrut3D(gMetal, archPt(ua, side, dA + 0.055), pLA, 0.01, C.archBlueHi);
          // Warm architectural arch rib accent lamp (electric: off when unpowered)
          if (t?.powered !== false) {
            gEmis.box(pUA[0], pUA[1] + 0.022, pUA[2], 0.028, 0.028, 0.028, C.cableLight, { e: 2.68 });
          }
        }
      }
      // Overhead K/X wind bracing where arch clears vehicles/catenary
      const clearY = Math.max(dA, dB) + (isRail ? RAIL_HEAD_Y + RAIL_WIRE_H + 0.14 : 0.34);
      if (i % 2 === 0 && uAy > clearY) {
        const uL = archPt(ua, -1, uAy);
        const uR = archPt(ua, 1, uAy);
        emitStrut3D(gMetal, uL, uR, 0.017, C.archBlueHi);
        if (uBy > clearY) {
          emitStrut3D(gMetal, uL, archPt(ub, 1, uBy), 0.011, C.archBlue);
          emitStrut3D(gMetal, uR, archPt(ub, -1, uBy), 0.011, C.archBlue);
        }
      }
    }
  }

  // Monumental stepped Art-Deco granite abutment pylon towers (Sydney Harbour style!)
  let hasPylonHere = false;
  for (let k = 0; k < pylonTileIdx.length; k++) {
    if (pylonTileIdx[k] !== info.indexInSpan) continue;
    hasPylonHere = true;
    const f = Math.min(0.9999, Math.max(0, (k === 0 ? sT0 : sT1) * L - info.indexInSpan));
    const tc = ptAlong(f);
    const tRot = Math.atan2(tc.nx, -tc.nz);
    const pyOff = archHalfOff + 0.12;
    const pyTop = tc.y + Math.max(0.82, archRise * 0.68);
    for (const side of [-1, 1]) {
      const px = tc.x + tc.nx * side * pyOff;
      const pz = tc.z + tc.nz * side * pyOff;
      const baseY = t ? bridgeFootingBottomY(mesh, tiles, t, px, pz) : WATER_Y - 0.18;
      gSolid.box(px, baseY, pz, 0.42, Math.max(0.1, tc.y - 0.08 - baseY), 0.36, C.graniteDark, { top: C.graniteCap, rotY: tRot, noBottom: true });
      const uH = pyTop - tc.y;
      gSolid.box(px, tc.y - 0.08, pz, 0.30, uH * 0.6 + 0.08, 0.28, C.graniteTower, { top: C.graniteCap, rotY: tRot });
      gSolid.box(px, tc.y + uH * 0.6, pz, 0.24, uH * 0.4, 0.22, shade(C.graniteTower, 1.06), { top: C.graniteCap, rotY: tRot });
      gSolid.box(px, pyTop, pz, 0.28, 0.05, 0.26, C.graniteCap, { rotY: tRot });
      if (t?.powered !== false) {
        gEmis.box(px, pyTop + 0.05, pz, 0.045, 0.045, 0.045, C.warmLamp, { e: 2.65 });
      }
    }
    gSolid.box(tc.x, tc.y - 0.22, tc.z, 0.34, 0.13, deckW + 0.38, C.graniteTower, { top: C.graniteCap, rotY: tRot });
  }

  // Approach piers outside main arch
  if (!hasPylonHere && !(t?.underCanal)) {
    const midP = pts[Math.floor(pts.length / 2)];
    if (layout.pierTiles.includes(info.indexInSpan)) {
      const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
      emitBridgePier(gSolid, midP[0], midP[2], midP[1] - 0.095, 0.24, deckW * 0.82, bot, rotY);
    }
  }

  if (isRail && t) {
    for (let lane = 0; lane < latCount; lane++) {
      const laneCenter = info.latMin + 0.5 + lane;
      const laneTx = info.spanCoords || info.diagAxis ? tx : info.axis === 'NS' ? info.latMin + lane : tx;
      const laneTy = info.spanCoords || info.diagAxis ? ty : EW ? info.latMin + lane : ty;
      const laneTile = tiles[laneTy]?.[laneTx] ?? t;
      const lanePts = info.spanCoords || info.diagAxis ? pts : sampleBridgeTileLine(ctx, laneTx, laneTy, info, laneCenter, 4);
      const laneInfo = info.spanCoords || info.diagAxis ? info : getBridgeSpanInfo(tiles, laneTx, laneTy);
      emitRailBridgeTrackAndCatenary(ctx, laneTx, laneTy, laneTile, laneInfo, lanePts, !hasPylonHere, 0.34);
    }
  }
  void deckRef;
}

/**
 * 3. Forth Cantilever Steel Truss Bridge: iconic oxide-crimson diamond-profile steel cantilever towers
 * rising over granite river piers and tapering outward to a suspended center span. Supports roads & rail!
 */
function emitCantileverTrussTile(ctx: ChunkBuildContext, tx: number, ty: number, isRail: boolean): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = isRail ? getRailCurveGeom(t) : t?.curveGeom;
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const trussHalf = latCount >= 2 ? 0.91 : 0.43;
  const EW = info.axis === 'EW';
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.095, C.forthRedDark, -0.005);
  if (!isRail) {
    gGround.ribbon(pts, deckW, C.asphalt, 0);
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.06, -0.005, 0.06, C.forthRed, C.forthRedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.06, -0.005, 0.06, C.forthRed, C.forthRedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    if (latCount >= 2) {
      emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.06, C.concreteLight, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46, cg?.s0 ?? 0);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46, cg?.s0 ?? 0);
    } else {
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
    }
  } else {
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.065, C.forthRedDark, C.forthRedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.065, C.forthRedDark, C.forthRedHi, cg?.tIn, cg?.tOut, Boolean(cg));
  }

  const L = Math.max(1, info.spanLen);
  // Tower / pier tiles come from the shared layout so boats (dynamic/transit.ts) steer around exactly these piers.
  const layout = bridgeTowerLayout('cantilever_truss', L, isRail)!;
  const twoTowers = L >= 5;
  const towerSs = layout.fracs;
  const towerTileIdx = layout.tiles;
  const peakH = Math.min(1.65, Math.max(0.95, 0.18 * L));
  const minH = isRail ? 0.36 : 0.30;

  // Dramatic Forth-Bridge cantilever height profile: towering diamonds at towerSs, sleek suspended truss between
  const topChordH = (s: number): number => {
    let best = minH;
    const reach = twoTowers ? 0.22 : 0.46;
    for (const ts of towerSs) {
      const d = Math.abs(s - ts);
      if (d < reach) {
        const k = 1 - d / reach;
        const h = minH + (peakH - minH) * (0.25 * k + 0.75 * k * k);
        if (h > best) best = h;
      }
    }
    return best;
  };
  const haunchDepth = (s: number): number => {
    let best = 0;
    const reach = twoTowers ? 0.16 : 0.34;
    for (const ts of towerSs) {
      const d = Math.abs(s - ts);
      if (d < reach) {
        const k = 1 - d / reach;
        const h = 0.28 * k * k;
        if (h > best) best = h;
      }
    }
    return best;
  };

  for (let i = 0; i < deckF.length - 1; i++) {
    const a = deckF[i];
    const b = deckF[i + 1];
    const uA = i / Math.max(1, deckF.length - 1);
    const uB = (i + 1) / Math.max(1, deckF.length - 1);
    const sA = (info.indexInSpan + uA) / L;
    const sB = (info.indexInSpan + uB) / L;
    const hA = topChordH(sA);
    const hB = topChordH(sB);
    const haA = haunchDepth(sA);
    const haB = haunchDepth(sB);

    for (const side of [-1, 1]) {
      const bA: V3 = [a.x + a.nx * side * trussHalf, a.y + 0.055, a.z + a.nz * side * trussHalf];
      const bB: V3 = [b.x + b.nx * side * trussHalf, b.y + 0.055, b.z + b.nz * side * trussHalf];
      const tA: V3 = [a.x + a.nx * side * trussHalf, a.y + hA, a.z + a.nz * side * trussHalf];
      const tB: V3 = [b.x + b.nx * side * trussHalf, b.y + hB, b.z + b.nz * side * trussHalf];
      // Heavy tubular oxide-crimson top chord, deck chord, vertical posts & X-diagonals
      emitStrut3D(gMetal, tA, tB, 0.032, C.forthRedHi);
      emitStrut3D(gMetal, bA, bB, 0.022, C.forthRedDark);
      emitStrut3D(gMetal, bA, tA, 0.016, C.forthRed);
      emitStrut3D(gMetal, bA, tB, 0.015, C.forthRed);
      emitStrut3D(gMetal, tA, bB, 0.013, C.forthRedDark);
      // Signature Forth under-deck curved compression haunch bracing toward piers
      if (haA > 0.02 || haB > 0.02) {
        const uA3: V3 = [a.x + a.nx * side * trussHalf, a.y - 0.09 - haA, a.z + a.nz * side * trussHalf];
        const uB3: V3 = [b.x + b.nx * side * trussHalf, b.y - 0.09 - haB, b.z + b.nz * side * trussHalf];
        emitStrut3D(gMetal, uA3, uB3, 0.024, C.forthRedDark);
        emitStrut3D(gMetal, uA3, bA, 0.013, C.forthRed);
      }
    }
    // Overhead lateral cross-portal bracing clearing traffic/catenary
    const clearH = isRail ? RAIL_HEAD_Y + RAIL_WIRE_H + 0.14 : 0.30;
    if (i % 2 === 0 && hA >= clearH) {
      const pL: V3 = [a.x - a.nx * trussHalf, a.y + hA, a.z - a.nz * trussHalf];
      const pR: V3 = [a.x + a.nx * trussHalf, a.y + hA, a.z + a.nz * trussHalf];
      emitStrut3D(gMetal, pL, pR, 0.02, C.forthRedHi);
    }
  }

  // Heavy circular granite caisson piers & aviation crown beacons at cantilever peaks
  let hasTowerHere = false;
  for (let k = 0; k < towerTileIdx.length; k++) {
    if (towerTileIdx[k] !== info.indexInSpan) continue;
    hasTowerHere = true;
    const midP = pts[Math.floor(pts.length / 2)];
    const f = deckF[Math.floor(deckF.length / 2)];
    const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
    for (const side of [-1, 1]) {
      const px = f.x + f.nx * side * (trussHalf + 0.04);
      const pz = f.z + f.nz * side * (trussHalf + 0.04);
      const h = Math.max(0.08, f.y - 0.08 - bot);
      gSolid.cylinder(px, bot, pz, 0.19, h, C.graniteTower, 10, 0.16, C.graniteCap);
      gSolid.cylinder(px, bot, pz, 0.24, 0.18, C.graniteDark, 10);
      // Heavy inclined cantilever tower crown & red aviation beacon
      gMetal.box(px, f.y + peakH - 0.04, pz, 0.12, 0.08, 0.12, C.forthRedDark, { rotY });
      if (t?.powered !== false) {
        gEmis.box(px, f.y + peakH + 0.05, pz, 0.04, 0.04, 0.04, C.beaconRed, { e: AVIATION_BEACON_EMIS });
      }
    }
    gSolid.box(f.x, f.y - 0.24, f.z, 0.30, 0.14, deckW + 0.26, C.graniteTower, { top: C.graniteCap, rotY });
  }
  if (!hasTowerHere && !(t?.underCanal) && layout.pierTiles.includes(info.indexInSpan)) {
    const midP = pts[Math.floor(pts.length / 2)];
    const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
    emitBridgePier(gSolid, midP[0], midP[2], midP[1] - 0.095, 0.28, deckW * 0.86, bot, rotY);
  }

  if (isRail && t) {
    for (let lane = 0; lane < latCount; lane++) {
      const laneCenter = info.latMin + 0.5 + lane;
      const laneTx = info.spanCoords || info.diagAxis ? tx : info.axis === 'NS' ? info.latMin + lane : tx;
      const laneTy = info.spanCoords || info.diagAxis ? ty : EW ? info.latMin + lane : ty;
      const laneTile = tiles[laneTy]?.[laneTx] ?? t;
      const lanePts = info.spanCoords || info.diagAxis ? pts : sampleBridgeTileLine(ctx, laneTx, laneTy, info, laneCenter, 4);
      const laneInfo = info.spanCoords || info.diagAxis ? info : getBridgeSpanInfo(tiles, laneTx, laneTy);
      emitRailBridgeTrackAndCatenary(ctx, laneTx, laneTy, laneTile, laneInfo, lanePts, !hasTowerHere, 0.34);
    }
  }
}

/**
 * 4. Cable-Stayed Harp Span (Zakim / Millau / Erasmus): soaring sculpted white concrete diamond A-frame
 * pylons with crisp symmetrical fans of taut silver stay cables radiating directly to an aerodynamic
 * box-girder deck, crowned by architectural LED uplighting & red aviation beacons. Supports roads & rail!
 */
function emitCableStayedTile(ctx: ChunkBuildContext, tx: number, ty: number, isRail: boolean): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = isRail ? getRailCurveGeom(t) : t?.curveGeom;
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const edgeOff = latCount >= 2 ? 0.90 : 0.42;
  const EW = info.axis === 'EW';
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);

  // Sleek aerodynamic white/silver box-girder deck
  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.085, C.stayShade, -0.005);
  if (!isRail) {
    gGround.ribbon(pts, deckW, C.asphalt, 0);
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.028, 0.055, -0.005, 0.055, C.stayShade, C.stayWhite, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.028), 0.055, -0.005, 0.055, C.stayShade, C.stayWhite, cg?.tIn, cg?.tOut, Boolean(cg));
    if (latCount >= 2) {
      emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.06, C.stayShade, C.stayWhite, cg?.tIn, cg?.tOut, Boolean(cg));
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46, cg?.s0 ?? 0);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46, cg?.s0 ?? 0);
    } else {
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
    }
  } else {
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.06, -0.005, 0.06, C.stayShade, C.stayWhite, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.06, -0.005, 0.06, C.stayShade, C.stayWhite, cg?.tIn, cg?.tOut, Boolean(cg));
  }

  const L = Math.max(1, info.spanLen);
  // Tower / pier tiles come from the shared layout so boats (dynamic/transit.ts) steer around exactly these piers.
  const layout = bridgeTowerLayout('cable_stayed', L, isRail)!;
  // [feat-infra-lighting] deck-edge LED show line (GPU animated; dark housing when the tile is unpowered)
  emitBridgeLedEdge(ctx, deckF, deckW, info.indexInSpan, t?.powered !== false, bridgeSpanKey(info, tx, ty) % 2 === 0 ? 0 : 3);
  // [/feat-infra-lighting]
  const twoTowers = L >= 5;
  const towerSs = layout.fracs;
  const towerTileIdx = layout.tiles;
  const tileAt = (i: number): [number, number] =>
    info.spanCoords?.[i]
      ? [info.spanCoords[i].x, info.spanCoords[i].y]
      : EW
        ? [tx - info.indexInSpan + i, ty]
        : [tx, ty - info.indexInSpan + i];
  const towerH = Math.min(2.35, Math.max(1.35, 0.22 * L));

  // Precompute exact 3D tower world positions for diagonal stay-cable fans!
  const towerBases = towerSs.map((ts, k) => {
    const ti = towerTileIdx[k];
    const [ttx, tty] = tileAt(ti);
    const f = Math.min(0.9999, Math.max(0, ts * L - ti));
    const wx = info.spanCoords ? ttx + 0.5 : EW ? ttx + f : latCenter;
    const wz = info.spanCoords ? tty + 0.5 : EW ? latCenter : tty + f;
    const wy = getRoadDeckHeightAt(mesh, tiles, Math.min(ttx + 0.9999, Math.max(ttx, wx)), Math.min(tty + 0.9999, Math.max(tty, wz)), 'bridge');
    return { ts, x: wx, y: wy, z: wz };
  });

  // Symmetrical harp/fan diagonal silver stay cables radiating from nearest pylon mast down to this tile's deck anchors
  const CABLE_STEP = 0.34;
  for (let k = Math.ceil(info.indexInSpan / CABLE_STEP - 1e-6); k * CABLE_STEP < info.indexInSpan + 1 - 1e-6; k++) {
    const u = k * CABLE_STEP - info.indexInSpan;
    if (u < 0 || u > 1) continue;
    const s = (info.indexInSpan + u) / L;
    // Find nearest pylon
    let bestT = towerBases[0];
    let bestDist = Math.abs(s - bestT.ts);
    for (let ti = 1; ti < towerBases.length; ti++) {
      const d = Math.abs(s - towerBases[ti].ts);
      if (d < bestDist) {
        bestDist = d;
        bestT = towerBases[ti];
      }
    }
    const maxReach = twoTowers ? 0.26 : 0.48;
    if (bestDist < 0.03 || bestDist > maxReach) continue;
    const frac = Math.min(1, bestDist / maxReach); // 0 near pylon -> 1 far out on span
    // Fan attachment height along the upper white mast: outer stays anchor highest (95%), inner stays anchor at 52%
    const mastY = bestT.y + towerH * (0.52 + 0.43 * frac);
    // Sample deck point at u
    const fMax = deckF.length - 1;
    const pos = Math.max(0, Math.min(1, u)) * fMax;
    const idx = Math.min(fMax - 1, Math.floor(pos));
    const fr = pos - idx;
    const fa = deckF[idx];
    const fb = deckF[idx + 1];
    const dx = fa.x + (fb.x - fa.x) * fr;
    const dy = fa.y + (fb.y - fa.y) * fr;
    const dz = fa.z + (fb.z - fa.z) * fr;
    let nx = fa.nx + (fb.nx - fa.nx) * fr;
    let nz = fa.nz + (fb.nz - fa.nz) * fr;
    const nl = Math.hypot(nx, nz) || 1;
    nx /= nl;
    nz /= nl;

    // Converge stay cables slightly inward at the diamond mast needle
    const mastHalf = edgeOff * (0.14 + 0.08 * (1 - frac));
    for (const side of [-1, 1]) {
      const deckPt: V3 = [dx + nx * side * edgeOff, dy + 0.055, dz + nz * side * edgeOff];
      const mastPt: V3 = [bestT.x + nx * side * mastHalf, mastY, bestT.z + nz * side * mastHalf];
      emitStrut3D(gMetal, deckPt, mastPt, 0.0095, C.stayCable);
      if (t?.powered !== false) {
        gEmis.box(deckPt[0], deckPt[1] + 0.014, deckPt[2], 0.024, 0.024, 0.024, C.stayLed, { e: 3.65 });
      }
    }
  }

  // Soaring sculpted white concrete diamond / A-frame pylons at towerTileIdx
  let hasTowerHere = false;
  for (let k = 0; k < towerTileIdx.length; k++) {
    if (towerTileIdx[k] !== info.indexInSpan) continue;
    hasTowerHere = true;
    const tb = towerBases[k];
    const f = deckF[Math.floor(deckF.length / 2)];
    const tRot = Math.atan2(f.nx, -f.nz);
    const baseY = t ? bridgeFootingBottomY(mesh, tiles, t, tb.x, tb.z) : WATER_Y - 0.18;
    const legOff = edgeOff + 0.08;
    const kneeY = tb.y + towerH * 0.56;
    const topY = tb.y + towerH;

    // River caisson pedestal + lower concrete diamond V-legs rising from water to deck
    gSolid.box(tb.x, baseY, tb.z, 0.42, 0.22, deckW + 0.46, shade(C.caisson, 0.88), { rotY: tRot, noBottom: true });
    gSolid.box(tb.x, tb.y - 0.2, tb.z, 0.30, 0.12, deckW + 0.36, C.stayShade, { top: C.stayWhite, rotY: tRot });
    for (const side of [-1, 1]) {
      const lx = tb.x + f.nx * side * legOff;
      const lz = tb.z + f.nz * side * legOff;
      const footX = tb.x + f.nx * side * (legOff * 0.62);
      const footZ = tb.z + f.nz * side * (legOff * 0.62);
      // Below deck: splayed concrete pier leg. Radius 0.116, not 0.12: the tower sits at a multiple of 0.04 of a tile
      // (TWIN_TOWER_FRAC 0.24 * span), so a 0.12 leg put its side face exactly on the tile seam, coplanar with the deck
      // curb end cap there (spans of 12 and 13 tiles).
      emitStrut3D(gSolid, [footX, baseY + 0.18, footZ], [lx, tb.y, lz], 0.116, C.stayShade);
      // Above deck to diamond knee: sweeping inward A-frame leg
      const kneeX = tb.x + f.nx * side * (legOff * 0.24);
      const kneeZ = tb.z + f.nz * side * (legOff * 0.24);
      emitStrut3D(gSolid, [lx, tb.y - 0.04, lz], [kneeX, kneeY, kneeZ], 0.095, C.stayWhite);
      // Upper sleek converging cable-anchor needle mast
      // [feat-infra-lighting] apex spread 0.05 -> 0.1: the two 0.075-thick needles overlapped near the apex (coplanar faces, z-fight)
      const apexX = tb.x + f.nx * side * 0.1;
      const apexZ = tb.z + f.nz * side * 0.1;
      // [/feat-infra-lighting]
      emitStrut3D(gSolid, [kneeX, kneeY, kneeZ], [apexX, topY, apexZ], 0.075, C.stayWhite);
    }
    // Crisp horizontal white portal strut at knee height & vertical architectural LED spine strip
    emitStrut3D(
      gSolid,
      [tb.x - f.nx * (legOff * 0.42), tb.y + towerH * 0.42, tb.z - f.nz * (legOff * 0.42)],
      [tb.x + f.nx * (legOff * 0.42), tb.y + towerH * 0.42, tb.z + f.nz * (legOff * 0.42)],
      0.055,
      C.stayWhite
    );
    // Illuminated architectural mast spire & red aviation beacon
    if (t?.powered !== false) {
      gEmis.box(tb.x, kneeY + (topY - kneeY) * 0.5, tb.z, 0.04, (topY - kneeY) * 0.68, 0.04, C.stayLed, { e: 3.65 });
    }
    gSolid.box(tb.x, topY, tb.z, 0.16, 0.06, 0.16, C.stayWhite, { rotY: tRot });
    if (t?.powered !== false) {
      gEmis.box(tb.x, topY + 0.06, tb.z, 0.044, 0.044, 0.044, C.beaconRed, { e: AVIATION_BEACON_EMIS });
    }
  }

  if (!hasTowerHere && !(t?.underCanal) && layout.pierTiles.includes(info.indexInSpan)) {
    const midP = pts[Math.floor(pts.length / 2)];
    const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
    emitBridgePier(gSolid, midP[0], midP[2], midP[1] - 0.085, 0.24, deckW * 0.82, bot, rotY);
  }

  if (isRail && t) {
    for (let lane = 0; lane < latCount; lane++) {
      const laneCenter = info.latMin + 0.5 + lane;
      const laneTx = info.spanCoords || info.diagAxis ? tx : info.axis === 'NS' ? info.latMin + lane : tx;
      const laneTy = info.spanCoords || info.diagAxis ? ty : EW ? info.latMin + lane : ty;
      const laneTile = tiles[laneTy]?.[laneTx] ?? t;
      const lanePts = info.spanCoords || info.diagAxis ? pts : sampleBridgeTileLine(ctx, laneTx, laneTy, info, laneCenter, 4);
      const laneInfo = info.spanCoords || info.diagAxis ? info : getBridgeSpanInfo(tiles, laneTx, laneTy);
      emitRailBridgeTrackAndCatenary(ctx, laneTx, laneTy, laneTile, laneInfo, lanePts, !hasTowerHere, 0.34);
    }
  }
}

// [feat-infra-lighting] ---------------------------------------------------------------------------------------------
/** LED cells along one deck tile of a bridge edge line. */
const LED_CELLS_PER_TILE = 8;

/** A stable per-span number (the span's first tile), so every tile of one bridge picks the same LED show. */
function bridgeSpanKey(info: BridgeSpanInfo, tx: number, ty: number): number {
  const first = info.spanCoords?.[0];
  const x0 = first ? first.x : info.axis === 'EW' ? tx - info.indexInSpan : tx;
  const y0 = first ? first.y : info.axis === 'EW' ? ty : ty - info.indexInSpan;
  return x0 * 73 + y0 * 151;
}

/**
 * LED light lines just outside both deck edges. Powered: emissive cells tagged for the GPU show (the shader animates
 * them from the shared clock, so nothing here changes per frame). Unpowered: the same geometry as a dark housing in
 * the matte batch, so an unpowered bridge emits nothing. By day the shader shows the housing colour (glow x night).
 */
function emitBridgeLedEdge(ctx: ChunkBuildContext, deckF: DeckFrame[], deckW: number, indexInSpan: number, powered: boolean, mode: number, dropY = 0.04): void {
  const n = deckF.length - 1;
  if (n < 1) return;
  const g = powered ? ctx.batches.emissive : ctx.batches.solid;
  const off = deckW * 0.5 + 0.013;
  for (let i = 0; i < n; i++) {
    const a = deckF[i];
    const b = deckF[i + 1];
    const cell = Math.floor(indexInSpan * LED_CELLS_PER_TILE + (i * LED_CELLS_PER_TILE) / n);
    const e = powered ? ledTag(mode, cell) : 0;
    for (const side of [-1, 1]) {
      const pa: V3 = [a.x + a.nx * side * off, a.y - dropY, a.z + a.nz * side * off];
      const pb: V3 = [b.x + b.nx * side * off, b.y - dropY, b.z + b.nz * side * off];
      emitStrut3D(g, pa, pb, 0.011, powered ? C.ledLit : C.ledOff, e);
    }
  }
}

/**
 * An LED line riding on top of one arch-rib segment a -> b (rib strut half-width `size`). Lifted along the rib's own "up"
 * axis by `size * 1.1`, so the light's side faces never share a plane with the rib faces. Unpowered: the same line as
 * dark housing.
 */
function emitRibLedLine(ctx: ChunkBuildContext, a: V3, b: V3, size: number, powered: boolean, mode: number, cell: number): void {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const ul = Math.hypot(ux, uy, uz) || 1;
  const uh = Math.hypot(ux, uz) / ul || 1;
  const lift = size * 1.1;
  const up: V3 = [(-uy * ux) / ul / ul / uh, (ux * ux + uz * uz) / ul / ul / uh, (-uy * uz) / ul / ul / uh];
  const la: V3 = [a[0] + up[0] * lift, a[1] + up[1] * lift, a[2] + up[2] * lift];
  const lb: V3 = [b[0] + up[0] * lift, b[1] + up[1] * lift, b[2] + up[2] * lift];
  if (powered) emitStrut3D(ctx.batches.emissive, la, lb, 0.012, C.ledLit, ledTag(mode, cell));
  else emitStrut3D(ctx.batches.solid, la, lb, 0.012, C.ledOff);
}

/**
 * Tied-arch (bowstring) bridge: one teal arch rib per side rising from deck-level bearings at both ends of the
 * crossing, tied by the deck girders, with criss-cross silver hangers (network arch) and an LED line along the top of
 * each rib plus both deck edges. Road and rail. Piers only under the two end bearings (see `bridgeTowerLayout`).
 */
function emitTiedArchTile(ctx: ChunkBuildContext, tx: number, ty: number, isRail: boolean): void {
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const t = tiles[ty]?.[tx];
  const cg = isRail ? getRailCurveGeom(t) : t?.curveGeom;
  const latCount = info.spanCoords || info.diagAxis ? 1 : info.latMax - info.latMin + 1;
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const ribOff = latCount >= 2 ? 0.91 : 0.43;
  const EW = info.axis === 'EW';
  const powered = t?.powered !== false;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, cg ? 6 : 4);
  const deckF = buildDeckFrames(pts, 0, 0, cg?.tIn, cg?.tOut);
  const { rotY } = lineTangent(pts);

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.1, C.tiedDark, -0.005);
  if (!isRail) {
    gGround.ribbon(pts, deckW, C.asphalt, 0);
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.06, -0.005, 0.06, C.tiedTeal, C.tiedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.06, -0.005, 0.06, C.tiedTeal, C.tiedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    if (latCount >= 2) {
      emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.06, C.concreteLight, C.concreteCap, cg?.tIn, cg?.tOut, Boolean(cg));
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
      gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46, cg?.s0 ?? 0);
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46, cg?.s0 ?? 0);
    } else {
      emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0, cg?.s0 ?? 0);
    }
  } else {
    emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.065, C.tiedDark, C.tiedHi, cg?.tIn, cg?.tOut, Boolean(cg));
    emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.065, C.tiedDark, C.tiedHi, cg?.tIn, cg?.tOut, Boolean(cg));
  }

  const L = Math.max(1, info.spanLen);
  const layout = bridgeTowerLayout('tied_arch', L, isRail)!;
  const rise = Math.min(1.9, Math.max(0.5, 0.15 * L));
  const key = bridgeSpanKey(info, tx, ty);
  const archMode = key % 2 === 0 ? 0 : 3;
  const edgeMode = key % 3 === 0 ? 2 : 1;

  const ptAlong = (u: number): { x: number; y: number; z: number; nx: number; nz: number } => {
    const clamped = Math.max(0, Math.min(1, u));
    const fMax = deckF.length - 1;
    const pos = clamped * fMax;
    const idx = Math.min(fMax - 1, Math.floor(pos));
    const frac = pos - idx;
    const a = deckF[idx];
    const b = deckF[idx + 1];
    const nx = a.nx + (b.nx - a.nx) * frac;
    const nz = a.nz + (b.nz - a.nz) * frac;
    const nl = Math.hypot(nx, nz) || 1;
    return { x: a.x + (b.x - a.x) * frac, y: a.y + (b.y - a.y) * frac, z: a.z + (b.z - a.z) * frac, nx: nx / nl, nz: nz / nl };
  };
  const at = (u: number, lat: number, y: number): V3 => {
    const bp = ptAlong(u);
    return [bp.x + bp.nx * lat, y, bp.z + bp.nz * lat];
  };
  /** Rib height above the deck at span fraction s (0..1): a parabola springing from the bearings. */
  const ribLift = (s: number): number => {
    const tn = s * 2 - 1;
    return 0.09 + rise * (1 - tn * tn);
  };

  const ASEG = 6;
  if (deckF.length >= 2) {
    const clearY = isRail ? RAIL_HEAD_Y + RAIL_WIRE_H + 0.14 : 0.34;
    const ribs: Array<{ y: number; lift: number }> = [];
    for (let i = 0; i <= ASEG; i++) {
      const u = i / ASEG;
      ribs.push({ y: ptAlong(u).y, lift: ribLift((info.indexInSpan + u) / L) });
    }
    for (let i = 0; i < ASEG; i++) {
      const ua = i / ASEG;
      const ub = (i + 1) / ASEG;
      const yA = ribs[i].y + ribs[i].lift;
      const yB = ribs[i + 1].y + ribs[i + 1].lift;
      const cell = info.indexInSpan * ASEG + i;
      for (const side of [-1, 1]) {
        const lat = side * ribOff;
        emitStrut3D(gMetal, at(ua, lat, yA), at(ub, lat, yB), 0.036, C.tiedTeal);
        // LED line riding on top of the rib
        // (lifted along the rib's own "up" axis, 0.04 off a 0.036 rib: the LED faces never share a plane with the rib faces)
        const ra = at(ua, lat, yA);
        const rb = at(ub, lat, yB);
        const ux = rb[0] - ra[0], uy = rb[1] - ra[1], uz = rb[2] - ra[2];
        const ul = Math.hypot(ux, uy, uz) || 1;
        const uh = Math.hypot(ux, uz) / ul || 1;
        const up: V3 = [(-uy * ux) / ul / ul / uh, (ux * ux + uz * uz) / ul / ul / uh, (-uy * uz) / ul / ul / uh];
        const la: V3 = [ra[0] + up[0] * 0.04, ra[1] + up[1] * 0.04, ra[2] + up[2] * 0.04];
        const lb: V3 = [rb[0] + up[0] * 0.04, rb[1] + up[1] * 0.04, rb[2] + up[2] * 0.04];
        if (powered) {
          emitStrut3D(ctx.batches.emissive, la, lb, 0.012, C.ledLit, ledTag(archMode, cell));
        } else {
          emitStrut3D(gSolid, la, lb, 0.012, C.ledOff);
        }
        // Vertical hanger plus a criss-cross diagonal (network arch) down to the deck girder
        if (ribs[i].lift > 0.16) {
          emitStrut3D(gMetal, at(ua, lat, yA), at(ua, lat, ribs[i].y + 0.06), 0.008, C.stayCable);
        }
        if (i + 2 <= ASEG) {
          const uc = (i + 2) / ASEG;
          const yC = ribs[i + 2].y + ribs[i + 2].lift;
          const down = (info.indexInSpan * ASEG + i) % 2 === 0;
          const hi = down ? yA : yC;
          const hiU = down ? ua : uc;
          const loU = down ? uc : ua;
          const loY = (down ? ribs[i + 2].y : ribs[i].y) + 0.06;
          // the two crossing diagonals get different radii so their side faces never share a plane (z-fight at the X)
          if (hi - loY > 0.2) emitStrut3D(gMetal, at(hiU, lat, hi), at(loU, lat, loY), down ? 0.006 : 0.0095, C.stayCable);
        }
      }
      // Wind bracing between the two ribs where they clear the traffic
      if (i % 2 === 0 && yA > ribs[i].y + clearY && yB > ribs[i + 1].y + clearY) {
        emitStrut3D(gMetal, at(ua, -ribOff, yA), at(ua, ribOff, yA), 0.015, C.tiedHi);
        emitStrut3D(gMetal, at(ua, -ribOff, yA), at(ub, ribOff, yB), 0.01, C.tiedTeal);
        emitStrut3D(gMetal, at(ua, ribOff, yA), at(ub, -ribOff, yB), 0.01, C.tiedTeal);
      }
    }
  }

  // Deck-edge LED lines (tied girder light line)
  emitBridgeLedEdge(ctx, deckF, deckW, info.indexInSpan, powered, edgeMode);

  // Concrete bearings where the rib springs from the deck, at the two ends of the crossing
  const bearings: Array<[boolean, number]> = [
    [info.indexInSpan === 0, 0.08],
    [info.indexInSpan === L - 1, 0.92],
  ];
  for (const [here, u] of bearings) {
    if (!here || deckF.length < 2) continue;
    const bp = ptAlong(u);
    const tRot = Math.atan2(bp.nx, -bp.nz);
    for (const side of [-1, 1]) {
      gSolid.box(bp.x + bp.nx * side * ribOff, bp.y - 0.06, bp.z + bp.nz * side * ribOff, 0.14, 0.2, 0.12, C.tiedBearing, {
        top: C.concreteCap,
        rotY: tRot,
      });
    }
  }

  // Piers under the end bearings (same tiles the boats steer around)
  if (!t?.underCanal && layout.pierTiles.includes(info.indexInSpan)) {
    const midP = pts[Math.floor(pts.length / 2)];
    const bot = t ? bridgeFootingBottomY(mesh, tiles, t, midP[0], midP[2]) : WATER_Y - 0.18;
    emitBridgePier(gSolid, midP[0], midP[2], midP[1] - 0.1, 0.24, deckW * 0.82, bot, rotY);
  }

  if (isRail && t) {
    for (let lane = 0; lane < latCount; lane++) {
      const laneCenter = info.latMin + 0.5 + lane;
      const laneTx = info.spanCoords || info.diagAxis ? tx : info.axis === 'NS' ? info.latMin + lane : tx;
      const laneTy = info.spanCoords || info.diagAxis ? ty : EW ? info.latMin + lane : ty;
      const laneTile = tiles[laneTy]?.[laneTx] ?? t;
      const lanePts = info.spanCoords || info.diagAxis ? pts : sampleBridgeTileLine(ctx, laneTx, laneTy, info, laneCenter, 4);
      const laneInfo = info.spanCoords || info.diagAxis ? info : getBridgeSpanInfo(tiles, laneTx, laneTy);
      emitRailBridgeTrackAndCatenary(ctx, laneTx, laneTy, laneTile, laneInfo, lanePts, true, 0.34);
    }
  }
}
// [/feat-infra-lighting] --------------------------------------------------------------------------------------------

function emitRailBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const kind: BridgeKind = t.bridgeKind === 'drawbridge' || t.bridgeKind === 'covered_bridge' ? 'steel_truss' : (t.bridgeKind ?? 'steel_truss');

  if (t.underCanal && t.elevation > 0) {
    emitCanalChannelUnderBridge(ctx, tx, ty, t);
  }

  if (kind === 'suspension') {
    emitRailHellGateArchTile(ctx, tx, ty, t, info);
    return;
  }
  if (kind === 'steel_arch') {
    emitSteelArchTile(ctx, tx, ty, true);
    return;
  }
  if (kind === 'cantilever_truss') {
    emitCantileverTrussTile(ctx, tx, ty, true);
    return;
  }
  if (kind === 'cable_stayed') {
    emitCableStayedTile(ctx, tx, ty, true);
    return;
  }
  // [feat-infra-lighting]
  if (kind === 'tied_arch') {
    emitTiedArchTile(ctx, tx, ty, true);
    return;
  }
  // [/feat-infra-lighting]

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
    case 'cable_stayed':
      emitCableStayedTile(ctx, tx, ty, false);
      break;
    case 'steel_arch':
      emitSteelArchTile(ctx, tx, ty, false);
      break;
    // [feat-infra-lighting]
    case 'tied_arch':
      emitTiedArchTile(ctx, tx, ty, false);
      break;
    // [/feat-infra-lighting]
    case 'cantilever_truss':
      emitCantileverTrussTile(ctx, tx, ty, false);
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
    case 'covered_bridge':
      emitCoveredBridgeTile(ctx, tx, ty);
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
  if (t.structure === 'bridge' && t.hasBikeLane) {
    const info = getBridgeSpanInfo(ctx.tiles, tx, ty);
    const pts = sampleBridgeTileLine(ctx, tx, ty, info, (info.latMin + info.latMax + 1) * 0.5, 4);
    const emerald = rgb('#10b981');
    const laneOff = info.latMax > info.latMin ? 0.78 : 0.34;
    ctx.batches.ground.ribbon(pts, 0.068, emerald, 0.004, laneOff);
    ctx.batches.ground.ribbon(pts, 0.068, emerald, 0.004, -laneOff);
    ctx.batches.ground.ribbon(pts, 0.012, C.white, 0.0044, laneOff - 0.04);
    ctx.batches.ground.ribbon(pts, 0.012, C.white, 0.0044, -(laneOff - 0.04));
  }
  if (t.structure === 'bridge' && (t.hasSoundBarriers || t.heavyTrafficBan) && !t.curveGeom) {
    const info = getBridgeSpanInfo(ctx.tiles, tx, ty);
    const pts = sampleBridgeTileLine(ctx, tx, ty, info, (info.latMin + info.latMax + 1) * 0.5, 4);
    if (pts.length >= 2) {
      const deckW = info.latMax > info.latMin ? 1.88 : 0.88;
      const edgeOff = deckW * 0.5 - 0.03;
      const p0 = pts[0];
      const p1 = pts[pts.length - 1];
      const dx = p1[0] - p0[0];
      const dz = p1[2] - p0[2];
      const dl = Math.hypot(dx, dz) || 1;
      const nx = -dz / dl;
      const nz = dx / dl;
      if (t.hasSoundBarriers) {
        for (const side of [-1, 1] as const) {
          emitAcousticBarrierSpan(
            ctx,
            p0[0] + nx * side * edgeOff,
            p0[2] + nz * side * edgeOff,
            p0[1] + 0.078,
            p1[0] + nx * side * edgeOff,
            p1[2] + nz * side * edgeOff,
            p1[1] + 0.078,
            true
          );
        }
      }
      if (t.heavyTrafficBan && info.indexInSpan % 2 === 0) {
        const mid = pts[pts.length >> 1];
        emitNoTrucksSign(
          ctx,
          mid[0] + nx * (edgeOff - 0.02),
          mid[1] + 0.078,
          mid[2] + nz * (edgeOff - 0.02),
          dx / dl,
          dz / dl
        );
      }
    }
  }
}
