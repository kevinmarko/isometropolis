/**
 * Sunken Highways ("Big Dig") & Snap-On Park Lids (`t.structure === 'road' && t.sunkenHighway`).
 * - Uncapped: depressed `-0.24` dual-carriageway asphalt floor + concrete retaining trench walls + warm tunnel LEDs.
 * - Capped (`t.parkCapStyle`: `'meadow' | 'promenade' | 'plaza_garden'`): portal tunnel mouth walls + full ground-level
 *   park lid reconnecting neighborhoods cleanly across the highway trench.
 */
import type { Tile } from '../../types.ts';
import type { ChunkBuildContext } from '../chunkTypes.ts';
import { tileBaseY } from '../coords3d.ts';
import { rgb, type V3 } from '../geoKit.ts';
import { emitConifer } from '../vegetation3d.ts';
import { nearOnly } from './railGeom.ts';

export const SUNKEN_HIGHWAY_DEPTH = 0.24;

const C = {
  asphalt: rgb('#464a50'),
  concrete: rgb('#9ea5af'),
  concreteDark: rgb('#747b85'),
  concreteCap: rgb('#d8dfe7'),
  white: rgb('#f1f5f9'),
  orangeBarrier: rgb('#ea580c'),
  meadowGrass: rgb('#4c9b42'),
  gravelPath: rgb('#cbbda3'),
  sandstone: rgb('#d4c8b2'),
  emeraldBike: rgb('#10b981'),
  flowerRed: rgb('#e11d48'),
  flowerGold: rgb('#f59e0b'),
  waterBasin: rgb('#38bdf8'),
  bark: rgb('#6e4826'),
  treeCanopy: rgb('#3f8a38'),
  benchWood: rgb('#8b5a2b'),
  iron: rgb('#334155'),
  warmLamp: rgb('#ffe6a0'),
};

function isSunkenNeighbor(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'road' && t.sunkenHighway);
}

function isRoadNeighbor(t: Tile | undefined): boolean {
  return Boolean(t && t.structure === 'road');
}

function emitSimpleBroadleaf(gSolid: ChunkBuildContext['batches']['solid'], x: number, y: number, z: number, s: number): void {
  gSolid.cylinder(x, y, z, 0.018 * s, 0.09 * s, C.bark, 6);
  gSolid.dome(x, y + 0.08 * s, z, 0.085 * s, C.treeCanopy, 7, 4, 1.0);
}

function emitParkLidTop(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile, lidY: number): void {
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gGlass = ctx.batches.glass;
  const gEmis = ctx.batches.emissive;
  const style = t.parkCapStyle ?? 'meadow';
  const lit = t.powered !== false;
  const cx = tx + 0.5;
  const cz = ty + 0.5;

  if (style === 'meadow') {
    gGround.quad([tx, lidY, ty], [tx, lidY, ty + 1], [tx + 1, lidY, ty + 1], [tx + 1, lidY, ty], C.meadowGrass);
    // Winding gravel park path strip across center
    gGround.box(cx, lidY + 0.004, cz, 0.22, 0.004, 0.96, C.gravelPath, { noBottom: true });
    nearOnly(gSolid, () => {
      emitConifer(gSolid, tx + 0.20, lidY, ty + 0.24, 0.72, C.treeCanopy);
      emitSimpleBroadleaf(gSolid, tx + 0.80, lidY, ty + 0.74, 0.85);
      emitConifer(gSolid, tx + 0.78, lidY, ty + 0.24, 0.62, C.treeCanopy);
      // Small boulder accent
      gSolid.box(tx + 0.22, lidY, ty + 0.78, 0.075, 0.045, 0.065, C.concreteDark);
    });
    return;
  }

  if (style === 'promenade') {
    gGround.quad([tx, lidY, ty], [tx, lidY, ty + 1], [tx + 1, lidY, ty + 1], [tx + 1, lidY, ty], C.sandstone);
    // Central emerald cycle/pedestrian promenade spine
    gGround.box(cx, lidY + 0.004, cz, 0.28, 0.005, 0.98, C.emeraldBike, { noBottom: true });
    gSolid.box(tx + 0.22, lidY, ty + 0.26, 0.22, 0.025, 0.34, C.meadowGrass, { noBottom: true });
    gSolid.box(tx + 0.78, lidY, ty + 0.74, 0.22, 0.025, 0.34, C.meadowGrass, { noBottom: true });
    nearOnly(gSolid, () => {
      emitSimpleBroadleaf(gSolid, tx + 0.22, lidY + 0.025, ty + 0.26, 0.78);
      emitSimpleBroadleaf(gSolid, tx + 0.78, lidY + 0.025, ty + 0.74, 0.78);
      // Park benches
      gSolid.box(tx + 0.24, lidY + 0.016, ty + 0.72, 0.06, 0.022, 0.14, C.benchWood);
      gSolid.box(tx + 0.76, lidY + 0.016, ty + 0.28, 0.06, 0.022, 0.14, C.benchWood);
      // Bollard street lamps
      ctx.batches.metal.cylinder(tx + 0.34, lidY, ty + 0.18, 0.012, 0.14, C.iron, 6);
      ctx.batches.metal.cylinder(tx + 0.66, lidY, ty + 0.82, 0.012, 0.14, C.iron, 6);
      if (lit) {
        gEmis.box(tx + 0.34, lidY + 0.142, ty + 0.18, 0.028, 0.028, 0.028, C.warmLamp, { e: 2.55 });
        gEmis.box(tx + 0.66, lidY + 0.142, ty + 0.82, 0.028, 0.028, 0.028, C.warmLamp, { e: 2.55 });
      }
    });
    return;
  }

  // 'plaza_garden' formal parterre courtyard + reflecting water pool + planters
  gGround.quad([tx, lidY, ty], [tx, lidY, ty + 1], [tx + 1, lidY, ty + 1], [tx + 1, lidY, ty], C.concreteCap);
  for (const [bx, bz] of [
    [tx + 0.21, ty + 0.21],
    [tx + 0.79, ty + 0.21],
    [tx + 0.21, ty + 0.79],
    [tx + 0.79, ty + 0.79],
  ] as Array<[number, number]>) {
    gSolid.box(bx, lidY, bz, 0.26, 0.022, 0.26, C.meadowGrass, { noBottom: true });
    nearOnly(gSolid, () => {
      gSolid.box(bx - 0.05, lidY + 0.022, bz, 0.04, 0.020, 0.04, C.flowerRed);
      gSolid.box(bx + 0.05, lidY + 0.022, bz, 0.04, 0.020, 0.04, C.flowerGold);
    });
  }
  // Formal raised stone reflecting basin rim + water surface cleanly above rim base
  gSolid.box(cx, lidY, cz, 0.30, 0.028, 0.30, C.sandstone, { noBottom: true });
  gGlass.quad(
    [cx - 0.11, lidY + 0.032, cz - 0.11],
    [cx - 0.11, lidY + 0.032, cz + 0.11],
    [cx + 0.11, lidY + 0.032, cz + 0.11],
    [cx + 0.11, lidY + 0.032, cz - 0.11],
    C.waterBasin,
    lit ? 2.65 : 0
  );
  if (lit) {
    nearOnly(gEmis, () => {
      gEmis.box(tx + 0.50, lidY + 0.045, ty + 0.32, 0.03, 0.03, 0.03, C.warmLamp, { e: 2.55 });
      gEmis.box(tx + 0.50, lidY + 0.045, ty + 0.68, 0.03, 0.03, 0.03, C.warmLamp, { e: 2.55 });
    });
  }
}

export function emitSunkenHighwayTile(ctx: ChunkBuildContext, tx: number, ty: number, t: Tile): void {
  const { tiles } = ctx;
  const gGround = ctx.batches.ground;
  const gSolid = ctx.batches.solid;
  const gEmis = ctx.batches.emissive;

  const baseY = tileBaseY(t);
  const deckY = baseY - SUNKEN_HIGHWAY_DEPTH;
  const rimTop = baseY + 0.024;
  const wallH = rimTop - deckY;

  const nN = tiles[ty - 1]?.[tx];
  const nS = tiles[ty + 1]?.[tx];
  const nW = tiles[ty]?.[tx - 1];
  const nE = tiles[ty]?.[tx + 1];

  const isAxisNS = isRoadNeighbor(nN) || isRoadNeighbor(nS);
  const isAxisEW = isRoadNeighbor(nW) || isRoadNeighbor(nE);
  const nsRun = isAxisNS && !isAxisEW;

  // Lower sunken trench roadway slab + lane markings (when uncapped, visible from above; when capped, visible through open ends)
  gGround.box(tx + 0.5, deckY - 0.02, ty + 0.5, 1.0, 0.02, 1.0, C.asphalt, { top: C.asphalt });

  if (!t.parkCapStyle) {
    if (nsRun) {
      gGround.box(tx + 0.5, deckY + 0.002, ty + 0.25, 0.032, 0.003, 0.22, C.white, { noBottom: true });
      gGround.box(tx + 0.5, deckY + 0.002, ty + 0.75, 0.032, 0.003, 0.22, C.white, { noBottom: true });
    } else {
      gGround.box(tx + 0.25, deckY + 0.002, ty + 0.5, 0.22, 0.003, 0.032, C.white, { noBottom: true });
      gGround.box(tx + 0.75, deckY + 0.002, ty + 0.5, 0.22, 0.003, 0.032, C.white, { noBottom: true });
    }
  }

  // Concrete retaining walls on non-road edges + safety coping parapets
  const lit = t.powered !== false;
  const emitWall = (cx: number, cz: number, sx: number, sz: number, lampOffX: number, lampOffZ: number): void => {
    gSolid.box(cx, deckY, cz, sx, wallH, sz, C.concrete, { top: C.concreteCap, sides: C.concreteDark });
    // Orange Jersey barrier base shoulder along inner wall toe (offset clear of retaining wall)
    gSolid.box(cx + lampOffX * 0.075, deckY, cz + lampOffZ * 0.075, sx > sz ? sx : 0.045, 0.045, sz > sx ? sz : 0.045, C.orangeBarrier, {
      noBottom: true,
    });
    if (lit && !t.parkCapStyle) {
      gEmis.box(cx + lampOffX * 0.05, rimTop - 0.045, cz + lampOffZ * 0.05, sx > sz ? 0.24 : 0.014, 0.016, sz > sx ? 0.24 : 0.014, C.warmLamp, {
        e: 2.55,
      });
    }
  };

  const wallW = 0.095;
  if (!isSunkenNeighbor(nN) && !isRoadNeighbor(nN)) emitWall(tx + 0.5, ty + wallW * 0.5, 1.0, wallW, 0, 1);
  if (!isSunkenNeighbor(nS) && !isRoadNeighbor(nS)) emitWall(tx + 0.5, ty + 1 - wallW * 0.5, 1.0, wallW, 0, -1);
  if (!isSunkenNeighbor(nW) && !isRoadNeighbor(nW)) emitWall(tx + wallW * 0.5, ty + 0.5, wallW, 1.0, 1, 0);
  if (!isSunkenNeighbor(nE) && !isRoadNeighbor(nE)) emitWall(tx + 1 - wallW * 0.5, ty + 0.5, wallW, 1.0, -1, 0);

  // Snap-On Big Dig Park Cap Bridge Deck (`lidY = baseY + 0.016`)
  if (t.parkCapStyle) {
    const lidBot = baseY - 0.042;
    const lidY = baseY + 0.016;
    gSolid.box(tx + 0.5, lidBot, ty + 0.5, 1.0, lidY - lidBot, 1.0, C.concreteCap, { sides: C.concreteDark });
    // Portal header Fascia on open sunken ends so the tunnel dip reads clearly underneath the lid
    const portalBeam = (cx: number, cz: number, sx: number, sz: number): void => {
      gSolid.box(cx, lidBot - 0.036, cz, sx, 0.038, sz, C.concreteDark);
    };
    if (isRoadNeighbor(nN) && !nN?.parkCapStyle) portalBeam(tx + 0.5, ty + 0.04, 0.96, 0.08);
    if (isRoadNeighbor(nS) && !nS?.parkCapStyle) portalBeam(tx + 0.5, ty + 0.96, 0.96, 0.08);
    if (isRoadNeighbor(nW) && !nW?.parkCapStyle) portalBeam(tx + 0.04, ty + 0.5, 0.08, 0.96);
    if (isRoadNeighbor(nE) && !nE?.parkCapStyle) portalBeam(tx + 0.96, ty + 0.5, 0.08, 0.96);

    emitParkLidTop(ctx, tx, ty, t, lidY + 0.002);
  } else {
    // End ramp aprons where an uncapped sunken trench connects directly into an ordinary surface road
    const emitRamp = (ax: number, az: number, bx: number, bz: number, cx: number, cz: number, dx: number, dz: number): void => {
      const p0: V3 = [ax, deckY + 0.004, az];
      const p1: V3 = [bx, deckY + 0.004, bz];
      const p2: V3 = [cx, baseY + 0.012, cz];
      const p3: V3 = [dx, baseY + 0.012, dz];
      gGround.quad(p0, p1, p2, p3, C.asphalt);
    };
    if (isRoadNeighbor(nN) && !isSunkenNeighbor(nN)) emitRamp(tx + 0.12, ty + 0.18, tx + 0.88, ty + 0.18, tx + 0.88, ty, tx + 0.12, ty);
    if (isRoadNeighbor(nS) && !isSunkenNeighbor(nS)) emitRamp(tx + 0.88, ty + 0.82, tx + 0.12, ty + 0.82, tx + 0.12, ty + 1, tx + 0.88, ty + 1);
    if (isRoadNeighbor(nW) && !isSunkenNeighbor(nW)) emitRamp(tx + 0.18, ty + 0.88, tx + 0.18, ty + 0.12, tx, ty + 0.12, tx, ty + 0.88);
    if (isRoadNeighbor(nE) && !isSunkenNeighbor(nE)) emitRamp(tx + 0.82, ty + 0.12, tx + 0.82, ty + 0.88, tx + 1, ty + 0.88, tx + 1, ty + 0.12);
  }
}
