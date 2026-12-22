/**
 * High-Speed Bullet Rail (Shinkansen / TGV) elevated box-girder viaduct renderer (`t.elevatedDeck?.kind === 'hsr'`).
 * Precast white/light-grey box girders, sculpted concrete Y-piers, acoustic barriers with cobalt blue racing stripe,
 * ballastless concrete slab track, twin steel rails, and overhead steel catenary gantries.
 */
import { type Tile, getElRailCurveGeom } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { WATER_Y, groundHeightAt, isWaterTile } from '../coords3d.ts';
import { rgb, type RGB, type V3 } from '../geoKit.ts';
import { buildDeckFrames, emitProfile, type Prof } from './elevated.ts';
import {
  ARM_STEPS,
  elRailBranchY,
  elRailDiagMask,
  elRailNodeY,
  elRailRunY,
  elRailSeamYAtWorld,
  elRailTileProfile,
} from './elRailProfile.ts';
import { RAIL_HEAD_Y, RAIL_WIRE_H, nearOnly } from './railGeom.ts';
import { emitCatenaryPortal, emitDoubleTrackAlong } from './railTrack.ts';

const HSR = {
  girderSide: rgb('#cbd5e1'),
  girderSoffit: rgb('#94a3b8'),
  deckTop: rgb('#e2e8f0'),
  slabTrack: rgb('#b8c2ce'),
  barrierInner: rgb('#f1f5f9'),
  barrierOuter: rgb('#e2e8f0'),
  cobaltStripe: rgb('#0284c7'),
  pier: rgb('#d8dee6'),
  pierCap: rgb('#e8edf3'),
  ledBlue: rgb('#38bdf8'),
};

const HW_DECK = 0.43;
const BARRIER_T = 0.052;
const BARRIER_H = 0.088;
const BOX_D = 0.145;

const HSR_PROFILE: { prof: Prof[]; cols: Array<RGB | null> } = {
  prof: [
    [-HW_DECK + BARRIER_T, 0],
    [-HW_DECK + BARRIER_T, BARRIER_H],
    [-HW_DECK, BARRIER_H],
    [-HW_DECK, -0.04],
    [-HW_DECK + 0.12, -BOX_D],
    [HW_DECK - 0.12, -BOX_D],
    [HW_DECK, -0.04],
    [HW_DECK, BARRIER_H],
    [HW_DECK - BARRIER_T, BARRIER_H],
    [HW_DECK - BARRIER_T, 0],
  ],
  cols: [
    HSR.barrierInner,
    HSR.deckTop,
    HSR.cobaltStripe,
    HSR.girderSide,
    HSR.girderSoffit,
    HSR.girderSide,
    HSR.cobaltStripe,
    HSR.deckTop,
    HSR.barrierInner,
    HSR.slabTrack,
  ],
};

function emitHsrY_Pier(ctx: ChunkBuildContext, x: number, yTop: number, z: number, rotY: number, isWater: boolean): void {
  const { tiles, mesh } = ctx;
  const gSolid = ctx.batches.solid;
  const gy = isWater ? WATER_Y - 0.16 : groundHeightAt(mesh, tiles, x, z) - 0.04;
  const shaftTop = yTop - BOX_D - 0.05;
  if (shaftTop <= gy + 0.04) return;
  if (isWater) {
    gSolid.box(x, gy, z, 0.28, WATER_Y + 0.10 - gy, 0.42, HSR.girderSide, { rotY, noBottom: true });
  }
  const stemBase = isWater ? WATER_Y + 0.08 : gy;
  // Concrete footing + central octagonal concrete shaft + flared Y-capital header beam
  gSolid.box(x, stemBase, z, 0.18, shaftTop - stemBase, 0.22, HSR.pier, { rotY, noBottom: true });
  gSolid.box(x, shaftTop, z, 0.22, 0.055, 0.56, HSR.pierCap, { rotY, noBottom: true });
}

export function emitHsrViaductTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gSolid = ctx.batches.solid;
  const gMetal = ctx.batches.metal;
  const gEmis = ctx.batches.emissive;

  const profile = elRailTileProfile(ctx.mesh, tiles, tx, ty);
  const path = (a: number): { x: number; y: number; z: number; dx: number; dz: number } => {
    const f = ARM_STEPS[profile.from];
    const n = ARM_STEPS[profile.to];
    const x0 = tx + 0.5 + f[0] * 0.5;
    const z0 = ty + 0.5 + f[1] * 0.5;
    const x1 = tx + 0.5 + n[0] * 0.5;
    const z1 = ty + 0.5 + n[1] * 0.5;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const l = Math.hypot(dx, dz) || 1;
    return { x: x0 + dx * a, y: elRailRunY(profile, a), z: z0 + dz * a, dx: dx / l, dz: dz / l };
  };

  // Use smooth Bezier arc when curved/bent (`shape === 'corner'` or `curveGeom`), else linear span
  const cg = getElRailCurveGeom(t);
  const diagMask = elRailDiagMask(tiles, tx, ty);
  const pts: V3[] = [];
  if (cg) {
    const baseY = elRailNodeY(ctx.mesh, tiles, tx, ty);
    const y0 = elRailSeamYAtWorld(ctx.mesh, tiles, tx, ty, baseY, tx + cg.inPt[0], ty + cg.inPt[1]);
    const y2 = elRailSeamYAtWorld(ctx.mesh, tiles, tx, ty, baseY, tx + cg.outPt[0], ty + cg.outPt[1]);
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const mu = 1 - u;
      pts.push([
        tx + mu * mu * cg.inPt[0] + 2 * mu * u * cg.ctrlPt[0] + u * u * cg.outPt[0],
        mu * mu * y0 + 2 * mu * u * baseY + u * u * y2,
        ty + mu * mu * cg.inPt[1] + 2 * mu * u * cg.ctrlPt[1] + u * u * cg.outPt[1],
      ]);
    }
  } else if (profile.shape === 'corner') {
    const baseY = elRailNodeY(ctx.mesh, tiles, tx, ty);
    const f = ARM_STEPS[profile.from];
    const n = ARM_STEPS[profile.to];
    const p0: [number, number] = [tx + 0.5 + f[0] * 0.5, ty + 0.5 + f[1] * 0.5];
    const pc: [number, number] = [tx + 0.5, ty + 0.5];
    const p2: [number, number] = [tx + 0.5 + n[0] * 0.5, ty + 0.5 + n[1] * 0.5];
    const y0 = elRailSeamYAtWorld(ctx.mesh, tiles, tx, ty, baseY, p0[0], p0[1]);
    const y2 = elRailSeamYAtWorld(ctx.mesh, tiles, tx, ty, baseY, p2[0], p2[1]);
    const steps = 8;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const mu = 1 - u;
      pts.push([
        mu * mu * p0[0] + 2 * mu * u * pc[0] + u * u * p2[0],
        mu * mu * y0 + 2 * mu * u * baseY + u * u * y2,
        mu * mu * p0[1] + 2 * mu * u * pc[1] + u * u * p2[1],
      ]);
    }
  } else {
    for (let i = 0; i <= 4; i++) {
      const q = path(i / 4);
      pts.push([q.x, q.y, q.z]);
    }
  }

  const F = buildDeckFrames(pts, 0.04, 0.10, cg?.tIn, cg?.tOut);
  if (F.length < 2) return;

  emitProfile(gSolid, F, HSR_PROFILE.prof, HSR_PROFILE.cols);
  // Concrete slab track floor strip cleanly above girder deck floor
  const slabPts = pts.map(([x, y, z]): V3 => [x, y + 0.008, z]);
  emitDoubleTrackAlong(ctx, slabPts, () => 1, false, false);

  // Sculpted Y-piers at midpoint (skip when crossing directly over road/canal/building surface, span cleanly if water)
  const midF = F[Math.floor(F.length / 2)];
  const midRotY = Math.atan2(-midF.nx, midF.nz);
  const water = isWaterTile(t);
  const safeLandPier =
    !water && (t.structure === 'none' || t.structure === 'park' || t.structure === 'ruins') && !t.multiTileOrigin;
  if ((safeLandPier || (water && (tx + ty) % 2 === 0)) && diagMask === 0) {
    emitHsrY_Pier(ctx, midF.x, midF.y, midF.z, midRotY, water);
  }

  // Side branches for junctions
  if (profile.shape === 'junction') {
    for (const k of [0, 1, 2, 3]) {
      if (k === profile.from || k === profile.to || !profile.arms[k]) continue;
      const [bx, bz] = ARM_STEPS[k];
      const bPts: V3[] = [0, 0.25, 0.5].map((r): V3 => [
        tx + 0.5 + bx * r,
        elRailBranchY(profile, k, r),
        ty + 0.5 + bz * r,
      ]);
      const bf = buildDeckFrames(bPts);
      emitProfile(gSolid, bf, HSR_PROFILE.prof, HSR_PROFILE.cols);
      emitDoubleTrackAlong(ctx, bPts.map(([x, y, z]): V3 => [x, y + 0.008, z]), () => 1, false, false);
    }
  }

  // Modern HSR overhead catenary portal + sleek cobalt-blue night running LEDs
  if ((tx + ty) % 2 === 1) {
    nearOnly(gMetal, () => {
      emitCatenaryPortal(
        gMetal,
        [midF.x, midF.y, midF.z],
        midF.nz,
        -midF.nx,
        HW_DECK - BARRIER_T * 0.5,
        midF.y + BARRIER_H,
        midF.y + RAIL_HEAD_Y + RAIL_WIRE_H
      );
    });
  }
  if (t.powered !== false && (tx + ty) % 2 === 0) {
    nearOnly(gEmis, () => {
      for (const side of [-1, 1]) {
        const lx = midF.x + midF.nx * side * (HW_DECK + 0.005);
        const lz = midF.z + midF.nz * side * (HW_DECK + 0.005);
        gEmis.box(lx, midF.y + 0.036, lz, 0.042, 0.012, 0.042, HSR.ledBlue, { rotY: midRotY, e: 2.55 });
      }
    });
  }
}
