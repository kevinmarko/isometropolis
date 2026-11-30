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
/** `rampConnectDir` of a ramp that goes downhill towards each arm. */
const ARM_RAMP_DIR = [0, 2, 4, 6] as const;

function isLevelDeck(t: Tile | undefined): boolean {
  return Boolean(t && t.elevatedDeck?.kind === 'el_rail' && !t.elevatedDeck.isRamp && !t.isTunnel && !t.tunnelTube);
}

/** The deck tile at (tx, ty) has viaduct (level deck, or a ramp falling away from it) on side `k`. */
function hasDeckBeside(tiles: Tile[][], tx: number, ty: number, k: number): boolean {
  const [dx, dy] = ARM_STEPS[k];
  const n = tiles[ty + dy]?.[tx + dx];
  if (isLevelDeck(n)) return true;
  return Boolean(n?.elevatedDeck?.kind === 'el_rail' && n.elevatedDeck.isRamp && n.elevatedDeck.rampConnectDir === ARM_RAMP_DIR[k]);
}

/**
 * Which sides (N, E, S, W) of a level deck tile the viaduct carries on through. Two viaducts built side by side are
 * not joined: a link between two tiles that both continue on the same perpendicular side, while neither carries on
 * straight past the other, is a rung between parallel lines and not a branch.
 */
export function elRailArms(tiles: Tile[][], tx: number, ty: number): [boolean, boolean, boolean, boolean] {
  const raw = [0, 1, 2, 3].map((k) => hasDeckBeside(tiles, tx, ty, k));
  const arms = raw.map((on, k) => {
    if (!on) return false;
    const nx = tx + ARM_STEPS[k][0];
    const ny = ty + ARM_STEPS[k][1];
    if (!isLevelDeck(tiles[ny]?.[nx])) return true;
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
  let frontier: Array<[number, number]> = [[tx, ty]];
  const seen = new Set<number>([ty * MAP_SIZE + tx]);
  for (let d = 1; d <= EL_RAIL_PROFILE_RADIUS && frontier.length > 0; d++) {
    const next: Array<[number, number]> = [];
    for (const [x, y] of frontier) {
      const arms = elRailArms(tiles, x, y);
      for (let k = 0; k < 4; k++) {
        if (!arms[k]) continue;
        const nx = x + ARM_STEPS[k][0];
        const ny = y + ARM_STEPS[k][1];
        const key = ny * MAP_SIZE + nx;
        if (seen.has(key) || !isLevelDeck(tiles[ny]?.[nx])) continue;
        seen.add(key);
        next.push([nx, ny]);
        best = Math.max(best, ownDeckY(mesh, tiles, nx, ny) - EL_RAIL_MAX_GRADE * d);
      }
    }
    frontier = next;
  }
  return best;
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
