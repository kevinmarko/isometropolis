// [feat-terrain-combat] Task 2.4 (Agent D): AI picks good ground. Every rule here is one the player can use too.
import { MAP_SIZE } from '../../types.ts';
import type { Coord, Tile, UnitRole, WorldContext } from '../../types.ts';
import { chokepointScore } from './chokepoints.ts';
import { isRangedRole } from './terrainCombat.ts';
import {
  AI_DEFENSE_RADIUS,
  AI_DEFENSE_WEIGHT_CHOKE,
  AI_DEFENSE_WEIGHT_ELEVATION,
  AI_DEFENSE_WEIGHT_FOREST_RANGED,
} from './terrainCombatConfig.ts';

const EPS = 1e-9;

/** Elevation rank 0..1 (Tile.elevation is 0..4). */
function elevationRank(t: Tile): number {
  return Math.max(0, t.elevation) / 4;
}

/** A tile a defender can stand on: dry land, nothing built on it, not a mountain or lava. */
function isStandable(t: Tile): boolean {
  if (t.structure !== 'none') return false;
  switch (t.terrain) {
    case 'water':
    case 'deep_water':
    case 'mountain':
    case 'lava':
      return false;
    default:
      return t.elevation > 0;
  }
}

/** How good a tile is to hold for this role: high ground, narrow ground, and forest for ranged roles. */
function defensiveTileScore(ctx: WorldContext, t: Tile, ranged: boolean): number {
  return (
    AI_DEFENSE_WEIGHT_ELEVATION * elevationRank(t) +
    AI_DEFENSE_WEIGHT_CHOKE * chokepointScore(ctx, t.x, t.y) +
    AI_DEFENSE_WEIGHT_FOREST_RANGED * (t.terrain === 'forest' && ranged ? 1 : 0)
  );
}

/**
 * Best defensive tile within `radius` of `near` for this role; `near` itself when nothing is strictly better.
 * Ties go to the tile nearest `near`, then the lower y, then the lower x, so the result never depends on scan order.
 */
export function pickDefensivePosition(ctx: WorldContext, near: Coord, role: UnitRole, radius = AI_DEFENSE_RADIUS): Coord {
  const ranged = isRangedRole(role);
  const nx = Math.round(near.x);
  const ny = Math.round(near.y);
  const own = ctx.tiles[ny]?.[nx];
  let bestScore = own ? defensiveTileScore(ctx, own, ranged) : 0;
  let best: Coord = { x: near.x, y: near.y };
  let bestDist = 0;
  let bestIsNear = true;
  const r = Math.ceil(radius);
  for (let y = Math.max(0, ny - r); y <= Math.min(MAP_SIZE - 1, ny + r); y++) {
    for (let x = Math.max(0, nx - r); x <= Math.min(MAP_SIZE - 1, nx + r); x++) {
      const d = Math.hypot(x - nx, y - ny);
      if (d > radius) continue;
      const t = ctx.tiles[y]?.[x];
      if (!t || !isStandable(t)) continue;
      const s = defensiveTileScore(ctx, t, ranged);
      const improves = s > bestScore + EPS;
      const tiesBest =
        !bestIsNear &&
        Math.abs(s - bestScore) <= EPS &&
        (d < bestDist - EPS || (Math.abs(d - bestDist) <= EPS && (y < best.y || (y === best.y && x < best.x))));
      // Only a strictly better score moves us off `near`; equal-score tiles only compete among themselves.
      if (improves || tiesBest) {
        bestScore = s;
        best = { x, y };
        bestDist = d;
        bestIsNear = false;
      }
    }
  }
  return best;
}

/**
 * Summed defensive score of the tiles on the straight (Bresenham) line from an edge point to the target.
 * DIRECTION: HIGHER = HARDER to invade (high ground, forest and narrow passes along the approach all add to it).
 * An invasion prefers the approach with the LOWEST cost. Water and unwalkable tiles add nothing. Forest counts at
 * its ranged weight, since the invader's role is not known yet.
 */
export function defensiveApproachCost(ctx: WorldContext, edgePoint: Coord, target: Coord): number {
  let x0 = Math.round(edgePoint.x);
  let y0 = Math.round(edgePoint.y);
  const x1 = Math.round(target.x);
  const y1 = Math.round(target.y);
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  let cost = 0;
  for (let guard = 0; guard < MAP_SIZE * 2; guard++) {
    const t = ctx.tiles[y0]?.[x0];
    if (t && t.elevation > 0 && t.terrain !== 'water' && t.terrain !== 'deep_water' && t.terrain !== 'lava') {
      cost += defensiveTileScore(ctx, t, true);
    }
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y0 += sy;
    }
  }
  return cost;
}
