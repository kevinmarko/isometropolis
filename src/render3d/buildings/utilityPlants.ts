/**
 * 3D models for the utilities overhaul (docs/features/utilities-overhaul.md, workstream D).
 *
 * SCAFFOLD: every new type points at an existing design so the registry's coverage check passes and the
 * buildings render. Workstream D replaces these with dedicated models (nuclear domes + cooling towers,
 * a water tower on legs, a landfill mound that grows with `landfillFill`, ...).
 */
import type { Lot } from './kit.ts';
import { buildCoalStation, buildGasPeaker, buildSolarFarm, buildWindFarm } from './powerVariants.ts';
import { buildPumpingStation } from './utilityVariants.ts';
import { buildScrapYard } from './logisticsVariants.ts';

export type UtilityPlantStructureType =
  | 'gas_plant'
  | 'wind_turbine'
  | 'solar_farm'
  | 'nuclear_plant'
  | 'water_well'
  | 'water_pump'
  | 'water_tower'
  | 'water_treatment'
  | 'sewage_outfall'
  | 'sewage_plant'
  | 'landfill'
  | 'incinerator';

export const UTILITY_PLANT_BUILDERS: Record<UtilityPlantStructureType, (lot: Lot) => void> = {
  gas_plant: buildGasPeaker,
  wind_turbine: buildWindFarm,
  solar_farm: buildSolarFarm,
  nuclear_plant: buildCoalStation,
  water_well: buildPumpingStation,
  water_pump: buildPumpingStation,
  water_tower: buildPumpingStation,
  water_treatment: buildPumpingStation,
  sewage_outfall: buildPumpingStation,
  sewage_plant: buildPumpingStation,
  landfill: buildScrapYard,
  incinerator: buildCoalStation,
};
