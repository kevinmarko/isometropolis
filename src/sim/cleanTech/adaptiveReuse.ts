/**
 * Adaptive reuse of old warehouses (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A5.
 * Converted lots keep their footprint and remember the old structure in `Tile.adaptedFrom` (saved, key 'ar').
 * Wave 0 stub: nothing converts.
 */
import type { StructureType, Tile, WorldContext } from '../../types.ts';

/** Which reuse building this lot would become (loft_apartments, gallery_loft or craft_market), or null if ineligible. */
export function reuseTargetFor(_ctx: WorldContext, _t: Tile): StructureType | null {
  return null;
}

/** Converts the lot in place. Returns false when the lot is not eligible. */
export function convertToReuse(_ctx: WorldContext, _t: Tile, _target: StructureType): boolean {
  return false;
}

/** Macro-tick auto-conversion (a small slice of the map per tick). */
export function tickAdaptiveReuse(_ctx: WorldContext): void {}
