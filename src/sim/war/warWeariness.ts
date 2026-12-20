import type { Civilization, WorldContext } from '../../types.ts';

/** Next weariness value (0..100) after one macro tick. */
export function stepWeariness(_prev: number, _atWar: boolean, _lossesThisTick: number, _hasMemorial: boolean): number {
  throw new Error('not implemented');
}

/** Happiness points lost to weariness: round(weariness * 0.2), so 0..20. */
export function wearinessHappinessPenalty(_weariness: number): number {
  throw new Error('not implemented');
}

/** True when `civ` is at war with at least one living civ. */
export function isCivAtWar(_ctx: WorldContext, _civ: Civilization): boolean {
  throw new Error('not implemented');
}
