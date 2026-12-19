/**
 * Clean-tech placement rules (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A1.
 * Wave 0 stub: accepts everything the engine's own footprint checks already accept.
 */
import type { StructureType, WorldContext } from '../../types.ts';

export type PlaceCheck = { ok: true } | { ok: false; reason: string };

/** Extra placement rules for the clean-tech structures (offshore wind, heliostat tower, battery park). */
export function canPlaceCleanTech(_ctx: WorldContext, _type: StructureType, _x: number, _y: number): PlaceCheck {
  return { ok: true };
}
