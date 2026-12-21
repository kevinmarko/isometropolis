/**
 * [feat-resource-deposits-fish-game] Food that boats and hunters bring home: the rolling rates the Food chip's tooltip
 * reads, the per-tick fish-and-game step, and the one villager a full roster gives up for a fishing boat or a hunter.
 *
 * The rates are transient civ fields (`fishLandedFood`, `fishingRate`, `gameTakenFood`, `huntingRate`, `roomMadeTick`):
 * the save drops them, so a loaded game shows 0 until something lands again.
 */
import type { Civilization, WorldContext } from '../types.ts';
import { stepShoalRegrowth } from './fishing.ts';

/** At most one villager is retired to make room this often (ticks), per civ. */
export const ROOM_MADE_EVERY_TICKS = 30;

/** Adds food a boat (`'fish'`) or a hunter (`'game'`) just landed to this tick's tally. */
export function noteFoodLanded(civ: Civilization, kind: 'fish' | 'game', food: number): void {
  if (!(food > 0)) return;
  if (kind === 'fish') civ.fishLandedFood = (civ.fishLandedFood ?? 0) + food;
  else civ.gameTakenFood = (civ.gameTakenFood ?? 0) + food;
}

function fold(rate: number | undefined, landed: number | undefined): number {
  const r = (Number.isFinite(rate) ? (rate as number) : 0) * 0.9 + (Number.isFinite(landed) ? (landed as number) : 0) * 0.1;
  return r < 1e-4 ? 0 : r;
}

/** Folds this tick's landed food into the smoothed per-tick rates and clears the tallies. */
export function foldFoodRates(civ: Civilization): void {
  civ.fishingRate = fold(civ.fishingRate, civ.fishLandedFood);
  civ.fishLandedFood = 0;
  civ.huntingRate = fold(civ.huntingRate, civ.gameTakenFood);
  civ.gameTakenFood = 0;
}

/** Once per macro tick: shoals regrow, and the player's fishing and hunting rates are folded. */
export function stepFishAndGameTick(ctx: WorldContext): void {
  stepShoalRegrowth(ctx);
  const civ = ctx.civs.find((c) => c.id === ctx.chosenCivId);
  if (civ) foldFoodRates(civ);
}

/**
 * Frees one place on a full roster for a specialist (a fishing boat or a hunter) by retiring one idle villager of the
 * player's civ: no carry, no order (the `roomForResponder` pattern in incidents.ts). Player only, and at most once per
 * ROOM_MADE_EVERY_TICKS ticks. The caller asks only when the roster is exactly full and it will spawn the specialist
 * in the freed place this pass, so the civ never goes over its cap. True when a villager was retired.
 */
export function makeRoomForSpecialist(ctx: WorldContext, civ: Civilization): boolean {
  if (civ.id !== ctx.chosenCivId) return false;
  const last = civ.roomMadeTick;
  if (
    last !== undefined &&
    Number.isFinite(last) &&
    ctx.totalTicks >= last &&
    ctx.totalTicks - last < ROOM_MADE_EVERY_TICKS
  ) {
    return false;
  }
  for (let i = ctx.units.length - 1; i >= 0; i--) {
    const u = ctx.units[i];
    if (u.role !== 'villager' || u.civId !== civ.id || u.hp <= 0) continue;
    if (u.orderTargetId !== undefined || u.orderType !== undefined || u.carryAmount > 0) continue;
    ctx.units.splice(i, 1);
    civ.roomMadeTick = ctx.totalTicks;
    return true;
  }
  return false;
}
