/**
 * Mountain Tunnel Portals (twin-bore & single-bore, road & rail)
 * and Surface Rail Tracks (ballast, sleepers, twin steel rails across ortho & diag).
 */
import { CardinalDir8, Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { GeoBatch, V3, rgb, shade } from '../geoKit.ts';
import { emitSlopedBoxSoffit } from './elevated.ts';
import {
  buildRoadSpline,
  surfaceRoadYAt,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';

const C = {
  concrete: rgb('#b6bcc4'),
  concreteDark: rgb('#8f96a0'),
  concreteCap: rgb('#dbe1e8'),
  archRing: rgb('#bfb8a8'),
  boreVoid: rgb('#080c15'),
  asphalt: rgb('#3d434b'),
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  barrier: rgb('#cbd5e1'),
  barrierCap: rgb('#e2e8f0'),
  warmLight: rgb('#fbbf24'),
  // Rail
  ballast: rgb('#6b6964'),
  tieWood: rgb('#5a381e'),
  railSteel: rgb('#dce2ea'),
};

function resolvePortalOutDir(tiles: Tile[][], tx: number, ty: number, fallback: 0 | 2 | 4 | 6): 0 | 2 | 4 | 6 {
  const dirs: ReadonlyArray<{ dir: 0 | 2 | 4 | 6; dx: number; dy: number }> = [
    { dir: 0, dx: 0, dy: -1 },
    { dir: 2, dx: 1, dy: 0 },
    { dir: 4, dx: 0, dy: 1 },
    { dir: 6, dx: -1, dy: 0 },
  ];
  const selfElev = tiles[ty]?.[tx]?.elevation ?? 0;
  let bestDir: 0 | 2 | 4 | 6 | null = null;
  let bestScore = -999;

  for (const d of dirs) {
    const nt = tiles[ty + d.dy]?.[tx + d.dx];
    if (!nt) continue;
    if (nt.isTunnel || nt.tunnelTube) continue;
    let score = 0;
    if (nt.elevatedDeck || nt.structure === 'highway_interchange' || nt.structure === 'road' || nt.structure === 'rail_track') {
      score += 10;
    }
    if (nt.elevation <= selfElev) score += 4 + (selfElev - nt.elevation);
    if (d.dir === fallback) score += 2;
    if (score > bestScore) {
      bestScore = score;
      bestDir = d.dir;
    }
  }
  return bestDir ?? fallback;
}

function emitSleepersAlong(g: GeoBatch, pts: V3[], spacing = 0.15): void {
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
      g.box(px, py + 0.002, pz, 0.048, 0.018, 0.34, C.tieWood, { rotY });
      nextD += spacing;
    }
    acc += len;
  }
}

export function emitTunnelPortalTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const tube = t.tunnelTube;
  if (!tube || !tube.isPortal) return; // Interior tunnel tiles emit ZERO geometry

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const fallbackDir: 0 | 2 | 4 | 6 = tube.portalDir ?? (tube.axis === 'NS' ? 4 : 2);
  const outDir = resolvePortalOutDir(tiles, tx, ty, fallbackDir);

  // Outward unit vector (fx, fz) and right-hand lateral vector (rx, rz)
  const dirMap: Record<0 | 2 | 4 | 6, [number, number]> = {
    0: [0, -1],
    2: [1, 0],
    4: [0, 1],
    6: [-1, 0],
  };
  const [fx, fz] = dirMap[outDir];
  const rx = -fz;
  const rz = fx;

  // Check for twin-bore partner sharing groupId along lateral axis
  const latStepX = Math.abs(rx);
  const latStepZ = Math.abs(rz);
  const prevPartner = tiles[ty - latStepZ]?.[tx - latStepX];
  const nextPartner = tiles[ty + latStepZ]?.[tx + latStepX];
  const isPrevSame = Boolean(prevPartner?.tunnelTube?.isPortal && prevPartner.tunnelTube.groupId === tube.groupId);
  const isNextSame = Boolean(nextPartner?.tunnelTube?.isPortal && nextPartner.tunnelTube.groupId === tube.groupId);

  // If paired, emit unified twin-bore portal ONCE from the lesser-coordinate tile
  if (isPrevSame) return;
  const isTwin = isNextSame;

  // Portal centerline origin in world space
  const centerX = isTwin ? tx + 0.5 + latStepX * 0.5 : tx + 0.5;
  const centerZ = isTwin ? ty + 0.5 + latStepZ * 0.5 : ty + 0.5;

  // Outward neighbor check to align deck height seamlessly with elevated highway / interchange / surface road
  const outNx = tx + fx;
  const outNz = ty + fz;
  const outTile = tiles[outNz]?.[outNx];
  const isElevApproach = Boolean(
    outTile &&
      (outTile.elevatedDeck?.kind === 'highway' ||
        outTile.structure === 'highway_interchange' ||
        (outTile.structure === 'highway_ramp' && outTile.elevatedDeck?.rampConnectDir !== (outDir as CardinalDir8)))
  );

  const faceFwd = isElevApproach ? -0.05 : -0.10; // headwall front face embedded into hillside
  const groundEdgeY = groundHeightAt(mesh, tiles, centerX + fx * 0.49, centerZ + fz * 0.49);
  const deckY = isElevApproach && outTile
    ? tileBaseY(outTile) + HIGHWAY_DECK_H
    : Math.max(
        surfaceRoadYAt(mesh, tiles, centerX + fx * 0.49, centerZ + fz * 0.49),
        surfaceRoadYAt(mesh, tiles, centerX + fx * faceFwd, centerZ + fz * faceFwd)
      );

  // Helper to convert portal-local (lat, fwd, y) -> world V3
  // fwd = 0 is tile center, fwd = +0.5 is outward tile edge, fwd = -0.5 is mountain-side edge
  const P = (lat: number, fwd: number, y: number): V3 => [
    centerX + rx * lat + fx * fwd,
    y,
    centerZ + rz * lat + fz * fwd,
  ];

  const halfTotalW = isTwin ? 0.98 : 0.49;
  const backFwd = -0.48; // embedded deep into the mountain face
  const headwallBase = Math.min(groundEdgeY, deckY) - 0.35;
  const maxTerrainBehind = Math.max(
    groundHeightAt(mesh, tiles, centerX - fx * 0.45, centerZ - fz * 0.45),
    tileBaseY(t)
  );
  const headwallTop = isElevApproach
    ? Math.max(deckY + 0.52, maxTerrainBehind + 0.04)
    : deckY + 0.40;

  // 1. Concrete Portal Headwall Mass & Coping Cap
  const wallDepth = faceFwd - backFwd;
  const wallMidFwd = (faceFwd + backFwd) * 0.5;
  const isOutNS = fx === 0;
  const headCol = isElevApproach ? C.concrete : C.concreteDark;
  const capCol = isElevApproach ? C.concreteCap : rgb('#78ad44');
  gSolid.box(
    centerX + fx * wallMidFwd,
    headwallBase,
    centerZ + fz * wallMidFwd,
    isOutNS ? halfTotalW * 2 : wallDepth,
    headwallTop - headwallBase,
    isOutNS ? wallDepth : halfTotalW * 2,
    headCol,
    { top: capCol }
  );
  // Stepped architectural coping cornice across top of portal (turf berm on ground-level portals)
  gSolid.box(
    centerX + fx * (wallMidFwd + 0.02),
    headwallTop,
    centerZ + fz * (wallMidFwd + 0.02),
    isOutNS ? halfTotalW * 2 + 0.05 : wallDepth + 0.05,
    isElevApproach ? 0.065 : 0.03,
    isOutNS ? wallDepth + 0.05 : halfTotalW * 2 + 0.05,
    capCol
  );

  // Flared concrete wingwalls on both outer sides
  for (const s of [-1, 1]) {
    const latOut = s * (halfTotalW - 0.05);
    const wingH = (headwallTop - headwallBase) * 0.62;
    const p0 = P(latOut, faceFwd, headwallBase);
    const p1 = P(latOut, 0.46, headwallBase);
    const p2 = P(latOut, 0.46, deckY + 0.14);
    const p3 = P(latOut, faceFwd, headwallBase + wingH);
    if (s > 0) gSolid.quad(p0, p1, p2, p3, C.concreteDark);
    else gSolid.quad(p1, p0, p3, p2, C.concreteDark);
  }

  // 2. Arched Bore Openings (2 for twin-bore, 1 for single-bore)
  const boreCenters = isTwin ? [-0.48, 0.48] : [0];
  const boreR = 0.34;
  const boreWallH = 0.14;
  const archSegs = 8;

  for (const bc of boreCenters) {
    // Dark recessed tunnel interior box slightly in front of headwall face
    const darkW = boreR * 1.92;
    const darkH = boreWallH + boreR * 0.92;
    gSolid.box(
      centerX + rx * bc + fx * (faceFwd + 0.015),
      deckY,
      centerZ + rz * bc + fz * (faceFwd + 0.015),
      isOutNS ? darkW : 0.05,
      darkH,
      isOutNS ? 0.05 : darkW,
      C.boreVoid
    );

    // Raised horseshoe arch ring frame protruding from headwall
    for (let i = 0; i < archSegs; i++) {
      const a0 = (i / archSegs) * Math.PI;
      const a1 = ((i + 1) / archSegs) * Math.PI;
      const rIn = boreR;
      const rOut = boreR + 0.1;
      const x0In = bc + Math.cos(a0) * rIn;
      const y0In = deckY + boreWallH + Math.sin(a0) * rIn;
      const x1In = bc + Math.cos(a1) * rIn;
      const y1In = deckY + boreWallH + Math.sin(a1) * rIn;
      const x0Out = bc + Math.cos(a0) * rOut;
      const y0Out = deckY + boreWallH + Math.sin(a0) * rOut;
      const x1Out = bc + Math.cos(a1) * rOut;
      const y1Out = deckY + boreWallH + Math.sin(a1) * rOut;

      const q0 = P(x0In, faceFwd + 0.06, y0In);
      const q1 = P(x0Out, faceFwd + 0.06, y0Out);
      const q2 = P(x1Out, faceFwd + 0.06, y1Out);
      const q3 = P(x1In, faceFwd + 0.06, y1In);
      const b0 = P(x0In, faceFwd, y0In);
      const b1 = P(x0Out, faceFwd, y0Out);
      const b2 = P(x1Out, faceFwd, y1Out);
      const b3 = P(x1In, faceFwd, y1In);
      // Front face (+f outward), outer rim (+radial), inner soffit (-radial)
      gSolid.quad(q0, q3, q2, q1, C.archRing);
      gSolid.quad(q1, q2, b2, b1, shade(C.archRing, 0.88));
      gSolid.quad(b0, b3, q3, q0, shade(C.archRing, 0.72));
    }

    // Keystone at the crown of the arch ring
    {
      const kc = P(bc, faceFwd + 0.04, deckY + boreWallH + boreR + 0.05);
      gSolid.box(kc[0], kc[1] - 0.05, kc[2], isOutNS ? 0.075 : 0.05, 0.13, isOutNS ? 0.05 : 0.075, rgb('#d8d1bf'));
    }
    // Warm glowing interior tunnel ceiling strip
    gEmis.box(
      centerX + rx * bc + fx * (faceFwd + 0.045),
      deckY + boreWallH + boreR * 0.78,
      centerZ + rz * bc + fz * (faceFwd + 0.045),
      isOutNS ? 0.24 : 0.04,
      0.035,
      isOutNS ? 0.04 : 0.24,
      C.warmLight,
      { e: 0.85 }
    );
  }

  // 3. Approach Deck from inside bore out to tile edge (z = 47.0 in showcase)
  const approachPts: V3[] = [];
  if (isElevApproach) {
    approachPts.push(P(0, faceFwd + 0.02, deckY), P(0, 0.50, deckY));
  } else {
    const startFwd = faceFwd + 0.02;
    const endFwd = 0.50;
    const steps = 4;
    for (let i = 0; i <= steps; i++) {
      const fwd = startFwd + ((endFwd - startFwd) * i) / steps;
      const wx = centerX + fx * fwd;
      const wz = centerZ + fz * fwd;
      const fwdSample = Math.min(fwd, 0.49999);
      const sx = centerX + fx * fwdSample;
      const sz = centerZ + fz * fwdSample;
      approachPts.push([wx, surfaceRoadYAt(mesh, tiles, sx, sz), wz]);
    }
  }
  const deckW = isTwin ? 1.88 : 0.88;
  emitSlopedBoxSoffit(gSolid, approachPts, deckW, 0.10, C.concreteDark, -0.002);
  if (tube.kind === 'rail') {
    gGround.ribbon(approachPts, isTwin ? 1.48 : 0.64, C.ballast, 0);
    for (const bc of boreCenters) {
      gMetal.ribbon(approachPts, 0.024, C.railSteel, 0.02, bc - 0.09);
      gMetal.ribbon(approachPts, 0.024, C.railSteel, 0.02, bc + 0.09);
    }
  } else {
    gGround.ribbon(approachPts, deckW, C.asphalt, 0);
    emitSlopedCurb(gSolid, approachPts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.07, C.barrier, C.barrierCap);
    emitSlopedCurb(gSolid, approachPts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.07, C.barrier, C.barrierCap);
    if (isTwin) {
      emitSlopedCurb(gSolid, approachPts, 0, 0.055, -0.005, 0.068, C.barrier, C.barrierCap);
      gGround.ribbon(approachPts, 0.018, C.yellow, 0.002, 0.08);
      gGround.ribbon(approachPts, 0.018, C.yellow, 0.002, -0.08);
      gGround.ribbon(approachPts, 0.02, C.white, 0.002, 0.46);
      gGround.ribbon(approachPts, 0.02, C.white, 0.002, -0.46);
    } else {
      gGround.ribbon(approachPts, 0.02, C.white, 0.002, 0);
    }
  }

  // Support piers under approach deck if elevated above ground
  if (deckY > groundEdgeY + 0.12) {
    for (const bc of boreCenters) {
      const px = centerX + rx * bc + fx * 0.34;
      const pz = centerZ + rz * bc + fz * 0.34;
      const gy = groundHeightAt(mesh, tiles, px, pz) - 0.04;
      const ph = deckY - 0.10 - gy;
      if (ph > 0.02) {
        gSolid.cylinder(px, gy, pz, 0.10, ph, C.concreteDark, 10);
      }
    }
  }
}

export function emitRailTrackTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.isTunnel && !t.tunnelTube?.isPortal) return;

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;

  const spline = buildRoadSpline(tiles, mesh, tx, ty, { samplesPerTile: 5, layer: 'surface' });
  const topo = spline.topology;
  const railCount =
    ((topo.railMask & 1) ? 1 : 0) +
    ((topo.railMask & 2) ? 1 : 0) +
    ((topo.railMask & 4) ? 1 : 0) +
    ((topo.railMask & 8) ? 1 : 0);

  const isRailBend = railCount === 2 && topo.diagMask === 0 && topo.railMask !== 5 && topo.railMask !== 10;

  if (isRailBend) {
    gGround.ribbon(spline.centerline, 0.46, C.ballast, 0);
    emitSleepersAlong(gSolid, spline.centerline, 0.15);
    gMetal.ribbon(spline.centerline, 0.026, C.railSteel, 0.022, 0.09);
    gMetal.ribbon(spline.centerline, 0.026, C.railSteel, 0.022, -0.09);
    return;
  }

  if (spline.arms.length > 0) {
    // Center ballast pad
    const yMid = surfaceRoadYAt(mesh, tiles, tx + 0.5, ty + 0.5);
    gGround.box(tx + 0.5, yMid, ty + 0.5, 0.44, 0.002, 0.44, C.ballast, { noBottom: true });
    for (const arm of spline.arms) {
      gGround.ribbon(arm.pts, 0.46, C.ballast, 0);
      emitSleepersAlong(gSolid, arm.pts, 0.15);
      gMetal.ribbon(arm.pts, 0.026, C.railSteel, 0.022, 0.09);
      gMetal.ribbon(arm.pts, 0.026, C.railSteel, 0.022, -0.09);
    }
    return;
  }

  // Isolated rail tile fallback
  gGround.ribbon(spline.centerline, 0.46, C.ballast, 0);
  emitSleepersAlong(gSolid, spline.centerline, 0.15);
  gMetal.ribbon(spline.centerline, 0.026, C.railSteel, 0.022, 0.09);
  gMetal.ribbon(spline.centerline, 0.026, C.railSteel, 0.022, -0.09);
  void ROAD_LIFT;
}
