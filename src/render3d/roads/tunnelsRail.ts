/**
 * Mountain Tunnel Portals (twin-bore & single-bore, road & rail)
 * and Surface Rail Tracks (ballast, sleepers, twin steel rails across ortho & diag).
 */
import { CardinalDir8, Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { HIGHWAY_DECK_H, ROAD_LIFT, groundHeightAt, tileBaseY } from '../coords3d.ts';
import { V3, rgb, shade } from '../geoKit.ts';
import {
  HIGHWAY_DECK_ASPHALT,
  buildDeckFrames,
  emitHighwayDeck,
  emitSlopedBoxSoffit,
  orientedQuad,
  orientedTri,
} from './elevated.ts';
import {
  buildRoadSpline,
  surfaceRoadYAt,
} from './splines.ts';
import { emitSlopedCurb } from './surfaceRoads.ts';
import { RAIL_GAUGE_HALF, RAIL_HEAD_Y, RAIL_WIRE_H, railEdgeFactor } from './railGeom.ts';
import { emitCatenaryPortal, emitDoubleTrackAlong } from './railTrack.ts';

const C = {
  concrete: rgb('#b6bcc4'),
  concreteDark: rgb('#8f96a0'),
  concreteCap: rgb('#dbe1e8'),
  archRing: rgb('#bfb8a8'),
  boreVoid: rgb('#080c15'),
  asphalt: HIGHWAY_DECK_ASPHALT,
  white: rgb('#f1f5f9'),
  yellow: rgb('#facc15'),
  barrier: rgb('#cbd5e1'),
  barrierCap: rgb('#e2e8f0'),
  warmLight: rgb('#fbbf24'),
  // Rail
  ballast: rgb('#6b6964'),
  ballastTop: rgb('#7d7a73'),
  railTop: rgb('#eef2f6'),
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

export function emitTunnelPortalTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const tube = t.tunnelTube;
  if (!tube || !tube.isPortal) return; // Interior tunnel tiles emit ZERO geometry

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const fallbackDir: 0 | 2 | 4 | 6 = tube.portalDir ?? (tube.axis === 'NS' ? 4 : 2);
  // The sim stores the true outward dir; only guess (legacy saves, hand-placed tubes) when it is missing or its
  // outward tile is another tunnel tile, which can never be the open side.
  const sNt = tube.portalDir !== undefined ? tiles[ty + (tube.portalDir === 4 ? 1 : tube.portalDir === 0 ? -1 : 0)]?.[tx + (tube.portalDir === 2 ? 1 : tube.portalDir === 6 ? -1 : 0)] : undefined;
  const outDir =
    tube.portalDir !== undefined && sNt && !sNt.isTunnel && !sNt.tunnelTube
      ? tube.portalDir
      : resolvePortalOutDir(tiles, tx, ty, fallbackDir);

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
  const boreR = 0.34;
  const boreWallH = 0.14;
  const headwallTop = deckY + boreWallH + boreR + 0.13;
  const isOutNS = fx === 0;
  const fwdHint = (s: number): V3 => [fx * s, 0, fz * s];
  const latHint = (s: number): V3 => [rx * s, 0, rz * s];

  // 1. Concrete headwall mass, coping and pilasters
  const wallDepth = faceFwd - backFwd;
  const wallMidFwd = (faceFwd + backFwd) * 0.5;
  gSolid.box(
    centerX + fx * wallMidFwd,
    headwallBase,
    centerZ + fz * wallMidFwd,
    isOutNS ? halfTotalW * 2 : wallDepth,
    headwallTop - headwallBase,
    isOutNS ? wallDepth : halfTotalW * 2,
    C.concrete,
    { top: C.concreteCap, noBottom: true }
  );
  // Projecting coping cornice
  gSolid.box(
    centerX + fx * (wallMidFwd + 0.03),
    headwallTop,
    centerZ + fz * (wallMidFwd + 0.03),
    isOutNS ? halfTotalW * 2 + 0.06 : wallDepth + 0.06,
    0.05,
    isOutNS ? wallDepth + 0.06 : halfTotalW * 2 + 0.06,
    C.concreteCap,
    { sides: C.concreteDark, noBottom: true }
  );
  // Pilasters at the outer ends (and between twin bores)
  const pilasterLats = isTwin ? [-(halfTotalW - 0.05), 0, halfTotalW - 0.05] : [-(halfTotalW - 0.05), halfTotalW - 0.05];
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
    const turf = rgb('#66a33c');
    const turfSlope = rgb('#568f31');
    const backCollarFwd = -1.02;
    const gHill = (lat: number, fwd: number): number => {
      const p = P(lat, fwd, 0);
      return groundHeightAt(mesh, tiles, p[0], p[2]);
    };
    const yBackL = Math.min(yCap, Math.max(deckY + 0.18, gHill(-halfTotalW, backCollarFwd)));
    const yBackR = Math.min(yCap, Math.max(deckY + 0.18, gHill(halfTotalW, backCollarFwd)));
    // Sodded crown collar directly behind the headwall coping down/up to the natural mountain slope
    orientedQuad(
      gSolid,
      P(-halfTotalW, backFwd, yCap - 0.01),
      P(halfTotalW, backFwd, yCap - 0.01),
      P(halfTotalW, backCollarFwd, yBackR),
      P(-halfTotalW, backCollarFwd, yBackL),
      turf,
      [0, 1, 0]
    );

    // Flared concrete retaining wingwalls on each side of the approach (compact footprint, zero wide cliff triangles)
    const wingThick = 0.085;
    const wingFwd = faceFwd + 0.28;
    for (const s of [-1, 1]) {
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
      const bCheekBot = P(s * halfTotalW, backCollarFwd, yBase);
      const bCheekTop = P(s * halfTotalW, backCollarFwd, s < 0 ? yBackL : yBackR);
      orientedQuad(
        gSolid,
        P(s * halfTotalW, backFwd, yBase),
        bCheekBot,
        bCheekTop,
        P(s * halfTotalW, backFwd, yCap - 0.01),
        turfSlope,
        latHint(s)
      );
    }
  }

  // 3. Arched Bore Openings (2 for twin-bore, 1 for single-bore)
  const boreCenters = isTwin ? [-0.48, 0.48] : [0];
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

    // Keystone at the crown of the arch ring
    {
      const kc = P(bc, faceFwd + 0.035, springY + boreR - 0.01);
      gSolid.box(kc[0], kc[1], kc[2], isOutNS ? 0.085 : 0.07, 0.1, isOutNS ? 0.07 : 0.085, rgb('#ddd6c4'));
    }
    // Warm lamp row inside the bore (glows at night)
    for (const lo of [-0.17, 0, 0.17]) {
      const lc = P(bc + lo, vf + 0.004, springY + Math.sqrt(Math.max(0, boreR * boreR - lo * lo)) * 0.8);
      gEmis.box(lc[0], lc[1], lc[2], isOutNS ? 0.05 : 0.012, 0.022, isOutNS ? 0.012 : 0.05, C.warmLight, { e: 2.8 });
    }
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
    gGround.ribbon(approachPts, isTwin ? 1.48 : 0.64, C.ballast, 0);
    for (const bc of boreCenters) {
      gMetal.ribbon(approachPts, 0.02, C.railSteel, RAIL_HEAD_Y, bc - RAIL_GAUGE_HALF);
      gMetal.ribbon(approachPts, 0.02, C.railSteel, RAIL_HEAD_Y, bc + RAIL_GAUGE_HALF);
    }
  } else if (!isElevApproach) {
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


function railArmDir(dir: string): 0 | 1 | 2 | 3 | -1 {
  return dir === 'N' ? 0 : dir === 'E' ? 1 : dir === 'S' ? 2 : dir === 'W' ? 3 : -1;
}

export function emitRailTrackTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  if (t.isTunnel && !t.tunnelTube?.isPortal) return;

  const { tiles, mesh } = ctx;
  const gGround = ctx.batches.ground;

  const spline = buildRoadSpline(tiles, mesh, tx, ty, { samplesPerTile: 5, layer: 'surface' });
  const topo = spline.topology;
  const railCount =
    ((topo.railMask & 1) ? 1 : 0) +
    ((topo.railMask & 2) ? 1 : 0) +
    ((topo.railMask & 4) ? 1 : 0) +
    ((topo.railMask & 8) ? 1 : 0);

  const isRailBend = railCount === 2 && topo.diagMask === 0 && topo.railMask !== 5 && topo.railMask !== 10;
  const edgeF = (dir: string): number => {
    const d = railArmDir(dir);
    return d === -1 ? 1 : railEdgeFactor(tiles, tx, ty, d);
  };
  // Overhead wires on every running line; one mast portal every other tile on plain two-ended pieces.
  const wantMast = railCount === 2 && topo.diagMask === 0 && (tx + ty) % 2 === 0;
  const clampX = (x: number): number => Math.max(tx, Math.min(tx + 1 - 1e-5, x));
  const clampZ = (z: number): number => Math.max(ty, Math.min(ty + 1 - 1e-5, z));
  const yRailAt = (x: number, z: number): number => surfaceRoadYAt(mesh, tiles, clampX(x), clampZ(z));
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

  if (isRailBend) {
    // Edge-to-edge curve: its ends take the neighbours' factors, the middle is full double track.
    const dirs = (['N', 'E', 'S', 'W'] as const).filter((_d, k) => topo.railMask & (1 << k));
    const pts = spline.centerline;
    const p0 = pts[0];
    const edgeMid = (d: string): [number, number] =>
      d === 'N' ? [tx + 0.5, ty] : d === 'S' ? [tx + 0.5, ty + 1] : d === 'E' ? [tx + 1, ty + 0.5] : [tx, ty + 0.5];
    const dist = (d: string): number => Math.hypot(edgeMid(d)[0] - p0[0], edgeMid(d)[1] - p0[2]);
    const startDir = dirs.length === 2 && dist(dirs[1]) < dist(dirs[0]) ? dirs[1] : dirs[0];
    const endDir = startDir === dirs[0] ? dirs[1] ?? dirs[0] : dirs[0];
    const fS = edgeF(startDir);
    const fE = edgeF(endDir);
    emitDoubleTrackAlong(ctx, pts, (u) => (u < 0.5 ? fS + (1 - fS) * (u / 0.5) : 1 + (fE - 1) * ((u - 0.5) / 0.5)), true, true, yRailAt);
    if (wantMast) portalAt(pts);
    return;
  }

  if (spline.arms.length > 0) {
    // Centre ballast pad under the junction (conforms to sloped terrain on rail junctions)
    if (spline.arms.length >= 3 || (!topo.isStraightNS && !topo.isStraightWE)) {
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
    for (const arm of spline.arms) {
      const fEdge = edgeF(arm.dir);
      emitDoubleTrackAlong(ctx, arm.pts, (u) => 1 + (fEdge - 1) * u, true, true, yRailAt);
    }
    if (wantMast) portalAt(spline.arms[0].pts);
    return;
  }

  // Isolated rail tile fallback
  emitDoubleTrackAlong(ctx, spline.centerline, () => 1, false, true, yRailAt);
  void ROAD_LIFT;
}
