/**
 * Elevated Highways (2-wide with partnerOffset & 2x2 swept corners),
 * El-Rail Masonry Arched Viaducts, Highway Ramps, and 4x4/3x3 Interchanges.
 */
import { CardinalDir8, Tile } from '../../types.ts';
import { isMultiTilePrimary } from '../../sim/constants.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { GeoBatch, RGB, V3, rgb, shade } from '../geoKit.ts';
import { emitBroadleafTree } from '../vegetation3d.ts';
import {
  computeRoadTileTopology,
  getCloverleafPaths,
  getRampHeightAt,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';

const C = {
  asphalt: rgb('#3a3d42'),
  asphaltRamp: rgb('#434952'),
  girder: rgb('#6a6f76'),
  girderDark: rgb('#6c7480'),
  barrier: rgb('#c9c6bd'),
  barrierCap: rgb('#dcd9d0'),
  median: rgb('#d8dee6'),
  pier: rgb('#a8a39a'),
  pierCap: rgb('#b7b2a8'),
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  pole: rgb('#94a3b8'),
  coolLamp: rgb('#e0f2fe'),
  warmLamp: rgb('#fde68a'),
  // El-rail masonry viaduct
  stoneLight: rgb('#c9bfa9'),
  stoneMid: rgb('#a39985'),
  stoneDark: rgb('#7d7463'),
  archSoffit: rgb('#4f483d'),
  ballast: rgb('#524e48'),
  tieWood: rgb('#5c3a21'),
  railSteel: rgb('#dce2ea'),
  thirdRail: rgb('#d97706'),
  // Cloverleaf infield
  infieldGrass: rgb('#65a644'),
  leaf: rgb('#45963a'),
};

/** Watertight sloped box-girder soffit along a 3D polyline. */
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

function emitDashedAlong(g: GeoBatch, pts: V3[], width: number, col: RGB, lift: number, offset = 0): void {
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
        const p0: V3 = [a[0] + (b[0] - a[0]) * u0, a[1] + (b[1] - a[1]) * u0, a[2] + (b[2] - a[2]) * u0];
        const p1: V3 = [a[0] + (b[0] - a[0]) * u1, a[1] + (b[1] - a[1]) * u1, a[2] + (b[2] - a[2]) * u1];
        g.ribbon([p0, p1], width, col, lift, offset);
        d += take;
      } else {
        d += Math.min(len - d, cycle - mod);
      }
    }
    acc += len;
  }
}

function emitHighwayLamp(ctx: ChunkBuildContext, x: number, y: number, z: number, armX: number, armZ: number): void {
  ctx.batches.metal.cylinder(x, y, z, 0.014, 0.27, C.pole, 6);
  const ax = x + armX * 0.09;
  const az = z + armZ * 0.09;
  ctx.batches.metal.box((x + ax) * 0.5, y + 0.26, (z + az) * 0.5, Math.abs(armX) * 0.18 + 0.02, 0.014, Math.abs(armZ) * 0.18 + 0.02, C.pole);
  ctx.batches.emissive.box(ax, y + 0.248, az, 0.042, 0.016, 0.042, C.coolLamp, { e: 1.0 });
}

function isElevHwy(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'highway' && !t.elevatedDeck.isRamp && t.structure !== 'highway_interchange');
}

function isElevHwyOrBridge(t: Tile | undefined): boolean {
  if (!t) return false;
  if (isElevHwy(t)) return true;
  return t.structure === 'bridge' && (t.bridgeKind === 'suspension' || t.roadStyle === 'highway' || t.roadStyle === 'highway_elevated');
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

function emitRoundPier(g: GeoBatch, x: number, groundY: number, z: number, deckBottomY: number, radius = 0.11): void {
  const h = deckBottomY - (groundY - 0.05);
  if (h <= 0.02) return;
  g.cylinder(x, groundY - 0.05, z, radius, h, C.pier, 10, radius * 0.92);
  g.cylinder(x, groundY - 0.05, z, radius * 1.35, 0.045, C.pierCap, 8);
}

function emit2WideDeckPolyline(ctx: ChunkBuildContext, pts: V3[], includeMedian = true): void {
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  // Soffit box-girder underside (width 1.66) + full deck width 1.92
  emitSlopedBoxSoffit(gSolid, pts, 1.88, 0.10, C.girder, -0.002);
  gGround.ribbon(pts, 1.88, C.asphalt, 0);
  // Outer Jersey barriers
  emitSlopedCurb(gSolid, pts, 0.91, 0.068, -0.005, 0.075, C.barrier, C.barrierCap);
  emitSlopedCurb(gSolid, pts, -0.91, 0.068, -0.005, 0.075, C.barrier, C.barrierCap);
  if (includeMedian) {
    emitSlopedCurb(gSolid, pts, 0, 0.058, -0.005, 0.07, C.barrier, C.barrierCap);
  }
  // Lane markings: yellow inner shoulder lines, white outer edge lines, white dashed lane dividers
  gGround.ribbon(pts, 0.018, C.yellow, 0.002, 0.08);
  gGround.ribbon(pts, 0.018, C.yellow, 0.002, -0.08);
  gGround.ribbon(pts, 0.02, C.white, 0.002, 0.84);
  gGround.ribbon(pts, 0.02, C.white, 0.002, -0.84);
  emitDashedAlong(gGround, pts, 0.02, C.white, 0.002, 0.46);
  emitDashedAlong(gGround, pts, 0.02, C.white, 0.002, -0.46);
}

export function emitElevatedHighwayTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;

  // 1. Check if part of a 2x2 corner elbow
  const corner = find2x2CornerBlock(tiles, tx, ty);
  if (corner) {
    if (tx !== corner.bx || ty !== corner.bz) return;
    // Emit smooth swept 90-degree 2-wide corner arc ONCE from (bx, bz)
    const { bx, bz, hasN, hasE, hasS, hasW } = corner;
    const deckY = Math.max(tileBaseY(t), groundHeightAt(mesh, tiles, bx + 1, bz + 1)) + HIGHWAY_DECK_H;
    // Pivot is the inner corner of the 2x2 block facing both connected edges
    const pivX = hasE ? bx + 2 : bx;
    const pivZ = hasS ? bz + 2 : bz;
    // Angles from pivot to the two edge midpoints
    const aStart = hasN ? Math.PI : 0; // (bx+1, bz) vs (bx+1, bz+2) -> wait, let's compute exact midpoint vectors!
    void aStart;
    const mNS: [number, number] = [bx + 1.0, hasN ? bz : bz + 2.0];
    const mEW: [number, number] = [hasW ? bx : bx + 2.0, bz + 1.0];
    const th0 = Math.atan2(mNS[1] - pivZ, mNS[0] - pivX);
    let th1 = Math.atan2(mEW[1] - pivZ, mEW[0] - pivX);
    let dTh = th1 - th0;
    while (dTh > Math.PI) dTh -= Math.PI * 2;
    while (dTh < -Math.PI) dTh += Math.PI * 2;
    th1 = th0 + dTh;

    const segs = 12;
    const pts: V3[] = [];
    for (let i = 0; i <= segs; i++) {
      const a = th0 + dTh * (i / segs);
      pts.push([pivX + Math.cos(a) * 1.0, deckY, pivZ + Math.sin(a) * 1.0]);
    }
    emit2WideDeckPolyline(ctx, pts, true);
    // Support piers under the midpoint of the curve
    const mid = pts[Math.floor(segs / 2)];
    const gMid = groundHeightAt(mesh, tiles, mid[0], mid[2]);
    emitRoundPier(gSolid, mid[0], gMid, mid[2], deckY - 0.10, 0.14);
    emitHighwayLamp(ctx, mid[0], deckY + 0.058, mid[2], 0, 0);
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
    const deckY = Math.max(tileBaseY(t), groundHeightAt(mesh, tiles, seamX, seamZ)) + HIGHWAY_DECK_H;

    const pts: V3[] = isNS
      ? [
          [tx + 1.0, deckY, ty],
          [tx + 1.0, deckY, ty + 0.5],
          [tx + 1.0, deckY, ty + 1.0],
        ]
      : [
          [tx, deckY, ty + 1.0],
          [tx + 0.5, deckY, ty + 1.0],
          [tx + 1.0, deckY, ty + 1.0],
        ];
    emit2WideDeckPolyline(ctx, pts, true);

    // Piers every 2 tiles, straddling parallel surface roads and skipping piers inside perpendicular cross-streets
    if ((tx + ty) % 2 === 0) {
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
      if (!hasPerpCrossRoad) {
        if (crossesRoad) {
          // Straddle bent outside the parallel underlying road width
          const pA: [number, number] = isNS ? [tx + 0.18, ty + 0.5] : [tx + 0.5, ty + 0.18];
          const pB: [number, number] = isNS ? [tx + 1.82, ty + 0.5] : [tx + 0.5, ty + 1.82];
          emitRoundPier(gSolid, pA[0], groundHeightAt(mesh, tiles, pA[0], pA[1]), pA[1], deckY - 0.10, 0.095);
          emitRoundPier(gSolid, pB[0], groundHeightAt(mesh, tiles, pB[0], pB[1]), pB[1], deckY - 0.10, 0.095);
          gSolid.box(seamX, deckY - 0.13, seamZ, isNS ? 1.72 : 0.18, 0.07, isNS ? 0.18 : 1.72, C.pierCap);
        } else {
          const pA: [number, number] = isNS ? [tx + 0.52, ty + 0.5] : [tx + 0.5, ty + 0.52];
          const pB: [number, number] = isNS ? [tx + 1.48, ty + 0.5] : [tx + 0.5, ty + 1.48];
          emitRoundPier(gSolid, pA[0], groundHeightAt(mesh, tiles, pA[0], pA[1]), pA[1], deckY - 0.10, 0.10);
          emitRoundPier(gSolid, pB[0], groundHeightAt(mesh, tiles, pB[0], pB[1]), pB[1], deckY - 0.10, 0.10);
          gSolid.box(seamX, deckY - 0.13, seamZ, isNS ? 1.15 : 0.18, 0.06, isNS ? 0.18 : 1.15, C.pierCap);
        }
      }
      emitHighwayLamp(ctx, seamX, deckY + 0.058, seamZ, isNS ? 1 : 0, isNS ? 0 : 1);
    }
    return;
  }

  // 3. Unpaired single-tile elevated highway fallback
  const dir = t.elevatedDeck?.roadDir ?? 2;
  const isNS = dir === 0 || dir === 4;
  const deckY = Math.max(tileBaseY(t), groundHeightAt(mesh, tiles, tx + 0.5, ty + 0.5)) + HIGHWAY_DECK_H;
  const pts: V3[] = isNS
    ? [[tx + 0.5, deckY, ty], [tx + 0.5, deckY, ty + 1]]
    : [[tx, deckY, ty + 0.5], [tx + 1, deckY, ty + 0.5]];
  emitSlopedBoxSoffit(gSolid, pts, 0.88, 0.09, C.girder, -0.002);
  ctx.batches.ground.ribbon(pts, 0.88, C.asphalt, 0);
  emitSlopedCurb(gSolid, pts, 0.41, 0.065, -0.005, 0.065, C.barrier, C.barrierCap);
  emitSlopedCurb(gSolid, pts, -0.41, 0.065, -0.005, 0.065, C.barrier, C.barrierCap);
  emitDashedAlong(ctx.batches.ground, pts, 0.02, C.white, 0.002, 0);
  if ((tx + ty) % 2 === 0 && t.structure !== 'road') {
    emitRoundPier(gSolid, tx + 0.5, groundHeightAt(mesh, tiles, tx + 0.5, ty + 0.5), ty + 0.5, deckY - 0.09, 0.10);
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

  const pts: V3[] = isNS
    ? [[cx, deckY, ty], [cx, deckY, ty + 1]]
    : [[tx, deckY, cz], [tx + 1, deckY, cz]];

  // Ballast bed, stone parapets, timber sleepers, steel rails, amber third rail
  emitSlopedBoxSoffit(gSolid, pts, 0.84, 0.08, C.stoneMid, -0.002);
  gGround.ribbon(pts, 0.68, C.ballast, 0);
  emitSlopedCurb(gSolid, pts, 0.37, 0.068, -0.005, 0.075, C.stoneMid, C.stoneLight);
  emitSlopedCurb(gSolid, pts, -0.37, 0.068, -0.005, 0.075, C.stoneMid, C.stoneLight);

  // Ties
  const ties = 6;
  for (let i = 0; i < ties; i++) {
    const u = (i + 0.5) / ties;
    const x = isNS ? cx : tx + u;
    const z = isNS ? ty + u : cz;
    gSolid.box(x, deckY + 0.002, z, isNS ? 0.34 : 0.055, 0.016, isNS ? 0.055 : 0.34, C.tieWood);
  }
  // Twin steel rails & amber third rail
  gMetal.ribbon(pts, 0.025, C.railSteel, 0.022, 0.095);
  gMetal.ribbon(pts, 0.025, C.railSteel, 0.022, -0.095);
  gSolid.ribbon(pts, 0.022, C.thirdRail, 0.018, 0.165);

  // Masonry Arch Viaduct Underneath (spans cleanly over cross streets!)
  const archSpan = 0.72; // clear opening [-0.36, +0.36] inside tile
  const pierThick = 0.14; // each tile contributes half-pier at ±0.43 so adjacent tiles join into 0.28 piers!
  const deckBot = deckY - 0.08;
  const springY = Math.max(groundY + 0.18, deckBot - 0.28);
  const archRise = deckBot - 0.03 - springY;
  const halfW = 0.36;

  // Piers at tile ends
  for (const s of [-1, 1]) {
    const pOff = 0.43 * s;
    const px = isNS ? cx : cx + pOff;
    const pz = isNS ? cz + pOff : cz;
    const pgY = groundHeightAt(mesh, tiles, px, pz) - 0.04;
    const ph = deckBot - pgY;
    if (ph > 0.02) {
      gSolid.box(px, pgY, pz, isNS ? 0.76 : pierThick, ph, isNS ? pierThick : 0.76, C.stoneMid, { top: C.stoneLight });
      // Stone plinth base
      gSolid.box(px, pgY, pz, isNS ? 0.82 : pierThick + 0.04, 0.06, isNS ? pierThick + 0.04 : 0.82, C.stoneDark);
    }
  }

  // Semicircular masonry arch spandrel & recessed arch soffit
  const archSegs = 8;
  const hwArch = archSpan * 0.5;
  for (let i = 0; i < archSegs; i++) {
    const a0 = Math.PI - (i / archSegs) * Math.PI;
    const a1 = Math.PI - ((i + 1) / archSegs) * Math.PI;
    const u0 = Math.cos(a0) * hwArch;
    const u1 = Math.cos(a1) * hwArch;
    const y0 = springY + Math.sin(a0) * archRise;
    const y1 = springY + Math.sin(a1) * archRise;

    if (isNS) {
      // Spandrel faces (+X and -X outward normals)
      gSolid.quad([cx + halfW, y1, cz + u1], [cx + halfW, y0, cz + u0], [cx + halfW, deckBot, cz + u0], [cx + halfW, deckBot, cz + u1], C.stoneLight);
      gSolid.quad([cx - halfW, y0, cz + u0], [cx - halfW, y1, cz + u1], [cx - halfW, deckBot, cz + u1], [cx - halfW, deckBot, cz + u0], C.stoneMid);
      // Underside arch vault soffit (-Y downward/inward normal)
      gSolid.quad([cx + halfW, y0, cz + u0], [cx + halfW, y1, cz + u1], [cx - halfW, y1, cz + u1], [cx - halfW, y0, cz + u0], C.archSoffit);
    } else {
      // Spandrel faces (+Z and -Z outward normals)
      gSolid.quad([cx + u0, y0, cz + halfW], [cx + u1, y1, cz + halfW], [cx + u1, deckBot, cz + halfW], [cx + u0, deckBot, cz + halfW], C.stoneLight);
      gSolid.quad([cx + u1, y1, cz - halfW], [cx + u0, y0, cz - halfW], [cx + u0, deckBot, cz - halfW], [cx + u1, deckBot, cz - halfW], C.stoneMid);
      // Underside arch vault soffit (-Y downward/inward normal)
      gSolid.quad([cx + u0, y0, cz - halfW], [cx + u1, y1, cz - halfW], [cx + u1, y1, cz + halfW], [cx + u0, y0, cz + halfW], C.archSoffit);
    }
  }

  // Warm viaduct lanterns every 2 tiles (ref4_night_station.jpg)
  if ((tx + ty) % 2 === 0) {
    const side = (tx + ty) % 4 === 0 ? 0.37 : -0.37;
    const lx = isNS ? cx + side : cx;
    const lz = isNS ? cz : cz + side;
    gMetal.cylinder(lx, deckY + 0.065, lz, 0.011, 0.17, C.pole, 5);
    gEmis.box(lx, deckY + 0.235, lz, 0.036, 0.036, 0.036, C.warmLamp, { e: 1.0 });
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
  const steps = 8;
  const pts: V3[] = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    const fx = 0.5 + dx * (u - 0.5);
    const fz = 0.5 + dz * (u - 0.5);
    const clampedFx = Math.max(0, Math.min(1, fx));
    const clampedFz = Math.max(0, Math.min(1, fz));
    const y = getRampHeightAt(mesh, tiles, tx, ty, clampedFx, clampedFz);
    pts.push([tx + clampedFx, y, ty + clampedFz]);
  }

  emitSlopedBoxSoffit(gSolid, pts, 0.72, 0.075, C.girder, -0.002);
  gGround.ribbon(pts, 0.70, C.asphaltRamp, 0);
  emitSlopedCurb(gSolid, pts, 0.33, 0.055, -0.005, 0.06, C.barrier, C.barrierCap);
  emitSlopedCurb(gSolid, pts, -0.33, 0.055, -0.005, 0.06, C.barrier, C.barrierCap);
  emitDashedAlong(gGround, pts, 0.02, C.white, 0.002, 0);

  // Round concrete pier under the high end
  const highPt = pts[steps - 1];
  const gY = groundHeightAt(mesh, tiles, highPt[0], highPt[2]);
  emitRoundPier(gSolid, highPt[0], gY, highPt[2], highPt[1] - 0.075, 0.10);
}

export function emitInterchangeTile(ctx: ChunkBuildContext, _tx: number, _ty: number, t: Tile): void {
  if (!isMultiTilePrimary(t)) return;
  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;

  const paths = getCloverleafPaths(t, mesh, tiles);
  const { origin, w, h, baseY, upperAxis, upperDeck, lowerDeck, loops, slipConnectors } = paths;
  const ox = origin.x;
  const oz = origin.y;

  // 1. Landscaped grass infield across full multi-tile footprint
  gGround.quad(
    [ox, baseY + 0.004, oz],
    [ox, baseY + 0.004, oz + h],
    [ox + w, baseY + 0.004, oz + h],
    [ox + w, baseY + 0.004, oz],
    C.infieldGrass
  );

  // Small decorative trees inside the cloverleaf loop centers (for 4x4)
  if (w >= 4 && h >= 4) {
    const cx = ox + w * 0.5;
    const cz = oz + h * 0.5;
    for (const [sx, sz] of [
      [-1.24, -1.04],
      [1.24, -1.04],
      [1.24, 1.04],
      [-1.24, 1.04],
    ]) {
      emitBroadleafTree(gSolid, cx + sx, baseY + 0.004, cz + sz, 0.54, C.leaf);
    }
  }

  // 2. Lower cross road deck (at baseY + ROAD_LIFT, aligns flush with surface streets)
  const lowerWidth = w >= 4 ? 0.84 : 0.72;
  gGround.ribbon(lowerDeck, lowerWidth, C.asphalt, 0);
  emitSlopedCurb(gSolid, lowerDeck, lowerWidth * 0.5 - 0.03, 0.03, -0.005, 0.055, C.barrier, C.barrierCap);
  emitSlopedCurb(gSolid, lowerDeck, -(lowerWidth * 0.5 - 0.03), 0.03, -0.005, 0.055, C.barrier, C.barrierCap);
  emitDashedAlong(gGround, lowerDeck, 0.02, C.white, 0.002, 0);

  // 3. 4 Smooth Catmull-Rom Loop Ramps (or 2 for 3x3 T)
  for (const loopPts of loops) {
    emitSlopedBoxSoffit(gSolid, loopPts, 0.38, 0.055, C.girder, -0.002);
    gGround.ribbon(loopPts, 0.36, C.asphaltRamp, 0);
    emitSlopedCurb(gSolid, loopPts, 0.175, 0.045, -0.005, 0.04, C.barrier, C.barrierCap);
    emitSlopedCurb(gSolid, loopPts, -0.175, 0.045, -0.005, 0.04, C.barrier, C.barrierCap);
    emitDashedAlong(gGround, loopPts, 0.015, C.white, 0.002, 0);

    // Piers under elevated portions of each loop
    for (const idxFrac of [0.52, 0.78]) {
      const idx = Math.min(loopPts.length - 1, Math.floor(loopPts.length * idxFrac));
      const p = loopPts[idx];
      if (p[1] > baseY + 0.16) {
        emitRoundPier(gSolid, p[0], baseY, p[2], p[1] - 0.055, 0.075);
      }
    }
  }

  // 4. Outer perimeter slip connectors aligning flush with adjacent highway_ramp tiles
  for (const slipPts of slipConnectors) {
    emitSlopedBoxSoffit(gSolid, slipPts, 0.52, 0.07, C.girder, -0.002);
    gGround.ribbon(slipPts, 0.50, C.asphaltRamp, 0);
    emitSlopedCurb(gSolid, slipPts, 0.24, 0.052, -0.005, 0.048, C.barrier, C.barrierCap);
    emitSlopedCurb(gSolid, slipPts, -0.24, 0.052, -0.005, 0.048, C.barrier, C.barrierCap);
    emitDashedAlong(gGround, slipPts, 0.018, C.white, 0.002, 0);
    const mid = slipPts[Math.floor(slipPts.length * 0.5)];
    emitRoundPier(gSolid, mid[0], baseY, mid[2], mid[1] - 0.07, 0.085);
  }

  // 5. Upper 2-wide flyover deck
  emit2WideDeckPolyline(ctx, upperDeck, true);

  // Flyover piers flanking the lower cross road cleanly
  const upperY = baseY + HIGHWAY_DECK_H;
  const cx = ox + w * 0.5;
  const cz = oz + h * 0.5;
  const pierOffsets = w >= 4 ? [-1.15, 1.15] : [-0.88, 0.88];
  for (const off of pierOffsets) {
    if (upperAxis === 'NS') {
      emitRoundPier(gSolid, cx - 0.52, baseY, cz + off, upperY - 0.10, 0.11);
      emitRoundPier(gSolid, cx + 0.52, baseY, cz + off, upperY - 0.10, 0.11);
      gSolid.box(cx, upperY - 0.13, cz + off, 1.25, 0.06, 0.18, C.pierCap);
      emitHighwayLamp(ctx, cx, upperY + 0.058, cz + off, 1, 0);
    } else {
      emitRoundPier(gSolid, cx + off, baseY, cz - 0.52, upperY - 0.10, 0.11);
      emitRoundPier(gSolid, cx + off, baseY, cz + 0.52, upperY - 0.10, 0.11);
      gSolid.box(cx + off, upperY - 0.13, cz, 0.18, 0.06, 1.25, C.pierCap);
      emitHighwayLamp(ctx, cx + off, upperY + 0.058, cz, 0, 1);
    }
  }
  void ROAD_LIFT;
}
