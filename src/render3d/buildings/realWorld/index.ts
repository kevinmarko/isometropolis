/**
 * Real-world building looks (homes, offices, commerce, civic and more*.ts). Which fit a lot depends on its
 * footprint, style era and district; `../cityMix.ts` draws one beside the other catalogs.
 */
import type { DistrictArchTheme, StructureType } from '../../../types.ts';
import type { VisualDistrict } from '../districtStyle.ts';
import { CIVIC_DESIGNS } from './civicLandmarks.ts';
import { COMMERCE_DESIGNS } from './commerce.ts';
import { COMMERCIAL_INDUSTRIAL_REAL_WORLD } from './commercialIndustrial.ts';
import { HOME_DESIGNS } from './homes.ts';
import { MORE_DESIGNS } from './moreDesigns.ts';
import { MORE_HOME_DESIGNS } from './moreHomes.ts';
import { OFFICE_DESIGNS } from './offices.ts';
import { GLOBAL_HOME_DESIGNS } from './globalHomes.ts';
import { GLOBAL_COMMERCE_DESIGNS } from './globalCommerce.ts';
import { GLOBAL_CIVIC_DESIGNS } from './globalCivic.ts';
import { keepColours } from '../kit.ts';
import { registerRealWorldDesigns } from '../catalogRegistry.ts';
import type { RealWorldDesign } from './types.ts';

export type { RealWorldDesign } from './types.ts';

export const REAL_WORLD_DESIGNS: readonly RealWorldDesign[] = [
  ...HOME_DESIGNS,
  ...MORE_HOME_DESIGNS,
  ...OFFICE_DESIGNS,
  ...COMMERCE_DESIGNS,
  ...CIVIC_DESIGNS,
  ...MORE_DESIGNS,
  ...COMMERCIAL_INDUSTRIAL_REAL_WORLD,
  // 700-design catalog wave: 105 more real-world looks
  ...GLOBAL_HOME_DESIGNS,
  ...GLOBAL_COMMERCE_DESIGNS,
  ...GLOBAL_CIVIC_DESIGNS,
].map((d) => ({ ...d, build: keepColours(d.build) }));

const BY_TYPE = new Map<StructureType, RealWorldDesign[]>();
for (const d of REAL_WORLD_DESIGNS) BY_TYPE.set(d.structure, [...(BY_TYPE.get(d.structure) ?? []), d]);
registerRealWorldDesigns('catalog-realworld', REAL_WORLD_DESIGNS);

/** The real-world looks that fit a lot (`cityMix.ts` draws one). */
export function fittingRealWorld(st: StructureType, area: number, era: number, district: VisualDistrict, theme: DistrictArchTheme): RealWorldDesign[] {
  // a painted district theme is the player's choice, and the old town and working port keep their own character
  if (theme !== 'auto_era' || district === 'oldtown' || district === 'port') return [];
  return (BY_TYPE.get(st) ?? []).filter((d) => era >= d.minEra && era <= (d.maxEra ?? 5) && area >= (d.minArea ?? 1) && area <= (d.maxArea ?? Infinity));
}
