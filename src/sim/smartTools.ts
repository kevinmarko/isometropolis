import { ERA_DEFS, MAX_ERA, STRUCTURE_DEFS, TOOL_DEFS, getEffectiveRoadStyle } from './constants.ts';
import { CONGESTED_TRAFFIC_LOAD, SEVERE_TRAFFIC_LOAD } from './trafficThresholds.ts';
import { MEGA_WONDER_DEFS, type MegaWonderId } from './pantheon.ts';
import type { EraId, RoadStyle, StructureType, Tile, ToolId } from '../types.ts';
import { isViaductOverhead } from './elRailPlacement.ts';
import { isUnexploredRuin } from './tourism.ts';

export type SmartCategoryId = 'inspect' | 'zones' | 'roads' | 'transit' | 'utilities' | 'civic' | 'tourism' | 'miracles';

export const SMART_CATEGORY_ORDER: readonly SmartCategoryId[] = [
  'inspect',
  'zones',
  'roads',
  'transit',
  'utilities',
  'civic',
  'tourism',
  'miracles',
];

export interface SmartSubpaletteDef {
  id: string;
  summary: string;
  tools: readonly ToolId[];
}

export interface SmartCategoryDef {
  id: SmartCategoryId;
  label: string;
  railLabel: string;
  icon: string;
  primaryTools: readonly ToolId[];
  subpalettes: readonly SmartSubpaletteDef[];
  allTools: readonly ToolId[];
}

function defineCategory(
  id: SmartCategoryId,
  label: string,
  railLabel: string,
  icon: string,
  primaryTools: readonly ToolId[],
  subpalettes: readonly SmartSubpaletteDef[]
): SmartCategoryDef {
  const secondary = subpalettes.flatMap((sp) => sp.tools);
  return {
    id,
    label,
    railLabel,
    icon,
    primaryTools,
    subpalettes,
    allTools: [...primaryTools, ...secondary],
  };
}

export const SMART_CATEGORIES: Record<SmartCategoryId, SmartCategoryDef> = {
  inspect: defineCategory(
    'inspect',
    'Inspect & Command',
    'Inspect',
    '🔍',
    ['inspect', 'smite_clear', 'command_units'],
    [
      {
        id: 'inspect-secondary',
        summary: '🚩 Camera Pan & Rally (2)',
        tools: ['pan', 'rally_banner'],
      },
    ]
  ),
  zones: defineCategory(
    'zones',
    'Zoning & Districts',
    'Zones',
    '🟩',
    ['zone_res', 'zone_com', 'zone_ind', 'zone_mixed', 'zone_dezone', 'paint_district', 'erase_district'],
    [
      {
        id: 'zones-architect-plop',
        summary: '🏗️ Architect Direct Plop (43)',
        tools: [
          'civ_house',
          'civ_townhouse',
          'civ_villa',
          'civ_apartment',
          'civ_market',
          'civ_bistro',
          'civ_grocer',
          'civ_tavern',
          'civ_taproom',
          'civ_cocktail_bar',
          'civ_boutique_arcade',
          'civ_department_store',
          'civ_business_park',
          'civ_showroom',
          'civ_data_center',
          'civ_bank',
          'civ_emporium',
          'civ_office',
          'civ_farm',
          'civ_vineyard',
          'civ_orchard',
          'civ_fishery_cannery',
          'civ_vertical_farm',
          'civ_hunting_lodge', // [feat-resource-deposits-fish-game]
          'civ_fishing_wharf', // [feat-phase3-buildings]
          'civ_industry',
          'civ_coal_mine',
          'civ_oil_derrick',
          'civ_refinery',
          'civ_workshop',
          'civ_food_plant',
          'civ_cannery', // [feat-phase3-buildings]
          'civ_sawmill', // [feat-modular-industry]
          'civ_paper_mill', // [feat-modular-industry]
          'civ_ore_extractor', // [feat-modular-industry]
          'civ_grand_bakery', // [feat-modular-industry]
          'civ_printing_press_works', // [feat-modular-industry]
          'civ_mega_gigafactory', // [feat-modular-industry]
          'civ_brewery',
          'civ_furniture_mill',
          'civ_textile_plant',
          'civ_electronics_plant',
          'civ_logistics_hub',
          'civ_pharma_lab',
          'civ_auto_plant',
          'civ_steel_mill',
          'civ_semiconductor_fab',
          'civ_warehouse',
          'civ_factory',
        ],
      },
    ]
  ),
  roads: defineCategory(
    'roads',
    'Smart Roads & Highways',
    'Roads',
    '🛣️',
    // smite_clear (Demolish) is also listed here so roads and bridges can be removed without leaving the Roads
    // flyout; it stays owned by Inspect (first category wins in getSmartCategoryForTool).
    ['civ_road', 'civ_roundabout', 'civ_highway', 'civ_service_plaza', 'smite_clear'],
    [
      {
        id: 'roads-interchanges-walls',
        summary: '🔀 Interchanges, Smart Stamps & Walls (12)',
        tools: [
          'civ_roundabout_grand',
          'civ_interchange_diamond',
          'civ_interchange_trumpet',
          'civ_interchange_stack',
          'civ_interchange_ddi',
          'civ_avenue_tram_corridor',
          'civ_highway_ramp',
          'civ_interchange_t',
          'civ_interchange_clover',
          'civ_toll_booth',
          'civ_wall',
          'civ_gate',
        ],
      },
      {
        id: 'roads-engineering',
        summary: '🚇 Tunnels, Big Dig & Bike Lanes (4)',
        tools: ['civ_road_tunnel', 'civ_sunken_highway', 'civ_park_cap', 'civ_bike_lane'],
      },
    ]
  ),
  transit: defineCategory(
    'transit',
    'Transit & Maritime',
    'Transit',
    '🚇',
    [
      'civ_rail',
      'civ_el_rail',
      'civ_subway',
      'civ_bus_stop',
      'civ_train_station',
      'civ_viaduct_station',
      'civ_metro',
      'civ_ferry_terminal',
      'civ_cargo_seaport',
    ],
    [
      {
        id: 'transit-specialist',
        summary: '⚓ Depots, Canals & Specialist Transit (19)',
        tools: [
          'civ_parking',
          'civ_transit_portal',
          'civ_transit',
          'civ_tram_stop',
          'civ_freight_depot',
          'civ_airdock',
          'civ_canal',
          'civ_canal_footbridge',
          'civ_water_taxi_stop',
          'civ_seawall',
          'civ_tidal_surge_barrier',
          'civ_flood_dam',
          'civ_drawbridge',
          'civ_quay',
          'civ_cargo_quay',
          'civ_gantry_crane',
          'civ_rail_transfer_yard',
          'civ_container_yard',
          'civ_cruise_pier',
        ],
      },
      {
        id: 'transit-engineering',
        summary: '🚅 Bullet Rail, Grand Hubs & Aerial Transit (12)',
        tools: [
          'civ_hsr',
          'civ_grand_central_3x3',
          'civ_grand_central_4x4',
          'civ_transit_hub',
          'civ_ferry_transit_hub',
          'civ_gondola_line',
          'civ_cable_car_line',
          'civ_funicular_line',
          'civ_gondola_station',
          'civ_funicular_station',
          'civ_rail_tunnel',
          'civ_bike_share',
        ],
      },
    ]
  ),
  // Utilities overhaul (docs/features/utilities-overhaul.md): power, water, sewage and trash in one place.
  utilities: defineCategory(
    'utilities',
    'Utilities: Power, Water & Trash',
    'Utilities',
    '🔌',
    // Three upfront buttons keeps the toolbar within its primary-button budget (smartToolbar.test.ts).
    ['civ_power', 'civ_aqueduct', 'civ_landfill'],
    [
      {
        id: 'utilities-power',
        summary: '⚡ Power Generation & Grid (10)',
        tools: [
          'civ_gas_plant',
          'civ_wind_turbine',
          'civ_solar_farm',
          'civ_hydro_dam',
          'civ_nuclear_plant',
          'civ_fusion_reactor',
          'civ_offshore_wind',
          'civ_heliostat_tower',
          'civ_battery_park',
          'civ_substation',
          'civ_cell_tower',
          'civ_fiber_hub',
        ],
      },
      {
        id: 'utilities-water-sewage',
        summary: '💧 Water & Sewage (7)',
        tools: ['civ_water_pump', 'civ_water_tower', 'civ_water_well', 'civ_water_treatment', 'civ_desalination_plant', 'civ_sewage_outfall', 'civ_sewage_plant'],
      },
      {
        id: 'utilities-trash',
        summary: '🗑️ Trash & Recycling (5)',
        tools: ['civ_compost', 'civ_sanitation', 'civ_incinerator', 'civ_plasma_waste', 'civ_landfill_sorting_plant'],
      },
    ]
  ),
  civic: defineCategory(
    'civic',
    'Civic, Wonders & Defense',
    'Civic',
    '🏛️',
    [
      'civ_park',
      'civ_fire',
      'civ_police',
      'civ_hospital',
      'civ_school',
      'civ_university',
    ],
    [
      {
        id: 'civic-social-services',
        summary: '🏥 Healthcare, Emergency & Shelters (13)',
        tools: [
          'civ_neighborhood_clinic',
          'civ_medical_research_center',
          'civ_emergency_ops_center',
          'civ_early_warning_radar',
          'civ_tsunami_buoy',
          'civ_emergency_shelter',
          'civ_fire_aviation_base',
          'civ_police_hq',
          'civ_hospital_ambulance_bay',
          'civ_hospital_research_wing',
          'civ_hospital_helipad',
          'civ_fire_extra_bay',
          'civ_fire_hazmat_unit',
          'civ_cemetery',
          'civ_crematorium',
          'civ_homeless_shelter',
          'civ_prison',
          'civ_rehab_center',
        ],
      },
      {
        id: 'civic-education-campus',
        summary: '🎓 Education & Campus (11)',
        tools: [
          'civ_high_school',
          'civ_library',
          'civ_campus_dorm',
          'civ_science_hall',
          'civ_lecture_hall',
          'civ_student_union',
          'civ_campus_chapel',
          'civ_campus_quad',
          'civ_campus_field',
          'civ_school_sports_field',
          'civ_school_library_annex',
        ],
      },
      {
        id: 'civic-landmarks-wonders',
        summary: '🏛️ Civic Halls, Media, Diplomacy & Wonders (22)',
        tools: [
          'civ_academy',
          'civ_granary',
          'civ_outpost',
          'civ_shrine',
          'civ_arcane',
          'civ_courthouse',
          'civ_post_office',
          'civ_broadcast_tower',
          'civ_embassy',
          'civ_war_memorial',
          'civ_manor',
          'civ_mayors_statue',
          'civ_commemorative_plaza', // [feat-phase3-buildings]
          'civ_sovereign_monument',
          'civ_grand_central',
          'civ_exchange',
          'civ_spaceport',
          'civ_wonder',
          'civ_solar_colossus',
          'civ_poseidon_harbor',
          'civ_titan_foundry',
          'civ_world_tree_sanctum',
        ],
      },
      {
        id: 'civic-late-game-city',
        summary: '🌆 Late-Game City (3)',
        tools: ['civ_eco_arcology', 'civ_skybridge', 'civ_adapt_reuse'],
      },
      {
        id: 'civic-defense-garrison',
        summary: '🛡️ Forts & Garrison (6)',
        tools: [
          'civ_barracks',
          'civ_defense',
          'civ_citadel',
          'civ_sea_fort',
          'civ_muster',
          'civ_forge',
        ],
      },
    ]
  ),
  tourism: defineCategory(
    'tourism',
    'Tourism, Gateways & Sightseeing',
    'Tourism',
    '🧳',
    [
      'civ_regional_airport',
      'civ_international_airport',
      'civ_cruise_terminal',
      'civ_tour_bus_depot',
      'civ_tour_bus_stop',
      'civ_grand_hotel',
    ],
    [
      // [feat-aviation]
      {
        id: 'tourism-modular-airport',
        summary: '🛬 Build an Airport Piece by Piece (5)',
        tools: ['civ_airfield', 'civ_control_tower', 'civ_air_terminal', 'civ_hangar', 'civ_jet_bridge'],
      },
      // [/feat-aviation]
      {
        id: 'tourism-resorts-theme-parks',
        summary: '🎢 Resorts, Zoos & Theme Parks (9)',
        tools: [
          'civ_campsite',
          'civ_naturist_camp',
          'civ_beach_resort',
          'civ_zoo',
          'civ_theme_park_gate',
          'civ_roller_coaster',
          'civ_ferris_wheel',
          'civ_water_park',
          'civ_theme_plaza',
        ],
      },
      // [feat-living-waterfronts]
      {
        id: 'tourism-nature-reserve',
        summary: '🌿 Nature Reserve: Lodge, Trails, Enclosures & Aquarium (4)',
        tools: ['civ_reserve_lodge', 'civ_nature_boardwalk', 'civ_wildlife_enclosure', 'civ_coastal_aquarium'],
      },
      {
        id: 'tourism-waterfront',
        summary: '🏖️ Beaches, Boardwalks, Piers & Marinas (5)',
        tools: ['paint_beach', 'civ_shore_boardwalk', 'civ_arcade_pier', 'civ_marina_berth', 'civ_yacht_club'],
      },
      // [/feat-living-waterfronts]
      {
        id: 'tourism-alpine-winter',
        summary: '🏔️ Alpine, Mountain & Community Venues (8)',
        tools: [
          'civ_ski_resort',
          'civ_thermal_spa',
          'civ_hilltop_observatory',
          'civ_convention_center',
          'civ_cinema',
          'civ_aquatics_center',
          'civ_public_bathhouse',
          'civ_botanical_conservatory',
        ],
      },
      {
        id: 'tourism-sightseeing-venues',
        summary: '🏛️ Sightseeing, Museums & Venues (12)',
        tools: [
          'civ_museum',
          'civ_art_museum',
          'civ_natural_history_museum',
          'civ_opera',
          'civ_stadium',
          'civ_arena',
          'civ_culture',
          'civ_biodome',
          'civ_observation_tower',
          'civ_cathedral',
          'civ_lighthouse',
          'civ_plaza',
        ],
      },
      {
        id: 'tourism-nightlife-casinos',
        summary: '🌃 Nightlife & Casinos (11)',
        tools: [
          'civ_jazz_club',
          'civ_izakaya_alley',
          'civ_rooftop_bar',
          'civ_karaoke_tower',
          'civ_nightclub',
          'civ_cabaret_theater',
          'civ_night_market',
          'civ_pool_hall',
          'civ_card_room',
          'civ_gay_bar',
          'civ_neon_casino',
        ],
      },
    ]
  ),
  miracles: defineCategory(
    'miracles',
    'Pantheon & Earth',
    'Pantheon',
    '⚡',
    ['raise_land', 'lower_land', 'level_terrain', 'smooth_slope', 'carve_river', 'rain_cloud'],
    [
      {
        id: 'miracles-blessings-flora',
        summary: '✨ Blessings, Flora & Ore (8)',
        tools: [
          'plant_forest',
          'terra_beach',
          'bless_fertility',
          'spawn_ore',
          'sun_inspire',
          'heal_shield',
          'spark_settlers',
          'summon_avatar',
        ],
      },
      {
        id: 'miracles-wrath-bosses',
        summary: '🌋 Wrath & Mythic Bosses (7)',
        tools: [
          'lightning_bolt',
          'meteor_strike',
          'tornado',
          'volcano',
          'spawn_dragon',
          'spawn_behemoth',
          'spawn_kraken',
        ],
      },
      // [feat-worldgen-terraform]
      {
        id: 'miracles-sculpt-brushes',
        summary: '🎨 Sculpt Brushes (4)',
        tools: ['sculpt_river', 'sculpt_cliff', 'sculpt_beach', 'sculpt_smooth'],
      },
      // [/feat-worldgen-terraform]
    ]
  ),
};

// A tool can be listed in more than one category (Demolish is in Inspect and Roads); these lists stay unique.
export const PRIMARY_SMART_TOOLS: readonly ToolId[] = [
  ...new Set(SMART_CATEGORY_ORDER.flatMap((cat) => SMART_CATEGORIES[cat].primaryTools)),
];

export const ALL_SMART_TOOLS: readonly ToolId[] = [
  ...new Set(SMART_CATEGORY_ORDER.flatMap((cat) => SMART_CATEGORIES[cat].allTools)),
];

const PRIMARY_TOOL_SET: ReadonlySet<ToolId> = new Set(PRIMARY_SMART_TOOLS);

const TOOL_CATEGORY_MAP: ReadonlyMap<ToolId, SmartCategoryId> = (() => {
  const map = new Map<ToolId, SmartCategoryId>();
  for (const catId of SMART_CATEGORY_ORDER) {
    for (const tid of SMART_CATEGORIES[catId].allTools) {
      if (!map.has(tid)) map.set(tid, catId);
    }
  }
  return map;
})();

export function getSmartCategoryForTool(tool: ToolId): SmartCategoryId {
  return TOOL_CATEGORY_MAP.get(tool) ?? 'inspect';
}

export function isPrimarySmartTool(tool: ToolId): boolean {
  return PRIMARY_TOOL_SET.has(tool);
}

const TOOL_STRUCTURE_MAP: Partial<Record<ToolId, StructureType>> = {
  civ_road: 'road',
  civ_house: 'house',
  civ_townhouse: 'townhouse',
  civ_villa: 'villa',
  civ_apartment: 'apartment',
  civ_farm: 'farm',
  civ_industry: 'lumber_camp',
  civ_coal_mine: 'coal_mine',
  civ_oil_derrick: 'oil_derrick',
  civ_refinery: 'refinery',
  civ_hunting_lodge: 'hunting_lodge', // [feat-resource-deposits-fish-game]
  civ_fishing_wharf: 'fishing_wharf', // [feat-phase3-buildings]
  civ_cannery: 'cannery', // [feat-phase3-buildings]
  civ_sawmill: 'sawmill', // [feat-modular-industry]
  civ_paper_mill: 'paper_mill', // [feat-modular-industry]
  civ_ore_extractor: 'ore_extractor', // [feat-modular-industry]
  civ_grand_bakery: 'grand_bakery', // [feat-modular-industry]
  civ_printing_press_works: 'printing_press_works', // [feat-modular-industry]
  civ_mega_gigafactory: 'mega_gigafactory', // [feat-modular-industry]
  civ_commemorative_plaza: 'commemorative_plaza', // [feat-phase3-buildings]
  civ_workshop: 'workshop',
  civ_warehouse: 'warehouse',
  civ_factory: 'factory',
  civ_shrine: 'shrine',
  civ_market: 'market',
  civ_tavern: 'tavern',
  civ_bank: 'bank',
  civ_emporium: 'emporium',
  civ_office: 'office_tower',
  civ_barracks: 'barracks',
  civ_defense: 'watchtower',
  civ_citadel: 'citadel',
  civ_sea_fort: 'sea_fort',
  civ_wonder: 'wonder',
  civ_wall: 'wall',
  civ_academy: 'academy',
  civ_library: 'library',
  civ_campus_dorm: 'campus_dorm',
  civ_science_hall: 'science_hall',
  civ_campus_quad: 'campus_quad',
  civ_campus_field: 'campus_field',
  civ_student_union: 'student_union',
  civ_lecture_hall: 'lecture_hall',
  civ_campus_chapel: 'campus_chapel',
  civ_forge: 'forge',
  civ_culture: 'amphitheater',
  civ_arcane: 'mage_tower',
  civ_aqueduct: 'aqueduct',
  civ_granary: 'granary',
  civ_hospital: 'hospital',
  civ_cemetery: 'cemetery',
  civ_crematorium: 'crematorium',
  civ_homeless_shelter: 'homeless_shelter',
  civ_cell_tower: 'cell_tower',
  civ_fiber_hub: 'fiber_hub',
  civ_prison: 'prison',
  civ_rehab_center: 'rehab_center',
  civ_early_warning_radar: 'early_warning_radar',
  civ_tsunami_buoy: 'tsunami_buoy',
  civ_emergency_shelter: 'emergency_shelter',
  civ_gate: 'gate',
  civ_outpost: 'town_hall',
  civ_airdock: 'airdock',
  civ_park: 'park',
  civ_power: 'power_plant',
  civ_transit: 'transit_depot',
  civ_metro: 'metro_station',
  civ_fire: 'fire_station',
  civ_police: 'police_station',
  civ_sanitation: 'recycling_center',
  civ_school: 'school',
  civ_high_school: 'high_school',
  civ_university: 'university',
  civ_quay: 'quay',
  civ_plaza: 'pedestrian_street',
  civ_stadium: 'stadium',
  civ_opera: 'opera_house',
  civ_biodome: 'botanical_dome',
  civ_rail: 'rail_track',
  civ_train_station: 'train_station',
  civ_viaduct_station: 'train_station',
  civ_manor: 'mayors_manor',
  civ_mayors_statue: 'mayors_statue',
  civ_grand_central: 'grand_central',
  civ_grand_central_3x3: 'grand_central_hall',
  civ_grand_central_4x4: 'grand_central_hall',
  civ_transit_hub: 'transit_hub',
  civ_ferry_transit_hub: 'ferry_transit_hub',
  civ_gondola_station: 'gondola_station',
  civ_funicular_station: 'funicular_station',
  civ_bike_share: 'bike_share_dock',
  civ_exchange: 'stock_exchange',
  civ_spaceport: 'spaceport',
  civ_ferry_terminal: 'ferry_terminal',
  civ_cargo_seaport: 'cargo_seaport',
  civ_canal: 'canal',
  civ_drawbridge: 'drawbridge',
  civ_highway_ramp: 'highway_ramp',
  civ_interchange_t: 'highway_interchange',
  civ_interchange_clover: 'highway_interchange',
  civ_roundabout: 'roundabout',
  civ_toll_booth: 'toll_booth',
  civ_parking: 'parking_garage',
  civ_transit_portal: 'transit_portal',
  civ_freight_depot: 'freight_depot',
  civ_substation: 'substation',
  civ_courthouse: 'courthouse',
  civ_post_office: 'post_office',
  civ_war_memorial: 'war_memorial',
  civ_sovereign_monument: 'sovereign_monument',
  civ_museum: 'museum',
  civ_arena: 'arena',
  civ_art_museum: 'art_museum',
  civ_natural_history_museum: 'natural_history_museum',
  civ_jazz_club: 'jazz_club',
  civ_izakaya_alley: 'izakaya_alley',
  civ_rooftop_bar: 'rooftop_bar',
  civ_karaoke_tower: 'karaoke_tower',
  civ_nightclub: 'nightclub',
  civ_cabaret_theater: 'cabaret_theater',
  civ_night_market: 'night_market',
  civ_neon_casino: 'neon_casino',
  civ_pool_hall: 'pool_hall',
  civ_card_room: 'card_room',
  civ_gay_bar: 'gay_bar',
  civ_lighthouse: 'lighthouse',
  civ_cathedral: 'cathedral',
  civ_observation_tower: 'observation_tower',
  civ_service_plaza: 'service_plaza',
  civ_gas_plant: 'gas_plant',
  civ_wind_turbine: 'wind_turbine',
  civ_solar_farm: 'solar_farm',
  civ_nuclear_plant: 'nuclear_plant',
  civ_offshore_wind: 'offshore_wind',
  civ_heliostat_tower: 'heliostat_tower',
  civ_hydro_dam: 'hydro_dam', // [feat-hydro-dam]
  civ_battery_park: 'battery_park',
  civ_eco_arcology: 'eco_arcology',
  civ_water_well: 'water_well',
  civ_water_pump: 'water_pump',
  civ_water_tower: 'water_tower',
  civ_water_treatment: 'water_treatment',
  civ_sewage_outfall: 'sewage_outfall',
  civ_sewage_plant: 'sewage_plant',
  civ_landfill: 'landfill',
  civ_incinerator: 'incinerator',
  civ_compost: 'compost_yard',
  civ_plasma_waste: 'plasma_gasifier',
  civ_bistro: 'bistro',
  civ_grocer: 'grocer',
  civ_taproom: 'taproom',
  civ_cocktail_bar: 'cocktail_bar',
  civ_boutique_arcade: 'boutique_arcade',
  civ_department_store: 'department_store',
  civ_food_plant: 'food_plant',
  civ_brewery: 'brewery',
  civ_furniture_mill: 'furniture_mill',
  civ_textile_plant: 'textile_plant',
  civ_electronics_plant: 'electronics_plant',
  civ_business_park: 'business_park',
  civ_showroom: 'showroom',
  civ_data_center: 'data_center',
  civ_logistics_hub: 'logistics_hub',
  civ_pharma_lab: 'pharma_lab',
  civ_auto_plant: 'auto_plant',
  civ_campsite: 'campsite',
  civ_naturist_camp: 'naturist_camp',
  civ_beach_resort: 'beach_resort',
  civ_zoo: 'zoo',
  civ_theme_park_gate: 'theme_park_gate',
  civ_roller_coaster: 'roller_coaster',
  civ_ferris_wheel: 'ferris_wheel',
  civ_water_park: 'water_park',
  civ_theme_plaza: 'theme_plaza',
  civ_regional_airport: 'regional_airport',
  civ_international_airport: 'international_airport',
  civ_cruise_terminal: 'cruise_terminal',
  civ_tour_bus_depot: 'tour_bus_depot',
  civ_grand_hotel: 'grand_hotel',
  // [feat-aviation]
  civ_airfield: 'airfield',
  civ_control_tower: 'control_tower',
  civ_air_terminal: 'air_terminal',
  civ_hangar: 'hangar',
  civ_jet_bridge: 'jet_bridge',
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  civ_canal_footbridge: 'canal_footbridge',
  civ_water_taxi_stop: 'water_taxi_stop',
  civ_seawall: 'seawall',
  civ_flood_dam: 'flood_dam',
  civ_cargo_quay: 'cargo_quay',
  civ_gantry_crane: 'gantry_crane',
  civ_rail_transfer_yard: 'rail_transfer_yard',
  civ_container_yard: 'container_yard',
  civ_cruise_pier: 'cruise_pier',
  civ_steel_mill: 'steel_mill',
  civ_semiconductor_fab: 'semiconductor_fab',
  // [/feat-city-gameplay-infra]
  // [feat-living-waterfronts]
  civ_reserve_lodge: 'reserve_lodge',
  civ_nature_boardwalk: 'nature_boardwalk',
  civ_wildlife_enclosure: 'wildlife_enclosure',
  civ_coastal_aquarium: 'coastal_aquarium',
  civ_shore_boardwalk: 'shore_boardwalk',
  civ_arcade_pier: 'arcade_pier',
  civ_marina_berth: 'marina_berth',
  civ_yacht_club: 'yacht_club',
  // [/feat-living-waterfronts]
  // [feat-endgame-and-building-packs]
  civ_neighborhood_clinic: 'neighborhood_clinic',
  civ_medical_research_center: 'medical_research_center',
  civ_emergency_ops_center: 'emergency_ops_center',
  civ_fire_aviation_base: 'fire_aviation_base',
  civ_police_hq: 'police_hq',
  civ_ski_resort: 'ski_resort',
  civ_thermal_spa: 'thermal_spa',
  civ_hilltop_observatory: 'hilltop_observatory',
  civ_broadcast_tower: 'broadcast_tower',
  civ_embassy: 'embassy',
  civ_convention_center: 'convention_center',
  civ_vineyard: 'vineyard',
  civ_orchard: 'orchard',
  civ_fishery_cannery: 'fishery_cannery',
  civ_vertical_farm: 'vertical_farm',
  civ_desalination_plant: 'desalination_plant',
  civ_tidal_surge_barrier: 'tidal_surge_barrier',
  civ_fusion_reactor: 'fusion_reactor',
  civ_cinema: 'cinema',
  civ_aquatics_center: 'aquatics_center',
  civ_public_bathhouse: 'public_bathhouse',
  civ_botanical_conservatory: 'botanical_conservatory',
  // [/feat-endgame-and-building-packs]
  // Modular service building extensions (sim/serviceExtensions.ts)
  civ_hospital_ambulance_bay: 'hospital_ambulance_bay',
  civ_hospital_research_wing: 'hospital_research_wing',
  civ_hospital_helipad: 'hospital_helipad',
  civ_school_sports_field: 'school_sports_field',
  civ_school_library_annex: 'school_library_annex',
  civ_fire_extra_bay: 'fire_extra_bay',
  civ_fire_hazmat_unit: 'fire_hazmat_unit',
  civ_landfill_sorting_plant: 'landfill_sorting_plant',
};

export function getToolStructureType(tool: ToolId): StructureType | null {
  return TOOL_STRUCTURE_MAP[tool] ?? null;
}

const MEGA_WONDER_TOOL_MAP: Partial<Record<ToolId, MegaWonderId>> = {
  civ_solar_colossus: 'solar_colossus',
  civ_poseidon_harbor: 'poseidon_harbor',
  civ_titan_foundry: 'titan_foundry',
  civ_world_tree_sanctum: 'world_tree_sanctum',
};

const SPECIAL_TOOL_MIN_ERA: Partial<Record<ToolId, EraId>> = {
  civ_subway: 2,
  civ_el_rail: 2,
  civ_highway: 2,
  civ_highway_ramp: 2,
  civ_interchange_t: 2,
  civ_interchange_clover: 2,
  civ_interchange_diamond: 2,
  civ_interchange_trumpet: 2,
  civ_interchange_stack: 3,
  civ_interchange_ddi: 3,
  civ_roundabout_grand: 2,
  civ_avenue_tram_corridor: 2,
  civ_tram_stop: 2,
  civ_tour_bus_stop: 2,
  civ_airdock: 3,
  civ_skybridge: 3,
  civ_adapt_reuse: 2,
  civ_road_tunnel: 2,
  civ_rail_tunnel: 2,
  civ_sunken_highway: 2,
  civ_park_cap: 2,
  civ_hsr: 3,
  civ_gondola_line: 2,
  civ_cable_car_line: 2,
  civ_funicular_line: 2,
  civ_bike_lane: 2,
};

export function getToolMinEra(tool: ToolId): EraId {
  const special = SPECIAL_TOOL_MIN_ERA[tool];
  if (special) return special;
  const mw = MEGA_WONDER_TOOL_MAP[tool];
  if (mw) return MEGA_WONDER_DEFS[mw].minEra;
  const st = TOOL_STRUCTURE_MAP[tool];
  if (st) return STRUCTURE_DEFS[st].minEra;
  return 1;
}

export interface SmartTileRecommendation {
  tool: ToolId;
  roadStyle?: RoadStyle;
  label: string;
  reason: string;
}

export function recommendSmartToolForTile(tile: Tile, era: EraId): SmartTileRecommendation {
  // 1. Open water / deep_water -> auto-bridge with Smart Road (or ferry/canal)
  if ((tile.terrain === 'water' || tile.terrain === 'deep_water') && tile.structure === 'none') {
    return {
      tool: 'civ_road',
      label: '🌉 Auto-Bridge Road',
      reason: 'Smart Corridor automatically spans bridges across water.',
    };
  }

  // 2. High mountain / steep hill (elev >= 3) -> auto-bore tunnel with Smart Road
  if (
    (tile.terrain === 'mountain' || tile.elevation >= 3) &&
    tile.structure === 'none' &&
    !tile.tunnelTube
  ) {
    return {
      tool: 'civ_road',
      label: '🕳️ Bore Mountain Tunnel',
      reason: 'Smart Corridor bores a mountain tunnel directly through steep peaks.',
    };
  }

  // Bare ground under an Elevated Rail viaduct takes only low works: never suggest a building or a zone there
  if (tile.structure === 'none' && isViaductOverhead(tile)) {
    return {
      tool: 'civ_road',
      label: '🛤️ Run Street Underneath',
      reason: 'An Elevated Rail viaduct runs overhead: streets, track and canals fit under it, buildings do not.',
    };
  }

  // 3. Active fire -> Fire Station
  if (tile.onFire > 0) {
    return {
      tool: 'civ_fire',
      label: '🚒 Build Fire Station',
      reason: 'Active blaze on tile — dispatch Fire Engines along connected streets.',
    };
  }

  // 4. Ruins -> Excavate Ancient Ruins (when unexcavated) or Clear Ruins
  if (tile.structure === 'ruins') {
    if (isUnexploredRuin(tile)) {
      // Never the bulldozer: clearing an unexplored ruin loses its relic.
      return {
        tool: 'inspect',
        label: '🏺 Excavate Ancient Ruins',
        reason: 'Fund a dig to get the relic, or preserve the ruins as a park. Bulldozing or building over them loses the relic.',
      };
    }
    return {
      tool: 'smite_clear',
      label: '💥 Clear Ruins',
      reason: 'Demolish shattered ruins so the lot can redevelop.',
    };
  }

  // 5. Congested corridor (shared CONGESTED_TRAFFIC_LOAD)
  if ((tile.trafficLoad ?? 0) >= CONGESTED_TRAFFIC_LOAD) {
    if (era >= 2 && (tile.trafficLoad ?? 0) >= SEVERE_TRAFFIC_LOAD && !tile.subwayTunnel) {
      return {
        tool: 'civ_subway',
        label: '🚇 Bore Subway Line',
        reason: 'Severe gridlock — underground Subway relief cuts corridor traffic by 50%.',
      };
    }
    if (tile.structure === 'bridge') {
      const targetStyle: RoadStyle = era >= 2 ? 'avenue_4lane' : 'tree_avenue';
      return {
        tool: 'civ_road',
        roadStyle: targetStyle,
        label: era >= 2 ? '═ Widen to 4-Lane Bridge' : '🌳 Upgrade Bridge Deck',
        reason: 'Congested bridge crossing — paint a higher-capacity deck style in place.',
      };
    }
    const style = getEffectiveRoadStyle(tile);
    if (
      era >= 2 &&
      tile.structure === 'road' &&
      (style === 'dirt' || style === 'street' || style === 'cobble')
    ) {
      return {
        tool: 'civ_road',
        roadStyle: 'avenue_4lane',
        label: '═ Upgrade to 4-Lane Blvd',
        reason: 'Heavy street congestion — paint a 4-Lane Boulevard over it in place.',
      };
    }
    return {
      tool: 'civ_roundabout',
      label: '🔄 Place Roundabout',
      reason: 'Congested junction — Roundabout cuts signal wait delay by 75%.',
    };
  }

  // 6. Utility shortages on structures
  if (tile.missingUtility === 'water') {
    return {
      tool: 'civ_aqueduct',
      label: era >= 3 ? '🚰 Lay Water Main' : '🏛️ Build Aqueduct',
      reason: 'Structure lacks water — connect an Aqueduct or Water Pipe.',
    };
  }

  if (tile.missingUtility === 'power') {
    return {
      tool: 'civ_power',
      label: '⚡ Build Power Works',
      reason: 'Structure lacks electricity — connect Power Works to the street grid.',
    };
  }

  if (tile.missingUtility === 'road') {
    return {
      tool: 'civ_road',
      label: '🛤️ Connect Street',
      reason: 'Structure is isolated from the road network (-45% capacity).',
    };
  }

  // 7. Crime, Waste, and Smog pressures
  if ((tile.crimeRisk ?? 0) >= 55) {
    return {
      tool: 'civ_police',
      label: '🚓 Build Precinct Watch',
      reason: 'High crime risk is hurting safety and commercial throughput.',
    };
  }

  if ((tile.wasteLoad ?? 0) >= 55) {
    return {
      tool: 'civ_sanitation',
      label: '♻️ Build Recycling Works',
      reason: 'High street waste — dispatch Sanitation Trucks to clean blocks.',
    };
  }

  if ((tile.pollution ?? 0) >= 45) {
    return {
      tool: 'civ_park',
      label: '🌳 Plant Civic Park',
      reason: 'Heavy smog — Civic Park scrubs pollution and lifts Land Value.',
    };
  }

  // 8. Bare road-adjacent buildable land -> Zone Residential
  if (tile.roadWithin4 && tile.structure === 'none' && tile.zone === 'none') {
    return {
      tool: 'zone_res',
      label: '🟩 Zone Residential',
      reason: 'Road-ready vacant land — drag Residential Zone to grow free housing.',
    };
  }

  // 9. Natural resource / fertile / unroaded wild land fallbacks
  if (tile.structure === 'none') {
    if (tile.resourceNode === 'coal') {
      return {
        tool: 'civ_coal_mine',
        label: '⚫ Build Coal Mine',
        reason: 'Coal seam — place a Coal Mine to dig coal you can sell for gold.',
      };
    }
    // The Oil Derrick is an Age II building: an earlier age is not offered a button it cannot press.
    if (tile.resourceNode === 'oil' && era >= STRUCTURE_DEFS.oil_derrick.minEra) {
      return {
        tool: 'civ_oil_derrick',
        label: '🛢️ Build Oil Derrick',
        reason: 'Oil field — place an Oil Derrick to pump oil you can sell for gold.',
      };
    }
    if (tile.resourceNode === 'gold_ore' || tile.resourceNode === 'stone') {
      return {
        tool: 'civ_industry',
        label: '⛏️ Build Ore Mine',
        reason: 'Mineral deposit — place a Mine to harvest Stone and Gold.',
      };
    }
    if (tile.terrain === 'fertile' && tile.fertility >= 65) {
      return {
        tool: 'civ_farm',
        label: '🌾 Plant Wheat Farm',
        reason: 'Fertile meadow — commission a Farm to boost Food supply.',
      };
    }
    return {
      tool: 'civ_road',
      label: '🛤️ Extend Smart Road',
      reason: 'Extend a street corridor to unlock zoning and utilities here.',
    };
  }

  return {
    tool: 'inspect',
    label: '🔍 Lot Healthy',
    reason: `Utilities, traffic, and ${ERA_DEFS[era].shortName} services are operating smoothly.`,
  };
}

const TOOL_KEYWORDS: Partial<Record<ToolId, string>> = {
  inspect: 'query info examine select lot tile',
  pan: 'hand drag move camera scroll',
  command_units: 'squad army troops military select order',
  rally_banner: 'flag army march troops',
  smite_clear: 'bulldoze demolish clear destroy remove trees ruins',
  zone_res: 'residential housing homes rci green zone',
  zone_com: 'commercial shops retail offices rci blue zone',
  zone_ind: 'industrial factories farms works rci yellow zone',
  zone_mixed: 'mixed use shophouse apartments retail cafes live work teal zone',
  zone_dezone: 'unzone clear remove zone',
  paint_district: 'neighborhood borough policy specialization',
  erase_district: 'clear remove neighborhood borough',
  civ_road: 'smart corridor road street bridge tunnel avenue boulevard causeway overpass',
  civ_roundabout: 'traffic circle rotary intersection congestion junction',
  civ_highway: 'expressway freeway motorway viaduct elevated highway',
  civ_highway_ramp: 'onramp offramp exit slip highway ramp',
  civ_interchange_t: 'highway junction flyover t-interchange',
  civ_interchange_clover: 'cloverleaf highway junction expressway',
  civ_toll_booth: 'toll gate plaza gantry revenue traffic',
  civ_wall: 'rampart fortification defense barrier',
  civ_gate: 'gatehouse portal wall road defense',
  civ_rail: 'train railroad railway bridge track',
  civ_el_rail: 'elevated rail el-rail line overhead monorail viaduct metro train',
  civ_subway: 'metro underground subway tunnel bore tube',
  civ_road_tunnel: 'road tunnel mountain underwater river bore subaqueous bypass',
  civ_rail_tunnel: 'rail tunnel mountain underwater train bore subaqueous bypass',
  civ_sunken_highway: 'big dig sunken highway trench expressway depressed motorway',
  civ_park_cap: 'big dig park cap lid greenway deck meadow promenade plaza garden',
  civ_bike_lane: 'protected bike lane cycleway bicycle scooter greenway micro-mobility',
  civ_hsr: 'shinkansen tgv bullet rail high-speed viaduct express train border',
  civ_grand_central_3x3: 'grand central hall 3x3 multi-modal hub hsr subway tram bus rail',
  civ_grand_central_4x4: 'grand central hall 4x4 continental megahub hsr subway tram bus rail',
  civ_transit_hub: 'transit hub 2x2 urban multi-modal concourse metro subway rail el-rail hsr tram bus tour bus transfer',
  civ_ferry_transit_hub: 'ferry transit hub 3x2 coastal multi-modal concourse boat water taxi bus tour bus metro subway transfer',
  civ_gondola_line: 'aerial gondola cableway mountain island river transit ropeway',
  civ_cable_car_line: 'aerial cable car alpine tramway mountain peak crossing',
  civ_funicular_line: 'mountain funicular cog incline railway cliff hillside cable',
  civ_gondola_station: 'gondola valley summit station terminal cable car aerial',
  civ_funicular_station: 'funicular incline station valley summit mountain',
  civ_bike_share: 'bike share dock micro-mobility bicycles scooters station',
  civ_coal_mine: 'coal seam mine digging ore quarry gold sell',
  civ_oil_derrick: 'oil field derrick pumping petroleum crude sell gold',
  civ_refinery: 'oil refinery refine petroleum double price sell gold',
  civ_hunting_lodge: 'hunt hunting deer game meat lodge cabin hunter herd venison', // [feat-resource-deposits-fish-game]
  civ_fishing_wharf: 'fishing wharf dock pier boat fish seafood shoal coast harbor food timber', // [feat-phase3-buildings]
  civ_cannery: 'cannery fish seafood food processing factory tins industrial brick smokestack waterfront', // [feat-phase3-buildings]
  civ_sawmill: 'sawmill timber wood lumber planed planks forestry mill log deck', // [feat-modular-industry]
  civ_paper_mill: 'paper mill pulp forestry timber water industrial digester smokestack', // [feat-modular-industry]
  civ_ore_extractor: 'ore extractor mining rig iron gold stone quarry headframe hill', // [feat-modular-industry]
  civ_grand_bakery: 'grand bakery unique mega factory gourmet food farming grain silo export', // [feat-modular-industry]
  civ_printing_press_works: 'printing press works unique mega factory publishing paper packaging export', // [feat-modular-industry]
  civ_mega_gigafactory: 'mega gigafactory unique mega factory steel semiconductors ev robotics solar export', // [feat-modular-industry]
  civ_commemorative_plaza: 'commemorative plaza world expo summer games landmark monument fountain globe ceremonial civic', // [feat-phase3-buildings]
  civ_transit_portal: 'subway rail ramp portal transition',
  civ_transit: 'bus streetcar tram depot garage',
  civ_bus_stop: 'bus shelter curbside transit stop',
  civ_tram_stop: 'streetcar light rail tram platform',
  civ_train_station: 'railway passenger terminal depot',
  civ_viaduct_station: 'elevated viaduct platform station halt stairs el-rail train stop',
  civ_metro: 'subway metro underground entrance station',
  civ_parking: 'park and ride garage car commuter',
  civ_freight_depot: 'cargo train logistics freight rail terminal',
  civ_ferry_terminal: 'boat ship passenger pier harbor water',
  civ_cargo_seaport: 'port container ship maritime export dock',
  civ_airdock: 'airport zeppelin skyship aviation air trade',
  civ_canal: 'waterway channel ditch ship ferry',
  civ_canal_footbridge: 'canal arched footbridge pedestrian bridge gondola water taxi',
  civ_water_taxi_stop: 'water taxi gondola vaporetto boat stop canal landing',
  civ_seawall: 'seawall floodwall levee coastal barrier storm surge defense',
  civ_flood_dam: 'flood dam storm barrier hydroelectric river delta defense',
  civ_cargo_quay: 'modular seaport cargo quay wharf container ship port',
  civ_gantry_crane: 'modular seaport gantry crane container loader port',
  civ_rail_transfer_yard: 'rail to ship transfer yard intermodal freight seaport',
  civ_container_yard: 'container storage yard iso stacks modular seaport',
  civ_cruise_pier: 'modular cruise pier passenger ship terminal harbor',
  // [feat-living-waterfronts]
  civ_reserve_lodge: 'nature reserve lodge visitor centre waterfall reef canyon wildlife conservation',
  civ_nature_boardwalk: 'nature boardwalk trail path wetland timber walkway reserve hiking',
  civ_wildlife_enclosure: 'wildlife enclosure habitat animals savanna reserve conservation zoo',
  civ_coastal_aquarium: 'coastal aquarium reef marine tank fish shark aquatic reserve',
  civ_shore_boardwalk: 'shore boardwalk seaside promenade beach wooden planks coast',
  civ_arcade_pier: 'arcade pier amusement rides funfair seaside boardwalk games',
  civ_marina_berth: 'marina berth sailboat yacht dock harbour slip leisure boats',
  civ_yacht_club: 'yacht club sailing marina regatta clubhouse boats',
  paint_beach: 'paint beach sand shore coast sandy shoreline brush waterfront',
  civ_roundabout_grand: 'grand roundabout traffic circle fountain 3x3 stamp',
  civ_interchange_diamond: 'diamond highway interchange stamp expressway ramps',
  civ_interchange_trumpet: 'trumpet highway interchange stamp 3-way expressway',
  civ_interchange_stack: '4-level stack highway interchange stamp expressway',
  civ_interchange_ddi: 'diverging diamond interchange ddi crossover highway ramp expressway stamp 5x3',
  civ_avenue_tram_corridor: 'avenue center tramway corridor stamp streetcar median',
  civ_steel_mill: 'steel mill ore alloys industry auto supply chain',
  civ_semiconductor_fab: 'semiconductor fab clean tech wafer chips zero smog industry',
  civ_drawbridge: 'bascule bridge canal water',
  civ_quay: 'seawall promenade waterfront embankment',
  civ_aqueduct: 'water pipe main hydrant utility irrigation',
  civ_gas_plant: 'gas turbine power plant electricity generator fuel',
  civ_jazz_club: 'nightlife jazz blues bar club music live new orleans harlem neon',
  civ_izakaya_alley: 'nightlife izakaya bar tokyo golden gai lantern alley pub drinks neon',
  civ_rooftop_bar: 'nightlife rooftop sky bar lounge cocktail bangkok view terrace neon',
  civ_karaoke_tower: 'nightlife karaoke tower seoul tokyo kabukicho hong kong neon signs',
  civ_nightclub: 'nightlife nightclub club dance disco berlin ibiza dj lasers neon',
  civ_cabaret_theater: 'nightlife cabaret revue paris pigalle moulin rouge show windmill neon',
  civ_night_market: 'nightlife night market bazaar street food stalls taipei bangkok lanterns',
  civ_pool_hall: 'nightlife pool hall billiards snooker bar hong kong manila brooklyn tables',
  civ_card_room: 'nightlife gambling card room poker mahjong parlour macau reno cards stakes',
  civ_gay_bar: 'nightlife gay bar pub lgbt lgbtq lgbtqia queer lesbian pride rainbow drag cabaret club tavern',
  civ_neon_casino: 'nightlife casino resort las vegas macau strip gambling neon marquee',
  civ_wind_turbine: 'wind turbine windmill renewable clean power electricity',
  civ_solar_farm: 'solar panel photovoltaic renewable clean power electricity',
  civ_nuclear_plant: 'nuclear reactor atomic power plant electricity',
  civ_offshore_wind: 'offshore wind turbine sea ocean renewable clean power electricity',
  civ_heliostat_tower: 'heliostat solar tower mirrors concentrated molten salt renewable clean power',
  civ_hydro_dam: 'hydroelectric dam reservoir valley upland turbine spillway clean renewable zero carbon power', // [feat-hydro-dam]
  civ_battery_park: 'battery storage grid night winter surge peak power',
  civ_eco_arcology: 'eco arcology tower hydroponic farm vertical green housing',
  civ_skybridge: 'skybridge sky bridge walkway glass link towers pedestrian',
  civ_adapt_reuse: 'adaptive reuse warehouse loft gallery craft market convert old industrial',
  civ_water_well: 'well groundwater water supply',
  civ_water_pump: 'water pump pumping station intake supply',
  civ_water_tower: 'water tower tank storage pressure',
  civ_water_treatment: 'water treatment filtration purification plant',
  civ_sewage_outfall: 'sewage sewer drain outfall wastewater pipe',
  civ_sewage_plant: 'sewage treatment wastewater sewer plant',
  civ_landfill: 'landfill dump garbage trash waste zone sanitary',
  civ_incinerator: 'incinerator burn garbage trash waste energy reclaim',
  civ_compost: 'compost yard organic humus soil fertility zero waste',
  civ_plasma_waste: 'plasma gasifier vitrify clean waste energy slag reclaim',
  civ_power: 'electricity power plant generator energy utility',
  civ_substation: 'transformer relay power grid electricity',
  civ_park: 'trees plaza smog pollution land value',
  civ_plaza: 'pedestrian street walkway car-free',
  civ_fire: 'firefighter fire engine station safety blaze',
  civ_police: 'crime safety cop precinct watch law',
  civ_sanitation: 'garbage trash waste recycling dump cleanliness',
  civ_hospital: 'health clinic doctor plague medic',
  civ_neighborhood_clinic: 'neighborhood clinic health doctor medic local affordable',
  civ_medical_research_center: 'medical research trauma center hospital science lore health',
  civ_emergency_ops_center: 'emergency operations disaster shelter earthquake hurricane bunker',
  civ_fire_aviation_base: 'fire aviation helicopter airtanker firefighting station safety',
  civ_police_hq: 'police hq headquarters precinct crime safety law',
  civ_ski_resort: 'ski resort alpine chalet mountain winter gondola snow tourism',
  civ_thermal_spa: 'thermal hot springs mountain spa wellness winter health tourism',
  civ_hilltop_observatory: 'hilltop observatory planetarium telescope astronomy lore stars mountain',
  civ_broadcast_tower: 'broadcast radio tv tower media mayor election approval warning',
  civ_embassy: 'embassy consulate diplomacy rival trade accord envoy',
  civ_convention_center: 'convention expo center worlds fair business park hotel tourism',
  civ_vineyard: 'vineyard winery grapes wine food rural tourism',
  civ_orchard: 'orchard fruit trees farm food rural carbon',
  civ_fishery_cannery: 'fishery cannery fish shoal seafood coastal food',
  civ_vertical_farm: 'vertical farm hydroponic tower clean tech urban food',
  civ_desalination_plant: 'desalination plant seawater water security coastal',
  civ_tidal_surge_barrier: 'tidal surge barrier storm gate king tide hurricane flood defense',
  civ_fusion_reactor: 'fusion reactor tokamak clean zero carbon endgame power electricity',
  civ_cinema: 'cinema multiplex movie theater entertainment culture happiness',
  civ_aquatics_center: 'aquatics rec center swimming pool city games health sports',
  civ_public_bathhouse: 'public bathhouse wellness spa onsen health happiness',
  civ_botanical_conservatory: 'botanical conservatory greenhouse farmers market food carbon',
  civ_cemetery: 'cemetery graveyard burial deathcare hearse funeral',
  civ_crematorium: 'crematorium cremation deathcare ashes funeral',
  civ_homeless_shelter: 'homeless shelter housing affordability camp beds',
  civ_cell_tower: 'cell tower telecom wireless broadband 5g internet signal hilltop office tech',
  civ_fiber_hub: 'fiber hub telecom internet broadband optic switching exchange data office tech',
  civ_prison: 'prison jail corrections custody inmates police crime rehabilitation justice',
  civ_rehab_center: 'rehab center rehabilitation recovery justice prison recidivism counseling clinic',
  civ_early_warning_radar: 'early warning radar doppler disaster tornado hurricane blizzard alert hilltop',
  civ_tsunami_buoy: 'tsunami buoy offshore ocean wave warning coastal hurricane surge water',
  civ_emergency_shelter: 'emergency shelter bunker evacuate disaster tornado tsunami survival beds',
  civ_school: 'education elementary lore students',
  civ_academy: 'scholar lore research knowledge',
  civ_library: 'public library books reading literacy lore education campus study',
  civ_campus_dorm: 'college dormitory residence hall student housing campus university',
  civ_science_hall: 'science research lab observatory engineering stem campus university',
  civ_campus_quad: 'collegiate quad campus green courtyard statue lawn university park',
  civ_campus_field: 'varsity athletic field stadium sports turf football campus university',
  civ_student_union: 'student union commons cafe dining atrium college campus university social',
  civ_lecture_hall: 'lecture hall auditorium rotunda classroom academic college campus university',
  civ_campus_chapel: 'collegiate chapel bell tower carillon gothic spire college campus university',
  civ_bistro: 'bistro cafe coffee bakery dining patio shop restaurant commerce',
  civ_grocer: 'grocer grocery food market produce provisions pantry shop commerce',
  civ_taproom: 'taproom brewpub craft beer pub bar brewery drink nightlife commerce',
  civ_cocktail_bar: 'cocktail lounge speakeasy bar rooftop drinks nightlife pub tavern',
  civ_boutique_arcade: 'boutique shopping arcade gallery clothing furniture retail mall store',
  civ_department_store: 'department store flagship retail anchor mall shopping beaux arts commerce',
  civ_food_plant: 'bakery cannery food processing factory plant grain bread industrial',
  civ_brewery: 'brewery maltings beer fermenter craft beverage industrial grain plant',
  civ_furniture_mill: 'furniture mill joinery woodworking lumber timber cabinet factory industrial',
  civ_textile_plant: 'textile apparel weaving clothing mill factory industrial fashion',
  civ_electronics_plant: 'electronics tech appliance fabrication clean factory industrial semiconductor',
  civ_business_park: 'business park corporate office campus suites commercial company headquarters',
  civ_showroom: 'showroom dealership auto furniture retail park gallery commercial store',
  civ_data_center: 'data center cloud server tech hub r&d campus company digital',
  civ_logistics_hub: 'logistics fulfillment cold storage warehouse freight distribution hub industrial',
  civ_pharma_lab: 'pharma biotech laboratory life sciences clean factory medical industrial',
  civ_auto_plant: 'auto car machinery assembly stamping factory plant manufacturing industrial',
  civ_campsite: 'campsite campground tents campfire pine forest rv nature park recreation',
  civ_naturist_camp: 'naturist nudist naked nude clothing optional campground campsite tents cabins hedge sauna park recreation tourism',
  civ_beach_resort: 'beach resort seaside hotel pool cabanas pier coastal vacation tourism',
  civ_zoo: 'zoo safari wildlife animals savanna penguin aviary aquarium park tourism',
  civ_theme_park_gate: 'theme park kingdom castle entrance gate amusement attraction tourism',
  civ_roller_coaster: 'roller coaster cyclone thrill ride amusement theme park carnival',
  civ_ferris_wheel: 'ferris wheel skyline observation carnival theme park ride attraction',
  civ_water_park: 'water park splash lagoon slides wave pool summer attraction theme park',
  civ_theme_plaza: 'carousel merry go round midway carnival plaza amusement theme park',
  civ_regional_airport: 'regional airport runway flight plane jet aviation air tourist gateway',
  civ_international_airport: 'international airport runway concourse airliner widebody jet flight aviation tourist gateway',
  civ_cruise_terminal: 'cruise ship terminal pier port berth ocean liner harbor coastal tourist gateway',
  civ_tour_bus_depot: 'tour bus hub depot coach sightseeing double decker loop open top transit tourist',
  civ_tour_bus_stop: 'tour bus stop sightseeing coach curbside flag hop on hop off tourist',
  civ_grand_hotel: 'grand hotel luxury lodging rooms hospitality overnight stay guests resort tourism',
  // [feat-aviation]
  civ_airfield: 'airfield airstrip runway airport aviation plane flight modular grow',
  civ_control_tower: 'control tower atc air traffic airport aviation',
  civ_air_terminal: 'airport terminal passenger gates departures arrivals aviation',
  civ_hangar: 'aircraft hangar maintenance airport aviation plane',
  civ_jet_bridge: 'jet bridge boarding gate airbridge airport aviation international',
  civ_hospital_ambulance_bay: 'ambulance bay hospital clinic annex extension emergency medic',
  civ_hospital_research_wing: 'medical research wing hospital annex extension lore health',
  civ_hospital_helipad: 'hospital helipad helicopter air ambulance medic annex extension',
  civ_school_sports_field: 'school sports field track soccer annex extension education land value',
  civ_school_library_annex: 'school library annex extension books education lore',
  civ_fire_extra_bay: 'fire engine bay extra station annex extension truck',
  civ_fire_hazmat_unit: 'hazmat unit fire station annex extension industrial chemical',
  civ_landfill_sorting_plant: 'waste sorting plant landfill recycling annex extension trash',
  civ_mayors_statue: 'mayor statue reward approval election monument landmark civic',
  civ_sovereign_monument: 'sovereign monument treasury sink landmark prestige obelisk spire marble',
  // [/feat-aviation]
  civ_university: 'college campus research education high-tech',
  civ_wonder: 'ziggurat monument marvel prestige',
  civ_solar_colossus: 'wonder mega-wonder sun monument colossus',
  civ_poseidon_harbor: 'wonder mega-wonder ocean sea monument poseidon',
  civ_titan_foundry: 'wonder mega-wonder forge industry monument titan',
  civ_world_tree_sanctum: 'wonder mega-wonder nature tree monument',
  raise_land: 'hill mountain elevation up terraform earth',
  lower_land: 'dig water valley sea down terraform',
  level_terrain: 'flatten plateau grade terrace terraform',
  smooth_slope: 'soften cliff terrace grade road slope',
  carve_river: 'water stream waterfall channel river',
  plant_forest: 'trees woods timber grove nature',
  terra_beach: 'beach sand coast shore boardwalk resort waterfront',
  // [feat-worldgen-terraform]
  sculpt_river: 'river stream channel carve water brush sculpt terraform',
  sculpt_cliff: 'cliff ledge mesa plateau escarpment brush sculpt terraform',
  sculpt_beach: 'beach sand shore coast shallows brush sculpt terraform',
  sculpt_smooth: 'smooth soften slope hillside terrace brush sculpt terraform',
  // [/feat-worldgen-terraform]
  bless_fertility: 'soil meadow farm crop lush',
  spawn_ore: 'gold stone mine mineral vein',
  rain_cloud: 'weather water douse fire storm miracle',
  sun_inspire: 'golden age boost lore miracle',
  heal_shield: 'ward repair cure hp miracle',
  spark_settlers: 'villagers citizens population spawn miracle',
  summon_avatar: 'hero champion deity unit miracle',
  lightning_bolt: 'smite storm zap disaster wrath',
  meteor_strike: 'asteroid crater starfire disaster wrath',
  tornado: 'twister cyclone wind storm disaster wrath',
  volcano: 'lava eruption mountain disaster wrath',
  spawn_dragon: 'boss monster drake fire wyrm wrath',
  spawn_behemoth: 'boss monster golem titan colossus wrath',
  spawn_kraken: 'boss monster sea squid leviathan wrath',
};

export interface ToolSearchHit {
  tool: ToolId;
  label: string;
  icon: string;
  category: SmartCategoryId;
  unlocked: boolean;
}

export function searchTools(query: string, era: EraId = MAX_ERA): ToolSearchHit[] {
  const trimmed = query.trim().toLowerCase();
  if (!trimmed) return [];
  const tokens = trimmed.split(/\s+/).filter(Boolean);

  const scored: Array<{ hit: ToolSearchHit; score: number }> = [];

  for (const tid of ALL_SMART_TOOLS) {
    const def = TOOL_DEFS[tid];
    const cat = getSmartCategoryForTool(tid);
    const catDef = SMART_CATEGORIES[cat];
    const kw = TOOL_KEYWORDS[tid] ?? '';
    const labelLower = def.label.toLowerCase();
    const shortLower = def.shortLabel.toLowerCase();
    const idLower = tid.toLowerCase();
    const descLower = def.description.toLowerCase();
    const shortcutLower = def.shortcut.toLowerCase();
    const haystack = `${idLower} ${shortLower} ${labelLower} ${descLower} ${kw} ${catDef.label.toLowerCase()} ${shortcutLower}`;

    let matchesAll = true;
    for (const tok of tokens) {
      if (!haystack.includes(tok)) {
        matchesAll = false;
        break;
      }
    }
    if (!matchesAll) continue;

    const unlocked = era >= getToolMinEra(tid);
    let score = 0;
    if (shortLower === trimmed || idLower === trimmed || shortcutLower === trimmed) score += 120;
    else if (shortLower.startsWith(trimmed) || labelLower.startsWith(trimmed)) score += 80;
    else if (labelLower.includes(trimmed) || shortLower.includes(trimmed)) score += 55;
    else if (kw.includes(trimmed)) score += 40;
    else score += 20;

    if (PRIMARY_TOOL_SET.has(tid)) score += 8;
    // Unlocked tools always outrank era-locked ones; relevance only orders within each group.
    if (unlocked) score += 1000;

    scored.push({
      score,
      hit: {
        tool: tid,
        label: def.shortLabel || def.label,
        icon: def.icon,
        category: cat,
        unlocked,
      },
    });
  }

  scored.sort((a, b) => b.score - a.score || a.hit.label.localeCompare(b.hit.label));
  return scored.map((s) => s.hit);
}
