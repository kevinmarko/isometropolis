import type { UnitAgent } from '../../types.ts';
import { CONSCRIPT_FREE_SHARE, CONSCRIPT_WEIGHT, MIN_OUTPUT_MULT } from './warEconomyConfig.ts';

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

/**
 * Workers actually taken from jobs: the draw beyond the free garrison (CONSCRIPT_FREE_SHARE of the active
 * workforce). Never negative; an empty or invalid workforce has no free garrison.
 */
export function conscriptsTaken(activeWorkforce: number, draw: number): number {
  const safeDraw = Number.isFinite(draw) ? Math.max(0, draw) : draw > 0 ? Infinity : 0;
  const free = Number.isFinite(activeWorkforce) && activeWorkforce > 0 ? activeWorkforce * CONSCRIPT_FREE_SHARE : 0;
  return Math.max(0, safeDraw - free);
}

/** Share of normal job-filling left after the army's draw (beyond the free garrison) leaves `activeWorkforce`: 0.5..1. */
export function conscriptionOutputMult(activeWorkforce: number, draw: number): number {
  const safeDraw = conscriptsTaken(activeWorkforce, draw);
  if (!Number.isFinite(activeWorkforce) || activeWorkforce <= 0) {
    return safeDraw > 0 ? MIN_OUTPUT_MULT : 1;
  }
  if (safeDraw === Infinity) return MIN_OUTPUT_MULT;
  return Math.min(1, Math.max(MIN_OUTPUT_MULT, 1 - safeDraw / activeWorkforce));
}
