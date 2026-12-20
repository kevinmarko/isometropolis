// [feat-terrain-combat] Task 2.2 (Agent B): terrain speed for one step. Stub: 1 until implemented.
import type { Tile, UnitRole } from '../../types.ts';

/** Speed multiplier for a land unit stepping from `from` to `to`. Water and air units always get 1. */
export function terrainSpeedMult(_role: UnitRole, _from: Tile, _to: Tile): number {
  return 1;
}
