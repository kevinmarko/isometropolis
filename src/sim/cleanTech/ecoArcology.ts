/**
 * Eco-arcology yields and upkeep (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A4.
 * Wave 0 stub: yields nothing.
 */
import type { Tile, WorldContext } from '../../types.ts';

export interface EcoArcologyYield {
  housing: number;
  jobs: number;
  foodUnits: number;
  powerMw: number;
}

export function ecoArcologyYield(_ctx: WorldContext, _t: Tile): EcoArcologyYield {
  return { housing: 0, jobs: 0, foodUnits: 0, powerMw: 0 };
}

/** Macro-tick upkeep: clean-air bonus and bookkeeping for finished arcologies (scan only their tiles). */
export function tickEcoArcologies(_ctx: WorldContext): void {}
