/**
 * Shared helpers for the utilities overhaul (docs/features/utilities-overhaul.md). Owned by the lead; the
 * power / water / waste workstreams import from here but add their own logic in their own modules.
 */
import type { StructureType, Tile } from '../../types.ts';

export const POWER_SOURCE_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  'power_plant',
  'gas_plant',
  'wind_turbine',
  'solar_farm',
  'offshore_wind',
  'heliostat_tower',
  'eco_arcology',
  'nuclear_plant',
  'fusion_reactor',
  'incinerator',
  'plasma_gasifier',
  'flood_dam',
  'hydro_dam',
]);

export const WATER_SOURCE_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  'water_well',
  'water_pump',
  'water_tower',
  'water_treatment',
  'desalination_plant',
]);

export const SEWAGE_TYPES: ReadonlySet<StructureType> = new Set<StructureType>(['sewage_outfall', 'sewage_plant']);

export const WASTE_TYPES: ReadonlySet<StructureType> = new Set<StructureType>([
  'landfill',
  'incinerator',
  'recycling_center',
  'compost_yard',
  'plasma_gasifier',
]);

/** Every structure added by the overhaul (not the reworked power_plant / aqueduct / recycling_center). */
export const NEW_UTILITY_TYPES: ReadonlyArray<StructureType> = [
  'gas_plant',
  'wind_turbine',
  'solar_farm',
  'nuclear_plant',
  'water_well',
  'water_pump',
  'water_tower',
  'water_treatment',
  'sewage_outfall',
  'sewage_plant',
  'landfill',
  'incinerator',
  'compost_yard',
  'plasma_gasifier',
];

export function isPowerSourceType(st: StructureType): boolean {
  return POWER_SOURCE_TYPES.has(st);
}

/** Structures that must be built touching water (a lake, river, sea or canal). */
export function needsWaterIntake(st: StructureType): boolean {
  return (
    st === 'water_pump' ||
    st === 'water_treatment' ||
    st === 'sewage_outfall' ||
    st === 'desalination_plant'
  );
}

/** Water a pump can draw from or an outfall can drain into: open water (bridged or not) or a canal. */
export function isIntakeWater(t: Tile | undefined | null): boolean {
  if (!t || t.terrain === 'lava') return false;
  if (
    t.structure === 'canal' ||
    t.structure === 'canal_footbridge' ||
    t.structure === 'drawbridge' ||
    (t.structure === 'rail_bridge' && Boolean(t.underCanal))
  ) {
    return true;
  }
  return t.elevation === 0 && (t.terrain === 'water' || t.terrain === 'deep_water');
}

/** First intake-water tile orthogonally next to the w x h footprint at (ox, oy), or null. */
export function findIntakeWater(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  ox: number,
  oy: number,
  w: number,
  h: number
): Tile | null {
  for (let dy = -1; dy <= h; dy++) {
    for (let dx = -1; dx <= w; dx++) {
      const inX = dx >= 0 && dx < w;
      const inY = dy >= 0 && dy < h;
      if (inX === inY) continue; // skip the footprint itself and the diagonal corners
      const t = tiles[oy + dy]?.[ox + dx];
      if (isIntakeWater(t)) return t!;
    }
  }
  return null;
}

export function touchesIntakeWater(
  tiles: ReadonlyArray<ReadonlyArray<Tile>>,
  ox: number,
  oy: number,
  w: number,
  h: number
): boolean {
  return findIntakeWater(tiles, ox, oy, w, h) !== null;
}

export function isWaterSourceType(st: StructureType): boolean {
  return WATER_SOURCE_TYPES.has(st);
}

/** Collection points for trash (recycling coverage map): recycling centres, landfills, incinerators. */
export function isWasteSiteType(st: StructureType): boolean {
  return WASTE_TYPES.has(st);
}

/** Any building the utilities overhaul tracks per civ (power, water, sewage, waste). */
export function isUtilitySiteType(st: StructureType): boolean {
  return POWER_SOURCE_TYPES.has(st) || WATER_SOURCE_TYPES.has(st) || SEWAGE_TYPES.has(st) || WASTE_TYPES.has(st);
}
