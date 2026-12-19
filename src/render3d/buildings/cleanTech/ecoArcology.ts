/**
 * Eco-arcology look (docs/plans/2026-12-19-clean-tech-megaprojects.md). Owned by agent A4.
 * Wave 0 stub reuses the apartment look.
 */
import type { Lot } from '../kit.ts';
import { MODULAR_BUILDERS } from '../modular.ts';

export function buildEcoArcology(lot: Lot): void {
  MODULAR_BUILDERS.apartment(lot);
}
