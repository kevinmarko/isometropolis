// [feat-terrain-combat] Balance numbers for terrain combat (Phase 2 of the war plan). Every rule applies to AI civs too.
import type { UnitRole } from '../../types.ts';

/** Roles that shoot from a distance: they get high-ground range, and forest cover blunts their hits. */
export const RANGED_ROLES: ReadonlySet<UnitRole> = new Set<UnitRole>(['archer', 'ranger', 'mage', 'siege', 'warship', 'airship']);

/** High ground counts at most this many levels of elevation difference. */
export const HIGH_GROUND_MAX_DIFF = 2;
/** Attack bonus per level of high ground (×(1 + 0.15·diff)). */
export const HIGH_GROUND_ATTACK_PER_LEVEL = 0.15;
/** Attack multiplier when attacking uphill. */
export const UPHILL_ATTACK_MULT = 0.85;

/** Damage a defender in forest takes from ranged roles. */
export const FOREST_COVER_DAMAGE_MULT = 0.75;
/** Damage a defender on a bridge takes. */
export const BRIDGE_EXPOSED_DAMAGE_MULT = 1.25;
/** Damage a holding defender on a chokepoint takes. */
export const CHOKEPOINT_HOLD_DAMAGE_MULT = 0.8;
/** A tile at or above this chokepoint score counts as a chokepoint. */
export const CHOKEPOINT_MIN_SCORE = 0.6;

/** Movement speed multipliers. */
export const FOREST_SPEED_MULT: Partial<Record<UnitRole, number>> = { cavalry: 0.6, paladin: 0.6, siege: 0.5 };
export const UPHILL_STEP_SPEED_MULT = 0.85;
export const SIEGE_ROAD_SPEED_MULT = 1.15;

/** AI defensive positioning. */
export const AI_DEFENSE_RADIUS = 4;
export const AI_DEFENSE_WEIGHT_ELEVATION = 0.5;
export const AI_DEFENSE_WEIGHT_CHOKE = 0.3;
export const AI_DEFENSE_WEIGHT_FOREST_RANGED = 0.2;
/** AI cavalry avoids forest when a path at most this much longer exists. */
export const AI_CAVALRY_DETOUR_MAX = 1.3;
