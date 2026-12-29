import { isValidDesignSeed } from '../designSeed.ts';
import {
  PARK_CAP_STYLE_DEFS,
  PARK_STYLE_DEFS,
  PLAZA_STYLE_DEFS,
  STRUCTURE_DEFS,
} from '../constants.ts';
import { normalizeCustomCoasterDesign } from '../../render3d/buildings/ridePaths.ts';
import { CASINO_THEMES } from '../nightlife.ts';
import type {
  BridgeKind,
  CanalStyle,
  CardinalDir8,
  CasinoTheme,
  Coord,
  CurveTileGeom,
  CustomCoasterDesign,
  ElevationLevel,
  EraId,
  ParkCapStyle,
  ParkStyle,
  PlazaStyle,
  ResourceNode,
  RoadStyle,
  StructureType,
  TerrainType,
  Tile,
  UtilityShortage,
  WorldSnapshot,
  ZoneCategory,
} from '../../types.ts';
import { LEGACY_MAX_MAP_SIZE } from '../../types.ts';

export function cloneCurveTileGeom(g: CurveTileGeom): CurveTileGeom {
  const num = (v: unknown, fb: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fb);
  const pair = (p: unknown, fx: number, fz: number): [number, number] =>
    Array.isArray(p) && p.length >= 2 ? [num(p[0], fx), num(p[1], fz)] : [fx, fz];
  return {
    inPt: pair(g.inPt, 0, 0.5),
    ctrlPt: pair(g.ctrlPt, 0.5, 0.5),
    outPt: pair(g.outPt, 1, 0.5),
    tIn: pair(g.tIn, 1, 0),
    tOut: pair(g.tOut, 1, 0),
    tangent: pair(g.tangent, 1, 0),
    curvature: num(g.curvature, 0),
    t0: num(g.t0, 0),
    t1: num(g.t1, 1),
    ...(g.s0 !== undefined ? { s0: num(g.s0, 0) } : {}),
    ...(g.seq !== undefined ? { seq: Math.round(num(g.seq, 0)) } : {}),
  };
}

const PACKED_TERRAINS: readonly TerrainType[] = [
  'deep_water',
  'water',
  'sand',
  'grass',
  'fertile',
  'forest',
  'hill',
  'mountain',
  'lava',
  'scorched',
];

const PACKED_RESOURCES: readonly ResourceNode[] = [
  'none',
  'berries',
  'timber',
  'stone',
  'gold_ore',
  'coal',
  'oil', // [feat-resource-deposits-oil] (appended; never reorder)
  'fish', // [feat-resource-deposits-fish-game] (appended; never reorder)
];

/** Bytes per tile in the compact save (`packedTiles`). */
export const PACKED_TILE_BYTES = 11;
/** Byte of a packed tile that holds the look variant (low nibble) and the deposit slot of `PACKED_RESOURCES` (high nibble). */
export const PACKED_RESOURCE_BYTE = 4;
/** Shift that brings the deposit slot down from the high nibble of `PACKED_RESOURCE_BYTE`. */
export const PACKED_RESOURCE_SHIFT = 4;
/**
 * Maximum number of inline `PACKED_STRUCTURES` entries encoded in the 11-byte tile buffer.
 * Indices `0..254` stay in `b6` (`sHi === 0`, byte-identical to legacy saves); indices `255..4093` shift by +1
 * across 4 spare high bits (`b7` bit 7, `b8` bits 6..7, `b10` bit 7). Wire code `255` is reserved for overflow / legacy `'none'`.
 */
export const PACKED_STRUCTURE_MAX_INLINE = 4094;

export function encodePackedStructureWire(sIdx: number | undefined): number {
  if (sIdx === undefined || !Number.isInteger(sIdx) || sIdx < 0 || sIdx >= PACKED_STRUCTURE_MAX_INLINE) {
    return 255;
  }
  return sIdx < 255 ? sIdx : sIdx + 1;
}

export function decodePackedStructureIdx(b6: number, b7: number, b8: number, b10: number): number | null {
  const hi = ((b7 >> 7) & 1) | (((b8 >> 6) & 0x03) << 1) | (((b10 >> 7) & 1) << 3);
  const wire = b6 | (hi << 8);
  if (wire === 255) return null;
  return wire < 255 ? wire : wire - 1;
}

const PACKED_ZONES: readonly ZoneCategory[] = [
  'none',
  'residential',
  'commercial',
  'industrial',
];

const PACKED_ROAD_STYLES: readonly RoadStyle[] = [
  'street',
  'dirt',
  'cobble',
  'one_way',
  'tree_avenue',
  'bike_green',
  'bus_tram',
  'avenue_4lane',
  'highway',
  'highway_elevated',
];

const PACKED_MISSING_UTILS: readonly UtilityShortage[] = [
  'none',
  'road',
  'water',
  'power',
  'job',
];

const PACKED_STRUCTURES: readonly StructureType[] = [
  'none',
  'road',
  'bridge',
  'town_hall',
  'house',
  'townhouse',
  'villa',
  'apartment',
  'farm',
  'lumber_camp',
  'mine',
  'workshop',
  'warehouse',
  'factory',
  'shrine',
  'market',
  'tavern',
  'bank',
  'emporium',
  'dock',
  'barracks',
  'watchtower',
  'citadel',
  'sea_fort',
  'wonder',
  'ruins',
  'wall',
  'gate',
  'aqueduct',
  'granary',
  'hospital',
  'academy',
  'forge',
  'amphitheater',
  'mage_tower',
  'airdock',
  'park',
  'power_plant',
  'transit_depot',
  'metro_station',
  'fire_station',
  'police_station',
  'recycling_center',
  'school',
  'university',
  'office_tower',
  'quay',
  'pedestrian_street',
  'stadium',
  'opera_house',
  'botanical_dome',
  'rail_track',
  'rail_bridge',
  'train_station',
  'mayors_manor',
  'grand_central',
  'stock_exchange',
  'spaceport',
  'ferry_terminal',
  'cargo_seaport',
  'canal',
  'drawbridge',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
  'parking_garage',
  'freight_depot',
  'transit_portal',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
  'substation',
  // Appended (never reorder: indices are the packed save format)
  'courthouse',
  'post_office',
  'museum',
  'lighthouse',
  'cathedral',
  'observation_tower',
  'service_plaza', // Utilities overhaul (appended; never reorder)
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
  'library',
  'campus_dorm',
  'science_hall',
  'campus_quad',
  'campus_field',
  // Nightlife districts (appended; never reorder)
  'jazz_club',
  'izakaya_alley',
  'rooftop_bar',
  'karaoke_tower',
  'nightclub',
  'cabaret_theater',
  'night_market',
  'neon_casino',
  'pool_hall',
  'card_room',
  // Venue buildings (appended; never reorder)
  'arena',
  'art_museum',
  'natural_history_museum',
  // College campus expansion (appended; never reorder)
  'student_union',
  'lecture_hall',
  'campus_chapel',
  // Diverse businesses (appended; never reorder)
  'bistro',
  'grocer',
  'taproom',
  'cocktail_bar',
  'boutique_arcade',
  'department_store',
  'food_plant',
  'brewery',
  'furniture_mill',
  'textile_plant',
  'electronics_plant',
  // Parks, resorts, zoo & modular theme park structures (appended; never reorder)
  'campsite',
  'beach_resort',
  'zoo',
  'theme_park_gate',
  'roller_coaster',
  'ferris_wheel',
  'water_park',
  'theme_plaza',
  // Commercial & industrial park companies, factories & fulfillment hubs (appended; never reorder)
  'business_park',
  'showroom',
  'data_center',
  'logistics_hub',
  'pharma_lab',
  'auto_plant',
  // Tourism transport, gateways & hospitality (appended; never reorder)
  'regional_airport',
  'international_airport',
  'cruise_terminal',
  'tour_bus_depot',
  'grand_hotel',
  // [feat-aviation] modular airport pieces (appended; never reorder)
  'airfield',
  'control_tower',
  'air_terminal',
  'hangar',
  'jet_bridge',
  // [/feat-aviation]
  // [feat-city-gameplay-infra] (appended; never reorder)
  'canal_footbridge',
  'water_taxi_stop',
  'seawall',
  'flood_dam',
  'cargo_quay',
  'gantry_crane',
  'rail_transfer_yard',
  'container_yard',
  'cruise_pier',
  'steel_mill',
  'semiconductor_fab',
  'gondola_station',
  'funicular_station',
  'grand_central_hall',
  'bike_share_dock',
  // [clean-tech-megaprojects] (appended; never reorder)
  'offshore_wind',
  'heliostat_tower',
  'battery_park',
  'eco_arcology',
  'loft_apartments',
  'gallery_loft',
  'craft_market',
  // [feat-living-waterfronts] (appended; never reorder)
  'reserve_lodge',
  'nature_boardwalk',
  'wildlife_enclosure',
  'coastal_aquarium',
  'shore_boardwalk',
  'arcade_pier',
  'marina_berth',
  'yacht_club',
  // [feat-war-economy] (appended; never reorder)
  'war_memorial',
  // [feat-resource-deposits] (appended; never reorder)
  'coal_mine',
  // [feat-resource-deposits-oil] (appended; never reorder)
  'oil_derrick',
  'refinery',
  // [feat-resource-deposits-fish-game] (appended; never reorder)
  'hunting_lodge',
  // [feat-city-sim-wave1] (appended; never reorder)
  'cemetery',
  'crematorium',
  'homeless_shelter',
  // [feat-city-sim-wave2] (appended; never reorder)
  'mayors_statue',
  // [feat-high-school-education] (appended; never reorder)
  'high_school',
  // [feat-endgame-and-building-packs] (appended; never reorder)
  'neighborhood_clinic',
  'medical_research_center',
  'emergency_ops_center',
  'fire_aviation_base',
  'police_hq',
  'ski_resort',
  'thermal_spa',
  'hilltop_observatory',
  'broadcast_tower',
  'embassy',
  'convention_center',
  'vineyard',
  'orchard',
  'fishery_cannery',
  'vertical_farm',
  'desalination_plant',
  'tidal_surge_barrier',
  'fusion_reactor',
  'cinema',
  'aquatics_center',
  'public_bathhouse',
  'botanical_conservatory',
  // [feat-pride] (appended; never reorder)
  'gay_bar',
  'naturist_camp',
  // [feat-treasury-sinks] (appended; never reorder)
  'sovereign_monument',
  // [feat-phase3-buildings] (appended; never reorder)
  'fishing_wharf',
  'cannery',
  'commemorative_plaza',
  // [feat-hydro-dam] (appended; never reorder)
  'hydro_dam',
  // [feat-mixed-use-zoning] (appended; never reorder)
  'shophouse',
  'mixed_block',
  'mixed_tower',
  // [feat-service-extensions] (appended; never reorder)
  'hospital_ambulance_bay',
  'hospital_research_wing',
  'hospital_helipad',
  'school_sports_field',
  'school_library_annex',
  'fire_extra_bay',
  'fire_hazmat_unit',
  'landfill_sorting_plant',
  // [feat-transit-hubs] (appended; never reorder)
  'transit_hub',
  'ferry_transit_hub',
  // [feat-modular-industry] (appended; never reorder)
  'sawmill',
  'paper_mill',
  'ore_extractor',
  'grand_bakery',
  'printing_press_works',
  'mega_gigafactory',
  // [feat-telecom-corrections] (appended; never reorder)
  'cell_tower',
  'fiber_hub',
  'prison',
  'rehab_center',
  // [feat-disaster-prep] (appended; never reorder)
  'early_warning_radar',
  'tsunami_buoy',
  'emergency_shelter',
];

const PACKED_TERRAIN_IDX = new Map<string, number>(PACKED_TERRAINS.map((v, i) => [v, i]));
const PACKED_RESOURCE_IDX = new Map<string, number>(PACKED_RESOURCES.map((v, i) => [v, i]));
const PACKED_ZONE_IDX = new Map<string, number>(PACKED_ZONES.map((v, i) => [v, i]));
const PACKED_ROAD_STYLE_IDX = new Map<string, number>(PACKED_ROAD_STYLES.map((v, i) => [v, i]));
const PACKED_MISSING_UTIL_IDX = new Map<string, number>(PACKED_MISSING_UTILS.map((v, i) => [v, i]));
const PACKED_STRUCTURE_IDX = new Map<string, number>(PACKED_STRUCTURES.map((v, i) => [v, i]));

export function encodeBytesBase64(bytes: Uint8Array): string {
  const CHUNK_SIZE = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += CHUNK_SIZE) {
    const sub = bytes.subarray(i, Math.min(i + CHUNK_SIZE, bytes.length));
    parts.push(String.fromCharCode.apply(null, sub as unknown as number[]));
  }
  return btoa(parts.join(''));
}

export function decodeBase64Bytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export interface PackedSnapshotPayload extends Omit<WorldSnapshot, 'tiles'> {
  tileEncoding?: string;
  mapSize?: number;
  packedTiles?: string;
  tileExtras?: Array<[number, Record<string, unknown>]>;
  tiles?: Tile[][];
}

export function encodePackedTiles(tiles: Tile[][]): {
  mapSize: number;
  packedTiles: string;
  tileExtras: Array<[number, Record<string, unknown>]>;
} {
  const mapSize = tiles.length;
  const totalTiles = mapSize * mapSize;
  const bytes = new Uint8Array(totalTiles * PACKED_TILE_BYTES);
  const tileExtras: Array<[number, Record<string, unknown>]> = [];

  for (let y = 0; y < mapSize; y++) {
    const row = tiles[y];
    for (let x = 0; x < mapSize; x++) {
      const t = row[x];
      const tileIdx = y * mapSize + x;
      const base = tileIdx * PACKED_TILE_BYTES;
      let extra: Record<string, unknown> | null = null;
      const setExtra = (k: string, v: unknown) => {
        if (!extra) extra = {};
        extra[k] = v;
      };

      const tIdx = PACKED_TERRAIN_IDX.get(t.terrain);
      const elevValid = Number.isInteger(t.elevation) && t.elevation >= 0 && t.elevation <= 4;
      if (tIdx === undefined) setExtra('tn', t.terrain);
      if (!elevValid) setExtra('el', t.elevation);
      bytes[base] = ((tIdx ?? 0) & 0x0f) | (((elevValid ? t.elevation : 0) & 0x07) << 4);

      if (Number.isInteger(t.moisture) && t.moisture >= 0 && t.moisture <= 254) {
        bytes[base + 1] = t.moisture;
      } else {
        bytes[base + 1] = 255;
        setExtra('mo', t.moisture);
      }

      if (Number.isInteger(t.fertility) && t.fertility >= 0 && t.fertility <= 254) {
        bytes[base + 2] = t.fertility;
      } else {
        bytes[base + 2] = 255;
        setExtra('fe', t.fertility);
      }

      if (t.landValue === undefined) {
        bytes[base + 3] = 255;
      } else if (Number.isInteger(t.landValue) && t.landValue >= 0 && t.landValue <= 253) {
        bytes[base + 3] = t.landValue;
      } else {
        bytes[base + 3] = 254;
        setExtra('lv', t.landValue);
      }

      const varValid = Number.isInteger(t.variant) && t.variant >= 0 && t.variant <= 15;
      if (!varValid) setExtra('va', t.variant);
      const rIdx = PACKED_RESOURCE_IDX.get(t.resourceNode);
      if (rIdx === undefined) setExtra('rn', t.resourceNode);
      bytes[base + PACKED_RESOURCE_BYTE] =
        ((varValid ? t.variant : 0) & 0x0f) | (((rIdx ?? 15) & 0x0f) << PACKED_RESOURCE_SHIFT);

      if (t.ownerCivId === null) {
        bytes[base + 5] = 0;
      } else if (Number.isInteger(t.ownerCivId) && t.ownerCivId >= 1 && t.ownerCivId <= 254) {
        bytes[base + 5] = t.ownerCivId;
      } else {
        bytes[base + 5] = 255;
        setExtra('oc', t.ownerCivId);
      }

      const sIdx = PACKED_STRUCTURE_IDX.get(t.structure);
      const sWire = encodePackedStructureWire(sIdx);
      const sHi = (sWire >> 8) & 0x0f;
      bytes[base + 6] = sWire & 0xff;
      if (sWire === 255) {
        setExtra('su', t.structure);
      }

      const zIdx = PACKED_ZONE_IDX.get(t.zone);
      if (zIdx === undefined) setExtra('zo', t.zone);
      const zdValid = Number.isInteger(t.zoneDensity) && t.zoneDensity >= 1 && t.zoneDensity <= 3;
      if (!zdValid) setExtra('zd', t.zoneDensity);
      const seValid = Number.isInteger(t.structureEra) && t.structureEra >= 1 && t.structureEra <= 8;
      if (!seValid) setExtra('se', t.structureEra);
      bytes[base + 7] =
        ((zIdx ?? 0) & 0x03) |
        (((zdValid ? t.zoneDensity - 1 : 0) & 0x03) << 2) |
        (((seValid ? t.structureEra - 1 : 0) & 0x07) << 4) |
        ((sHi & 1) << 7);

      const lvlValid = Number.isInteger(t.level) && t.level >= 1 && t.level <= 4;
      if (!lvlValid) setExtra('lv2', t.level);
      let rsCode = 0;
      if (t.roadStyle !== undefined) {
        const rsIdx = PACKED_ROAD_STYLE_IDX.get(t.roadStyle);
        if (rsIdx !== undefined) {
          rsCode = rsIdx + 1;
        } else {
          rsCode = 15;
          setExtra('rsy', t.roadStyle);
        }
      }
      bytes[base + 8] =
        ((lvlValid ? t.level - 1 : 0) & 0x03) |
        ((rsCode & 0x0f) << 2) |
        (((sHi >> 1) & 0x03) << 6);

      const muUndef = t.missingUtility === undefined ? 1 : 0;
      let muCode = 0;
      if (t.missingUtility !== undefined) {
        const muIdx = PACKED_MISSING_UTIL_IDX.get(t.missingUtility);
        if (muIdx !== undefined) {
          muCode = muIdx;
        } else {
          muCode = 7;
          setExtra('mu', t.missingUtility);
        }
      }
      const bp100 = t.buildProgress === 100 ? 1 : 0;
      if (!bp100) setExtra('bp', t.buildProgress);
      const rcUndef = t.roadCondition === undefined ? 1 : 0;
      const rc100 = t.roadCondition === 100 ? 1 : 0;
      if (!rcUndef && !rc100) setExtra('rc', t.roadCondition);
      bytes[base + 10] =
        (muCode & 0x07) |
        (bp100 << 3) |
        (rcUndef << 4) |
        (rc100 << 5) |
        (muUndef << 6) |
        (((sHi >> 3) & 1) << 7);

      if (t.resourceAmount !== 0) setExtra('ra', t.resourceAmount);
      if (t.hp !== 0) setExtra('hp', t.hp);
      if (t.maxHp !== 0) setExtra('mh', t.maxHp);
      if (t.blessedTimer !== 0) setExtra('bt', t.blessedTimer);
      if (t.plagueTimer !== 0) setExtra('pt', t.plagueTimer);
      if (t.onFire !== 0) setExtra('of', t.onFire);
      if (t.lavaAge !== 0) setExtra('la', t.lavaAge);
      if (t.subwayTunnel) setExtra('st', 1);
      if (t.hasSubwayStation) setExtra('ss', 1);
      if (t.viaductHalt) setExtra('vh', 1);
      if (t.waterPipe) setExtra('wp', 1);
      if (t.hasRailCrossing) setExtra('rcx', 1);
      if (t.hasOverpass) setExtra('ov', 1);
      if (t.isTunnel) setExtra('it', 1);
      if (t.hasBusStop) setExtra('bs', 1);
      if (t.hasTourBusStop) setExtra('tbs', 1);
      if (t.transferHub) setExtra('th', 1);
      if (t.trafficLoad) setExtra('tl', t.trafficLoad);
      if (t.pollution) setExtra('pl', t.pollution);
      if (t.transitCoverage) setExtra('tc', t.transitCoverage);
      if (t.wasteLoad !== undefined) setExtra('wl', t.wasteLoad);
      if (t.landfillFill !== undefined) setExtra('lff', t.landfillFill);
      if (t.waterContam !== undefined) setExtra('wct', t.waterContam);
      if (t.falloutUntil !== undefined) setExtra('fou', t.falloutUntil);
      if (t.vacantSince !== undefined) setExtra('vs', t.vacantSince);
      if (t.skybridgeTo !== undefined) setExtra('sb', [t.skybridgeTo.x, t.skybridgeTo.y]);
      if (t.adaptedFrom !== undefined) setExtra('ar', t.adaptedFrom);
      if (t.crimeRisk !== undefined) setExtra('cr', t.crimeRisk);
      if (t.parkStyle !== undefined) setExtra('pks', t.parkStyle);
      if (t.plazaStyle !== undefined) setExtra('pls', t.plazaStyle);
      if (t.canalStyle !== undefined) setExtra('cst', t.canalStyle);
      if (t.casinoTheme !== undefined) setExtra('cas', t.casinoTheme);
      if (t.customCoaster !== undefined) setExtra('cc', t.customCoaster);
      if (t.educationAccess) setExtra('ea', t.educationAccess);
      if (t.districtId != null) setExtra('di', t.districtId);
      if (t.retailStock !== undefined) setExtra('rs', t.retailStock);
      if (t.historic) setExtra('hi', 1);
      if (t.designSeed !== undefined && t.designSeedSt !== undefined) {
        setExtra('dsd', t.designSeed);
        setExtra('dst', t.designSeedSt);
      }
      if (t.breached) setExtra('br', 1);
      if (t.blockaded) setExtra('bl', 1);
      if (t.stockout !== undefined) setExtra('so', t.stockout ? 1 : 0);
      if (t.multiTileOrigin) setExtra('mto', t.multiTileOrigin);
      if (t.multiTileSize) setExtra('mts', t.multiTileSize);
      if (t.buildingRot !== undefined) setExtra('brt', t.buildingRot);
      if (t.drawbridgeOpen) setExtra('do', 1);
      if (t.roadDir !== undefined) setExtra('rd', t.roadDir);
      if (t.diagEdges) setExtra('de', t.diagEdges);
      if (t.curveGeom !== undefined) setExtra('cg', t.curveGeom);
      if (t.railCurveGeom !== undefined) setExtra('rcg', t.railCurveGeom);
      if (t.subwayCurveGeom !== undefined) setExtra('scg', t.subwayCurveGeom);
      if (t.subwayDiagEdges) setExtra('sde', t.subwayDiagEdges);
      if (t.subwayLevel !== undefined && t.subwayLevel > 1) setExtra('slv', t.subwayLevel);
      if (t.subwayStationRot !== undefined) setExtra('ssr', t.subwayStationRot);
      if (t.bridgeKind !== undefined) setExtra('bk', t.bridgeKind);
      if (t.bridgeGroupId !== undefined) setExtra('bg', t.bridgeGroupId);
      if (t.elevatedDeck !== undefined) setExtra('ed', t.elevatedDeck);
      if (t.tunnelTube !== undefined) setExtra('tt', t.tunnelTube);
      if (t.manualStopKind !== undefined) setExtra('ms', t.manualStopKind);
      if (t.tollFee !== undefined) setExtra('tf', t.tollFee);
      if (t.tollRevenue !== undefined) setExtra('tr', t.tollRevenue);
      if (t.noiseLevel) setExtra('nl', t.noiseLevel);
      if (t.parkingOccupancyPct !== undefined) setExtra('po', t.parkingOccupancyPct);
      if (t.bottleneckDelaySec !== undefined) setExtra('bd', t.bottleneckDelaySec);
      if (t.dirFlow !== undefined) setExtra('df', t.dirFlow);
      if (t.hasWaterfall) setExtra('wf', 1);
      if (t.builtYear !== undefined) setExtra('by', t.builtYear);
      if (t.blightLevel) setExtra('blt', t.blightLevel);
      if (t.floodTimer) setExtra('flt', t.floodTimer);
      if (t.ruinArtifactSeed !== undefined) setExtra('ras', t.ruinArtifactSeed);
      if (t.excavated) setExtra('exv', 1);
      if (t.structure === 'ruins' && t.ruinKind === 'archaeological_park') {
        setExtra('rk', 2);
      } else if (t.structure === 'ruins' && t.ruinKind === 'collapsed') {
        setExtra('rk', 1);
      }
      if (t.underCanal) setExtra('uc', 1);
      if (t.breachedGate) setExtra('bg2', 1);
      if (t.eventSurgeLoad) setExtra('esl', t.eventSurgeLoad);
      if (t.sunkenHighway) setExtra('shw', 1);
      if (t.parkCapStyle !== undefined) setExtra('pcs', t.parkCapStyle);
      if (t.hasBikeLane) setExtra('bkl', 1);
      if (t.hasBusLane) setExtra('bln', 1);
      if (t.noStreetParking) setExtra('nsp', 1);
      if (t.parkingFee !== undefined) setExtra('pf', t.parkingFee);
      if (t.hasStreetTrees) setExtra('str', 1);
      if (t.hasWideSidewalks) setExtra('wsw', 1);
      if (t.hasSoundBarriers) setExtra('sbr', 1);
      if (t.heavyTrafficBan) setExtra('htb', 1);
      if (t.intersectionControl && t.intersectionControl !== 'auto') setExtra('ic', t.intersectionControl);
      if (t.cemeteryUsed !== undefined) setExtra('cu', t.cemeteryUsed);
      if (t.cemeteryTransferring) setExtra('ctr', 1);
      if (t.cemeteryConsecrated) setExtra('ccn', 1);
      if (t.hasEncampment) setExtra('hmp', 1);

      const hasExtra = extra !== null ? 1 : 0;
      if (hasExtra) {
        tileExtras.push([tileIdx, extra!]);
      }

      bytes[base + 9] =
        (t.watered ? 1 : 0) |
        (t.roadConnected ? 2 : 0) |
        (t.powered ? 4 : 0) |
        (t.fireCoverage ? 8 : 0) |
        (t.safetyCoverage ? 16 : 0) |
        (t.sanitationCoverage ? 32 : 0) |
        (t.roadWithin4 ? 64 : 0) |
        (hasExtra << 7);
    }
  }

  return {
    mapSize,
    packedTiles: encodeBytesBase64(bytes),
    tileExtras,
  };
}

export function decodePackedTiles(raw: PackedSnapshotPayload): Tile[][] {
  const mapSize = raw.mapSize;
  if (typeof mapSize !== 'number' || !Number.isInteger(mapSize) || mapSize < 32 || mapSize > LEGACY_MAX_MAP_SIZE) {
    throw new Error('Invalid IsoPantheon world snapshot');
  }
  const bytes = decodeBase64Bytes(raw.packedTiles ?? '');
  if (bytes.length !== mapSize * mapSize * PACKED_TILE_BYTES) {
    throw new Error('Invalid IsoPantheon packed tile buffer');
  }
  const extraMap = new Map<number, Record<string, unknown>>();
  if (Array.isArray(raw.tileExtras)) {
    for (const pair of raw.tileExtras) {
      if (Array.isArray(pair) && pair.length >= 2 && typeof pair[0] === 'number' && pair[1]) {
        extraMap.set(pair[0], pair[1]);
      }
    }
  }

  const tiles: Tile[][] = new Array(mapSize);
  for (let y = 0; y < mapSize; y++) {
    const row: Tile[] = new Array(mapSize);
    for (let x = 0; x < mapSize; x++) {
      const tileIdx = y * mapSize + x;
      const base = tileIdx * PACKED_TILE_BYTES;
      const b0 = bytes[base];
      const b1 = bytes[base + 1];
      const b2 = bytes[base + 2];
      const b3 = bytes[base + 3];
      const b4 = bytes[base + PACKED_RESOURCE_BYTE];
      const b5 = bytes[base + 5];
      const b6 = bytes[base + 6];
      const b7 = bytes[base + 7];
      const b8 = bytes[base + 8];
      const b9 = bytes[base + 9];
      const b10 = bytes[base + 10];
      const ex = (b9 & 128) !== 0 ? extraMap.get(tileIdx) : undefined;

      const rsCode = (b8 >> 2) & 0x0f;
      const muCode = b10 & 0x07;
      const muUndef = (b10 & 64) !== 0;
      const sIdx = decodePackedStructureIdx(b6, b7, b8, b10);

      const rawZone = ex?.zo;
      const decodedZone: ZoneCategory =
        rawZone === 'mixed' ||
        rawZone === 'residential' ||
        rawZone === 'commercial' ||
        rawZone === 'industrial' ||
        rawZone === 'none'
          ? rawZone
          : (PACKED_ZONES[b7 & 0x03] ?? 'none');
      const t: Tile = {
        x,
        y,
        terrain: (ex?.tn as TerrainType) ?? PACKED_TERRAINS[b0 & 0x0f] ?? 'grass',
        elevation: (ex?.el as ElevationLevel) ?? (((b0 >> 4) & 0x07) as ElevationLevel),
        moisture: b1 === 255 ? ((ex?.mo as number) ?? 0) : b1,
        fertility: b2 === 255 ? ((ex?.fe as number) ?? 0) : b2,
        resourceNode: (ex?.rn as ResourceNode) ?? PACKED_RESOURCES[(b4 >> PACKED_RESOURCE_SHIFT) & 0x0f] ?? 'none',
        // A stored stock that is present but unreadable (JSON turns a NaN into null) stays visible here, so the
        // restore can tell it from a stock of 0 (an absent key) when it cleans a fish shoal.
        resourceAmount: ex?.ra === undefined ? 0 : (ex.ra as number),
        ownerCivId: b5 === 0 ? null : b5 === 255 ? ((ex?.oc as number | null) ?? null) : b5,
        zone: decodedZone,
        zoneDensity: (ex?.zd as 1 | 2 | 3) ?? ((((b7 >> 2) & 0x03) + 1) as 1 | 2 | 3),
        structure: (ex?.su as StructureType) ?? (sIdx === null ? 'none' : (PACKED_STRUCTURES[sIdx] ?? 'none')),
        structureEra: (ex?.se as EraId) ?? ((((b7 >> 4) & 0x07) + 1) as EraId),
        level: (ex?.lv2 as 1 | 2 | 3 | 4) ?? (((b8 & 0x03) + 1) as 1 | 2 | 3 | 4),
        hp: (ex?.hp as number) ?? 0,
        maxHp: (ex?.mh as number) ?? 0,
        buildProgress: (b10 & 8) !== 0 ? 100 : ((ex?.bp as number) ?? 0),
        blessedTimer: (ex?.bt as number) ?? 0,
        plagueTimer: (ex?.pt as number) ?? 0,
        onFire: (ex?.of as number) ?? 0,
        lavaAge: (ex?.la as number) ?? 0,
        variant: ex && 'va' in ex ? (ex.va as number) : b4 & 0x0f,
        watered: (b9 & 1) !== 0,
        roadConnected: (b9 & 2) !== 0,
        powered: (b9 & 4) !== 0,
        fireCoverage: (b9 & 8) !== 0,
        safetyCoverage: (b9 & 16) !== 0,
        sanitationCoverage: (b9 & 32) !== 0,
        roadWithin4: (b9 & 64) !== 0,
      };

      if (b3 !== 255) {
        t.landValue = b3 === 254 ? (ex?.lv as number | undefined) : b3;
      }
      if (rsCode !== 0) {
        t.roadStyle = rsCode === 15 ? (ex?.rsy as RoadStyle | undefined) : PACKED_ROAD_STYLES[rsCode - 1];
      }
      if (!muUndef) {
        t.missingUtility = muCode === 7 ? (ex?.mu as UtilityShortage | undefined) : PACKED_MISSING_UTILS[muCode];
      }
      if ((b10 & 32) !== 0) {
        t.roadCondition = 100;
      } else if ((b10 & 16) === 0 && ex && 'rc' in ex) {
        t.roadCondition = ex.rc as number;
      }

      if (ex) {
        if (ex.st) t.subwayTunnel = true;
        if (ex.ss) t.hasSubwayStation = true;
        if (ex.vh) t.viaductHalt = true;
        if (ex.wp) t.waterPipe = true;
        if (ex.rcx) t.hasRailCrossing = true;
        if (ex.ov) t.hasOverpass = true;
        if (ex.it) t.isTunnel = true;
        if (ex.bs) t.hasBusStop = true;
        if (ex.tbs) t.hasTourBusStop = true;
        if (ex.th) t.transferHub = true;
        if (ex.tl !== undefined) t.trafficLoad = ex.tl as number;
        if (ex.pl !== undefined) t.pollution = ex.pl as number;
        if (ex.tc !== undefined) t.transitCoverage = ex.tc as number;
        if (ex.wl !== undefined) t.wasteLoad = ex.wl as number;
        if (ex.lff !== undefined) t.landfillFill = ex.lff as number;
        if (ex.wct !== undefined) t.waterContam = ex.wct as number;
        if (ex.fou !== undefined) t.falloutUntil = ex.fou as number;
        if (ex.vs !== undefined) t.vacantSince = ex.vs as number;
        if (Array.isArray(ex.sb) && typeof ex.sb[0] === 'number' && typeof ex.sb[1] === 'number') {
          t.skybridgeTo = { x: ex.sb[0], y: ex.sb[1] };
        }
        if (typeof ex.ar === 'string' && ex.ar in STRUCTURE_DEFS) t.adaptedFrom = ex.ar as StructureType;
        if (ex.cr !== undefined) t.crimeRisk = ex.cr as number;
        if (typeof ex.pks === 'string' && ex.pks in PARK_STYLE_DEFS) t.parkStyle = ex.pks as ParkStyle;
        if (typeof ex.pls === 'string' && ex.pls in PLAZA_STYLE_DEFS) t.plazaStyle = ex.pls as PlazaStyle;
        if (ex.cst === 'venetian' || ex.cst === 'dutch' || ex.cst === 'modern') t.canalStyle = ex.cst as CanalStyle;
        // the Mirage design was replaced by Resorts World (the Mirage closed in 2024): old saves keep their slot
        const savedCas = ex.cas === 'volcano' ? 'resorts_world' : ex.cas;
        if (typeof savedCas === 'string' && (CASINO_THEMES as readonly string[]).includes(savedCas)) {
          t.casinoTheme = savedCas as CasinoTheme;
        }
        if (ex.cc && typeof ex.cc === 'object') {
          t.customCoaster = normalizeCustomCoasterDesign(ex.cc as Partial<CustomCoasterDesign>);
        }
        if (ex.ea !== undefined) t.educationAccess = ex.ea as number;
        if (ex.di !== undefined) t.districtId = ex.di as number;
        if (ex.rs !== undefined) t.retailStock = ex.rs as number;
        if (ex.hi) t.historic = true;
        if (isValidDesignSeed(ex.dsd) && typeof ex.dst === 'string' && ex.dst in STRUCTURE_DEFS) {
          t.designSeed = ex.dsd;
          t.designSeedSt = ex.dst as StructureType;
        }
        if (ex.br) t.breached = true;
        if (ex.bl) t.blockaded = true;
        if (ex.so !== undefined) t.stockout = Boolean(ex.so);
        if (ex.mto) t.multiTileOrigin = ex.mto as Coord;
        if (ex.mts) t.multiTileSize = ex.mts as { w: number; h: number };
        if (ex.brt === 0 || ex.brt === 1 || ex.brt === 2 || ex.brt === 3) t.buildingRot = ex.brt;
        if (ex.do) t.drawbridgeOpen = true;
        if (ex.rd !== undefined) t.roadDir = ex.rd as CardinalDir8;
        if (ex.de !== undefined) t.diagEdges = ex.de as number;
        if (ex.cg && typeof ex.cg === 'object') t.curveGeom = cloneCurveTileGeom(ex.cg as CurveTileGeom);
        if (ex.rcg && typeof ex.rcg === 'object') t.railCurveGeom = cloneCurveTileGeom(ex.rcg as CurveTileGeom);
        if (ex.scg && typeof ex.scg === 'object') t.subwayCurveGeom = cloneCurveTileGeom(ex.scg as CurveTileGeom);
        if (ex.sde !== undefined) t.subwayDiagEdges = ex.sde as number;
        if (ex.slv === 1 || ex.slv === 2 || ex.slv === 3 || ex.slv === 4) t.subwayLevel = ex.slv;
        if (ex.ssr === 0 || ex.ssr === 1 || ex.ssr === 2 || ex.ssr === 3) t.subwayStationRot = ex.ssr;
        if (ex.bk !== undefined) t.bridgeKind = ex.bk as BridgeKind;
        if (ex.bg !== undefined) t.bridgeGroupId = ex.bg as number;
        if (ex.ed !== undefined) t.elevatedDeck = ex.ed as Tile['elevatedDeck'];
        if (ex.tt !== undefined) t.tunnelTube = ex.tt as Tile['tunnelTube'];
        if (ex.ms !== undefined) t.manualStopKind = ex.ms as 'bus' | 'tram' | 'tour_bus';
        if (ex.tf !== undefined) t.tollFee = ex.tf as 1 | 2 | 4;
        if (ex.tr !== undefined) t.tollRevenue = ex.tr as number;
        if (ex.nl !== undefined) t.noiseLevel = ex.nl as number;
        if (ex.po !== undefined) t.parkingOccupancyPct = ex.po as number;
        if (ex.bd !== undefined) t.bottleneckDelaySec = ex.bd as number;
        if (ex.df !== undefined) t.dirFlow = ex.df as [number, number, number, number];
        if (ex.wf) t.hasWaterfall = true;
        if (ex.by !== undefined) t.builtYear = ex.by as number;
        if (ex.blt !== undefined) t.blightLevel = ex.blt as number;
        if (ex.flt !== undefined) t.floodTimer = ex.flt as number;
        if (ex.ras !== undefined) t.ruinArtifactSeed = ex.ras as number;
        if (ex.exv) t.excavated = true;
        if (ex.rk === 2) {
          t.ruinKind = 'archaeological_park';
        } else if (ex.rk) {
          t.ruinKind = 'collapsed';
        }
        if (ex.uc) t.underCanal = true;
        if (ex.bg2) t.breachedGate = true;
        if (ex.esl !== undefined) t.eventSurgeLoad = ex.esl as number;
        if (ex.shw) t.sunkenHighway = true;
        if (typeof ex.pcs === 'string' && ex.pcs in PARK_CAP_STYLE_DEFS) t.parkCapStyle = ex.pcs as ParkCapStyle;
        if (ex.bkl) t.hasBikeLane = true;
        if (ex.bln) t.hasBusLane = true;
        if (ex.nsp) t.noStreetParking = true;
        if (ex.pf === 0 || ex.pf === 1 || ex.pf === 2 || ex.pf === 4) t.parkingFee = ex.pf;
        if (ex.str) t.hasStreetTrees = true;
        if (ex.wsw) t.hasWideSidewalks = true;
        if (ex.sbr) t.hasSoundBarriers = true;
        if (ex.htb) t.heavyTrafficBan = true;
        if (
          ex.ic === 'transit_priority' ||
          ex.ic === 'ns_priority' ||
          ex.ic === 'ew_priority' ||
          ex.ic === 'all_way_stop' ||
          ex.ic === 'auto'
        ) {
          t.intersectionControl = ex.ic;
        }
        if (ex.cu !== undefined) {
          const cuVal = Number(ex.cu);
          t.cemeteryUsed = Number.isFinite(cuVal) && cuVal >= 0 ? cuVal : 0;
        }
        if (ex.ctr) t.cemeteryTransferring = true;
        if (ex.ccn) t.cemeteryConsecrated = true;
        if (ex.hmp) t.hasEncampment = true;
      }

      row[x] = t;
    }
    tiles[y] = row;
  }
  return tiles;
}
