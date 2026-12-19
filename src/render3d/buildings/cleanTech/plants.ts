/**
 * Offshore wind, heliostat tower and battery park looks (docs/plans/2026-12-19-clean-tech-megaprojects.md).
 * Owned by agent A2. Wave 0 stubs reuse the solar farm look so the structures draw something until A2 lands.
 */
import type { Lot } from '../kit.ts';
import { UTILITY_PLANT_BUILDERS } from '../utilityPlants.ts';

export function buildOffshoreWind(lot: Lot): void {
  UTILITY_PLANT_BUILDERS.solar_farm(lot);
}

export function buildHeliostatTower(lot: Lot): void {
  UTILITY_PLANT_BUILDERS.solar_farm(lot);
}

export function buildBatteryPark(lot: Lot): void {
  UTILITY_PLANT_BUILDERS.solar_farm(lot);
}
