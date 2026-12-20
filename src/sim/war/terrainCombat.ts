// [feat-terrain-combat] Task 2.1 (Agent A): how the land changes one hit. Stub: neutral until implemented.
import type { TerrainCombatMods, Tile, UnitRole } from '../../types.ts';
import { RANGED_ROLES } from './terrainCombatConfig.ts';

export const NEUTRAL_TERRAIN_MODS: Readonly<TerrainCombatMods> = Object.freeze({ attackMult: 1, damageTakenMult: 1, rangeBonus: 0 });

/** True for roles that attack from a distance. */
export function isRangedRole(role: UnitRole): boolean {
  return RANGED_ROLES.has(role);
}

/** The terrain modifiers for one attack. `chokeScore` is the defender tile's `chokepointScore`. */
export function terrainCombatMods(
  _attackerRole: UnitRole,
  _attackerTile: Tile,
  _defenderTile: Tile,
  _defenderHolding: boolean,
  _chokeScore: number
): TerrainCombatMods {
  return { ...NEUTRAL_TERRAIN_MODS };
}
