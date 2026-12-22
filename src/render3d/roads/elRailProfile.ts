/**
 * El-rail viaduct vertical profile, shared by the static deck geometry (elevated.ts), the ramp height
 * (splines.ts `elRailRampHeightAt`) and everything that rides the deck (getRoadDeckHeightAt).
 *
 * The deck does not step with the terrain under each tile. Every level deck tile gets a "node" height: at least
 * HIGHWAY_DECK_H above its own ground, raised where needed so it never differs from a nearby node by more than
 * EL_RAIL_MAX_GRADE per tile. Between tile centres the deck follows a quadratic B-spline of the nodes, so it is
 * continuous in height and slope across tile seams, and level where it ends or meets a ramp.
 */
import { MAP_SIZE, type Tile } from '../../types.ts';
import { ELEV_UNIT, HIGHWAY_DECK_H, groundHeightAt, isWaterTile, tileBaseY } from '../coords3d.ts';
import type { TerrainMeshCache } from '../../render/terrainMesh.ts';

/** Steepest climb of a level viaduct deck, world units per tile (half a terrain level). */
export const EL_RAIL_MAX_GRADE = 0.17;
/**
 * How far (tiles along the viaduct) higher ground raises the deck: three terrain levels at the maximum grade.
 * Chunk signatures fold every tile this near a deck tile (renderer3d.ts `elRailHaloTiles`).
 */
export const EL_RAIL_PROFILE_RADIUS = 6;

/** Tile-edge directions, in the N, E, S, W order used by `elRailArms`. */
export const ARM_STEPS: ReadonlyArray<readonly [number, number]> = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
/** Diagonal corner steps matching `diagEdges` bitmask (`NE=1, SE=2, SW=4, NW=8`). */
export const DIAG_STEPS: ReadonlyArray<{ dx: number; dy: number; bit: 1 | 2 | 4 | 8; opp: 1 | 2 | 4 | 8 }> = [
  { dx: 1, dy: -1, bit: 1, opp: 4 },
  { dx: 1, dy: 1, bit: 2, opp: 8 },
  { dx: -1, dy: 1, bit: 4, opp: 1 },
  { dx: -1, dy: -1, bit: 8, opp: 2 },
];
/** `rampConnectDir` of a ramp that goes downhill towards each arm. */
const ARM_RAMP_DIR = [0, 2, 4, 6] as const;

function isViaductDeckKind(kind: string | undefined): boolean {
  return kind === 'el_rail' || kind === 'hsr';
}

function isLevelDeck(t: Tile | undefined, kind?: 'el_rail' | 'hsr'): boolean {
  if (!t || !t.elevatedDeck || t.elevatedDeck.isRamp || t.isTunnel || t.tunnelTube) return false;
  return kind ? t.elevatedDeck.kind === kind : isViaductDeckKind(t.elevatedDeck.kind);
}

/**
 * Active 8-connected diagonal viaduct connections (`NE=1, SE=2, SW=4, NW=8`) from `t.elevatedDeck.diagEdges`
 * or shared corner endpoints in `t.elevatedDeck.curveGeom`. Returns 0 on straight/orthogonal viaducts.
 */
export function elRailDiagMask(tiles: Tile[][], tx: number, ty: number): number {
  const self = tiles[ty]?.[tx];
  const selfKind = self?.elevatedDeck?.kind;
  if (!self || !isViaductDeckKind(selfKind) || self.isTunnel || self.tunnelTube) return 0;
  const selfDeck = self.elevatedDeck!;
  const selfDiag = selfDeck.diagEdges ?? 0;
  const selfCg = selfDeck.curveGeom;
  let mask = 0;
  for (const { dx, dy, bit, opp } of DIAG_STEPS) {
    const nt = tiles[ty + dy]?.[tx + dx];
    const ntDeck = nt?.elevatedDeck;
    if (!nt || !ntDeck || ntDeck.kind !== selfKind || nt.isTunnel || nt.tunnelTube) continue;
    if ((selfDiag & bit) !== 0 || ((ntDeck.diagEdges ?? 0) & opp) !== 0) {
      mask |= bit;
      continue;
    }
    if (selfCg) {
      const wx = tx + (dx > 0 ? 1 : 0);
      const wz = ty + (dy > 0 ? 1 : 0);
      const selfTouchesCorner =
        Math.hypot(tx + selfCg.inPt[0] - wx, ty + selfCg.inPt[1] - wz) < 0.2 ||
        Math.hypot(tx + selfCg.outPt[0] - wx, ty + selfCg.outPt[1] - wz) < 0.2;
      if (selfTouchesCorner) {
        const ntCg = ntDeck.curveGeom;
        if (
          !ntCg ||
          Math.hypot(tx + dx + ntCg.inPt[0] - wx, ty + dy + ntCg.inPt[1] - wz) < 0.2 ||
          Math.hypot(tx + dx + ntCg.outPt[0] - wx, ty + dy + ntCg.outPt[1] - wz) < 0.2
        ) {
          mask |= bit;
        }
      }
    }
  }
  return mask;
}

function pointTouchesSide(pt: readonly [number, number], k: number): boolean {
  if (k === 0) return pt[1] <= 0.12;
  if (k === 1) return pt[0] >= 0.88;
  if (k === 2) return pt[1] >= 0.88;
  return pt[0] <= 0.12;
}

/** The deck tile at (tx, ty) has viaduct (level deck, or a ramp falling away from it) on side `k`. */
function hasDeckBeside(tiles: Tile[][], tx: number, ty: number, k: number): boolean {
  const [dx, dy] = ARM_STEPS[k];
  const nx = tx + dx;
  const ny = ty + dy;
  const n = tiles[ny]?.[nx];
  if (!n) return false;
  const selfCg = tiles[ty]?.[tx]?.elevatedDeck?.curveGeom;
  const nCg = n.elevatedDeck?.curveGeom;
  if (selfCg && nCg) {
    const sPts = [selfCg.inPt, selfCg.outPt];
    const nPts = [nCg.inPt, nCg.outPt];
    let shared = false;
    for (const sp of sPts) {
      for (const np of nPts) {
        if (Math.hypot(tx + sp[0] - (nx + np[0]), ty + sp[1] - (ny + np[1])) < 0.25) {
          shared = true;
          break;
        }
      }
      if (shared) break;
    }
    if (!shared) return false;
  } else if (selfCg && (n.elevatedDeck?.diagEdges ?? 0) !== 0) {
    const touchesK =
      pointTouchesSide(selfCg.inPt, k) ||
      pointTouchesSide(selfCg.outPt, k) ||
      Math.hypot(selfCg.inPt[0] - 0.5, selfCg.inPt[1] - 0.5) < 0.15 ||
      Math.hypot(selfCg.outPt[0] - 0.5, selfCg.outPt[1] - 0.5) < 0.15;
    if (!touchesK) return false;
  }
  const selfKind = tiles[ty]?.[tx]?.elevatedDeck?.kind;
  const matchKind = selfKind === 'hsr' ? 'hsr' : 'el_rail';
  if (isLevelDeck(n, selfKind ? matchKind : undefined)) return true;
  return Boolean(n.elevatedDeck?.kind === matchKind && n.elevatedDeck.isRamp && n.elevatedDeck.rampConnectDir === ARM_RAMP_DIR[k]);
}

/**
 * Which sides (N, E, S, W) of a level deck tile the viaduct carries on through. Two viaducts built side by side are
 * not joined: a link between two tiles that both continue on the same perpendicular side, while neither carries on
 * straight past the other, is a rung between parallel lines and not a branch.
 */
export function elRailArms(tiles: Tile[][], tx: number, ty: number): [boolean, boolean, boolean, boolean] {
  const raw = [0, 1, 2, 3].map((k) => hasDeckBeside(tiles, tx, ty, k));
  const selfDiag = elRailDiagMask(tiles, tx, ty);
  const arms = raw.map((on, k) => {
    if (!on) return false;
    const nx = tx + ARM_STEPS[k][0];
    const ny = ty + ARM_STEPS[k][1];
    if (!isLevelDeck(tiles[ny]?.[nx])) return true;
    if (selfDiag !== 0 || elRailDiagMask(tiles, nx, ny) !== 0) return true;
    if (raw[(k + 2) % 4] || hasDeckBeside(tiles, nx, ny, k)) return true;
    return ![(k + 1) % 4, (k + 3) % 4].some((s) => raw[s] && hasDeckBeside(tiles, nx, ny, s));
  });
  return arms as [boolean, boolean, boolean, boolean];
}

function ownDeckY(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): number {
  const t = tiles[ty]![tx];
  // Water counts as lowland, so a viaduct crosses a river or bay level with the land on its banks.
  const floor = isWaterTile(t) ? ELEV_UNIT : tileBaseY(t);
  return Math.max(floor, groundHeightAt(mesh, tiles, tx + 0.5, ty + 0.5)) + HIGHWAY_DECK_H;
}

/** Deck height at the centre of the level viaduct tile (tx, ty). */
export function elRailNodeY(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): number {
  let best = ownDeckY(mesh, tiles, tx, ty);
  let frontier: Array<[number, number, number]> = [[tx, ty, 0]];
  const seen = new Set<number>([ty * MAP_SIZE + tx]);
  for (let d = 1; d <= EL_RAIL_PROFILE_RADIUS && frontier.length > 0; d++) {
    const next: Array<[number, number, number]> = [];
    for (const [x, y, dist] of frontier) {
      const arms = elRailArms(tiles, x, y);
      for (let k = 0; k < 4; k++) {
        if (!arms[k]) continue;
        const nx = x + ARM_STEPS[k][0];
        const ny = y + ARM_STEPS[k][1];
        const key = ny * MAP_SIZE + nx;
        const nd = dist + 1;
        if (seen.has(key) || nd > EL_RAIL_PROFILE_RADIUS + 0.5 || !isLevelDeck(tiles[ny]?.[nx])) continue;
        seen.add(key);
        next.push([nx, ny, nd]);
        best = Math.max(best, ownDeckY(mesh, tiles, nx, ny) - EL_RAIL_MAX_GRADE * nd);
      }
      const dMask = elRailDiagMask(tiles, x, y);
      if (dMask !== 0) {
        for (const { dx, dy, bit } of DIAG_STEPS) {
          if ((dMask & bit) === 0) continue;
          const nx = x + dx;
          const ny = y + dy;
          const key = ny * MAP_SIZE + nx;
          const nd = dist + Math.SQRT2;
          if (seen.has(key) || nd > EL_RAIL_PROFILE_RADIUS + 0.5 || !isLevelDeck(tiles[ny]?.[nx])) continue;
          seen.add(key);
          next.push([nx, ny, nd]);
          best = Math.max(best, ownDeckY(mesh, tiles, nx, ny) - EL_RAIL_MAX_GRADE * nd);
        }
      }
    }
    frontier = next;
  }
  return best;
}

/**
 * Symmetric seam height at world point `(wx, wz)` on or near a boundary/corner of viaduct tile `(tx, ty)`,
 * averaging `elRailNodeY` across the sharing level-deck tiles so adjacent curved/diagonal tiles join seamlessly.
 */
export function elRailSeamYAtWorld(
  mesh: TerrainMeshCache,
  tiles: Tile[][],
  tx: number,
  ty: number,
  ownNode: number,
  wx: number,
  wz: number
): number {
  const rx = Math.round(wx);
  const rz = Math.round(wz);
  const nearX = Math.abs(wx - rx) <= 0.12;
  const nearZ = Math.abs(wz - rz) <= 0.12;
  if (nearX && nearZ) {
    let sum = 0;
    let count = 0;
    for (const [qx, qz] of [
      [rx - 1, rz - 1],
      [rx, rz - 1],
      [rx - 1, rz],
      [rx, rz],
    ]) {
      if (isLevelDeck(tiles[qz]?.[qx])) {
        sum += qx === tx && qz === ty ? ownNode : elRailNodeY(mesh, tiles, qx, qz);
        count++;
      }
    }
    return count > 0 ? sum / count : ownNode;
  }
  if (nearX) {
    const uz = Math.floor(wz);
    let sum = 0;
    let count = 0;
    for (const qx of [rx - 1, rx]) {
      if (isLevelDeck(tiles[uz]?.[qx])) {
        sum += qx === tx && uz === ty ? ownNode : elRailNodeY(mesh, tiles, qx, uz);
        count++;
      }
    }
    return count > 0 ? sum / count : ownNode;
  }
  if (nearZ) {
    const ux = Math.floor(wx);
    let sum = 0;
    let count = 0;
    for (const qz of [rz - 1, rz]) {
      if (isLevelDeck(tiles[qz]?.[ux])) {
        sum += ux === tx && qz === ty ? ownNode : elRailNodeY(mesh, tiles, ux, qz);
        count++;
      }
    }
    return count > 0 ? sum / count : ownNode;
  }
  return ownNode;
}

/** Everything about one level deck tile's profile, computed once per tile. */
export interface ElRailTileProfile {
  arms: [boolean, boolean, boolean, boolean];
  node: number;
  /** Deck height at each tile edge (N, E, S, W): halfway to the neighbouring node, or the node itself at an end. */
  edge: [number, number, number, number];
  /** Straight or end tiles: the two edges the deck runs between (from, to). Corners: the two arms. Junctions: through axis. */
  from: number;
  to: number;
  shape: 'straight' | 'corner' | 'junction';
}

export function elRailTileProfile(mesh: TerrainMeshCache, tiles: Tile[][], tx: number, ty: number): ElRailTileProfile {
  const arms = elRailArms(tiles, tx, ty);
  const node = elRailNodeY(mesh, tiles, tx, ty);
  const edge = [node, node, node, node] as [number, number, number, number];
  for (let k = 0; k < 4; k++) {
    const nx = tx + ARM_STEPS[k][0];
    const ny = ty + ARM_STEPS[k][1];
    if (arms[k] && isLevelDeck(tiles[ny]?.[nx])) edge[k] = (node + elRailNodeY(mesh, tiles, nx, ny)) * 0.5;
  }
  const on = [0, 1, 2, 3].filter((k) => arms[k]);
  if (on.length === 2 && (on[1] - on[0]) % 2 === 1) return { arms, node, edge, from: on[0], to: on[1], shape: 'corner' };
  const ns = arms[0] || arms[2];
  const ew = arms[1] || arms[3];
  let alongZ = ns;
  if (on.length >= 3) alongZ = arms[0] && arms[2];
  else if (!ns && !ew) {
    // No viaduct neighbour: run towards whatever ground rail it touches, else the way it was dragged.
    const rail = (k: number): boolean => {
      const n = tiles[ty + ARM_STEPS[k][1]]?.[tx + ARM_STEPS[k][0]];
      return Boolean(
        n && (n.structure === 'rail_track' || n.structure === 'rail_bridge' || n.structure === 'train_station' || n.structure === 'grand_central' || n.structure === 'transit_portal')
      );
    };
    const dir = tiles[ty]![tx].elevatedDeck?.roadDir;
    const gns = rail(0) || rail(2);
    const gew = rail(1) || rail(3);
    alongZ = gns !== gew ? gns : !(dir === 2 || dir === 6);
  }
  return { arms, node, edge, from: alongZ ? 0 : 3, to: alongZ ? 2 : 1, shape: on.length >= 3 ? 'junction' : 'straight' };
}

/** Deck height a fraction `a` (0 at the `from` edge, 1 at the `to` edge) along the tile's running line. */
export function elRailRunY(p: ElRailTileProfile, a: number): number {
  const u = Math.max(0, Math.min(1, a));
  return (1 - u) * (1 - u) * p.edge[p.from] + 2 * u * (1 - u) * p.node + u * u * p.edge[p.to];
}

/** Height on a junction tile's side branch `s` (0..0.5 tiles out from the centre) towards edge `k`. */
export function elRailBranchY(p: ElRailTileProfile, k: number, s: number): number {
  const u = Math.max(0, Math.min(1, s * 2));
  const centre = elRailRunY(p, 0.5);
  return centre + (p.edge[k] - centre) * u;
}

/** Deck height of the level viaduct tile under continuous world position (x, z). */
export function elRailDeckHeightAt(mesh: TerrainMeshCache, tiles: Tile[][], x: number, z: number): number {
  const tx = Math.floor(x);
  const ty = Math.floor(z);
  const t = tiles[ty]?.[tx];
  const kind = t?.elevatedDeck?.kind;
  const cg = kind === 'el_rail' || kind === 'hsr' ? t?.elevatedDeck?.curveGeom : undefined;
  if (cg) {
    const node = elRailNodeY(mesh, tiles, tx, ty);
    const y0 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, tx + cg.inPt[0], ty + cg.inPt[1]);
    const y2 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, tx + cg.outPt[0], ty + cg.outPt[1]);
    const dx = cg.outPt[0] - cg.inPt[0];
    const dz = cg.outPt[1] - cg.inPt[1];
    const len2 = dx * dx + dz * dz;
    const u =
      len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - tx - cg.inPt[0]) * dx + (z - ty - cg.inPt[1]) * dz) / len2)) : 0.5;
    const mu = 1 - u;
    return mu * mu * y0 + 2 * mu * u * node + u * u * y2;
  }
  const dMask = elRailDiagMask(tiles, tx, ty);
  if (dMask !== 0) {
    const node = elRailNodeY(mesh, tiles, tx, ty);
    const endpoints: Array<[number, number]> = [];
    for (const { dx, dy, bit } of DIAG_STEPS) {
      if (dMask & bit) endpoints.push([dx > 0 ? 1 : 0, dy > 0 ? 1 : 0]);
    }
    const orthoArms = elRailArms(tiles, tx, ty);
    for (let k = 0; k < 4; k++) {
      if (orthoArms[k]) endpoints.push([0.5 + ARM_STEPS[k][0] * 0.5, 0.5 + ARM_STEPS[k][1] * 0.5]);
    }
    const pA: [number, number] = endpoints[0] ?? [0, 0];
    const pB: [number, number] = endpoints[1] ?? [0.5, 0.5];
    const y0 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, tx + pA[0], ty + pA[1]);
    const y2 = elRailSeamYAtWorld(mesh, tiles, tx, ty, node, tx + pB[0], ty + pB[1]);
    const dx = pB[0] - pA[0];
    const dz = pB[1] - pA[1];
    const len2 = dx * dx + dz * dz;
    const u = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - tx - pA[0]) * dx + (z - ty - pA[1]) * dz) / len2)) : 0.5;
    const mu = 1 - u;
    return mu * mu * y0 + 2 * mu * u * node + u * u * y2;
  }
  const p = elRailTileProfile(mesh, tiles, tx, ty);
  const fx = x - tx;
  const fz = z - ty;
  const out = [0.5 - fz, fx - 0.5, fz - 0.5, 0.5 - fx];
  if (p.shape === 'corner') {
    // Angle round the tile corner shared by the two arms: 0 at the `from` edge, 1 at the `to` edge.
    const df = 0.5 - out[p.from];
    const dt = 0.5 - out[p.to];
    return elRailRunY(p, Math.atan2(df, dt) / (Math.PI / 2));
  }
  if (p.shape === 'junction') {
    for (let k = 0; k < 4; k++) {
      if (k === p.from || k === p.to || !p.arms[k]) continue;
      if (out[k] > 0 && out[k] >= Math.abs(out[(k + 1) % 4])) return elRailBranchY(p, k, out[k]);
    }
  }
  return elRailRunY(p, p.from === 0 ? fz : fx);
}
