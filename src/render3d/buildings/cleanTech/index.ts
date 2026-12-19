/** Lead-owned: routes the clean-tech structure types to their builders (each builder lives in its agent's file). */
import type { Lot } from '../kit.ts';
import { buildBatteryPark, buildHeliostatTower, buildOffshoreWind } from './plants.ts';
import { buildEcoArcology } from './ecoArcology.ts';
import { buildCraftMarket, buildGalleryLoft, buildLoftApartments } from './reuse.ts';

export type CleanTechStructureType =
  | 'offshore_wind'
  | 'heliostat_tower'
  | 'battery_park'
  | 'eco_arcology'
  | 'loft_apartments'
  | 'gallery_loft'
  | 'craft_market';

export const CLEAN_TECH_BUILDERS: Record<CleanTechStructureType, (lot: Lot) => void> = {
  offshore_wind: buildOffshoreWind,
  heliostat_tower: buildHeliostatTower,
  battery_park: buildBatteryPark,
  eco_arcology: buildEcoArcology,
  loft_apartments: buildLoftApartments,
  gallery_loft: buildGalleryLoft,
  craft_market: buildCraftMarket,
};
