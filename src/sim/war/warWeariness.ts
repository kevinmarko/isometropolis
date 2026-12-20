import type { Civilization, WorldContext } from '../../types.ts';
import {
  WEARINESS_HAPPINESS_PER_POINT,
  WEARINESS_MAX,
  WEARINESS_MEMORIAL_DECAY_MULT,
  WEARINESS_PEACE_DECAY_PER_TICK,
  WEARINESS_PER_LOSS,
  WEARINESS_WAR_PER_TICK,
} from './warEconomyConfig.ts';

/** Next weariness value (0..100) after one macro tick. */
export function stepWeariness(prev: number, atWar: boolean, lossesThisTick: number, hasMemorial: boolean): number {
  const base = Number.isFinite(prev) ? prev : 0;
  const losses = Number.isFinite(lossesThisTick) ? Math.max(0, lossesThisTick) : 0;
  const next = atWar
    ? base + WEARINESS_WAR_PER_TICK + WEARINESS_PER_LOSS * losses
    : base - WEARINESS_PEACE_DECAY_PER_TICK * (hasMemorial ? WEARINESS_MEMORIAL_DECAY_MULT : 1);
  return Math.max(0, Math.min(WEARINESS_MAX, next));
}

/** Happiness points lost to weariness: round(weariness * 0.2), so 0..20. */
export function wearinessHappinessPenalty(weariness: number): number {
  if (!Number.isFinite(weariness) || weariness <= 0) return 0;
  return Math.round(Math.min(WEARINESS_MAX, weariness) * WEARINESS_HAPPINESS_PER_POINT);
}

/** True when `civ` is at war with at least one living civ. */
export function isCivAtWar(ctx: WorldContext, civ: Civilization): boolean {
  for (const key of Object.keys(civ.relations)) {
    const id = Number(key);
    if (civ.relations[id] !== 'war') continue;
    const other = ctx.getCiv(id);
    if (other && other.isAlive) return true;
  }
  return false;
}
