import type { UnitAgent } from '../../types.ts';

/** Workers drawn from civ `civId` by its living, non-raider combat units (weights in warEconomyConfig.ts). */
export function conscriptDraw(_units: readonly UnitAgent[], _civId: number): number {
  throw new Error('not implemented');
}

/** Share of normal job-filling left after `draw` workers are taken from `activeWorkforce`: 0.5..1. */
export function conscriptionOutputMult(_activeWorkforce: number, _draw: number): number {
  throw new Error('not implemented');
}
