/**
 * Real-world building looks (homes, offices, commerce, civic and more*.ts). The pick depends only on the tile's
 * dice, its footprint, style era and district, so the renderer and the inspector always agree. Salts 471-479.
 */
import type { DistrictArchTheme, StructureType } from '../../../types.ts';
import type { VisualDistrict } from '../districtStyle.ts';
import { CIVIC_DESIGNS } from './civicLandmarks.ts';
import { COMMERCE_DESIGNS } from './commerce.ts';
import { HOME_DESIGNS } from './homes.ts';
import { MORE_DESIGNS } from './moreDesigns.ts';
import { OFFICE_DESIGNS } from './offices.ts';
import type { RealWorldDesign } from './types.ts';

export type { RealWorldDesign } from './types.ts';

export const REAL_WORLD_DESIGNS: readonly RealWorldDesign[] = [
  ...HOME_DESIGNS,
  ...OFFICE_DESIGNS,
  ...COMMERCE_DESIGNS,
  ...CIVIC_DESIGNS,
  ...MORE_DESIGNS,
];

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
  theme: DistrictArchTheme
): RealWorldDesign | null {
  // a painted district theme is the player's choice, and the old town and working port keep their own character
  if (theme !== 'auto_era' || district === 'oldtown' || district === 'port') return null;
  const all = BY_TYPE.get(st);
  if (!all || r(471) >= REAL_WORLD_SHARE) return null;
  const fits = all.filter((d) => era >= d.minEra && era <= (d.maxEra ?? 5) && area >= (d.minArea ?? 1) && area <= (d.maxArea ?? Infinity));
  return fits.length ? fits[Math.floor(r(472) * fits.length)] : null;
}
