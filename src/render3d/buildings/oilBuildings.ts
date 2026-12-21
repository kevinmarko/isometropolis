/**
 * 3D builders for the oil structures (docs/superpowers/plans/2026-12-21-resource-deposits-phase2-oil.md).
 * `oil_derrick` borrows the mine's look for now (a stand-in); a later task gives it a real derrick and adds the
 * refinery. Vertex colours only, kit helpers, no randomness beyond `lot.r`.
 */
import { INDUSTRIAL_BUILDERS } from './industrial.ts';
import type { Lot } from './kit.ts';

export type OilStructureType = 'oil_derrick';

export const OIL_BUILDERS: Record<OilStructureType, (lot: Lot) => void> = {
  oil_derrick: INDUSTRIAL_BUILDERS.mine,
};
