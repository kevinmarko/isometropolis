/**
 * Balance numbers for the war economy (docs/superpowers/plans/2026-12-20-war-economy-terrain-combat-battle-fx.md,
 * Phase 1). Every tunable lives here so the systems that use them stay free of magic numbers.
 */
import type { UnitRole } from '../../types.ts';

/**
 * Workers each living combat unit draws from its civ's workforce. Roles not listed draw nothing. A unit stands for
 * a squad, and every civ starts with about 17 of them, so these stay small: with the free garrison below, a new
 * city keeps about 96% of its jobs filled, and doubling the army costs roughly another 10%.
 */
export const CONSCRIPT_WEIGHT: Partial<Record<UnitRole, number>> = {
  soldier: 1,
  archer: 1,
  ranger: 1,
  mage: 1,
  sapper: 1,
  cavalry: 1.5,
  paladin: 1.5,
  siege: 2,
  warship: 2.5,
  airship: 2.5,
};
/** A city keeps this share of its active workforce under arms for free; only the draw beyond it leaves jobs. */
export const CONSCRIPT_FREE_SHARE = 0.05;
/** Lowest share of normal job-filling conscription can leave. */
export const MIN_OUTPUT_MULT = 0.5;

/** War weariness, 0..100. */
export const WEARINESS_MAX = 100;
export const WEARINESS_WAR_PER_TICK = 0.6;
export const WEARINESS_PER_LOSS = 1.5;
export const WEARINESS_PEACE_DECAY_PER_TICK = 1.2;
/** Decay multiplier while the civ owns a War Memorial. */
export const WEARINESS_MEMORIAL_DECAY_MULT = 2;
/** Happiness points lost per point of weariness (100 weariness = -20). */
export const WEARINESS_HAPPINESS_PER_POINT = 0.2;
/** At or above this weariness, peace offers come twice as often. */
export const WEARINESS_PEACE_PRESSURE_AT = 60;
export const WEARINESS_PEACE_OFFER_MULT = 2;

/** Armory supply: a military building counts as supplied when a working supplier is this close. */
export const ARMORY_SUPPLY_RADIUS = 12;
/** attackMult = ARMORY_ATTACK_BASE + (1 - ARMORY_ATTACK_BASE) * supply. */
export const ARMORY_ATTACK_BASE = 0.7;

/** Chance a combat hit on a building (not a wall or gate) sets it on fire. */
export const SIEGE_FIRE_CHANCE: Partial<Record<UnitRole, number>> = {
  siege: 0.25,
  mage: 0.15,
  dragon: 0.4,
};
export const SIEGE_FIRE_CHANCE_DEFAULT = 0.03;
/** Roles whose fires start at severity 2; everything else starts at 1. */
export const SIEGE_FIRE_SEVERE_ROLES: readonly UnitRole[] = ['siege', 'dragon'];

/** War repairs per macro tick, as a share of maxHp. */
export const REPAIR_NEAR_DEPOT_FRAC = 0.04;
export const REPAIR_FAR_FRAC = 0.01;
export const REPAIR_DEPOT_RADIUS = 14;
/** No repairs while a hostile combat unit is this close. */
export const REPAIR_ENEMY_RADIUS = 6;

/** War Memorial building. */
export const WAR_MEMORIAL_COST_GOLD = 180;
export const WAR_MEMORIAL_HAPPINESS = 6;
export const WAR_MEMORIAL_RADIUS = 10;

/** Three or more siege fires in one tick make one combined headline. */
export const SIEGE_FIRE_HEADLINE_MIN = 3;
