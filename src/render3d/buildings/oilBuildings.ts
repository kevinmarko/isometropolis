/**
 * 3D builders for the oil structures (docs/superpowers/plans/2026-12-21-resource-deposits-phase2-oil.md).
 * `oil_derrick` borrows the mine's look and `refinery` the factory's for now (stand-ins); a later task gives them real looks. Vertex colours only, kit helpers, no randomness beyond `lot.r`.
 */
import { INDUSTRIAL_BUILDERS } from './industrial.ts';
import type { Lot } from './kit.ts';

export type OilStructureType = 'oil_derrick' | 'refinery';

export const OIL_BUILDERS: Record<OilStructureType, (lot: Lot) => void> = {
  oil_derrick: INDUSTRIAL_BUILDERS.mine,
  refinery: INDUSTRIAL_BUILDERS.factory,
};
