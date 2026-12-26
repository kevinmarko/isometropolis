/**
 * Mountain Tunnel Portals (twin-bore & single-bore, road & rail)
 * and Surface Rail Tracks (ballast, sleepers, twin steel rails across ortho & diag).
 */
import { CardinalDir8, type CurveTileGeom, MAP_SIZE, Tile, getRailCurveGeom } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { V3, rgb, shade } from '../geoKit.ts';
import {
  type DeckFrame,
  HIGHWAY_DECK_ASPHALT,
  buildDeckFrames,
  emitHighwayDeck,
  emitProfile,
  emitSlopedBoxSoffit,
  orientedQuad,
  orientedTri,
} from './elevated.ts';
import { elRailNodeY } from './elRailProfile.ts';
import {
  buildRoadSpline,
  surfaceRoadYAt,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';
import {
  RAIL_GAUGE_HALF,
  RAIL_HEAD_Y,
  RAIL_WIRE_H,
  bezierCurvatureAt,
  bezierEndCurvatures,
  nearOnly,
  offsetPolyline,
  railCurveEdgeFactors,
  railEdgeFactor,
} from './railGeom.ts';
import { hasNearbyRailOverpass, railOverpassLift } from './overpassGeometry.ts';
import {
  clampOffset,
  emitCatenaryPortal,
  emitClampedBallast,
  emitDoubleTrackAlong,
  emitSleepersAlong,
  emitUpQuad,
  frameCurvatures,
} from './railTrack.ts';

const C = {
  // [ad11] Portal stone warmed from a cool blue-grey (it read as a foreign pale slab on the green hillside) to the same
  // warm cream family as the highway parapets (#cfc8bb) and the arch ring (#bfb8a8).
  concrete: rgb('#bdb6a8'),
  concreteDark: rgb('#928b7f'),
  concreteCap: rgb('#dcd6c9'),
  archRing: rgb('#bfb8a8'),
  boreVoid: rgb('#080c15'),
  asphalt: HIGHWAY_DECK_ASPHALT,
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  barrier: rgb('#cfc8bb'), // [ad11] was #cbd5e1 / #e2e8f0: now the highway parapet pair (elevated.ts), so the approach reads as one road
  barrierCap: rgb('#e4ded2'),
  warmLight: rgb('#fbbf24'),
  // Rail
  // [ad11] matches railTrack.ts / the viaduct bed: lighter gravel and weathered ties
  ballast: rgb('#7c7a73'),
  ballastTop: rgb('#908c83'),
  railTop: rgb('#eef2f6'),
  tieWood: rgb('#6b4a2e'),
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

function resolvePortalOutDirForTile(tiles: Tile[][], pt: Tile): 0 | 2 | 4 | 6 {
  const tube = pt.tunnelTube!;
  const fallbackDir: 0 | 2 | 4 | 6 = tube.portalDir ?? (tube.axis === 'NS' ? 4 : 2);
  // The sim stores the true outward dir; only guess (legacy saves, hand-placed tubes) when it is missing or its
  // outward tile is another tunnel tile, which can never be the open side.
  const sNt =
    tube.portalDir !== undefined
      ? tiles[pt.y + (tube.portalDir === 4 ? 1 : tube.portalDir === 0 ? -1 : 0)]?.[
          pt.x + (tube.portalDir === 2 ? 1 : tube.portalDir === 6 ? -1 : 0)
        ]
      : undefined;
  return tube.portalDir !== undefined && sNt && !sNt.isTunnel && !sNt.tunnelTube
    ? tube.portalDir
    : resolvePortalOutDir(tiles, pt.x, pt.y, fallbackDir);
}

export function emitTunnelPortalTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const tube = t.tunnelTube;
  if (!tube || !tube.isPortal) return; // Interior tunnel tiles emit ZERO geometry

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const outDir = resolvePortalOutDirForTile(tiles, t);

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
  const baseCenterX = isTwin ? tx + 0.5 + latStepX * 0.5 : tx + 0.5;
  const baseCenterZ = isTwin ? ty + 0.5 + latStepZ * 0.5 : ty + 0.5;

  // Outward neighbor check to align deck height seamlessly with elevated highway / el_rail / interchange / surface road
  const outNx = tx + fx;
  const outNz = ty + fz;
  const outTile = tiles[outNz]?.[outNx];
  const isElRailApproach = Boolean(
    outTile &&
      outTile.elevatedDeck?.kind === 'el_rail' &&
      (!outTile.elevatedDeck.isRamp || outTile.elevatedDeck.rampConnectDir === (outDir as CardinalDir8))
  );
  const isElevApproach = Boolean(
    isElRailApproach ||
      (outTile &&
        (outTile.elevatedDeck?.kind === 'highway' ||
          outTile.structure === 'highway_interchange' ||
          (outTile.structure === 'highway_ramp' && outTile.elevatedDeck?.rampConnectDir !== (outDir as CardinalDir8))))
  );

  const halfTotalW = isTwin ? 0.98 : 0.49;
  const adjPortalAt = (s: -1 | 1): Tile | undefined => {
    const ax = Math.floor(baseCenterX + rx * s * (halfTotalW + 0.5));
    const az = Math.floor(baseCenterZ + rz * s * (halfTotalW + 0.5));
    return tiles[az]?.[ax];
  };
  const adjNegTile = adjPortalAt(-1);
  const adjPosTile = adjPortalAt(1);
  const hasAdjNeg = Boolean(adjNegTile?.tunnelTube?.isPortal && resolvePortalOutDirForTile(tiles, adjNegTile) === outDir);
  const hasAdjPos = Boolean(adjPosTile?.tunnelTube?.isPortal && resolvePortalOutDirForTile(tiles, adjPosTile) === outDir);

  const faceFwd = isElevApproach ? -0.05 : -0.10; // headwall front face embedded into hillside
  const portalCg: CurveTileGeom | undefined = tube.kind === 'rail' ? getRailCurveGeom(t) : t.curveGeom;
  const useCurvePortal = Boolean(portalCg && !isTwin && !hasAdjNeg && !hasAdjPos && !isElevApproach);

  let centerX = baseCenterX;
  let centerZ = baseCenterZ;
  let curveMouthU = 0.4;
  let curveSeamIsOut = true;
  let curveSkipsMouth = false;
  let cubicApproach: { p0: [number, number]; p1: [number, number]; p2: [number, number]; p3: [number, number] } | null = null;
  let curveMouthTan: [number, number] = [fx, fz];
  let curveEndTan: [number, number] = [fx, fz];
  const evalPortalCg = (u: number): [number, number] => {
    const cg = portalCg!;
    const mu = 1 - u;
    return [
      tx + mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0],
      ty + mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1],
    ];
  };
  if (useCurvePortal && portalCg) {
    curveSeamIsOut = (portalCg.outPt[0] - portalCg.inPt[0]) * fx + (portalCg.outPt[1] - portalCg.inPt[1]) * fz >= 0;
    const uEnd = curveSeamIsOut ? 1 : 0;
    const seamPt = evalPortalCg(uEnd);
    curveEndTan = curveSeamIsOut ? portalCg.tOut : [-portalCg.tIn[0], -portalCg.tIn[1]];
    let bestU = 0.5;
    let bestErr = Infinity;
    for (let i = 0; i <= 32; i++) {
      const u = i / 32;
      const [wx, wz] = evalPortalCg(u);
      const fwdVal = (wx - baseCenterX) * fx + (wz - baseCenterZ) * fz;
      const err = Math.abs(fwdVal - faceFwd);
      if (err < bestErr) {
        bestErr = err;
        bestU = u;
      }
    }
    curveMouthU = Math.max(0.30, Math.min(0.70, bestU));
    const [mouthX, mouthZ] = evalPortalCg(curveMouthU);
    const mouthFwd = (mouthX - baseCenterX) * fx + (mouthZ - baseCenterZ) * fz;
    if (bestErr > 0.08 || Math.abs(mouthFwd - faceFwd) > 0.08) {
      curveSkipsMouth = true;
      const aimPt: [number, number] = [seamPt[0] - curveEndTan[0] * 0.22, seamPt[1] - curveEndTan[1] * 0.22];
      const latShift = Math.max(-0.18, Math.min(0.18, (aimPt[0] - baseCenterX) * rx + (aimPt[1] - baseCenterZ) * rz));
      centerX = baseCenterX + rx * latShift;
      centerZ = baseCenterZ + rz * latShift;
      curveMouthTan = [fx, fz];
      const q0: [number, number] = [centerX + fx * (faceFwd + 0.02), centerZ + fz * (faceFwd + 0.02)];
      const q3: [number, number] = seamPt;
      const dist = Math.hypot(q3[0] - q0[0], q3[1] - q0[1]);
      const h = dist * 0.35;
      cubicApproach = {
        p0: q0,
        p1: [q0[0] + fx * h, q0[1] + fz * h],
        p2: [q3[0] - curveEndTan[0] * h, q3[1] - curveEndTan[1] * h],
        p3: q3,
      };
    } else {
      const latShift = Math.max(-0.18, Math.min(0.18, (mouthX - baseCenterX) * rx + (mouthZ - baseCenterZ) * rz));
      centerX = baseCenterX + rx * latShift;
      centerZ = baseCenterZ + rz * latShift;
      const mu = 1 - curveMouthU;
      const mdx = 2 * mu * (portalCg.ctrlPt[0] - portalCg.inPt[0]) + 2 * curveMouthU * (portalCg.outPt[0] - portalCg.ctrlPt[0]);
      const mdz = 2 * mu * (portalCg.ctrlPt[1] - portalCg.inPt[1]) + 2 * curveMouthU * (portalCg.outPt[1] - portalCg.ctrlPt[1]);
      const ml = Math.hypot(mdx, mdz) || 1;
      curveMouthTan = curveSeamIsOut ? [mdx / ml, mdz / ml] : [-mdx / ml, -mdz / ml];
    }
  }

  const groundEdgeY = groundHeightAt(
    mesh,
    tiles,
    Math.max(tx, Math.min(tx + 1 - 1e-5, centerX + fx * 0.49)),
    Math.max(ty, Math.min(ty + 1 - 1e-5, centerZ + fz * 0.49))
  );
  const deckY =
    isElRailApproach && outTile
      ? elRailNodeY(mesh, tiles, outNx, outNz)
      : isElevApproach && outTile
        ? tileBaseY(outTile) + HIGHWAY_DECK_H
        : surfaceRoadYAt(
            mesh,
            tiles,
            Math.max(tx, Math.min(tx + 1 - 1e-5, centerX + fx * (faceFwd + 0.02))),
            Math.max(ty, Math.min(ty + 1 - 1e-5, centerZ + fz * (faceFwd + 0.02)))
          );

  // Helper to convert portal-local (lat, fwd, y) -> world V3
  // fwd = 0 is tile center, fwd = +0.5 is outward tile edge, fwd = -0.5 is mountain-side edge
  const P = (lat: number, fwd: number, y: number): V3 => [
    centerX + rx * lat + fx * fwd,
    y,
    centerZ + rz * lat + fz * fwd,
  ];

  const latNeg = -(hasAdjNeg ? (isTwin ? 1.0 : 0.5) : halfTotalW);
  const latPos = +(hasAdjPos ? (isTwin ? 1.0 : 0.5) : halfTotalW);
  const latMid = (latNeg + latPos) * 0.5;
  const totalW = latPos - latNeg;

  const backFwd = -0.48; // embedded deep into the mountain face
  const headwallBase = Math.min(groundEdgeY, deckY) - 0.35;
  const boreR = 0.32;
  const boreWallH = 0.11;
  const headwallTop = deckY + boreWallH + boreR + 0.10;
  const isOutNS = fx === 0;
  const fwdHint = (s: number): V3 => [fx * s, 0, fz * s];
  const latHint = (s: number): V3 => [rx * s, 0, rz * s];

  // 1. Concrete headwall mass, coping and pilasters
  const wallDepth = faceFwd - backFwd;
  const wallMidFwd = (faceFwd + backFwd) * 0.5;
  const hwCenter = P(latMid, wallMidFwd, 0);
  gSolid.box(
    hwCenter[0],
    headwallBase,
    hwCenter[2],
    isOutNS ? totalW : wallDepth,
    headwallTop - headwallBase,
    isOutNS ? wallDepth : totalW,
    C.concrete,
    { top: C.concreteCap, noBottom: true }
  );
  // Projecting coping cornice (flush on shared seams so adjacent portals never overlap/z-fight)
  const copNeg = hasAdjNeg ? latNeg : latNeg - 0.03;
  const copPos = hasAdjPos ? latPos : latPos + 0.03;
  const copCenter = P((copNeg + copPos) * 0.5, wallMidFwd + 0.03, 0);
  gSolid.box(
    copCenter[0],
    headwallTop,
    copCenter[2],
    isOutNS ? copPos - copNeg : wallDepth + 0.06,
    0.05,
    isOutNS ? wallDepth + 0.06 : copPos - copNeg,
    C.concreteCap,
    { sides: C.concreteDark, noBottom: true }
  );
  // Pilasters at outer ends, twin center, and once per shared adjacent-portal seam
  const pilasterLats: number[] = [];
  if (!hasAdjNeg) pilasterLats.push(-(halfTotalW - 0.05));
  if (isTwin) pilasterLats.push(0);
  if (!hasAdjPos) pilasterLats.push(halfTotalW - 0.05);
  if (hasAdjPos) pilasterLats.push(latPos);
  for (const pl of pilasterLats) {
    const pc = P(pl, faceFwd + 0.018, 0);
    gSolid.box(pc[0], headwallBase, pc[2], isOutNS ? 0.1 : 0.036, headwallTop - headwallBase, isOutNS ? 0.036 : 0.1, C.concreteCap, {
      sides: C.concrete,
      noBottom: true,
    });
  }

  // 2. Architectural battered retaining wingwalls & compact turf collar tying the portal cleanly into the hillside
  {
    const yCap = headwallTop + 0.045;
    const turf = rgb('#66983a');
    const turfSlope = rgb('#538731');
    const backCollarFwd = -0.52;
    const gHill = (lat: number, fwd: number): number => {
      const p = P(lat, fwd, 0);
      return groundHeightAt(mesh, tiles, p[0], p[2]);
    };
    const yBackL = Math.min(yCap, Math.max(headwallBase + 0.08, gHill(latNeg, backCollarFwd)));
    const yBackR = Math.min(yCap, Math.max(headwallBase + 0.08, gHill(latPos, backCollarFwd)));
    // Sodded crown collar directly behind the headwall coping down/up to the natural mountain slope
    orientedQuad(
      gSolid,
      P(latNeg, backFwd, yCap - 0.01),
      P(latPos, backFwd, yCap - 0.01),
      P(latPos, backCollarFwd, yBackR),
      P(latNeg, backCollarFwd, yBackL),
      turf,
      [0, 1, 0]
    );

    // Flared concrete retaining wingwalls on unshared outer sides only
    const wingThick = 0.085;
    const wingFwd = faceFwd + 0.28;
    for (const s of [-1, 1]) {
      if ((s === -1 && hasAdjNeg) || (s === 1 && hasAdjPos)) continue;
      const innerLat = s * (halfTotalW - 0.02);
      const outerLat = innerLat + s * wingThick;
      const flareInLat = innerLat + s * 0.08;
      const flareOutLat = flareInLat + s * wingThick;
      const yHi = headwallTop - 0.08;
      const yFootGround = Math.min(yHi - 0.12, Math.max(deckY - 0.12, gHill(flareOutLat, wingFwd)));
      const yLo = yFootGround + 0.09;
      const yBase = Math.min(headwallBase, yFootGround - 0.15);

      const iTopA = P(innerLat, faceFwd, yHi);
      const oTopA = P(outerLat, faceFwd, yHi);
      const iTopB = P(flareInLat, wingFwd, yLo);
      const oTopB = P(flareOutLat, wingFwd, yLo);
      const iBotA = P(innerLat, faceFwd, yBase);
      const oBotA = P(outerLat, faceFwd, yBase);
      const iBotB = P(flareInLat, wingFwd, yBase);
      const oBotB = P(flareOutLat, wingFwd, yBase);

      // Outer, inner, front-toe, and sloped stone-coping faces of the wingwall
      orientedQuad(gSolid, oBotA, oBotB, oTopB, oTopA, C.concreteDark, latHint(s));
      orientedQuad(gSolid, iBotA, iTopA, iTopB, iBotB, C.concrete, latHint(-s));
      orientedQuad(gSolid, iBotB, iTopB, oTopB, oBotB, C.concreteDark, fwdHint(1));
      orientedQuad(gSolid, iTopA, oTopA, oTopB, iTopB, C.concreteCap, [0, 1, 0]);

      // Side cheek closing the back of the headwall into the hillside
      const cheekLat = s < 0 ? latNeg : latPos;
      const bCheekBot = P(cheekLat, backCollarFwd, yBase);
      const bCheekTop = P(cheekLat, backCollarFwd, s < 0 ? yBackL : yBackR);
      orientedQuad(
        gSolid,
        P(cheekLat, backFwd, yBase),
        bCheekBot,
        bCheekTop,
        P(cheekLat, backFwd, yCap - 0.01),
        turfSlope,
        latHint(s)
      );
    }
  }

  // 3. Arched Bore Openings (2 for twin-bore, 1 for single-bore)
  const boreCenters = isTwin ? (tube.kind === 'rail' ? [-0.5, 0.5] : [-0.48, 0.48]) : [0];
  const archSegs = 10;
  for (const bc of boreCenters) {
    // Dark horseshoe void flush on the headwall face
    const vf = faceFwd + 0.004;
    const springY = deckY + boreWallH;
    orientedQuad(gSolid, P(bc - boreR, vf, deckY), P(bc + boreR, vf, deckY), P(bc + boreR, vf, springY), P(bc - boreR, vf, springY), C.boreVoid, fwdHint(1));
    for (let i = 0; i < archSegs; i++) {
      const a0 = (i / archSegs) * Math.PI;
      const a1 = ((i + 1) / archSegs) * Math.PI;
      const c0 = P(bc, vf, springY);
      const q0 = P(bc + Math.cos(a0) * boreR, vf, springY + Math.sin(a0) * boreR);
      const q1 = P(bc + Math.cos(a1) * boreR, vf, springY + Math.sin(a1) * boreR);
      orientedTri(gSolid, c0, q0, q1, C.boreVoid, fwdHint(1));
    }

    // Raised stone arch ring frame protruding from headwall (sides down to the road too)
    const ringIn = boreR;
    const ringOut = boreR + 0.075;
    const fr = faceFwd + 0.04;
    for (let i = 0; i < archSegs; i++) {
      const a0 = (i / archSegs) * Math.PI;
      const a1 = ((i + 1) / archSegs) * Math.PI;
      const pIn0 = P(bc + Math.cos(a0) * ringIn, fr, springY + Math.sin(a0) * ringIn);
      const pIn1 = P(bc + Math.cos(a1) * ringIn, fr, springY + Math.sin(a1) * ringIn);
      const pOut0 = P(bc + Math.cos(a0) * ringOut, fr, springY + Math.sin(a0) * ringOut);
      const pOut1 = P(bc + Math.cos(a1) * ringOut, fr, springY + Math.sin(a1) * ringOut);
      const bIn0 = P(bc + Math.cos(a0) * ringIn, faceFwd, springY + Math.sin(a0) * ringIn);
      const bIn1 = P(bc + Math.cos(a1) * ringIn, faceFwd, springY + Math.sin(a1) * ringIn);
      const bOut0 = P(bc + Math.cos(a0) * ringOut, faceFwd, springY + Math.sin(a0) * ringOut);
      const bOut1 = P(bc + Math.cos(a1) * ringOut, faceFwd, springY + Math.sin(a1) * ringOut);
      const am = (a0 + a1) * 0.5;
      const radial: V3 = [rx * Math.cos(am), Math.sin(am), rz * Math.cos(am)];
      orientedQuad(gSolid, pIn0, pOut0, pOut1, pIn1, C.archRing, fwdHint(1));
      orientedQuad(gSolid, pOut0, bOut0, bOut1, pOut1, shade(C.archRing, 0.9), radial);
      orientedQuad(gSolid, pIn0, pIn1, bIn1, bIn0, shade(C.archRing, 0.7), [-radial[0], -radial[1], -radial[2]]);
    }
    for (const s of [-1, 1]) {
      // Jamb strips from springing down to the carriageway
      const lIn = bc + s * ringIn;
      const lOut = bc + s * ringOut;
      orientedQuad(gSolid, P(lIn, fr, deckY), P(lOut, fr, deckY), P(lOut, fr, springY), P(lIn, fr, springY), C.archRing, fwdHint(1));
      orientedQuad(gSolid, P(lOut, fr, deckY), P(lOut, faceFwd, deckY), P(lOut, faceFwd, springY), P(lOut, fr, springY), shade(C.archRing, 0.9), latHint(s));
    }

    // Keystone at the crown of the arch ring (teal floodgate collar & jet fans on underwater tunnels)
    {
      const kc = P(bc, faceFwd + 0.035, springY + boreR - 0.01);
      const isUnderwater = tube.boreKind === 'underwater';
      gSolid.box(
        kc[0],
        kc[1],
        kc[2],
        isOutNS ? 0.085 : 0.07,
        0.1,
        isOutNS ? 0.07 : 0.085,
        isUnderwater ? rgb('#06b6d4') : rgb('#ddd6c4')
      );
      if (isUnderwater) {
        const bar = P(bc, faceFwd + 0.044, springY + boreR + 0.065);
        gSolid.box(
          bar[0],
          bar[1],
          bar[2],
          isOutNS ? boreR * 1.65 : 0.042,
          0.032,
          isOutNS ? 0.042 : boreR * 1.65,
          rgb('#0e7490')
        );
        const fan = P(bc, vf + 0.04, springY + boreR - 0.055);
        gMetal.box(fan[0], fan[1], fan[2], isOutNS ? 0.095 : 0.075, 0.048, isOutNS ? 0.075 : 0.095, C.railSteel);
      }
    }
    // Warm lamp row (cool cyan LED strip on underwater bores) inside the bore (glows at night when powered)
    const lampCol = tube.boreKind === 'underwater' ? rgb('#67e8f9') : C.warmLight;
    const lampE = tube.boreKind === 'underwater' ? 3.65 : 2.8;
    if (t.powered !== false) {
      for (const lo of [-0.17, 0, 0.17]) {
        const lc = P(bc + lo, vf + 0.004, springY + Math.sqrt(Math.max(0, boreR * boreR - lo * lo)) * 0.8);
        gEmis.box(lc[0], lc[1], lc[2], isOutNS ? 0.05 : 0.012, 0.022, isOutNS ? 0.012 : 0.05, lampCol, { e: lampE });
      }
    }
  }

  // 3. Approach Deck from inside bore out to tile edge (z = 47.0 in showcase)
  const approachPts: V3[] = [];
  if (isElevApproach) {
    approachPts.push(P(0, faceFwd + 0.02, deckY), P(0, 0.50, deckY));
  } else if (useCurvePortal && portalCg) {
    if (curveSkipsMouth && cubicApproach) {
      const { p0, p1, p2, p3 } = cubicApproach;
      const steps = 8;
      for (let i = 0; i <= steps; i++) {
        const u = i / steps;
        const mu = 1 - u;
        const wx = mu * mu * mu * p0[0] + 3 * mu * mu * u * p1[0] + 3 * mu * u * u * p2[0] + u * u * u * p3[0];
        const wz = mu * mu * mu * p0[1] + 3 * mu * mu * u * p1[1] + 3 * mu * u * u * p2[1] + u * u * u * p3[1];
        approachPts.push([wx, surfaceRoadYAt(mesh, tiles, wx, wz), wz]);
      }
    } else {
      const uEnd = curveSeamIsOut ? 1 : 0;
      const steps = 6;
      for (let i = 0; i <= steps; i++) {
        const u = curveMouthU + ((uEnd - curveMouthU) * i) / steps;
        const [wx, wz] = evalPortalCg(u);
        approachPts.push([wx, surfaceRoadYAt(mesh, tiles, wx, wz), wz]);
      }
    }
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
  if (tube.kind !== 'rail' && isElevApproach) {
    const F = buildDeckFrames(approachPts);
    emitHighwayDeck(gSolid, gGround, F, {
      width: deckW,
      depth: 0.1,
      barrierH: 0.075,
      asphalt: HIGHWAY_DECK_ASPHALT,
      median: isTwin,
      paint: isTwin ? 'hwy2' : 'single',
      capStart: false,
      capEnd: false,
    });
  } else {
    emitSlopedBoxSoffit(gSolid, approachPts, deckW, 0.10, C.concreteDark, -0.002);
  }
  if (tube.kind === 'rail') {
    if (useCurvePortal && portalCg) {
      let portalEndCurv: [number, number];
      if (curveSkipsMouth && cubicApproach) {
        const { p0, p1, p2, p3 } = cubicApproach;
        const cubicCurv = (dx: number, dz: number, ddx: number, ddz: number): number => {
          const denom = Math.pow(dx * dx + dz * dz, 1.5);
          if (!Number.isFinite(denom) || denom < 1e-6) return 0;
          const k = (dx * ddz - dz * ddx) / denom;
          return Number.isFinite(k) ? k : 0;
        };
        portalEndCurv = [
          cubicCurv(
            3 * (p1[0] - p0[0]),
            3 * (p1[1] - p0[1]),
            6 * (p2[0] - 2 * p1[0] + p0[0]),
            6 * (p2[1] - 2 * p1[1] + p0[1])
          ),
          cubicCurv(
            3 * (p3[0] - p2[0]),
            3 * (p3[1] - p2[1]),
            6 * (p3[0] - 2 * p2[0] + p1[0]),
            6 * (p3[1] - 2 * p2[1] + p1[1])
          ),
        ];
      } else {
        const uEnd = curveSeamIsOut ? 1 : 0;
        const kSign = curveSeamIsOut ? 1 : -1;
        portalEndCurv = [
          bezierCurvatureAt(portalCg, curveMouthU) * kSign,
          bezierCurvatureAt(portalCg, uEnd) * kSign,
        ];
      }
      const tf = buildDeckFrames(approachPts, 0, 0.12, curveMouthTan, curveEndTan);
      if (tf.length >= 2) {
        emitClampedBallast(gGround, tf, portalEndCurv);
        const lifted = approachPts.map((p): V3 => [p[0], p[1] + 0.024, p[2]]);
        nearOnly(gSolid, () => emitSleepersAlong(gSolid, lifted, 0.11, 0.22));
        const { kPos, kNeg } = frameCurvatures(tf, portalEndCurv);
        const pt = (f: DeckFrame, o: number, y: number): V3 => [f.x + f.nx * o, f.y + y + f.bank * o, f.z + f.nz * o];
        for (const ro of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
          const rOuterBot: V3[] = [];
          const rOuterTop: V3[] = [];
          const rInnerTop: V3[] = [];
          const rInnerBot: V3[] = [];
          for (let i = 0; i < tf.length; i++) {
            const oHi = clampOffset(ro + 0.009, kPos[i], kNeg[i], 0.72);
            const oLo = clampOffset(ro - 0.009, kPos[i], kNeg[i], 0.72);
            const a = Math.max(oHi, oLo);
            const b = Math.min(oHi, oLo);
            const f = tf[i];
            rOuterBot.push(pt(f, a, RAIL_HEAD_Y - 0.018));
            rOuterTop.push(pt(f, a, RAIL_HEAD_Y));
            rInnerTop.push(pt(f, b, RAIL_HEAD_Y));
            rInnerBot.push(pt(f, b, RAIL_HEAD_Y - 0.018));
          }
          for (let i = 0; i < tf.length - 1; i++) {
            gMetal.quad(rOuterBot[i], rOuterBot[i + 1], rOuterTop[i + 1], rOuterTop[i], C.railSteel);
            emitUpQuad(gMetal, rOuterTop[i], rOuterTop[i + 1], rInnerTop[i + 1], rInnerTop[i], C.railTop);
            gMetal.quad(rInnerTop[i], rInnerTop[i + 1], rInnerBot[i + 1], rInnerBot[i], C.railSteel);
          }
        }
      }
    } else {
      for (const bc of boreCenters) {
        const track = offsetPolyline(approachPts, () => bc);
        const tf = buildDeckFrames(track);
        if (tf.length < 2) continue;
        emitProfile(
          gGround,
          tf,
          [
            [0.37, -0.008],
            [0.3, 0.026],
            [-0.3, 0.026],
            [-0.37, -0.008],
          ],
          [C.ballast, C.ballastTop, C.ballast],
          false
        );
        const lifted = track.map((p): V3 => [p[0], p[1] + 0.024, p[2]]);
        nearOnly(gSolid, () => emitSleepersAlong(gSolid, lifted, 0.11, 0.22));
        for (const ro of [-RAIL_GAUGE_HALF, RAIL_GAUGE_HALF]) {
          emitProfile(
            gMetal,
            tf,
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
      }
    }
  } else if (!isElevApproach) {
    if (useCurvePortal && portalCg) {
      const roadFrames = buildDeckFrames(approachPts, 0, 0.12, curveMouthTan, curveEndTan);
      if (roadFrames.length >= 2) {
        let roadEndCurv: [number, number];
        if (curveSkipsMouth && cubicApproach) {
          const { p0, p1, p2, p3 } = cubicApproach;
          const cubicCurv = (dx: number, dz: number, ddx: number, ddz: number): number => {
            const denom = Math.pow(dx * dx + dz * dz, 1.5);
            if (!Number.isFinite(denom) || denom < 1e-6) return 0;
            const k = (dx * ddz - dz * ddx) / denom;
            return Number.isFinite(k) ? k : 0;
          };
          roadEndCurv = [
            cubicCurv(3 * (p1[0] - p0[0]), 3 * (p1[1] - p0[1]), 6 * (p2[0] - 2 * p1[0] + p0[0]), 6 * (p2[1] - 2 * p1[1] + p0[1])),
            cubicCurv(3 * (p3[0] - p2[0]), 3 * (p3[1] - p2[1]), 6 * (p3[0] - 2 * p2[0] + p1[0]), 6 * (p3[1] - 2 * p2[1] + p1[1])),
          ];
        } else {
          const uEnd = curveSeamIsOut ? 1 : 0;
          const kSign = curveSeamIsOut ? 1 : -1;
          roadEndCurv = [bezierCurvatureAt(portalCg, curveMouthU) * kSign, bezierCurvatureAt(portalCg, uEnd) * kSign];
        }
        const { kPos, kNeg } = frameCurvatures(roadFrames, roadEndCurv);
        const hw = deckW * 0.5;
        const leftPts: V3[] = [];
        const rightPts: V3[] = [];
        for (let i = 0; i < roadFrames.length; i++) {
          const f = roadFrames[i];
          const oL = clampOffset(-hw, kPos[i], kNeg[i], 0.85);
          const oR = clampOffset(hw, kPos[i], kNeg[i], 0.85);
          leftPts.push([f.x + f.nx * oL, f.y + f.bank * oL, f.z + f.nz * oL]);
          rightPts.push([f.x + f.nx * oR, f.y + f.bank * oR, f.z + f.nz * oR]);
        }
        for (let i = 0; i < roadFrames.length - 1; i++) {
          emitUpQuad(gGround, leftPts[i], rightPts[i], rightPts[i + 1], leftPts[i + 1], C.asphalt);
        }
      }
      emitSlopedCurb(gSolid, approachPts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.07, C.barrier, C.barrierCap, curveMouthTan, curveEndTan, true);
      emitSlopedCurb(gSolid, approachPts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.07, C.barrier, C.barrierCap, curveMouthTan, curveEndTan, true);
    } else {
      gGround.ribbon(approachPts, deckW, C.asphalt, 0);
      emitSlopedCurb(gSolid, approachPts, deckW * 0.5 - 0.03, 0.065, -0.005, 0.07, C.barrier, C.barrierCap);
      emitSlopedCurb(gSolid, approachPts, -(deckW * 0.5 - 0.03), 0.065, -0.005, 0.07, C.barrier, C.barrierCap);
    }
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
      const pierPt = useCurvePortal && approachPts.length >= 2 ? approachPts[Math.floor(approachPts.length * 0.65)] : null;
      const px = pierPt ? pierPt[0] : centerX + rx * bc + fx * 0.34;
      const pz = pierPt ? pierPt[2] : centerZ + rz * bc + fz * 0.34;
      const gy = groundHeightAt(mesh, tiles, px, pz) - 0.04;
      const ph = deckY - 0.10 - gy;
      if (ph > 0.02) {
        gSolid.cylinder(px, gy, pz, 0.10, ph, C.concreteDark, 10);
      }
    }
  }
}


function railArmDir(dir: string): 0 | 1 | 2 | 3 | -1 {
  return dir === 'N' ? 0 : dir === 'E' ? 1 : dir === 'S' ? 2 : dir === 'W' ? 3 : -1;
}

export function emitRailTrackTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.isTunnel && !t.tunnelTube?.isPortal) return;

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;

  const nearRailOv = !t.hasOverpass && !t.elevatedDeck && hasNearbyRailOverpass(tiles, tx, ty);
  const railCg = getRailCurveGeom(t);
  const isCurveRail = Boolean(railCg);
  let curveSamples = 8;
  let endCurv: [number, number] | undefined;
  if (railCg) {
    const tanDot = railCg.tIn[0] * railCg.tOut[0] + railCg.tIn[1] * railCg.tOut[1];
    endCurv = bezierEndCurvatures(railCg);
    const maxEndK = Math.max(Math.abs(railCg.curvature), Math.abs(endCurv[0]), Math.abs(endCurv[1]));
    curveSamples = tanDot < 0.2 ? 32 : maxEndK > 2.0 ? 20 : 8;
  }
  const spline = buildRoadSpline(tiles, mesh, tx, ty, {
    samplesPerTile: isCurveRail ? (nearRailOv ? Math.max(9, curveSamples) : curveSamples) : nearRailOv ? 9 : 5,
    layer: 'surface',
    rail: true,
  });
  const topo = spline.topology;
  const railCount =
    ((topo.railMask & 1) ? 1 : 0) +
    ((topo.railMask & 2) ? 1 : 0) +
    ((topo.railMask & 4) ? 1 : 0) +
    ((topo.railMask & 8) ? 1 : 0);

  const isRailBend = !isCurveRail && railCount === 2 && topo.diagMask === 0 && topo.railMask !== 5 && topo.railMask !== 10;
  const edgeF = (dir: string): number => {
    const d = railArmDir(dir);
    return d === -1 ? 1 : railEdgeFactor(tiles, tx, ty, d);
  };
  // Overhead wires on every running line; one mast portal every other tile on plain two-ended pieces (suppressed under overpasses and on sloped overpass approach ramps).
  const wantMast = !t.hasOverpass && (isCurveRail ? (railCg!.seq ?? (tx + ty)) % 2 === 0 : railCount === 2 && topo.diagMask === 0 && (tx + ty) % 2 === 0);
  const clampX = (x: number): number =>
    isCurveRail ? Math.max(0, Math.min(MAP_SIZE - 1e-5, x)) : Math.max(tx, Math.min(tx + 1 - 1e-5, x));
  const clampZ = (z: number): number =>
    isCurveRail ? Math.max(0, Math.min(MAP_SIZE - 1e-5, z)) : Math.max(ty, Math.min(ty + 1 - 1e-5, z));
  const liftAt = (x: number, z: number): number => (nearRailOv ? railOverpassLift(tiles, clampX(x), clampZ(z)) : 0);
  const yRailAt = (x: number, z: number): number => surfaceRoadYAt(mesh, tiles, clampX(x), clampZ(z)) + liftAt(x, z);
  const liftAndSupportPts = (
    rawPts: V3[],
    startTan?: [number, number],
    endTan?: [number, number]
  ): { pts: V3[]; anyLift: boolean } => {
    if (!nearRailOv) return { pts: rawPts, anyLift: false };
    let anyLift = false;
    const pts: V3[] = rawPts.map((p) => {
      const l = liftAt(p[0], p[2]);
      if (l > 0.005) anyLift = true;
      return [p[0], surfaceRoadYAt(mesh, tiles, clampX(p[0]), clampZ(p[2])) + l, p[2]];
    });
    if (anyLift && pts.length >= 2) {
      const F = buildDeckFrames(pts, 0, 0.12, startTan, endTan);
      if (F.length >= 2) {
        const gSolid = ctx.batches.solid;
        const baseYs = F.map((f) => surfaceRoadYAt(mesh, tiles, clampX(f.x), clampZ(f.z)) - 0.02);
        const topHW = 0.34;
        const botHW = 0.39;
        const topCol = C.concrete;
        const sideCol = C.concreteDark;
        const darkSideCol = shade(sideCol, 0.88);
        for (let i = 0; i < F.length - 1; i++) {
          const a = F[i];
          const b = F[i + 1];
          const aTopY = a.y - 0.006;
          const bTopY = b.y - 0.006;
          const aBotY = Math.min(baseYs[i], aTopY - 0.01);
          const bBotY = Math.min(baseYs[i + 1], bTopY - 0.01);
          const aTL: V3 = [a.x - a.nx * topHW, aTopY, a.z - a.nz * topHW];
          const aTR: V3 = [a.x + a.nx * topHW, aTopY, a.z + a.nz * topHW];
          const bTL: V3 = [b.x - b.nx * topHW, bTopY, b.z - b.nz * topHW];
          const bTR: V3 = [b.x + b.nx * topHW, bTopY, b.z + b.nz * topHW];
          const aBL: V3 = [a.x - a.nx * botHW, aBotY, a.z - a.nz * botHW];
          const aBR: V3 = [a.x + a.nx * botHW, aBotY, a.z + a.nz * botHW];
          const bBL: V3 = [b.x - b.nx * botHW, bBotY, b.z - b.nz * botHW];
          const bBR: V3 = [b.x + b.nx * botHW, bBotY, b.z + b.nz * botHW];
          gSolid.quad(aBR, bBR, bTR, aTR, sideCol);
          gSolid.quad(aTR, bTR, bTL, aTL, topCol);
          gSolid.quad(aTL, bTL, bBL, aBL, darkSideCol);
        }
        const f0 = F[0];
        const y0Top = f0.y - 0.006;
        const y0Bot = Math.min(baseYs[0], y0Top - 0.01);
        gSolid.quad(
          [f0.x + f0.nx * botHW, y0Bot, f0.z + f0.nz * botHW],
          [f0.x + f0.nx * topHW, y0Top, f0.z + f0.nz * topHW],
          [f0.x - f0.nx * topHW, y0Top, f0.z - f0.nz * topHW],
          [f0.x - f0.nx * botHW, y0Bot, f0.z - f0.nz * botHW],
          darkSideCol
        );
        const fN = F[F.length - 1];
        const yNTop = fN.y - 0.006;
        const yNBot = Math.min(baseYs[F.length - 1], yNTop - 0.01);
        gSolid.quad(
          [fN.x + fN.nx * botHW, yNBot, fN.z + fN.nz * botHW],
          [fN.x - fN.nx * botHW, yNBot, fN.z - fN.nz * botHW],
          [fN.x - fN.nx * topHW, yNTop, fN.z - fN.nz * topHW],
          [fN.x + fN.nx * topHW, yNTop, fN.z + fN.nz * topHW],
          darkSideCol
        );
      }
    }
    return { pts, anyLift };
  };
  const portalAt = (pts: V3[]): void => {
    if (pts.length < 2) return;
    const i = Math.floor(pts.length / 2);
    const a = pts[Math.max(0, i - 1)];
    const b = pts[Math.min(pts.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const dx = (b[0] - a[0]) / l;
    const dz = (b[2] - a[2]) / l;
    const nx = -dz;
    const nz = dx;
    const p = pts[i];
    const footY = Math.min(yRailAt(p[0] + nx * 0.4, p[2] + nz * 0.4), yRailAt(p[0] - nx * 0.4, p[2] - nz * 0.4)) - 0.01;
    emitCatenaryPortal(ctx.batches.metal, p, dx, dz, 0.4, footY, p[1] + RAIL_HEAD_Y + RAIL_WIRE_H);
  };

  if (isCurveRail && railCg && spline.startTan && spline.endTan) {
    const cg = railCg;
    const { pts, anyLift } = liftAndSupportPts(spline.centerline, spline.startTan, spline.endTan);
    const [fS, fE] = railCurveEdgeFactors(tiles, tx, ty, cg);
    emitDoubleTrackAlong(
      ctx,
      pts,
      (u) => (u < 0.5 ? fS + (1 - fS) * (u / 0.5) : 1 + (fE - 1) * ((u - 0.5) / 0.5)),
      true,
      true,
      anyLift ? undefined : yRailAt,
      spline.startTan,
      spline.endTan,
      cg.s0 ?? 0,
      endCurv
    );
    for (const arm of spline.arms) {
      const fEdge = edgeF(arm.dir);
      const { pts: armPts, anyLift: armLift } = liftAndSupportPts(arm.pts);
      emitDoubleTrackAlong(ctx, armPts, (u) => 1 + (fEdge - 1) * u, true, true, armLift ? undefined : yRailAt);
    }
    if (wantMast && !anyLift) portalAt(pts);
    return;
  }

  if (isRailBend) {
    // Edge-to-edge curve: its ends take the neighbours' factors, the middle is full double track.
    const dirs = (['N', 'E', 'S', 'W'] as const).filter((_d, k) => topo.railMask & (1 << k));
    const { pts, anyLift } = liftAndSupportPts(spline.centerline);
    const p0 = pts[0];
    const edgeMid = (d: string): [number, number] =>
      d === 'N' ? [tx + 0.5, ty] : d === 'S' ? [tx + 0.5, ty + 1] : d === 'E' ? [tx + 1, ty + 0.5] : [tx, ty + 0.5];
    const dist = (d: string): number => Math.hypot(edgeMid(d)[0] - p0[0], edgeMid(d)[1] - p0[2]);
    const startDir = dirs.length === 2 && dist(dirs[1]) < dist(dirs[0]) ? dirs[1] : dirs[0];
    const endDir = startDir === dirs[0] ? dirs[1] ?? dirs[0] : dirs[0];
    const fS = edgeF(startDir);
    const fE = edgeF(endDir);
    emitDoubleTrackAlong(ctx, pts, (u) => (u < 0.5 ? fS + (1 - fS) * (u / 0.5) : 1 + (fE - 1) * ((u - 0.5) / 0.5)), true, true, anyLift ? undefined : yRailAt);
    if (wantMast && !anyLift) portalAt(pts);
    return;
  }

  if (spline.arms.length > 0) {
    // Centre ballast pad under the junction (conforms to sloped terrain on rail junctions)
    if (spline.arms.length >= 3 || (topo.railMask !== 5 && topo.railMask !== 10)) {
      const x0 = tx + 0.2, x1 = tx + 0.8, z0 = ty + 0.2, z1 = ty + 0.8;
      const y00 = yRailAt(x0, z0) + 0.022, y10 = yRailAt(x1, z0) + 0.022;
      const y11 = yRailAt(x1, z1) + 0.022, y01 = yRailAt(x0, z1) + 0.022;
      const ym = Math.max(yRailAt(tx + 0.5, ty + 0.5) + 0.022, (y00 + y10 + y11 + y01) * 0.25);
      const pc: V3 = [tx + 0.5, ym, ty + 0.5];
      gGround.tri(pc, [x0, y01, z1], [x1, y11, z1], C.ballastTop);
      gGround.tri(pc, [x1, y11, z1], [x1, y10, z0], C.ballastTop);
      gGround.tri(pc, [x1, y10, z0], [x0, y00, z0], C.ballastTop);
      gGround.tri(pc, [x0, y00, z0], [x0, y01, z1], C.ballastTop);
    }
    let anyArmLift = false;
    let firstArmPts = spline.arms[0].pts;
    for (let i = 0; i < spline.arms.length; i++) {
      const arm = spline.arms[i];
      const fEdge = edgeF(arm.dir);
      const { pts: liftedPts, anyLift } = liftAndSupportPts(arm.pts);
      if (anyLift) anyArmLift = true;
      if (i === 0) firstArmPts = liftedPts;
      emitDoubleTrackAlong(ctx, liftedPts, (u) => 1 + (fEdge - 1) * u, true, true, anyLift ? undefined : yRailAt);
    }
    if (wantMast && !anyArmLift) portalAt(firstArmPts);
    return;
  }

  // Isolated rail tile fallback
  emitDoubleTrackAlong(ctx, spline.centerline, () => 1, false, true, yRailAt);
  void ROAD_LIFT;
}
