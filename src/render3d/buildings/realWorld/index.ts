/**
 * Real-world building looks (homes, offices, commerce, civic and more*.ts). The pick depends only on the tile's
 * dice, its footprint, style era and district, so the renderer and the inspector always agree. Salts 471-479.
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
import { stratifiedIndex } from '../spatialVariety.ts';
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

/** Share of eligible lots that take a real-world look; the rest keep the earlier designs. */
export const REAL_WORLD_SHARE = 0.35;

const BY_TYPE = new Map<StructureType, RealWorldDesign[]>();
for (const d of REAL_WORLD_DESIGNS) BY_TYPE.set(d.structure, [...(BY_TYPE.get(d.structure) ?? []), d]);

export function hasRealWorldDesigns(st: StructureType): boolean {
  return BY_TYPE.has(st);
}

export function selectRealWorldDesign(
  st: StructureType,
  r: (salt: number) => number,
  area: number,
  era: number,
  district: VisualDistrict,
  theme: DistrictArchTheme,
  tx?: number,
  ty?: number
): RealWorldDesign | null {
  // a painted district theme is the player's choice, and the old town and working port keep their own character
  if (theme !== 'auto_era' || district === 'oldtown' || district === 'port') return null;
  const all = BY_TYPE.get(st);
  if (!all) return null;
  const fits = all.filter((d) => era >= d.minEra && era <= (d.maxEra ?? 5) && area >= (d.minArea ?? 1) && area <= (d.maxArea ?? Infinity));
  if (!fits.length) return null;
  // Thin pools (1-2 eligible designs in an era) use a lighter share so one icon never monopolizes a whole street
  const share = Math.min(REAL_WORLD_SHARE, fits.length * 0.14);
  if (r(471) >= share) return null;
  if (tx !== undefined && ty !== undefined) {
    const salt = 472 + st.length * 17 + st.charCodeAt(0) * 5;
    return fits[stratifiedIndex(tx, ty, fits.length, salt)];
  }
  return fits[Math.floor(r(472) * fits.length)];
}
