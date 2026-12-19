/**
 * Grid battery storage (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A1.
 * Wave 0 stub: no capacity, nothing stored.
 */
import type { Civilization, WorldContext } from '../../types.ts';

/** Total MWh the civ's finished battery parks can hold. */
export function storageCapacityMwh(_ctx: WorldContext, _civ: Civilization): number {
  return 0;
}

/**
 * One macro tick of storage: charge from surplus (`supplyMw - demandMw > 0`) or discharge into a deficit.
 * Returns the extra MW delivered to the grid and the new stored energy (also written to `civ.gridStorageMwh`).
 */
export function stepGridStorage(
  _ctx: WorldContext,
  _civ: Civilization,
  _supplyMw: number,
  _demandMw: number
): { servedMw: number; storedMwh: number } {
  return { servedMw: 0, storedMwh: 0 };
}
