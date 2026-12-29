export const MAP_SIZE = 256;
/** Largest save size we still load (older 288² saves are centre-cropped onto MAP_SIZE). */
export const LEGACY_MAX_MAP_SIZE = 288;
export const TILE_W = 48;
export const TILE_H = 24;
export const ELEVATION_PX = 10;

/** The three ages: I Dawn, II Kingdoms, III Metropolis (saves before schemaRevision 8 used five; see migrateLegacyEra). */
export type EraId = 1 | 2 | 3;

export type WorldClimate = 'temperate' | 'mediterranean' | 'tropical' | 'nordic' | 'arid';

export type Season = 'Spring' | 'Summer' | 'Autumn' | 'Winter';

export type TerrainType =
  | 'deep_water'
  | 'water'
  | 'sand'
  | 'grass'
  | 'fertile'
  | 'forest'
  | 'hill'
  | 'mountain'
  | 'lava'
  | 'scorched';

export type ElevationLevel = 0 | 1 | 2 | 3 | 4;

/** `'fish'` is a shoal on shallow water at elevation 0 (`isFishShoal` in `sim/fishing.ts`); `resourceAmount` is its stock. */
export type ResourceNode = 'none' | 'berries' | 'timber' | 'stone' | 'gold_ore' | 'coal' | 'oil' | 'fish';

export type ZoneCategory = 'none' | 'residential' | 'commercial' | 'industrial' | 'mixed';
export type ZoneDensity = 1 | 2 | 3;

export type CardinalDir8 = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7; // N, NE, E, SE, S, SW, W, NW
export type ViewLayerMode = 'surface' | 'underground';

/**
 * Look and small effect variant of a `park` tile (plazas-and-parks, 2026-11-30). Undefined = 'classic', the
 * original Civic Park, so old saves and parks built without a choice are unchanged. See PARK_STYLE_DEFS.
 */
export type ParkStyle = 'classic' | 'garden' | 'town_square' | 'playground' | 'sports' | 'market_square' | 'beach_boardwalk';

export type PlazaStyle = 'cobble_plaza' | 'night_market_street' | 'cafe_promenade';
export type CanalStyle = 'venetian' | 'dutch' | 'modern';
export type ParkCapStyle = 'meadow' | 'promenade' | 'plaza_garden';
export type AerialLineKind = 'gondola' | 'cable_car' | 'funicular';
export type InterchangeKind = 'cloverleaf' | 't_junction' | 'diamond' | 'trumpet' | 'stack' | 'ddi';

/** Wave 5 parallel road corridor drag mode. */
export type ParallelRoadMode = 'off' | 'twin_oneway' | 'parallel' | 'rail_avenue';

/** Wave 5 in-place road modifier brush kind (never mutates `tile.roadStyle`). */
export type RoadModifierKind = 'trees' | 'wide_sidewalks' | 'sound_barriers' | 'bike_lane' | 'bus_lane' | 'truck_ban';

/** Resort design of a `neon_casino` tile. Undefined = the lot's own roll (the old random look), so old saves are unchanged. */
export type CasinoTheme =
  | 'pyramid'
  | 'fountain_tower'
  | 'paris'
  | 'caesars'
  | 'resorts_world'
  | 'sphere'
  | 'guitar'
  | 'venetian'
  | 'mgm_grand'
  | 'wynn'
  | 'excalibur'
  | 'strat'
  | 'nyny'
  | 'flamingo';

export type RoadStyle =
  | 'street'
  | 'dirt'
  | 'cobble'
  | 'one_way'
  | 'tree_avenue'
  | 'bike_green'
  | 'bus_tram'
  | 'bus_lane'
  | 'avenue_4lane'
  | 'highway'
  | 'highway_elevated';

export type BridgeKind =
  | 'wooden_trestle'
  | 'covered_bridge'
  | 'causeway'
  | 'stone_arch'
  | 'drawbridge'
  | 'steel_truss'
  | 'steel_arch'
  | 'cantilever_truss'
  | 'suspension'
  | 'cable_stayed'
  // [feat-infra-lighting]
  | 'tied_arch';
// [/feat-infra-lighting]

export type TransitMode =
  | 'bus'
  | 'tour_bus'
  | 'tram'
  | 'metro'
  | 'el_rail'
  | 'hsr'
  | 'rail'
  | 'freight_rail'
  | 'gondola'
  | 'ferry'
  | 'water_taxi';

export type CommuteMode =
  | 'walk'
  | 'bike'
  | 'car'
  | 'highway'
  | 'park_and_ride'
  | 'bus'
  | 'tram'
  | 'subway'
  | 'rail'
  | 'hsr'
  | 'gondola'
  | 'ferry'
  | 'water_taxi';

export interface ElevatedDeckState {
  kind: 'highway' | 'el_rail' | 'hsr';
  roadDir?: CardinalDir8;
  partnerOffset?: Coord;
  interchangeId?: number;
  interchangeKind?: InterchangeKind;
  isRamp?: boolean;
  rampConnectDir?: CardinalDir8;
  /** AD9 el-rail ramps (sim/elRailRamps.ts): ramp length in tiles and this tile's step (0 = low end). */
  rampLen?: 1 | 2;
  rampStep?: 0 | 1;
  /**
   * AD9 el-rail ramps: what the tile was before the fix-up sloped it. 'viaduct' = a player-built deck tile (it
   * reverts to level deck, never disappears); 'ground' = plain ground track (the deck is removed again).
   */
  rampOrigin?: 'ground' | 'viaduct';
  /**
   * Interchanges auto-built where two ground expressways meet (sim/highwayJunctions.ts): the junction tile the two
   * roads cross at (the geometry centres on it, single-carriageway flyover sloping to grade), and for a T the side
   * the joining road comes from, in the interchange's local +x / -x (see getCloverleafPaths). Absent on El-Hwy ones.
   */
  atGrade?: { x: number; y: number; stem?: 1 | -1 };
  /** Isolated curve geometry for curved Elevated Rail viaducts (`civ_el_rail`). */
  curveGeom?: CurveTileGeom;
  /** Isolated 8-connected diagonal step bitmask (`NE=1, SE=2, SW=4, NW=8`) for curved/diagonal `el_rail` decks. */
  diagEdges?: number;
  /** Corridor capacity upgrade tier (1..4) on `el_rail` viaducts. */
  level?: 1 | 2 | 3 | 4;
}

export interface MountainTunnelTube {
  groupId: number;
  kind: 'road' | 'rail';
  axis: 'NS' | 'EW';
  /** Tunnel bore environment: hillside/mountain or immersed-tube underwater bore. Undefined = 'mountain'. */
  boreKind?: 'mountain' | 'underwater';
  roadStyle?: RoadStyle;
  roadDir?: CardinalDir8;
  ownerCivId: number;
  isPortal?: boolean;
  portalDir?: 0 | 2 | 4 | 6;
}

export interface RciDemand {
  residential: number;
  commercial: number;
  industrial: number;
}

export type StructureType =
  | 'none'
  | 'road'
  | 'bridge'
  | 'town_hall'
  | 'house'
  | 'townhouse'
  | 'villa'
  | 'apartment'
  | 'farm'
  | 'lumber_camp'
  | 'mine'
  | 'workshop'
  | 'warehouse'
  | 'factory'
  | 'shrine'
  | 'market'
  | 'tavern'
  | 'bank'
  | 'emporium'
  | 'dock'
  | 'barracks'
  | 'watchtower'
  | 'citadel'
  | 'sea_fort'
  | 'wonder'
  | 'ruins'
  | 'wall'
  | 'gate'
  | 'aqueduct'
  | 'granary'
  | 'hospital'
  | 'academy'
  | 'forge'
  | 'amphitheater'
  | 'mage_tower'
  | 'airdock'
  | 'park'
  | 'power_plant'
  | 'transit_depot'
  | 'metro_station'
  | 'fire_station'
  | 'police_station'
  | 'recycling_center'
  | 'school'
  | 'high_school'
  | 'university'
  | 'office_tower'
  | 'quay'
  | 'pedestrian_street'
  | 'stadium'
  | 'opera_house'
  | 'botanical_dome'
  | 'rail_track'
  | 'rail_bridge'
  | 'train_station'
  | 'mayors_manor'
  | 'grand_central'
  | 'stock_exchange'
  | 'spaceport'
  | 'ferry_terminal'
  | 'cargo_seaport'
  | 'canal'
  | 'drawbridge'
  | 'solar_colossus'
  | 'poseidon_harbor'
  | 'titan_foundry'
  | 'world_tree_sanctum'
  | 'parking_garage'
  | 'freight_depot'
  | 'transit_portal'
  | 'roundabout'
  | 'toll_booth'
  | 'highway_ramp'
  | 'highway_interchange'
  | 'substation'
  | 'courthouse'
  | 'post_office'
  | 'war_memorial'
  | 'museum'
  | 'lighthouse'
  | 'cathedral'
  | 'observation_tower'
  | 'service_plaza'
  // Utilities overhaul (docs/features/utilities-overhaul.md)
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
  | 'incinerator'
  | 'compost_yard'
  | 'plasma_gasifier'
  // Clean-tech megaprojects (docs/plans/2026-12-19-clean-tech-megaprojects.md)
  | 'offshore_wind'
  | 'heliostat_tower'
  | 'battery_park'
  | 'eco_arcology'
  | 'loft_apartments'
  | 'gallery_loft'
  | 'craft_market'
  | 'library'
  | 'campus_dorm'
  | 'science_hall'
  | 'campus_quad'
  | 'campus_field'
  | 'student_union'
  | 'lecture_hall'
  | 'campus_chapel'
  // Nightlife districts (appended, never reorder: see PACKED_STRUCTURES)
  | 'jazz_club'
  | 'izakaya_alley'
  | 'rooftop_bar'
  | 'karaoke_tower'
  | 'nightclub'
  | 'cabaret_theater'
  | 'night_market'
  | 'neon_casino'
  | 'pool_hall'
  | 'card_room'
  // Venue buildings (appended; see sim/venueTypes.ts)
  | 'arena'
  | 'art_museum'
  | 'natural_history_museum'
  // Diverse commercial & specialty industrial businesses
  | 'bistro'
  | 'grocer'
  | 'taproom'
  | 'cocktail_bar'
  | 'boutique_arcade'
  | 'department_store'
  | 'food_plant'
  | 'brewery'
  | 'furniture_mill'
  | 'textile_plant'
  | 'electronics_plant'
  // Commercial & industrial park companies, factories & fulfillment hubs
  | 'business_park'
  | 'showroom'
  | 'data_center'
  | 'logistics_hub'
  | 'pharma_lab'
  | 'auto_plant'
  // Parks, resorts, zoo & modular theme park structures
  | 'campsite'
  | 'beach_resort'
  | 'zoo'
  | 'theme_park_gate'
  | 'roller_coaster'
  | 'ferris_wheel'
  | 'water_park'
  | 'theme_plaza'
  // Tourism transport, gateways & hospitality (appended; see PACKED_STRUCTURES)
  | 'regional_airport'
  | 'international_airport'
  | 'cruise_terminal'
  | 'tour_bus_depot'
  | 'grand_hotel'
  // [feat-aviation] modular airport pieces (sim/aviation.ts)
  | 'airfield'
  | 'control_tower'
  | 'air_terminal'
  | 'hangar'
  | 'jet_bridge'
  // [/feat-aviation]
  // [feat-city-gameplay-infra] canals/flood, modular seaports, specialized industry (appended; never reorder PACKED_STRUCTURES)
  | 'canal_footbridge'
  | 'water_taxi_stop'
  | 'seawall'
  | 'flood_dam'
  | 'cargo_quay'
  | 'gantry_crane'
  | 'rail_transfer_yard'
  | 'container_yard'
  | 'cruise_pier'
  | 'steel_mill'
  | 'semiconductor_fab'
  // [feat-transit-engineering] (appended; never reorder PACKED_STRUCTURES)
  | 'gondola_station'
  | 'funicular_station'
  | 'grand_central_hall'
  | 'bike_share_dock'
  // [feat-living-waterfronts] nature reserve + waterfront pieces (appended; never reorder PACKED_STRUCTURES)
  | 'reserve_lodge'
  | 'nature_boardwalk'
  | 'wildlife_enclosure'
  | 'coastal_aquarium'
  | 'shore_boardwalk'
  | 'arcade_pier'
  | 'marina_berth'
  | 'yacht_club'
  // [/feat-living-waterfronts]
  // [feat-resource-deposits] (appended; never reorder PACKED_STRUCTURES)
  | 'coal_mine'
  // [/feat-resource-deposits]
  // [feat-resource-deposits-oil] (appended; never reorder PACKED_STRUCTURES)
  | 'oil_derrick'
  | 'refinery'
  // [/feat-resource-deposits-oil]
  // [feat-resource-deposits-fish-game] (appended; never reorder PACKED_STRUCTURES)
  | 'hunting_lodge'
  // [/feat-resource-deposits-fish-game]
  // [feat-city-sim-wave1] (appended; never reorder PACKED_STRUCTURES)
  | 'cemetery'
  | 'crematorium'
  | 'homeless_shelter'
  // [/feat-city-sim-wave1]
  // [feat-city-sim-wave2] (appended; never reorder PACKED_STRUCTURES)
  | 'mayors_statue'
  // [/feat-city-sim-wave2]
  // [feat-endgame-and-building-packs] (appended; never reorder PACKED_STRUCTURES)
  | 'neighborhood_clinic'
  | 'medical_research_center'
  | 'emergency_ops_center'
  | 'fire_aviation_base'
  | 'police_hq'
  | 'ski_resort'
  | 'thermal_spa'
  | 'hilltop_observatory'
  | 'broadcast_tower'
  | 'embassy'
  | 'convention_center'
  | 'vineyard'
  | 'orchard'
  | 'fishery_cannery'
  | 'vertical_farm'
  | 'desalination_plant'
  | 'tidal_surge_barrier'
  | 'fusion_reactor'
  | 'cinema'
  | 'aquatics_center'
  | 'public_bathhouse'
  | 'botanical_conservatory'
  // [/feat-endgame-and-building-packs]
  // Pride & naturist wave (appended; see PACKED_STRUCTURES)
  | 'gay_bar'
  | 'naturist_camp'
  // [feat-treasury-sinks] (appended; never reorder PACKED_STRUCTURES)
  | 'sovereign_monument'
  // [/feat-treasury-sinks]
  // [feat-phase3-buildings] (appended; never reorder PACKED_STRUCTURES)
  | 'fishing_wharf'
  | 'cannery'
  | 'commemorative_plaza'
  // [/feat-phase3-buildings]
  // [feat-hydro-dam] (appended; never reorder PACKED_STRUCTURES)
  | 'hydro_dam'
  // [/feat-hydro-dam]
  // [feat-mixed-use-zoning] (appended; never reorder PACKED_STRUCTURES)
  | 'shophouse'
  | 'mixed_block'
  | 'mixed_tower'
  // [/feat-mixed-use-zoning]
  // [feat-service-extensions] (appended; never reorder PACKED_STRUCTURES)
  | 'hospital_ambulance_bay'
  | 'hospital_research_wing'
  | 'hospital_helipad'
  | 'school_sports_field'
  | 'school_library_annex'
  | 'fire_extra_bay'
  | 'fire_hazmat_unit'
  | 'landfill_sorting_plant'
  // [/feat-service-extensions]
  // [feat-transit-hubs] (appended; never reorder PACKED_STRUCTURES)
  | 'transit_hub'
  | 'ferry_transit_hub'
  // [/feat-transit-hubs]
  // [feat-modular-industry] (appended; never reorder PACKED_STRUCTURES)
  | 'sawmill'
  | 'paper_mill'
  | 'ore_extractor'
  | 'grand_bakery'
  | 'printing_press_works'
  | 'mega_gigafactory'
  // [/feat-modular-industry]
  // [feat-telecom-corrections] (appended; never reorder PACKED_STRUCTURES)
  | 'cell_tower'
  | 'fiber_hub'
  | 'prison'
  | 'rehab_center'
  // [/feat-telecom-corrections]
  // [feat-disaster-prep] (appended; never reorder PACKED_STRUCTURES)
  | 'early_warning_radar'
  | 'tsunami_buoy'
  | 'emergency_shelter'
  // [/feat-disaster-prep]
  ;

export type ToolId =
  | 'inspect'
  | 'pan'
  | 'command_units'
  | 'smite_clear'
  | 'rally_banner'
  | 'zone_res'
  | 'zone_com'
  | 'zone_ind'
  | 'zone_mixed'
  | 'zone_dezone'
  | 'paint_district'
  | 'erase_district'
  | 'civ_road'
  | 'civ_house'
  | 'civ_townhouse'
  | 'civ_villa'
  | 'civ_apartment'
  | 'civ_farm'
  | 'civ_industry'
  | 'civ_workshop'
  | 'civ_warehouse'
  | 'civ_factory'
  | 'civ_shrine'
  | 'civ_market'
  | 'civ_tavern'
  | 'civ_bank'
  | 'civ_emporium'
  | 'civ_office'
  | 'civ_barracks'
  | 'civ_defense'
  | 'civ_citadel'
  | 'civ_sea_fort'
  | 'civ_wonder'
  | 'civ_wall'
  | 'civ_academy'
  | 'civ_forge'
  | 'civ_culture'
  | 'civ_arcane'
  | 'civ_muster'
  | 'raise_land'
  | 'lower_land'
  | 'plant_forest'
  | 'terra_beach'
  | 'bless_fertility'
  | 'spawn_ore'
  | 'rain_cloud'
  | 'sun_inspire'
  | 'heal_shield'
  | 'spark_settlers'
  | 'summon_avatar'
  | 'lightning_bolt'
  | 'meteor_strike'
  | 'tornado'
  | 'volcano'
  | 'civ_aqueduct'
  | 'civ_granary'
  | 'civ_hospital'
  | 'civ_gate'
  | 'civ_outpost'
  | 'civ_airdock'
  | 'civ_park'
  | 'civ_power'
  | 'civ_transit'
  | 'civ_metro'
  | 'civ_fire'
  | 'civ_police'
  | 'civ_sanitation'
  | 'civ_school'
  | 'civ_high_school'
  | 'civ_university'
  | 'civ_quay'
  | 'civ_plaza'
  | 'civ_stadium'
  | 'civ_opera'
  | 'civ_biodome'
  | 'civ_rail'
  | 'civ_train_station'
  | 'civ_viaduct_station'
  | 'civ_subway'
  | 'civ_manor'
  | 'civ_grand_central'
  | 'civ_exchange'
  | 'civ_spaceport'
  | 'spawn_dragon'
  | 'spawn_behemoth'
  | 'spawn_kraken'
  | 'civ_ferry_terminal'
  | 'civ_cargo_seaport'
  | 'civ_canal'
  | 'civ_drawbridge'
  | 'civ_solar_colossus'
  | 'civ_poseidon_harbor'
  | 'civ_titan_foundry'
  | 'civ_world_tree_sanctum'
  | 'civ_highway'
  | 'civ_highway_ramp'
  | 'civ_interchange_t'
  | 'civ_interchange_clover'
  | 'civ_roundabout'
  | 'civ_toll_booth'
  | 'civ_bus_stop'
  | 'civ_tram_stop'
  | 'civ_parking'
  | 'civ_el_rail'
  | 'civ_transit_portal'
  | 'civ_freight_depot'
  | 'civ_substation'
  | 'civ_courthouse'
  | 'civ_post_office'
  | 'civ_war_memorial'
  | 'civ_museum'
  | 'civ_lighthouse'
  | 'civ_cathedral'
  | 'civ_observation_tower'
  | 'civ_service_plaza'
  | 'civ_gas_plant'
  | 'civ_wind_turbine'
  | 'civ_solar_farm'
  | 'civ_nuclear_plant'
  | 'civ_water_well'
  | 'civ_water_pump'
  | 'civ_water_tower'
  | 'civ_water_treatment'
  | 'civ_sewage_outfall'
  | 'civ_sewage_plant'
  | 'civ_landfill'
  | 'civ_incinerator'
  | 'civ_compost'
  | 'civ_plasma_waste'
  | 'civ_offshore_wind'
  | 'civ_heliostat_tower'
  | 'civ_battery_park'
  | 'civ_skybridge'
  | 'civ_eco_arcology'
  | 'civ_adapt_reuse'
  | 'civ_library'
  | 'civ_campus_dorm'
  | 'civ_science_hall'
  | 'civ_campus_quad'
  | 'civ_campus_field'
  | 'civ_student_union'
  | 'civ_lecture_hall'
  | 'civ_campus_chapel'
  | 'civ_jazz_club'
  | 'civ_izakaya_alley'
  | 'civ_rooftop_bar'
  | 'civ_karaoke_tower'
  | 'civ_nightclub'
  | 'civ_cabaret_theater'
  | 'civ_night_market'
  | 'civ_neon_casino'
  | 'civ_pool_hall'
  | 'civ_card_room'
  | 'civ_gay_bar'
  | 'civ_arena'
  | 'civ_art_museum'
  | 'civ_natural_history_museum'
  | 'civ_bistro'
  | 'civ_grocer'
  | 'civ_taproom'
  | 'civ_cocktail_bar'
  | 'civ_boutique_arcade'
  | 'civ_department_store'
  | 'civ_food_plant'
  | 'civ_brewery'
  | 'civ_furniture_mill'
  | 'civ_textile_plant'
  | 'civ_electronics_plant'
  | 'civ_business_park'
  | 'civ_showroom'
  | 'civ_data_center'
  | 'civ_logistics_hub'
  | 'civ_pharma_lab'
  | 'civ_auto_plant'
  | 'civ_campsite'
  | 'civ_naturist_camp'
  | 'civ_beach_resort'
  | 'civ_zoo'
  | 'civ_theme_park_gate'
  | 'civ_roller_coaster'
  | 'civ_ferris_wheel'
  | 'civ_water_park'
  | 'civ_theme_plaza'
  | 'civ_regional_airport'
  | 'civ_international_airport'
  | 'civ_cruise_terminal'
  | 'civ_tour_bus_depot'
  | 'civ_tour_bus_stop'
  | 'civ_grand_hotel'
  // [feat-aviation]
  | 'civ_airfield'
  | 'civ_control_tower'
  | 'civ_air_terminal'
  | 'civ_hangar'
  | 'civ_jet_bridge'
  // [/feat-aviation]
  | 'level_terrain'
  | 'smooth_slope'
  | 'carve_river'
  // [feat-worldgen-terraform]
  | 'sculpt_river'
  | 'sculpt_cliff'
  | 'sculpt_beach'
  | 'sculpt_smooth'
  // [/feat-worldgen-terraform]
  // [feat-city-gameplay-infra]
  | 'civ_canal_footbridge'
  | 'civ_water_taxi_stop'
  | 'civ_seawall'
  | 'civ_flood_dam'
  | 'civ_cargo_quay'
  | 'civ_gantry_crane'
  | 'civ_rail_transfer_yard'
  | 'civ_container_yard'
  | 'civ_cruise_pier'
  | 'civ_interchange_diamond'
  | 'civ_interchange_trumpet'
  | 'civ_interchange_stack'
  | 'civ_roundabout_grand'
  | 'civ_avenue_tram_corridor'
  | 'civ_steel_mill'
  | 'civ_semiconductor_fab'
  // [feat-transit-engineering]
  | 'civ_gondola_station'
  | 'civ_gondola_line'
  | 'civ_cable_car_line'
  | 'civ_funicular_station'
  | 'civ_funicular_line'
  | 'civ_road_tunnel'
  | 'civ_rail_tunnel'
  | 'civ_sunken_highway'
  | 'civ_park_cap'
  | 'civ_hsr'
  | 'civ_grand_central_3x3'
  | 'civ_grand_central_4x4'
  | 'civ_bike_lane'
  | 'civ_bike_share'
  // [feat-living-waterfronts]
  | 'civ_reserve_lodge'
  | 'civ_nature_boardwalk'
  | 'civ_wildlife_enclosure'
  | 'civ_coastal_aquarium'
  | 'civ_shore_boardwalk'
  | 'civ_arcade_pier'
  | 'civ_marina_berth'
  | 'civ_yacht_club'
  | 'paint_beach'
  // [/feat-living-waterfronts]
  // [feat-resource-deposits]
  | 'civ_coal_mine'
  // [/feat-resource-deposits]
  // [feat-resource-deposits-oil]
  | 'civ_oil_derrick'
  | 'civ_refinery'
  // [/feat-resource-deposits-oil]
  // [feat-resource-deposits-fish-game]
  | 'civ_hunting_lodge'
  // [/feat-resource-deposits-fish-game]
  // [feat-city-sim-wave1]
  | 'civ_cemetery'
  | 'civ_crematorium'
  | 'civ_homeless_shelter'
  // [/feat-city-sim-wave1]
  // [feat-city-sim-wave2]
  | 'civ_mayors_statue'
  // [/feat-city-sim-wave2]
  // [feat-endgame-and-building-packs]
  | 'civ_neighborhood_clinic'
  | 'civ_medical_research_center'
  | 'civ_emergency_ops_center'
  | 'civ_fire_aviation_base'
  | 'civ_police_hq'
  | 'civ_ski_resort'
  | 'civ_thermal_spa'
  | 'civ_hilltop_observatory'
  | 'civ_broadcast_tower'
  | 'civ_embassy'
  | 'civ_convention_center'
  | 'civ_vineyard'
  | 'civ_orchard'
  | 'civ_fishery_cannery'
  | 'civ_vertical_farm'
  | 'civ_desalination_plant'
  | 'civ_tidal_surge_barrier'
  | 'civ_fusion_reactor'
  | 'civ_cinema'
  | 'civ_aquatics_center'
  | 'civ_public_bathhouse'
  | 'civ_botanical_conservatory'
  // [/feat-endgame-and-building-packs]
  // [feat-treasury-sinks]
  | 'civ_sovereign_monument'
  // [/feat-treasury-sinks]
  // [feat-phase3-buildings]
  | 'civ_fishing_wharf'
  | 'civ_cannery'
  | 'civ_commemorative_plaza'
  // [/feat-phase3-buildings]
  // [feat-hydro-dam]
  | 'civ_hydro_dam'
  // [/feat-hydro-dam]
  // [feat-service-extensions]
  | 'civ_hospital_ambulance_bay'
  | 'civ_hospital_research_wing'
  | 'civ_hospital_helipad'
  | 'civ_school_sports_field'
  | 'civ_school_library_annex'
  | 'civ_fire_extra_bay'
  | 'civ_fire_hazmat_unit'
  | 'civ_landfill_sorting_plant'
  // [/feat-service-extensions]
  // [feat-transit-hubs]
  | 'civ_transit_hub'
  | 'civ_ferry_transit_hub'
  // [/feat-transit-hubs]
  // [feat-road-tools-w5]
  | 'civ_interchange_ddi'
  // [/feat-road-tools-w5]
  // [feat-modular-industry]
  | 'civ_sawmill'
  | 'civ_paper_mill'
  | 'civ_ore_extractor'
  | 'civ_grand_bakery'
  | 'civ_printing_press_works'
  | 'civ_mega_gigafactory'
  // [/feat-modular-industry]
  // [feat-telecom-corrections]
  | 'civ_cell_tower'
  | 'civ_fiber_hub'
  | 'civ_prison'
  | 'civ_rehab_center'
  // [/feat-telecom-corrections]
  // [feat-disaster-prep]
  | 'civ_early_warning_radar'
  | 'civ_tsunami_buoy'
  | 'civ_emergency_shelter';
  // [/feat-disaster-prep]

/** What an AI civ's industry still lacks, from `computeIndustrialNeeds` (how many more of each to build). */
export interface IndustrialNeeds {
  granaries: number;
  warehouses: number;
  goodsMakers: number;
}

export type UtilityShortage = 'none' | 'road' | 'water' | 'power' | 'job';

export type RushHourPhase = 'morning_rush' | 'midday_freight' | 'evening_rush' | 'quiet_night';

/** Why a trip is made (see sim/tripPurposes.ts): the commute, short errands, going out, long trips, or sightseeing tourism. */
export type TripPurpose = 'work' | 'errand' | 'leisure' | 'longhaul' | 'tourism';

export type DistrictSpecialization =
  | 'general'
  | 'forestry'
  | 'mining'
  | 'agri_food'
  | 'tech_office'
  | 'tourism_leisure'
  | 'nightlife_quarter'
  | 'university_campus'
  // [feat-district-identity]
  | 'arts_district'
  | 'financial_district'
  | 'historic_waterfront'
  | 'night_market';
  // [/feat-district-identity]

export type IntersectionControlMode =
  | 'auto'
  | 'transit_priority'
  | 'ns_priority'
  | 'ew_priority'
  | 'all_way_stop';

export type DistrictPolicyKey = keyof DistrictPolicies;

export type EdgeTradeUtilityMode = 'auto' | 'export' | 'import' | 'off';

export interface EdgeTradePolicy {
  power: EdgeTradeUtilityMode;
  water: EdgeTradeUtilityMode;
}

export interface DistrictPolicies {
  highRiseBan: boolean;
  ecoDistrict: boolean;
  freeTransitPass: boolean;
  taxRelief: boolean;
  historicPreservation?: boolean;
  inclusionaryZoning?: boolean;
  rentStabilization?: boolean;
  // [feat-gameplay-sim-depth] Per-district urban planning toggles (optional for backward compatibility)
  pedestrianCore?: boolean;
  historicHeightCap?: boolean;
  cleanAirZone?: boolean;
  nightlifeZone?: boolean;
  // [feat-road-tools-w5]
  heavyTrafficBan?: boolean;
  noParkingMinimums?: boolean;
}

export type DistrictArchTheme =
  | 'auto_era'
  | 'classical_mediterranean'
  | 'brick_art_deco'
  | 'glass_metropolis'
  | 'living_pantheon'
  | 'nyc_brownstone'
  | 'parisian_haussmann'
  | 'tokyo_modern'
  | 'nordic_timber'
  | 'london_victorian'
  | 'venetian_waterfront'
  | 'neo_seoul_cyberpunk'
  | 'hong_kong_kowloon'
  | 'chicago_prairie'
  | 'gulf_arabesque'
  | 'latin_colonial'
  | 'dutch_canal'
  | 'ottoman_bosphorus';

export type CongestionPricingTier = 'off' | 'standard' | 'peak_surge';
export type DistrictParkingFeeTier = 'free' | 'low' | 'standard' | 'high';
export type TransitScheduleMode = 'all_day' | 'rush_express' | 'night_owl';

export interface CityDistrict {
  id: number;
  civId: number;
  name: string;
  color: string;
  specialization: DistrictSpecialization;
  policies: DistrictPolicies;
  archTheme?: DistrictArchTheme;
  congestionTier?: CongestionPricingTier;
  /** (saved) District-wide parking fee tier (unset = 'free'). */
  parkingFeeTier?: DistrictParkingFeeTier;
  /** `totalTicks` until which an Urban Renewal Grant shields this district from new blight. */
  renewalUntilTick?: number;
  // [feat-district-identity]
  /** (saved) True once the player has typed a name; undefined = still the generated name. */
  customName?: boolean;
  // [/feat-district-identity]
}

export interface TransitLine {
  id: string;
  civId: number;
  name?: string;
  color?: string;
  from: Coord;
  to: Coord;
  mode: TransitMode;
  serviceKind?: 'passenger' | 'freight' | 'express';
  schedule?: TransitScheduleMode;
  headwayMin?: number;
  overcrowded?: boolean;
  stationTransferBonus?: number;
  /** Phase 2: daily commute trips the solver assigned to this line (stop catchments cover both trip ends). */
  tripRiders?: number;
  /** Phase 2: commute trips that chose this line before overflow past its capacity went back to the car. */
  tripDemand?: number;
  /** Phase 2: daily boardings per stop (from, stops, to), from the same trip assignment. */
  stopBoardings?: Array<{ x: number; y: number; boardings: number }>;
  fleetSize?: number;
  /** Paid vehicle/consist capacity upgrade tier (1 = Standard, 2 = Articulated, 3 = Double-Deck, 4 = Automated Express). */
  capacityLevel?: 1 | 2 | 3 | 4;
  /** True once the player chose a fleet size; otherwise the sim auto-sizes it from demand on every rebuild. */
  fleetUserSet?: boolean;
  fareTier?: 'free' | 'standard' | 'premium';
  customEdited?: boolean;
  riders: number;
  eventSurgeRiders?: number;
  /** (not saved) Extra seasonal tourist riders generated by nearby seasonal attractions. */
  seasonalTouristRiders?: number;
  peakLoadPct?: number;
  fareRevenue?: number;
  operatingCost?: number;
  path?: Coord[];
  stops?: Coord[];
  /** True when the line closes back from `to` to `from` as a continuous Circle / Loop route. */
  loop?: boolean;
  isTransferHub?: boolean;
}

/** (saved) Aerial gondola, cable car, or mountain funicular line definition. */
export interface AerialTransitLine {
  id: string;
  ownerCivId: number;
  kind: AerialLineKind;
  name: string;
  color?: string;
  from: Coord;
  to: Coord;
  pylons: Coord[];
  cabins: number;
  /** (saved) Most cabins ever paid for on this line, so putting removed cabins back is free. Absent = the current count. */
  paidCabins?: number;
  /** (saved) Fare tier for aerial rides (default 'standard'). */
  fareTier?: 'free' | 'standard' | 'premium';
  /** (saved) Paid cabin/consist capacity tier 1..4 (default 1). */
  capacityLevel?: 1 | 2 | 3 | 4;
  /** Derived per citySystems/trafficSolver pass (not saved). */
  riders?: number;
  /** Derived per citySystems pass (not saved). */
  dailyTourists?: number;
  /** Derived per trafficSolver pass (not saved). */
  headwayMin?: number;
  /** Derived per trafficSolver pass (not saved). */
  peakLoadPct?: number;
  /** Derived per trafficSolver pass (not saved). */
  overcrowded?: boolean;
  /** Derived per trafficSolver pass (not saved). */
  fareRevenue?: number;
  /** Derived per trafficSolver pass (not saved). */
  operatingCost?: number;
  /** Derived per citySystems pass (not saved): true when storm/tornado winds hold suspended cabins. */
  windHold?: boolean;
  /** Derived per citySystems pass (not saved): destination-anchored scenic/tourism strength. */
  destinationScore?: number;
  /** Derived per citySystems pass (not saved): top destination anchor names near terminals. */
  destinationNames?: string[];
  /** Derived per citySystems pass (not saved): seasonal demand multiplier for this line's destination. */
  seasonalDemandMult?: number;
}

export type OverlayMode =
  | 'none'
  | 'realms'
  | 'zoning'
  | 'fertility'
  | 'resources'
  | 'faith'
  | 'threats'
  | 'civic'
  | 'trade'
  | 'traffic'
  | 'land_value'
  | 'utilities'
  | 'noise'
  | 'services'
  | 'network_gaps'
  | 'tourism'
  | 'defense';

export type MapPreset =
  | 'living_pantheon'
  | 'archipelago_realms'
  | 'twin_continents'
  | 'volcanic_caldera'
  // [feat-worldgen-terraform]
  | 'alpine_fjord'
  | 'river_delta'
  | 'twin_peninsula'
  | 'atoll_lagoon'
  | 'canyon_gorge'
  | 'coastal_highlands';
  // [/feat-worldgen-terraform]

/** Parametric climate & terrain modifiers for the Map Generator Studio. All zero/omitted = preset default. */
export interface MapGenOptions {
  /** Sea level offset: -0.5 (low sea) .. 0 (default) .. +0.5 (high sea / more islands). */
  waterLevel?: number;
  /** Mountain & ridge intensity: -0.5 (flatter plains) .. 0 (default) .. +0.5 (tall peaks). */
  mountains?: number;
  /** Forest & lushness bias: -0.5 (arid/open) .. 0 (default) .. +0.5 (dense woods). */
  forests?: number;
  /** Extra winding rivers carved across lowlands: 0 (preset default) .. 4. */
  rivers?: number;
  /** Natural resource richness (ore, stone, timber, berries): -0.5 (scarce) .. 0 (default) .. +0.5 (abundant). */
  resources?: number;
  /** Visual climate/biome palette applied when rendering this world. Default 'temperate'. */
  climate?: WorldClimate;
}

/**
 * [feat-terrain-combat] How the land changes one hit: the attacker's damage multiplier, the defender's damage-taken
 * multiplier and extra attack range in tiles. All neutral is { attackMult: 1, damageTakenMult: 1, rangeBonus: 0 }.
 */
export interface TerrainCombatMods {
  attackMult: number;
  damageTakenMult: number;
  rangeBonus: number;
}

export interface Coord {
  x: number;
  y: number;
}

export type CameraRotation = 0 | 1 | 2 | 3;
export type SurveyGridMode = 'off' | 'build' | 'full';
export type RoadAutoZoneChoice = 'none' | 'residential' | 'commercial' | 'industrial';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
  rotation?: CameraRotation;
}

export interface CurveTileGeom {
  /** Tile-local quadratic Bezier entry point [fx, fz] (world = [tx + fx, ty + fz]). */
  inPt: [number, number];
  /** Tile-local quadratic Bezier control point [fx, fz] via de Casteljau sub-division. */
  ctrlPt: [number, number];
  /** Tile-local quadratic Bezier exit point [fx, fz]. */
  outPt: [number, number];
  /** Unit entry tangent [dx, dz] at inPt (pointing forward along curve). */
  tIn: [number, number];
  /** Unit exit tangent [dx, dz] at outPt (pointing forward along curve). */
  tOut: [number, number];
  /** Unit tangent [tx, tz] at tile midpoint along curve direction. */
  tangent: [number, number];
  /** Signed curvature kappa at tile midpoint (0 for collinear/degenerate). */
  curvature: number;
  /** Parent Bezier start parameter in [0, 1]. */
  t0: number;
  /** Parent Bezier end parameter in [0, 1]. */
  t1: number;
  /** Cumulative arc length in tiles at inPt from corridor start (phase-locked dashes/sleepers). */
  s0?: number;
  /** Corridor tile index (0, 1, ...) for catenary/tree spacing. */
  seq?: number;
}

/** Resolve the rail curve geometry on a tile (isolated `railCurveGeom` on shared road+rail tiles, or `curveGeom` on pure rail tiles). */
export function getRailCurveGeom(t: Tile | undefined): CurveTileGeom | undefined {
  if (!t) return undefined;
  if (t.railCurveGeom) return t.railCurveGeom;
  if (t.structure === 'rail_track' || t.structure === 'rail_bridge' || t.tunnelTube?.kind === 'rail') {
    return t.curveGeom;
  }
  return undefined;
}

/** Resolve isolated curve geometry for an Elevated Rail (`el_rail`) viaduct tile. */
export function getElRailCurveGeom(t: Tile | undefined): CurveTileGeom | undefined {
  return t?.elevatedDeck?.kind === 'el_rail' ? t.elevatedDeck.curveGeom : undefined;
}

/** Resolve isolated curve geometry for an underground Subway (`subwayTunnel`) bore tile. */
export function getSubwayCurveGeom(t: Tile | undefined): CurveTileGeom | undefined {
  return t?.subwayTunnel ? t.subwayCurveGeom : undefined;
}

export interface Tile {
  x: number;
  y: number;
  terrain: TerrainType;
  elevation: ElevationLevel;
  moisture: number;
  fertility: number;
  resourceNode: ResourceNode;
  resourceAmount: number;
  ownerCivId: number | null;
  zone: ZoneCategory;
  zoneDensity: ZoneDensity;
  structure: StructureType;
  structureEra: EraId;
  level: 1 | 2 | 3 | 4;
  hp: number;
  maxHp: number;
  buildProgress: number;
  blessedTimer: number;
  plagueTimer: number;
  onFire: number;
  lavaAge: number;
  variant: number;
  roadStyle?: RoadStyle;
  /** Park tiles only: the chosen style (undefined = 'classic'). */
  parkStyle?: ParkStyle;
  /** (saved) Pedestrian plaza tiles only: visual & gameplay style (undefined = 'cobble_plaza'). */
  plazaStyle?: PlazaStyle;
  /** (saved) Canal tiles only: architectural bank style (undefined = district/era default). */
  canalStyle?: CanalStyle;
  /** Casino tiles only: the chosen resort design (undefined = rolled from the lot). */
  casinoTheme?: CasinoTheme;
  /** Roller coaster tiles only: player-customized 3D coaster blueprint (undefined = default Cyclone). */
  customCoaster?: CustomCoasterDesign;
  subwayTunnel?: boolean;
  hasSubwayStation?: boolean;
  /**
   * Viaduct Station (`civ_viaduct_station`): this tile's straight Elevated Rail deck carries an open-air platform halt
   * with stairs down to the street. A marker, not a building: what is under the deck (open ground, a street, a plaza,
   * track) stays as it is. Only meaningful while `elevatedDeck.kind === 'el_rail'`; see `isViaductStation`.
   */
  viaductHalt?: boolean;
  waterPipe?: boolean;
  hasRailCrossing?: boolean;
  hasOverpass?: boolean;
  isTunnel?: boolean;
  hasBusStop?: boolean;
  hasTourBusStop?: boolean;
  transferHub?: boolean;
  roadConnected?: boolean;
  trafficLoad?: number;
  landValue?: number;
  pollution?: number;
  powered?: boolean;
  watered?: boolean;
  missingUtility?: UtilityShortage;
  transitCoverage?: number;
  wasteLoad?: number;
  /** Landfill primary tile: how full it is, 0-100 (saved). See src/sim/utilities/waste.ts. */
  landfillFill?: number;
  /** Meltdown ruins primary tile: world tick the fallout ends (saved). See src/sim/utilities/power.ts. */
  falloutUntil?: number;
  /**
   * Closed-down building: the `ctx.totalTicks` stamp of the closure (saved). Undefined means occupied.
   * Helpers live in src/sim/vacancy.ts.
   */
  vacantSince?: number;
  /** Water tile: raw-sewage contamination, 0-100 (saved). See src/sim/utilities/water.ts. */
  waterContam?: number;
  /** Derived each citySystems pass (not saved): this building's wastewater is treated. */
  sewered?: boolean;
  crimeRisk?: number;
  fireCoverage?: boolean;
  safetyCoverage?: boolean;
  sanitationCoverage?: boolean;
  /** Derived each citySystems pass (not saved): inside a recycling centre's radius, so it makes 30% less trash. */
  recycleCoverage?: boolean;
  /** (saved) The architecture roll the player picked for this lot, 1..MAX_DESIGN_SEED; undefined = the original design. See render3d/buildings/designSeed.ts. */
  designSeed?: number;
  /** (saved) The structure `designSeed` was set for. The seed is ignored once something else stands here. */
  designSeedSt?: StructureType;
  /** Never saved: the look being tried on this lot by the design picker (0 = the original), see previewLotDesign. */
  previewSeed?: number;
  /** Derived each citySystems pass (not saved): which ordinance marks to draw here, see sim/ordinanceLooks.ts. */
  ordLook?: number;
  educationAccess?: number;
  districtId?: number | null;
  retailStock?: number;
  historic?: boolean;
  /** (saved, key 'sb') Skybridge from this high-rise to the one at x,y; held by the lower-index endpoint's primary tile. Undefined = none. */
  skybridgeTo?: { x: number; y: number };
  /** (saved, key 'ar') The industrial structure this lot was before adaptive reuse converted it. Undefined = never converted. */
  adaptedFrom?: StructureType;
  breached?: boolean;
  blockaded?: boolean;
  multiTileOrigin?: Coord | null;
  multiTileSize?: { w: number; h: number } | null;
  /** Player-chosen cardinal facing (0=+Z/South, 1=+X/East, 2=-Z/North, 3=-X/West). Undefined = auto frontRot. */
  buildingRot?: 0 | 1 | 2 | 3;
  drawbridgeOpen?: boolean;
  roadDir?: CardinalDir8;
  diagEdges?: number;
  curveGeom?: CurveTileGeom;
  railCurveGeom?: CurveTileGeom;
  bridgeKind?: BridgeKind;
  bridgeGroupId?: number;
  elevatedDeck?: ElevatedDeckState;
  tunnelTube?: MountainTunnelTube;
  manualStopKind?: 'bus' | 'tram' | 'tour_bus';
  /**
   * AD9: derived each evaluateCitySystems pass (not saved): which road neighbours (N=1, E=2, S=4, W=8) a tram line's
   * route continues to from this tile. The 3D road builder lays tram track and overhead wire along these arms.
   */
  tramRouteMask?: number;
  tollFee?: 1 | 2 | 4;
  tollRevenue?: number;
  roadCondition?: number;
  noiseLevel?: number;
  parkingOccupancyPct?: number;
  bottleneckDelaySec?: number;
  dirFlow?: [number, number, number, number];
  roadWithin4?: boolean;
  hasWaterfall?: boolean;
  stockout?: boolean;
  builtYear?: number;
  blightLevel?: number;
  floodTimer?: number;
  ruinArtifactSeed?: number;
  excavated?: boolean;
  /** Set when a building collapsed (fire, disaster, war) into this ruins tile, or when preserved as an Archaeological Park. Unset ruins are genuine ancient/world-gen ruins. */
  ruinKind?: 'collapsed' | 'archaeological_park';
  eventSurgeLoad?: number;
  underCanal?: boolean;
  breachedGate?: boolean;
  /** Isolated curve geometry for underground `subwayTunnel` bores. */
  subwayCurveGeom?: CurveTileGeom;
  /** Isolated 8-connected diagonal step bitmask (`NE=1, SE=2, SW=4, NW=8`) for curved/diagonal `subwayTunnel` bores. */
  subwayDiagEdges?: number;
  /** Underground subway corridor signaling/capacity tier (1..4). */
  subwayLevel?: 1 | 2 | 3 | 4;
  /** Cardinal facing (0..3) for road-top sidewalk `hasSubwayStation` stairwell entrances. */
  subwayStationRot?: 0 | 1 | 2 | 3;
  /** (saved) Recessed expressway trench (`roadStyle === 'highway'`). */
  sunkenHighway?: boolean;
  /** (saved) Snap-on green park lid ("Big Dig") over a sunken highway. */
  parkCapStyle?: ParkCapStyle;
  /** (saved) Paintable protected green cycleway along streets, avenues, bridges, canals, or quays. */
  hasBikeLane?: boolean;
  /** (saved, key 'bln') Dedicated curbside bus lane along a paved surface road without changing roadStyle. */
  hasBusLane?: boolean;
  /** (saved, key 'str') Street trees planted along outer sidewalks without changing roadStyle. */
  hasStreetTrees?: boolean;
  /** (saved, key 'wsw') Widened pedestrian promenade sidewalks without changing roadStyle. */
  hasWideSidewalks?: boolean;
  /** (saved, key 'sbr') Acoustic sound barriers lining road/highway edges without changing roadStyle. */
  hasSoundBarriers?: boolean;
  /** (saved, key 'htb') Per-street Heavy Traffic / Truck Ban diverting through-freight off this road. */
  heavyTrafficBan?: boolean;
  /** (saved, key 'nsp') Bans curb street parking along this road tile to reclaim +18% lane capacity. */
  noStreetParking?: boolean;
  /** (saved, key 'pf') Per-garage parking fee override (0|1|2|4 gold); undefined inherits district tier. */
  parkingFee?: 0 | 1 | 2 | 4;
  /** (saved, key 'ic') Per-intersection signal timing / priority mode (unset or 'auto' = standard signal). */
  intersectionControl?: IntersectionControlMode;
  /** (saved, key 'cu') Burials stored on a primary `cemetery` tile (0..capacity). */
  cemeteryUsed?: number;
  /** (saved, key 'ctr') True while a cemetery is transferring remains to a crematorium to reclaim space. */
  cemeteryTransferring?: boolean;
  /** (saved, key 'ccn') True when a full/historic cemetery has been consecrated as a Historic Memorial Park. */
  cemeteryConsecrated?: boolean;
  /** (saved, key 'hmp') True when an informal homeless encampment occupies a park or vacant lot. */
  hasEncampment?: boolean;
  /** (derived, not packed) Impounded hydroelectric reservoir depth above terrain elevation (> 0). */
  reservoirDepth?: number;
  /** (derived, not packed) World-space Y height of the impounded reservoir surface. */
  reservoirWaterY?: number;
  /** (derived, not packed) Owning primary `hydro_dam` coordinate key (`"${damX},${damY}"`). */
  reservoirDamKey?: string;
}

export type CivDoctrine = 'peaceful' | 'balanced' | 'conquest';
export type MilitaryStance = 'guard' | 'rally' | 'assault';
export type MusterRoleChoice =
  | 'auto'
  | 'soldier'
  | 'archer'
  | 'ranger'
  | 'cavalry'
  | 'sapper'
  | 'siege'
  | 'mage'
  | 'paladin'
  | 'warship';
export type RelationState = 'war' | 'neutral' | 'trade' | 'alliance';
export type WarRelicId =
  | 'sunforged_banner'
  | 'aegis_bulwark'
  | 'stormcaller_horn'
  | 'leviathan_sextant'
  | 'titan_heartstone';

export interface WarRelicState {
  id: WarRelicId;
  unlocked: boolean;
  equipped: boolean;
  foundYear?: number;
}

export type InvasionKind = 'raider_fleet' | 'warband' | 'titan_siege';

export interface InvasionEvent {
  id: number;
  kind: InvasionKind;
  title: string;
  direction: 'North' | 'South' | 'East' | 'West';
  spawnX: number;
  spawnY: number;
  targetCivId: number;
  leaderUnitId: number | null;
  unitIds: number[];
  active: boolean;
  startedYear: number;
  /** True once the leader bounty / repel spoils were handled. Undefined in legacy saves. */
  spoilsAwarded?: boolean;
}
export type CityOrdinanceId =
  | 'transit_subsidy'
  | 'clean_air'
  | 'night_markets'
  | 'free_clinics'
  | 'zero_waste'
  | 'congestion_pricing'
  | 'green_roof_mandate'
  | 'nightlife_24h'
  | 'historic_zone'
  | 'seismic_code';
export type DepartmentBudgetId = 'roadsTransit' | 'firePolice' | 'educationHealth' | 'utilities';

export interface DepartmentBudget {
  roadsTransit: number;
  firePolice: number;
  educationHealth: number;
  utilities: number;
}

export type DeityAspectId =
  | 'sun_architect'
  | 'ocean_sovereign'
  | 'forge_titan'
  | 'verdant_shepherd';

export interface BorderEdgeConnection {
  id: string;
  side: 'N' | 'S' | 'E' | 'W';
  x: number;
  y: number;
  kind: 'highway' | 'rail' | 'sea' | 'hsr';
  civId: number;
}

export type NeighborContractKind =
  | 'export_power'
  | 'import_power'
  | 'export_water'
  | 'import_water'
  | 'export_goods'
  | 'import_food'
  | 'import_stone';

export interface NeighborContract {
  id: string;
  kind: NeighborContractKind;
  kindLabel: string;
  active: boolean;
  ratePerTick: number;
  goldDeltaPerTick: number;
  connectedBy: 'highway' | 'rail' | 'sea' | 'hsr';
}

export type FactionId = 'merchants' | 'commuters' | 'ecologists' | 'clergy';

export interface FactionStanding {
  id: FactionId;
  approval: number;
  trend: number;
  status: 'revolt' | 'angry' | 'neutral' | 'pleased' | 'exalted';
  driverSummary: string;
}

export type CouncilCrisisKind =
  | 'transit_strike'
  | 'smog_walkout'
  | 'guild_tax_revolt'
  | 'bond_austerity'
  | 'sacred_schism'
  | 'pothole_protest';

export interface ActiveCharterBuff {
  id: string;
  label: string;
  remainingTicks: number;
  goldMult?: number;
  transitBoost?: number;
  pollDelta?: number;
  faithMult?: number;
  healthBonus?: number;
}

export interface CivicDilemmaChoice {
  id: string;
  label: string;
  summary: string;
  goldCost?: number;
  faithCost?: number;
  factionDeltas?: Partial<Record<FactionId, number>>;
  /** Choosing this enacts the ordinance (Mayor's Council ordinance dilemmas, sim/councilOrdinances.ts). */
  ordinanceId?: CityOrdinanceId;
  /** (saved) Campaign pledges: the target shown, and the one the mayor is held to (sim/mayor.ts). */
  pledgeTarget?: number;
  /** (saved) Neighborhood petition policy actions and approval/budget trade-offs. */
  districtId?: number;
  enactDistrictPolicy?: DistrictPolicyKey;
  repealDistrictPolicy?: DistrictPolicyKey;
  approvalDelta?: number;
  goldReward?: number;
  gazetteOutcome?: string;
}

export type CampaignPlankId= 'green_accord' | 'transit_push' | 'fiscal_discipline' | 'civic_harmony';

export type MandatePerkId = 'tax_dividend' | 'civic_efficiency' | 'transit_charter' | 'cultural_renaissance';

export type CampaignPromiseMetric = 'max_smog' | 'min_transit' | 'max_tax' | 'min_happiness';

export interface MayorCampaignPromise {
  plankId: CampaignPlankId;
  label: string;
  summary: string;
  factionId: FactionId;
  pledgedPaceYear: number;
  targetPaceYear: number;
  metric: CampaignPromiseMetric;
  targetValue: number;
  currentValue?: number;
  ticksTracked?: number;
  ticksCompliant?: number;
  status: 'active' | 'kept' | 'broken';
}

export interface MayorChallenger {
  name: string;
  title: string;
  factionId: FactionId;
  grievance: string;
  strength: number;
  spawnedPaceYear: number;
  /** (saved) Whether a pledge or an unhappy faction brought them out. Missing (old saves) means 'faction'. */
  cause?: 'promise' | 'faction';
}

/** The parts of one ballot, in percentage points. They add up to `total`, the vote before it is held to 5..98. */
export interface ElectionBreakdown {
  paceYear: number;
  approval: number;
  incumbent: number;
  promise: number;
  spectacle: number;
  broadcast: number;
  /** Zero or negative. */
  challenger: number;
  total: number;
}

export interface CivicDilemma {
  id: string;
  kind:
    | 'worlds_fair'
    | 'grand_festival'
    | 'merchant_armada'
    | 'ordinance'
    | 'campaign_plank'
    | 'mandate_perk'
    | 'confidence_vote'
    | 'climate_offer'
    | 'neighborhood_petition'
    | CouncilCrisisKind;
  title: string;
  description: string;
  choices: CivicDilemmaChoice[];
  factionId?: FactionId;
  isCrisis?: boolean;
  severity?: 'warn' | 'urgent';
  focusTile?: Coord;
  districtId?: number;
  districtName?: string;
  petitionerName?: string;
  petitionerStory?: string;
  gazetteTag?: string;
}

export type DiplomaticStandingTier = 'hostile' | 'wary' | 'cordial' | 'trusted' | 'sworn_ally';

export interface BilateralStanding {
  otherCivId: number;
  trust: number;
  tier: DiplomaticStandingTier;
  trend: number;
  borderSmogSpillover: number;
  embargoActive: boolean;
  sisterCityCompact: boolean;
  sanctionActive?: boolean;
  envoyCooldown?: number;
  driverSummary: string;
  /** Contested resource friction (0..20) from nearby coal seams, oil fields, or fish shoals. */
  resourceFriction?: number;
  /** Plain-language note of strategic resource leverage over this partner. */
  resourceLeverage?: string;
  /** (saved) Bilateral Climate Accord cutting industrial emissions and boosting clean trade. */
  climateAccordActive?: boolean;
  /** (saved) Unilateral Carbon Tariff levied on a partner's dirty exports. */
  carbonTariffActive?: boolean;
  /** (saved) Ticks remaining before another archaeological relic swap with this partner. */
  relicSwapCooldown?: number;
  /** (saved) Ticks remaining before signing a new Climate Accord after cancelling one. */
  climateAccordCooldown?: number;
  /** (saved) Tick this side signed the Climate Accord, and its own net carbon then: what its promise is measured from. */
  climateAccordSinceTick?: number;
  climateAccordBaseline?: number;
  /** (saved) Tick this side was warned that it is over its promise. Gone once it is back under. */
  climateAccordWarnedTick?: number;
  /** (saved) Tick this side last lost an accord by not keeping its promise. */
  climateAccordBrokenTick?: number;
  /** (saved) Tick this computer-run side last offered the other an accord. */
  climateOfferTick?: number;
  /** (saved) Tick this computer-run side last decided how to answer the other's Carbon Tariff. */
  carbonTariffAnswerTick?: number;
  /** (saved) Player-declared bilateral Trade Embargo cutting trade and tourism exchange. */
  playerEmbargoActive?: boolean;
  /** (derived) True when a living rival is actively contesting your tourism share. */
  tourismRivalryActive?: boolean;
  /** (saved) Remaining ticks on a targeted Tourism Rivalry promotional campaign. */
  tourismCampaignTicks?: number;
}

export interface RegionalCompetitionProfile {
  civId: number;
  competitivenessScore: number;
  rank: number;
  tourismSharePct: number;
  poachedWorkersDelta: number;
  competitionGoldPerTick: number;
  transboundarySmogSent: number;
  transboundarySmogReceived: number;
}

export type RegionalBidKind = 'worlds_fair_bid' | 'maritime_regatta' | 'scholars_olympiad';

export interface ActiveRegionalBid {
  id: string;
  kind: RegionalBidKind;
  title: string;
  summary: string;
  startedYear: number;
  remainingTicks: number;
  totalTicks: number;
  scoresByCiv: Record<number, number>;
  boostedByCiv: Record<number, number>;
  leaderCivId: number | null;
}

export type GridPriorityMode =
  | 'balanced'
  | 'protect_homes'
  | 'protect_industry'
  | 'emergency_peaking';

export type GridCrisisStatus =
  | 'nominal'
  | 'peaking_strain'
  | 'rolling_brownouts'
  | 'grid_blackout';

export type WaterPressureStatus = 'pressurized' | 'summer_drawdown' | 'low_pressure';

/** One kind of utility building and what all of a civ's buildings of that kind give. */
export interface UtilitySourceLine {
  structure: StructureType;
  count: number;
  /** MW (power), residents served (water, sewage) or tons per tick (trash). */
  output: number;
}

/**
 * Per-civ utility accounts, rebuilt by every citySystems pass. The contract between the sim modules in
 * src/sim/utilities/ (each fills its own section) and the UI (which only reads it). Adding optional fields is fine;
 * changing existing ones needs the lead (docs/features/utilities-overhaul.md).
 */
export interface UtilityLedger {
  power: {
    sources: UtilitySourceLine[];
    supplyMw: number;
    demandMw: number;
    /** Gold per tick spent on fuel (gas plants, nuclear upkeep, peaking). */
    fuelGoldPerTick: number;
  };
  water: {
    sources: UtilitySourceLine[];
    supplyResidents: number;
    demandResidents: number;
    towerCount: number;
    /** Pumps whose intake water is contaminated (output cut). */
    contaminatedPumps: number;
  };
  sewage: {
    sources: UtilitySourceLine[];
    capacityResidents: number;
    demandResidents: number;
    /** Share of wastewater left untreated, 0-100. */
    untreatedPct: number;
  };
  waste: {
    sources: UtilitySourceLine[];
    generatedPerTick: number;
    disposalCapPerTick: number;
    /** Sum of wasteLoad still sitting on the civ's tiles. */
    backlog: number;
    landfills: Array<{ x: number; y: number; fillPct: number }>;
  };
}

export interface UtilityPeakReport {
  civId: number;
  gridStatus: GridCrisisStatus;
  waterStatus: WaterPressureStatus;
  priorityMode: GridPriorityMode;
  effectivePowerCap: number;
  powerLoadPct: number;
  substationCount: number;
  substationBufferBonusPct: number;
  brownoutBuildingCount: number;
  lowPressureBuildingCount: number;
  peakingFuelCostGold: number;
  industrialOutputMult: number;
  residentialHealthDelta: number;
  /** Water supply in residents exactly as the pressure check used it (towns + aqueduct spring + new sources + pipes, x tower buffer x budget). Undefined when the water check is off (Age I / tiny towns). */
  waterSupplyResidents?: number;
  /** Seasonal water demand in residents the pressure check compared against. */
  waterDemandResidents?: number;
}

export type CommodityKind =
  | 'raw_timber'
  | 'raw_stone'
  | 'raw_ore'
  | 'grain_food'
  | 'coal_fuel'
  | 'crude_oil'
  | 'refined_fuel'
  | 'fresh_seafood_game'
  | 'manufactured_goods'
  | 'processed_food'
  | 'brewed_goods'
  | 'furniture_goods'
  | 'apparel_goods'
  | 'tech_goods'
  | 'steel_alloys'
  | 'automobiles'
  | 'semiconductors'
  | 'planed_timber'
  | 'paper_pulp'
  | 'gourmet_exports'
  | 'publishing_exports'
  | 'industrial_exports';

export type IndustryChainKey = 'farming_food' | 'forestry_paper' | 'ore_electronics';

/** Transient visual freight link edge between an upstream supplier and a buyer. */
export interface FreightLinkEdge {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  chain: SupplyChainId;
  commodity: CommodityKind;
  relayed?: boolean;
}

/** Transient per-chain modular cluster & Unique Mega-Factory status. */
export interface ModularIndustryChainStatus {
  key: IndustryChainKey;
  label: string;
  extractors: number;
  processors: number;
  storageBuffers: number;
  megaFactoryCount: number;
  clusterTier: 0 | 1 | 2 | 3;
  linkedMegaInputs: number;
  requiredMegaInputs: number;
  exportMarginGoldPerTick: number;
  localSalesGoldPerTick: number;
  bottleneckNote?: string;
}

/** Transient summary of all 3 modular industry chains on a civilization. */
export interface IndustryChainReport {
  chains: Record<IndustryChainKey, ModularIndustryChainStatus>;
  totalExportMarginGoldPerTick: number;
  totalLocalSalesGoldPerTick: number;
}

export interface DistrictSupplyStatus {
  districtId: number;
  districtName: string;
  supplyAccessPct: number;
  stockout: boolean;
  bottleneckBlocked: boolean;
  railOrPortBypassed: boolean;
  retailEfficiencyMult: number;
  /** Main reason the district's shops are short of stock (undefined when none are). */
  cause?: SupplyProblemCause;
  /** One plain-language action that fixes `cause` for this district. */
  fix?: string;
}

/** Why a shop cannot get stock (see SupplyProblem). */
export type SupplyProblemCause =
  | 'no_suppliers' // nothing in the city makes goods yet
  | 'no_road_link' // the shop is not on any street, rail or canal that reaches a supplier
  | 'jammed_road' // the only way in is a jammed street
  | 'blockaded_port' // the supplying port is blockaded
  | 'cut_off' // a supplier exists but no route reaches the shop
  | 'raw_cut_off'; // factories cannot get raw materials from extractors

/**
 * One concrete supply-chain problem spot: where it is, who is hurt, why, and what to build to fix it. Shown in the
 * Spatial Supply Chain card (ranked worst first) with a jump-to-map button.
 */
export interface SupplyProblem {
  cause: SupplyProblemCause;
  severity: 'critical' | 'warn';
  /** Tile to centre the camera on (the worst shop of the group, or the jammed corridor). */
  x: number;
  y: number;
  /** Shops / factories affected. */
  buildingCount: number;
  districtName?: string;
  /** Short plain-language headline, e.g. "3 shops cut off from deliveries". */
  title: string;
  /** What is wrong, in one sentence. */
  detail: string;
  /** Concrete things to do, best first. */
  fixes: string[];
}

export interface SpatialSupplyChainReport {
  civId: number;
  extractorCount: number;
  processorCount: number;
  warehouseAndDepotCount: number;
  rawToFactoryReachPct: number;
  factoryToRetailReachPct: number;
  stockoutBuildingCount: number;
  jammedFreightCorridors: number;
  logisticsHubBonusPct: number;
  spatialSupplyMult: number;
  districtStatuses: DistrictSupplyStatus[];
  /** Ranked problem spots with causes and fixes (worst first). Absent on reports built before this existed. */
  problems?: SupplyProblem[];
}

export type AdaptiveReuseChoice = 'auto' | 'loft_apartments' | 'gallery_loft' | 'craft_market';

export type EmergentDistrictTraitId =
  | 'historic_quarter'
  | 'tech_hub'
  | 'port_district'
  | 'resort_strip'
  | 'nightlife_strip'
  | 'college_town';

export interface EmergentDistrictTrait {
  id: EmergentDistrictTraitId;
  label: string;
  icon: string;
  strength: number;
  proSummary: string;
  conSummary: string;
}

export type NeighborhoodStatus =
  | 'balanced'
  | 'heritage_quarter'
  | 'gentrifying'
  | 'affordability_squeeze'
  | 'blighted';

export interface DistrictNeighborhoodReport {
  districtId: number;
  districtName: string;
  status: NeighborhoodStatus;
  avgBuildingAgeYears: number;
  heritageScore: number;
  historicLotCount: number;
  blightPct: number;
  affordabilityPct: number;
  tourismHeritageMult: number;
  laborStaffingMult: number;
  /** Closed (vacant) shops, banks and offices among this district's finished buildings. Absent on old reports. */
  closedShops?: number;
  /** Closed workshops, forges and factories. Absent on old reports. */
  closedFactories?: number;
  /** Finished homes counted for the two averages below. */
  homeCount?: number;
  /** Average smog on the district's homes, 0-100. */
  homeSmog?: number;
  /** Share (0-100) of the district's homes with no police cover or a high crime risk. */
  homeUnsafePct?: number;
  // [feat-district-identity]
  /** Finished buildings in the district (not saved; recomputed each pass). Absent on old reports. */
  identityBuildings?: number;
  /** Culture venues (museums, opera, library...) in the district. */
  identityCultureVenues?: number;
  /** Night venues and evening shops in the district. */
  identityNightVenues?: number;
  // [/feat-district-identity]
  /** Organic identities earned from the district's building mix (derived, not saved). */
  emergentTraits?: EmergentDistrictTrait[];
  /** Housing cost pressure (0..100) driven by land value and booming traits vs transit/apartments/inclusionary zoning. */
  housingPressurePct?: number;
  /** Commuter demand multiplier (1.0..1.25) generated by booming traits. */
  commuterDemandMult?: number;
}

export interface NeighborhoodCivReport {
  civId: number;
  avgBuildingAgeYears: number;
  heritageScore: number;
  historicLotCount: number;
  blightPct: number;
  affordabilityPct: number;
  tourismHeritageMult: number;
  laborStaffingMult: number;
  /** Civ-wide closed shops / factories (all districts and unassigned land). Absent on old reports. */
  closedShops?: number;
  closedFactories?: number;
  districtReports: DistrictNeighborhoodReport[];
}

export type StaffingBottleneckStructure =
  | 'office_tower'
  | 'mage_tower'
  | 'botanical_dome'
  | 'spaceport'
  | 'data_center'
  | 'pharma_lab'
  | 'electronics_plant';

export interface StaffingBottleneckEntry {
  structure: StaffingBottleneckStructure;
  buildingCount: number;
  requiredScholars: number;
  assignedScholars: number;
  requiredArtisans: number;
  assignedArtisans: number;
  staffingRatio: number; // 0.25..1.0
  bottlenecked: boolean;
}

export interface WorkforceTiers {
  laborers: number;
  artisans: number;
  scholarsEngineers: number;
  artisanCapacity: number;
  scholarCapacity: number;
  artisanSharePct: number;
  scholarSharePct: number;
  staffingBottlenecks: StaffingBottleneckEntry[];
  highEraStaffingMult: number; // 0.25..1.0
  /** Persistent skilled migration offsets preserved across evaluateCitySystems passes. */
  migratedArtisans?: number;
  migratedScholars?: number;
  /** Cached education facility counts for migration pull evaluation. */
  universitiesCount?: number;
  academiesCount?: number;
  highSchoolsCount?: number;
}

export interface GenerationalCohorts {
  youth: number;
  workingAge: number;
  seniors: number;
}

export interface DistrictDemographicSummary {
  districtId: number;
  districtName: string;
  population: number;
  cohorts: GenerationalCohorts;
  seniorSharePct: number;
  avgCohortAgeYears: number;
  schoolDemandFactor: number;
  seniorCareDemandFactor: number;
  hospitalAccessPct: number;
  parkAccessPct: number;
  transitAccessPct: number;
}

export interface DemographicsReport extends GenerationalCohorts {
  youthSharePct: number;
  workingSharePct: number;
  seniorSharePct: number;
  avgCohortAgeYears: number;
  schoolDemandFactor: number;
  seniorCareDemandFactor: number;
  hospitalAccessPct: number;
  parkAccessPct: number;
  transitAccessPct: number;
  pensionCostGold: number;
  netPensionBalanceGold: number;
  /** Fractional aging carry (in senior % points) scaled by 1 / paceYearTicks. */
  agingAccumulator?: number;
  districtCohorts?: DistrictDemographicSummary[];
}

export interface MigrationReport {
  brainDrainOut: number;
  talentInflow: number;
  netSkilledDelta: number;
  pushScore: number;
  pullScore: number;
  drivers: string[];
}

export type ArtifactTheme =
  | 'ancient_solar'
  | 'sunken_maritime'
  | 'arcane_astral'
  | 'imperial_civic';

export interface ArchaeologicalArtifact {
  id: string;
  name: string;
  theme: ArtifactTheme;
  source: 'ruins' | 'tunnel';
  discoveredTick: number;
  originTile?: Coord;
  slottedAt?: {
    x: number;
    y: number;
    structure: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral';
  };
}

export interface CurationSlotSummary {
  x: number;
  y: number;
  structure: 'museum' | 'art_museum' | 'natural_history_museum' | 'cathedral';
  capacity: number;
  slottedArtifactIds: string[];
  activeThemeSet: ArtifactTheme | null;
  setBonusActive: boolean;
  tourismBonus: number;
  loreBonus: number;
  faithBonus: number;
  lvBonus: number;
}

export interface CurationState {
  artifacts: ArchaeologicalArtifact[];
  slots: CurationSlotSummary[];
  activeSetCount: number;
  totalTourismBonus: number;
  totalLoreBonus: number;
  totalFaithBonus: number;
  tunnelTilesExcavated?: number;
  lastTunnelArtifactTileCount?: number;
}

export type EventSurgePhase = 'event' | 'post_event_surge' | 'idle';

export interface EventSurgeVenue {
  x: number;
  y: number;
  /** A sports or music venue (stadium, opera house, amphitheater, arena...). Kept as a string so new venues need no edit here. */
  structure: StructureType;
  /** Legacy view of the venue's event: idle (also the cooldown), event (arriving / live), post_event_surge (egress). */
  phase: EventSurgePhase;
  /** Ticks left in the current phase (the cooldown to the next event while idle). */
  ticksRemaining: number;
  roadSurgeLoad: number;
  transitRidershipBoost: number;
  /**
   * The city event running at this venue (sim/events.ts). The schedule lives here, in the saved tourism report, so a
   * game that is saved mid-event carries on after loading; `WorldState.events` is rebuilt from it every tick.
   */
  eventKind?: CityEventKind;
  eventPhase?: CityEventPhase;
  /** Length in ticks of the current event phase, for the progress bar. */
  eventPhaseLen?: number;
  eventStartTick?: number;
  eventAttendance?: number;
  /** 0..1 how full the venue is. */
  eventFill?: number;
}

export interface TourismEconomyBreakdown {
  sightseeingGold: number;
  themeParkGold: number;
  nightlifeGold: number;
  retailTourismGold: number;
  lodgingGold: number;
  tourBusFareGold: number;
  grossTourismGold: number;
  infrastructureUpkeepGold: number;
  netTourismGold: number;
  retailBoostPct: number;
  sightseeingVisitors: number;
  nightlifeVisitors: number;
  retailVisitors: number;
  themeParkVisitors: number;
  lodgingCapacity: number;
  overnightVisitors: number;
  dayTripVisitors: number;
  hotelOccupancyPct: number;
  transitReachMult: number;
  seasonalMult: number;
  spendQualityMult: number;
  activeTourBusLines: number;
  activeCruiseShips: number;
  activeAirports: number;
}

export interface TileTourismMetric {
  visitors: number;
  goldPerTick: number;
  tourBusServed: boolean;
  spendBoostPct: number;
  role: 'gateway' | 'lodging' | 'sightseeing' | 'theme_park' | 'nightlife' | 'retail' | 'tour_hub';
}

export interface SeasonalTourismWaveSummary {
  season: Season;
  peakSector: 'beach' | 'alpine' | 'nature' | 'gardens';
  headline: string;
  beachBoardwalkMult: number;
  skiAlpineMult: number;
  gondolaScenicMult: number;
  natureReserveMult: number;
  seasonalOvernightDelta: number;
  seasonalTransitBoostPct: number;
}

export interface TourismReport {
  visitorsTotal: number;
  arrivalsByGateway: {
    ferry: number;
    grandCentral: number;
    highway: number;
    airdock: number;
    airport?: number;
    cruise?: number;
    /** Nature tourists drawn by reserve complexes (`sim/natureReserve.ts`); absent before the first reserve opens. */
    nature?: number;
  };
  culturalAppealScore: number;
  curationSetCount: number;
  heritageBoostMult: number;
  leisureDistrictGold: number;
  nightlifeGold: number;
  /** Powered nightlife venues (jazz cellars, clubs, casinos...) counted this tick. */
  nightlifeVenueCount?: number;
  /** Neon districts: clusters of 3+ venues that earn the cluster bonus. */
  neonDistricts?: number;
  totalTourismGold: number;
  /** `totalTourismGold` without the time of day (nightlife at its full-night level): what a spectacle's fee is priced on. */
  showPricingGold?: number;
  economy?: TourismEconomyBreakdown;
  /** (not saved) Quarterly seasonal demand wave summary for beaches, ski/gondolas, and nature reserves. */
  seasonalWave?: SeasonalTourismWaveSummary;
  isNightlifeActive: boolean;
  crimeNightlifeDamping: number;
  activeEventSurges: EventSurgeVenue[];
  eventTransitRidershipBoost: number;
  eventSurgeCongestionTiles: number;
  lastEventTick?: number;
}

export type EmergencyResponseMode =
  | 'standby'
  | 'flood_mobilization'
  | 'quarantine_protocol'
  | 'fire_brigade_surge';

export interface HazardResilienceReport {
  civId: number;
  emergencyMode: EmergencyResponseMode;
  floodResiliencePct: number;
  seawallProtectedTiles: number;
  vulnerableLowlandTiles: number;
  activeFloodedTiles: number;
  epidemicRiskPct: number;
  activePlagueTiles: number;
  substationOutageTicks: number;
  mobilizationUpkeepGold: number;
}

export interface TaxPolicy {
  residentialTaxPct: number;
  commercialTaxPct: number;
  industrialTaxPct: number;
  landValueTaxPct: number;
}

export type MacroCycleKind =
  | 'balanced_growth'
  | 'maritime_boom'
  | 'materials_shortage'
  | 'tech_renaissance'
  | 'harvest_bounty'
  | 'credit_crunch';

export interface MacroCycleState {
  current: MacroCycleKind;
  nextForecast: MacroCycleKind;
  remainingTicks: number;
  totalTicks: number;
  bondRateDeltaPct: number;
  seaportGoldMult: number;
  officeGoldMult: number;
  harvestMult: number;
  tourismGoldMult?: number;
  buildMaterialCostMult: number;
  headline: string;
}

export type EnvoyMissionKind =
  | 'broker_rival_truce'
  | 'recruit_master_scholars'
  | 'counter_tariff_compact'
  | 'recon_frontier';

export type ColonyCharterKind =
  | 'balanced_ward'
  | 'breadbasket'
  | 'mining_colony'
  | 'free_port'
  | 'frontier_garrison'
  | 'scholarly_abbey';

export interface ColonyCharterAssignment {
  key: string;
  kind: ColonyCharterKind;
  label: string;
}

export type WarfarePacingMode = 'peaceful_builder' | 'dynamic_tension' | 'mythic_trials';

/** Crisis families the player can switch off (see src/sim/crisisSettings.ts). */
export type CrisisKind = 'powerGrid' | 'waterPressure' | 'supplyChain' | 'raids' | 'aiWars' | 'disasters';

/**
 * World-level crisis switches. `enabled` is the master switch: when false every crisis is off whatever the
 * per-crisis flags say. Everything defaults to true (the original behaviour); a missing field means "on".
 */
export interface CrisisSettings {
  enabled: boolean;
  powerGrid: boolean;
  waterPressure: boolean;
  supplyChain: boolean;
  raids: boolean;
  aiWars: boolean;
  disasters: boolean;
}
export type WorldTensionTier = 'serene' | 'border_friction' | 'armed_standoff' | 'flashpoint';

export interface ScoutWarningAlert {
  id: string;
  kind: InvasionKind;
  direction: 'North' | 'South' | 'East' | 'West';
  ticksUntilArrival: number;
  estimatedStrength: number;
}

export interface WorldTensionReport {
  score: number;
  tier: WorldTensionTier;
  pacingMode: WarfarePacingMode;
  unprotectedWealthFactor: number;
  diplomaticFrictionFactor: number;
  garrisonDeterrence: number;
  driverSummary: string;
}

export interface CrossCivLaborSummary {
  residentsWorkingAbroad: number;
  foreignWorkersIn: number;
  roadCommuters: number;
  railCommuters: number;
  ferryCommuters: number;
  netWageTaxGold: number;
  sharedLaborPool: number;
}

export interface ToolPreviewDetails {
  totalFaith: number;
  woodCost: number;
  stoneCost: number;
  goldCost: number;
  housingDelta: number;
  jobsDelta: number;
  validTiles: number;
  label: string;
  /** Something the click would cost the player that the price does not show; drawn under the cursor card. */
  warning?: string;
}

export interface SeaportExportReport {
  civId: number;
  seaportCount: number;
  activeSeaports: number;
  blockadedSeaports: number;
  activeCargoShips: number;
  surplusGoods: number;
  exportedGoods: number;
  goldPerTick: number;
}

export interface SeasonModifiers {
  powerDemandMult: number;
  harvestMult: number;
  waterDemandMult: number;
  growthMult: number;
  label: string;
}

export interface NightModifiers {
  isNight: boolean;
  nightFactor: number;
  powerDemandMult: number;
  commercialNightMult: number;
  industrialDayMult: number;
  label: string;
}

export interface DeityModifiers {
  aspect: DeityAspectId | null;
  perkTier: number;
  festivalActive: boolean;
  faithRateMult: number;
  knowledgeMult: number;
  buildSpeedMult: number;
  harvestMult: number;
  goodsOutputMult: number;
  seaportGoldMult: number;
  ferrySpeedMult: number;
  healthBonus: number;
  smogScrubMult: number;
  popGrowthMult: number;
  fortHpMult: number;
  combatAtkMult: number;
}

export interface MegaWonderDef {
  type: StructureType;
  name: string;
  icon: string;
  width: number;
  height: number;
  minEra: EraId;
  favoredAspect: DeityAspectId;
  affinityDiscount: number;
  coastal?: boolean;
  summary: string;
}

export interface CommuteStats {
  civId: number;
  /** Commute trips that found a mode (avgCommuteMin and modeSplitPct cover only these). */
  totalDailyTrips: number;
  avgCommuteMin: number;
  /**
   * Commute trips no mode connects (no road link and no transit at both ends). Counted here, never averaged into
   * avgCommuteMin. Optional: saves from before it existed load without it (read as 0).
   */
  unreachableTrips?: number;
  modeSplitPct: Record<CommuteMode, number>;
  freightRailSharePct: number;
  parkAndRideTransfers: number;
  transitRidership: number;
  transitFareGold: number;
  transitUpkeepGold: number;
  fareboxRecoveryPct: number;
  totalTollGold: number;
  congestionZoneGold?: number;
  /** Active Parking Economy telemetry (transient; recomputed each solver pass). */
  parkingDemand?: number;
  parkingSupply?: number;
  parkingShortagePct?: number;
  parkingRevenueGold?: number;
  avgParkingSearchMin?: number;
  rushSurgeActive?: boolean;
  overcrowdedLineCount?: number;
  expressLineCount?: number;
  avgRoadCondition: number;
  potholedRoadCount: number;
  avgNoise: number;
  topBottlenecks: Array<{ x: number; y: number; delaySec: number; vcRatio: number }>;
  /** The day's trips split by why people make them. Absent in stats from before trip purposes existed. */
  byPurpose?: Record<TripPurpose, PurposeStats>;
  /** The rush-hour phase these stats (and the road volumes) describe. */
  phase?: RushHourPhase;
  /** Share (0..100) of all trips, every purpose, that are long (>= LONG_TRIP_TILES) or short (< SHORT_TRIP_TILES). */
  longTripSharePct?: number;
  shortTripSharePct?: number;
  /** Derived Transit & Engineering telemetry (not saved). */
  hsrBorderLinks?: number;
  aerialRiders?: number;
  emissionsSavedPct?: number;
  bikeLaneTiles?: number;
  bikeShareDocks?: number;
  parkCapTiles?: number;
  /** (saved) Uncollected deceased awaiting hearse/cremation (sim/deathcare.ts). */
  pendingDeceased?: number;
  /** Derived deathcare report (not saved; rebuilt per evaluateCitySystems pass). */
  deathcareReport?: DeathcareReport;
  /** (saved) Current sheltered + unsheltered homeless population (sim/homelessness.ts). */
  homelessCount?: number;
  /** Derived homelessness & housing affordability report (not saved; rebuilt per evaluateCitySystems pass). */
  homelessnessReport?: HomelessnessReport;
  /** (saved) Current inmates held in correctional custody (sim/corrections.ts). */
  inmateCount?: number;
  /** (saved) Current residents in active rehabilitation programs (sim/corrections.ts). */
  rehabCount?: number;
  /** (saved) Cumulative arrests recorded from resolved police incidents (sim/corrections.ts). */
  totalArrests?: number;
  /** (saved) Cumulative citizens successfully rehabilitated (sim/corrections.ts). */
  rehabilitatedTotal?: number;
  /** Derived telecom & broadband coverage report (not saved; rebuilt per evaluateCitySystems pass). */
  telecomReport?: TelecomReport;
  /** Derived prison & rehabilitation report (not saved; rebuilt per evaluateCitySystems pass). */
  correctionsReport?: CorrectionsReport;
  /** (saved) True while citywide Evacuation Order is active (sim/evacuation.ts). */
  evacuationActive?: boolean;
  /** Derived disaster preparedness & evacuation report (not saved; rebuilt per evaluateCitySystems pass). */
  evacuationReport?: EvacuationReport;
  /** (saved) Opt-in Civic Tech Tree early-specialization progression (sim/techTree.ts). */
  techTreeEnabled?: boolean;
  /** (saved) Cumulative Development Points earned (monotonic recompute). */
  devPointsEarned?: number;
  /** (saved) Cumulative Development Points spent on specialization nodes. */
  devPointsSpent?: number;
  /** (saved) IDs of unlocked Civic Tech Tree specialization nodes. */
  unlockedTechIds?: TechNodeId[];
  /** (saved) Number of earthquake disasters survived by this city. */
  earthquakesSurvived?: number;
}

export type TechBranchId = 'transit' | 'clean_tech' | 'tourism' | 'industry' | 'civic';

export type TechNodeId =
  | 'rapid_bus_lanes'
  | 'metro_networks'
  | 'bullet_rail'
  | 'solar_wind_grid'
  | 'hydro_offshore'
  | 'fusion_arcology'
  | 'cultural_promenade'
  | 'grand_hospitality'
  | 'global_destination'
  | 'modular_processing'
  | 'advanced_supply'
  | 'mega_manufacturing'
  | 'early_alert_net'
  | 'shelters_justice'
  | 'rehab_command';

/** Deterministic Development Points breakdown (sim/techTree.ts). */
export interface TechTreeReport {
  base: number;
  milestones: number;
  eraBonus: number;
  popBonus: number;
  earned: number;
  spent: number;
  available: number;
}

/** Per-civ disaster preparedness & evacuation report (sim/evacuation.ts). */
export interface EvacuationReport {
  active: boolean;
  shelterBeds: number;
  shelteredCitizens: number;
  shelterCoveragePct: number;
  casualtyReductionPct: number;
  radarCount: number;
  buoyCount: number;
  shelterCount: number;
  warningBonusTicks: number;
  upkeepGoldPerTick: number;
  summary: string;
}

/** Per-civ telecom & broadband coverage report (sim/telecom.ts). */
export interface TelecomReport {
  coveragePct: number;
  officeBoostPct: number;
  techBoostPct: number;
  cellTowerCount: number;
  fiberHubCount: number;
  dataCenterCount: number;
  postOfficeCount: number;
  avgSignalPct: number;
  summary: string;
}

/** Per-civ prison & rehabilitation custody loop report (sim/corrections.ts). */
export interface CorrectionsReport {
  status: 'stable' | 'strained' | 'overcrowded';
  inmateCount: number;
  prisonCapacity: number;
  rehabCount: number;
  rehabCapacity: number;
  totalArrests: number;
  rehabilitatedTotal: number;
  overcrowdingPct: number;
  recidivismCrimeDelta: number;
  inactiveFacilityCount: number;
  unservicedCoord?: { x: number; y: number };
  summary: string;
}

/** One trip purpose's day: how many trips, how far, how long, by what mode. */
export interface PurposeStats {
  /** Trips per day that found a mode (the unreachable ones are counted apart). */
  dailyTrips: number;
  unreachableTrips: number;
  avgMin: number;
  /** Mean straight-line distance, tiles. */
  avgDistTiles: number;
  modeSplitPct: Record<CommuteMode, number>;
  /** Share (0..100) by car, highway or park and ride / by walking and biking / by the other transit modes. */
  carSharePct: number;
  activeSharePct: number;
  transitSharePct: number;
  /** How much of this purpose is on the road in the current phase, 0..1 (see tripPurposes.ts). */
  intensity: number;
  /** Peak-hour vehicle-tiles this purpose puts on the roads right now (sum over the road network). */
  vehicleLoad: number;
}

export interface SimulatedOdFlow {
  origin: Coord;
  dest: Coord;
  category: 'commute' | 'retail' | 'freight' | 'civic' | 'leisure' | 'longhaul';
  /** Why the trip is made. Absent on flows from before trip purposes existed (read as 'work' for a commute). */
  purpose?: TripPurpose;
  primaryMode: CommuteMode | 'freight_rail';
  trips: number;
  travelMin: number;
  transferPoint?: Coord;
  path: Coord[];
}

export interface CorridorDragPlan {
  mode: 'ortho_l' | 'diagonal_45' | 'straight_lock' | 'block_ring' | 'highway_2wide' | 'curve';
  coords: Coord[];
  diagEdgesByKey: Map<string, number>;
  dirByKey: Map<string, CardinalDir8>;
  curve?: { start: Coord; control: Coord; end: Coord };
  curveGeomByKey?: Map<string, CurveTileGeom>;
  bridgeSpans: Array<{ coords: Coord[]; waterDepth: 'shallow' | 'deep'; spanLen: number }>;
  tunnelBores: Array<{ entry: Coord; exit: Coord; interior: Coord[]; axis: 'NS' | 'EW' }>;
  slopeTiles: Coord[];
  snapTarget?: Coord;
  cost: { wood: number; stone: number; gold: number; faith: number };
  valid: boolean;
  invalidReason?: string;
  /** Something the drag changed or left out (trimmed length, a span with no landing); shown after the commit. */
  notice?: string;
}

/** The player's city's running costs (sim/runningCosts.ts). */
export interface CityBills {
  /** `totalTicks` when the city first met running costs; they phase in from here. */
  startTick: number;
  /** 0..100: how long bills have gone unpaid. Costs mood. */
  strain: number;
  /** Last tick, in gold: income before running costs, then what buildings and roads cost. For the budget panel. */
  income: number;
  buildings: number;
  roads: number;
  /** `totalTicks` of the last "run out of gold" warning. */
  warnedTick?: number;
}

/** The player's city market (sim/cityMarket.ts). Only `startTick` and `buys` matter after a load; the rest is last tick's report. */
export interface CityMarket {
  /** `totalTicks` when the city first met the market rules; they phase in from here. */
  startTick: number;
  /** Buy wood, stone and food the city is short of. The player's switch. */
  buys: boolean;
  /** Gold people and visitors had to spend in shops, and what the shops could have sold. */
  spending: number;
  shopCapacity: number;
  /** Share of workers with a job, 0..100. */
  employedPct: number;
  bought: { wood: number; stone: number; food: number };
  foodSold: number;
  foodSpoiled: number;
  goldSpent: number;
  goldEarned: number;
}

/** What war is costing one civ, refreshed each macro tick by `stepWarEconomyTick` (sim/war/warEconomyTick.ts). */
export interface WarEconomyState {
  /** 0..100. Rises while at war (faster with losses), decays in peace. */
  weariness: number;
  /** Workers taken from jobs by living combat units (beyond the free garrison), from the last tick. */
  conscripts: number;
  /** 0.5..1. Share of normal job-filling left after conscription. */
  outputMult: number;
  /** 0..1. Share of barracks / forges / citadels with a working supplier nearby. */
  armorySupply: number;
  /** Own combat units lost during the last macro tick (measured by `stepWarEconomyTick`, shown in the UI). */
  lossesThisTick: number;
}

/** War events gathered during a tick for the news ticker (sim/war/warNews.ts). */
export interface WarNewsEvents {
  warDeclaredOn?: string;
  /** `rank` is the veterancy rank at death (1 Sergeant, 2 Captain); absent reads as 1. */
  fallenVeterans: Array<{ unitId: number; place: string; rank?: 0 | 1 | 2 }>;
  weariness: number;
  siegeFires: Array<{ place: string }>;
}

export interface NewsHeadline {
  id: string;
  text: string;
  severity: 'info' | 'good' | 'warn' | 'urgent' | 'deal';
  focusTile?: Coord;
  actionKind?: 'petition' | 'route_query' | 'city_hall' | 'peace';
}

export type BusinessDealId =
  | 'regional_highway_grant'
  | 'freight_logistics_hub'
  | 'eco_transit_initiative'
  | 'grand_casino_strip'
  | 'waste_to_energy'
  | 'toll_bridge_charter';

export interface ActiveBusinessDeal {
  id: BusinessDealId;
  acceptedYear: number;
  active: boolean;
  claimedUpfront?: boolean;
  cancelledYear?: number;
}

export interface AdvisorPetition {
  id: string;
  dealId: BusinessDealId;
  advisorName: string;
  advisorRole: string;
  title: string;
  description: string;
  upsideSummary: string;
  downsideSummary: string;
  upfrontGold: number;
  goldPerTick: number;
}

export type CreditRating = 'AAA' | 'AA' | 'A' | 'BBB' | 'Junk';

export interface MunicipalBond {
  id: string;
  tier: 'civic' | 'infrastructure' | 'megaproject'
    // [feat-budget-emergency]
    | 'grand_megaproject'
    // [/feat-budget-emergency]
    // [feat-gameplay-sim-depth] Subsidized emergency post-disaster recovery bond
    | 'disaster_relief'
    ;
  label: string;
  principal: number;
  remainingTicks: number;
  totalTicks: number;
  paymentPerTick: number;
  interestRatePct: number;
  arrears?: number;
  missedPayments?: number;
  /** (saved) Macro ticks remaining before scheduled debt payments begin (relief bonds). */
  graceTicks?: number;
  // [feat-budget-emergency]
  /** The named megaproject a `grand_megaproject` bond pays for (sim/finance.ts MEGAPROJECT_BOND_PROJECTS), saved. */
  project?: MegaprojectBondProjectId;
  // [/feat-budget-emergency]
}

export type DisasterLossCause = 'hurricane' | 'earthquake' | 'fire' | 'tornado' | 'flood' | 'disaster';

export interface DisasterLossRecord {
  x: number;
  y: number;
  civId: number;
  structure: StructureType;
  tool: ToolId;
  label: string;
  roadStyle?: RoadStyle;
  bridgeKind?: BridgeKind;
  buildingRot?: 0 | 1 | 2 | 3;
  parkStyle?: ParkStyle;
  casinoTheme?: CasinoTheme;
  zone?: ZoneCategory;
  zoneDensity?: 1 | 2 | 3;
  cause: DisasterLossCause;
  lostAtTick: number;
}

export type TemporaryReliefKind = 'temp_shelter' | 'field_hospital';

export interface TemporaryReliefDeployment {
  id: number;
  civId: number;
  kind: TemporaryReliefKind;
  x: number;
  y: number;
  deployedAtTick: number;
  ticksRemaining: number;
  upkeepPerTick: number;
}

// [feat-budget-emergency]
/** Services with a funding slider in the budget panel (sim/budget.ts). */
export type ServiceFundingId = 'education' | 'transit' | 'police' | 'fire' | 'health' | 'parks';
/** Funding per service in percent, 0..150 (100 = normal). */
export type ServiceFunding = Record<ServiceFundingId, number>;
/** Named megaprojects a Megaproject Bond can be raised for (sim/finance.ts). */
export type MegaprojectBondProjectId = 'airport' | 'stadium' | 'theme_park' | 'grand_works';
// [/feat-budget-emergency]

export type ScenarioId =
  | 'gridlock_bay'
  | 'twin_peaks_pass'
  | 'archipelago_logistics'
  | 'caldera_recovery'
  | 'worlds_fair_boom'
  | 'zero_car_utopia'
  | 'historic_old_town'
  | 'megacity_blackout'
  | 'island_space_race'
  | 'canal_venice_zero_car'
  | 'delta_renewable_megaport'
  | 'seismic_faultline'
  | 'affordability_crisis'
  | 'alpine_ski_boom'
  | 'zero_car_transit_city'
  | 'storm_surge_survival';

export interface ScenarioObjective {
  id: string;
  label: string;
  currentText: string;
  targetText: string;
  met: boolean;
  progressPct: number;
  /** Optional goal: not needed to win, but each one met lifts the medal a tier (see sim/scenarios.ts). */
  bonus?: boolean;
}

export interface ActiveScenarioState {
  id: ScenarioId;
  title: string;
  startYear: number;
  deadlineYear: number;
  completed: boolean;
  failed: boolean;
  medal?: 'bronze' | 'silver' | 'gold';
  objectives: ScenarioObjective[];
  /** Numbers captured when the scenario started (e.g. how many Historic buildings the Old Town began with). Saved. */
  baseline?: Record<string, number>;
  /** Pace year the sustain-goal (e.g. Blackout Rescue's "hold it for 2 years") first held; cleared when it lapses. */
  sustainSinceYear?: number;
  /** Exact tick the sustain-goal first held so 2-year holds require 2 full years of ticks (not 13 months). */
  sustainSinceTick?: number;
  /** Optional plain-language reason when failed early via `failIf` (distinct from deadline expiry). */
  failReason?: string;
}

export type FollowTarget =
  | { kind: 'unit'; unitId: number }
  | { kind: 'transit_line'; lineId: string; vehicleIdx: number };

export interface CampusSynergySummary {
  tier: 0 | 1 | 2 | 3;
  tierLabel: string;
  campusBuildings: number;
  distinctKinds: number;
  loreMult: number;
  scholarBonusPct: number;
  landValueBonus: number;
  tourismBonus: number;
  /** Multiplier on the Education capacity of the cluster's University, Library, Science Hall & Academy. */
  eduCapacityMult: number;
  /** Multiplier on those stations' service radius. */
  eduReachMult: number;
  /** Extra desirability (percent) of office towers near a Tier III University. */
  officeDesirabilityPct: number;
  /** Extra student riders (percent) on transit lines serving a Tier III campus. */
  transitRidershipPct: number;
}

export interface EducationReport {
  elementaryCount: number;
  highSchoolCount: number;
  higherEdCount: number;
  elementarySeats: number;
  highSchoolSeats: number;
  higherEdSeats: number;
  totalSeats: number;
  schoolAgeYouth: number;
  enrollmentPct: number;
  coveragePct: number;
  graduationRatePct: number;
  literacyIndex: number;
  ladderTier: 0 | 1 | 2 | 3;
  ladderLabel: string;
  activeSchoolBuses: number;
  crimeReductionPct: number;
}

export type ThemeParkPaletteId = 'classic_crimson' | 'electric_neon' | 'royal_sapphire' | 'emerald_tropic';

export type ThemeParkDispatchMode = 'relaxed' | 'balanced' | 'turbo';

export type CustomCoasterArchetype = 'steel_looper' | 'wooden_cyclone' | 'lsm_launch' | 'dive_drop';

export type CustomCoasterPresetId =
  | 'cyclone_loop'
  | 'twin_loop_hyper'
  | 'woodie_twister'
  | 'strata_tophat'
  | 'valravn_dive'
  | 'mini_park_custom';

export type CustomCoasterLightingMode = 'kinetic_neon' | 'vintage_bulbs' | 'launch_surge' | 'spotlight_crown';

export interface CustomCoasterDesign {
  name: string;
  archetype: CustomCoasterArchetype;
  preset: CustomCoasterPresetId;
  /** Optional encoded 8x8 Mini-Park Studio grid used when `preset === 'mini_park_custom'`. */
  gridCode?: string;
  /** Peak elevation multiplier (0.75..1.35, default 1.0). */
  heightScale: number;
  /** Spine / primary rail hex color. */
  trackHex: string;
  /** Support column / wooden trestle hex color. */
  supportHex: string;
  /** Lead / Train A livery hex color. */
  trainHex: string;
  /** Train B livery hex color (optional; auto-paired if omitted). */
  trainAccentHex?: string;
  /** Night illumination mode. */
  lightingMode: CustomCoasterLightingMode;
  /** Track-integrated scenery envelopes. */
  hasTunnel: boolean;
  hasSplashPool: boolean;
  hasHeadchopper: boolean;
}

export interface ThemeParkMiniGameData {
  gridCode: string;
  rating: number;
  stars: 0 | 1 | 2 | 3 | 4 | 5;
  tierName: string;
  palette: ThemeParkPaletteId;
  dispatchMode: ThemeParkDispatchMode;
  coasterClosed: boolean;
  coasterExcitement: number;
  ridersServed: number;
  /** Saved default custom 3D coaster blueprint for newly stamped/built coasters. */
  customCoaster?: CustomCoasterDesign;
}

export interface ThemeParkSynergySummary {
  tier: 0 | 1 | 2 | 3;
  tierLabel: string;
  attractionsCount: number;
  distinctKinds: number;
  clustersCount: number;
  attendanceMult: number;
  seasonMult?: number;
  tourismGoldBonus: number;
  landValueBonus: number;
  happinessBonus: number;
  transitRidershipPct: number;
  commercialSpilloverPct: number;
  miniParkStars?: number;
  miniParkRating?: number;
  miniParkPalette?: ThemeParkPaletteId;
  miniParkDispatch?: ThemeParkDispatchMode;
}

export interface BusinessSectorStats {
  hospitalityCount: number;
  retailCount: number;
  financeCount: number;
  specialtyIndustryCount: number;
}

export interface BusinessSupplyEdgeSummary {
  commodity: CommodityKind;
  supplierCount: number;
  buyerCount: number;
  linkedBuyers: number;
  b2bSynergyActive: boolean;
}

/** One cause in the "Who is waiting for goods?" list: the buildings short of one good for one reason. */
export interface SupplyShortage {
  /** The building to jump to, one of `count`; the fix is written for it. */
  x: number;
  y: number;
  structure: StructureType;
  commodity: CommodityKind;
  reason: 'not_connected' | 'too_far' | 'supplier_full' | 'no_supplier';
  /** What the player can do about it, in plain words. */
  fix: string;
  count: number;
}

export interface BusinessEcosystemReport {
  civId: number;
  diversityScore: number;
  distinctCommoditiesProduced: number;
  commodityVarietyMult: number;
  b2bMatchedProcessors: number;
  b2bProcessorCount: number;
  anchorStoreHalos: number;
  hospitalityFootfallBonusPct: number;
  /** Area-weighted average commercial output multiplier from business ecosystem & tourist stroll bonuses (1.0..1.45). */
  weightedOutputMult?: number;
  /** Area-weighted average Stage 2 industrial processor output multiplier from B2B links (1.0..1.45). */
  weightedProcessorMult?: number;
  /** Count of B2B/retail links satisfied via an active logistics hub relay. */
  hubRelayedCount?: number;
  /** Count of buyers left unlinked because no supplier was within direct or hub reach. */
  outOfReachCount?: number;
  /** Count of buyers left unlinked because reachable suppliers or hubs hit capacity. */
  capacityShortfallCount?: number;
  /** Count of buyers left unlinked because no road, rail or water route joins them to a supplier near enough to serve them. */
  notConnectedCount?: number;
  /** Buildings that receive none of the goods they look for, grouped by cause, worst first (at most 8 groups). */
  shortages?: SupplyShortage[];
  /** Buildings behind all the causes, including any past the 8 listed. */
  waitingBuildingCount?: number;
  /** Extra goods the trade links add to the city's output, as the city evaluation counted them. */
  b2bGoodsBonus?: number;
  /** What the export order board shows: whether a port is working, what each industry makes, and the tick it was read. */
  exportDesk?: { portOpen: boolean; tick: number; output: Partial<Record<SupplyChainId, number>> };
  /** Freight-linked coal power plants counted this pass. */
  powerPlantsFueledByFreight?: number;
  /** Freight-linked gas power plants counted this pass. */
  gasPlantsFueledByFreight?: number;
  /** Freight-linked heavy industry plants (forge, steel_mill, factory, auto_plant, titan_foundry) fueled by coal/oil. */
  heavyIndustryFueledByFreight?: number;
  /** Automatic coal import tons bought over gateways when seams run dry. */
  coalAutoImportTons?: number;
  /** Automatic oil import tons bought over gateways when fields run dry. */
  oilAutoImportTons?: number;
  /** Total automatic dry-seam fuel import bill per tick in gold. */
  fuelAutoImportGoldPerTick?: number;
  sectors: BusinessSectorStats;
  commodityFlows: BusinessSupplyEdgeSummary[];
  /** Transient directed freight edges captured during B2B matching for the 3D freight-link overlay. */
  freightLinks?: FreightLinkEdge[];
  buildingNotes: Record<string, string>;
}

/** A just-earned milestone batch for the HUD to announce (not saved). */
export interface MilestoneNotice {
  civId: number;
  ids: string[];
  /** True when an existing city was credited on first check: no reward was paid. */
  backfill: boolean;
}

/** A paid spectacle cut short by saving and loading: its host and what it cost (see `WorldSnapshot.spectacleRefunds`). */
export interface SpectacleRefund {
  civId: number;
  gold: number;
  title: string;
}

export type ResourceTradePolicy = 'export' | 'balanced' | 'reserve';

export type SpectacleKindId = 'parade' | 'pride_parade' | 'harbor_fireworks' | 'regatta' | 'drone_show';

export interface SpectacleAfterglow {
  /** 'exhibition' is the buzz left by a blockbuster exhibition; the rest are the hosted spectacles. */
  kind: SpectacleKindId | 'exhibition';
  remainingTicks: number;
  tourismBoostPct: number;
  happinessBonus: number;
  mayorApprovalBonus: number;
}

export interface Civilization {
  id: number;
  name: string;
  color: string;
  accentColor: string;
  era: EraId;
  isAlive: boolean;
  capital: Coord | null;
  cities: Coord[];
  food: number;
  wood: number;
  stone: number;
  gold: number;
  knowledge: number;
  educationLevel: number;
  health: number;
  residents: number;
  population: number;
  housingCap: number;
  lastPopGrowth?: number;
  doctrine: CivDoctrine;
  militaryStance?: MilitaryStance;
  vassalOf?: number | null;
  autoBuild: boolean;
  rallyPoint: Coord | null;
  avatarUnitId: number | null;
  wonderBuilt: boolean;
  taxRate: number;
  ordinances: Record<CityOrdinanceId, boolean>;
  /** City milestones earned: id -> pace year (saved). Undefined means never checked (old save or new city). */
  milestones?: Record<string, number>;
  budget?: DepartmentBudget;
  relations: Record<number, RelationState>;
  deityAspect?: DeityAspectId | null;
  deityPerkTier?: number;
  deitySwitchCooldown?: number;
  /** World tick at which a miracle with a recharge can be cast again (saved). Absent means ready. */
  miracleReadyTick?: Partial<Record<ToolId, number>>;
  festivalTimer?: number;
  festivalCooldown?: number;
  neighborContracts?: NeighborContract[];
  /** (saved) Player preference for cross-border power & water edge contracts. */
  edgeTradePolicy?: EdgeTradePolicy;
  crossCivLabor?: CrossCivLaborSummary;
  activeDeals?: ActiveBusinessDeal[];
  bonds?: MunicipalBond[];
  creditRating?: CreditRating;
  commuteStats?: CommuteStats;
  tariffExportMult?: number;
  seaportCharterMult?: number;
  tributeCooldowns?: Record<number, number>;
  factions?: Record<FactionId, FactionStanding>;
  crisisCooldown?: number;
  /** Ticks left before each faction can be lobbied again (see LOBBY_COOLDOWN_TICKS). */
  lobbyCooldowns?: Partial<Record<FactionId, number>>;
  activeCharterBuffs?: ActiveCharterBuff[];
  rushHourSurgeTolls?: boolean;
  diplomacyStandings?: Record<number, BilateralStanding>;
  regionalCompetition?: RegionalCompetitionProfile;
  regionalTrophies?: number;
  gridPriorityMode?: GridPriorityMode;
  utilityPeakReport?: UtilityPeakReport;
  utilityLedger?: UtilityLedger;
  /** Trash (src/sim/utilities/waste.ts): share 0-1 of collected trash the civ's disposal sites can take; covered tiles shed 8 x this per tick. */
  wasteDisposalRatio?: number;
  /** Power (src/sim/utilities/power.ts): world tick of the last gas-fuel / nuclear-upkeep bill. Saved, so a reload never bills a tick twice. */
  powerBilledTick?: number;
  /** Supply (src/sim/businessEcosystem.ts): world tick of the last reserve-stockpile feed bill. Saved, so a reload never burns stock twice. */
  reserveFeedBilledTick?: number;
  /** Grid battery storage (src/sim/cleanTech/storage.ts): stored energy in MWh. Saved with the civ; undefined = 0. */
  gridStorageMwh?: number;
  /** (saved) `ctx.totalTicks` of the last storage step, and the stored MWh before it: evaluateCitySystems can run several times a tick, so a repeat in the same tick must redo the step from this base, never charge twice. */
  gridStorageTick?: number;
  gridStorageBaseMwh?: number;
  /** Coal stockpile in tons (saved with the civ). New games start at 0; Coal Mines add to it and a share sells for gold every tick. undefined = a legacy city from before coal: no coal sales and no coal UI. Power plants never use it. */
  coal?: number;
  /** Oil stockpile in tons (saved with the civ). New games start at 0; Oil Derricks add to it and a share sells for gold every tick. undefined = a legacy city from before oil: no oil sales and no oil UI. Power plants and vehicles never need it; at most it pays part of a gas plant's fuel bill. */
  oil?: number;
  // [feat-resource-deposits-fish-game] Fish and game (sim/foodSources.ts). All five are transient and NEVER saved:
  // serialize (the save file), toSnapshot and restoreFromSnapshot each copy the civ with these set to undefined
  // (TRANSIENT_FISH_AND_GAME_FIELDS in engine.ts), so they are absent from the save JSON, and a load restarts them,
  // so a loaded game shows 0 until boats and hunters land something.
  /** Food the player's boats landed from shoals this tick (folded into `fishingRate` at the end of the tick). */
  fishLandedFood?: number;
  /** Smoothed food per tick the player's boats land from shoals (the Food chip's tooltip). */
  fishingRate?: number;
  /** Food the player's hunters brought home this tick (folded into `huntingRate`). */
  gameTakenFood?: number;
  /** Smoothed food per tick the player's hunters bring home. */
  huntingRate?: number;
  /** `totalTicks` when an idle villager was last retired to make room for a fishing boat or a hunter. */
  roomMadeTick?: number;
  /** Gas plants paid for at `powerBilledTick` (only those produce MW that tick). Absent when gas fuel is free. */
  gasPlantsFueled?: number;
  /** Tons of oil the gas plants burned at the last bill (saved with the civ through the civ spread, like `gasPlantsFueled`; refreshed at every bill). Undefined for a legacy city with no oil stock. */
  gasOilBurnedTons?: number;
  /** Tons of trash the civ's buildings made last tick (after recycling). The ledger's `waste.generatedPerTick`. */
  wasteGeneratedPerTick?: number;
  /** Tons last tick that covered tiles handed to collection (what disposal has to absorb). */
  wasteDemandPerTick?: number;
  /** Gold per tick the civ's incinerators cost (already deducted by settleWaste). */
  wasteUpkeepGoldPerTick?: number;
  /** Per-tick accumulators written by the trash tile tick and cleared by settleWaste. */
  wasteGenAcc?: number;
  wasteColAcc?: number;
  /** 0..1 share of sewage left untreated (Age II+, pop >= 60); derived each tick by utilities/water.ts. */
  sewageStress?: number;
  supplyChainReport?: SpatialSupplyChainReport;
  neighborhoodReport?: NeighborhoodCivReport;
  emergencyMode?: EmergencyResponseMode;
  hazardReport?: HazardResilienceReport;
  substationOutageTicks?: number;
  /** Transit-contagion spreads in the civ's current outbreak (disasters.ts). 0 = no outbreak running. */
  contagionOutbreakSpreads?: number;
  /** Ticks before a new transit-contagion outbreak can start after the last one burned out. */
  contagionCooldownTicks?: number;
  taxPolicy?: TaxPolicy;
  reserveFundGold?: number;
  envoyPrestigeCount?: number;
  colonyCharters?: Record<string, ColonyCharterKind>;
  workforce?: WorkforceTiers;
  demographics?: DemographicsReport;
  migration?: MigrationReport;
  archaeology?: CurationState;
  tourism?: TourismReport;
  /** Transient per-tile tourism metrics keyed by `y * MAP_SIZE + x` (not serialized; rebuilt in evaluateCitySystems). */
  tourismTileMetrics?: Map<number, TileTourismMetric>;
  campusSynergy?: CampusSynergySummary;
  educationReport?: EducationReport;
  themeParkSynergy?: ThemeParkSynergySummary;
  themeParkMiniGame?: ThemeParkMiniGameData;
  businessEcosystem?: BusinessEcosystemReport;
  /** Transient modular industry cluster & Unique Mega-Factory summary (not saved; rebuilt every city-systems pass). */
  industryChains?: IndustryChainReport;
  /** Citizen well-being from coastal Beach Boardwalks, rebuilt every city-systems pass (sim/citySystems.ts); livability reads it. */
  beachWellbeing?: number;
  /** Computer-run rivalry memory (tension, wars, truces); see sim/aiRivalry.ts. Absent on old saves and the player's civ. */
  aiRivalry?: AiRivalryState;
  /** What war is costing this city (sim/war/warEconomyTick.ts). Saved; absent on old saves, which read as peace and full output. */
  warEconomy?: WarEconomyState;
  /** Running costs of the player's city (saved). Undefined (old saves, rivals): not billed yet; the phase-in starts on the next tick. */
  cityBills?: CityBills;
  /** The city market's clock, switch and last tick's figures (sim/cityMarket.ts). */
  cityMarket?: CityMarket;
  /** Transient accumulator of boat/bus/truck trip gold earned during the current macro tick (not saved). */
  unitGoldAccum?: number;
  /** Transient smoothed gold/tick earned by boats, buses and trucks for the budget ledger (not saved). */
  unitGoldPerTick?: number;
  // [feat-aviation]
  /**
   * Airport tier and runway-noise summary (sim/aviation.ts `refreshCivAviation`). Derived: rebuilt on every
   * city-systems pass, so a save that carries it is simply overwritten on load; absent means "no airport yet".
   */
  aviation?: CivAviationSummary;
  // [/feat-aviation]
  // [feat-budget-emergency]
  /**
   * Per-service funding sliders 0..150 % (sim/budget.ts), saved. Undefined (old saves, AI civs) means every service at
   * 100 %, which is exactly the behaviour before the budget panel existed.
   */
  serviceFunding?: ServiceFunding;
  // [/feat-budget-emergency]
  /** Derived modular seaport complex summary (not saved; rebuilt in evaluateCitySystems). */
  seaport?: CivSeaportSummary;
  /** Derived nature reserve summary (not saved; rebuilt in evaluateCitySystems). */
  natureReserve?: CivNatureReserveSummary;
  /** Derived waterfront (beach / boardwalk / pier / marina) summary (not saved; rebuilt in evaluateCitySystems). */
  waterfront?: CivWaterfrontSummary;
  /**
   * The pace year (`paceYear`) of this civ's last Summer Harbor Regatta (saved), so reloading in Summer does not start a
   * second one the same year. Undefined: no regatta yet (or an older save), so one may run this Summer.
   */
  lastRegattaPaceYear?: number;
  /**
   * (saved) The tick this city last hosted each kind of spectacle, for the per-kind cooldown (sim/spectacles.ts).
   * Undefined: never (or an older save), so every kind can be hosted.
   */
  spectacleHostedTick?: Partial<Record<SpectacleKindId, number>>;
  /** (saved) Configured seaport raw-material imports (sim/exportContracts.ts). */
  portImports?: PortImportConfig;
  /** (saved) Available, active, and completed regional/maritime export contracts (sim/exportContracts.ts). */
  exportContracts?: ExportContract[];
  /** (saved) Rolling supply-chain delivery profits, import spend, and export earnings (sim/exportContracts.ts). */
  supplyProfits?: SupplyChainProfitLedger;
  /** Derived Transit & Engineering summary (not saved; rebuilt per evaluateCitySystems pass). */
  hsrBorderLinks?: number;
  aerialRiders?: number;
  emissionsSavedPct?: number;
  bikeLaneTiles?: number;
  bikeShareDocks?: number;
  parkCapTiles?: number;
  /** (saved) Uncollected deceased awaiting hearse/cremation (sim/deathcare.ts). */
  pendingDeceased?: number;
  /** Derived deathcare report (not saved; rebuilt per evaluateCitySystems pass). */
  deathcareReport?: DeathcareReport;
  /** (saved) Current sheltered + unsheltered homeless population (sim/homelessness.ts). */
  homelessCount?: number;
  /** Derived homelessness & housing affordability report (not saved; rebuilt per evaluateCitySystems pass). */
  homelessnessReport?: HomelessnessReport;
  /** (saved) Current inmates held in correctional custody (sim/corrections.ts). */
  inmateCount?: number;
  /** (saved) Current residents in active rehabilitation programs (sim/corrections.ts). */
  rehabCount?: number;
  /** (saved) Cumulative arrests recorded from resolved police incidents (sim/corrections.ts). */
  totalArrests?: number;
  /** (saved) Cumulative citizens successfully rehabilitated (sim/corrections.ts). */
  rehabilitatedTotal?: number;
  /** Derived telecom & broadband coverage report (not saved; rebuilt per evaluateCitySystems pass). */
  telecomReport?: TelecomReport;
  /** Derived prison & rehabilitation report (not saved; rebuilt per evaluateCitySystems pass). */
  correctionsReport?: CorrectionsReport;
  /** (saved) True while citywide Evacuation Order is active (sim/evacuation.ts). */
  evacuationActive?: boolean;
  /** Derived disaster preparedness & evacuation report (not saved; rebuilt per evaluateCitySystems pass). */
  evacuationReport?: EvacuationReport;
  /** (saved) Opt-in Civic Tech Tree early-specialization progression (sim/techTree.ts). */
  techTreeEnabled?: boolean;
  /** (saved) Cumulative Development Points earned (monotonic recompute). */
  devPointsEarned?: number;
  /** (saved) Cumulative Development Points spent on specialization nodes. */
  devPointsSpent?: number;
  /** (saved) IDs of unlocked Civic Tech Tree specialization nodes. */
  unlockedTechIds?: TechNodeId[];
  /** (saved) Number of earthquake disasters survived by this city. */
  earthquakesSurvived?: number;
  /** (saved) Civic approval rating 0..100 for Mayor's Office & Elections (sim/mayor.ts). */
  mayorApproval?: number;
  /** (saved) Count of municipal elections won by this city. */
  electionsWon?: number;
  /** (saved) Pace year of the last municipal election held. */
  lastElectionPaceYear?: number;
  /** (saved) Current mayor mandate status after elections / confidence votes. */
  mayorTermStatus?: MayorTermStatus;
  /** (saved) Vote share % from the most recent election or confidence vote. */
  lastElectionVotePct?: number;
  /** (saved) Active or recently settled campaign promise for the 4-year election cycle (sim/mayor.ts). */
  mayorPromise?: MayorCampaignPromise | null;
  /** (saved) Named opposition challenger mobilized by broken promises or unhappy factions (sim/mayor.ts). */
  mayorChallenger?: MayorChallenger | null;
  /** (saved) Selected Mandate Perk while governing with a Mandate (sim/mayor.ts). */
  mayorMandatePerk?: MandatePerkId | null;
  /** (saved) Pace year in which the player last chose a Campaign Plank. */
  lastCampaignPlankPaceYear?: number;
  /** (saved) Count of kept campaign promises. */
  promisesKept?: number;
  /** (saved) Count of broken campaign promises. */
  promisesBroken?: number;
  /** (saved) Cooldown ticks before another Confidence Vote can be called. */
  confidenceVoteCooldown?: number;
  /** (saved) Temporary tax cap enforced after a Merchant Confidence Vote concession. */
  concessionTaxCap?: { maxRate: number; remainingTicks: number } | null;
  /** (saved) Ticks remaining where Clean Air ordinance cannot be repealed after an Ecologist concession. */
  concessionCleanAirLockTicks?: number;
  /** (saved) Pace year until which the selected Mandate Perk is locked without paying a revision fee. */
  mayorMandatePerkLockedUntilYear?: number;
  /** (saved) How the last ballot's vote was made up (sim/mayor.ts). Absent before the first ballot and in old saves. */
  lastElectionBreakdown?: ElectionBreakdown;
  /** (saved) Active post-spectacle Tourism, Happiness, and Mayor Approval afterglows (sim/spectacles.ts). */
  spectacleAfterglows?: SpectacleAfterglow[];
  /** (saved) Player reserve vs. export policy for Coal stockpiles (sim/constants.ts). */
  coalTradePolicy?: ResourceTradePolicy;
  /** (saved) Player reserve vs. export policy for Oil stockpiles (sim/constants.ts). */
  oilTradePolicy?: ResourceTradePolicy;
  /** (saved) Whether dry seams/fields automatically import coal/oil via freight gateways (default undefined = auto). */
  autoImportFuel?: boolean;
  /** (saved) Idempotency guard tick for dry-seam automatic fuel imports. */
  fuelAutoImportBilledTick?: number;
  /** (not saved) Derived per-tick gold cost of automatic dry-seam fuel imports. */
  fuelAutoImportGoldPerTick?: number;
  /** (not saved) Derived coal tons auto-imported this tick. */
  fuelAutoImportedCoalTons?: number;
  /** (not saved) Derived oil tons auto-imported this tick. */
  fuelAutoImportedOilTons?: number;
  /** (saved) Automatically rebalance transit fleets & aerial cabins when the season changes. */
  autoBalanceTransitSeasonal?: boolean;
  /** (saved) Season when automatic seasonal transit rebalancing last ran. */
  lastSeasonalAutoBalanceSeason?: Season;
  /** (saved) Late-game treasury sink history, foreign aid cooldowns & district commissions (sim/sinks/treasurySinks.ts). */
  treasurySinks?: TreasurySinkState;
  /** Derived Mayor & Elections report (not saved; rebuilt per evaluateCitySystems pass). */
  mayorReport?: MayorReport;
}

/** Foreign aid grant tier for late-game treasury sinks (sim/sinks/treasurySinks.ts). */
export type ForeignAidTier = 'relief' | 'reconstruction' | 'marshall_plan';

/** Serializable audit entry for a dispatched Foreign Aid grant. */
export interface ForeignAidRecord {
  targetCivId: number;
  tier: ForeignAidTier;
  goldSpent: number;
  sentAtTick: number;
  cooldownUntilTick: number;
  relationBefore: RelationState;
  relationAfter: RelationState;
}

/** High-cost bespoke district commission identifiers (sim/sinks/treasurySinks.ts). */
export type DistrictCommissionId =
  | 'grand_boulevard_beautification'
  | 'civic_cultural_endowment'
  | 'smart_grid_modernization'
  | 'heritage_facade_restoration';

/** Serializable record of an active or permanent bespoke district commission. */
export interface DistrictCommissionRecord {
  districtId: number;
  commissionId: DistrictCommissionId;
  goldSpent: number;
  commissionedAtTick: number;
  /** `totalTicks` when a timed commission expires, or `null` when permanent. */
  expiresAtTick: number | null;
  permanent: boolean;
}

/** Serializable per-civilization late-game treasury sink state (backward-compatible; optional on old saves). */
export interface TreasurySinkState {
  /** Target civId -> `totalTicks` until next foreign aid grant to that civ is allowed. */
  foreignAidCooldowns: Record<number, number>;
  /** Recent foreign aid transfers (newest last, capped). */
  foreignAidHistory: ForeignAidRecord[];
  /** Cumulative gold spent on foreign aid grants. */
  totalAidGoldSent: number;
  /** Soft diplomatic prestige earned from foreign aid (0..30). */
  aidPrestigeBonus: number;
  /** Soft international trade bonus % earned from foreign aid (0..25). */
  aidTradeBonusPct: number;
  /** Active or completed bespoke district commissions. */
  districtCommissions: DistrictCommissionRecord[];
  /** Cumulative gold spent on bespoke district commissions. */
  totalCommissionGoldSpent: number;
}

/** Derived deathcare summary (sim/deathcare.ts); not saved. */
export interface DeathcareReport {
  deathsPerYear: number;
  pendingDeceased: number;
  cemeteryUsed: number;
  cemeteryCapacity: number;
  crematoriumCapacityPerYear: number;
  coveragePct: number;
  activeHearses: number;
  disconnectedFacilities?: number;
  unservicedUtilities?: number;
  unservicedFacilityCoords?: Coord[];
  transferringCemeteries?: number;
  consecratedCemeteries?: number;
  hotspotDistrictName?: string;
  status: 'healthy' | 'strained' | 'crisis';
  summary: string;
}

/** Derived housing affordability & homelessness summary (sim/homelessness.ts); not saved. */
export interface HomelessnessReport {
  homelessCount: number;
  homelessnessRatePct: number;
  rentBurdenPct: number;
  shelterCapacity: number;
  shelteredCount: number;
  encampmentCount: number;
  inclusionaryCoveredPct: number;
  hotspotDistrictName?: string;
  inactiveShelterCount?: number;
  rentStabilizedCoveredPct?: number;
  loftCount?: number;
  localCoveragePct?: number;
  unservicedShelterCoords?: Coord[];
  status: 'stable' | 'tight' | 'crisis';
  summary: string;
}

/** Compact run-length-encoded 32x32 map frame captured once per pace year (sim/timelapse.ts). */
export interface TimelapseFrame {
  paceYear: number;
  population: number;
  gold: number;
  gridSize: number;
  rle: string;
}

export type MayorTermStatus = 'serving' | 'mandate' | 'probation';

export interface MayorReport {
  approval: number;
  termStatus: MayorTermStatus;
  electionsWon: number;
  nextElectionPaceYear: number;
  yearsUntilElection: number;
  statueUnlocked: boolean;
  unlockReason: string;
  lastVotePct?: number;
  activePromise?: MayorCampaignPromise | null;
  challenger?: MayorChallenger | null;
  mandatePerk?: MandatePerkId | null;
  promisesKept?: number;
  promisesBroken?: number;
  spectacleApprovalBonus?: number;
  summary: string;
}

export type SeaLevelStage = 'stable' | 'advisory' | 'king_tide' | 'surge';

export interface CivEmissionsSummary {
  civId: number;
  civName: string;
  grossCarbon: number;
  sequestration: number;
  netCarbonPerTick: number;
  fossilEmitters: number;
  zeroCarbonGenerators: number;
  sequestrationSites: number;
  climateAccordActive: boolean;
  shieldedCoastalTiles?: number;
  vulnerableCoastalTiles?: number;
  /** This civ's biggest carbon sources, largest first (at most 4). */
  topEmitters: { structure: StructureType; count: number; carbon: number }[];
}

export interface SeaLevelReport {
  seaLevelCm: number;
  stage: SeaLevelStage;
  netCarbonPerTick: number;
  fossilEmitters: number;
  cleanOffsetCount: number;
  zeroCarbonGenerators?: number;
  sequestrationSites?: number;
  sequestrationOffset?: number;
  surgeMultiplier?: number;
  surgeLabel?: string;
  /** Centimetres the sea moves in one pace year at today's carbon (negative = falling). */
  cmPerPaceYear?: number;
  /** Pace years until the next warning line at today's rate; undefined when not rising or past the last line. */
  yearsToNextStage?: number;
  /** Disasters are switched off: the sea moves but floods nothing. */
  floodsOff?: boolean;
  byCiv?: Record<number, CivEmissionsSummary>;
  vulnerableCoastalTiles: number;
  shieldedCoastalTiles: number;
  activeTideFloodedTiles: number;
  summary: string;
}

export interface PlacementSynergyFactor {
  label: string;
  delta: number;
}

export interface PlacementSynergy {
  total: number;
  grade: 'great' | 'good' | 'neutral' | 'poor';
  factors: PlacementSynergyFactor[];
}

export type CitizenPostMood = 'positive' | 'neutral' | 'concern';

export interface CitizenPost {
  id: string;
  handle: string;
  avatar: string;
  tag: string;
  text: string;
  mood: CitizenPostMood;
  tile?: Coord;
  paceYear: number;
}

/** Derived nature-reserve complex summary (sim/natureReserve.ts `refreshCivNatureReserve`); not saved. */
export interface CivNatureReserveSummary {
  complexes: number;
  bestTier: 0 | 1 | 2 | 3;
  arrivalWeight: number;
  wellbeing: number;
}

/** Derived beach / boardwalk / pier / marina summary (sim/waterfront.ts `refreshCivWaterfront`); not saved. */
export interface CivWaterfrontSummary {
  leisureScore: number;
  arcadeIncome: number;
  berths: number;
  wellbeing: number;
}

export interface CivSeaportSummary {
  tier: 0 | 1 | 2 | 3;
  complexCount: number;
  cargoQuays: number;
  gantryCranes: number;
  railTransferYards: number;
  containerYards: number;
  cruisePiers: number;
  exportCapacityBonus: number;
  cruiseArrivalWeight: number;
}

export type SupplyChainId = 'food' | 'timber' | 'steel_auto' | 'clean_tech';

export interface PortImportConfig {
  enabled: boolean;
  grain?: boolean;
  timber?: boolean;
  ore?: boolean;
  silicon?: boolean;
  coal?: boolean;
  oil?: boolean;
}

/** An order fills from an industry's output, or ships from the coal or crude stockpile. */
export type ExportContractKind = SupplyChainId | 'coal' | 'oil';

export interface ExportContract {
  id: string;
  title: string;
  chain: ExportContractKind;
  commodity: CommodityKind;
  targetUnits: number;
  deliveredUnits: number;
  rewardGold: number;
  tariffPerUnit: number;
  startedTick?: number;
  deadlineTick?: number;
  /** (saved) Gold lost if the order is missed or cancelled. Absent means 0: orders from older saves cost nothing. */
  penaltyGold?: number;
  status: 'available' | 'active' | 'completed' | 'expired';
}

export interface SupplyChainProfitLedger {
  food: number;
  timber: number;
  steel_auto: number;
  clean_tech: number;
  importSpend: number;
  exportEarnings: number;
  totalDeliveredCount: number;
}

// [feat-aviation]
/** Per-civ airport summary written by sim/aviation.ts (derived each city-systems pass). */
export interface CivAviationSummary {
  /** 0 none, 1 airfield, 2 regional, 3 international (best complex the civ runs). */
  tier: 0 | 1 | 2 | 3;
  /** Operating airport complexes of any kind (modular and the classic one-piece airports). */
  operatingAirports: number;
  /** Operating modular complexes (built from an airfield plus pieces) and their summed tourism arrival weight. */
  modularAirports: number;
  modularArrivalWeight: number;
  /** Homes within the runway noise radius, and all homes the civ has (for the share). */
  noisyHomes: number;
  totalHomes: number;
  /** True when refined oil supply fuels aviation for extra tourism and air-trade reach. */
  fuelBoosted?: boolean;
}
// [/feat-aviation]

export type TelegraphedDisasterKind = 'hurricane' | 'heatwave' | 'blizzard' | 'earthquake' | 'tornado' | 'tsunami';
export type TelegraphedDisasterStage = 'warning' | 'impact' | 'recovery';
export type DisasterResponseChoice =
  | 'none'
  | 'fortify_evacuate'
  | 'keep_ports_open'
  | 'emergency_drainage'
  | 'rolling_conservation'
  | 'full_grid_burn'
  | 'water_rationing'
  | 'plow_and_shelter'
  | 'keep_commerce_moving'
  | 'district_heating_boost'
  | 'drop_cover_evacuate'
  | 'emergency_brace'
  | 'keep_industry_running'
  | 'sound_sirens_shelter'
  | 'tornado_spotters'
  | 'ride_out_twister'
  | 'coastal_evacuation'
  | 'seawall_floodgates'
  | 'stay_in_place';

/** (saved) Multi-stage telegraphed disaster with player pre-impact trade-off decision. */
export interface TelegraphedDisaster {
  id: string;
  kind: TelegraphedDisasterKind;
  stage: TelegraphedDisasterStage;
  targetCivId: number;
  center: Coord;
  ticksRemainingInStage: number;
  warningTicksTotal: number;
  impactTicksTotal: number;
  recoveryTicksTotal: number;
  chosenResponse: DisasterResponseChoice;
  responseCostGold: number;
  startedTick: number;
  summary?: string;
}

export type RegionalMegaprojectKind =
  | 'worlds_fair_expo'
  | 'cross_border_hsr'
  | 'space_race'
  | 'clean_energy_grid'
  | 'continental_games';
export type RegionalMegaprojectMode = 'cooperative' | 'contested';

export type CivicSpectacleKind = 'worlds_fair' | 'city_games';
export type CivicSpectacleStage = 'bid_prep' | 'buildout' | 'main_event' | 'legacy';

/** (saved) Multi-stage endgame civic spectacle (World's Fair or City Games). */
export interface ActiveCivicSpectacle {
  id: string;
  kind: CivicSpectacleKind;
  title: string;
  stage: CivicSpectacleStage;
  stageTicksLeft: number;
  stageTicksTotal: number;
  startedTick: number;
  startedPaceYear: number;
  readinessScore: number;
  investCount: number;
  visitorsGenerated: number;
  issues: CityEventIssue[];
}

/** (saved) Archive record of a completed World's Fair or City Games spectacle. */
export interface CompletedCivicSpectacleRecord {
  id: string;
  kind: CivicSpectacleKind;
  title: string;
  completedPaceYear: number;
  tier: 'bronze' | 'silver' | 'gold';
  readinessScore: number;
  visitorsTotal: number;
}

/** (saved) Shared or contested international megaproject giving diplomacy concrete cooperative and competitive goals. */
export interface RegionalMegaproject {
  id: string;
  kind: RegionalMegaprojectKind;
  mode: RegionalMegaprojectMode;
  title: string;
  summary: string;
  startedTick: number;
  startedYear: number;
  remainingTicks: number;
  totalTicks: number;
  targetProgress: number;
  progressByCiv: Record<number, number>;
  contributionsByCiv: Record<number, number>;
  jointPactCivIds: number[];
  pactTrustAwardedPairs?: string[];
  milestonesClaimedBy: Record<string, number>;
  leaderCivId: number | null;
}

/** (saved) Completed international megaproject archive entry. */
export interface CompletedMegaprojectRecord {
  id: string;
  kind: RegionalMegaprojectKind;
  title: string;
  completedYear: number;
  winnerCivId: number | null;
  participantCivIds: number[];
  succeeded: boolean;
}

/** Citizen Follow & Life Story payload (derived, never saved). */
export interface CitizenLifeStory {
  name: string;
  roleLabel: string;
  roleIcon: string;
  realmName: string;
  moodEmoji: string;
  moodLabel: string;
  homeLabel: string;
  homeCoord: Coord | null;
  workLabel: string;
  workCoord: Coord | null;
  routeSummary: string;
  activityLine: string;
  topFeedbackKind: 'complaint' | 'praise';
  topFeedbackTitle: string;
  topFeedbackDetail: string;
  actionTip?: string;
  dayPhaseLabel?: string;
  commuteEstimateMin?: number;
  transitModeBadge?: string;
  bottleneckCoord?: Coord | null;
  bottleneckLabel?: string;
}

/** Plain-JSON serializable corridor drag plan stored on a {@link DraftPlanItem}. */
export interface DraftCorridorSpec {
  mode: CorridorDragPlan['mode'];
  coords: Coord[];
  diagEdges: Array<[string, number]>;
  dirs: Array<[string, CardinalDir8]>;
  curve?: { start: Coord; control: Coord; end: Coord };
  curveGeom?: Array<[string, CurveTileGeom]>;
  bridgeSpans: CorridorDragPlan['bridgeSpans'];
  tunnelBores: CorridorDragPlan['tunnelBores'];
  slopeTiles: Coord[];
  snapTarget?: Coord;
  cost: CorridorDragPlan['cost'];
  valid: boolean;
}

/** (saved) One unpaid ghost piece inside the player's Draft / Master-Plan Blueprint. */
export interface DraftPlanItem {
  id: string;
  tool: ToolId;
  tiles: Coord[];
  label: string;
  roadStyle?: RoadStyle;
  bridgeKind?: BridgeKind;
  zoneDensity?: ZoneDensity;
  districtId?: number;
  buildingRot?: 0 | 1 | 2 | 3;
  parkStyle?: ParkStyle;
  casinoTheme?: CasinoTheme;
  brushSize?: number;
  corridorPlan?: DraftCorridorSpec;
  /**
   * (saved) A whole blueprint staged as one piece, with its top-left corner on `origin` (which may be off the map by
   * a little, like a Stamp). Such an item has tool 'inspect', so a build of the game without this field drops it
   * instead of misreading it. `tiles` lists the map tiles it places on; on load they are worked out again.
   */
  stamp?: { blueprint: import('./sim/blueprints.ts').Blueprint; origin: Coord };
}

/** (saved) Unpaid ghost master-plan that players sketch and commit in one click once funds are ready. */
export interface DraftPlan {
  active: boolean;
  items: DraftPlanItem[];
}

/** One war as remembered by a computer-run civ (keyed by the enemy's civ id in {@link AiRivalryState.wars}). */
export interface AiWarRecord {
  /** World tick the war began (or when this civ first noticed it). */
  startTick: number;
  /** True when this civ declared the war. */
  aggressor: boolean;
  /** 0..100; at 100 the war is ended by treaty. */
  exhaustion: number;
  /** Own / enemy military strength and city counts at the start, to judge how the war is going. */
  startStrength: number;
  enemyStartStrength: number;
  startCities: number;
  enemyStartCities: number;
  /** Player peace offers only: number of times the player has refused this AI's offer in this war. */
  peaceRefusals?: number;
  /** Player peace offers only: no new offer before this world tick (set when the player refuses). */
  peaceRefusedUntil?: number;
}

/** A computer civ at war with the player asks for peace (or is spent). Pending until accepted, refused or expired. */
export interface PeaceOffer {
  id: number;
  /** The AI civ making the offer. */
  fromCivId: number;
  /** 'sues': it is losing badly and pays an indemnity. 'exhausted': both sides are spent, no payment. */
  kind: 'sues' | 'exhausted';
  /** Gold the AI hands over on acceptance (0 for 'exhausted'). */
  indemnity: number;
  createdTick: number;
  /** World tick at which an unanswered offer is accepted automatically. */
  expiresTick: number;
}

export interface AiRivalryState {
  /** Tension toward each other civ id, 0..100. War is considered once it passes the declaration threshold. */
  tension: Record<number, number>;
  /** Wars this civ is fighting, keyed by enemy civ id. */
  wars: Record<number, AiWarRecord>;
  /** World tick before which this civ will not declare war on that civ again (post-treaty truce). */
  truceUntil: Record<number, number>;
  /** The sea invasion in progress, if any (see sim/aiNaval.ts). Absent on old saves. */
  naval?: AiNavalVoyage;
  /** No new sea invasion is planned before this world tick (after a failed or finished one). */
  navalCooldownUntil?: number;
}

/** Stages of a computer civ's sea invasion: gather at the port, cross the water, fight ashore, sail home. */
export type AiNavalPhase = 'muster' | 'sailing' | 'ashore' | 'returning';

/** A computer civ's sea invasion (one at a time), saved with the civ in {@link AiRivalryState.naval}. */
export interface AiNavalVoyage {
  enemyId: number;
  phase: AiNavalPhase;
  /** World tick the voyage was planned / the current phase began. */
  startTick: number;
  phaseTick: number;
  /** Own port (dock, seaport or sea fort) the army gathers at, and the navigable water next to it. */
  port: Coord;
  homeWater: Coord;
  /** True when `port` is a stretch of the civ's own coast (its ports face other waters). */
  fromCoast?: boolean;
  /** Free land tile the army comes ashore on, the water next to it, and the enemy town hall it marches on. */
  landing: Coord;
  landingWater: Coord;
  target: Coord;
  /** Water route length (tiles) from the port to the landing when it was planned. */
  seaTiles: number;
  /** Ships of the fleet (carriers and escorts) and the troops of the expedition. */
  shipIds: number[];
  troopIds: number[];
  /** How many troops went aboard (0 until the fleet sails). */
  boardedCount: number;
  /** True once the player has been warned about this fleet. */
  warned: boolean;
  /** Ships bought for this voyage; they are scrapped when it ends. Absent in old saves (nothing to scrap). */
  boughtShipIds?: number[];
  /** Marines hired at the port during this voyage's muster (capped by `maxMarines`). */
  marinesHired?: number;
  /** World tick the first carrier reached the landing and began waiting for the rest (the fleet lands together). */
  stagedTick?: number;
}

export type UnitRole =
  | 'villager'
  | 'builder'
  | 'priest'
  | 'trader'
  | 'boat'
  | 'soldier'
  | 'avatar'
  | 'dragon'
  | 'behemoth'
  | 'wildlife'
  | 'scholar'
  | 'archer'
  | 'ranger'
  | 'cavalry'
  | 'sapper'
  | 'siege'
  | 'mage'
  | 'paladin'
  | 'warship'
  | 'airship'
  | 'kraken'
  | 'bus'
  | 'tram'
  | 'fire_engine'
  | 'police_car'
  | 'medic_cart'
  | 'sanitation_truck'
  | 'delivery_van'
  | 'train'
  | 'freight_train'
  | 'ferry'
  | 'cargo_ship'
  | 'cruise_ship'
  | 'tour_bus'
  | 'parade_float'
  // [feat-budget-emergency]
  | 'repair_crew'
  // [/feat-budget-emergency]
  | 'water_taxi'
  | 'freight_truck'
  // [feat-resource-deposits-fish-game] The Hunting Lodge's hunter: a citizen-like worker (never a combat unit or a vehicle).
  | 'hunter'
  | 'hearse'
  | 'dump_truck'
  | 'school_bus'
  ;

/** A fire or crime in progress at a commercial / industrial building (sim/incidents.ts). */
export type IncidentKind = 'fire' | 'crime'
  // [feat-budget-emergency]
  // Civic hazards answered by ambulances (medic_cart) and repair crews (sim/incidents.ts, sim/emergencyResponse.ts)
  | 'blackout'
  | 'flood'
  | 'medical'
  // [/feat-budget-emergency]
  ;

/**
 * - `active`: nobody is on scene (a fire burns and spreads, a crime is under way).
 * - `on_scene`: the responder has arrived and is putting it out / making the arrest (`progress` climbs 0..1).
 * - `resolved`: over. Kept ~`INCIDENT_RESOLVED_LINGER_SEC` so the renderer can fade smoke out / play the arrest.
 */
export type IncidentPhase = 'active' | 'on_scene' | 'resolved';

export interface CityIncident {
  id: number;
  kind: IncidentKind;
  civId: number;
  /** Origin tile of the building (top-left for a multi-tile lot) and its footprint in tiles. */
  x: number;
  y: number;
  w: number;
  h: number;
  structure: StructureType;
  startedAtTick: number;
  /** 1 small, 2 serious, 3 major. Fires grow 1 -> 3 while unattended; crimes are set when they start. */
  severity: 1 | 2 | 3;
  phase: IncidentPhase;
  /** 0..1 response progress, 0 until a responder is on scene. */
  progress: number;
  /** Unit id of the dispatched fire_engine / police_car (undefined when none is on the way). */
  responderId?: number;
  /** True when a Fire Station / Police Precinct covers the building (radius 12, department budget scaled). */
  covered: boolean;
  /** Real seconds since `resolved`, for the fade-out. */
  resolvedSec?: number;
  /**
   * Set on a resolved crime when the culprits got away (nobody arrested them): the renderer runs the suspect off
   * instead of walking them to a police car.
   */
  escaped?: boolean;
  /**
   * Set on a resolved fire when the building actually burned down (`hp <= 0`) rather than being put out by a fire
   * engine: the renderer plays an ash-collapse and rising-ember burst instead of extinguishing steam.
   */
  burnedDown?: boolean;
  /**
   * Unit id of the police car holding at the scene after an arrest (`phase` 'resolved', not escaped). The sim keeps
   * the car parked for `ARREST_HOLD_SEC` so the suspect can be walked to it, then sends it home and clears this.
   */
  holdingResponderId?: number;
  // [feat-budget-emergency]
  /** Unit id of an ambulance sent as support to a serious fire (transient). */
  supportId?: number;
  /** Real seconds the incident has waited for a responder; dispatch starts once it passes the funding delay (transient). */
  waitSec?: number;
  // [/feat-budget-emergency]
}

/**
 * Scheduled city events (sim/events.ts): games, concerts and parades. They draw a crowd, load the streets and
 * transit around the venue, and leave citizens happier (and a little noisier) when they are well run.
 */
export type CityEventKind =
  | 'football_game'
  | 'soccer_match'
  | 'concert'
  | 'parade'
  | 'exhibition'
  | 'harbor_fireworks'
  // [feat-living-waterfronts] player-triggerable / seasonal spectacles (sim/spectacles.ts)
  | 'regatta'
  | 'drone_show';

/**
 * - `announced`: scheduled, nobody has arrived yet (banners go up, the venue lights warm up).
 * - `arriving`: the crowd streams in; parking, roads and transit near the venue fill.
 * - `live`: the event is on; the crowd is inside (a parade is moving along `route`).
 * - `egress`: everyone leaves at once; the worst road and transit surge.
 * - `done`: over; kept briefly so the renderer can fade lights and crowds out.
 */
export type CityEventPhase = 'announced' | 'arriving' | 'live' | 'egress' | 'done';

/** A problem an event is causing right now, in plain words for the player (what, where, and what to build). */
export interface CityEventIssue {
  kind: 'traffic' | 'transit' | 'crime' | 'litter' | 'noise' | 'medical' | 'fire_risk';
  /** 0..100 how bad. */
  severity: number;
  title: string;
  /** What the player can do about it. */
  fix: string;
}

export interface CityEvent {
  id: number;
  kind: CityEventKind;
  civId: number;
  /** Venue origin tile and footprint (a parade uses its start tile with w = h = 1). */
  x: number;
  y: number;
  w: number;
  h: number;
  venue: StructureType;
  /** Display name, e.g. "Friday night football at Grand Stadium". */
  title: string;
  startedAtTick: number;
  phase: CityEventPhase;
  /** Ticks left in the current phase. */
  phaseTicksLeft: number;
  /** Length in ticks of the current phase (for countdowns). */
  phaseTicksTotal?: number;
  /** 0..1 progress through the current phase, for animation. */
  phaseProgress: number;
  /** 0..1 how full the venue is (ticket demand against capacity). */
  fill: number;
  /** People attending; drives the load numbers. */
  attendance: number;
  /** Parade only: the road tiles the parade follows, in order. */
  route?: Coord[];
  /** Live problems the event is causing. Empty when it is going smoothly. */
  issues: CityEventIssue[];
  /** Real seconds since `done`, for the fade-out. */
  doneSec?: number;
  /** Purely visual celebration (New Year's / milestone fireworks): skips gold payouts & happiness modifiers. */
  spectacleOnly?: boolean;
  /** Hosted spectacle only: the gold the player paid to host it, used for its refund and payout cap (not saved). */
  paidGold?: number;
  /** Hosted spectacle only: the extra tourism gold the fee was priced on; its end-of-show takings leave room for it (not saved). */
  tourismEstimateGold?: number;
  /** Hosted spectacle only: the visitor gold its crowds have brought in so far, kept back from a refund on load (not saved). */
  tourismAddedGold?: number;
  // [feat-living-waterfronts]
  /** Regatta only: the water-tile waypoints the sailboats race through, in order (transient, not saved). */
  course?: Coord[];
  /**
   * Parade only: what the parade celebrates. A Pride parade is an ordinary parade to the traffic, crowd and safety
   * rules; it has its own look, name, cost and payoff (transient, not saved).
   */
  theme?: 'pride';
  /** What started the event: the scheduler (`auto`), the player's button (`player`) or the seasonal calendar (`season`). */
  trigger?: 'auto' | 'player' | 'season';
  /** Regatta only: index of the winning boat, fixed when the regatta is created (the race is drawn to match). */
  winner?: number;
  // [/feat-living-waterfronts]
  /** Curated theme set powering a blockbuster museum exhibition. */
  exhibitionTheme?: ArtifactTheme;
  /** True when an active museum curated theme set upgrades this exhibition to a blockbuster. */
  isBlockbuster?: boolean;
}

export interface UnitAgent {
  id: number;
  role: UnitRole;
  civId: number | null;
  x: number;
  y: number;
  tx: number;
  ty: number;
  state: 'idle' | 'move' | 'work' | 'return' | 'patrol' | 'combat';
  homeX: number;
  homeY: number;
  carryType: 'none' | 'food' | 'wood' | 'stone' | 'gold' | 'lore';
  carryAmount: number;
  hp: number;
  maxHp: number;
  attack: number;
  cooldown: number;
  era: EraId;
  animPhase: number;
  stateTimer: number;
  xp?: number;
  orderType?: 'move' | 'attack_unit' | 'attack_tile' | 'hold';
  orderX?: number;
  orderY?: number;
  orderTargetId?: number;
  inSupply?: boolean;
  outOfSupplyTimer?: number;
  isRaider?: boolean;
  isInvasionLeader?: boolean;
  railDestX?: number;
  railDestY?: number;
  /** Free-roaming trains: 1 while on an Elevated Rail viaduct, 0 on the ground (sim/railRouting.ts). */
  railLevel?: 0 | 1;
  /** Free-roaming trains: tile indices (y * MAP_SIZE + x) they last ran along under a viaduct, for drawing. */
  railUnder?: number[];
  lineId?: string;
  routeWaypointIdx?: number;
  routeDir?: 1 | -1;
  /** Id of the ship this land unit is riding on (computer civ sea invasions, sim/aiNaval.ts). */
  embarkedOn?: number;
  playerSummoned?: boolean;
  lastPayoutX?: number;
  lastPayoutY?: number;
  cachedPath?: Coord[];
  cachedPathIdx?: number;
  cachedGoalKey?: string;
  /** Seconds remaining while a cargo ship is moored alongside a quay/seaport berth for crane loading. */
  berthTimer?: number;
  /** Specialized chain carried by a `freight_truck`. */
  cargoChain?: SupplyChainId;
  /** Gold value credited when this `freight_truck` completes its delivery leg. */
  cargoValue?: number;
  /** [feat-resource-deposits-fish-game] The deer a `hunter` is after (the id of a `wildlife` unit). Saved with the unit. */
  huntTargetId?: number;
  /** [feat-resource-deposits-fish-game] Seconds a `hunter` has been out on its trip; the trip is dropped at HUNT_TRIP_LIMIT_S. */
  huntClock?: number;
  /** Runtime hearse dispatch task (sim/units.ts). */
  hearseTask?: 'plague' | 'aging' | 'transfer' | 'patrol';
  /** Runtime hearse destination tile X. */
  hearseDestX?: number;
  /** Runtime hearse destination tile Y. */
  hearseDestY?: number;
}

export type WeatherType = 'rain' | 'storm' | 'solar_blessing' | 'tornado';

export interface WeatherCell {
  id: number;
  type: WeatherType;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  duration: number;
  maxDuration: number;
  /** Natural storms (disasters.ts) end at this `totalTicks`, so they also expire in headless tick-only runs. */
  expiresAtTick?: number;
}

export type EffectType =
  | 'lightning'
  | 'meteor'
  | 'shockwave'
  | 'faith_mote'
  | 'steam'
  | 'fire_breath'
  | 'spark'
  | 'banner_pulse'
  | 'projectile'
  | 'fireworks'
  /** A white puff at a shooter's muzzle (rifle-era archers and rangers). Drawn by the 3D battle layers only. */
  | 'muzzle_smoke';

/** What a `projectile` effect looks like in 3D. See `render3d/fx/battleFxLogic.ts` for arcs and impacts. */
export type ProjectileKind = 'arrow' | 'bolt' | 'stone' | 'shell' | 'spell' | 'cannonball';

export interface VisualEffect {
  id: number;
  type: EffectType;
  x: number;
  y: number;
  x2?: number;
  y2?: number;
  timer: number;
  maxTimer: number;
  color?: string;
  label?: string;
  /** Projectile look. Missing means an arrow when the effect has a target (`x2`), impact-only otherwise. */
  projectileKind?: ProjectileKind;
  /** Set by the combat code in `sim/units.ts`. Only battle effects are drawn by the 3D battle layers. */
  battle?: boolean;
  /**
   * On a shot at a unit: who it hits and how many hit points the hit took off when it was fired. The sim takes the
   * hit points off at once, so this is how the health bar waits for the shot to land (`pendingHitHp` in
   * `render3d/fx/battleFxLogic.ts`). Display only: nothing in the sim reads it back.
   */
  hit?: ShotHit;
  /**
   * On a shot at a building: which tile it hits and where that building is drawn from. The sim rewrites the tile at once
   * (hit points, a fire, ruins), so this is how the picture of the building waits for the shot to land
   * (`pendingBuildingHits` in `sim/war/hitHold.ts`). Display only: nothing in the sim reads it back.
   */
  structHit?: ShotAtBuilding;
}

/** The hit a shot carries to a unit: see `VisualEffect.hit`. */
export interface ShotHit {
  unitId: number;
  hp: number;
}

/**
 * The building a shot is flying at: the tile it hits (`x`, `y`, the nearest footprint tile) and the origin tile of that
 * building (`ox`, `oy`), because the renderer draws a building from its origin and a big one can span chunks.
 */
export interface ShotAtBuilding {
  x: number;
  y: number;
  ox: number;
  oy: number;
}

export type MiracleHighlightKind =
  | 'bless_fertility'
  | 'spawn_ore'
  | 'rain_cloud'
  | 'sun_inspire'
  | 'heal_shield'
  | 'spark_settlers'
  | 'summon_avatar'
  | 'lightning_bolt'
  | 'meteor_strike'
  | 'tornado'
  | 'volcano'
  | 'spawn_dragon'
  | 'spawn_behemoth'
  | 'spawn_kraken';

export interface MiracleHighlight {
  id: number;
  kind: MiracleHighlightKind;
  x: number;
  y: number;
  radius: number;
  color: string;
  timer: number;
  maxDuration: number;
  tiles?: Coord[];
  empowered?: boolean;
}

export interface OracleReport {
  id: string;
  name: string;
  role: string;
  status: 'good' | 'warn' | 'urgent';
  summary: string;
  details: string[];
  focusTile?: Coord;
}

export interface ChronicleEntry {
  id: number;
  text: string;
  severity: 'info' | 'good' | 'warn' | 'urgent';
  focusTile?: Coord;
}

/**
 * One row of the City Chronicle's multi-year trend charts: the state of the player's city at the end of a pace year
 * (sim/calendar.ts). Unlike `HistorySample` (many per year, capped at 60) there is exactly one per year, so the charts
 * reach back `YEAR_LEDGER_MAX` years however long the pace year is.
 */
export interface YearRecord {
  /** The pace (gameplay) year this row closes: the year on the HUD. */
  paceYear: number;
  pop: number;
  gold: number;
  health: number;
  landValue: number;
  pollution: number;
  traffic: number;
  transitPct: number;
  visitors: number;
  /** Municipal ordinances in force at year end. */
  ordinances: number;
}

/** A dated happening drawn as a marker on the trend charts. */
export interface YearEvent {
  paceYear: number;
  kind: 'ordinance' | 'scenario' | 'council';
  text: string;
}

export interface HistorySample {
  /**
   * Year when sampled, a label. New samples store the pace (gameplay) year, the year on the HUD; samples are taken
   * every HISTORY_SAMPLE_TICKS (12) ticks, see sim/calendar.ts. Samples saved before the 96-tick pace year (they have
   * `month` but no `season`) stored the season cycle's own year.
   */
  year: number;
  /** Season when sampled (new samples). */
  season?: Season;
  /** Season-cycle month (1..12) when sampled. Only on samples saved before `season` was added. */
  month?: number;
  /** `totalTicks` when sampled. Missing on saves from before calendar pacing. */
  tick?: number;
  totalPop: number;
  chosenPop: number;
  faith: number;
  avgEra: number;
  gold?: number;
  landValue?: number;
  pollution?: number;
  traffic?: number;
  transit?: number;
  bondDebt?: number;
}

export type TradeRouteMode = 'land' | 'sea' | 'air';

export interface TradeRoute {
  id: string;
  fromCivId: number;
  toCivId: number;
  fromCity: Coord;
  toCity: Coord;
  mode: TradeRouteMode;
  goldPerTick: number;
  active: boolean;
  /** Route gold before a trade sanction's 0.35x cut; set only while the sanction is applied. Saved with the route. */
  unsanctionedGoldPerTick?: number;
}

export type VictoryType = 'wonder' | 'faith_culture' | 'diplomatic' | 'conquest';

export interface VictoryProgress {
  type: VictoryType;
  label: string;
  current: number;
  target: number;
  pct: number;
  achieved: boolean;
}

export interface VictoryRecord {
  type: VictoryType;
  winnerCivId: number;
  winnerName: string;
  year: number;
}

export interface WorldSnapshot {
  version: number;
  schemaRevision?: number;
  worldName: string;
  /** (saved) Visual climate/biome palette. Default 'temperate'. */
  climate?: WorldClimate;
  /** (saved) Map preset used to generate this world. */
  mapPreset?: MapPreset;
  year: number;
  month: number;
  totalTicks: number;
  /** Calendar pacing (sim/calendar.ts). All five are missing on older saves; see restoreFromSnapshot. */
  yearLengthTicks?: number;
  calendarTick?: number;
  paceYear?: number;
  paceMonth?: number;
  /** Ticks into the current pace month. Missing on saves from before the 96-tick pace year: they resume at its start. */
  paceMonthTick?: number;
  /** WorldState.worldSeed, for the visual snowy/mild winter pick. Missing on older saves. */
  worldSeed?: number;
  faith: number;
  maxFaith: number;
  infiniteMana: boolean;
  dayTime: number;
  autoCycleDay: boolean;
  chosenCivId: number;
  activeZoneDensity?: ZoneDensity;
  activeRoadStyle?: RoadStyle;
  activeMusterRole?: MusterRoleChoice;
  autoZoneGridRoads?: boolean;
  roadAutoZone?: RoadAutoZoneChoice;
  tiles: Tile[][];
  civs: Civilization[];
  units: UnitAgent[];
  weather: WeatherCell[];
  tradeRoutes?: TradeRoute[];
  districts?: CityDistrict[];
  transitLines?: TransitLine[];
  /** (saved) Aerial gondola, cable car, and mountain funicular lines. */
  aerialLines?: AerialTransitLine[];
  activeDistrictId?: number | null;
  relics?: WarRelicState[];
  invasions?: InvasionEvent[];
  victory?: VictoryRecord | null;
  borderConnections?: BorderEdgeConnection[];
  activeDilemma?: CivicDilemma | null;
  pendingDilemmas?: CivicDilemma[];
  resolvedDilemmaIds?: string[];
  /** (saved) Cooldown ticks before the next neighborhood petition may arise. */
  petitionCooldown?: number;
  rivalNews?: import('./sim/rivalNews.ts').RivalNewsState;
  /**
   * Spectacles a player paid for (parade, regatta, harbor fireworks, drone show) still under way when the save was made
   * (saved). City events themselves are not saved, so each of these is refunded when the save loads. Absent = none.
   */
  spectacleRefunds?: SpectacleRefund[];
  /** Set (1) by saves made with service capacity; absent = an older save, which phases the rules in on load. */
  serviceCapacityRules?: 1;
  serviceCapacityPhaseInStartTick?: number;
  deityAspect?: DeityAspectId | null;
  festivalTimer?: number;
  festivalCooldown?: number;
  activeBridgeKind?: BridgeKind;
  autoApproveTunnels?: boolean;
  pendingPetition?: AdvisorPetition | null;
  pendingPeaceOffer?: PeaceOffer | null;
  activeScenario?: ActiveScenarioState | null;
  activeRegionalBid?: ActiveRegionalBid | null;
  /** (saved) Active multi-stage telegraphed disaster, if any. */
  activeDisaster?: TelegraphedDisaster | null;
  /** (saved) Tick when the last telegraphed disaster ended. */
  lastDisasterEndTick?: number;
  /** (saved) Destroyed structures/roads awaiting optional one-click Master Plan rebuild. */
  disasterLosses?: DisasterLossRecord[];
  /** (saved) Temporary emergency shelters and field hospitals deployed post-disaster. */
  reliefDeployments?: TemporaryReliefDeployment[];
  /** (saved) Active non-done parades persisted across save/load so route surge loads stay consistent. */
  savedParades?: CityEvent[];
  /** (saved) Active shared or contested regional megaproject, if any. */
  activeRegionalMegaproject?: RegionalMegaproject | null;
  /** (saved) Completed regional megaproject records. */
  completedRegionalMegaprojects?: CompletedMegaprojectRecord[];
  /** (saved) Unpaid ghost master-plan blueprint items and sketch mode flag. */
  draftPlan?: DraftPlan;
  warfarePacingMode?: WarfarePacingMode;
  worldTension?: WorldTensionReport;
  pendingScoutAlert?: ScoutWarningAlert | null;
  lastScoutResolvedTick?: number;
  lastInvasionEndTick?: number;
  crisisSettings?: CrisisSettings;
  macroCycle?: MacroCycleState;
  commuteStatsByCiv?: Record<number, CommuteStats>;
  history: HistorySample[];
  /** City Chronicle trend data (one row per pace year). Optional: saves from before it existed load without it. */
  yearLedger?: YearRecord[];
  yearEvents?: YearEvent[];
  /** (saved) Compact annual map timelapse frames (capped at 60). */
  timelapseFrames?: TimelapseFrame[];
  /** (saved) Global sea level rise in cm (0..150, sim/seaLevel.ts). */
  seaLevelCm?: number;
  /**
   * (saved) Marks a save written since the sea was slowed. Undefined means an older save, whose sea level is capped
   * once on load (restoredSeaLevelCm, sim/seaLevel.ts).
   */
  climatePace?: 2;
  /** (saved) Active multi-stage World's Fair or City Games civic spectacle, if any. */
  activeCivicSpectacle?: ActiveCivicSpectacle | null;
  /** (saved) Completed World's Fair & City Games archive records. */
  completedCivicSpectacles?: CompletedCivicSpectacleRecord[];
  /** (saved) Ring-buffered multi-decade city history & policy impact markers (sim/history.ts). */
  cityHistory?: import('./sim/history.ts').CityHistoryLog;
  /** (saved) Multi-stage sandbox City Arcs / World Event Bids state (sim/arcs/cityArcs.ts). */
  cityArcs?: import('./sim/arcs/index.ts').CityArcsStore;
}

export interface UndergroundClearMask {
  subway?: boolean;
  water?: boolean;
  tunnels?: boolean;
}

export interface ToolApplyOptions {
  /** When set on `smite_clear`, only deletes matching underground layers and never touches surface structures/roads/zones. */
  undergroundOnly?: UndergroundClearMask;
  /** True when `coords` came from a multi-tile pointer drag rather than a single-click stamp. */
  isDrag?: boolean;
  /** When true on `previewToolDetails`, evaluates placement & cost even when treasury cannot afford it yet. */
  ignoreAffordability?: boolean;
}

export interface WorldContext {
  worldName: string;
  /** (saved) Visual climate/biome palette. Default 'temperate'. */
  climate?: WorldClimate;
  /** (saved) Map preset used to generate this world. */
  mapPreset?: MapPreset;
  /**
   * Season-cycle count: one per `yearLengthTicks` ticks, ~1 h at 1× by default (sim/calendar.ts). **Not the date
   * players see** (that is `paceYear`). Read it only for seasonal plumbing (the snowy-winter pick). A rule written in
   * elapsed years ("after 5 years", "a 2-year cooldown", building age) must read `paceYear`. Tests run on a 12-tick
   * cycle and a 12-tick pace year, where the two clocks are equal, so they cannot catch that mistake;
   * `src/__tests__/calendarClockGuard.test.ts` fails on any new `ctx.year` / `.month` read under src/sim instead.
   */
  year: number;
  /** Season-cycle month 1..12 (slow, like `year`): seasons only. Elapsed-time rules use the pace clock. */
  month: number;
  totalTicks: number;
  season: Season;
  /**
   * Pace (gameplay) year: advances every `paceYearTicks` macro ticks (96 in production, 12 in scenarios and tests).
   * **This is the year players see** (HUD, charts, chronicle, news, via `formatGameDate`) and the clock for every rule
   * written in years (raid gates, deal cooldowns, scenario deadlines, building age). Real-time cadences (growth,
   * construction, history samples, AI loops) count ticks instead. To describe a span in words use
   * `describeCalendarSpan(ticks, paceYearTicks)` / `formatTicksAsRealTime`.
   */
  paceYear: number;
  /** Pace month 1..12 (`paceYearTicks / 12` ticks each). */
  paceMonth: number;
  /** Ticks into the current pace month, 0..paceYearTicks/12-1 (always 0 on a 12-tick pace year). */
  paceMonthTick: number;
  /** Ticks per pace year (CALENDAR_DEFAULTS.paceYearTicks, or SCENARIO_PACE_YEAR_TICKS in a scenario). */
  paceYearTicks: number;
  /** Macro ticks per season cycle (player setting; 12 = classic). */
  yearLengthTicks: number;
  /** Tick offset within the visible calendar year, 0..yearLengthTicks-1. */
  calendarTick: number;
  faith: number;
  maxFaith: number;
  infiniteMana: boolean;
  dayTime: number;
  autoCycleDay: boolean;
  chosenCivId: number;
  activeZoneDensity: ZoneDensity;
  activeRoadStyle: RoadStyle;
  activeMusterRole: MusterRoleChoice;
  activeBridgeKind?: BridgeKind;
  autoApproveTunnels?: boolean;
  /**
   * Tiles the player just demolished (key y * MAP_SIZE + x, value = last `totalTicks` the stamp holds). City-AI road
   * connectors skip these so auto-build does not re-lay a road or bridge the player removed. Transient, never saved.
   */
  playerClearedUntil?: Map<number, number>;
  tiles: Tile[][];
  civs: Civilization[];
  units: UnitAgent[];
  /**
   * Units the sim has already removed because a shot killed them, kept only so the renderers can draw them until that
   * shot touches down (`stillDying` in sim/war/hitHold.ts). The sim never reads this list back: a casualty is out of
   * `units` at once, so nothing targets it, it counts for no population and it pays out its rewards when it dies.
   * Transient, never saved.
   */
  dyingUnits?: UnitAgent[];
  weather: WeatherCell[];
  effects: VisualEffect[];
  /** Fires and crimes in progress (sim/incidents.ts). Transient: fires are re-adopted from `tile.onFire` on load. */
  incidents?: CityIncident[];
  /** War events gathered this tick for the news ticker (sim/war/warNews.ts). Transient, not saved. */
  pendingWarNews?: WarNewsEvents;
  /** Games, concerts and parades in progress or announced (sim/events.ts). Transient, not saved. */
  events?: CityEvent[];
  miracleHighlights?: MiracleHighlight[];
  chronicle: ChronicleEntry[];
  tradeRoutes: TradeRoute[];
  districts: CityDistrict[];
  transitLines: TransitLine[];
  /** (saved) Aerial gondola, cable car, and mountain funicular lines. */
  aerialLines?: AerialTransitLine[];
  /** Bumped when aerial lines are added or pruned. */
  aerialLinesVersion?: number;
  /** Bumped when transit lines are created, edited, recoloured, re-routed or deleted (see WorldState). */
  transitLinesVersion?: number;
  activeDistrictId: number | null;
  relics: WarRelicState[];
  invasions: InvasionEvent[];
  victory: VictoryRecord | null;
  borderConnections?: BorderEdgeConnection[];
  activeDilemma?: CivicDilemma | null;
  pendingDilemmas?: CivicDilemma[];
  resolvedDilemmaIds?: string[];
  /** (saved) Cooldown ticks before the next neighborhood petition may arise. */
  petitionCooldown?: number;
  pendingPetition?: AdvisorPetition | null;
  pendingPeaceOffer?: PeaceOffer | null;
  activeScenario?: ActiveScenarioState | null;
  activeRegionalBid?: ActiveRegionalBid | null;
  /** (saved) Active multi-stage telegraphed disaster, if any. */
  activeDisaster?: TelegraphedDisaster | null;
  /** (saved) Tick when the last telegraphed disaster ended. */
  lastDisasterEndTick?: number;
  /** (saved) Destroyed structures/roads awaiting optional one-click Master Plan rebuild. */
  disasterLosses?: DisasterLossRecord[];
  /** (saved) Temporary emergency shelters and field hospitals deployed post-disaster. */
  reliefDeployments?: TemporaryReliefDeployment[];
  /** (saved) Active shared or contested regional megaproject, if any. */
  activeRegionalMegaproject?: RegionalMegaproject | null;
  /** (saved) Completed regional megaproject records. */
  completedRegionalMegaprojects?: CompletedMegaprojectRecord[];
  /** (saved) Unpaid ghost master-plan blueprint items and sketch mode flag. */
  draftPlan?: DraftPlan;
  warfarePacingMode?: WarfarePacingMode;
  worldTension?: WorldTensionReport;
  pendingScoutAlert?: ScoutWarningAlert | null;
  lastScoutResolvedTick?: number;
  lastInvasionEndTick?: number;
  crisisSettings?: CrisisSettings;
  macroCycle?: MacroCycleState;
  newsFeed?: NewsHeadline[];
  cityHistory?: import('./sim/history.ts').CityHistoryLog;
  cityArcs?: import('./sim/arcs/index.ts').CityArcsStore;
  odFlowIndex?: Map<string, SimulatedOdFlow[]>;
  /**
   * Phase 2 ("one traffic truth"): peak-hour vehicles per tile (index y * MAP_SIZE + x) that the traffic solver
   * assigned on its last run to the ground road (streets, surface expressways, the street under a deck). The
   * traffic-load pass turns it into trafficLoad (volume over roadSpec capacity). Not saved; absent until the solver has
   * run once.
   */
  roadVolumeVeh?: Float32Array;
  /** Same, for traffic on elevated motorway decks, ramps and interchange cells (kept out of roadVolumeVeh). */
  roadVolumeVehDeck?: Float32Array;
  /**
   * Peak-hour vehicles per tile for the current phase, split by trip purpose (index = TRIP_PURPOSES order, ground road
   * and motorway decks together). Sums to roadVolumeVeh + roadVolumeVehDeck. Drives the traffic overlay's purpose lens
   * and the traffic diagnosis. Not saved; absent until the solver has run once.
   */
  roadVolumeByPurpose?: Float32Array[];
  /**
   * Volume over capacity (0..3, event surge included) per tile index from the solver's last pass, -1 where the solver
   * judged no road. The traffic diagnosis reads it instead of recomputing every road's capacity. Not saved.
   */
  roadVcRatio?: Float32Array;
  commuteStatsByCiv?: Map<number, CommuteStats>;
  history: HistorySample[];
  yearLedger?: YearRecord[];
  yearEvents?: YearEvent[];
  /** (saved) Compact annual map timelapse frames (sim/timelapse.ts). */
  timelapseFrames?: TimelapseFrame[];
  /** (saved) Global sea level rise in cm (0..150, sim/seaLevel.ts). */
  seaLevelCm?: number;
  /** (saved) Active multi-stage World's Fair or City Games civic spectacle, if any. */
  activeCivicSpectacle?: ActiveCivicSpectacle | null;
  /** (saved) Completed World's Fair & City Games archive records. */
  completedCivicSpectacles?: CompletedCivicSpectacleRecord[];
  /** Derived coastal sea-level telemetry (not saved; rebuilt per tick). */
  seaLevelReport?: SeaLevelReport;
  /** Derived City Pulse social feed cache (not saved). */
  citizenFeed?: CitizenPost[];
  /** True while some tile carries an `ordLook` mark, so a later pass knows to clear them (sim/ordinanceLooks.ts). Not saved. */
  ordLookStamped?: boolean;
  /** Notes a dated happening for the Chronicle's trend charts (a marker at the current pace year). */
  noteYearEvent?(kind: YearEvent['kind'], text: string): void;
  nextId(): number;
  rng(): number;
  getCiv(id: number | null): Civilization | undefined;
  addChronicle(
    text: string,
    severity: 'info' | 'good' | 'warn' | 'urgent',
    focusTile?: Coord
  ): void;
  /** Like `addChronicle`, written `delaySec` seconds from now (a result the player should read when the shot lands). */
  addChronicleLater?(
    delaySec: number,
    text: string,
    severity: 'info' | 'good' | 'warn' | 'urgent',
    focusTile?: Coord
  ): void;
  addFaith(amount: number): void;
  /**
   * Runs `run` `delaySec` seconds from now (a result the sim should apply when the shot that earned it lands). Results
   * arrive in the order they were queued; `independent` ones (a shooter's XP) do not wait for, and do not hold back, the
   * others: they arrive the step their own shot lands.
   */
  runLater?(delaySec: number, run: () => void, opts?: { independent?: boolean }): void;
  /** Like `addFaith`, paid `delaySec` seconds from now (a capture's reward arrives when the shell lands). */
  addFaithLater?(delaySec: number, amount: number): void;
  spendFaith(amount: number): boolean;
  spawnEffect(effect: Omit<VisualEffect, 'id'>): void;
  spawnUnit(unit: Omit<UnitAgent, 'id'>): UnitAgent;
  destroyStructureAt(x: number, y: number, leaveRuins?: boolean): void;
  /** `topology: false` skips el-rail ramp gate bump; `kind: 'progress'` only updates buildProgress without invalidating structure census. */
  markTileDirty?(x: number, y: number, topology?: boolean, kind?: 'road' | 'rail' | 'full' | 'progress'): void;
  recalculatePopAndCap(): void;
  /** Population only (agents and residents); valid when no tile changed since the last recalculatePopAndCap. */
  recalculatePopulation?(): void;
  previewToolDetails?(tool: ToolId, coords: Coord[]): ToolPreviewDetails;
  resolveCivicDilemma?(dilemmaId: string, choiceId: string): boolean | void;
  selectDeityAspect?(aspect: DeityAspectId): boolean | void;
  triggerStreetFestival?(): boolean | void;
  slotArtifact?(civId: number, artifactId: string, x: number, y: number): boolean;
  unslotArtifact?(civId: number, artifactId: string): boolean;
  autoCurateArtifacts?(civId: number): number;
}

export interface RelocateCost {
  wood: number;
  stone: number;
  gold: number;
}

export interface RelocateSourceInfo {
  ok: boolean;
  origin: Coord;
  w: number;
  h: number;
  structure: StructureType;
  rot: 0 | 1 | 2 | 3;
  cost: RelocateCost;
  label: string;
  reason?: string;
}

export interface RelocateTargetPreview {
  ok: boolean;
  origin: Coord;
  w: number;
  h: number;
  rot: 0 | 1 | 2 | 3;
  cells: Array<{ x: number; y: number; ok: boolean }>;
  cost: RelocateCost;
  reason?: string;
}

export interface RelocateOutcome {
  ok: boolean;
  reason?: string;
  newOrigin?: Coord;
  cost?: RelocateCost;
}
