/**
 * Exhaustive 74-StructureType coverage registry for M2 3D buildings & parks.
 * Partition: 1 empty ('none') + 11 M1 transport ('roads3d.ts') + 1 park ('vegetation3d.ts'+'buildings3d.ts') + 61 M2 buildings = 74.
 */
import type { StructureType } from '../../types.ts';
import type { Lot } from './kit.ts';
import { MODULAR_BUILDERS, ModularStructureType } from './modular.ts';
import { INDUSTRIAL_BUILDERS, IndustrialStructureType } from './industrial.ts';
import { CIVIC_BUILDERS, CivicStructureType } from './civic.ts';
import { LANDMARK_BUILDERS, LandmarkStructureType } from './landmarks.ts';
import { WONDER_BUILDERS, WonderStructureType } from './wonders.ts';
import { lotDistrict, VisualDistrict } from './districtStyle.ts';
import { buildCorrugatedShed, buildGlassOffice, buildLoftWarehouse } from './archetypes.ts';

export type LotBuilder = (lot: Lot) => void;
export type StructureRenderLayer = 'building' | 'park' | 'transport' | 'empty';

export type M2BuildingStructureType =
  | ModularStructureType
  | IndustrialStructureType
  | CivicStructureType
  | LandmarkStructureType
  | WonderStructureType;

const BASE_BUILDERS: Record<M2BuildingStructureType, LotBuilder> = {
  ...MODULAR_BUILDERS,
  ...INDUSTRIAL_BUILDERS,
  ...CIVIC_BUILDERS,
  ...LANDMARK_BUILDERS,
  ...WONDER_BUILDERS,
};

/**
 * District identity (docs/features/buildings-districts.md): picks a district archetype or a style override
 * for the lot, or returns null to keep the base builder. Render-only; never touches the sim.
 */
function districtVariant(st: M2BuildingStructureType, lot: Lot, d: VisualDistrict): LotBuilder | null {
  const roll = lot.r(401);
  switch (st) {
    case 'office_tower':
      return d === 'financial' && roll < 0.7 ? buildGlassOffice : null;
    case 'apartment':
      if ((d === 'portFringe' || d === 'port') && roll < 0.8) return buildLoftWarehouse;
      if (d === 'oldtown') return (l) => BASE_BUILDERS.apartment({ ...l, style: 'medieval' });
      return null;
    case 'townhouse':
      if (d === 'portFringe' && roll < 0.5) return buildLoftWarehouse;
      if (d === 'oldtown') return (l) => BASE_BUILDERS.townhouse({ ...l, style: 'medieval' });
      return null;
    case 'house':
      return d === 'oldtown' ? (l) => BASE_BUILDERS.house({ ...l, style: 'medieval', era: Math.max(2, l.era) }) : null;
    case 'warehouse':
      if (d === 'port' && lot.era >= 3) return roll < 0.75 ? buildCorrugatedShed : null;
      if (d !== 'port' && lot.era >= 3 && roll < 0.6) return buildLoftWarehouse;
      return null;
    default:
      return null;
  }
}

const DISTRICT_TYPES = new Set<M2BuildingStructureType>(['office_tower', 'apartment', 'townhouse', 'house', 'warehouse', 'quay', 'dock']);

function withDistrict(st: M2BuildingStructureType, base: LotBuilder): LotBuilder {
  if (!DISTRICT_TYPES.has(st)) return base;
  return (lot: Lot): void => {
    if (!lot.district) lot.district = lotDistrict(lot);
    const v = districtVariant(st, lot, lot.district);
    (v ?? base)(lot);
  };
}

export const BUILDING_BUILDERS: Record<M2BuildingStructureType, LotBuilder> = Object.fromEntries(
  (Object.keys(BASE_BUILDERS) as M2BuildingStructureType[]).map((k) => [k, withDistrict(k, BASE_BUILDERS[k])])
) as Record<M2BuildingStructureType, LotBuilder>;

export const STRUCTURE_COVERAGE: Record<StructureType, StructureRenderLayer> = {
  none: 'empty',
  // M1 Transport (11)
  road: 'transport',
  bridge: 'transport',
  rail_track: 'transport',
  rail_bridge: 'transport',
  canal: 'transport',
  drawbridge: 'transport',
  roundabout: 'transport',
  toll_booth: 'transport',
  highway_ramp: 'transport',
  highway_interchange: 'transport',
  pedestrian_street: 'transport',
  // M2 Park (1, vegetation3d + buildings3d)
  park: 'park',
  // M2 Modular RCI (10)
  house: 'building',
  townhouse: 'building',
  villa: 'building',
  apartment: 'building',
  market: 'building',
  tavern: 'building',
  bank: 'building',
  emporium: 'building',
  office_tower: 'building',
  stock_exchange: 'building',
  // M2 Industrial / Utility / Infra (17)
  farm: 'building',
  lumber_camp: 'building',
  mine: 'building',
  workshop: 'building',
  warehouse: 'building',
  factory: 'building',
  granary: 'building',
  forge: 'building',
  power_plant: 'building',
  recycling_center: 'building',
  substation: 'building',
  freight_depot: 'building',
  parking_garage: 'building',
  aqueduct: 'building',
  quay: 'building',
  wall: 'building',
  gate: 'building',
  // M2 Civic / Transit / Defense / Culture (22)
  town_hall: 'building',
  mayors_manor: 'building',
  hospital: 'building',
  school: 'building',
  university: 'building',
  academy: 'building',
  fire_station: 'building',
  police_station: 'building',
  transit_portal: 'building',
  transit_depot: 'building',
  metro_station: 'building',
  train_station: 'building',
  dock: 'building',
  ferry_terminal: 'building',
  shrine: 'building',
  barracks: 'building',
  watchtower: 'building',
  citadel: 'building',
  sea_fort: 'building',
  amphitheater: 'building',
  mage_tower: 'building',
  ruins: 'building',
  // M2 Hero Landmarks (7)
  grand_central: 'building',
  cargo_seaport: 'building',
  stadium: 'building',
  opera_house: 'building',
  botanical_dome: 'building',
  airdock: 'building',
  spaceport: 'building',
  // M2 Wonders (5)
  wonder: 'building',
  solar_colossus: 'building',
  poseidon_harbor: 'building',
  titan_foundry: 'building',
  world_tree_sanctum: 'building',
};

export function assertStructureCoverage(): {
  total: number;
  building: number;
  park: number;
  transport: number;
  empty: number;
} {
  const counts = { total: 0, building: 0, park: 0, transport: 0, empty: 0 };
  for (const key of Object.keys(STRUCTURE_COVERAGE) as StructureType[]) {
    const layer = STRUCTURE_COVERAGE[key];
    counts.total++;
    counts[layer]++;
    if (layer === 'building' && typeof BUILDING_BUILDERS[key as M2BuildingStructureType] !== 'function') {
      throw new Error(`Missing 3D building builder for StructureType '${key}'`);
    }
  }
  return counts;
}
