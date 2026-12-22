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
import { isRoadPassable } from './maritime.ts';
import { isCoastalLowlandTile, SEA_LEVEL_KING_TIDE_CM, seaLevelDesirabilityPenalty } from './seaLevel.ts';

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
  'botanical_dome',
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
  'university',
  'library',
  'hospital',
  'police_station',
  'fire_station',
  'metro_station',
  'train_station',
]);

function mapToolToPreviewStructure(tool: ToolId): StructureType | null {
  switch (tool) {
    case 'zone_res':
      return 'house';
    case 'zone_com':
      return 'market';
    case 'zone_ind':
      return 'workshop';
    case 'civ_house':
      return 'house';
    case 'civ_townhouse':
      return 'townhouse';
    case 'civ_villa':
      return 'villa';
    case 'civ_apartment':
      return 'apartment';
    case 'civ_market':
      return 'market';
    case 'civ_tavern':
      return 'tavern';
    case 'civ_workshop':
      return 'workshop';
    case 'civ_warehouse':
      return 'warehouse';
    case 'civ_factory':
      return 'factory';
    case 'civ_park':
      return 'park';
    case 'civ_hospital':
      return 'hospital';
    case 'civ_cemetery':
      return 'cemetery';
    case 'civ_crematorium':
      return 'crematorium';
    case 'civ_homeless_shelter':
      return 'homeless_shelter';
    case 'civ_school':
      return 'school';
    case 'civ_university':
      return 'university';
    case 'civ_fire':
      return 'fire_station';
    case 'civ_police':
      return 'police_station';
    case 'civ_sanitation':
      return 'recycling_center';
    case 'civ_power':
      return 'power_plant';
    case 'civ_wind_turbine':
      return 'wind_turbine';
    case 'civ_solar_farm':
      return 'solar_farm';
    case 'civ_seawall':
      return 'seawall';
    case 'civ_flood_dam':
      return 'flood_dam';
    case 'civ_manor':
      return 'mayors_manor';
    case 'civ_mayors_statue':
      return 'mayors_statue';
    default:
      return null;
  }
}

export function evaluatePlacementSynergy(
  ctx: Pick<WorldContext, 'tiles' | 'seaLevelCm'>,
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

  for (let y = y0; y <= y1; y++) {
    const row = tiles[y];
    if (!row) continue;
    for (let x = x0; x <= x1; x++) {
      const n = row[x];
      if (!n) continue;
      const dist = Math.max(Math.abs(x - tx), Math.abs(y - ty));
      if (dist === 1 && isRoadPassable(n)) adjRoad = true;
      if (dist <= 3 && GREEN_STRUCTS.has(n.structure)) nearPark = true;
      if (dist <= 2 && (n.terrain === 'water' || n.structure === 'canal')) nearWater = true;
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
      if (dist > 0 && (zCat === 'residential' || n.zone === 'residential')) nearbyHomes++;
      if (dist > 0 && (zCat === 'commercial' || n.zone === 'commercial')) nearbyShops++;
      if (dist > 0 && dist <= 4 && n.structure === st && n.buildProgress >= 100) nearbyDuplicate = true;
      if (dist <= 4 && isCoastalLowlandTile(tiles, n)) exposedCoastNeighbors++;
    }
  }

  const zone = getStructureZoneCategory(st);
  if (zone === 'residential') {
    if (adjRoad) factors.push({ label: 'Road Access', delta: 6 });
    if (nearPark) factors.push({ label: 'Park & Beauty', delta: 6 });
    if (nearWater && seaCm < SEA_LEVEL_KING_TIDE_CM) factors.push({ label: 'Waterfront', delta: 4 });
    if (nearCivic) factors.push({ label: 'Civic Services', delta: 4 });
    if (nearSmog) factors.push({ label: 'Industrial Smog', delta: -8 });
    if (nearEncampment) factors.push({ label: 'Encampment Nearby', delta: -6 });
    const seaPen = seaLevelDesirabilityPenalty(tiles, center, seaCm);
    if (seaPen > 0) factors.push({ label: 'High Tide Risk', delta: -seaPen });
  } else if (zone === 'commercial') {
    if (adjRoad) factors.push({ label: 'Street Frontage', delta: 6 });
    if (nearbyHomes > 0) factors.push({ label: 'Nearby Customers', delta: Math.min(8, nearbyHomes * 2) });
    if (nearCivic) factors.push({ label: 'Foot Traffic', delta: 5 });
    if (nearSmog) factors.push({ label: 'Heavy Smog', delta: -5 });
  } else if (zone === 'industrial') {
    if (nearFreight) factors.push({ label: 'Freight Link', delta: 6 });
    else if (adjRoad) factors.push({ label: 'Road Access', delta: 3 });
    if (nearbyHomes > 0) factors.push({ label: 'Smog on Homes', delta: -Math.min(8, nearbyHomes * 2) });
    if (nearbyShops > 0) factors.push({ label: 'Supply Outlets', delta: Math.min(4, nearbyShops) });
  } else if (
    st === 'hospital' ||
    st === 'school' ||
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
  } else if (GREEN_STRUCTS.has(st)) {
    if (nearbyHomes + nearbyShops > 0) {
      factors.push({ label: 'Neighborhood Lift', delta: Math.min(10, (nearbyHomes + nearbyShops) * 2) });
    }
    if (nearSmog) factors.push({ label: 'Smog Buffer', delta: 5 });
  } else if (st === 'wind_turbine') {
    if (center.elevation >= 2) factors.push({ label: 'Highland Wind', delta: 8 });
    else factors.push({ label: 'Low Wind Elevation', delta: -2 });
  } else if (st === 'solar_farm') {
    if (center.elevation === 1) factors.push({ label: 'Open Sunlit Plain', delta: 6 });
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
