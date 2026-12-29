/**
 * Blueprints for city blocks: copy a rectangle of the player's own city, keep it, then stamp copies of it
 * (rotated, mirrored, or as a mirrored pair) somewhere else. Not the theme-park "Mini-Park Blueprint"
 * (`themeParkMinigame.ts`): that is a separate minigame.
 *
 * Everything here is pure data in, data out, except `applyStamp`, which places things only through
 * `WorldState.applyToolToTiles` (the same path the build tools use), so cost, ownership, terrain and era rules,
 * power and water side effects and Undo all behave exactly as for a hand-built block. The whole stamp is wrapped
 * in `WorldState.runAsOneEdit`: gold is charged once and one Undo reverses the lot.
 *
 * What a blueprint keeps: roads (type and level, bridges), rail track, water pipes, zoned lots, and buildings
 * that have a build tool. Houses, shops and workshops are kept as zoned lots, because the zone regrows them.
 * What it leaves out is counted and reported in plain words (`BlueprintCaptureResult.skipped`).
 *
 * Geometry: tile (x, y), x grows east, y grows south. A "turn" is 90 degrees clockwise as seen on the map.
 * Mirror 'x' flips left and right (x -> width-1-x); mirror 'y' flips top and bottom.
 */
import {
  MAP_SIZE,
  type BridgeKind,
  type CardinalDir8,
  type CasinoTheme,
  type Coord,
  type ParkStyle,
  type RoadStyle,
  type StructureType,
  type Tile,
  type ToolId,
  type ZoneDensity,
} from '../types.ts';
import {
  BRIDGE_KIND_DEFS,
  ERA_DEFS,
  MAX_UPGRADE_LEVEL,
  PARK_STYLE_DEFS,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  THEME_PARK_STRUCTURES,
  getEffectiveRoadStyle,
  getFixedMultiTileDims,
  getMultiTileSize,
  getStructureZoneCategory,
  isMultiTile2x1Base,
  isMultiTile2x2,
  isMultiTilePrimary,
  isSizableDecreeTool,
} from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { CASINO_THEME_DEFS } from './nightlife.ts';
import type { WorldState } from './engine.ts';

// ---------------------------------------------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------------------------------------------

export const BLUEPRINT_VERSION = 1 as const;
/** Longest side of a rectangle the player may capture. */
export const MAX_CAPTURE_SIDE = 32;
/** Longest side of any stored blueprint (a mirrored pair of a full capture is 2 x 32). */
export const MAX_BLUEPRINT_SIDE = 64;
export const MAX_NAME_LENGTH = 48;
const MAX_BUILDING_SIDE = 6;

export type BlueprintAxis = 'x' | 'y';
export type Quarter = 0 | 1 | 2 | 3;
export type ZoneKind = 'residential' | 'commercial' | 'industrial' | 'mixed';

export interface BlueprintRoad {
  style: RoadStyle;
  /** Widening level 1..4 the road had when captured. */
  level: 1 | 2 | 3 | 4;
  /** Direction the road ran (one-way streets and bridges need it). */
  dir?: CardinalDir8;
  /** Bridge design, set when the tile was a bridge deck. */
  bridgeKind?: BridgeKind;
}

export interface BlueprintBuilding {
  id: StructureType;
  /** Footprint in tiles; the cell sits at the footprint's top-left corner. */
  w: number;
  h: number;
  /** Facing the player gave it (0 south, 1 east, 2 north, 3 west); absent = the game picks. */
  rot?: Quarter;
  parkStyle?: ParkStyle;
  casinoTheme?: CasinoTheme;
}

export interface BlueprintZone {
  category: ZoneKind;
  density: ZoneDensity;
}

/** One tile (or one building footprint) of a blueprint, at an offset from its top-left corner. */
export interface BlueprintCell {
  dx: number;
  dy: number;
  road?: BlueprintRoad;
  rail?: true;
  pipe?: true;
  zone?: BlueprintZone;
  building?: BlueprintBuilding;
}

export interface Blueprint {
  version: typeof BLUEPRINT_VERSION;
  id: string;
  name: string;
  width: number;
  height: number;
  /** Row-major (dy, then dx), so equal blueprints compare equal. */
  cells: BlueprintCell[];
  /** Milliseconds since 1970, set by the library when saved (never read by the sim). */
  createdAt?: number;
}

export interface TileRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SkipNote {
  reason: string;
  count: number;
}

export interface CopiedCounts {
  roads: number;
  rails: number;
  pipes: number;
  zones: number;
  buildings: number;
}

export interface BlueprintCaptureResult {
  ok: boolean;
  blueprint: Blueprint | null;
  /** Plain-language reason when `ok` is false. */
  reason?: string;
  copied: CopiedCounts;
  /** Things in the rectangle that a blueprint cannot hold, with how many tiles of each. */
  skipped: SkipNote[];
  /** One or two sentences for the player. */
  summary: string;
}

export interface StampCost {
  wood: number;
  stone: number;
  gold: number;
  faith: number;
}

/** Just what capture needs from a world. */
export interface TileGrid {
  tiles: Tile[][];
}

// ---------------------------------------------------------------------------------------------------------------
// What can be copied
// ---------------------------------------------------------------------------------------------------------------

/**
 * The build tool that places each structure (the inverse of `resolveDecreeStructure` in engine.ts). A test checks
 * every entry against the engine, so a renamed tool cannot silently break stamping.
 */
export const TOOL_FOR_STRUCTURE: Readonly<Partial<Record<StructureType, ToolId>>> = {
  house: 'civ_house', townhouse: 'civ_townhouse', villa: 'civ_villa', apartment: 'civ_apartment', farm: 'civ_farm',
  workshop: 'civ_workshop', warehouse: 'civ_warehouse', factory: 'civ_factory', shrine: 'civ_shrine',
  tavern: 'civ_tavern', bank: 'civ_bank', emporium: 'civ_emporium', office_tower: 'civ_office', academy: 'civ_academy',
  library: 'civ_library', campus_dorm: 'civ_campus_dorm', science_hall: 'civ_science_hall',
  campus_quad: 'civ_campus_quad', campus_field: 'civ_campus_field', student_union: 'civ_student_union',
  lecture_hall: 'civ_lecture_hall', campus_chapel: 'civ_campus_chapel', forge: 'civ_forge',
  amphitheater: 'civ_culture', mage_tower: 'civ_arcane', granary: 'civ_granary', hospital: 'civ_hospital',
  airdock: 'civ_airdock', park: 'civ_park', power_plant: 'civ_power', transit_depot: 'civ_transit',
  fire_station: 'civ_fire', police_station: 'civ_police', recycling_center: 'civ_sanitation', school: 'civ_school',
  university: 'civ_university', quay: 'civ_quay', pedestrian_street: 'civ_plaza', stadium: 'civ_stadium',
  opera_house: 'civ_opera', botanical_dome: 'civ_biodome', barracks: 'civ_barracks', watchtower: 'civ_defense',
  citadel: 'civ_citadel', sea_fort: 'civ_sea_fort', ferry_terminal: 'civ_ferry_terminal',
  cargo_seaport: 'civ_cargo_seaport', roundabout: 'civ_roundabout', toll_booth: 'civ_toll_booth',
  parking_garage: 'civ_parking', freight_depot: 'civ_freight_depot', substation: 'civ_substation',
  courthouse: 'civ_courthouse', post_office: 'civ_post_office', war_memorial: 'civ_war_memorial', museum: 'civ_museum', arena: 'civ_arena',
  art_museum: 'civ_art_museum', natural_history_museum: 'civ_natural_history_museum', jazz_club: 'civ_jazz_club',
  izakaya_alley: 'civ_izakaya_alley', rooftop_bar: 'civ_rooftop_bar', karaoke_tower: 'civ_karaoke_tower',
  nightclub: 'civ_nightclub', cabaret_theater: 'civ_cabaret_theater', night_market: 'civ_night_market',
  neon_casino: 'civ_neon_casino', pool_hall: 'civ_pool_hall', card_room: 'civ_card_room', gay_bar: 'civ_gay_bar', bistro: 'civ_bistro',
  grocer: 'civ_grocer', taproom: 'civ_taproom', cocktail_bar: 'civ_cocktail_bar',
  boutique_arcade: 'civ_boutique_arcade', department_store: 'civ_department_store', food_plant: 'civ_food_plant',
  brewery: 'civ_brewery', furniture_mill: 'civ_furniture_mill', textile_plant: 'civ_textile_plant',
  electronics_plant: 'civ_electronics_plant', business_park: 'civ_business_park', showroom: 'civ_showroom',
  data_center: 'civ_data_center', logistics_hub: 'civ_logistics_hub', pharma_lab: 'civ_pharma_lab',
  auto_plant: 'civ_auto_plant', steel_mill: 'civ_steel_mill', semiconductor_fab: 'civ_semiconductor_fab',
  campsite: 'civ_campsite', naturist_camp: 'civ_naturist_camp', beach_resort: 'civ_beach_resort', zoo: 'civ_zoo',
  regional_airport: 'civ_regional_airport', international_airport: 'civ_international_airport',
  cruise_terminal: 'civ_cruise_terminal', tour_bus_depot: 'civ_tour_bus_depot', grand_hotel: 'civ_grand_hotel',
  lighthouse: 'civ_lighthouse', cathedral: 'civ_cathedral', observation_tower: 'civ_observation_tower',
  service_plaza: 'civ_service_plaza', gas_plant: 'civ_gas_plant', wind_turbine: 'civ_wind_turbine',
  solar_farm: 'civ_solar_farm', nuclear_plant: 'civ_nuclear_plant', water_well: 'civ_water_well',
  offshore_wind: 'civ_offshore_wind', heliostat_tower: 'civ_heliostat_tower', battery_park: 'civ_battery_park',
  eco_arcology: 'civ_eco_arcology',
  water_pump: 'civ_water_pump', water_tower: 'civ_water_tower', water_treatment: 'civ_water_treatment',
  sewage_outfall: 'civ_sewage_outfall', sewage_plant: 'civ_sewage_plant', landfill: 'civ_landfill',
  incinerator: 'civ_incinerator', compost_yard: 'civ_compost', plasma_gasifier: 'civ_plasma_waste',
  wall: 'civ_wall',
  refinery: 'civ_refinery', // [feat-resource-deposits-oil]
  // The market tool builds a dock beside water, so a market is only stampable on dry ground (checked in validate).
  market: 'civ_market',
};

const LANDMARK_NOTE = 'landmarks and one-of-a-kind buildings';
const PARK_NOTE = 'theme park attractions';

/** Structures that exist but cannot be duplicated, with the plain-language group they are counted under. */
const NOT_COPIED: Readonly<Partial<Record<StructureType, string>>> = {
  town_hall: LANDMARK_NOTE,
  wonder: LANDMARK_NOTE,
  mayors_manor: LANDMARK_NOTE,
  mayors_statue: LANDMARK_NOTE,
  grand_central: LANDMARK_NOTE,
  grand_central_hall: LANDMARK_NOTE,
  transit_hub: LANDMARK_NOTE,
  ferry_transit_hub: LANDMARK_NOTE,
  gondola_station: 'aerial transit stations',
  funicular_station: 'aerial transit stations',
  stock_exchange: LANDMARK_NOTE,
  spaceport: LANDMARK_NOTE,
  solar_colossus: LANDMARK_NOTE,
  poseidon_harbor: LANDMARK_NOTE,
  titan_foundry: LANDMARK_NOTE,
  world_tree_sanctum: LANDMARK_NOTE,
  highway_ramp: 'expressway ramps and interchanges',
  highway_interchange: 'expressway ramps and interchanges',
  metro_station: 'underground transit stations',
  transit_portal: 'underground transit stations',
  canal: 'canals and drawbridges',
  drawbridge: 'canals and drawbridges',
  canal_footbridge: 'canals and drawbridges',
  water_taxi_stop: 'canals and drawbridges',
  seawall: 'canals and drawbridges',
  flood_dam: 'canals and drawbridges',
  cargo_quay: 'modular seaport pieces',
  gantry_crane: 'modular seaport pieces',
  rail_transfer_yard: 'modular seaport pieces',
  container_yard: 'modular seaport pieces',
  cruise_pier: 'modular seaport pieces',
  gate: 'wall gates',
  dock: 'docks and resource camps (they depend on the shoreline and the ground)',
  mine: 'docks and resource camps (they depend on the shoreline and the ground)',
  coal_mine: 'docks and resource camps (they depend on the shoreline and the ground)',
  oil_derrick: 'docks and resource camps (they depend on the shoreline and the ground)',
  lumber_camp: 'docks and resource camps (they depend on the shoreline and the ground)',
  // [feat-resource-deposits-fish-game] a lodge hunts the deer around it, so it belongs to its ground like the other camps
  hunting_lodge: 'docks and resource camps (they depend on the shoreline and the ground)',
};
for (const st of THEME_PARK_STRUCTURES) (NOT_COPIED as Partial<Record<StructureType, string>>)[st] = PARK_NOTE;

const ZONE_KINDS: readonly ZoneKind[] = ['residential', 'commercial', 'industrial', 'mixed'];
const ZONE_TOOL: Record<ZoneKind, ToolId> = {
  residential: 'zone_res',
  commercial: 'zone_com',
  industrial: 'zone_ind',
  mixed: 'zone_mixed',
};
const ZONE_LABEL: Record<ZoneKind, string> = {
  residential: 'Residential zone',
  commercial: 'Commercial zone',
  industrial: 'Industrial zone',
  mixed: 'Mixed-Use zone',
};

/** True when a structure id is one a blueprint can hold as a building. */
export function isCopyableStructure(st: StructureType): boolean {
  return TOOL_FOR_STRUCTURE[st] !== undefined && NOT_COPIED[st] === undefined;
}

/** True when `key` names an entry of `defs` itself (a style or design this version of the game has). */
export function known(defs: object, key: unknown): boolean {
  return typeof key === 'string' && Object.prototype.hasOwnProperty.call(defs, key);
}

function cardinal8(v: unknown): CardinalDir8 | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 7 ? (v as CardinalDir8) : undefined;
}

function quarter(v: unknown): Quarter | undefined {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 3 ? (v as Quarter) : undefined;
}

const byPosition = (a: BlueprintCell, b: BlueprintCell): number => a.dy - b.dy || a.dx - b.dx;

// ---------------------------------------------------------------------------------------------------------------
// Capture
// ---------------------------------------------------------------------------------------------------------------

function emptyCopied(): CopiedCounts {
  return { roads: 0, rails: 0, pipes: 0, zones: 0, buildings: 0 };
}

function plural(n: number, one: string, many: string = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

// [review-fix] Singular wording for each "left out" group, so one landmark reads "1 landmark or one-of-a-kind building".
const SKIP_SINGULAR: Readonly<Record<string, string>> = {
  [LANDMARK_NOTE]: 'landmark or one-of-a-kind building',
  [PARK_NOTE]: 'theme park attraction',
  'expressway ramps and interchanges': 'expressway ramp or interchange',
  'underground transit stations': 'underground transit station',
  'canals and drawbridges': 'canal or drawbridge',
  'modular seaport pieces': 'modular seaport piece',
  'wall gates': 'wall gate',
  'docks and resource camps (they depend on the shoreline and the ground)':
    'dock or resource camp (it depends on the shoreline and the ground)',
  'buildings that stick out past the selected area': 'building that sticks out past the selected area',
  'tiles that belong to another city': 'tile that belongs to another city',
  'protected historic buildings': 'protected historic building',
  'tunnel tiles': 'tunnel tile',
  'elevated expressway tiles': 'elevated expressway tile',
  'overpasses and level crossings (the road itself was copied)': 'overpass or level crossing (the road itself was copied)',
  'subway entrances (the road itself was copied)': 'subway entrance (the road itself was copied)',
  'bus, tram and tour stops (the road itself was copied)': 'bus, tram or tour stop (the road itself was copied)',
  'buildings that cannot be copied': 'building that cannot be copied',
};

function summarize(copied: CopiedCounts, skipped: SkipNote[]): string {
  const parts: string[] = [];
  if (copied.roads) parts.push(plural(copied.roads, 'road tile'));
  if (copied.rails) parts.push(plural(copied.rails, 'rail tile'));
  if (copied.pipes) parts.push(plural(copied.pipes, 'water pipe'));
  if (copied.zones) parts.push(plural(copied.zones, 'zoned lot'));
  if (copied.buildings) parts.push(plural(copied.buildings, 'building'));
  const head = parts.length ? `Copied ${parts.join(', ')}.` : 'Nothing in that area can be copied.';
  if (skipped.length === 0) return head;
  const left = skipped.map((s) => `${s.count} ${s.count === 1 ? (SKIP_SINGULAR[s.reason] ?? s.reason) : s.reason}`).join('; ');
  return `${head} Left out: ${left}.`;
}

/**
 * Copy the rectangle `rect` of `civId`'s city into a blueprint. Reads only; the world is not changed.
 * Anything that cannot be duplicated is skipped and counted in `skipped` (landmarks, wonders, other cities' tiles,
 * theme park attractions, tunnels, elevated lines, docks, and so on).
 */
export function captureBlueprint(
  world: TileGrid,
  rect: TileRect,
  civId: number,
  opts: { id?: string; name?: string; createdAt?: number } = {}
): BlueprintCaptureResult {
  const fail = (reason: string): BlueprintCaptureResult => ({
    ok: false,
    blueprint: null,
    reason,
    copied: emptyCopied(),
    skipped: [],
    summary: reason,
  });
  if (![rect.x, rect.y, rect.w, rect.h].every((n) => Number.isInteger(n))) return fail('Pick an area on the map first.');
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(MAP_SIZE - 1, rect.x + rect.w - 1);
  const y1 = Math.min(MAP_SIZE - 1, rect.y + rect.h - 1);
  const W = x1 - x0 + 1;
  const H = y1 - y0 + 1;
  if (W < 1 || H < 1) return fail('Pick an area on the map first.');
  if (W > MAX_CAPTURE_SIDE || H > MAX_CAPTURE_SIDE) {
    return fail(`That area is too big. Pick one no larger than ${MAX_CAPTURE_SIDE} by ${MAX_CAPTURE_SIDE} tiles.`);
  }

  const copied = emptyCopied();
  const skipCounts = new Map<string, number>();
  const skip = (reason: string, n = 1): void => {
    skipCounts.set(reason, (skipCounts.get(reason) ?? 0) + n);
  };
  const cells = new Map<number, BlueprintCell>();
  const cellAt = (dx: number, dy: number): BlueprintCell => {
    const k = dy * W + dx;
    let c = cells.get(k);
    if (!c) {
      c = { dx, dy };
      cells.set(k, c);
    }
    return c;
  };
  const ignoredBuildingOrigins = new Set<number>();

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const t = world.tiles[y]?.[x];
      if (!t) continue;
      const dx = x - x0;
      const dy = y - y0;
      const st = t.structure;

      // Part of a bigger building: the building is handled once, from its top-left tile.
      if (t.multiTileOrigin && !isMultiTilePrimary(t)) {
        const o = t.multiTileOrigin;
        const inside = o.x >= x0 && o.x <= x1 && o.y >= y0 && o.y <= y1;
        if (inside) continue;
        const key = o.y * MAP_SIZE + o.x;
        if (!ignoredBuildingOrigins.has(key)) {
          ignoredBuildingOrigins.add(key);
          skip('buildings that stick out past the selected area');
        }
        continue;
      }

      const hasSomething = st !== 'none' && st !== 'ruins' ? true : t.zone !== 'none' || Boolean(t.waterPipe);
      if (!hasSomething) continue;
      if (t.ownerCivId !== null && t.ownerCivId !== civId) {
        skip('tiles that belong to another city');
        continue;
      }
      if (t.historic && st !== 'none') {
        skip('protected historic buildings');
        continue;
      }
      if (t.elevatedDeck) {
        skip('tiles under or on elevated roads and rail');
        continue;
      }
      if (t.tunnelTube || t.isTunnel) {
        skip('tunnel tiles');
        continue;
      }

      // Open ground: a zone and/or a water pipe.
      if (st === 'none' || st === 'ruins') {
        if (t.zone !== 'none') {
          cellAt(dx, dy).zone = { category: t.zone, density: t.zoneDensity };
          copied.zones++;
        }
        if (t.waterPipe) {
          cellAt(dx, dy).pipe = true;
          copied.pipes++;
        }
        continue;
      }

      if (st === 'road' || st === 'bridge') {
        const style = getEffectiveRoadStyle(t);
        if (style === 'highway_elevated') {
          skip('elevated expressway tiles');
          continue;
        }
        const lvl = Math.max(1, Math.min(MAX_UPGRADE_LEVEL, Math.round(t.level))) as 1 | 2 | 3 | 4;
        const road: BlueprintRoad = { style, level: lvl };
        const dir = cardinal8(t.roadDir);
        if (dir !== undefined) road.dir = dir;
        if (st === 'bridge' && t.bridgeKind && known(BRIDGE_KIND_DEFS, t.bridgeKind)) road.bridgeKind = t.bridgeKind;
        const c = cellAt(dx, dy);
        c.road = road;
        copied.roads++;
        if (t.waterPipe) {
          c.pipe = true;
          copied.pipes++;
        }
        if (t.hasOverpass || t.hasRailCrossing) skip('overpasses and level crossings (the road itself was copied)');
        if (t.hasSubwayStation) skip('subway entrances (the road itself was copied)');
        if (t.hasBusStop || t.hasTourBusStop || t.manualStopKind) skip('bus, tram and tour stops (the road itself was copied)');
        continue;
      }

      if (st === 'rail_track' || st === 'rail_bridge') {
        cellAt(dx, dy).rail = true;
        copied.rails++;
        continue;
      }

      if (st === 'aqueduct') {
        cellAt(dx, dy).pipe = true;
        copied.pipes++;
        continue;
      }

      const notCopied = NOT_COPIED[st];
      if (notCopied) {
        skip(notCopied);
        continue;
      }
      if (t.customCoaster) {
        skip(PARK_NOTE);
        continue;
      }

      // Houses, shops, workshops and the like that sit on a lot of their own kind: keep the zone, it regrows them.
      const grown = getStructureZoneCategory(st);
      if (grown !== 'none' && t.zone === grown) {
        cellAt(dx, dy).zone = { category: grown, density: t.zoneDensity };
        copied.zones++;
        continue;
      }

      if (!isCopyableStructure(st)) {
        skip('buildings that cannot be copied');
        continue;
      }
      const size = getMultiTileSize(t);
      if (x + size.w - 1 > x1 || y + size.h - 1 > y1) {
        skip('buildings that stick out past the selected area');
        continue;
      }
      const building: BlueprintBuilding = { id: st, w: size.w, h: size.h };
      const rot = quarter(t.buildingRot);
      if (rot !== undefined) building.rot = rot;
      if (st === 'park' && t.parkStyle && known(PARK_STYLE_DEFS, t.parkStyle)) building.parkStyle = t.parkStyle;
      if (st === 'neon_casino' && t.casinoTheme && known(CASINO_THEME_DEFS, t.casinoTheme)) building.casinoTheme = t.casinoTheme;
      cellAt(dx, dy).building = building;
      copied.buildings++;
    }
  }

  const skipped: SkipNote[] = [...skipCounts.entries()].map(([reason, count]) => ({ reason, count }));
  const list = [...cells.values()].sort(byPosition);
  if (list.length === 0) {
    return {
      ok: false,
      blueprint: null,
      reason: summarize(copied, skipped),
      copied,
      skipped,
      summary: summarize(copied, skipped),
    };
  }
  const createdAt = opts.createdAt;
  const blueprint: Blueprint = {
    version: BLUEPRINT_VERSION,
    id: opts.id ?? `bp-${(createdAt ?? 0).toString(36)}`,
    name: (opts.name ?? 'New blueprint').trim().slice(0, MAX_NAME_LENGTH) || 'New blueprint',
    width: W,
    height: H,
    cells: list,
  };
  if (createdAt !== undefined) blueprint.createdAt = createdAt;
  return { ok: true, blueprint, copied, skipped, summary: summarize(copied, skipped) };
}

// ---------------------------------------------------------------------------------------------------------------
// Rotate, mirror, mirrored pair
// ---------------------------------------------------------------------------------------------------------------

function cloneCell(c: BlueprintCell): BlueprintCell {
  const out: BlueprintCell = { dx: c.dx, dy: c.dy };
  if (c.road) out.road = { ...c.road };
  if (c.rail) out.rail = true;
  if (c.pipe) out.pipe = true;
  if (c.zone) out.zone = { ...c.zone };
  if (c.building) out.building = { ...c.building };
  return out;
}

/** An independent copy (the library hands out copies so a stamp session cannot change a saved blueprint). */
export function cloneBlueprint(bp: Blueprint): Blueprint {
  const out: Blueprint = {
    version: BLUEPRINT_VERSION,
    id: bp.id,
    name: bp.name,
    width: bp.width,
    height: bp.height,
    cells: bp.cells.map(cloneCell),
  };
  if (bp.createdAt !== undefined) out.createdAt = bp.createdAt;
  return out;
}

/** Rebuild the cells of `bp` through a per-cell mapper; keeps the id and name. */
function remap(bp: Blueprint, width: number, height: number, map: (c: BlueprintCell) => BlueprintCell): Blueprint {
  const out = cloneBlueprint(bp);
  out.width = width;
  out.height = height;
  out.cells = bp.cells.map(map).sort(byPosition);
  return out;
}

/** Turn the blueprint by `turns` x 90 degrees clockwise (negative turns go anticlockwise). Exact: four turns are the original. */
export function rotateBlueprint(bp: Blueprint, turns = 1): Blueprint {
  const n = ((Math.trunc(turns) % 4) + 4) % 4;
  let cur = cloneBlueprint(bp);
  for (let i = 0; i < n; i++) {
    const W = cur.width;
    const H = cur.height;
    cur = remap(cur, H, W, (c) => {
      const w = c.building?.w ?? 1;
      const h = c.building?.h ?? 1;
      // Tile (x, y) goes to (H - 1 - y, x); a w x h footprint's top-left corner goes to (H - dy - h, dx).
      const out = cloneCell(c);
      out.dx = H - c.dy - h;
      out.dy = c.dx;
      if (out.building) {
        out.building.w = h;
        out.building.h = w;
        if (out.building.rot !== undefined) out.building.rot = (((out.building.rot + 3) % 4) as Quarter);
      }
      if (out.road?.dir !== undefined) out.road.dir = (((out.road.dir + 2) % 8) as CardinalDir8);
      return out;
    });
  }
  return cur;
}

/** Flip the blueprint: 'x' swaps left and right, 'y' swaps top and bottom. Exact: two flips are the original. */
export function mirrorBlueprint(bp: Blueprint, axis: BlueprintAxis): Blueprint {
  const W = bp.width;
  const H = bp.height;
  return remap(bp, W, H, (c) => {
    const w = c.building?.w ?? 1;
    const h = c.building?.h ?? 1;
    const out = cloneCell(c);
    if (axis === 'x') {
      out.dx = W - c.dx - w;
      if (out.building?.rot !== undefined) out.building.rot = (((4 - out.building.rot) % 4) as Quarter);
      if (out.road?.dir !== undefined) out.road.dir = (((8 - out.road.dir) % 8) as CardinalDir8);
    } else {
      out.dy = H - c.dy - h;
      if (out.building?.rot !== undefined) out.building.rot = (((2 - out.building.rot + 4) % 4) as Quarter);
      if (out.road?.dir !== undefined) out.road.dir = (((4 - out.road.dir + 8) % 8) as CardinalDir8);
    }
    return out;
  });
}

/**
 * The blueprint plus its mirror image, side by side across a shared axis, as one blueprint: 'x' puts the mirror
 * image to the right (width doubles), 'y' puts it below (height doubles). Stamping this is one action.
 */
export function symmetricBlueprint(bp: Blueprint, axis: BlueprintAxis): Blueprint {
  const mirrored = mirrorBlueprint(bp, axis);
  const out = cloneBlueprint(bp);
  const shiftX = axis === 'x' ? bp.width : 0;
  const shiftY = axis === 'y' ? bp.height : 0;
  out.width = bp.width + shiftX;
  out.height = bp.height + shiftY;
  for (const c of mirrored.cells) {
    const k = cloneCell(c);
    k.dx += shiftX;
    k.dy += shiftY;
    out.cells.push(k);
  }
  out.cells.sort(byPosition);
  out.name = `${bp.name} (mirrored pair)`.slice(0, MAX_NAME_LENGTH + 16);
  return out;
}

/** What the player has chosen while stamping: turns, flips and an optional mirrored pair. */
export interface StampTransform {
  /** Quarter turns clockwise, 0..3. */
  rot: Quarter;
  /** Flipped left-right (applied before the turns). */
  flipX: boolean;
  flipY: boolean;
  /** Stamp the blueprint together with its mirror image across this axis. */
  symmetry: BlueprintAxis | null;
}

export const IDENTITY_TRANSFORM: StampTransform = { rot: 0, flipX: false, flipY: false, symmetry: null };

/** The blueprint as it will be stamped: flips, then turns, then the mirrored pair. */
export function transformedBlueprint(bp: Blueprint, t: StampTransform): Blueprint {
  let cur = bp;
  if (t.flipX) cur = mirrorBlueprint(cur, 'x');
  if (t.flipY) cur = mirrorBlueprint(cur, 'y');
  if (t.rot) cur = rotateBlueprint(cur, t.rot);
  if (t.symmetry) cur = symmetricBlueprint(cur, t.symmetry);
  return cur;
}

/** Top-left tile of a stamp whose middle sits on the cursor tile. */
export function originForCursor(bp: Blueprint, cursor: Coord): Coord {
  return { x: cursor.x - Math.floor(bp.width / 2), y: cursor.y - Math.floor(bp.height / 2) };
}

// ---------------------------------------------------------------------------------------------------------------
// Saving: versioned JSON, never trust the shape
// ---------------------------------------------------------------------------------------------------------------

export interface ParseResult {
  ok: boolean;
  blueprint?: Blueprint;
  /** Plain-language reason when `ok` is false. */
  error?: string;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function intIn(v: unknown, lo: number, hi: number): number | null {
  return typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi ? v : null;
}

/** Check and rebuild one blueprint from untrusted data (a saved library entry, a pasted file). */
export function parseBlueprint(raw: unknown): ParseResult {
  const bad = (error: string): ParseResult => ({ ok: false, error });
  if (!isObject(raw)) return bad('That is not a blueprint.');
  if (typeof raw.version !== 'number' || !Number.isInteger(raw.version)) return bad('That blueprint has no version number.');
  if (raw.version > BLUEPRINT_VERSION) return bad('That blueprint was made by a newer version of the game.');
  if (raw.version < 1) return bad('That blueprint has an unknown version.');
  const width = intIn(raw.width, 1, MAX_BLUEPRINT_SIDE);
  const height = intIn(raw.height, 1, MAX_BLUEPRINT_SIDE);
  if (width === null || height === null) return bad('That blueprint has an impossible size.');
  if (!Array.isArray(raw.cells)) return bad('That blueprint has no tiles.');
  if (raw.cells.length === 0 || raw.cells.length > width * height) return bad('That blueprint has the wrong number of tiles.');
  const id = typeof raw.id === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(raw.id) ? raw.id : null;
  if (id === null) return bad('That blueprint has an invalid id.');
  const name =
    typeof raw.name === 'string' ? raw.name.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, MAX_NAME_LENGTH + 16) : '';

  const occupied = new Uint8Array(width * height);
  const cells: BlueprintCell[] = [];
  for (const rc of raw.cells) {
    if (!isObject(rc)) return bad('A tile in that blueprint is damaged.');
    const dx = intIn(rc.dx, 0, width - 1);
    const dy = intIn(rc.dy, 0, height - 1);
    if (dx === null || dy === null) return bad('A tile in that blueprint is outside its area.');
    const cell: BlueprintCell = { dx, dy };
    let features = 0;

    if (rc.road !== undefined) {
      const r = rc.road;
      if (!isObject(r)) return bad('A road in that blueprint is damaged.');
      const style = r.style;
      if (typeof style !== 'string' || !known(ROAD_STYLE_DEFS, style) || style === 'highway_elevated') {
        return bad('That blueprint uses a road type this game does not have.');
      }
      const level = intIn(r.level, 1, 4);
      if (level === null) return bad('A road in that blueprint has a bad width.');
      const road: BlueprintRoad = { style: style as RoadStyle, level: level as 1 | 2 | 3 | 4 };
      if (r.dir !== undefined) {
        const d = cardinal8(r.dir);
        if (d === undefined) return bad('A road in that blueprint has a bad direction.');
        road.dir = d;
      }
      if (r.bridgeKind !== undefined) {
        if (typeof r.bridgeKind !== 'string' || !known(BRIDGE_KIND_DEFS, r.bridgeKind)) return bad('That blueprint uses a bridge this game does not have.');
        road.bridgeKind = r.bridgeKind as BridgeKind;
      }
      cell.road = road;
      features++;
    }
    if (rc.rail !== undefined) {
      if (rc.rail !== true) return bad('A rail tile in that blueprint is damaged.');
      cell.rail = true;
      features++;
    }
    if (rc.pipe !== undefined) {
      if (rc.pipe !== true) return bad('A pipe tile in that blueprint is damaged.');
      cell.pipe = true;
      features++;
    }
    if (rc.zone !== undefined) {
      const z = rc.zone;
      if (!isObject(z) || typeof z.category !== 'string' || !ZONE_KINDS.includes(z.category as ZoneKind)) {
        return bad('A zone in that blueprint is damaged.');
      }
      const density = intIn(z.density, 1, 3);
      if (density === null) return bad('A zone in that blueprint has a bad density.');
      cell.zone = { category: z.category as ZoneKind, density: density as ZoneDensity };
      features++;
    }
    let w = 1;
    let h = 1;
    if (rc.building !== undefined) {
      const b = rc.building;
      if (!isObject(b) || typeof b.id !== 'string') return bad('A building in that blueprint is damaged.');
      const st = b.id as StructureType;
      if (!known(STRUCTURE_DEFS, st) || !isCopyableStructure(st)) return bad('That blueprint uses a building this game does not have.');
      const bw = intIn(b.w, 1, MAX_BUILDING_SIDE);
      const bh = intIn(b.h, 1, MAX_BUILDING_SIDE);
      if (bw === null || bh === null) return bad('A building in that blueprint has a bad size.');
      const fixed = getFixedMultiTileDims(st);
      if (fixed && !((bw === fixed.w && bh === fixed.h) || (bw === fixed.h && bh === fixed.w))) {
        return bad('A building in that blueprint has the wrong footprint.');
      }
      if (isMultiTile2x2(st) && (bw < 2 || bh < 2)) return bad('A building in that blueprint has the wrong footprint.');
      const building: BlueprintBuilding = { id: st, w: bw, h: bh };
      if (b.rot !== undefined) {
        const r = quarter(b.rot);
        if (r === undefined) return bad('A building in that blueprint has a bad facing.');
        building.rot = r;
      }
      if (b.parkStyle !== undefined) {
        if (typeof b.parkStyle !== 'string' || !known(PARK_STYLE_DEFS, b.parkStyle)) return bad('A park in that blueprint has an unknown style.');
        building.parkStyle = b.parkStyle as ParkStyle;
      }
      if (b.casinoTheme !== undefined) {
        if (typeof b.casinoTheme !== 'string' || !known(CASINO_THEME_DEFS, b.casinoTheme)) return bad('A casino in that blueprint has an unknown design.');
        building.casinoTheme = b.casinoTheme as CasinoTheme;
      }
      cell.building = building;
      w = bw;
      h = bh;
      features++;
    }
    if (features === 0) return bad('A tile in that blueprint is empty.');
    if (cell.building && (cell.road || cell.rail || cell.zone || cell.pipe)) return bad('A tile in that blueprint mixes a building with something else.');
    if (cell.zone && (cell.road || cell.rail)) return bad('A tile in that blueprint mixes a zone with a road.');
    if (dx + w > width || dy + h > height) return bad('A building in that blueprint sticks out of its area.');
    for (let yy = dy; yy < dy + h; yy++) {
      for (let xx = dx; xx < dx + w; xx++) {
        const k = yy * width + xx;
        if (occupied[k]) return bad('Two things in that blueprint share a tile.');
        occupied[k] = 1;
      }
    }
    cells.push(cell);
  }
  cells.sort(byPosition);
  const bp: Blueprint = {
    version: BLUEPRINT_VERSION,
    id,
    name: name || 'Imported blueprint',
    width,
    height,
    cells,
  };
  if (typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt)) bp.createdAt = raw.createdAt;
  return { ok: true, blueprint: bp };
}

/** Parse the text of one blueprint (JSON). */
export function parseBlueprintJson(text: string): ParseResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That is not a blueprint file (it is not valid JSON).' };
  }
  return parseBlueprint(data);
}

/** The blueprint as JSON text (stable key order, so equal blueprints give equal text). */
export function blueprintToJson(bp: Blueprint): string {
  return JSON.stringify(cloneBlueprint(bp));
}

// ---------------------------------------------------------------------------------------------------------------
// Stamping: plan -> validate -> apply
// ---------------------------------------------------------------------------------------------------------------

type ItemKind = 'road' | 'rail' | 'pipe' | 'zone' | 'building';

/** The tool settings one placement needs (the same switches the toolbar sets by hand). */
interface ToolSetup {
  roadStyle?: RoadStyle;
  bridgeKind?: BridgeKind;
  zoneDensity?: ZoneDensity;
  rot?: Quarter;
  parkStyle?: ParkStyle;
  casinoTheme?: CasinoTheme;
}

/** One thing a stamp would place: a road tile, a zoned lot, a building footprint, and so on. */
export interface StampItem {
  kind: ItemKind;
  tool: ToolId;
  /** Plain-language name, for messages ("Fire Station", "Small 2-Lane Road"). */
  label: string;
  /** Every map tile it covers. */
  tiles: Coord[];
  /** What is handed to the tool. */
  applyCoords: Coord[];
  setup: ToolSetup;
  road?: BlueprintRoad;
  zone?: BlueprintZone;
  building?: BlueprintBuilding;
}

const KIND_ORDER: Record<ItemKind, number> = { road: 0, rail: 1, building: 2, pipe: 3, zone: 4 };

function buildingSetup(b: BlueprintBuilding): ToolSetup {
  const setup: ToolSetup = {};
  let rot: Quarter | undefined = b.rot;
  const fixed = getFixedMultiTileDims(b.id);
  if (fixed && fixed.w !== fixed.h) {
    // The footprint decides which way the lot lies: an odd turn swaps width and height.
    const wantOdd = !(b.w === fixed.w && b.h === fixed.h);
    if (rot === undefined || (rot & 1) !== (wantOdd ? 1 : 0)) rot = wantOdd ? 1 : 0;
  }
  if (rot !== undefined) setup.rot = rot;
  if (b.parkStyle) setup.parkStyle = b.parkStyle;
  if (b.casinoTheme) setup.casinoTheme = b.casinoTheme;
  return setup;
}

/** Everything `bp` would place with its top-left corner on `origin`, in the order it is placed. Pure. */
export function planStamp(bp: Blueprint, origin: Coord): StampItem[] {
  const items: StampItem[] = [];
  for (const c of bp.cells) {
    const x = origin.x + c.dx;
    const y = origin.y + c.dy;
    if (c.road) {
      const def = ROAD_STYLE_DEFS[c.road.style];
      items.push({
        kind: 'road',
        tool: 'civ_road',
        label: def.label,
        tiles: [{ x, y }],
        applyCoords: [{ x, y }],
        setup: { roadStyle: c.road.style, ...(c.road.bridgeKind ? { bridgeKind: c.road.bridgeKind } : {}) },
        road: c.road,
      });
    }
    if (c.rail) {
      items.push({ kind: 'rail', tool: 'civ_rail', label: 'Rail track', tiles: [{ x, y }], applyCoords: [{ x, y }], setup: {} });
    }
    if (c.building) {
      const b = c.building;
      const tool = TOOL_FOR_STRUCTURE[b.id];
      if (tool) {
        const tiles: Coord[] = [];
        for (let yy = 0; yy < b.h; yy++) for (let xx = 0; xx < b.w; xx++) tiles.push({ x: x + xx, y: y + yy });
        const oneClick =
          (getFixedMultiTileDims(b.id) !== null && !isMultiTile2x1Base(b.id)) ||
          isMultiTile2x2(b.id) ||
          !isSizableDecreeTool(tool);
        items.push({
          kind: 'building',
          tool,
          label: STRUCTURE_DEFS[b.id].label,
          tiles,
          applyCoords: oneClick || tiles.length === 1 ? [{ x, y }] : tiles,
          setup: buildingSetup(b),
          building: b,
        });
      }
    }
    if (c.pipe) {
      items.push({ kind: 'pipe', tool: 'civ_aqueduct', label: 'Water pipe', tiles: [{ x, y }], applyCoords: [{ x, y }], setup: {} });
    }
    if (c.zone) {
      items.push({
        kind: 'zone',
        tool: ZONE_TOOL[c.zone.category],
        label: ZONE_LABEL[c.zone.category],
        tiles: [{ x, y }],
        applyCoords: [{ x, y }],
        setup: { zoneDensity: c.zone.density },
        zone: c.zone,
      });
    }
  }
  // Stable: roads, rail, buildings, pipes, then zones; row-major inside each.
  return items
    .map((item, i) => ({ item, i }))
    .sort((a, b) => KIND_ORDER[a.item.kind] - KIND_ORDER[b.item.kind] || a.i - b.i)
    .map((e) => e.item);
}

// -- tool state ------------------------------------------------------------------------------------------------

interface SavedToolState {
  road: RoadStyle;
  bridge: BridgeKind;
  density: ZoneDensity;
  park: ParkStyle;
  casino: WorldState['activeCasinoTheme'];
  autoGrid: boolean;
  autoZone: WorldState['roadAutoZone'];
  rot: Quarter;
  rotManual: boolean;
}

function saveToolState(w: WorldState): SavedToolState {
  return {
    road: w.activeRoadStyle,
    bridge: w.activeBridgeKind,
    density: w.activeZoneDensity,
    park: w.activeParkStyle,
    casino: w.activeCasinoTheme,
    autoGrid: w.autoZoneGridRoads,
    autoZone: w.roadAutoZone,
    rot: w.activeDecreeRotation,
    rotManual: w.activeDecreeRotationManual,
  };
}

function restoreToolState(w: WorldState, s: SavedToolState): void {
  w.activeRoadStyle = s.road;
  w.activeBridgeKind = s.bridge;
  w.activeZoneDensity = s.density;
  w.activeParkStyle = s.park;
  w.activeCasinoTheme = s.casino;
  w.autoZoneGridRoads = s.autoGrid;
  w.roadAutoZone = s.autoZone;
  w.resetActiveDecreeRotation();
  if (s.rotManual) w.activeDecreeRotation = s.rot;
}

/** Set the tool switches for one placement, run `fn`, and put the player's own settings back. */
function withToolSetup<T>(w: WorldState, setup: ToolSetup, fn: () => T): T {
  const saved = saveToolState(w);
  try {
    // A stamp places exactly what the blueprint holds: no roadside zoning or auto-laid grid streets.
    w.autoZoneGridRoads = false;
    w.roadAutoZone = 'none';
    if (setup.roadStyle) w.activeRoadStyle = setup.roadStyle;
    if (setup.bridgeKind) w.activeBridgeKind = setup.bridgeKind;
    if (setup.zoneDensity) w.activeZoneDensity = setup.zoneDensity;
    w.activeParkStyle = setup.parkStyle ?? 'classic';
    w.activeCasinoTheme = setup.casinoTheme ?? 'random';
    w.resetActiveDecreeRotation();
    if (setup.rot !== undefined) w.activeDecreeRotation = setup.rot;
    return fn();
  } finally {
    restoreToolState(w, saved);
  }
}

// -- costs ------------------------------------------------------------------------------------------------------

const ZERO_COST: StampCost = { wood: 0, stone: 0, gold: 0, faith: 0 };

function addCost(a: StampCost, b: StampCost): StampCost {
  return { wood: a.wood + b.wood, stone: a.stone + b.stone, gold: a.gold + b.gold, faith: a.faith + b.faith };
}

/** Cost of widening one road tile from `from` to `to` (the widen rule in engine.ts: Lv2 3/3, Lv3 5/6, Lv4 8/10). */
function widenCost(from: number, to: number): StampCost {
  let stone = 0;
  let gold = 0;
  for (let lv = from + 1; lv <= to; lv++) {
    stone += lv === 2 ? 3 : lv === 3 ? 5 : 8;
    gold += lv === 2 ? 3 : lv === 3 ? 6 : 10;
  }
  return { wood: 0, stone, gold, faith: 0 };
}

function roadMaxLevel(style: RoadStyle): number {
  return style === 'highway' ? Math.min(3, ROAD_STYLE_DEFS.highway.defaultLevel) : MAX_UPGRADE_LEVEL;
}

/** The level a stamped road will end up at: its captured level, never above what the style can be widened to. */
export function targetRoadLevel(road: BlueprintRoad): number {
  return Math.max(ROAD_STYLE_DEFS[road.style].defaultLevel, Math.min(road.level, roadMaxLevel(road.style)));
}

/** Multi-tile cost factor, as `previewToolDetails` applies it. */
function lotCostMult(b: BlueprintBuilding): number {
  const area = b.w * b.h;
  const st = b.id;
  if (st === 'landfill') return Math.max(0.35, area / 9);
  if (getFixedMultiTileDims(st) !== null && !isMultiTile2x1Base(st)) return 1;
  if (isMultiTile2x2(st)) return area === 4 ? 1 : 1 + (area - 4) * 0.35;
  return 1 + (area - 1) * 0.6;
}

/**
 * A rough price for stamping `bp` onto open dry land, from the price tables alone (no world needed): for the
 * library cards. The exact price for a particular spot comes from `validateStamp`, which asks the game's own
 * previews. Free in Inf. Mana mode is not modelled here.
 */
export function stampCost(bp: Blueprint): StampCost {
  let total = ZERO_COST;
  for (const c of bp.cells) {
    if (c.road) {
      const def = ROAD_STYLE_DEFS[c.road.style];
      const bridge = c.road.bridgeKind !== undefined;
      total = addCost(total, {
        wood: bridge ? def.bridgeWoodCost : def.woodCost,
        stone: bridge ? def.bridgeStoneCost : def.stoneCost,
        gold: bridge ? def.bridgeGoldCost : def.goldCost,
        faith: 0,
      });
      if (!bridge) total = addCost(total, widenCost(def.defaultLevel, targetRoadLevel(c.road)));
    }
    if (c.rail) {
      const d = STRUCTURE_DEFS.rail_track;
      total = addCost(total, { wood: d.woodCost, stone: d.stoneCost, gold: d.goldCost, faith: 0 });
    }
    if (c.pipe) {
      const d = STRUCTURE_DEFS.aqueduct;
      total = addCost(total, { wood: d.woodCost, stone: d.stoneCost, gold: d.goldCost, faith: 0 });
    }
    if (c.building) {
      const d = STRUCTURE_DEFS[c.building.id];
      const m = lotCostMult(c.building);
      total = addCost(total, {
        wood: Math.round(d.woodCost * m),
        stone: Math.round(d.stoneCost * m),
        gold: Math.round(d.goldCost * m),
        faith: 0,
      });
    }
  }
  return total;
}

// -- validation -------------------------------------------------------------------------------------------------

export interface StampTileCheck {
  x: number;
  y: number;
  kind: ItemKind;
  label: string;
  /** True when this tile would be built (or is already exactly what the blueprint holds). */
  ok: boolean;
  /** True when the tile already matches the blueprint, so nothing would change and nothing is charged. */
  noop: boolean;
  /** Plain-language reason when `ok` is false. */
  reason?: string;
}

export interface StampItemCheck {
  item: StampItem;
  ok: boolean;
  noop: boolean;
  reason?: string;
  cost: StampCost;
}

export interface StampValidation {
  items: StampItemCheck[];
  tiles: StampTileCheck[];
  /** Tiles that would change. */
  okTiles: number;
  blockedTiles: number;
  /** Tiles that already match. */
  noopTiles: number;
  blockedReasons: SkipNote[];
  cost: StampCost;
  affordable: boolean;
  /** "Not enough gold ..." when `affordable` is false. */
  shortfall?: string;
  canStamp: boolean;
  /** Why `canStamp` is false. */
  reason?: string;
}

function groundProblem(t: Tile | undefined, civId: number, kind: ItemKind): string | null {
  if (!t) return 'That is off the edge of the map.';
  if (t.terrain === 'lava') return 'There is lava here.';
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return 'This land belongs to another city.';
  if (t.historic) return 'A protected historic building stands here.';
  if (t.elevatedDeck && kind !== 'zone') return 'An elevated road or rail line passes over this tile.';
  if (kind === 'building' || kind === 'pipe') {
    if (t.elevation <= 0 && !(kind === 'pipe' && (t.structure === 'bridge' || t.structure === 'rail_bridge'))) {
      return 'This is open water; it cannot be built on.';
    }
    if (t.elevation >= 3) return 'This is too steep: mountain slopes cannot be built on.';
  }
  if (kind === 'zone') {
    if (t.elevation <= 0) return 'This is open water; it cannot be zoned.';
    if (t.elevation > 3) return 'This is too steep to zone.';
  }
  if (kind === 'rail' && t.elevation <= 0 && t.structure !== 'none' && t.structure !== 'rail_bridge') {
    return 'Rail cannot cross what is built here.';
  }
  return null;
}

const OCCUPIED_MSG = 'Something is already built here. Clear it first.';

function isEmptyStructure(t: Tile): boolean {
  return t.structure === 'none' || t.structure === 'ruins';
}

/** Costs and legality of one item against the live world. Does not change the world (tool settings are restored). */
function checkItem(w: WorldState, item: StampItem, civId: number): StampItemCheck {
  const civ = w.getChosenCiv();
  const free = w.infiniteMana;
  const blocked = (reason: string): StampItemCheck => ({ item, ok: false, noop: false, reason, cost: ZERO_COST });
  const fine = (cost: StampCost, noop = false): StampItemCheck => ({ item, ok: true, noop, cost: noop ? ZERO_COST : cost });

  // Ground, ownership and protection first: those reasons are the clearest to read.
  for (const c of item.tiles) {
    const t = w.tiles[c.y]?.[c.x];
    // A water pipe runs under a cemetery; anything else would clear it.
    const problem = groundProblem(t, civId, item.kind) ?? (item.kind === 'pipe' ? null : cemeteryKeepReason(w.tiles, t));
    if (problem) return blocked(problem);
  }
  const t0 = w.tiles[item.tiles[0].y][item.tiles[0].x];

  if (item.kind === 'road' && item.road) {
    const road = item.road;
    const def = ROAD_STYLE_DEFS[road.style];
    if (!free && def.minEra > civ.era) return blocked(`${def.label} needs ${ERA_DEFS[def.minEra].name}.`);
    const target = targetRoadLevel(road);
    if (t0.structure === 'road' || t0.structure === 'bridge') {
      if (getEffectiveRoadStyle(t0) !== road.style) return blocked('A different kind of road is already here.');
      if (t0.structure === 'road' && t0.level < target) {
        return fine(free ? ZERO_COST : widenCost(t0.level, target));
      }
      return fine(ZERO_COST, true);
    }
    if (!isEmptyStructure(t0)) return blocked(OCCUPIED_MSG);
    const preview = withToolSetup(w, item.setup, () => w.previewToolDetails('civ_road', item.applyCoords));
    if (preview.validTiles <= 0) {
      return blocked(
        t0.elevation <= 0
          ? 'A bridge cannot be built here. Check the water and the age you are in.'
          : `${def.label} cannot be built here.`
      );
    }
    if (free) return fine(ZERO_COST);
    const bridge = t0.elevation <= 0;
    const mountain = !bridge && t0.elevation >= 3;
    const cost: StampCost = {
      wood: bridge ? def.bridgeWoodCost : def.woodCost,
      stone: (bridge ? def.bridgeStoneCost : def.stoneCost) + (mountain ? 4 : 0),
      gold: (bridge ? def.bridgeGoldCost : def.goldCost) + (mountain ? 3 : 0),
      faith: 0,
    };
    return fine(bridge ? cost : addCost(cost, widenCost(def.defaultLevel, target)));
  }

  if (item.kind === 'zone' && item.zone) {
    const z = item.zone;
    if (t0.zone === z.category && t0.zoneDensity === z.density && isEmptyStructure(t0)) return fine(ZERO_COST, true);
    if (!isEmptyStructure(t0)) return blocked(OCCUPIED_MSG);
    // Two copies of the tile: a single tile would bump the density of an existing zone instead of setting it.
    const twice = [item.applyCoords[0], item.applyCoords[0]];
    const preview = withToolSetup(w, item.setup, () => w.previewToolDetails(item.tool, twice));
    if (preview.validTiles <= 0) return blocked('This ground cannot be zoned.');
    return fine(ZERO_COST);
  }

  if (item.kind === 'rail') {
    // A level crossing is a road tile that already has its track.
    if (t0.structure === 'rail_track' || t0.structure === 'rail_bridge' || t0.hasRailCrossing) return fine(ZERO_COST, true);
    if (!isEmptyStructure(t0)) return blocked(OCCUPIED_MSG);
    const preview = withToolSetup(w, item.setup, () => w.previewToolDetails('civ_rail', item.applyCoords));
    if (preview.validTiles <= 0) return blocked('Rail track cannot be laid here.');
    return fine({ wood: preview.woodCost, stone: preview.stoneCost, gold: preview.goldCost, faith: preview.totalFaith });
  }

  if (item.kind === 'pipe') {
    if (t0.waterPipe || t0.structure === 'aqueduct') return fine(ZERO_COST, true);
    const preview = withToolSetup(w, item.setup, () => w.previewToolDetails('civ_aqueduct', item.applyCoords));
    if (preview.validTiles <= 0) return blocked('A water pipe cannot be laid here.');
    return fine({ wood: preview.woodCost, stone: preview.stoneCost, gold: preview.goldCost, faith: preview.totalFaith });
  }

  // Buildings
  const b = item.building!;
  const sdef = STRUCTURE_DEFS[b.id];
  if (!free && sdef.minEra > civ.era) return blocked(`${sdef.label} needs ${ERA_DEFS[sdef.minEra].name} (you are in ${ERA_DEFS[civ.era].name}).`);
  const same = item.tiles.every((c) => {
    const t = w.tiles[c.y][c.x];
    return t.structure === b.id && (t.multiTileOrigin ? t.multiTileOrigin.x === item.tiles[0].x && t.multiTileOrigin.y === item.tiles[0].y : item.tiles.length === 1);
  });
  if (same) return fine(ZERO_COST, true);
  for (const c of item.tiles) {
    if (!isEmptyStructure(w.tiles[c.y][c.x])) return blocked(OCCUPIED_MSG);
  }
  if (b.id === 'market') {
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = w.tiles[item.tiles[0].y + dy]?.[item.tiles[0].x + dx];
      if (n && n.elevation === 0) return blocked('A market beside the water becomes a dock. Place it one tile further inland.');
    }
  }
  const preview = withToolSetup(w, item.setup, () => w.previewToolDetails(item.tool, item.applyCoords));
  if (preview.validTiles <= 0) {
    const why = preview.label && preview.label !== 'Blocked' ? preview.label : `${sdef.label} cannot be built here`;
    return blocked(`${why.replace(/[.!]+$/, '')}.`);
  }
  return fine({ wood: preview.woodCost, stone: preview.stoneCost, gold: preview.goldCost, faith: preview.totalFaith });
}

function describeShortfall(w: WorldState, cost: StampCost): string | undefined {
  if (w.infiniteMana) return undefined;
  const civ = w.getChosenCiv();
  const lacks: string[] = [];
  if (cost.gold > civ.gold) lacks.push(`gold (needs ${cost.gold}, you have ${Math.floor(civ.gold)})`);
  if (cost.wood > civ.wood) lacks.push(`wood (needs ${cost.wood}, you have ${Math.floor(civ.wood)})`);
  if (cost.stone > civ.stone) lacks.push(`stone (needs ${cost.stone}, you have ${Math.floor(civ.stone)})`);
  if (cost.faith > w.faith) lacks.push(`faith (needs ${cost.faith}, you have ${Math.floor(w.faith)})`);
  return lacks.length ? `Not enough ${lacks.join(', ')}. Nothing was built.` : undefined;
}

/**
 * Check a stamp of `bp` with its top-left corner on `origin` against the live world, tile by tile, without
 * changing anything. The ghost preview colours its tiles from `tiles`; `applyStamp` uses the same answer.
 */
export function validateStamp(world: WorldState, bp: Blueprint, origin: Coord, civId: number): StampValidation {
  const items: StampItemCheck[] = [];
  const tiles: StampTileCheck[] = [];
  const reasons = new Map<string, number>();
  let cost = ZERO_COST;
  let okTiles = 0;
  let blockedTiles = 0;
  let noopTiles = 0;
  const wrongCiv = civId !== world.chosenCivId;

  for (const item of planStamp(bp, origin)) {
    const chk: StampItemCheck = wrongCiv
      ? { item, ok: false, noop: false, reason: 'Blueprints can only be stamped by the city you are playing.', cost: ZERO_COST }
      : checkItem(world, item, civId);
    items.push(chk);
    for (const c of item.tiles) {
      tiles.push({ x: c.x, y: c.y, kind: item.kind, label: item.label, ok: chk.ok, noop: chk.noop, ...(chk.reason ? { reason: chk.reason } : {}) });
    }
    const n = item.tiles.length;
    if (!chk.ok) {
      blockedTiles += n;
      reasons.set(chk.reason ?? 'Blocked.', (reasons.get(chk.reason ?? 'Blocked.') ?? 0) + n);
    } else if (chk.noop) {
      noopTiles += n;
    } else {
      okTiles += n;
      cost = addCost(cost, chk.cost);
    }
  }
  const blockedReasons = [...reasons.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
  const shortfall = describeShortfall(world, cost);
  const affordable = shortfall === undefined;
  let reason: string | undefined;
  if (okTiles === 0) reason = blockedReasons[0]?.reason ?? (noopTiles > 0 ? 'Everything in this blueprint is already here.' : 'This blueprint is empty.');
  else if (!affordable) reason = shortfall;
  return {
    items,
    tiles,
    okTiles,
    blockedTiles,
    noopTiles,
    blockedReasons,
    cost,
    affordable,
    ...(shortfall ? { shortfall } : {}),
    canStamp: okTiles > 0 && affordable,
    ...(reason ? { reason } : {}),
  };
}

// -- applying ---------------------------------------------------------------------------------------------------

export interface StampOptions {
  /** Refuse the whole stamp unless every tile can be built (default: build what fits, skip the rest). */
  requireAll?: boolean;
  /** Undo label (default "Blueprint: <name>"). */
  label?: string;
}

export interface StampResult {
  ok: boolean;
  /** Plain-language outcome for the player. */
  message: string;
  /** Tiles that were built or changed. */
  placedTiles: number;
  /** Tiles skipped because they were blocked. */
  blockedTiles: number;
  blockedReasons: SkipNote[];
  /** What the stamp actually cost (stockpile before minus after). */
  spent: StampCost;
}

function stocks(w: WorldState): StampCost {
  const c = w.getChosenCiv();
  return { wood: c.wood, stone: c.stone, gold: c.gold, faith: w.faith };
}

/** Place the blueprint as one edit. Charged once, undone in one step, refused before anything changes if unaffordable. */
export function applyStamp(
  world: WorldState,
  bp: Blueprint,
  origin: Coord,
  civId: number,
  opts: StampOptions = {}
): StampResult {
  const refuse = (message: string, v?: StampValidation): StampResult => ({
    ok: false,
    message,
    placedTiles: 0,
    blockedTiles: v?.blockedTiles ?? 0,
    blockedReasons: v?.blockedReasons ?? [],
    spent: ZERO_COST,
  });
  world.finishWorldTick(); // check and charge against a whole city, never half a tick
  const v = validateStamp(world, bp, origin, civId);
  if (v.okTiles === 0) return refuse(v.reason ?? 'Nothing can be built here.', v);
  if (opts.requireAll && v.blockedTiles > 0) {
    return refuse(`Part of this blueprint does not fit here: ${v.blockedReasons[0]?.reason ?? 'blocked'} Nothing was built.`, v);
  }
  if (!v.affordable) return refuse(v.shortfall ?? 'Not enough materials. Nothing was built.', v);

  const before = stocks(world);
  const good = v.items.filter((c) => c.ok && !c.noop).map((c) => c.item);
  const expected = good.reduce((n, it) => n + it.tiles.length, 0);

  const body = (): { placed: number; mismatches: number } => {
    let placed = 0;
    let mismatches = 0;
    const run = (tool: ToolId, setup: ToolSetup, coords: Coord[]): number => {
      if (coords.length === 0) return 0;
      return withToolSetup(world, setup, () => world.applyToolToTiles(tool, coords)).appliedCount;
    };

    // Roads: new tiles grouped by style and bridge design, then widened to the captured level.
    const roads = good.filter((it) => it.kind === 'road');
    const fresh = roads.filter((it) => {
      const t = world.tiles[it.tiles[0].y][it.tiles[0].x];
      return t.structure !== 'road' && t.structure !== 'bridge';
    });
    const groups = new Map<string, StampItem[]>();
    for (const it of fresh) {
      const key = `${it.road!.style}|${it.setup.bridgeKind ?? ''}`;
      const g = groups.get(key);
      if (g) g.push(it);
      else groups.set(key, [it]);
    }
    // Roads already there that only get wider count as built too, once their level has gone up.
    const freshRoads = new Set(fresh);
    const widenOnly = roads
      .filter((it) => !freshRoads.has(it))
      .map((it) => ({ tile: world.tiles[it.tiles[0].y][it.tiles[0].x], from: world.tiles[it.tiles[0].y][it.tiles[0].x].level }));
    for (const g of groups.values()) {
      placed += run('civ_road', g[0].setup, g.map((it) => it.applyCoords[0]));
    }
    for (let pass = 0; pass < MAX_UPGRADE_LEVEL; pass++) {
      const widenGroups = new Map<string, StampItem[]>();
      for (const it of roads) {
        const t = world.tiles[it.tiles[0].y][it.tiles[0].x];
        if (t.structure !== 'road' || getEffectiveRoadStyle(t) !== it.road!.style) continue;
        if (t.level >= targetRoadLevel(it.road!)) continue;
        const g = widenGroups.get(it.road!.style);
        if (g) g.push(it);
        else widenGroups.set(it.road!.style, [it]);
      }
      if (widenGroups.size === 0) break;
      let progressed = 0;
      for (const g of widenGroups.values()) {
        const n = run('civ_road', g[0].setup, g.map((it) => it.applyCoords[0]));
        progressed += n;
      }
      if (progressed === 0) break;
    }
    placed += widenOnly.filter((w) => w.tile.level > w.from).length;
    // One-way streets and bridges need the direction they ran in, which a lone click cannot know.
    for (const it of roads) {
      const t = world.tiles[it.tiles[0].y][it.tiles[0].x];
      const dir = it.road!.dir;
      if (dir === undefined || (t.structure !== 'road' && t.structure !== 'bridge')) continue;
      if (it.road!.style === 'one_way' || it.road!.style === 'highway' || t.structure === 'bridge') {
        if (t.roadDir !== dir) {
          t.roadDir = dir;
          world.markTileDirty(t.x, t.y);
        }
      }
    }

    const rails = good.filter((it) => it.kind === 'rail');
    placed += run('civ_rail', {}, rails.map((it) => it.applyCoords[0]));

    for (const it of good) {
      if (it.kind !== 'building') continue;
      const n = run(it.tool, it.setup, it.applyCoords);
      if (n > 0) {
        const t = world.tiles[it.tiles[0].y][it.tiles[0].x];
        if (t.structure === it.building!.id) placed += it.tiles.length;
        else mismatches++;
      }
    }

    const pipes = good.filter((it) => it.kind === 'pipe');
    placed += run('civ_aqueduct', {}, pipes.map((it) => it.applyCoords[0]));

    const zoneGroups = new Map<string, StampItem[]>();
    for (const it of good) {
      if (it.kind !== 'zone') continue;
      const key = `${it.tool}|${it.zone!.density}`;
      const g = zoneGroups.get(key);
      if (g) g.push(it);
      else zoneGroups.set(key, [it]);
    }
    for (const g of zoneGroups.values()) {
      const coords = g.map((it) => it.applyCoords[0]);
      // A lone tile would bump an existing zone's density by one instead of setting it; two copies set it exactly.
      placed += Math.min(g.length, run(g[0].tool, g[0].setup, coords.length === 1 ? [coords[0], coords[0]] : coords));
    }
    return { placed, mismatches };
  };

  const label = opts.label ?? `Blueprint: ${bp.name}`;
  const { result, kept } = world.runAsOneEdit(label, body, (r) => r.placed > 0 && (!opts.requireAll || r.placed >= expected));
  if (!kept) {
    return refuse(
      result.placed > 0
        ? 'Not everything could be built here, so nothing was built.'
        : 'The game would not place any of it here. Nothing was built.',
      v
    );
  }
  const after = stocks(world);
  const spent: StampCost = {
    wood: Math.max(0, before.wood - after.wood),
    stone: Math.max(0, before.stone - after.stone),
    gold: Math.max(0, before.gold - after.gold),
    faith: Math.max(0, before.faith - after.faith),
  };
  const skippedNote =
    v.blockedTiles > 0 ? ` ${plural(v.blockedTiles, 'tile')} could not be built: ${v.blockedReasons[0]?.reason ?? 'blocked'}` : '';
  const shortNote = result.placed < expected ? ` ${expected - result.placed} more could not be placed.` : '';
  return {
    ok: true,
    message: `Stamped ${plural(result.placed, 'tile')} of "${bp.name}".${skippedNote}${shortNote}`,
    placedTiles: result.placed,
    blockedTiles: v.blockedTiles,
    blockedReasons: v.blockedReasons,
    spent,
  };
}

/** One-line description of a validation for the banner under the cursor. */
export function describeValidation(v: StampValidation): string {
  if (v.canStamp) {
    const bits = [`${plural(v.okTiles, 'tile')} to build`];
    if (v.blockedTiles > 0) bits.push(`${v.blockedTiles} blocked`);
    return bits.join(', ');
  }
  return v.reason ?? 'Cannot stamp here.';
}

/**
 * What of `bp` a stamp at `origin` has still to build, going by `after`, a check made once the rest was built: the
 * same size and offsets, with what now stands left out. `bp` itself when nothing of it stands, null when all of it does.
 */
export function unbuiltBlueprint(bp: Blueprint, origin: Coord, after: StampValidation): Blueprint | null {
  const missing = after.items.filter((c) => !c.ok || !c.noop);
  if (missing.length === after.items.length) return bp;
  const cells = new Map<number, BlueprintCell>();
  for (const { item } of missing) {
    const dx = item.tiles[0].x - origin.x;
    const dy = item.tiles[0].y - origin.y;
    const k = dy * bp.width + dx;
    const cell = cells.get(k) ?? { dx, dy };
    cells.set(k, cell);
    if (item.road) cell.road = { ...item.road };
    else if (item.zone) cell.zone = { ...item.zone };
    else if (item.building) cell.building = { ...item.building };
    else if (item.kind === 'rail') cell.rail = true;
    else cell.pipe = true;
  }
  if (cells.size === 0) return null;
  return { ...cloneBlueprint(bp), cells: [...cells.values()].sort(byPosition) };
}
