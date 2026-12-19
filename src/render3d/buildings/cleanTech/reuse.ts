/**
 * Adaptive-reuse looks: lofts, warehouse gallery, craft market (docs/plans/2026-12-19-clean-tech-megaprojects.md).
 * Owned by agent A5. Wave 0 stubs reuse the warehouse look.
 */
import type { Lot } from '../kit.ts';
import { INDUSTRIAL_BUILDERS } from '../industrial.ts';

export function buildLoftApartments(lot: Lot): void {
  INDUSTRIAL_BUILDERS.warehouse(lot);
}

export function buildGalleryLoft(lot: Lot): void {
  INDUSTRIAL_BUILDERS.warehouse(lot);
}

export function buildCraftMarket(lot: Lot): void {
  INDUSTRIAL_BUILDERS.warehouse(lot);
}
