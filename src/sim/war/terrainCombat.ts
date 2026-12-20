// [feat-terrain-combat] Task 2.1 (Agent A): how the land changes one hit.
import type { TerrainCombatMods, Tile, UnitRole } from '../../types.ts';
import {
  BRIDGE_EXPOSED_DAMAGE_MULT,
  CHOKEPOINT_HOLD_DAMAGE_MULT,
  CHOKEPOINT_MIN_SCORE,
  FOREST_COVER_DAMAGE_MULT,
  HIGH_GROUND_ATTACK_PER_LEVEL,
  HIGH_GROUND_MAX_DIFF,
  RANGED_ROLES,
  UPHILL_ATTACK_MULT
} from './terrainCombatConfig.ts';

export const NEUTRAL_TERRAIN_MODS: Readonly<TerrainCombatMods> = Object.freeze({ attackMult: 1, damageTakenMult: 1, rangeBonus: 0 });

/** True for roles that attack from a distance. */
export function isRangedRole(role: UnitRole): boolean {
  return RANGED_ROLES.has(role);
}

/** A tile's elevation, with missing or non-finite values counted as ground level. */
function elevationOf(tile: Tile | undefined | null): number {
  const e = tile?.elevation;
  return typeof e === 'number' && Number.isFinite(e) ? e : 0;
}

/** The terrain modifiers for one attack. `chokeScore` is the defender tile's `chokepointScore`. */
export function terrainCombatMods(
  attackerRole: UnitRole,
  attackerTile: Tile,
  defenderTile: Tile,
  defenderHolding: boolean,
  chokeScore: number
): TerrainCombatMods {
  const diff = elevationOf(attackerTile) - elevationOf(defenderTile);
  let attackMult = 1;
  let rangeBonus = 0;
  if (diff > 0) {
    const levels = Math.min(diff, HIGH_GROUND_MAX_DIFF);
    attackMult *= 1 + HIGH_GROUND_ATTACK_PER_LEVEL * levels;
    if (isRangedRole(attackerRole)) rangeBonus = levels;
  } else if (diff < 0) {
    attackMult *= UPHILL_ATTACK_MULT;
  }

  let damageTakenMult = 1;
  if (isRangedRole(attackerRole) && defenderTile?.terrain === 'forest') damageTakenMult *= FOREST_COVER_DAMAGE_MULT;
  if (defenderTile?.bridgeKind) damageTakenMult *= BRIDGE_EXPOSED_DAMAGE_MULT;
  if (defenderHolding && Number.isFinite(chokeScore) && chokeScore >= CHOKEPOINT_MIN_SCORE) damageTakenMult *= CHOKEPOINT_HOLD_DAMAGE_MULT;

  return { attackMult, damageTakenMult, rangeBonus };
}
