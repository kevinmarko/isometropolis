/**
 * All 6 BridgeKind archetypes (suspension, steel_truss, stone_arch, causeway,
 * wooden_trestle, drawbridge) plus rail_bridge and canal drawbridges.
 */
import { BridgeKind, Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { railEdgeFactor } from './railGeom.ts';
import { emitDoubleTrackAlong } from './railTrack.ts';
import { WATER_Y, tileBaseY } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { emitSlopedBoxSoffit } from './elevated.ts';
import { type BridgeSpanInfo, computeRoadTileTopology, getBridgeDeckHeightWithInfo, getBridgeSpanInfo, getRoadDeckHeightAt } from './splines.ts';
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
  // Steel truss
  steelLight: rgb('#a8b3bf'),
  steelMid: rgb('#8e9aa8'),
  steelDark: rgb('#7a8694'),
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

function emitBridgePier(g: GeoBatch, cx: number, cz: number, deckBottomY: number, widthX: number, widthZ: number): void {
  const bot = WATER_Y - 0.18;
  const h = deckBottomY - bot;
  if (h <= 0.02) return;
  g.box(cx, bot, cz, widthX, h, widthZ, C.caisson, { top: C.concreteLight, noBottom: true });
  g.box(cx, bot, cz, widthX + 0.08, 0.22, widthZ + 0.08, shade(C.caisson, 0.86), { noBottom: true });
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

function emitDashedBridge(g: GeoBatch, pts: V3[], width: number, col: RGB, lift: number, offset = 0): void {
  const dashLen = 0.16;
  const gapLen = 0.14;
  const cycle = dashLen + gapLen;
  let acc = 0;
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
  const latCount = info.latMax - info.latMin + 1;
  // For 2-wide suspension bridge, emit unified structure from latPrimary only
  if (latCount >= 2 && !info.isLatPrimary) return;

  const latCenter = (info.latMin + info.latMax + 1) * 0.5;
  const deckW = latCount >= 2 ? 1.88 : 0.88;
  const cableHalfOff = latCount >= 2 ? 0.90 : 0.42;
  const EW = info.axis === 'EW';

  const pts = sampleBridgeTileLine(ctx, tx, ty, info, latCenter, 4);
  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.09, C.girder, -0.005);
  gGround.ribbon(pts, deckW, C.asphalt, 0);

  // Stiffening-truss edge rails (orange) with a lighter top line, median if 2-wide
  emitSlopedCurb(gSolid, pts, deckW * 0.5 - 0.03, 0.07, -0.005, 0.065, C.ggRed, C.ggEdge);
  emitSlopedCurb(gSolid, pts, -(deckW * 0.5 - 0.03), 0.07, -0.005, 0.065, C.ggRed, C.ggEdge);
  if (latCount >= 2) {
    emitSlopedCurb(gSolid, pts, 0, 0.055, -0.005, 0.065, C.concreteLight, C.concreteCap);
    gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
    gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0.46);
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, -0.46);
  } else {
    emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0);
  }

  // ---- geometry shared by every tile of the span (pure function of span info) ----
  const L = Math.max(1, info.spanLen);
  const tileAt = (i: number): [number, number] => (EW ? [tx - info.indexInSpan + i, ty] : [tx, ty - info.indexInSpan + i]);
  const hasTowers = L >= 5;
  const sT0 = hasTowers ? SUSP_TOWER_FRAC[0] : 0.5;
  const sT1 = hasTowers ? SUSP_TOWER_FRAC[1] : 0.5;
  const towerTileIdx = [Math.min(L - 1, Math.floor(sT0 * L))];
  if (hasTowers) towerTileIdx.push(Math.min(L - 1, Math.floor(sT1 * L)));
  const deckAtTower = (k: number): number => {
    const [ttx, tty] = tileAt(towerTileIdx[k]);
    const f = (k === 0 ? sT0 : sT1) * L - towerTileIdx[k];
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

  // Main cables: finely sampled so the parabola reads smooth
  const CSEG = 12;
  const along = (u: number): number => (EW ? tx : ty) + u;
  const cableAt = (u: number, side: number, y: number): V3 =>
    EW ? [along(u), y, latCenter + side * cableHalfOff] : [latCenter + side * cableHalfOff, y, along(u)];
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
    const dy = getRoadDeckHeightAt(mesh, tiles, EW ? tx + Math.min(u, 0.9999) : latCenter, EW ? latCenter : ty + Math.min(u, 0.9999), 'bridge');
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
    const txC = EW ? tx + f : latCenter;
    const tzC = EW ? latCenter : ty + f;
    const deckY = deckAtTower(k);
    const baseY = WATER_Y - 0.2;
    const legs: [number, number][] = [-1, 1].map((s) => [EW ? txC : txC + s * cableHalfOff, EW ? tzC + s * cableHalfOff : tzC]);

    // Piers: a stout tapered column under each leg plus a cap beam under the deck
    for (const [lx, lz] of legs) {
      gSolid.box(lx, baseY, lz, 0.40, 0.2, 0.40, shade(C.caisson, 0.86)); // fender footing
      gSolid.box(lx, baseY + 0.2, lz, 0.30, Math.max(0.05, deckY - 0.10 - baseY - 0.2), 0.30, C.caisson, { top: C.concreteLight });
    }
    gSolid.box(
      txC,
      deckY - 0.2,
      tzC,
      EW ? 0.32 : deckW + 0.34,
      0.11,
      EW ? deckW + 0.34 : 0.32,
      C.concrete,
      { top: C.concreteCap }
    );

    // Legs: 0.14 at deck tapering to 0.10 at crown, in three tiers; Art-Deco setbacks
    const legH = towerTopY - deckY;
    for (const [lx, lz] of legs) {
      gMetal.box(lx, deckY - 0.1, lz, 0.15, legH * 0.34 + 0.1, 0.15, C.ggTower);
      gMetal.box(lx, deckY + legH * 0.34, lz, 0.125, legH * 0.34, 0.125, C.ggTower);
      gMetal.box(lx, deckY + legH * 0.68, lz, 0.10, legH * 0.32, 0.10, C.ggTower);
      gMetal.box(lx, towerTopY, lz, 0.13, 0.03, 0.13, shade(C.ggTower, 0.85)); // saddle cap
      gEmis.box(lx, towerTopY + 0.03, lz, 0.04, 0.04, 0.04, C.beaconRed, { e: 1.0 });
    }
    // Portal cross-bracing: 4 struts, with X diagonals between the lower ones (up to ~70% height)
    const ys = [deckY + 0.12, deckY + legH * 0.36, deckY + legH * 0.68, towerTopY - 0.07];
    const L0 = legs[0];
    const L1 = legs[1];
    for (const sy of ys) {
      gMetal.box(txC, sy - 0.035, tzC, EW ? 0.085 : cableHalfOff * 2, 0.07, EW ? cableHalfOff * 2 : 0.085, C.ggTower);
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
    const p = pts[2];
    emitBridgePier(gSolid, p[0], p[2], p[1] - 0.09, EW ? 0.24 : deckW * 0.75, EW ? deckW * 0.75 : 0.24);
  } else if (hasTowers) {
    // Slender approach piers in the side spans where the deck stands well above the water
    const s = (info.indexInSpan + 0.5) / L;
    if (s < sT0 - 0.04 || s > sT1 + 0.04) {
      const p = pts[2];
      if (p[1] - WATER_Y > 0.45) emitBridgePier(gSolid, p[0], p[2], p[1] - 0.09, EW ? 0.2 : deckW * 0.7, EW ? deckW * 0.7 : 0.2);
    }
  }
}

function emitSteelTrussTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, 4);
  const deckW = 0.88;

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.08, C.girder, -0.005);
  gGround.ribbon(pts, deckW, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.41, 0.055, -0.005, 0.055, C.concrete, C.concreteCap);
  emitSlopedCurb(gSolid, pts, -0.41, 0.055, -0.005, 0.055, C.concrete, C.concreteCap);
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0);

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

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      const u = i / (pts.length - 1);
      const s = (info.indexInSpan + u) / spanLen;
      const clampedS = Math.max(archStartS, Math.min(archEndS, s));
      const ay = archYAtS(clampedS, p[1]);
      if (info.axis === 'EW') {
        ribL.push([p[0], ay, p[2] - ribHalfOff]);
        ribR.push([p[0], ay, p[2] + ribHalfOff]);
        lowerChordL.push([p[0], p[1] + 0.05, p[2] - ribHalfOff]);
        lowerChordR.push([p[0], p[1] + 0.05, p[2] + ribHalfOff]);
      } else {
        ribL.push([p[0] - ribHalfOff, ay, p[2]]);
        ribR.push([p[0] + ribHalfOff, ay, p[2]]);
        lowerChordL.push([p[0] - ribHalfOff, p[1] + 0.05, p[2]]);
        lowerChordR.push([p[0] + ribHalfOff, p[1] + 0.05, p[2]]);
      }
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
      if (ribL[i][1] > pts[i][1] + 0.34) {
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
  if (info.indexInSpan < 0.5 || info.indexInSpan > spanLen - 1.5) {
    // Stone abutment block where the deck meets land
    const p = pts[2];
    const bot = Math.min(WATER_Y - 0.1, p[1] - 0.3);
    gSolid.box(p[0], bot, p[2], 0.98, p[1] - 0.085 - bot, 0.98, C.stoneAbut, { top: C.stoneLight });
  }
  if (isArchAbutment || (pierInterval && (sMidTile < archStartS || sMidTile > archEndS))) {
    const p = pts[2];
    emitBridgePier(
      gSolid,
      p[0],
      p[2],
      p[1] - 0.08,
      info.axis === 'EW' ? (isArchAbutment ? 0.34 : 0.20) : 0.82,
      info.axis === 'NS' ? (isArchAbutment ? 0.34 : 0.20) : 0.82
    );
  }
}

function emitStoneArchTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, 4);
  const deckW = 0.88;

  emitSlopedBoxSoffit(gSolid, pts, deckW, 0.08, C.stoneMid, -0.005);
  gGround.ribbon(pts, 0.72, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.39, 0.075, -0.005, 0.08, C.stoneMid, C.stoneLight);
  emitSlopedCurb(gSolid, pts, -0.39, 0.075, -0.005, 0.08, C.stoneMid, C.stoneLight);
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0);

  // Masonry piers & semicircular arch underneath
  const deckBot = pts[2][1] - 0.08;
  const bot = WATER_Y - 0.18;
  const halfW = 0.38;
  const pierThick = 0.15;
  for (const s of [-1, 1]) {
    const off = 0.415 * s;
    const px = info.axis === 'EW' ? cx + off : cx;
    const pz = info.axis === 'NS' ? cz + off : cz;
    gSolid.box(px, bot, pz, info.axis === 'EW' ? pierThick : 0.80, deckBot - bot, info.axis === 'NS' ? pierThick : 0.80, C.stoneMid);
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
    if (info.axis === 'EW') {
      gSolid.quad([cx + u0, y0, cz + halfW], [cx + u1, y1, cz + halfW], [cx + u1, deckBot, cz + halfW], [cx + u0, deckBot, cz + halfW], C.stoneLight);
      gSolid.quad([cx + u1, y1, cz - halfW], [cx + u0, y0, cz - halfW], [cx + u0, deckBot, cz - halfW], [cx + u1, deckBot, cz - halfW], C.stoneMid);
      gSolid.quad([cx + u0, y0, cz - halfW], [cx + u1, y1, cz - halfW], [cx + u1, y1, cz + halfW], [cx + u0, y0, cz + halfW], C.archVault);
    } else {
      gSolid.quad([cx + halfW, y1, cz + u1], [cx + halfW, y0, cz + u0], [cx + halfW, deckBot, cz + u0], [cx + halfW, deckBot, cz + u1], C.stoneLight);
      gSolid.quad([cx - halfW, y0, cz + u0], [cx - halfW, y1, cz + u1], [cx - halfW, deckBot, cz + u1], [cx - halfW, deckBot, cz + u0], C.stoneMid);
      gSolid.quad([cx + halfW, y0, cz + u0], [cx + halfW, y1, cz + u1], [cx - halfW, y1, cz + u1], [cx - halfW, y0, cz + u0], C.archVault);
    }
  }
}

function emitCausewayTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? ty + 0.5 : tx + 0.5, 4);
  const deckY = pts[2][1];
  const bot = WATER_Y - 0.18;

  // Solid stone embankment down to seabed
  emitSlopedBoxSoffit(gSolid, pts, 0.92, Math.max(0.1, deckY - bot), C.stoneDark, -0.005);
  gGround.ribbon(pts, 0.74, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.41, 0.055, -0.005, 0.07, C.stoneMid, C.stoneLight);
  emitSlopedCurb(gSolid, pts, -0.41, 0.055, -0.005, 0.07, C.stoneMid, C.stoneLight);
  emitDashedBridge(gGround, pts, 0.02, C.white, 0.002, 0);
}

function emitWoodenTrestleTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, 4);

  emitSlopedBoxSoffit(gSolid, pts, 0.74, 0.045, C.woodBent, -0.005);
  gGround.ribbon(pts, 0.68, C.woodDeck, 0);
  emitSlopedCurb(gSolid, pts, 0.34, 0.065, -0.005, 0.04, C.woodRail, C.woodDeck);
  emitSlopedCurb(gSolid, pts, -0.34, 0.065, -0.005, 0.04, C.woodRail, C.woodDeck);

  // Timber pile bents with diagonal X-bracing
  const deckBot = pts[2][1] - 0.045;
  const bot = WATER_Y - 0.18;
  for (const u of [-0.25, 0.25]) {
    const bx = info.axis === 'EW' ? cx + u : cx;
    const bz = info.axis === 'NS' ? cz + u : cz;
    for (const side of [-0.28, 0.28]) {
      const px = info.axis === 'EW' ? bx : bx + side;
      const pz = info.axis === 'NS' ? bz : bz + side;
      gSolid.cylinder(px, bot, pz, 0.032, deckBot - bot, C.woodBent, 6);
    }
    // Cap beam & X-brace
    gSolid.box(bx, deckBot - 0.04, bz, info.axis === 'EW' ? 0.07 : 0.68, 0.045, info.axis === 'NS' ? 0.07 : 0.68, C.woodDeck);
    const pA: V3 = info.axis === 'EW' ? [bx, bot + 0.08, bz - 0.26] : [bx - 0.26, bot + 0.08, bz];
    const pB: V3 = info.axis === 'EW' ? [bx, deckBot - 0.04, bz + 0.26] : [bx + 0.26, deckBot - 0.04, bz];
    const pC: V3 = info.axis === 'EW' ? [bx, bot + 0.08, bz + 0.26] : [bx + 0.26, bot + 0.08, bz];
    const pD: V3 = info.axis === 'EW' ? [bx, deckBot - 0.04, bz - 0.26] : [bx - 0.26, deckBot - 0.04, bz];
    emitStrut3D(gSolid, pA, pB, 0.016, C.woodBent);
    emitStrut3D(gSolid, pC, pD, 0.016, C.woodBent);
  }
}

function emitDrawbridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gGlass = ctx.batches.glass;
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

function emitRailBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const info = getBridgeSpanInfo(tiles, tx, ty);
  const cx = tx + 0.5;
  const cz = ty + 0.5;
  const pts = sampleBridgeTileLine(ctx, tx, ty, info, info.axis === 'EW' ? cz : cx, 4);

  emitSlopedBoxSoffit(gSolid, pts, 0.72, 0.07, C.steelDark, -0.005);
  gGround.ribbon(pts, 0.64, C.ballast, 0.02);

  // AD9 double track (closing to one track toward a single-track neighbour) with contact wires hung off the truss
  const along0 = info.axis === 'NS' ? 0 : 3;
  const along1 = info.axis === 'NS' ? 2 : 1;
  const f0 = railEdgeFactor(tiles, tx, ty, along0);
  const f1 = railEdgeFactor(tiles, tx, ty, along1);
  emitDoubleTrackAlong(ctx, pts, (u) => (u < 0.5 ? f0 + (1 - f0) * (u / 0.5) : 1 + (f1 - 1) * ((u - 0.5) / 0.5)), true, false);

  // Side Warren truss girders
  const trussH = 0.24;
  for (const side of [-0.34, 0.34]) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const ax = info.axis === 'NS' ? a[0] + side : a[0];
      const az = info.axis === 'EW' ? a[2] + side : a[2];
      const bx = info.axis === 'NS' ? b[0] + side : b[0];
      const bz = info.axis === 'EW' ? b[2] + side : b[2];
      emitStrut3D(gMetal, [ax, a[1] + trussH, az], [bx, b[1] + trussH, bz], 0.018, C.steelLight);
      emitStrut3D(gMetal, [ax, a[1] + 0.01, az], [ax, a[1] + trussH, az], 0.015, C.steelMid);
      emitStrut3D(gMetal, [ax, a[1] + 0.01, az], [bx, b[1] + trussH, bz], 0.012, C.steelDark);
    }
  }

  if (info.indexInSpan % 2 === 0) {
    const p = pts[2];
    emitBridgePier(gSolid, p[0], p[2], p[1] - 0.07, info.axis === 'EW' ? 0.22 : 0.68, info.axis === 'NS' ? 0.22 : 0.68);
  }
}

export function emitBridgeTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.structure === 'rail_bridge') {
    emitRailBridgeTile(ctx, tx, ty);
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
      return;
    case 'steel_truss':
      emitSteelTrussTile(ctx, tx, ty);
      return;
    case 'stone_arch':
      emitStoneArchTile(ctx, tx, ty);
      return;
    case 'causeway':
      emitCausewayTile(ctx, tx, ty);
      return;
    case 'wooden_trestle':
      emitWoodenTrestleTile(ctx, tx, ty);
      return;
  }
}
