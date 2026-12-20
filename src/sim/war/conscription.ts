import type { UnitAgent } from '../../types.ts';
import { CONSCRIPT_WEIGHT, MIN_OUTPUT_MULT } from './warEconomyConfig.ts';

/** Workers drawn from civ `civId` by its living, non-raider combat units (weights in warEconomyConfig.ts). */
export function conscriptDraw(units: readonly UnitAgent[], civId: number): number {
  let draw = 0;
  for (let i = 0; i < units.length; i++) {
    const unit = units[i];
    if (unit.civId !== civId || unit.isRaider || !(unit.hp > 0)) continue;
    const weight = CONSCRIPT_WEIGHT[unit.role];
    if (weight) draw += weight;
  }
  return draw;
}

/** Share of normal job-filling left after `draw` workers are taken from `activeWorkforce`: 0.5..1. */
export function conscriptionOutputMult(activeWorkforce: number, draw: number): number {
  const safeDraw = Number.isFinite(draw) ? Math.max(0, draw) : draw > 0 ? Infinity : 0;
  if (!Number.isFinite(activeWorkforce) || activeWorkforce <= 0) {
    return safeDraw > 0 ? MIN_OUTPUT_MULT : 1;
  }
  if (safeDraw === Infinity) return MIN_OUTPUT_MULT;
  return Math.min(1, Math.max(MIN_OUTPUT_MULT, 1 - safeDraw / activeWorkforce));
}
