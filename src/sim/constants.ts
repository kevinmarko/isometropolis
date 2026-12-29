import {
  BridgeKind,
  CameraRotation,
  CivDoctrine,
  Civilization,
  Coord,
  DeityAspectId,
  DepartmentBudget,
  DepartmentBudgetId,
  EraId,
  MegaWonderDef,
  MilitaryStance,
  MusterRoleChoice,
  OverlayMode,
  ParkCapStyle,
  ParkStyle,
  PlazaStyle,
  RoadStyle,
  StructureType,
  Tile,
  ToolId,
  TransitMode,
  UnitRole,
  WarRelicId,
  WarRelicState,
  WorldContext,
  ZoneCategory,
  ZoneDensity,
} from '../types.ts';
// [feat-budget-emergency]
import { serviceFundingDeptMult } from './budget.ts';
import { WAR_MEMORIAL_RADIUS } from './war/warEconomyConfig.ts';
import type { ServiceFundingId } from '../types.ts'; // [review-fix]
// [/feat-budget-emergency]
import { TOOL_DEFS } from './constants/tools.ts';

export * from './constants/resourceEconomics.ts';
export * from './constants/structures.ts';
export * from './constants/tools.ts';

export interface EraDef {
  id: EraId;
  name: string;
  shortName: string;
  knowledgeReq: number;
  popReq: number;
  boatName: string;
  soldierName: string;
  siegeName: string;
  warshipName: string;
  airshipName: string;
  wonderName: string;
  roofColor: string;
  wallColor: string;
  description: string;
}

export const ERA_DEFS: Record<EraId, EraDef> = {
  1: {
    id: 1,
    name: 'Age I: Dawn',
    shortName: 'I · Dawn',
    knowledgeReq: 0,
    popReq: 0,
    boatName: 'Dugout Canoe',
    soldierName: 'Tribal Spearman',
    siegeName: 'Battering Ram',
    warshipName: 'War Canoe',
    airshipName: 'Sky Kite',
    wonderName: 'Sun Megalith',
    roofColor: '#a16207',
    wallColor: '#d6d3d1',
    description: 'Bonfire camps, thatched huts, standing megaliths, and dugout canoes.',
  },
  2: {
    id: 2,
    name: 'Age II: Kingdoms',
    shortName: 'II · Kingdoms',
    knowledgeReq: 120,
    popReq: 16,
    boatName: 'Royal Caravel',
    soldierName: 'Plated Knight',
    siegeName: 'Trebuchet',
    warshipName: 'Royal Galleon',
    airshipName: 'Clockwork Dirigible',
    wonderName: 'Grand Colosseum',
    roofColor: '#1d4ed8',
    wallColor: '#cbd5e1',
    description: 'Marble forums, castle keeps, timber-gabled townhouses, windmills, cathedrals, and cobbled roads.',
  },
  3: {
    id: 3,
    name: 'Age III: Metropolis',
    shortName: 'III · Metropolis',
    knowledgeReq: 400,
    popReq: 36,
    boatName: 'Cargo Liner',
    soldierName: 'Aegis Vanguard',
    siegeName: 'Pulse Artillery',
    warshipName: 'Aegis Cruiser',
    airshipName: 'Aegis Zeppelin',
    wonderName: 'Sky Arcology',
    roofColor: '#0284c7',
    wallColor: '#94a3b8',
    description: 'Steel towers, highways, subways, airdocks, and astral spires like the Pantheon Spire.',
  },
};

/** Snapshot schemaRevision from which saves store the three ages (older saves stored five). */
export const ERA_SCHEMA_REVISION = 8;

/** The last age. */
export const MAX_ERA: EraId = 3;

/**
 * Map an age stored by a save from before the three-age system (schemaRevision < 8, ages I–V) onto today's ages:
 * I → I, II–III → II, IV–V → III. Anything unreadable becomes Age I.
 */
export function migrateLegacyEra(old: unknown): EraId {
  const n = Math.round(Number(old));
  if (!Number.isFinite(n) || n <= 1) return 1;
  return n <= 3 ? 2 : 3;
}

/**
 * How strongly an age counts in balance formulas (yields, HP, housing, unit stats). The numbers were tuned when
 * there were five ages; this keeps them: Age I weighs 1, Age II 3 and Age III 4, the old medieval and modern steps.
 */
export function eraWeight(age: number): number {
  return age <= 1 ? 1 : age >= 3 ? 4 : 3;
}

/** Clamp a stored age (current schema) into range. */
export function clampEra(v: unknown): EraId {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n <= 1) return 1;
  return n >= 3 ? 3 : 2;
}

export interface CivPreset {
  id: number;
  name: string;
  color: string;
  accentColor: string;
  doctrine: CivDoctrine;
  motto: string;
}

export const CIV_PRESETS: CivPreset[] = [
  {
    id: 1,
    name: 'Solaris',
    color: '#f59e0b',
    accentColor: '#fef08a',
    doctrine: 'balanced',
    motto: 'Children of the Sunlit Hearth',
  },
  {
    id: 2,
    name: 'Azurea',
    color: '#38bdf8',
    accentColor: '#bae6fd',
    doctrine: 'peaceful',
    motto: 'Mariners of the Tides & Stars',
  },
  {
    id: 3,
    name: 'Sylvan',
    color: '#34d399',
    accentColor: '#bbf7d0',
    doctrine: 'balanced',
    motto: 'Wardens of the Deepwood',
  },
];

export const SOVEREIGN_MONUMENT_GOLD_COST = 12000;
export const SOVEREIGN_MONUMENT_WOOD_COST = 180;
export const SOVEREIGN_MONUMENT_STONE_COST = 360;
export const SOVEREIGN_MONUMENT_RADIUS = 14;

export const TOURISM_GATEWAY_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'airdock',
  'spaceport',
  'ferry_terminal',
  'grand_central',
  'grand_central_hall',
  'transit_hub',
  'ferry_transit_hub',
  'train_station',
  'gondola_station',
  'funicular_station',
]);

export const TOURISM_LODGING_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'grand_hotel',
  'beach_resort',
  'neon_casino',
  'campsite',
  'naturist_camp',
  'tavern',
]);

export const THEME_PARK_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
]);

export const DIVERSE_COMMERCIAL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'bank',
  'emporium',
  'office_tower',
  'gallery_loft',
  'craft_market',
]);

export const SPECIALTY_INDUSTRIAL_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'food_plant',
  'cannery',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
  'sawmill',
  'paper_mill',
  'ore_extractor',
  'grand_bakery',
  'printing_press_works',
  'mega_gigafactory',
]);

export const CAMPUS_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'university',
  'library',
  'academy',
  'campus_dorm',
  'science_hall',
  'campus_quad',
  'campus_field',
  'student_union',
  'lecture_hall',
  'campus_chapel',
]);

export type MegaWonderId =
  | 'solar_colossus'
  | 'poseidon_harbor'
  | 'titan_foundry'
  | 'world_tree_sanctum';

export const MEGA_WONDER_ORDER: readonly MegaWonderId[] = [
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
];

export const MEGA_WONDER_DEFS: Record<MegaWonderId, MegaWonderDef> = {
  solar_colossus: {
    type: 'solar_colossus',
    name: 'Solar Colossus',
    icon: '☀️',
    width: 3,
    height: 3,
    minEra: 2,
    favoredAspect: 'sun_architect',
    affinityDiscount: 0.2,
    summary: '3x3 Bronze Sun Beacon (Age II+): amplifies Faith, Knowledge & construction tempo.',
  },
  poseidon_harbor: {
    type: 'poseidon_harbor',
    name: 'Poseidon Grand Harbor',
    icon: '🔱',
    width: 3,
    height: 3,
    minEra: 2,
    favoredAspect: 'ocean_sovereign',
    affinityDiscount: 0.2,
    coastal: true,
    summary: '3x3 Maritime Rotunda (Age II+): magnifies Seaport exports, Ferry transit & naval strength.',
  },
  titan_foundry: {
    type: 'titan_foundry',
    name: 'Titan Forge-Pantheon',
    icon: '⚒️',
    width: 3,
    height: 3,
    minEra: 3,
    favoredAspect: 'forge_titan',
    affinityDiscount: 0.2,
    summary: '3x3 Heavy Foundry (Age III+): drives industrial Goods surges & fortress resilience.',
  },
  world_tree_sanctum: {
    type: 'world_tree_sanctum',
    name: 'World-Tree Sanctum',
    icon: '🌳',
    width: 4,
    height: 4,
    minEra: 3,
    favoredAspect: 'verdant_shepherd',
    affinityDiscount: 0.2,
    summary: '4x4 Living Arboretum (Age III): purifies pollution, maximizes Civic Health & houses 18 citizens.',
  },
};

export function isMegaWonder(st: StructureType): st is MegaWonderId {
  return (
    st === 'solar_colossus' ||
    st === 'poseidon_harbor' ||
    st === 'titan_foundry' ||
    st === 'world_tree_sanctum'
  );
}

export const LANDFILL_MAX_LOT_DIM = 6;
export const MAX_UPGRADE_LEVEL = 4;

export function getFixedMultiTileDims(st: StructureType, rot?: 0 | 1 | 2 | 3): { w: number; h: number } | null {
  let dims: { w: number; h: number } | null = null;
  if (st === 'cargo_seaport') dims = { w: 2, h: 2 };
  else if (st === 'freight_depot') dims = { w: 2, h: 1 };
  else if (st === 'museum' || st === 'cathedral' || st === 'art_museum' || st === 'natural_history_museum') dims = { w: 2, h: 2 };
  else if (st === 'gas_plant') dims = { w: 2, h: 1 };
  else if (st === 'nightclub' || st === 'cabaret_theater') dims = { w: 2, h: 1 };
  else if (st === 'night_market') dims = { w: 2, h: 2 };
  else if (st === 'neon_casino') dims = { w: 3, h: 3 };
  else if (st === 'zoo' || st === 'roller_coaster' || st === 'water_park') dims = { w: 4, h: 4 };
  else if (
    st === 'theme_park_gate' ||
    st === 'ferris_wheel' ||
    st === 'theme_plaza' ||
    st === 'beach_resort'
  ) {
    dims = { w: 3, h: 3 };
  }
  else if (st === 'solar_farm') dims = { w: 2, h: 2 };
  else if (st === 'offshore_wind') dims = { w: 2, h: 2 };
  else if (st === 'heliostat_tower') dims = { w: 4, h: 4 };
  else if (st === 'battery_park') dims = { w: 3, h: 2 };
  else if (st === 'eco_arcology') dims = { w: 4, h: 4 };
  else if (st === 'nuclear_plant') dims = { w: 3, h: 3 };
  else if (st === 'water_treatment') dims = { w: 2, h: 2 };
  else if (st === 'sewage_plant') dims = { w: 2, h: 2 };
  else if (st === 'incinerator') dims = { w: 2, h: 2 };
  else if (st === 'regional_airport') dims = { w: 3, h: 2 };
  else if (st === 'international_airport') dims = { w: 5, h: 3 };
  else if (st === 'cruise_terminal') dims = { w: 3, h: 2 };
  else if (st === 'tour_bus_depot') dims = { w: 2, h: 1 };
  else if (st === 'grand_hotel') dims = { w: 2, h: 2 };
  // [feat-aviation]
  else if (st === 'airfield') dims = { w: 4, h: 2 };
  else if (st === 'air_terminal') dims = { w: 2, h: 1 };
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  else if (st === 'cargo_quay' || st === 'container_yard' || st === 'cruise_pier') dims = { w: 2, h: 1 };
  else if (st === 'rail_transfer_yard' || st === 'steel_mill' || st === 'semiconductor_fab') dims = { w: 2, h: 2 };
  // [/feat-city-gameplay-infra]
  // [feat-transit-engineering]
  else if (st === 'grand_central_hall') dims = { w: 3, h: 3 };
  // [/feat-transit-engineering]
  // [feat-transit-hubs]
  else if (st === 'transit_hub') dims = { w: 2, h: 2 };
  else if (st === 'ferry_transit_hub') dims = { w: 3, h: 2 };
  // [/feat-transit-hubs]
  // [feat-living-waterfronts]
  else if (st === 'reserve_lodge' || st === 'arcade_pier' || st === 'marina_berth' || st === 'yacht_club') dims = { w: 2, h: 1 };
  else if (st === 'wildlife_enclosure') dims = { w: 2, h: 2 };
  else if (st === 'coastal_aquarium') dims = { w: 3, h: 2 };
  // [/feat-living-waterfronts]
  else if (st === 'cemetery') dims = { w: 2, h: 2 };
  // [feat-endgame-and-building-packs]
  else if (
    st === 'medical_research_center' ||
    st === 'emergency_ops_center' ||
    st === 'fire_aviation_base' ||
    st === 'police_hq' ||
    st === 'ski_resort' ||
    st === 'thermal_spa' ||
    st === 'hilltop_observatory' ||
    st === 'embassy' ||
    st === 'convention_center' ||
    st === 'vertical_farm' ||
    st === 'desalination_plant' ||
    st === 'aquatics_center' ||
    st === 'botanical_conservatory'
  ) {
    dims = { w: 2, h: 2 };
  } else if (st === 'fusion_reactor') {
    dims = { w: 3, h: 3 };
  }
  // [/feat-endgame-and-building-packs]
  else if (st === 'sovereign_monument') dims = { w: 3, h: 3 };
  // [feat-phase3-buildings]
  else if (st === 'cannery' || st === 'commemorative_plaza') dims = { w: 2, h: 2 };
  // [/feat-phase3-buildings]
  // [feat-hydro-dam]
  else if (st === 'hydro_dam') dims = { w: 2, h: 2 };
  // [/feat-hydro-dam]
  // Modular service building extensions (sim/serviceExtensions.ts)
  else if (
    st === 'hospital_research_wing' ||
    st === 'school_sports_field' ||
    st === 'landfill_sorting_plant'
  ) {
    dims = { w: 2, h: 1 };
  }
  // [feat-modular-industry]
  else if (st === 'sawmill') dims = { w: 2, h: 1 };
  else if (st === 'paper_mill' || st === 'ore_extractor') dims = { w: 2, h: 2 };
  else if (st === 'grand_bakery' || st === 'printing_press_works' || st === 'mega_gigafactory') {
    dims = { w: 3, h: 3 };
  }
  // [/feat-modular-industry]
  // [feat-telecom-corrections]
  else if (st === 'fiber_hub' || st === 'rehab_center') dims = { w: 2, h: 1 };
  else if (st === 'prison') dims = { w: 2, h: 2 };
  // [/feat-telecom-corrections]
  // [feat-disaster-prep]
  else if (st === 'emergency_shelter') dims = { w: 2, h: 2 };
  // [/feat-disaster-prep]
  else if (isMegaWonder(st)) {
    const def = MEGA_WONDER_DEFS[st];
    dims = { w: def.width, h: def.height };
  }
  if (!dims) return null;
  return ((rot ?? 0) & 1) === 1 ? { w: dims.h, h: dims.w } : dims;
}

/** Default multi-tile footprint used by AI autonomous placement (`placeAiStructure`) and legacy fallback sizing. */
export function getAiDefaultMultiTileDims(st: StructureType, rot?: 0 | 1 | 2 | 3): { w: number; h: number } | null {
  if (st === 'landfill') return { w: 3, h: 3 };
  if (st === 'freight_depot') return ((rot ?? 0) & 1) === 1 ? { w: 1, h: 2 } : { w: 2, h: 1 };
  if (isMultiTile2x2(st)) return { w: 2, h: 2 };
  return getFixedMultiTileDims(st, rot);
}

/** Structures whose single-click placement is 2x1 (rotated to 1x2 on odd `rot`), and drag expands up to 4x4. */
export function isMultiTile2x1Base(st: StructureType): boolean {
  return st === 'freight_depot';
}

export function isMultiTile2x2(st: StructureType): boolean {
  return (
    st === 'stadium' ||
    st === 'arena' ||
    st === 'opera_house' ||
    st === 'botanical_dome' ||
    st === 'grand_central' ||
    st === 'plasma_gasifier'
  );
}

export function isSizableLandfillTool(tool: ToolId): boolean {
  return tool === 'civ_landfill';
}

export function isMultiTilePrimary(t: { x: number; y: number; multiTileOrigin?: Coord | null }): boolean {
  return !t.multiTileOrigin || (t.multiTileOrigin.x === t.x && t.multiTileOrigin.y === t.y);
}

export function getMultiTileSize(t: {
  structure: StructureType;
  multiTileOrigin?: Coord | null;
  multiTileSize?: { w: number; h: number } | null;
  buildingRot?: 0 | 1 | 2 | 3;
}): { w: number; h: number } {
  if (!t.multiTileOrigin) return { w: 1, h: 1 };
  if (
    t.multiTileSize &&
    Number.isFinite(t.multiTileSize.w) &&
    Number.isFinite(t.multiTileSize.h) &&
    t.multiTileSize.w >= 1 &&
    t.multiTileSize.h >= 1
  ) {
    return t.multiTileSize;
  }
  const fixed = getFixedMultiTileDims(t.structure, t.buildingRot);
  if (fixed) return fixed;
  if (t.structure === 'landfill') return { w: 3, h: 3 };
  if (t.structure === 'freight_depot') return ((t.buildingRot ?? 0) & 1) === 1 ? { w: 1, h: 2 } : { w: 2, h: 1 };
  return isMultiTile2x2(t.structure) ? { w: 2, h: 2 } : { w: 1, h: 1 };
}

export function isMultiTile(t: {
  structure: StructureType;
  multiTileOrigin?: Coord | null;
  multiTileSize?: { w: number; h: number } | null;
}): boolean {
  if (!t.multiTileOrigin) return false;
  const size = getMultiTileSize(t);
  return size.w * size.h > 1;
}

export function isMultiTileFrontCorner(
  t: {
    x: number;
    y: number;
    structure: StructureType;
    multiTileOrigin?: Coord | null;
    multiTileSize?: { w: number; h: number } | null;
  },
  rotation: CameraRotation = 0
): boolean {
  if (!isMultiTile(t) || !t.multiTileOrigin) return true;
  const { w, h } = getMultiTileSize(t);
  const ox = t.multiTileOrigin.x;
  const oy = t.multiTileOrigin.y;
  if (rotation === 1) {
    return t.x === ox + w - 1 && t.y === oy;
  }
  if (rotation === 2) {
    return t.x === ox && t.y === oy;
  }
  if (rotation === 3) {
    return t.x === ox && t.y === oy + h - 1;
  }
  return t.x === ox + w - 1 && t.y === oy + h - 1;
}

export function getRotatedMultiTileDims(
  t: {
    structure: StructureType;
    multiTileOrigin?: Coord | null;
    multiTileSize?: { w: number; h: number } | null;
  },
  rotation: CameraRotation = 0
): { mw: number; mh: number } {
  const { w, h } = getMultiTileSize(t);
  return rotation % 2 === 0 ? { mw: w, mh: h } : { mw: h, mh: w };
}

export function canMergeMultiTileBuilding(st: StructureType): boolean {
  if (getFixedMultiTileDims(st) !== null && !isMultiTile2x1Base(st)) {
    return false;
  }
  return (
    st !== 'none' &&
    st !== 'road' &&
    st !== 'bridge' &&
    st !== 'rail_track' &&
    st !== 'rail_bridge' &&
    st !== 'pedestrian_street' &&
    st !== 'quay' &&
    st !== 'wall' &&
    st !== 'gate' &&
    st !== 'aqueduct' &&
    st !== 'dock' &&
    st !== 'fishing_wharf' &&
    st !== 'sea_fort' &&
    st !== 'ruins' &&
    st !== 'canal' &&
    st !== 'drawbridge' &&
    st !== 'roundabout' &&
    st !== 'toll_booth' &&
    st !== 'transit_portal' &&
    st !== 'highway_ramp' &&
    st !== 'highway_interchange' &&
    st !== 'airfield' &&
    st !== 'control_tower' &&
    st !== 'air_terminal' &&
    st !== 'hangar' &&
    st !== 'jet_bridge' &&
    st !== 'canal_footbridge' &&
    st !== 'water_taxi_stop' &&
    st !== 'seawall' &&
    st !== 'flood_dam' &&
    st !== 'cargo_quay' &&
    st !== 'gantry_crane' &&
    st !== 'rail_transfer_yard' &&
    st !== 'container_yard' &&
    st !== 'cruise_pier' &&
    st !== 'reserve_lodge' &&
    st !== 'nature_boardwalk' &&
    st !== 'wildlife_enclosure' &&
    st !== 'coastal_aquarium' &&
    st !== 'shore_boardwalk' &&
    st !== 'arcade_pier' &&
    st !== 'marina_berth' &&
    st !== 'yacht_club' &&
    st !== 'coal_mine' &&
    st !== 'oil_derrick' &&
    st !== 'refinery' &&
    st !== 'substation' &&
    st !== 'wind_turbine' &&
    st !== 'water_well' &&
    st !== 'water_pump' &&
    st !== 'water_tower' &&
    st !== 'sewage_outfall' &&
    st !== 'tidal_surge_barrier' &&
    st !== 'broadcast_tower' &&
    st !== 'cell_tower' &&
    st !== 'early_warning_radar' &&
    st !== 'tsunami_buoy' &&
    st !== 'fishery_cannery' &&
    st !== 'neighborhood_clinic' &&
    st !== 'public_bathhouse' &&
    st !== 'cinema' &&
    st !== 'war_memorial' &&
    st !== 'lighthouse' &&
    st !== 'observation_tower' &&
    st !== 'service_plaza' &&
    st !== 'mayors_statue' &&
    st !== 'parking_garage' &&
    st !== 'hospital_ambulance_bay' &&
    st !== 'hospital_research_wing' &&
    st !== 'hospital_helipad' &&
    st !== 'school_sports_field' &&
    st !== 'school_library_annex' &&
    st !== 'fire_extra_bay' &&
    st !== 'fire_hazmat_unit' &&
    st !== 'landfill_sorting_plant' &&
    st !== 'transit_hub' &&
    st !== 'ferry_transit_hub' &&
    !isMegaWonder(st)
  );
}

/** Unified multi-modal transit hub predicates shared by sim, render3d, and line builder UI. */
export function isUrbanTransitHub(st: StructureType | undefined): boolean {
  return st === 'grand_central_hall' || st === 'transit_hub';
}

export function isCoastalTransitHub(st: StructureType | undefined): boolean {
  return st === 'ferry_transit_hub';
}

export function isMultiModalHub(st: StructureType | undefined): boolean {
  return st === 'grand_central_hall' || st === 'transit_hub' || st === 'ferry_transit_hub';
}

export function hubSupportsMode(st: StructureType | undefined, mode: TransitMode): boolean {
  if (st === 'grand_central_hall' || st === 'transit_hub') {
    return (
      mode === 'metro' ||
      mode === 'rail' ||
      mode === 'el_rail' ||
      mode === 'hsr' ||
      mode === 'tram' ||
      mode === 'bus' ||
      mode === 'tour_bus'
    );
  }
  if (st === 'ferry_transit_hub') {
    return (
      mode === 'ferry' ||
      mode === 'water_taxi' ||
      mode === 'bus' ||
      mode === 'tour_bus' ||
      mode === 'metro'
    );
  }
  return false;
}

const SIZABLE_DECREE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'civ_house',
  'civ_townhouse',
  'civ_villa',
  'civ_apartment',
  'civ_farm',
  'civ_industry',
  'civ_workshop',
  'civ_warehouse',
  'civ_factory',
  'civ_shrine',
  'civ_market',
  'civ_tavern',
  'civ_bank',
  'civ_emporium',
  'civ_office',
  'civ_barracks',
  'civ_defense',
  'civ_citadel',
  'civ_wonder',
  'civ_granary',
  'civ_hospital',
  'civ_academy',
  'civ_forge',
  'civ_culture',
  'civ_arcane',
  'civ_airdock',
  'civ_park',
  'civ_power',
  'civ_transit',
  'civ_metro',
  'civ_fire',
  'civ_police',
  'civ_sanitation',
  'civ_school',
  'civ_high_school',
  'civ_university',
  'civ_train_station',
  'civ_manor',
  'civ_mayors_statue',
  'civ_grand_central',
  'civ_exchange',
  'civ_spaceport',
  'civ_parking',
  'civ_freight_depot',
  'civ_substation',
  'civ_courthouse',
  'civ_post_office',
  'civ_ferry_terminal',
  'civ_landfill',
  'civ_compost',
  'civ_plasma_waste',
  'civ_library',
  'civ_campus_dorm',
  'civ_science_hall',
  'civ_campus_quad',
  'civ_campus_field',
  'civ_student_union',
  'civ_lecture_hall',
  'civ_campus_chapel',
  'civ_bistro',
  'civ_grocer',
  'civ_taproom',
  'civ_cocktail_bar',
  'civ_boutique_arcade',
  'civ_department_store',
  'civ_food_plant',
  'civ_brewery',
  'civ_furniture_mill',
  'civ_textile_plant',
  'civ_electronics_plant',
  'civ_business_park',
  'civ_showroom',
  'civ_data_center',
  'civ_logistics_hub',
  'civ_pharma_lab',
  'civ_auto_plant',
  'civ_campsite',
  'civ_naturist_camp',
]);

export function isSizableDecreeTool(tool: ToolId): boolean {
  return SIZABLE_DECREE_TOOLS.has(tool);
}

const NON_BUILDING_DECREE_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'zone_res',
  'zone_com',
  'zone_ind',
  'zone_mixed',
  'zone_dezone',
  'paint_district',
  'erase_district',
  'civ_road',
  'civ_rail',
  'civ_highway',
  'civ_el_rail',
  'civ_subway',
  'civ_canal',
  'civ_drawbridge',
  'civ_plaza',
  'civ_aqueduct',
  'civ_wall',
  'civ_roundabout',
  'civ_toll_booth',
  'civ_bus_stop',
  'civ_tour_bus_stop',
  'civ_tram_stop',
  'civ_muster',
  'civ_highway_ramp',
  'civ_interchange_t',
  'civ_interchange_clover',
  'civ_interchange_diamond',
  'civ_interchange_trumpet',
  'civ_interchange_stack',
  'civ_interchange_ddi',
  'civ_roundabout_grand',
  'civ_avenue_tram_corridor',
  'civ_canal_footbridge',
  'civ_seawall',
  'civ_flood_dam',
  'civ_adapt_reuse',
  'civ_skybridge',
]);

export function isRotatableBuildingTool(tool: ToolId): boolean {
  return TOOL_DEFS[tool].category === 'decree' && !NON_BUILDING_DECREE_TOOLS.has(tool);
}

export function isMunicipalVehicleRole(role: UnitRole): boolean {
  return (
    role === 'bus' ||
    role === 'tour_bus' ||
    role === 'tram' ||
    role === 'freight_train' ||
    role === 'fire_engine' ||
    role === 'police_car' ||
    role === 'medic_cart' ||
    role === 'sanitation_truck' ||
    role === 'dump_truck' ||
    role === 'school_bus' ||
    role === 'delivery_van' ||
    // [feat-budget-emergency]
    role === 'repair_crew' ||
    // [/feat-budget-emergency]
    role === 'hearse'
  );
}

export interface BridgeKindDef {
  id: BridgeKind;
  label: string;
  shortLabel: string;
  icon: string;
  minEra: EraId;
  allowDeepWater: boolean;
  maxSpan: number;
  shipClearance: 'none' | 'small' | 'all';
  speedMult: number;
  capMult: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  allowRoad: boolean;
  allowRail: boolean;
  summary: string;
}

export const BRIDGE_KIND_ORDER: readonly BridgeKind[] = [
  'wooden_trestle',
  'covered_bridge',
  'causeway',
  'stone_arch',
  'drawbridge',
  'steel_truss',
  'steel_arch',
  // [feat-infra-lighting]
  'tied_arch',
  // [/feat-infra-lighting]
  'cantilever_truss',
  'suspension',
  'cable_stayed',
];

export const BRIDGE_KIND_DEFS: Record<BridgeKind, BridgeKindDef> = {
  wooden_trestle: {
    id: 'wooden_trestle',
    label: 'Wooden Trestle',
    shortLabel: 'Trestle',
    icon: '🪵',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 6,
    shipClearance: 'none',
    speedMult: 0.9,
    capMult: 0.85,
    woodCost: 3,
    stoneCost: 0,
    goldCost: 0,
    allowRoad: true,
    allowRail: true,
    summary: 'Economical shallow-water timber trestle (max 6 tiles, blocks ship passage underneath).',
  },
  covered_bridge: {
    id: 'covered_bridge',
    label: 'Timber Covered Bridge',
    shortLabel: 'Covered',
    icon: '🏚️',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 8,
    shipClearance: 'none',
    speedMult: 0.95,
    capMult: 0.95,
    woodCost: 5,
    stoneCost: 3,
    goldCost: 1,
    allowRoad: true,
    allowRail: false,
    summary: 'Charming barn-red timber covered bridge with pitched cedar roof & warm lantern windows (shallow water, max 8 tiles).',
  },
  causeway: {
    id: 'causeway',
    label: 'Stone Causeway',
    shortLabel: 'Causeway',
    icon: '🪨',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 10,
    shipClearance: 'none',
    speedMult: 1.0,
    capMult: 1.1,
    woodCost: 1,
    stoneCost: 6,
    goldCost: 1,
    allowRoad: true,
    allowRail: true,
    summary: 'Solid stone embankment spanning shallow bays cleanly (blocks ships underneath).',
  },
  stone_arch: {
    id: 'stone_arch',
    label: 'Cut-Stone Arch Bridge',
    shortLabel: 'Stone Arch',
    icon: '🏛️',
    minEra: 1,
    allowDeepWater: false,
    maxSpan: 12,
    shipClearance: 'small',
    speedMult: 1.0,
    capMult: 1.05,
    woodCost: 3,
    stoneCost: 7,
    goldCost: 2,
    allowRoad: true,
    allowRail: true,
    summary: 'Classic vaulted ashlar masonry arches passing boats & ferries underneath shallow channels.',
  },
  drawbridge: {
    id: 'drawbridge',
    label: 'Bascule Drawbridge',
    shortLabel: 'Drawbridge',
    icon: '🌉',
    minEra: 2,
    allowDeepWater: false,
    maxSpan: 8,
    shipClearance: 'all',
    speedMult: 0.95,
    capMult: 0.95,
    woodCost: 8,
    stoneCost: 12,
    goldCost: 6,
    allowRoad: true,
    allowRail: false,
    summary: 'Lifting twin-tower bascule bridge allowing full ship navigation across canals & harbors.',
  },
  steel_truss: {
    id: 'steel_truss',
    label: 'Red-Iron Steel Truss',
    shortLabel: 'Steel Truss',
    icon: '🔩',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 20,
    shipClearance: 'all',
    speedMult: 1.05,
    capMult: 1.2,
    woodCost: 4,
    stoneCost: 8,
    goldCost: 6,
    allowRoad: true,
    allowRail: true,
    summary: 'High-clearance riveted Warren truss spanning deep water for heavy roads & railways.',
  },
  steel_arch: {
    id: 'steel_arch',
    label: 'Harbour Steel Arch',
    shortLabel: 'Steel Arch',
    icon: '🌈',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 24,
    shipClearance: 'all',
    speedMult: 1.1,
    capMult: 1.3,
    woodCost: 3,
    stoneCost: 10,
    goldCost: 8,
    allowRoad: true,
    allowRail: true,
    summary: 'Monumental Sydney/Bayonne-style twin-chord steel through-arch with granite pylons for deep harbors & rail.',
  },
  cantilever_truss: {
    id: 'cantilever_truss',
    label: 'Forth Cantilever Truss',
    shortLabel: 'Cantilever',
    icon: '🏗️',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 28,
    shipClearance: 'all',
    speedMult: 1.08,
    capMult: 1.35,
    woodCost: 3,
    stoneCost: 11,
    goldCost: 9,
    allowRoad: true,
    allowRail: true,
    summary: 'Iconic oxide-crimson diamond steel cantilever bridge built for heavy rail corridors & deep straits.',
  },
  suspension: {
    id: 'suspension',
    label: 'Golden-Gate Suspension',
    shortLabel: 'Suspension',
    icon: '🌁',
    minEra: 2,
    allowDeepWater: true,
    maxSpan: 40,
    shipClearance: 'all',
    speedMult: 1.15,
    capMult: 1.45,
    woodCost: 4,
    stoneCost: 12,
    goldCost: 12,
    allowRoad: true,
    allowRail: true,
    summary: 'Monumental tower-and-cable express span crossing deep straits with top capacity & full shipping clearance.',
  },
  cable_stayed: {
    id: 'cable_stayed',
    label: 'Cable-Stayed Harp Span',
    shortLabel: 'Cable-Stayed',
    icon: '⛵',
    minEra: 3,
    allowDeepWater: true,
    maxSpan: 44,
    shipClearance: 'all',
    speedMult: 1.2,
    capMult: 1.55,
    woodCost: 2,
    stoneCost: 12,
    goldCost: 14,
    allowRoad: true,
    allowRail: true,
    summary: 'Sleek modern white diamond-pylon cable-stayed landmark with fan stay cables & express capacity (Age III).',
  },
  // [feat-infra-lighting]
  tied_arch: {
    id: 'tied_arch',
    label: 'Tied-Arch Bowstring Bridge',
    shortLabel: 'Tied Arch',
    icon: '🏹',
    minEra: 3,
    allowDeepWater: true,
    maxSpan: 20,
    shipClearance: 'all',
    speedMult: 1.15,
    capMult: 1.4,
    woodCost: 2,
    stoneCost: 11,
    goldCost: 11,
    allowRoad: true,
    allowRail: true,
    summary: 'Teal bowstring arch tied by the deck, with criss-cross hangers and an LED light show at night (Age III, deep water, max 20 tiles, road & rail).',
  },
  // [/feat-infra-lighting]
};

export interface RoadStyleDef {
  id: RoadStyle;
  label: string;
  shortLabel: string;
  bridgeLabel: string;
  icon: string;
  defaultLevel: 1 | 2 | 3;
  minEra: EraId;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  bridgeWoodCost: number;
  bridgeStoneCost: number;
  bridgeGoldCost: number;
  speedMult: number;
  capacityCap: number;
  lvBonus: number;
  pollDelta: number;
  metaBadge: string;
  summary: string;
}

export const ROAD_STYLE_ORDER: readonly RoadStyle[] = [
  'street',
  'dirt',
  'cobble',
  'one_way',
  'tree_avenue',
  'bike_green',
  'bus_tram',
  'bus_lane',
  'avenue_4lane',
  'highway',
];

export interface ParkStyleDef {
  label: string;
  icon: string;
  summary: string;
  /** Smog change stamped within `radius` (the classic park: -34). */
  smog: number;
  /** Land-value bonus stamped within `radius` (the classic park: +28). */
  landValue: number;
  radius: number;
  /** Paved ground instead of lawn, and no lawn trees (the builder draws its own planters). */
  paved: boolean;
}

/**
 * Park styles (plazas-and-parks, 2026-11-30). One `park` structure, many looks: everything that knows 'park'
 * (AI, traffic, workforce, tourism, factions) keeps working, and each style trades the park's two effects:
 * green styles clean more air, paved civic styles raise land value more. 'classic' is the original park and
 * the value for parks without a style, so existing saves and AI parks are unchanged.
 */
export const PARK_STYLE_DEFS: Record<ParkStyle, ParkStyleDef> = {
  classic: {
    label: 'Civic Park', icon: '🌳', smog: -34, landValue: 28, radius: 3, paved: false,
    summary: 'Lawns, paths, a fountain or bandstand and a play corner. Balanced: -34 smog, +28 land value within 3 tiles.',
  },
  garden: {
    label: 'Formal Garden', icon: '🌷', smog: -42, landValue: 26, radius: 3, paved: false,
    summary: 'Clipped hedge parterres, flower beds and a rose arbour. Cleanest air: -42 smog, +26 land value within 3 tiles.',
  },
  town_square: {
    label: 'Town Square', icon: '⛲', smog: -16, landValue: 36, radius: 3, paved: true,
    summary: 'Paved civic square with a fountain, planter trees and lamps. Highest prestige: +36 land value, -16 smog within 3 tiles.',
  },
  playground: {
    label: 'Playground', icon: '🛝', smog: -28, landValue: 30, radius: 3, paved: false,
    summary: 'Swings, slide, climbing frame and sandpit under shade trees. Family favourite: +30 land value, -28 smog within 3 tiles.',
  },
  sports: {
    label: 'Sports Courts', icon: '🏀', smog: -22, landValue: 26, radius: 4, paved: false,
    summary: 'Fenced ball courts and a running track. Draws from further: +26 land value, -22 smog within 4 tiles.',
  },
  market_square: {
    label: 'Market Square', icon: '🎪', smog: -12, landValue: 32, radius: 3, paved: true,
    summary: 'Paved square of striped market stalls and crates. Lively: +32 land value, -12 smog within 3 tiles.',
  },
  beach_boardwalk: {
    label: 'Beach Boardwalk', icon: '🏖️', smog: -18, landValue: 22, radius: 4, paved: false,
    summary: 'Golden sand beachfront with cedar boardwalk, umbrellas, lifeguard tower, pier & coastal tourism and happier citizens (+22 land value, +6 coastal bonus = +28 on the shore, radius 4).',
  },
};

export const PARK_STYLES: readonly ParkStyle[] = ['classic', 'garden', 'town_square', 'playground', 'sports', 'market_square', 'beach_boardwalk'];

/** Style of a park tile (undefined = classic). */
export function parkStyleOf(t: { parkStyle?: ParkStyle }): ParkStyle {
  return t.parkStyle ?? 'classic';
}

export interface PlazaStyleDef {
  id: PlazaStyle;
  label: string;
  icon: string;
  revenueBonusPct: number;
  landValueBonus: number;
  summary: string;
}

export const PLAZA_STYLE_DEFS: Record<PlazaStyle, PlazaStyleDef> = {
  cobble_plaza: {
    id: 'cobble_plaza',
    label: 'Cobblestone Plaza',
    icon: '🧱',
    revenueBonusPct: 12,
    landValueBonus: 10,
    summary: 'Car-free European cobblestone promenade with trees, café tables, benches & road-edge bollards (+12% adjacent shop revenue).',
  },
  night_market_street: {
    id: 'night_market_street',
    label: 'Night Market Street',
    icon: '🏮',
    revenueBonusPct: 25,
    landValueBonus: 14,
    summary: 'Lantern-lit night market street with food stalls, overhead string lights & street performers (+25% shop & dining revenue).',
  },
  cafe_promenade: {
    id: 'cafe_promenade',
    label: 'Café Promenade',
    icon: '☕',
    revenueBonusPct: 18,
    landValueBonus: 15,
    summary: 'Sunny terracotta terrace with striped awnings, bistro seating, string lights & street buskers (+18% hospitality & shop revenue).',
  },
};

export const PLAZA_STYLES: readonly PlazaStyle[] = ['cobble_plaza', 'night_market_street', 'cafe_promenade'];

export function plazaStyleOf(t: { plazaStyle?: PlazaStyle }): PlazaStyle {
  return t.plazaStyle ?? 'cobble_plaza';
}

export interface CanalStyleDef {
  id: 'venetian' | 'dutch' | 'modern';
  label: string;
  icon: string;
  summary: string;
}

export const CANAL_STYLE_DEFS: Record<'venetian' | 'dutch' | 'modern', CanalStyleDef> = {
  venetian: {
    id: 'venetian',
    label: 'Venetian Stone',
    icon: '🛶',
    summary: 'Carved Istrian stone embankments, striped mooring poles & Venetian gondolas.',
  },
  dutch: {
    id: 'dutch',
    label: 'Dutch Brick',
    icon: '🌷',
    summary: 'Warm terracotta canal masonry, cast-iron railings & glass-top canal cruisers.',
  },
  modern: {
    id: 'modern',
    label: 'Modern Waterfront',
    icon: '🚤',
    summary: 'Clean concrete seawall curbing & sleek modern commuter water buses.',
  },
};

export const CANAL_STYLES: readonly ('venetian' | 'dutch' | 'modern')[] = ['venetian', 'dutch', 'modern'];

export interface ParkCapStyleDef {
  id: ParkCapStyle;
  label: string;
  icon: string;
  landValueBonus: number;
  summary: string;
}

export const PARK_CAP_STYLE_DEFS: Record<ParkCapStyle, ParkCapStyleDef> = {
  meadow: {
    id: 'meadow',
    label: 'Greenway Meadow',
    icon: '🌿',
    landValueBonus: 18,
    summary: 'Rolling grassy park lid with winding footpaths, wildflower beds & shade trees bridging over sunken expressways.',
  },
  promenade: {
    id: 'promenade',
    label: 'Cycle Promenade',
    icon: '🚴',
    landValueBonus: 20,
    summary: 'Linear park cap with protected green bikeway, jogging path, pergolas & warm pedestrian street lamps.',
  },
  plaza_garden: {
    id: 'plaza_garden',
    label: 'Civic Terrace',
    icon: '🏛️',
    landValueBonus: 24,
    summary: 'Architectural civic deck with sunken planters, timber pergola pavilion, benches & night floodlights.',
  },
};

export const PARK_CAP_STYLES: readonly ParkCapStyle[] = ['meadow', 'promenade', 'plaza_garden'];

export function parkCapStyleOf(t: { parkCapStyle?: ParkCapStyle }): ParkCapStyle {
  return t.parkCapStyle ?? 'meadow';
}

/** trafficLoad (0-100) at or above which a road counts as congested. Shared by the city report, overlays and advisors. */
export const CONGESTED_TRAFFIC_LOAD = 70;

export const ROAD_STYLE_DEFS: Record<RoadStyle, RoadStyleDef> = {
  street: {
    id: 'street',
    label: 'Small 2-Lane Road',
    shortLabel: 'Small Rd',
    bridgeLabel: 'Concrete Girder Bridge',
    icon: '▫️',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 1,
    stoneCost: 1,
    goldCost: 0,
    bridgeWoodCost: 4,
    bridgeStoneCost: 3,
    bridgeGoldCost: 0,
    speedMult: 1.6,
    capacityCap: 1.15,
    lvBonus: 2,
    pollDelta: 0,
    metaBadge: '1.6× · 1🪵 1🪨 · Local',
    summary: 'Everyday compact 2-lane local street & girder bridge; re-click same style to widen Lv.1 → Lv.3.',
  },
  dirt: {
    id: 'dirt',
    label: 'Dirt Country Lane',
    shortLabel: 'Dirt',
    bridgeLabel: 'Timber Trestle Bridge',
    icon: '🛤️',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 1,
    stoneCost: 0,
    goldCost: 0,
    bridgeWoodCost: 3,
    bridgeStoneCost: 0,
    bridgeGoldCost: 0,
    speedMult: 1.28,
    capacityCap: 0.82,
    lvBonus: 0,
    pollDelta: 0,
    metaBadge: '1.28× · 1🪵 · Rural',
    summary: 'Low-cost packed-earth trail & timber trestle bridge; ideal for farms, lumber mills & frontier hamlets.',
  },
  cobble: {
    id: 'cobble',
    label: 'Cobble Heritage Street',
    shortLabel: 'Cobble',
    bridgeLabel: 'Stone Arch Bridge',
    icon: '🧱',
    defaultLevel: 1,
    minEra: 1,
    woodCost: 2,
    stoneCost: 1,
    goldCost: 0,
    bridgeWoodCost: 6,
    bridgeStoneCost: 4,
    bridgeGoldCost: 0,
    speedMult: 1.55,
    capacityCap: 1.0,
    lvBonus: 5,
    pollDelta: 0,
    metaBadge: '1.55× · +5 LV · Classic',
    summary: 'Dressed stone cobblestone street & arched masonry bridge; click existing cobble to widen Lv.1 → Lv.3.',
  },
  one_way: {
    id: 'one_way',
    label: 'One-Way Arterial',
    shortLabel: 'One-Way',
    bridgeLabel: 'One-Way Girder Span',
    icon: '➡️',
    defaultLevel: 2,
    minEra: 2,
    woodCost: 1,
    stoneCost: 2,
    goldCost: 1,
    bridgeWoodCost: 4,
    bridgeStoneCost: 5,
    bridgeGoldCost: 2,
    speedMult: 1.78,
    capacityCap: 1.65,
    lvBonus: 1,
    pollDelta: 1,
    metaBadge: '1.78× · Directional · -35% Wait',
    summary: 'Directional street following drag vector (click again to reverse); cuts intersection signal delay by 35%.',
  },
  tree_avenue: {
    id: 'tree_avenue',
    label: 'Tree-Lined Avenue',
    shortLabel: 'Avenue',
    bridgeLabel: 'Parkway Stone Bridge',
    icon: '🌳',
    defaultLevel: 2,
    minEra: 1,
    woodCost: 3,
    stoneCost: 2,
    goldCost: 2,
    bridgeWoodCost: 6,
    bridgeStoneCost: 5,
    bridgeGoldCost: 3,
    speedMult: 1.72,
    capacityCap: 1.7,
    lvBonus: 12,
    pollDelta: -10,
    metaBadge: '1.72× · +12 LV · -10 Smog',
    summary: 'Planted boulevard median & sidewalk canopy trees scrubbing nearby smog and lifting residential Land Value.',
  },
  bike_green: {
    id: 'bike_green',
    label: 'Bike-Lane Green Street',
    shortLabel: 'Bike',
    bridgeLabel: 'Greenway Cycle Bridge',
    icon: '🚲',
    defaultLevel: 2,
    minEra: 1,
    woodCost: 2,
    stoneCost: 2,
    goldCost: 2,
    bridgeWoodCost: 5,
    bridgeStoneCost: 5,
    bridgeGoldCost: 2,
    speedMult: 1.68,
    capacityCap: 1.6,
    lvBonus: 9,
    pollDelta: -8,
    metaBadge: '1.68× · -22% Cars · Eco',
    summary: 'Protected emerald cycle lanes & rain bioswales cutting car congestion -22% and boosting walker speed.',
  },
  bus_tram: {
    id: 'bus_tram',
    label: 'Bus & Streetcar Boulevard',
    shortLabel: 'Transit',
    bridgeLabel: 'Transit Rail Viaduct',
    icon: '🚋',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 3,
    stoneCost: 4,
    goldCost: 4,
    bridgeWoodCost: 7,
    bridgeStoneCost: 7,
    bridgeGoldCost: 5,
    speedMult: 1.85,
    capacityCap: 2.35,
    lvBonus: 8,
    pollDelta: -4,
    metaBadge: '2.25× Bus · +Transit · Age II+',
    summary: 'Crimson bus-only lanes & embedded streetcar rails boosting Bus & emergency dispatch speed to 2.25× (Age II+).',
  },
  bus_lane: {
    id: 'bus_lane',
    label: 'Bus-Lane Street',
    shortLabel: 'Bus Lane',
    bridgeLabel: 'Bus-Lane Stone Bridge',
    icon: '🚌',
    defaultLevel: 2,
    minEra: 2,
    woodCost: 2,
    stoneCost: 3,
    goldCost: 2,
    bridgeWoodCost: 5,
    bridgeStoneCost: 6,
    bridgeGoldCost: 3,
    speedMult: 1.1,
    capacityCap: 1.15,
    lvBonus: 3,
    pollDelta: 0,
    metaBadge: 'Street cap · Buses skip jams',
    summary: 'Street with a painted red bus lane each side: cars queue like a normal street, but buses and trams ignore congestion.',
  },
  avenue_4lane: {
    id: 'avenue_4lane',
    label: '4-Lane Grand Boulevard',
    shortLabel: '4-Lane Blvd',
    bridgeLabel: '4-Lane Arch Viaduct',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 2,
    stoneCost: 5,
    goldCost: 4,
    bridgeWoodCost: 5,
    bridgeStoneCost: 9,
    bridgeGoldCost: 5,
    speedMult: 1.95,
    capacityCap: 2.7,
    lvBonus: 6,
    pollDelta: 2,
    metaBadge: '1.95× · 2.7× Cap · Turn Bays',
    summary: 'Divided 4-lane metropolitan boulevard with landscaped stone median, double-arm lamps & dedicated turn bays.',
  },
  highway: {
    id: 'highway',
    label: 'Expressway Highway',
    shortLabel: 'Hwy',
    bridgeLabel: 'Cable-Stayed Suspension Bridge',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 2,
    stoneCost: 6,
    goldCost: 6,
    bridgeWoodCost: 6,
    bridgeStoneCost: 10,
    bridgeGoldCost: 8,
    speedMult: 2.35,
    capacityCap: 3.2,
    lvBonus: -6,
    pollDelta: 8,
    metaBadge: '2.35× Speed · Max Cap · Age II+',
    summary: 'Multi-lane concrete-barrier expressway & cable-stayed suspension bridge built for heavy inter-city speed (Age II+).',
  },
  highway_elevated: {
    id: 'highway_elevated',
    label: '2-Tile Elevated Highway',
    shortLabel: 'El-Hwy 2x',
    bridgeLabel: 'Twin-Deck Suspension Span',
    icon: '🛣️',
    defaultLevel: 3,
    minEra: 2,
    woodCost: 4,
    stoneCost: 10,
    goldCost: 10,
    bridgeWoodCost: 8,
    bridgeStoneCost: 14,
    bridgeGoldCost: 12,
    speedMult: 2.65,
    capacityCap: 4.4,
    lvBonus: -8,
    pollDelta: 9,
    metaBadge: '2.65× · Grade-Separated · Age II+',
    summary: '2-tile-wide dual-carriageway elevated highway on concrete pylons spanning cleanly over surface streets & rails.',
  },
};

export function getEffectiveRoadStyle(t: { roadStyle?: RoadStyle }): RoadStyle {
  return t.roadStyle ?? 'cobble';
}

/**
 * True for any piece of the motorway network: a surface expressway (or highway bridge), an elevated highway deck,
 * an on-ramp or an interchange. Used by highway services and regional motorway links.
 */
export function isHighwayTile(
  t: {
    structure: StructureType;
    roadStyle?: RoadStyle;
    sunkenHighway?: boolean;
    elevatedDeck?: { kind: 'highway' | 'el_rail' | 'hsr' };
  } | undefined
): boolean {
  if (!t) return false;
  if (t.sunkenHighway) return true;
  if (t.elevatedDeck?.kind === 'highway') return true;
  if (t.structure === 'highway_ramp' || t.structure === 'highway_interchange') return true;
  if (t.structure === 'road' || t.structure === 'bridge' || t.structure === 'drawbridge') {
    const st = getEffectiveRoadStyle(t);
    return st === 'highway' || st === 'highway_elevated';
  }
  return false;
}

/** True when `t` carries a High-Speed Bullet Rail (Shinkansen / TGV) elevated viaduct deck. */
export function isHsrDeck(
  t: { elevatedDeck?: { kind: string; isRamp?: boolean } } | undefined
): boolean {
  return Boolean(t?.elevatedDeck && t.elevatedDeck.kind === 'hsr');
}

/** A plain at-grade expressway tile: a ground road in the highway style, with no deck, tunnel or overpass. */
export function isGroundExpressway(t: Tile | undefined): boolean {
  return Boolean(
    t &&
      t.structure === 'road' &&
      t.roadStyle === 'highway' &&
      !t.hasOverpass &&
      !t.elevatedDeck &&
      !t.isTunnel &&
      !t.tunnelTube &&
      t.elevation > 0
  );
}

/**
 * The axis an expressway overpass carries the highway along (the street or rail under it runs on the other axis),
 * from the drag direction stored in roadDir. Null when the tile is not a straight expressway overpass.
 */
export function overpassAxis(t: Tile | undefined): 'NS' | 'EW' | null {
  if (!t || !t.hasOverpass || t.structure !== 'road' || t.roadStyle !== 'highway' || t.isTunnel || t.tunnelTube) return null;
  if (t.roadDir === 0 || t.roadDir === 4) return 'NS';
  if (t.roadDir === 2 || t.roadDir === 6) return 'EW';
  return null;
}

/**
 * An expressway overpass dragged diagonally (odd roadDir). The highway runs on its diagonal arms over the street or rail,
 * which uses the orthogonal arms underneath. overpassAxis is null for these.
 */
export function isDiagonalOverpass(t: Tile | undefined): boolean {
  if (!t || !t.hasOverpass || t.structure !== 'road' || t.roadStyle !== 'highway' || t.isTunnel || t.tunnelTube) return false;
  return t.roadDir === 1 || t.roadDir === 3 || t.roadDir === 5 || t.roadDir === 7;
}

/**
 * True when `t` carries a Viaduct Station: a straight Elevated Rail deck tile with the `viaductHalt` marker. It counts as
 * a train station wherever the sim looks for one, whatever is beneath the deck (a street, a plaza, track or open ground).
 */
export function isViaductStation(
  t: { viaductHalt?: boolean; elevatedDeck?: { kind: string; isRamp?: boolean; curveGeom?: unknown; diagEdges?: number } } | undefined
): boolean {
  const d = t?.elevatedDeck;
  return Boolean(t?.viaductHalt && d && d.kind === 'el_rail' && !d.isRamp && !d.curveGeom && !d.diagEdges);
}

export function hasSubwayStation(
  t: { structure: StructureType; buildProgress: number; hasSubwayStation?: boolean } | undefined
): boolean {
  return Boolean(t && (t.hasSubwayStation || (t.structure === 'metro_station' && t.buildProgress >= 80)));
}

export function hasWaterConduit(
  t: { structure: StructureType; buildProgress: number; waterPipe?: boolean } | undefined
): boolean {
  return Boolean(t && (t.waterPipe || (t.structure === 'aqueduct' && t.buildProgress >= 80)));
}

export function isWaterPipeEra(era: EraId): boolean {
  return era >= 3;
}

export const ZONE_META: Record<
  Exclude<ZoneCategory, 'none'>,
  { label: string; short: string; fill: string; stroke: string; solid: string }
> = {
  residential: {
    label: 'Residential Zone',
    short: 'Res',
    fill: 'rgba(34, 197, 94, 0.3)',
    stroke: '#4ade80',
    solid: '#22c55e',
  },
  commercial: {
    label: 'Commercial Zone',
    short: 'Com',
    fill: 'rgba(56, 189, 248, 0.3)',
    stroke: '#7dd3fc',
    solid: '#38bdf8',
  },
  industrial: {
    label: 'Industrial Zone',
    short: 'Ind',
    fill: 'rgba(245, 158, 11, 0.3)',
    stroke: '#fcd34d',
    solid: '#f59e0b',
  },
  mixed: {
    label: 'Mixed-Use',
    short: 'MU',
    fill: 'rgba(20, 184, 166, 0.34)',
    stroke: '#2dd4bf',
    solid: '#14b8a6',
  },
};

export function getStructureZoneCategory(st: StructureType): ZoneCategory {
  if (st === 'shophouse' || st === 'mixed_block' || st === 'mixed_tower') {
    return 'mixed';
  }
  if (st === 'house' || st === 'townhouse' || st === 'villa' || st === 'apartment') {
    return 'residential';
  }
  if (
    st === 'market' ||
    st === 'tavern' ||
    st === 'bistro' ||
    st === 'grocer' ||
    st === 'taproom' ||
    st === 'cocktail_bar' ||
    st === 'boutique_arcade' ||
    st === 'department_store' ||
    st === 'business_park' ||
    st === 'showroom' ||
    st === 'data_center' ||
    st === 'bank' ||
    st === 'emporium' ||
    st === 'office_tower'
  ) {
    return 'commercial';
  }
  if (
    st === 'lumber_camp' ||
    st === 'mine' ||
    st === 'coal_mine' ||
    st === 'oil_derrick' ||
    st === 'refinery' ||
    st === 'hunting_lodge' || // [feat-resource-deposits-fish-game] a resource camp, like the Lumber Mill
    st === 'fishing_wharf' || // [feat-phase3-buildings] coastal seafood extractor
    st === 'cannery' || // [feat-phase3-buildings] industrial seafood & food processor
    st === 'forge' ||
    st === 'workshop' ||
    st === 'warehouse' ||
    st === 'factory' ||
    st === 'food_plant' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant' ||
    st === 'electronics_plant' ||
    st === 'logistics_hub' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab' ||
    st === 'sawmill' ||
    st === 'paper_mill' ||
    st === 'ore_extractor' ||
    st === 'grand_bakery' ||
    st === 'printing_press_works' ||
    st === 'mega_gigafactory'
  ) {
    return 'industrial';
  }
  return 'none';
}

/**
 * RCI structures that zoned land can grow and that may therefore be replaced when their lot is rezoned or
 * re-tiered. Shared by the AI redevelopment pass (civAi) and the player's zone tool gate (engine canZoneTile)
 * so the two can't drift apart.
 */
export const ZONE_REDEVELOPABLE_STRUCTURES: ReadonlySet<StructureType> = new Set<StructureType>([
  'house',
  'townhouse',
  'villa',
  'apartment',
  'shophouse',
  'mixed_block',
  'mixed_tower',
  'market',
  'tavern',
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'business_park',
  'showroom',
  'data_center',
  'bank',
  'emporium',
  'office_tower',
  'grand_hotel',
  'izakaya_alley',
  'jazz_club',
  'pool_hall',
  'card_room',
  'gay_bar',
  'rooftop_bar',
  'karaoke_tower',
  'farm',
  // Zoned agri-food Tier-2 granaries must stay redevelopable so promotion/rezoning can replace them.
  // Candidates only ever come from zoned tiles, so civic granaries on unzoned land are never torn down.
  'granary',
  'lumber_camp',
  'mine',
  'workshop',
  'forge',
  'warehouse',
  'factory',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  'steel_mill',
  'semiconductor_fab',
]);

export function getStructureDensityTier(st: StructureType): ZoneDensity {
  if (
    st === 'apartment' ||
    st === 'mixed_tower' ||
    st === 'loft_apartments' ||
    st === 'emporium' ||
    st === 'department_store' ||
    st === 'data_center' ||
    st === 'karaoke_tower' ||
    st === 'factory' ||
    st === 'office_tower' ||
    st === 'electronics_plant' ||
    st === 'pharma_lab' ||
    st === 'auto_plant' ||
    st === 'steel_mill' ||
    st === 'semiconductor_fab' ||
    st === 'grand_bakery' ||
    st === 'printing_press_works' ||
    st === 'mega_gigafactory' ||
    st === 'neon_casino' ||
    st === 'nightclub'
  ) {
    return 3;
  }
  if (
    st === 'townhouse' ||
    st === 'mixed_block' ||
    st === 'villa' ||
    st === 'bank' ||
    st === 'taproom' ||
    st === 'cocktail_bar' ||
    st === 'boutique_arcade' ||
    st === 'business_park' ||
    st === 'showroom' ||
    st === 'grand_hotel' ||
    st === 'card_room' ||
    st === 'rooftop_bar' ||
    st === 'cabaret_theater' ||
    st === 'night_market' ||
    st === 'warehouse' ||
    st === 'logistics_hub' ||
    st === 'forge' ||
    st === 'food_plant' ||
    st === 'cannery' ||
    st === 'sawmill' ||
    st === 'paper_mill' ||
    st === 'ore_extractor' ||
    st === 'brewery' ||
    st === 'furniture_mill' ||
    st === 'textile_plant'
  ) {
    return 2;
  }
  return 1;
}

export interface DepartmentBudgetDef {
  id: DepartmentBudgetId;
  label: string;
  icon: string;
  summary: string;
}

export const DEPARTMENT_BUDGET_DEFS: readonly DepartmentBudgetDef[] = [
  {
    id: 'roadsTransit',
    label: 'Roads & Transit',
    icon: '🚌',
    summary: 'Scales street capacity, transit coverage radius & road maintenance (50%–150%).',
  },
  {
    id: 'firePolice',
    label: 'Fire & Safety',
    icon: '🚒',
    summary: 'Scales Fire Station & Police Precinct protection radius and crime/fire suppression (50%–150%).',
  },
  {
    id: 'educationHealth',
    label: 'Schools & Health',
    icon: '🎓',
    summary: 'Scales School/University education reach, Hospital clinic aura & civic health (50%–150%).',
  },
  {
    id: 'utilities',
    label: 'Water & Power',
    icon: '⚡',
    summary: 'Scales Power Works output, Recycling waste scrubbing & Aqueduct/Water Main upkeep (50%–150%).',
  },
];

export function createDefaultBudget(): DepartmentBudget {
  return {
    roadsTransit: 100,
    firePolice: 100,
    educationHealth: 100,
    utilities: 100,
  };
}

export function getDepartmentBudgetMult(
  civ: Pick<Civilization, 'budget'> | undefined,
  dept: DepartmentBudgetId,
  /** [review-fix] The one service asking (police vs fire, education vs health); omitted = both sliders averaged. */
  service?: ServiceFundingId
): number {
  const rawPct = civ?.budget?.[dept];
  const pct = typeof rawPct === 'number' && Number.isFinite(rawPct) ? rawPct : 100;
  // [feat-budget-emergency]
  // Per-service funding sliders (sim/budget.ts) scale the department on top; a civ without sliders is unchanged.
  const fundMult = serviceFundingDeptMult(civ as Pick<Civilization, 'serviceFunding'> | undefined, dept, service);
  if (fundMult !== 1) return Math.max(0.25, Math.min(1.75, Math.max(0.5, Math.min(1.5, pct / 100)) * fundMult));
  // [/feat-budget-emergency]
  return Math.max(0.5, Math.min(1.5, pct / 100));
}

/** Reach a paid service Upgrade adds per level above 1 (serviceCapacity.ts): Lv2 = 1.25x, Lv3 = 1.5x, Lv4 = 1.75x. */
export const SERVICE_RADIUS_GROWTH_PER_LEVEL = 0.25;

/** Reference base footprint area for lot-scaling ratios (fixed multi-tile base area, 4 for 2x2-minimum complexes, 2 for 2x1 freight depots, else 1). */
export function lotBaseArea(st: StructureType): number {
  const fixed = getFixedMultiTileDims(st);
  if (fixed) return Math.max(1, fixed.w * fixed.h);
  if (isMultiTile2x2(st)) return 4;
  if (st === 'freight_depot') return 2;
  return 1;
}

export function lotAreaRatio(st: StructureType, w = 1, h = 1): number {
  const area = Math.max(1, Math.round(w)) * Math.max(1, Math.round(h));
  return Math.max(1, area / lotBaseArea(st));
}

/**
 * Capacity / throughput multiplier for a multi-tile civic, utility, or transit complex (`w x h`).
 * Scales generously relative to placement cost (`1 + (r - 1) * 0.85`), e.g. 2x2 = 3.55x, 3x3 = 7.80x, 4x4 = 13.75x.
 */
export function lotCapacityMult(st: StructureType, w = 1, h = 1): number {
  const r = lotAreaRatio(st, w, h);
  return r <= 1 ? 1 : 1 + (r - 1) * 0.85;
}

/**
 * Coverage / catchment radius multiplier for a multi-tile civic, utility, or transit complex (`w x h`).
 * 1x1 = 1.00x, 2x2 = 1.24x, 3x3 = 1.48x, 4x4 = 1.72x.
 */
export function lotRadiusMult(st: StructureType, w = 1, h = 1): number {
  const r = lotAreaRatio(st, w, h);
  return r <= 1 ? 1 : 1 + 0.24 * (Math.sqrt(r) - 1);
}

/** Squared Euclidean distance from tile `(tx, ty)` to the `[ox..ox+w-1, oy..oy+h-1]` multi-tile footprint. */
export function distSqToFootprint(
  tx: number,
  ty: number,
  ox: number,
  oy: number,
  w = 1,
  h = 1
): number {
  const x1 = ox + Math.max(1, w) - 1;
  const y1 = oy + Math.max(1, h) - 1;
  const dx = tx < ox ? ox - tx : tx > x1 ? tx - x1 : 0;
  const dy = ty < oy ? oy - ty : ty > y1 ? ty - y1 : 0;
  return dx * dx + dy * dy;
}

export function withinFootprintRadius(
  tx: number,
  ty: number,
  ox: number,
  oy: number,
  w: number,
  h: number,
  r: number
): boolean {
  return distSqToFootprint(tx, ty, ox, oy, w, h) <= r * r;
}

export function getStructureServiceRadius(
  st: StructureType,
  civ?: Pick<Civilization, 'budget'>,
  level: number = 1,
  lotW: number = 1,
  lotH: number = 1
): number | null {
  const lv = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(level || 1)));
  const grow = 1 + SERVICE_RADIUS_GROWTH_PER_LEVEL * (lv - 1);
  const transitGrow = 1 + 0.18 * (lv - 1);
  const rMult = lotRadiusMult(st, lotW, lotH);
  const transitDept = getDepartmentBudgetMult(civ, 'roadsTransit');
  switch (st) {
    case 'hospital': // [review-fix] own slider
      return Math.max(6, Math.round(10 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'neighborhood_clinic':
      return Math.max(5, Math.round(7 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'medical_research_center':
      return Math.max(10, Math.round(15 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'emergency_ops_center':
      return Math.max(10, Math.round(16 * getDepartmentBudgetMult(civ, 'firePolice') * grow * rMult));
    case 'fire_aviation_base':
      return Math.max(12, Math.round(20 * getDepartmentBudgetMult(civ, 'firePolice', 'fire') * grow * rMult));
    case 'police_hq':
      return Math.max(11, Math.round(18 * getDepartmentBudgetMult(civ, 'firePolice', 'police') * grow * rMult));
    case 'cemetery':
      return Math.max(8, Math.round(12 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'crematorium':
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'homeless_shelter':
      return Math.max(7, Math.round(11 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'prison':
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'firePolice', 'police') * grow * rMult));
    case 'rehab_center':
      return Math.max(7, Math.round(12 * getDepartmentBudgetMult(civ, 'educationHealth', 'health') * grow * rMult));
    case 'emergency_shelter':
      return Math.max(10, Math.round(16 * getDepartmentBudgetMult(civ, 'firePolice') * grow * rMult));
    case 'fire_station': // [review-fix] own slider
      return Math.max(6, Math.round(12 * getDepartmentBudgetMult(civ, 'firePolice', 'fire') * grow * rMult));
    case 'police_station':
    case 'courthouse':
    case 'citadel': // [review-fix] own slider
      return Math.max(6, Math.round(12 * getDepartmentBudgetMult(civ, 'firePolice', 'police') * grow * rMult));
    case 'school': // [review-fix] own slider
      return Math.max(6, Math.round(10 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'high_school': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'academy': // [review-fix] own slider
      return Math.max(8, Math.round(13 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'library': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'science_hall': // [review-fix] own slider
      return Math.max(9, Math.round(15 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'lecture_hall': // [review-fix] own slider
      return Math.max(8, Math.round(14 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'campus_dorm':
      return Math.max(5, Math.round(8 * rMult));
    case 'student_union':
      return Math.max(5, Math.round(7 * rMult));
    case 'campus_chapel':
      return Math.max(5, Math.round(7 * rMult));
    case 'campus_quad':
      return Math.max(4, Math.round(5 * rMult));
    case 'campus_field':
      return Math.max(5, Math.round(6 * rMult));
    case 'university': // [review-fix] own slider
      return Math.max(11, Math.round(18 * getDepartmentBudgetMult(civ, 'educationHealth', 'education') * grow * rMult));
    case 'park':
      return Math.max(3, Math.round(3 * rMult));
    case 'shrine':
    case 'post_office':
      return Math.max(4, Math.round(4 * rMult));
    case 'war_memorial': // [feat-war-economy] reach of its happiness (sim/war/warMemorial.ts); fixed, not funded
      return WAR_MEMORIAL_RADIUS;
    case 'amphitheater':
      return Math.max(5, Math.round(5 * rMult));
    case 'mage_tower':
      return Math.max(8, Math.round(8 * rMult));
    case 'mayors_manor':
      return Math.max(7, Math.round(7 * rMult));
    case 'mayors_statue':
      return Math.max(5, Math.round(5 * rMult));
    case 'sovereign_monument':
      return Math.max(12, Math.round(SOVEREIGN_MONUMENT_RADIUS * rMult));
    case 'commemorative_plaza':
      return Math.max(7, Math.round(8 * rMult));
    case 'hydro_dam':
      return Math.max(6, Math.round(7 * rMult));
    case 'stadium':
    case 'arena':
      return Math.max(8, Math.round(8 * rMult));
    case 'opera_house':
      return Math.max(10, Math.round(10 * rMult));
    case 'botanical_dome':
      return Math.max(9, Math.round(9 * rMult));
    case 'botanical_conservatory':
      return Math.max(7, Math.round(7 * rMult));
    case 'aquatics_center':
      return Math.max(7, Math.round(7 * rMult));
    case 'ski_resort':
    case 'thermal_spa':
    case 'hilltop_observatory':
    case 'embassy':
    case 'convention_center':
      return Math.max(6, Math.round(6 * rMult));
    case 'broadcast_tower':
      return Math.max(12, Math.round(14 * rMult));
    case 'cell_tower':
      return Math.max(9, Math.round(11 * grow * rMult));
    case 'fiber_hub':
      return Math.max(12, Math.round(15 * grow * rMult));
    case 'early_warning_radar':
      return 20;
    case 'tsunami_buoy':
      return 24;
    case 'tidal_surge_barrier':
      return 10;
    case 'cinema':
    case 'public_bathhouse':
      return Math.max(4, Math.round(4 * rMult));
    case 'metro_station':
    case 'train_station':
      return Math.max(6, Math.round(6 * transitDept * transitGrow * rMult));
    case 'grand_central':
      return Math.max(8, Math.round(8 * transitDept * transitGrow * rMult));
    case 'grand_central_hall':
      return Math.max(10, Math.round(10 * transitDept * transitGrow * rMult));
    case 'transit_hub':
      return Math.max(8, Math.round(8 * transitDept * transitGrow * rMult));
    case 'ferry_transit_hub':
      return Math.max(7, Math.round(7 * transitDept * transitGrow * rMult));
    case 'gondola_station':
    case 'funicular_station':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'bike_share_dock':
      return Math.max(6, Math.round(6 * transitGrow * rMult));
    case 'transit_depot':
      return Math.max(4, Math.round(4 * transitDept * transitGrow * rMult));
    case 'ferry_terminal':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'parking_garage':
      return Math.max(4, Math.round(4 * transitGrow * rMult));
    case 'freight_depot':
      return Math.max(6, Math.round(6 * transitGrow * rMult));
    case 'airdock':
      return Math.max(5, Math.round(5 * transitDept * transitGrow * rMult));
    case 'spaceport':
      return Math.max(7, Math.round(7 * rMult));
    case 'watchtower':
      return Number((6.5 * rMult).toFixed(1));
    default:
      return null;
  }
}

export interface DeityAspectDef {
  id: DeityAspectId;
  name: string;
  title: string;
  icon: string;
  color: string;
  favoredWonder: MegaWonderId;
  summary: string;
  perks: [string, string, string];
}

export const DEITY_ASPECT_ORDER: readonly DeityAspectId[] = [
  'sun_architect',
  'ocean_sovereign',
  'forge_titan',
  'verdant_shepherd',
];

export const DEITY_ASPECT_DEFS: Record<DeityAspectId, DeityAspectDef> = {
  sun_architect: {
    id: 'sun_architect',
    name: 'Sun Architect',
    title: 'Keeper of Dawn & Monuments',
    icon: '☀️',
    color: '#f59e0b',
    favoredWonder: 'solar_colossus',
    summary: 'Accelerates Faith generation, Knowledge research, and rapid monument construction.',
    perks: [
      'Tier I: +15% Faith, +12% Knowledge, +15% Build Speed & -20% Solar Colossus cost',
      'Tier II: +23% Faith, +18% Knowledge & +20% Build Speed',
      'Tier III: +31% Faith, +24% Knowledge & +25% Build Speed',
    ],
  },
  ocean_sovereign: {
    id: 'ocean_sovereign',
    name: 'Ocean Sovereign',
    title: 'Lord of Tides & Maritime Trade',
    icon: '🔱',
    color: '#38bdf8',
    favoredWonder: 'poseidon_harbor',
    summary: 'Supercharges Cargo Seaport exports, Ferry transit speed, and coastal civic vitality.',
    perks: [
      'Tier I: +22% Seaport Export Gold, +25% Ferry Speed, +3 Civic Health & -20% Poseidon Grand Harbor cost',
      'Tier II: +32% Seaport Export Gold, +35% Ferry Speed & +4 Civic Health',
      'Tier III: +42% Seaport Export Gold, +45% Ferry Speed & +5 Civic Health',
    ],
  },
  forge_titan: {
    id: 'forge_titan',
    name: 'Forge Titan',
    title: 'Master of Industry & Bastions',
    icon: '⚒️',
    color: '#fb7185',
    favoredWonder: 'titan_foundry',
    summary: 'Boosts industrial Goods production, fortification resilience, and martial prowess.',
    perks: [
      'Tier I: +16% Goods Output, +15% Fort HP, +12% Combat Attack & -20% Titan Forge-Pantheon cost',
      'Tier II: +24% Goods Output, +23% Fort HP & +18% Combat Attack',
      'Tier III: +32% Goods Output, +31% Fort HP & +24% Combat Attack',
    ],
  },
  verdant_shepherd: {
    id: 'verdant_shepherd',
    name: 'Verdant Shepherd',
    title: 'Guardian of Harvests & Clean Skies',
    icon: '🌿',
    color: '#34d399',
    favoredWonder: 'world_tree_sanctum',
    summary: 'Multiplies farm harvests, eases the harm smog does to health, and elevates population growth & Health.',
    perks: [
      'Tier I: +18% Harvest, +14% Pop Growth, smog harms health 20% less, +6 Civic Health & -20% World-Tree Sanctum cost',
      'Tier II: +26% Harvest, +20% Pop Growth, smog harms health 26% less & +8 Civic Health',
      'Tier III: +34% Harvest, +26% Pop Growth, smog harms health 31% less & +10 Civic Health',
    ],
  },
};

export function getLandmarkUnlockStatus(
  state: Pick<WorldContext, 'tiles' | 'transitLines' | 'infiniteMana'>,
  civ: Civilization,
  st: StructureType
): { unlocked: boolean; reason: string } {
  if (state.infiniteMana) {
    return { unlocked: true, reason: 'Unlocked (Infinite Mana Sandbox)' };
  }
  if (st === 'mayors_manor') {
    const ok = civ.era >= 2 && civ.population >= 80;
    return {
      unlocked: ok,
      reason: ok
        ? 'Milestone Met: Population ≥ 80 & Age II+'
        : `Requires Age II+ and 80+ Population (now ${civ.population}/80)`,
    };
  }
  if (st === 'mayors_statue') {
    const wins = Number.isFinite(civ.electionsWon) ? Math.max(0, Math.floor(civ.electionsWon!)) : 0;
    const app = Number.isFinite(civ.mayorApproval) ? Math.round(civ.mayorApproval!) : 65;
    const ok = wins >= 1 || app >= 75;
    return {
      unlocked: ok,
      reason: ok
        ? wins >= 1
          ? `Election Reward Met: ${wins} Election Won`
          : `Approval Reward Met: ${app}% Mayor Approval (≥ 75%)`
        : `Requires 75%+ Mayor Approval (now ${app}%) or 1 Election Won`,
    };
  }
  if (st === 'grand_central') {
    const lines = state.transitLines.filter((l) => l.civId === civ.id).length;
    const ok = civ.era >= 2 && lines >= 2;
    return {
      unlocked: ok,
      reason: ok
        ? `Milestone Met: ${lines} Active Transit Lines`
        : `Requires Age II+ and 2+ Active Transit Lines (now ${lines}/2)`,
    };
  }
  if (st === 'stock_exchange') {
    let finCount = 0;
    for (const row of state.tiles) {
      for (const t of row) {
        if (
          t.ownerCivId === civ.id &&
          t.buildProgress >= 100 &&
          isMultiTilePrimary(t) &&
          (t.structure === 'bank' ||
            t.structure === 'office_tower' ||
            t.structure === 'business_park' ||
            t.structure === 'data_center' ||
            t.structure === 'emporium' ||
            t.structure === 'department_store')
        ) {
          finCount++;
        }
      }
    }
    const ok = civ.era >= 2 && (civ.gold >= 220 || finCount >= 4);
    return {
      unlocked: ok,
      reason: ok
        ? 'Milestone Met: Thriving Financial Sector'
        : `Requires Age II+ and either 220🪙 Treasury or 4+ Banks/Offices (now ${finCount}/4)`,
    };
  }
  if (st === 'spaceport') {
    const ok = civ.era >= 3;
    return {
      unlocked: ok,
      reason: ok ? 'Milestone Met: Age III Metropolis' : 'Requires Age III: Metropolis',
    };
  }
  return { unlocked: true, reason: '' };
}

export interface OverlayDef {
  id: OverlayMode;
  label: string;
  shortcut: string;
  lowLabel: string;
  highLabel: string;
  gradient: string;
}

export const OVERLAY_DEFS: OverlayDef[] = [
  {
    id: 'none',
    label: 'Normal',
    shortcut: '0',
    lowLabel: '',
    highLabel: '',
    gradient: '',
  },
  {
    id: 'realms',
    label: 'Realms',
    shortcut: '1',
    lowLabel: 'Wilds',
    highLabel: 'Claimed',
    gradient: 'linear-gradient(90deg, #f59e0b, #38bdf8, #34d399)',
  },
  {
    id: 'zoning',
    label: 'Zones',
    shortcut: '',
    lowLabel: 'Res / Com / Ind (I)',
    highLabel: 'High Density (III)',
    gradient: 'linear-gradient(90deg, #22c55e, #38bdf8, #f59e0b)',
  },
  {
    id: 'fertility',
    label: 'Fertility',
    shortcut: '2',
    lowLabel: 'Barren',
    highLabel: 'Lush',
    gradient: 'linear-gradient(90deg, #78350f, #eab308, #22c55e)',
  },
  {
    id: 'resources',
    label: 'Resources',
    shortcut: '3',
    lowLabel: 'Timber (fish = teal)',
    highLabel: 'Gold/Stone (coal, oil = dark)',
    gradient: 'linear-gradient(90deg, #15803d, #94a3b8, #facc15)',
  },
  {
    id: 'faith',
    label: 'Blessings',
    shortcut: '4',
    lowLabel: 'Secular',
    highLabel: 'Sacred Aura',
    gradient: 'linear-gradient(90deg, #1e293b, #38bdf8, #fef08a)',
  },
  {
    id: 'threats',
    label: 'Threats',
    shortcut: '5',
    lowLabel: 'Calm',
    highLabel: 'Lava/Fire',
    gradient: 'linear-gradient(90deg, #0f766e, #f97316, #ef4444)',
  },
  {
    id: 'civic',
    label: 'Civic',
    shortcut: '6',
    lowLabel: 'Plague/Dry',
    highLabel: 'Irrigated',
    gradient: 'linear-gradient(90deg, #991b1b, #0ea5e9, #34d399)',
  },
  {
    id: 'trade',
    label: 'Trade',
    shortcut: '7',
    lowLabel: 'Local',
    highLabel: 'Imperial Web',
    gradient: 'linear-gradient(90deg, #64748b, #f59e0b, #a855f7)',
  },
  {
    id: 'traffic',
    label: 'Traffic',
    shortcut: '',
    lowLabel: 'Clear Street',
    highLabel: 'Heavy / Gridlock',
    gradient: 'linear-gradient(90deg, #22c55e, #eab308, #ef4444)',
  },
  {
    id: 'land_value',
    label: 'Land Val',
    shortcut: '',
    lowLabel: 'Low value',
    highLabel: 'Prime District',
    gradient: 'linear-gradient(90deg, #ad4d0f 0%, #c29438 38%, #29bdf5 62%, #a84dfa 100%)',
  },
  {
    id: 'utilities',
    label: 'Utilities',
    shortcut: '',
    lowLabel: 'No Road / Dry',
    highLabel: 'Road + Water + Power',
    gradient: 'linear-gradient(90deg, #ef4444, #eab308, #38bdf8, #22c55e)',
  },
  {
    id: 'noise',
    label: 'Noise',
    shortcut: '',
    lowLabel: 'Quiet Park',
    highLabel: 'Highway / Rail Roar',
    gradient: 'linear-gradient(90deg, #22c55e, #f59e0b, #ef4444)',
  },
  {
    id: 'services',
    label: 'Services',
    shortcut: '8',
    lowLabel: 'None · Far (violet)',
    highLabel: 'Full Strength',
    gradient: 'linear-gradient(90deg, #ef4444, #a855f7, #f97316, #eab308, #22c55e)',
  },
  {
    id: 'network_gaps',
    label: 'Gaps',
    shortcut: '',
    lowLabel: 'Dead-end road (amber)',
    highLabel: 'Building with no road (red)',
    gradient: 'linear-gradient(90deg, #f59e0b, #f59e0b 50%, #ef4444 50%, #ef4444)',
  },
  {
    id: 'tourism',
    label: 'Tourism',
    shortcut: '',
    lowLabel: 'Local Street',
    highLabel: 'Peak Sightseeing & Spend',
    gradient: 'linear-gradient(90deg, #0ea5e9, #f59e0b, #ec4899)',
  },
];

export interface MilitaryStanceDef {
  id: MilitaryStance;
  label: string;
  shortLabel: string;
  icon: string;
  summary: string;
}

export const MILITARY_STANCE_DEFS: Record<MilitaryStance, MilitaryStanceDef> = {
  guard: {
    id: 'guard',
    label: 'Guard Realm',
    shortLabel: 'Guard',
    icon: '🛡️',
    summary: 'Station troops at Citadels, Watchtowers, Gates & Barracks to protect borders and intercept monsters.',
  },
  rally: {
    id: 'rally',
    label: 'Hold Rally',
    shortLabel: 'Rally',
    icon: '🚩',
    summary: 'Form a tight defensive battle line around your active Rally Banner.',
  },
  assault: {
    id: 'assault',
    label: 'Siege Assault',
    shortLabel: 'Assault',
    icon: '⚔️',
    summary: 'Offensive war march! All combat regiments actively seek & besiege hostile rival cities and Mythic Bosses.',
  },
};

export interface MusterRoleDef {
  id: MusterRoleChoice;
  label: string;
  shortLabel: string;
  icon: string;
  foodCost: number;
  goldCost: number;
  squadSize: number;
  requiresStructure?: StructureType[];
  summary: string;
}

export const MUSTER_ROLE_ORDER: readonly MusterRoleChoice[] = [
  'auto',
  'soldier',
  'archer',
  'ranger',
  'cavalry',
  'sapper',
  'siege',
  'mage',
  'paladin',
  'warship',
];

export const MUSTER_ROLE_DEFS: Record<MusterRoleChoice, MusterRoleDef> = {
  auto: {
    id: 'auto',
    label: 'Smart Contextual Muster',
    shortLabel: 'Auto',
    icon: '✨',
    foodCost: 16,
    goldCost: 10,
    squadSize: 2,
    summary: 'Automatically trains Warships on water, Siege near Forges, Mages near Sanctums, or Archers & Cavalry.',
  },
  soldier: {
    id: 'soldier',
    label: 'Heavy Infantry Squad',
    shortLabel: 'Infantry',
    icon: '🗡️',
    foodCost: 14,
    goldCost: 8,
    squadSize: 2,
    summary: 'Trains 2 resilient melee Vanguard Soldiers to hold frontlines and storm enemy fortifications.',
  },
  archer: {
    id: 'archer',
    label: 'Longbow / Rifle Volleys',
    shortLabel: 'Archers',
    icon: '🏹',
    foodCost: 14,
    goldCost: 9,
    squadSize: 2,
    summary: 'Trains 2 ranged Archers (+35% range & damage when garrisoned on connected Walls, Gates, Towers, or Citadels).',
  },
  ranger: {
    id: 'ranger',
    label: 'Scout Skirmishers',
    shortLabel: 'Rangers',
    icon: '🎯',
    foodCost: 14,
    goldCost: 10,
    squadSize: 2,
    summary:
      'Trains 2 swift Scout Skirmishers (+35% damage vs Mythic Bosses & Raiders, rapid hill mobility, and rampart garrisoning).',
  },
  cavalry: {
    id: 'cavalry',
    label: 'Swift Lancer / Armor',
    shortLabel: 'Cavalry',
    icon: '🐎',
    foodCost: 18,
    goldCost: 12,
    squadSize: 1,
    summary: 'Trains fast hard-hitting Cavalry/Armor ideal for rapid interception and flanking raids.',
  },
  sapper: {
    id: 'sapper',
    label: 'Combat Engineers & Sappers',
    shortLabel: 'Sappers',
    icon: '🧨',
    foodCost: 15,
    goldCost: 13,
    squadSize: 2,
    requiresStructure: ['forge', 'barracks', 'citadel'],
    summary:
      'Requires Barracks, Forge, or Citadel: trains 2 Combat Sappers dealing 3.5× Wall-Breach explosive damage and repairing friendly forts.',
  },
  siege: {
    id: 'siege',
    label: 'Siege Artillery Battery',
    shortLabel: 'Siege',
    icon: '💣',
    foodCost: 16,
    goldCost: 16,
    squadSize: 1,
    requiresStructure: ['forge', 'citadel'],
    summary: 'Requires War Forge or Star Citadel: heavy long-range engine dealing 2.6× wall-breach & structural siege damage.',
  },
  mage: {
    id: 'mage',
    label: 'Arcane Battle Mage',
    shortLabel: 'Mage',
    icon: '🔮',
    foodCost: 14,
    goldCost: 16,
    squadSize: 1,
    requiresStructure: ['mage_tower'],
    summary: 'Requires Arcane Sanctum: fires piercing arcane bolts, walks connected ramparts, and heals nearby allies.',
  },
  paladin: {
    id: 'paladin',
    label: 'Order Paladin Champion',
    shortLabel: 'Paladin',
    icon: '⚜️',
    foodCost: 20,
    goldCost: 18,
    squadSize: 1,
    requiresStructure: ['shrine', 'citadel', 'wonder'],
    summary:
      'Requires Temple, Citadel, or Wonder: heavy armored champion projecting a Valor Aura (+15% ally attack & +4 HP/s heal within r=3.8).',
  },
  warship: {
    id: 'warship',
    label: 'Naval Warship',
    shortLabel: 'Warship',
    icon: '🚢',
    foodCost: 16,
    goldCost: 14,
    squadSize: 1,
    summary: 'Muster on water or coastal Harbor Dock: patrols sea lanes, blockades enemy ports, and bombards hostile coasts.',
  },
};

const MILITARY_TOOLS: ReadonlySet<ToolId> = new Set<ToolId>([
  'command_units',
  'civ_muster',
  'rally_banner',
  'civ_barracks',
  'civ_defense',
  'civ_citadel',
  'civ_sea_fort',
  'civ_forge',
  'civ_arcane',
  'civ_wall',
  'civ_gate',
]);

export function isMilitaryTool(tool: ToolId): boolean {
  return MILITARY_TOOLS.has(tool);
}

export function isCombatUnitRole(role: UnitRole): boolean {
  return (
    role === 'soldier' ||
    role === 'archer' ||
    role === 'ranger' ||
    role === 'cavalry' ||
    role === 'sapper' ||
    role === 'siege' ||
    role === 'mage' ||
    role === 'paladin' ||
    role === 'warship' ||
    role === 'airship' ||
    role === 'avatar'
  );
}

export function getUnitVeterancyRank(xp = 0): 0 | 1 | 2 {
  if (xp >= 100) return 2;
  if (xp >= 40) return 1;
  return 0;
}

export interface WarRelicDef {
  id: WarRelicId;
  name: string;
  shortName: string;
  icon: string;
  summary: string;
}

export const WAR_RELIC_ORDER: readonly WarRelicId[] = [
  'sunforged_banner',
  'aegis_bulwark',
  'stormcaller_horn',
  'leviathan_sextant',
  'titan_heartstone',
];

export const WAR_RELIC_DEFS: Record<WarRelicId, WarRelicDef> = {
  sunforged_banner: {
    id: 'sunforged_banner',
    name: 'Sunforged Legion Banner',
    shortName: 'Sun Banner',
    icon: '🚩',
    summary: '+18% Attack power to all Chosen Civ land regiments.',
  },
  aegis_bulwark: {
    id: 'aegis_bulwark',
    name: 'Aegis Star-Bulwark',
    shortName: 'Aegis Shield',
    icon: '🛡️',
    summary: '-20% incoming damage to Chosen units and +25% fortification resilience.',
  },
  stormcaller_horn: {
    id: 'stormcaller_horn',
    name: 'Stormcaller Warhorn',
    shortName: 'Stormhorn',
    icon: '📯',
    summary: '+22% march speed and +8 tiles expeditionary supply line reach.',
  },
  leviathan_sextant: {
    id: 'leviathan_sextant',
    name: 'Leviathan Sextant',
    shortName: 'Sextant',
    icon: '🧭',
    summary: '+30% Warship & Sea Fort cannon damage and +25% Sea Trade Gold.',
  },
  titan_heartstone: {
    id: 'titan_heartstone',
    name: 'Titan Heartstone',
    shortName: 'Heartstone',
    icon: '💎',
    summary: '+3.5 HP/s field regeneration, +50% Veterancy XP, and Muster trains ★ Veterans.',
  },
};

export function createInitialWarRelics(): WarRelicState[] {
  return WAR_RELIC_ORDER.map((id) => ({
    id,
    unlocked: false,
    equipped: false,
  }));
}
