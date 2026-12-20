// [feat-terrain-combat] Task 2.4 (Agent D): AI picks good ground. Stub until implemented.
import type { Coord, UnitRole, WorldContext } from '../../types.ts';
import { AI_DEFENSE_RADIUS } from './terrainCombatConfig.ts';

/** Best defensive tile within `radius` of `near` for this role; `near` itself when nothing is better. */
export function pickDefensivePosition(_ctx: WorldContext, near: Coord, _role: UnitRole, _radius = AI_DEFENSE_RADIUS): Coord {
  return { x: near.x, y: near.y };
}

/** Summed defensive score along the approach from an edge point to the target (lower = easier to invade). */
export function defensiveApproachCost(_ctx: WorldContext, _edgePoint: Coord, _target: Coord): number {
  return 0;
}
