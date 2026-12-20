// [feat-terrain-combat] Task 2.2 (Agent B): terrain speed for one step.
import type { Tile, UnitRole } from '../../types.ts';
import { isRoadPassable } from '../maritime.ts';
import { FOREST_SPEED_MULT, SIEGE_ROAD_SPEED_MULT, UPHILL_STEP_SPEED_MULT } from './terrainCombatConfig.ts';

/** Units that sail or fly: the ground under them changes nothing. */
const UNAFFECTED_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>([
  'warship', 'airship', 'boat', 'kraken', 'dragon', 'ferry', 'cargo_ship', 'cruise_ship', 'water_taxi'
]);

function elevationOf(tile: Tile | undefined | null): number {
  const e = tile?.elevation;
  return typeof e === 'number' && Number.isFinite(e) ? e : 0;
}

/** Speed multiplier for a land unit stepping from `from` to `to`. Water and air units always get 1. */
export function terrainSpeedMult(role: UnitRole, from: Tile, to: Tile): number {
  if (UNAFFECTED_ROLES.has(role) || !to) return 1;
  let mult = 1;
  if (to.terrain === 'forest') mult *= FOREST_SPEED_MULT[role] ?? 1;
  if (elevationOf(to) > elevationOf(from)) mult *= UPHILL_STEP_SPEED_MULT;
  if (role === 'siege' && isRoadPassable(to)) mult *= SIEGE_ROAD_SPEED_MULT;
  return mult;
}
