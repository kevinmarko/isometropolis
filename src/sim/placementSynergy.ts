/**
 * Islanders-style Placement Synergy Preview: computes live local `+/-` score badges while hovering
 * build or zoning tools on the map so players see surrounding synergies and hazards before clicking.
 */
import type {
  PlacementSynergy,
  PlacementSynergyFactor,
  StructureType,
  ToolId,
  WorldContext,
} from '../types.ts';
import { getStructureZoneCategory, isHighwayTile } from './constants.ts';
import { isCrisisEnabled } from './crisisSettings.ts';
import { isRoadPassable } from './maritime.ts';
import { isCoastalLowlandTile, SEA_LEVEL_KING_TIDE_CM, seaLevelDesirabilityPenalty } from './seaLevel.ts';
import { getToolStructureType } from './smartTools.ts';

const SKIP_TOOLS = new Set<ToolId>([
  'inspect',
  'pan',
  'command_units',
  'smite_clear',
  'rally_banner',
  'zone_dezone',
  'paint_district',
  'erase_district',
  'civ_road',
  'civ_rail',
  'civ_el_rail',
  'civ_hsr',
  'civ_subway',
  'civ_highway',
  'civ_canal',
  'civ_aqueduct',
]);

const GREEN_STRUCTS = new Set<StructureType>([
  'park',
  'campsite',
  'naturist_camp',
  'botanical_dome',
  'botanical_conservatory',
  'orchard',
  'vineyard',
  'zoo',
  'mayors_statue',
  'mayors_manor',
  'campus_quad',
  'world_tree_sanctum',
]);

const POLLUTING_STRUCTS = new Set<StructureType>([
  'factory',
  'workshop',
  'coal_mine',
  'oil_derrick',
  'refinery',
  'power_plant',
  'gas_plant',
  'landfill',
  'crematorium',
  'steel_mill',
]);

const CIVIC_GOOD_STRUCTS = new Set<StructureType>([
  'school',
  'high_school',
  'university',
  'library',
  'hospital',
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'police_station',
  'police_hq',
  'fire_station',
  'fire_aviation_base',
  'aquatics_center',
  'public_bathhouse',
  'metro_station',
  'train_station',
]);

const MARITIME_STRUCTS = new Set<StructureType>([
  'offshore_wind',
  'dock',
  'ferry_terminal',
  'ferry_transit_hub',
  'cargo_seaport',
  'cruise_terminal',
  'sea_fort',
  'bridge',
  'rail_bridge',
  'drawbridge',
  'canal_footbridge',
  'seawall',
  'tidal_surge_barrier',
  'flood_dam',
  'desalination_plant',
  'fishery_cannery',
  'water_taxi_stop',
  'quay',
]);

function mapToolToPreviewStructure(tool: ToolId): StructureType | null {
  if (tool === 'zone_res') return 'house';
  if (tool === 'zone_com') return 'market';
  if (tool === 'zone_ind') return 'workshop';
  if (tool === 'zone_mixed') return 'shophouse';
  return getToolStructureType(tool);
}

export function evaluatePlacementSynergy(
  ctx: Pick<WorldContext, 'tiles' | 'seaLevelCm'> & { crisisSettings?: WorldContext['crisisSettings'] },
  tool: ToolId,
  tx: number,
  ty: number
): PlacementSynergy | null {
  if (SKIP_TOOLS.has(tool)) return null;
  const st = mapToolToPreviewStructure(tool);
  if (!st) return null;

  const tiles = ctx.tiles;
  const center = tiles[ty]?.[tx];
  if (!center) return null;
  if (
    (center.terrain === 'water' || center.terrain === 'deep_water' || center.terrain === 'lava') &&
    !MARITIME_STRUCTS.has(st)
  ) {
    return null;
  }

  const factors: PlacementSynergyFactor[] = [];
  const R = 5;
  const y0 = Math.max(0, ty - R);
  const y1 = Math.min(tiles.length - 1, ty + R);
  const x0 = Math.max(0, tx - R);
  const x1 = Math.min((tiles[0]?.length ?? 0) - 1, tx + R);

  let adjRoad = false;
  let nearPark = false;
  let nearWater = false;
  let nearCivic = false;
  let nearSmog = false;
  let nearEncampment = false;
  let nearFreight = false;
  let nearbyHomes = 0;
  let nearbyShops = 0;
  let nearbyDuplicate = false;
  let exposedCoastNeighbors = 0;

  const seaCm = ctx.seaLevelCm ?? 0;
  const disastersOn = isCrisisEnabled(ctx as WorldContext, 'disasters');
  const checkCoast = st === 'seawall' || st === 'flood_dam' || st === 'tidal_surge_barrier';

  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = x0; x <= x1; x++) {
      const n = row[x];
      if (!n) continue;
      const dist = Math.max(Math.abs(x - tx), Math.abs(y - ty));
      if (dist === 1 && isRoadPassable(n)) adjRoad = true;
      if (dist <= 3 && GREEN_STRUCTS.has(n.structure)) nearPark = true;
      if (dist <= 2 && (n.terrain === 'water' || n.terrain === 'deep_water' || n.structure === 'canal')) nearWater = true;
      if (dist <= 4 && CIVIC_GOOD_STRUCTS.has(n.structure)) nearCivic = true;
      if (dist <= 4 && POLLUTING_STRUCTS.has(n.structure)) nearSmog = true;
      if (dist <= 3 && n.hasEncampment) nearEncampment = true;
      if (
        dist <= 4 &&
        (isHighwayTile(n) ||
          n.structure === 'rail_track' ||
          n.structure === 'train_station' ||
          n.structure === 'freight_depot' ||
          n.structure === 'cargo_seaport')
      ) {
        nearFreight = true;
      }
      const zCat = getStructureZoneCategory(n.structure);
      if (dist > 0 && (zCat === 'residential' || zCat === 'mixed' || n.zone === 'residential' || n.zone === 'mixed')) {
        nearbyHomes++;
      }
      if (dist > 0 && (zCat === 'commercial' || zCat === 'mixed' || n.zone === 'commercial' || n.zone === 'mixed')) {
        nearbyShops++;
      }
      if (dist > 0 && dist <= 4 && n.structure === st && n.buildProgress >= 100) nearbyDuplicate = true;
      if (checkCoast && dist <= 4 && isCoastalLowlandTile(tiles, n)) exposedCoastNeighbors++;
    }
  }

  const zone = getStructureZoneCategory(st);
  if (zone === 'residential') {
    if (adjRoad) factors.push({ label: 'Road Access', delta: 6 });
    if (nearPark) factors.push({ label: 'Park & Beauty', delta: 6 });
    if (nearWater && (!disastersOn || seaCm < SEA_LEVEL_KING_TIDE_CM)) {
      factors.push({ label: 'Waterfront', delta: 4 });
    }
    if (nearCivic) factors.push({ label: 'Civic Services', delta: 4 });
    if (nearSmog) factors.push({ label: 'Industrial Smog', delta: -8 });
    if (nearEncampment) factors.push({ label: 'Encampment Nearby', delta: -6 });
    if (disastersOn) {
      const seaPen = seaLevelDesirabilityPenalty(tiles, center, seaCm);
      if (seaPen > 0) factors.push({ label: 'High Tide Risk', delta: -seaPen });
    }
  } else if (zone === 'commercial') {
    if (adjRoad) factors.push({ label: 'Street Frontage', delta: 6 });
    if (nearbyHomes > 0) factors.push({ label: 'Nearby Customers', delta: Math.min(8, nearbyHomes * 2) });
    if (nearCivic) factors.push({ label: 'Foot Traffic', delta: 5 });
    if (nearSmog) factors.push({ label: 'Heavy Smog', delta: -5 });
  } else if (zone === 'mixed') {
    if (adjRoad) factors.push({ label: 'Street Frontage', delta: 6 });
    if (nearbyHomes > 0) factors.push({ label: 'Nearby Customers', delta: Math.min(6, nearbyHomes * 2) });
    if (nearPark) factors.push({ label: 'Park & Beauty', delta: 4 });
    if (nearCivic) factors.push({ label: 'Civic & Foot Traffic', delta: 5 });
    if (nearSmog) factors.push({ label: 'Industrial Smog', delta: -7 });
    if (nearEncampment) factors.push({ label: 'Encampment Nearby', delta: -4 });
    if (disastersOn) {
      const seaPen = seaLevelDesirabilityPenalty(tiles, center, seaCm);
      if (seaPen > 0) factors.push({ label: 'High Tide Risk', delta: -seaPen });
    }
  } else if (zone === 'industrial') {
    if (nearFreight) factors.push({ label: 'Freight Link', delta: 6 });
    else if (adjRoad) factors.push({ label: 'Road Access', delta: 3 });
    if (nearbyHomes > 0) factors.push({ label: 'Smog on Homes', delta: -Math.min(8, nearbyHomes * 2) });
    if (nearbyShops > 0) factors.push({ label: 'Supply Outlets', delta: Math.min(4, nearbyShops) });
  } else if (
    st === 'hospital' ||
    st === 'neighborhood_clinic' ||
    st === 'medical_research_center' ||
    st === 'emergency_ops_center' ||
    st === 'fire_aviation_base' ||
    st === 'police_hq' ||
    st === 'school' ||
    st === 'high_school' ||
    st === 'university' ||
    st === 'fire_station' ||
    st === 'police_station' ||
    st === 'cemetery' ||
    st === 'crematorium' ||
    st === 'homeless_shelter'
  ) {
    if (nearbyHomes > 0) factors.push({ label: `Serves ${nearbyHomes} Homes`, delta: Math.min(12, nearbyHomes * 2) });
    if (adjRoad) factors.push({ label: 'Road Link', delta: 4 });
    if (nearbyDuplicate) factors.push({ label: 'Duplicate Overlap', delta: -6 });
  } else if (
    st === 'metro_station' ||
    st === 'train_station' ||
    st === 'grand_central' ||
    st === 'transit_hub' ||
    st === 'transit_depot' ||
    st === 'ferry_terminal' ||
    st === 'ferry_transit_hub'
  ) {
    if (nearbyHomes + nearbyShops > 0) {
      factors.push({ label: 'Ridership Reach', delta: Math.min(10, (nearbyHomes + nearbyShops) * 2) });
    }
    if (adjRoad) factors.push({ label: 'Road Transfer', delta: 4 });
    if ((st === 'ferry_terminal' || st === 'ferry_transit_hub') && nearWater) factors.push({ label: 'Harbor Berth', delta: 6 });
    if (nearbyDuplicate) factors.push({ label: 'Station Overlap', delta: -5 });
  } else if (
    st === 'library' ||
    st === 'museum' ||
    st === 'art_museum' ||
    st === 'natural_history_museum' ||
    st === 'stadium' ||
    st === 'arena' ||
    st === 'opera_house' ||
    st === 'convention_center' ||
    st === 'aquatics_center' ||
    st === 'cinema' ||
    st === 'botanical_conservatory' ||
    st === 'ski_resort' ||
    st === 'thermal_spa' ||
    st === 'hilltop_observatory'
  ) {
    if (nearbyHomes + nearbyShops > 0) {
      factors.push({ label: 'Civic Audience', delta: Math.min(10, (nearbyHomes + nearbyShops) * 2) });
    }
    if (adjRoad) factors.push({ label: 'Road Access', delta: 4 });
    if (nearbyDuplicate) factors.push({ label: 'Duplicate Venue', delta: -5 });
  } else if (GREEN_STRUCTS.has(st)) {
    if (nearbyHomes + nearbyShops > 0) {
      factors.push({ label: 'Neighborhood Lift', delta: Math.min(10, (nearbyHomes + nearbyShops) * 2) });
    }
    if (nearSmog) factors.push({ label: 'Smog Buffer', delta: 5 });
  } else if (st === 'wind_turbine') {
    if (center.elevation >= 2) factors.push({ label: 'Highland Wind', delta: 8 });
    else factors.push({ label: 'Low Wind Elevation', delta: -2 });
  } else if (st === 'offshore_wind') {
    if (center.terrain === 'water' || center.terrain === 'deep_water' || nearWater) {
      factors.push({ label: 'Offshore Breeze', delta: 8 });
    } else {
      factors.push({ label: 'Needs Open Water', delta: -5 });
    }
  } else if (st === 'solar_farm' || st === 'heliostat_tower') {
    if (center.elevation === 1) factors.push({ label: 'Open Sunlit Plain', delta: 6 });
  } else if (st === 'nuclear_plant') {
    if (nearWater) factors.push({ label: 'Reactor Cooling', delta: 6 });
    if (nearbyHomes > 0) factors.push({ label: 'Too Close to Homes', delta: -Math.min(10, nearbyHomes * 2) });
  } else if (st === 'seawall' || st === 'flood_dam') {
    if (exposedCoastNeighbors > 0 || nearWater) {
      factors.push({ label: 'Coastal Shield', delta: Math.min(12, Math.max(6, exposedCoastNeighbors * 2)) });
    } else {
      factors.push({ label: 'Inland Placement', delta: -4 });
    }
  } else {
    if (adjRoad) factors.push({ label: 'Road Access', delta: 4 });
  }

  factors.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const top = factors.filter((f) => f.delta !== 0).slice(0, 3);
  const total = top.reduce((s, f) => s + f.delta, 0);
  const grade: PlacementSynergy['grade'] =
    total >= 10 ? 'great' : total >= 3 ? 'good' : total >= -3 ? 'neutral' : 'poor';

  return { total, grade, factors: top };
}
