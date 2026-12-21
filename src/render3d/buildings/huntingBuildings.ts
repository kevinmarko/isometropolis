/**
 * 3D builders for the Hunting Lodge (docs/superpowers/plans/2026-12-21-resource-deposits-phase3-fish-game.md).
 *
 * `hunting_lodge` (1x1, Age I): for now it borrows the Lumber Mill's look, so the structure is drawn and pickable the
 * moment it can be placed. A later task gives it its own timber cabin, antlers and drying rack and replaces this
 * stand-in; nothing else needs to change when it does.
 */
import type { Lot } from './kit.ts';
import { INDUSTRIAL_BUILDERS } from './industrial.ts';

export type HuntingStructureType = 'hunting_lodge';

export const HUNTING_BUILDERS: Record<HuntingStructureType, (lot: Lot) => void> = {
  hunting_lodge: INDUSTRIAL_BUILDERS.lumber_camp,
};
