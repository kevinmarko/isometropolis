import { cachedShowcaseWorld } from './helpers/fastWorldClone.ts';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';
import {
  centerCameraOnTile,
  screenToTileElevated,
  tileToScreenElevated,
} from '../render/isoMath.ts';
import { FollowCamController } from '../render/followCam.ts';
import { computeLightingRig } from '../render/lighting.ts';
import { renderMinimap } from '../render/minimap.ts';
import { renderWorld } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { buildBuildingsChunk } from '../render3d/buildings3d.ts';
import type { ChunkBatches, ChunkBuildContext, ChunkBuilder } from '../render3d/chunkTypes.ts';
import {
  BRIDGE_DECK_Y,
  CHUNK,
  CHUNKS_PER_SIDE,
  HIGHWAY_DECK_H,
  WATER_Y,
  groundHeightAt,
} from '../render3d/coords3d.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { syncIsoCamera } from '../render3d/isoCamera.ts';
import { Renderer3D } from '../render3d/renderer3d.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';
import {
  BRIDGE_KIND_ORDER,
  ROAD_STYLE_DEFS,
  STRUCTURE_DEFS,
  getFixedMultiTileDims,
  getMultiTileSize,
  isMultiTile2x2,
  isMultiTilePrimary,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { SHOWCASE_OFFSET } from '../sim/showcaseCity.ts';
import {
  MAP_SIZE,
  TILE_H,
  type BridgeKind,
  type CameraRotation,
  type CameraState,
  type DistrictArchTheme,
  type EraId,
  type MapPreset,
  type OverlayMode,
  type RoadStyle,
  type Season,
  type StructureType,
  type TerrainType,
  type Tile,
  type WorldSnapshot,
} from '../types.ts';

// ---------------------------------------------------------------------------
// Compile-Time Exhaustive Enum Inventories (Zero Gaps Allowed)
// ---------------------------------------------------------------------------

const STRUCTURE_EXHAUSTIVE: Record<StructureType, true> = {
  none: true,
  road: true,
  bridge: true,
  town_hall: true,
  house: true,
  townhouse: true,
  villa: true,
  apartment: true,
  farm: true,
  lumber_camp: true,
  mine: true,
  workshop: true,
  warehouse: true,
  factory: true,
  shrine: true,
  market: true,
  tavern: true,
  bank: true,
  emporium: true,
  dock: true,
  barracks: true,
  watchtower: true,
  citadel: true,
  sea_fort: true,
  wonder: true,
  ruins: true,
  wall: true,
  gate: true,
  aqueduct: true,
  granary: true,
  hospital: true,
  academy: true,
  forge: true,
  amphitheater: true,
  mage_tower: true,
  airdock: true,
  park: true,
  power_plant: true,
  transit_depot: true,
  metro_station: true,
  fire_station: true,
  police_station: true,
  recycling_center: true,
  school: true,
  high_school: true,
  university: true,
  office_tower: true,
  quay: true,
  pedestrian_street: true,
  stadium: true,
  opera_house: true,
  botanical_dome: true,
  rail_track: true,
  rail_bridge: true,
  train_station: true,
  mayors_manor: true,
  grand_central: true,
  stock_exchange: true,
  spaceport: true,
  ferry_terminal: true,
  cargo_seaport: true,
  canal: true,
  drawbridge: true,
  solar_colossus: true,
  poseidon_harbor: true,
  titan_foundry: true,
  world_tree_sanctum: true,
  parking_garage: true,
  freight_depot: true,
  transit_portal: true,
  roundabout: true,
  toll_booth: true,
  highway_ramp: true,
  highway_interchange: true,
  substation: true,
  courthouse: true,
  post_office: true,
  war_memorial: true,
  museum: true,
  lighthouse: true,
  cathedral: true,
  observation_tower: true,
  service_plaza: true,
  gas_plant: true,
  wind_turbine: true,
  solar_farm: true,
  nuclear_plant: true,
  water_well: true,
  water_pump: true,
  water_tower: true,
  water_treatment: true,
  sewage_outfall: true,
  sewage_plant: true,
  landfill: true,
  incinerator: true,
  compost_yard: true,
  plasma_gasifier: true,
  library: true,
  campus_dorm: true,
  science_hall: true,
  campus_quad: true,
  campus_field: true,
  student_union: true,
  lecture_hall: true,
  campus_chapel: true,
  jazz_club: true,
  izakaya_alley: true,
  rooftop_bar: true,
  karaoke_tower: true,
  nightclub: true,
  cabaret_theater: true,
  night_market: true,
  neon_casino: true,
  pool_hall: true,
  card_room: true,
  gay_bar: true,
  naturist_camp: true,
  arena: true,
  art_museum: true,
  natural_history_museum: true,
  bistro: true,
  grocer: true,
  taproom: true,
  cocktail_bar: true,
  boutique_arcade: true,
  department_store: true,
  food_plant: true,
  brewery: true,
  furniture_mill: true,
  textile_plant: true,
  electronics_plant: true,
  business_park: true,
  showroom: true,
  data_center: true,
  logistics_hub: true,
  pharma_lab: true,
  auto_plant: true,
  campsite: true,
  beach_resort: true,
  zoo: true,
  theme_park_gate: true,
  roller_coaster: true,
  ferris_wheel: true,
  water_park: true,
  theme_plaza: true,
  regional_airport: true,
  international_airport: true,
  cruise_terminal: true,
  tour_bus_depot: true,
  grand_hotel: true,
  // [feat-aviation]
  airfield: true,
  control_tower: true,
  air_terminal: true,
  hangar: true,
  jet_bridge: true,
  // [/feat-aviation]
  // [feat-city-gameplay-infra]
  canal_footbridge: true,
  water_taxi_stop: true,
  seawall: true,
  flood_dam: true,
  cargo_quay: true,
  gantry_crane: true,
  rail_transfer_yard: true,
  container_yard: true,
  cruise_pier: true,
  steel_mill: true,
  semiconductor_fab: true,
  offshore_wind: true,
  heliostat_tower: true,
  battery_park: true,
  eco_arcology: true,
  loft_apartments: true,
  gallery_loft: true,
  craft_market: true,
  reserve_lodge: true,
  nature_boardwalk: true,
  wildlife_enclosure: true,
  coastal_aquarium: true,
  shore_boardwalk: true,
  arcade_pier: true,
  marina_berth: true,
  yacht_club: true,
  coal_mine: true, // [feat-resource-deposits]
  oil_derrick: true, // [feat-resource-deposits-oil]
  refinery: true, // +1 [feat-resource-deposits-oil]
  hunting_lodge: true, // +1 [feat-resource-deposits-fish-game]
  // [/feat-city-gameplay-infra]
  gondola_station: true,
  funicular_station: true,
  grand_central_hall: true,
  bike_share_dock: true,
  cemetery: true,
  crematorium: true,
  homeless_shelter: true,
  mayors_statue: true,
  neighborhood_clinic: true,
  medical_research_center: true,
  emergency_ops_center: true,
  fire_aviation_base: true,
  police_hq: true,
  ski_resort: true,
  thermal_spa: true,
  hilltop_observatory: true,
  broadcast_tower: true,
  embassy: true,
  convention_center: true,
  vineyard: true,
  orchard: true,
  fishery_cannery: true,
  vertical_farm: true,
  desalination_plant: true,
  tidal_surge_barrier: true,
  fusion_reactor: true,
  cinema: true,
  aquatics_center: true,
  public_bathhouse: true,
  botanical_conservatory: true,
  sovereign_monument: true,
  fishing_wharf: true,
  cannery: true,
  commemorative_plaza: true,
  hydro_dam: true,
  shophouse: true,
  mixed_block: true,
  mixed_tower: true,
  hospital_ambulance_bay: true,
  hospital_research_wing: true,
  hospital_helipad: true,
  school_sports_field: true,
  school_library_annex: true,
  fire_extra_bay: true,
  fire_hazmat_unit: true,
  landfill_sorting_plant: true,
  transit_hub: true,
  ferry_transit_hub: true,
  sawmill: true,
  paper_mill: true,
  ore_extractor: true,
  grand_bakery: true,
  printing_press_works: true,
  mega_gigafactory: true,
  cell_tower: true,
  fiber_hub: true,
  prison: true,
  rehab_center: true,
  early_warning_radar: true,
  tsunami_buoy: true,
  emergency_shelter: true,
};

const ALL_STRUCTURES = Object.keys(STRUCTURE_EXHAUSTIVE) as StructureType[];
const NON_NONE_STRUCTURES = ALL_STRUCTURES.filter((s) => s !== 'none');

const ROAD_STYLE_EXHAUSTIVE: Record<RoadStyle, true> = {
  street: true,
  dirt: true,
  cobble: true,
  one_way: true,
  tree_avenue: true,
  bike_green: true,
  bus_tram: true,
  bus_lane: true,
  avenue_4lane: true,
  highway: true,
  highway_elevated: true,
};
const ALL_ROAD_STYLES = Object.keys(ROAD_STYLE_EXHAUSTIVE) as RoadStyle[];

const BRIDGE_KIND_EXHAUSTIVE: Record<BridgeKind, true> = {
  wooden_trestle: true,
  covered_bridge: true,
  causeway: true,
  stone_arch: true,
  drawbridge: true,
  steel_truss: true,
  steel_arch: true,
  cantilever_truss: true,
  suspension: true,
  cable_stayed: true,
  tied_arch: true, // [feat-infra-lighting]
};
const ALL_BRIDGE_KINDS = Object.keys(BRIDGE_KIND_EXHAUSTIVE) as BridgeKind[];

const ARCH_THEME_EXHAUSTIVE: Record<DistrictArchTheme, true> = {
  auto_era: true,
  classical_mediterranean: true,
  brick_art_deco: true,
  glass_metropolis: true,
  living_pantheon: true,
  nyc_brownstone: true,
  parisian_haussmann: true,
  tokyo_modern: true,
  nordic_timber: true,
  london_victorian: true,
  venetian_waterfront: true,
  neo_seoul_cyberpunk: true,
  hong_kong_kowloon: true,
  chicago_prairie: true,
  gulf_arabesque: true,
  latin_colonial: true,
  dutch_canal: true,
  ottoman_bosphorus: true,
};
const ALL_ARCH_THEMES = Object.keys(ARCH_THEME_EXHAUSTIVE) as DistrictArchTheme[];

const OVERLAY_MODE_EXHAUSTIVE: Record<OverlayMode, true> = {
  none: true,
  realms: true,
  zoning: true,
  fertility: true,
  resources: true,
  faith: true,
  threats: true,
  civic: true,
  trade: true,
  traffic: true,
  land_value: true,
  utilities: true,
  noise: true,
  services: true,
  network_gaps: true,
  tourism: true,
  defense: true,
};
const ALL_OVERLAY_MODES = Object.keys(OVERLAY_MODE_EXHAUSTIVE) as OverlayMode[];

const WATER_STRUCTURES = new Set<StructureType>(['bridge', 'rail_bridge', 'canal', 'canal_footbridge', 'drawbridge']);

// ---------------------------------------------------------------------------
// Deterministic Snapshot Cache, Fixture Builders & Strict Mock Canvas2D
// ---------------------------------------------------------------------------

const SNAP_CACHE = new Map<string, WorldSnapshot>();

function createIsolatedWorld(preset: MapPreset = 'living_pantheon', seed = 2026): WorldState {
  const key = `${preset}:${seed}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed);
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const w = new WorldState(preset, seed, true);
  w.restoreFromSnapshot(snap, true);
  for (const c of w.civs) c.autoBuild = false;
  return w;
}

function clearMap(
  world: WorldState,
  terrain: TerrainType = 'sand',
  elev: 0 | 1 | 2 | 3 | 4 = 1
): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = terrain;
      t.moisture = elev === 0 ? 100 : 20;
      t.fertility = 50;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = 1;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 3;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.blessedTimer = 0;
      t.plagueTimer = 0;
      t.onFire = 0;
      t.lavaAge = 0;
      t.variant = 0;
      t.districtId = null;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.manualStopKind = undefined;
      t.tollFee = undefined;
      t.roadCondition = undefined;
      t.isTunnel = false;
      t.hasBusStop = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.drawbridgeOpen = false;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.powered = false;
      t.watered = false;
      t.roadConnected = false;
      t.missingUtility = 'none';
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.retailStock = 0;
      t.historic = false;
      t.breached = false;
      t.blockaded = false;
      t.trafficLoad = 0;
      t.landValue = 0;
      t.pollution = 0;
      t.transitCoverage = 0;
      t.fireCoverage = false;
      t.safetyCoverage = false;
      t.sanitationCoverage = false;
      t.educationAccess = 0;
      t.transferHub = false;
      t.roadWithin4 = false;
      t.dirFlow = undefined;
      t.noiseLevel = 0;
      t.bottleneckDelaySec = 0;
      t.hasWaterfall = undefined;
      t.parkingOccupancyPct = undefined;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.markAllRenderDirty();
}

function placeStructureFixture(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType
): Tile {
  const dims =
    getFixedMultiTileDims(st) ??
    (isMultiTile2x2(st) || st === 'grand_central'
      ? { w: 2, h: 2 }
      : st === 'highway_interchange'
        ? { w: 4, h: 4 }
        : { w: 1, h: 1 });
  const isWater = WATER_STRUCTURES.has(st);

  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      const t = world.tiles[ty][tx];
      t.elevation = isWater ? 0 : 1;
      t.terrain = isWater ? 'water' : 'grass';
      t.moisture = isWater ? 100 : 20;
      t.ownerCivId = 1;
      t.structure = st;
      t.structureEra = Math.max(STRUCTURE_DEFS[st].minEra, 4) as EraId;
      t.level = 2;
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.multiTileOrigin = dims.w * dims.h > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = dims.w * dims.h > 1 ? { w: dims.w, h: dims.h } : null;
      if (st === 'road' || st === 'bridge' || st === 'drawbridge') {
        t.roadStyle = 'street';
        t.roadDir = 2;
      }
      if (st === 'bridge') t.bridgeKind = 'suspension';
      if (st === 'rail_bridge') t.bridgeKind = 'stone_arch';
      if (st === 'highway_interchange') {
        t.elevatedDeck = { kind: 'highway', interchangeId: 1, roadDir: 4 };
      }
      if (st === 'highway_ramp') {
        t.elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
      }
      if (st === 'metro_station' || st === 'grand_central') {
        t.subwayTunnel = true;
        t.hasSubwayStation = true;
      }
      if (st === 'aqueduct') t.waterPipe = true;
    }
  }
  return world.tiles[oy][ox];
}

function makeBatches(): ChunkBatches {
  return {
    solid: new GeoBatch(),
    emissive: new GeoBatch(),
    glass: new GeoBatch(),
    metal: new GeoBatch(),
    ground: new GeoBatch(),
    water: new GeoBatch(),
  };
}

function makeCtx(
  world: WorldState,
  mesh: TerrainMeshCache,
  cx: number,
  cy: number,
  season: Season = 'Summer'
): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season,
    batches: makeBatches(),
  };
}

function batchVertSum(b: ChunkBatches): number {
  return (
    b.solid.vertexCount +
    b.emissive.vertexCount +
    b.glass.vertexCount +
    b.metal.vertexCount +
    b.ground.vertexCount +
    b.water.vertexCount
  );
}

function assertValidBatch(batch: GeoBatch, label: string): void {
  expect(batch.pos.length, `${label}: nor length`).toBe(batch.nor.length);
  expect(batch.pos.length, `${label}: col length`).toBe(batch.col.length);
  expect(batch.pos.length % 9, `${label}: whole triangles`).toBe(0);
  expect(batch.emis.length, `${label}: emis length`).toBe(batch.vertexCount);

  let nonFinitePos = 0;
  let nonFiniteNor = 0;
  let invalidCol = 0;
  let invalidNormalLen = 0;
  let nonFiniteEmis = 0;

  for (let i = 0; i < batch.pos.length; i++) {
    if (!Number.isFinite(batch.pos[i])) nonFinitePos++;
    if (!Number.isFinite(batch.nor[i])) nonFiniteNor++;
    const c = batch.col[i];
    if (!Number.isFinite(c) || c < -1e-4 || c > 1.001) invalidCol++;
  }
  for (let t = 0; t < batch.pos.length; t += 9) {
    const ax = batch.pos[t], ay = batch.pos[t + 1], az = batch.pos[t + 2];
    const bx = batch.pos[t + 3], by = batch.pos[t + 4], bz = batch.pos[t + 5];
    const cx = batch.pos[t + 6], cy = batch.pos[t + 7], cz = batch.pos[t + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    for (let v = 0; v < 3; v++) {
      const ni = t + v * 3;
      const len = Math.hypot(batch.nor[ni], batch.nor[ni + 1], batch.nor[ni + 2]);
      if (area2 > 1e-8) {
        if (!(len > 0.99 && len < 1.01)) invalidNormalLen++;
      } else if (!(len < 1.01)) {
        invalidNormalLen++;
      }
    }
  }
  for (let i = 0; i < batch.emis.length; i++) {
    if (!Number.isFinite(batch.emis[i])) nonFiniteEmis++;
  }

  expect(nonFinitePos, `${label}: non-finite pos`).toBe(0);
  expect(nonFiniteNor, `${label}: non-finite nor`).toBe(0);
  expect(invalidCol, `${label}: invalid col`).toBe(0);
  expect(invalidNormalLen, `${label}: invalid normal length`).toBe(0);
  expect(nonFiniteEmis, `${label}: non-finite emis`).toBe(0);

  if (batch.vertexCount > 0) {
    const geom = batch.toGeometry();
    expect(geom, `${label}: toGeometry`).not.toBeNull();
    if (geom) {
      expect(Number.isFinite(geom.boundingSphere?.radius ?? NaN)).toBe(true);
      expect(Number.isFinite(geom.boundingBox?.min.x ?? NaN)).toBe(true);
      expect(Number.isFinite(geom.boundingBox?.max.y ?? NaN)).toBe(true);
      geom.dispose();
    }
  }
}

function assertValidBatches(batches: ChunkBatches, label: string): void {
  assertValidBatch(batches.solid, `${label}/solid`);
  assertValidBatch(batches.emissive, `${label}/emissive`);
  assertValidBatch(batches.glass, `${label}/glass`);
  assertValidBatch(batches.metal, `${label}/metal`);
  assertValidBatch(batches.ground, `${label}/ground`);
  assertValidBatch(batches.water, `${label}/water`);
}

function invokeDynamicUpdate(
  dyn: DynamicLayer3D,
  state: WorldState,
  dt: number,
  timeSec: number,
  dayTime: number,
  target: THREE.Vector3,
  cullR: number,
  nightFactor: number
): void {
  // Support both baseline 5-arg placeholder signature and PROJECT.md Contract 4 7-arg signature
  const fn = dyn.update as unknown as (...args: unknown[]) => void;
  if (dyn.update.length >= 6) {
    fn.call(dyn, state, dt, timeSec, dayTime, target, cullR, nightFactor);
  } else {
    fn.call(dyn, state, timeSec, nightFactor, target, cullR);
  }
}

interface StrictMockCanvas {
  ctx: CanvasRenderingContext2D;
  saveDepth: number;
  minSaveDepth: number;
  nonFiniteArgs: string[];
  negativeRadii: string[];
  clearRectCalls: Array<[number, number, number, number]>;
  fillRectCalls: Array<[number, number, number, number]>;
  linearGradCalls: number;
  ellipseCalls: number;
  arcCalls: number;
  fillCalls: number;
  strokeCalls: number;
  fillTextStrings: string[];
  reset: () => void;
}

function createStrictMockCanvas2D(): StrictMockCanvas {
  const alphaStack: number[] = [];
  let curAlpha = 1;
  let curFill: unknown = '#000000';
  let curStroke: unknown = '#000000';

  const stats: StrictMockCanvas = {
    ctx: null as unknown as CanvasRenderingContext2D,
    saveDepth: 0,
    minSaveDepth: 0,
    nonFiniteArgs: [],
    negativeRadii: [],
    clearRectCalls: [],
    fillRectCalls: [],
    linearGradCalls: 0,
    ellipseCalls: 0,
    arcCalls: 0,
    fillCalls: 0,
    strokeCalls: 0,
    fillTextStrings: [],
    reset: () => {
      stats.saveDepth = 0;
      stats.minSaveDepth = 0;
      stats.nonFiniteArgs.length = 0;
      stats.negativeRadii.length = 0;
      stats.clearRectCalls.length = 0;
      stats.fillRectCalls.length = 0;
      stats.linearGradCalls = 0;
      stats.ellipseCalls = 0;
      stats.arcCalls = 0;
      stats.fillCalls = 0;
      stats.strokeCalls = 0;
      stats.fillTextStrings.length = 0;
      alphaStack.length = 0;
      curAlpha = 1;
      (stats.ctx as unknown as Record<string, unknown>).globalAlpha = 1;
    },
  };

  const checkNums = (fn: string, ...nums: number[]) => {
    for (let i = 0; i < nums.length; i++) {
      if (!Number.isFinite(nums[i])) {
        stats.nonFiniteArgs.push(`${fn}[${i}]=${String(nums[i])}`);
      }
    }
  };
  const makeGrad = () => ({ addColorStop: () => {} });

  const stub: Record<string, unknown> = {
    canvas: { width: 1280, height: 720 },
    get fillStyle() {
      return curFill;
    },
    set fillStyle(v: unknown) {
      curFill = v;
    },
    get strokeStyle() {
      return curStroke;
    },
    set strokeStyle(v: unknown) {
      curStroke = v;
    },
    get globalAlpha() {
      return curAlpha;
    },
    set globalAlpha(v: number) {
      if (!Number.isFinite(v)) stats.nonFiniteArgs.push(`globalAlpha=${String(v)}`);
      curAlpha = v;
    },
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    lineDashOffset: 0,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    save: () => {
      stats.saveDepth++;
      alphaStack.push(curAlpha);
    },
    restore: () => {
      stats.saveDepth--;
      if (stats.saveDepth < stats.minSaveDepth) stats.minSaveDepth = stats.saveDepth;
      if (alphaStack.length > 0) curAlpha = alphaStack.pop()!;
    },
    beginPath: () => {},
    closePath: () => {},
    moveTo: (x: number, y: number) => checkNums('moveTo', x, y),
    lineTo: (x: number, y: number) => checkNums('lineTo', x, y),
    quadraticCurveTo: (cx: number, cy: number, x: number, y: number) =>
      checkNums('quadraticCurveTo', cx, cy, x, y),
    bezierCurveTo: (c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number) =>
      checkNums('bezierCurveTo', c1x, c1y, c2x, c2y, x, y),
    arc: (x: number, y: number, r: number, s: number, e: number) => {
      stats.arcCalls++;
      checkNums('arc', x, y, r, s, e);
      if (r < 0) stats.negativeRadii.push(`arc r=${r}`);
    },
    ellipse: (x: number, y: number, rx: number, ry: number, rot: number, s: number, e: number) => {
      stats.ellipseCalls++;
      checkNums('ellipse', x, y, rx, ry, rot, s, e);
      if (rx < 0 || ry < 0) stats.negativeRadii.push(`ellipse rx=${rx},ry=${ry}`);
    },
    rect: (x: number, y: number, w: number, h: number) => checkNums('rect', x, y, w, h),
    roundRect: (x: number, y: number, w: number, h: number, r?: number) => {
      checkNums('roundRect', x, y, w, h, ...(r !== undefined ? [r] : []));
      if (r !== undefined && r < 0) stats.negativeRadii.push(`roundRect r=${r}`);
    },
    fillRect: (x: number, y: number, w: number, h: number) => {
      checkNums('fillRect', x, y, w, h);
      stats.fillRectCalls.push([x, y, w, h]);
    },
    strokeRect: (x: number, y: number, w: number, h: number) => checkNums('strokeRect', x, y, w, h),
    clearRect: (x: number, y: number, w: number, h: number) => {
      checkNums('clearRect', x, y, w, h);
      stats.clearRectCalls.push([x, y, w, h]);
    },
    fill: () => {
      stats.fillCalls++;
    },
    stroke: () => {
      stats.strokeCalls++;
    },
    clip: () => {},
    translate: (x: number, y: number) => checkNums('translate', x, y),
    rotate: (a: number) => checkNums('rotate', a),
    scale: (x: number, y: number) => checkNums('scale', x, y),
    setTransform: () => {},
    setLineDash: (segs: number[]) => {
      for (const s of segs) checkNums('setLineDash', s);
    },
    fillText: (txt: string, x: number, y: number) => {
      checkNums('fillText', x, y);
      stats.fillTextStrings.push(txt);
    },
    strokeText: (_txt: string, x: number, y: number) => checkNums('strokeText', x, y),
    measureText: (txt: string) => ({ width: (txt?.length ?? 0) * 6.5 }),
    createLinearGradient: (x0: number, y0: number, x1: number, y1: number) => {
      stats.linearGradCalls++;
      checkNums('createLinearGradient', x0, y0, x1, y1);
      return makeGrad();
    },
    createRadialGradient: (x0: number, y0: number, r0: number, x1: number, y1: number, r1: number) => {
      checkNums('createRadialGradient', x0, y0, r0, x1, y1, r1);
      if (r0 < 0 || r1 < 0) stats.negativeRadii.push(`createRadialGradient r0=${r0},r1=${r1}`);
      return makeGrad();
    },
  };

  stats.ctx = stub as unknown as CanvasRenderingContext2D;
  return stats;
}

beforeAll(() => {
  createIsolatedWorld('living_pantheon', 2026);
}, 30_000);

// ---------------------------------------------------------------------------
// TIER 1: Parameterized & Isolated Feature Coverage
// ---------------------------------------------------------------------------

describe('Tier 1 — StructureType × 186 Exhaustive 3D Partition & Multi-Tile Ownership', () => {
  it('enforces exact 246 StructureType values and emits 0 non-terrain verts for "none"', () => {
    expect(ALL_STRUCTURES).toHaveLength(246); // +24 [origin/main] +5 [roadmap] +3 [feat-mixed-use-zoning] +8 [feat-service-extensions] +2 [feat-transit-hubs] +6 [modular-industry] +4 [telecom-corrections] +3 [disaster-prep]
    expect(NON_NONE_STRUCTURES).toHaveLength(245);

    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const ctxRoads = makeCtx(world, mesh, 1, 1);
    const ctxBldgs = makeCtx(world, mesh, 1, 1);
    const ctxVeg = makeCtx(world, mesh, 1, 1);
    const ctxWater = makeCtx(world, mesh, 1, 1);

    buildRoadsChunk(ctxRoads);
    buildBuildingsChunk(ctxBldgs);
    buildVegetationChunk(ctxVeg);
    buildWaterChunk(ctxWater);

    expect(batchVertSum(ctxRoads.batches)).toBe(0);
    expect(batchVertSum(ctxBldgs.batches)).toBe(0);
    expect(batchVertSum(ctxVeg.batches)).toBe(0);
    expect(batchVertSum(ctxWater.batches)).toBe(0);
  });

  it.each(NON_NONE_STRUCTURES)(
    'StructureType "%s" emits finite non-empty geometry with zero roads3d/buildings3d double-draw',
    (st) => {
      const world = createIsolatedWorld();
      clearMap(world, 'sand', 1);
      placeStructureFixture(world, 20, 20, st);
      world.markAllRenderDirty();

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const ctxRoads = makeCtx(world, mesh, 1, 1);
      const ctxBldgs = makeCtx(world, mesh, 1, 1);
      const ctxVeg = makeCtx(world, mesh, 1, 1);
      const ctxWater = makeCtx(world, mesh, 1, 1);

      buildRoadsChunk(ctxRoads);
      buildBuildingsChunk(ctxBldgs);
      buildVegetationChunk(ctxVeg);
      buildWaterChunk(ctxWater);

      assertValidBatches(ctxRoads.batches, `${st}:roads`);
      assertValidBatches(ctxBldgs.batches, `${st}:buildings`);
      assertValidBatches(ctxVeg.batches, `${st}:vegetation`);
      assertValidBatches(ctxWater.batches, `${st}:water`);

      const roadsVerts = batchVertSum(ctxRoads.batches);
      const bldgsVerts = batchVertSum(ctxBldgs.batches);
      const vegVerts = batchVertSum(ctxVeg.batches);

      // Zero double-draw between roads3d and buildings3d
      expect(roadsVerts > 0 && bldgsVerts > 0, `${st}: double-drawn by both roads3d and buildings3d`).toBe(false);
      // Every non-'none' structure must emit non-empty geometry (no unimplemented skips)
      expect(roadsVerts + bldgsVerts + vegVerts, `${st}: emitted 0 structure vertices`).toBeGreaterThan(0);
    }
  );

  it.each(['freight_depot', 'cargo_seaport', 'grand_central', 'solar_colossus', 'world_tree_sanctum', 'highway_interchange'] as const)(
    'multi-tile "%s" straddling chunk boundary (15,15) emits ONLY on primary chunk (0,0)',
    (st) => {
      const world = createIsolatedWorld();
      clearMap(world, 'sand', 1);
      placeStructureFixture(world, 15, 15, st);
      world.markAllRenderDirty();

      // Enforce non-vacuous straddling across chunk boundaries
      expect(world.tiles[15][16].structure).toBe(st);
      expect(isMultiTilePrimary(world.tiles[15][16])).toBe(false);
      if (st !== 'freight_depot') {
        expect(world.tiles[16][16].structure).toBe(st);
        expect(isMultiTilePrimary(world.tiles[16][16])).toBe(false);
      }

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const builder: ChunkBuilder = st === 'highway_interchange' ? buildRoadsChunk : buildBuildingsChunk;

      const c00 = makeCtx(world, mesh, 0, 0);
      const c10 = makeCtx(world, mesh, 1, 0);
      const c01 = makeCtx(world, mesh, 0, 1);
      const c11 = makeCtx(world, mesh, 1, 1);

      builder(c00);
      builder(c10);
      builder(c01);
      builder(c11);

      expect(batchVertSum(c00.batches)).toBeGreaterThan(0);
      expect(batchVertSum(c10.batches)).toBe(0);
      expect(batchVertSum(c01.batches)).toBe(0);
      expect(batchVertSum(c11.batches)).toBe(0);
    }
  );
});

describe('Tier 1 — RoadStyle × 10, BridgeKind × 6, Elevated Decks & Tunnel Portals', () => {
  it('ROAD_STYLE_DEFS covers all 11 RoadStyle keys including highway_elevated', () => {
    expect(ALL_ROAD_STYLES).toHaveLength(11);
    for (const style of ALL_ROAD_STYLES) {
      expect(ROAD_STYLE_DEFS[style]).toBeDefined();
    }
  });

  it.each(ALL_ROAD_STYLES)('RoadStyle "%s" emits finite non-empty road geometry', (style) => {
    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);
    for (let dx = 0; dx < 3; dx++) {
      const t = placeStructureFixture(world, 18 + dx, 20, 'road');
      t.roadStyle = style;
      t.roadDir = 2;
      if (style === 'highway_elevated') {
        t.elevatedDeck = { kind: 'highway', roadDir: 2 };
      }
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx);

    assertValidBatches(ctx.batches, `roadStyle:${style}`);
    expect(batchVertSum(ctx.batches)).toBeGreaterThan(0);

    if (style === 'highway_elevated') {
      const gY = groundHeightAt(mesh, world.tiles, 19.5, 20.5);
      const allPos = [...ctx.batches.ground.pos, ...ctx.batches.solid.pos];
      let maxY = -Infinity;
      for (let i = 1; i < allPos.length; i += 3) {
        if (allPos[i] > maxY) maxY = allPos[i];
      }
      expect(maxY).toBeGreaterThanOrEqual(gY + HIGHWAY_DECK_H - 0.05);
    }
  });

  it.each(ALL_BRIDGE_KINDS)('BridgeKind "%s" emits finite non-empty bridge geometry at BRIDGE_DECK_Y', (kind) => {
    expect(BRIDGE_KIND_ORDER).toHaveLength(11); // [feat-infra-lighting] tied_arch added (was 10)
    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);
    for (let dx = 0; dx < 3; dx++) {
      const t = placeStructureFixture(world, 18 + dx, 20, 'bridge');
      t.bridgeKind = kind;
      t.roadStyle = 'street';
      t.roadDir = 2;
      t.bridgeGroupId = 7;
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx);

    assertValidBatches(ctx.batches, `bridgeKind:${kind}`);
    expect(batchVertSum(ctx.batches)).toBeGreaterThan(0);

    const allPos = [
      ...ctx.batches.ground.pos,
      ...ctx.batches.solid.pos,
      ...ctx.batches.metal.pos,
    ];
    let maxY = -Infinity;
    for (let i = 1; i < allPos.length; i += 3) {
      if (allPos[i] > maxY) maxY = allPos[i];
    }
    expect(maxY).toBeGreaterThanOrEqual(BRIDGE_DECK_Y - 0.05);
  });

  it('renders rail_bridge, roundabout, toll_booth, pedestrian_street, canal, drawbridge, el_rail, and tunnelTube portals vs interior', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);

    // Special surface structures
    placeStructureFixture(world, 18, 18, 'roundabout');
    placeStructureFixture(world, 20, 18, 'toll_booth');
    placeStructureFixture(world, 22, 18, 'pedestrian_street');
    placeStructureFixture(world, 24, 18, 'canal');
    const dbOpen = placeStructureFixture(world, 26, 18, 'drawbridge');
    dbOpen.drawbridgeOpen = true;
    placeStructureFixture(world, 28, 18, 'rail_bridge');

    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const ctx = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx);
    buildWaterChunk(ctx);
    assertValidBatches(ctx.batches, 'special-transport');
    expect(batchVertSum(ctx.batches)).toBeGreaterThan(0);
    expect(ctx.batches.water.vertexCount).toBeGreaterThan(0); // canal water

    // Isolated el_rail elevated viaduct check (not masked by other structures in the same chunk)
    {
      const wEl = createIsolatedWorld();
      clearMap(wEl, 'sand', 1);
      const elTile = placeStructureFixture(wEl, 20, 22, 'rail_track');
      elTile.elevatedDeck = { kind: 'el_rail', roadDir: 0 };
      wEl.markAllRenderDirty();
      const mEl = new TerrainMeshCache();
      mEl.rebuildIfNeeded(wEl.tiles, wEl.renderDirtyVersion);
      const cEl = makeCtx(wEl, mEl, 1, 1);
      buildRoadsChunk(cEl);
      assertValidBatches(cEl.batches, 'isolated-el-rail');
      expect(cEl.batches.solid.vertexCount).toBeGreaterThan(0);
      expect(cEl.batches.metal.vertexCount).toBeGreaterThan(0);
      const gY = groundHeightAt(mEl, wEl.tiles, 20.5, 22.5);
      let maxY = -Infinity;
      for (const batch of [cEl.batches.ground, cEl.batches.solid, cEl.batches.metal]) {
        for (let i = 1; i < batch.pos.length; i += 3) {
          if (batch.pos[i] > maxY) maxY = batch.pos[i];
        }
      }
      expect(maxY).toBeGreaterThanOrEqual(gY + HIGHWAY_DECK_H - 0.05);
    }

    // Tunnel portal vs interior suppression check
    const wPortal = createIsolatedWorld();
    clearMap(wPortal, 'sand', 3);
    const pt = placeStructureFixture(wPortal, 20, 20, 'road');
    pt.elevation = 3;
    pt.isTunnel = true;
    pt.tunnelTube = {
      groupId: 1,
      kind: 'road',
      axis: 'NS',
      ownerCivId: 1,
      isPortal: true,
      portalDir: 4,
    };
    wPortal.markAllRenderDirty();
    const mPortal = new TerrainMeshCache();
    mPortal.rebuildIfNeeded(wPortal.tiles, wPortal.renderDirtyVersion);
    const cPortal = makeCtx(wPortal, mPortal, 1, 1);
    buildRoadsChunk(cPortal);
    assertValidBatches(cPortal.batches, 'tunnel-portal');
    expect(batchVertSum(cPortal.batches)).toBeGreaterThan(0);

    const wInterior = createIsolatedWorld();
    clearMap(wInterior, 'sand', 3);
    const itTile = placeStructureFixture(wInterior, 20, 20, 'road');
    itTile.elevation = 3;
    itTile.isTunnel = true;
    itTile.tunnelTube = {
      groupId: 1,
      kind: 'road',
      axis: 'NS',
      ownerCivId: 1,
      isPortal: false,
    };
    wInterior.markAllRenderDirty();
    const mInt = new TerrainMeshCache();
    mInt.rebuildIfNeeded(wInterior.tiles, wInterior.renderDirtyVersion);
    const cInt = makeCtx(wInterior, mInt, 1, 1);
    buildRoadsChunk(cInt);
    assertValidBatches(cInt.batches, 'tunnel-interior');
    expect(batchVertSum(cInt.batches)).toBe(0);
  });
});

describe('Tier 1 — DistrictArchTheme × 18, buildProgress, DynamicLayer3D, renderWorld Modes, FollowCam & Minimap × 14', () => {
  it.each(ALL_ARCH_THEMES)('DistrictArchTheme "%s" emits finite multi-batch building geometry', (theme) => {
    expect(ALL_ARCH_THEMES).toHaveLength(18);
    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);
    const dist = world.createDistrict(1, `Theme-${theme}`);
    dist.archTheme = theme;

    for (const [idx, st] of (['house', 'apartment', 'office_tower'] as const).entries()) {
      const t = placeStructureFixture(world, 18 + idx * 2, 20, st);
      t.districtId = dist.id;
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildBuildingsChunk(ctx);
    assertValidBatches(ctx.batches, `theme:${theme}`);
    expect(batchVertSum(ctx.batches)).toBeGreaterThan(0);
  });

  it('buildProgress 0, 50, and 100 emit finite building geometry with distinct construction vs completed meshes', () => {
    const counts: Record<number, number> = {};
    for (const progress of [0, 50, 100] as const) {
      const world = createIsolatedWorld();
      clearMap(world, 'sand', 1);
      const t = placeStructureFixture(world, 20, 20, 'office_tower');
      t.buildProgress = progress;
      world.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeCtx(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      assertValidBatches(ctx.batches, `buildProgress:${progress}`);
      counts[progress] = batchVertSum(ctx.batches);
      expect(counts[progress]).toBeGreaterThan(0);
    }
    expect(counts[0]).not.toBe(counts[100]);
  });

  it('DynamicLayer3D animates showcase vehicles/transit, implements dispose(), and handles empty/cullR=0 safely', () => {
    const showcase = cachedShowcaseWorld();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(60 + SHOWCASE_OFFSET, 0, 58 + SHOWCASE_OFFSET);

    // M3 contract: DynamicLayer3D must implement dispose() and emit active vehicle/vessel meshes
    expect(typeof (dyn as unknown as { dispose?: unknown }).dispose).toBe('function');

    invokeDynamicUpdate(dyn, showcase, 0.016, 1.5, 0.38, target, 45, 0.0);
    invokeDynamicUpdate(dyn, showcase, 0.016, 3.0, 0.92, target, 45, 1.0);

    let activeMeshCount = 0;
    let activeNightTrailCount = 0;
    scene.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        const im = obj as THREE.InstancedMesh;
        if (im.count > 0 && im.visible) {
          activeMeshCount += im.count;
          const arr = im.instanceMatrix.array;
          for (let i = 0; i < im.count * 16; i++) {
            expect(Number.isFinite(arr[i]), `${im.name}: instanceMatrix[${i}] finite`).toBe(true);
          }
        }
      } else if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        const drawCount = m.geometry?.drawRange?.count ?? 0;
        if (m.visible && (m.geometry?.attributes?.position?.count ?? 0) > 0 && drawCount > 0) {
          activeMeshCount++;
          if (m.name === 'dynamic-night-trails') activeNightTrailCount++;
        }
      }
    });
    expect(activeMeshCount).toBeGreaterThan(0);
    expect(activeNightTrailCount).toBeGreaterThan(0);

    // Edge cases: empty units/transitLines & cullR=0 must clear all active instances and trails
    const emptyWorld = createIsolatedWorld();
    emptyWorld.units = [];
    emptyWorld.transitLines = [];
    expect(() => invokeDynamicUpdate(dyn, emptyWorld, 0.016, 4.0, 0.5, target, 0, 0.5)).not.toThrow();

    let activeAfterEmpty = 0;
    scene.traverse((obj) => {
      if ((obj as THREE.InstancedMesh).isInstancedMesh) {
        const im = obj as THREE.InstancedMesh;
        if (im.count > 0 || im.visible) activeAfterEmpty += Math.max(1, im.count);
      } else if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        if (m.visible && (m.geometry?.drawRange?.count ?? 0) > 0) activeAfterEmpty++;
      }
    });
    expect(activeAfterEmpty).toBe(0);

    (dyn as unknown as { dispose?: () => void }).dispose?.();
  });

  it('renderWorld distinguishes the surface overlay layer from viewLayer: "underground" across rotations & seasons, and draws no 2D units on the surface', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'grass', 1);
    placeStructureFixture(world, 25, 25, 'house');
    world.tiles[25][25].zone = 'residential';
    world.tiles[25][26].waterPipe = true;
    world.tiles[25][26].subwayTunnel = true;
    world.tiles[25][26].hasSubwayStation = true;
    placeStructureFixture(world, 25, 26, 'metro_station');

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.0, rotation: 0 };
    centerCameraOnTile(cam, 25, 25);

    for (const rot of [0, 1, 2, 3] as const) {
      for (const season of ['Spring', 'Summer', 'Autumn', 'Winter'] as const) {
        cam.rotation = rot;
        world.season = season;

        // Mode 1: surface overlay layer
        mock.reset();
        renderWorld(mock.ctx, world, cam, 1280, 720, {
          hoverTile: { x: 25, y: 25 },
          selectedTile: null,
          previewTiles: [{ x: 26, y: 25 }],
          previewCostFaith: 0,
          previewLabel: 'House',
          activeTool: 'civ_house',
          overlay: 'zoning',
          timeSec: 4.0,
          gridMode: 'full',
          viewLayer: 'surface',
        });
        expect(mock.clearRectCalls).toContainEqual([0, 0, 1280, 720]);
        expect(mock.linearGradCalls).toBe(0);
        expect(mock.fillTextStrings.length).toBeGreaterThan(0);
        expect(mock.saveDepth).toBe(0);
        expect(mock.minSaveDepth).toBeGreaterThanOrEqual(0);
        expect(mock.ctx.globalAlpha).toBe(1);
        expect(mock.nonFiniteArgs).toEqual([]);
        expect(mock.negativeRadii).toEqual([]);

        // Mode 2: viewLayer: 'underground' (the full 2D cutaway)
        mock.reset();
        renderWorld(mock.ctx, world, cam, 1280, 720, {
          hoverTile: null,
          selectedTile: null,
          previewTiles: [{ x: 26, y: 25 }],
          previewCostFaith: 0,
          previewLabel: 'Subway',
          activeTool: 'civ_subway',
          overlay: 'none',
          timeSec: 4.0,
          viewLayer: 'underground',
        });
        expect(mock.clearRectCalls.length).toBe(0);
        expect(mock.linearGradCalls).toBeGreaterThanOrEqual(1);
        expect(mock.fillRectCalls).toContainEqual([0, 0, 1280, 720]);
        expect(mock.saveDepth).toBe(0);
        expect(mock.nonFiniteArgs).toEqual([]);
      }
    }

    // 2D suppression check on clean isolated fixture:
    // 1 house + 1 road + 1 transitLine + gated vehicles/vessels ('train', 'bus', 'ferry')
    const unitWorld = createIsolatedWorld();
    clearMap(unitWorld, 'grass', 1);
    unitWorld.season = 'Summer';
    unitWorld.dayTime = 0.4;
    unitWorld.units = [];
    unitWorld.effects = [];
    unitWorld.weather = [];
    unitWorld.tradeRoutes = [];
    for (const c of unitWorld.civs) c.rallyPoint = null;
    unitWorld.transitLines = [
      {
        id: 'bus-line-1',
        civId: 1,
        from: { x: 25, y: 26 },
        to: { x: 27, y: 26 },
        mode: 'bus',
        riders: 20,
        path: [
          { x: 25, y: 26 },
          { x: 26, y: 26 },
          { x: 27, y: 26 },
        ],
      },
    ];
    placeStructureFixture(unitWorld, 25, 25, 'house');
    placeStructureFixture(unitWorld, 25, 26, 'road');
    placeStructureFixture(unitWorld, 26, 26, 'road');
    placeStructureFixture(unitWorld, 27, 26, 'road');
    for (const [idx, role] of (['train', 'bus', 'ferry'] as const).entries()) {
      unitWorld.spawnUnit({
        role,
        civId: 1,
        x: 25.5 + idx * 0.5,
        y: 25.5,
        tx: 26.5 + idx * 0.5,
        ty: 25.5,
        state: 'move',
        homeX: 25,
        homeY: 25,
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 0,
        cooldown: 0,
        era: 3,
        animPhase: 0,
        stateTimer: 0,
      });
    }
    cam.rotation = 0;
    centerCameraOnTile(cam, 25, 25);

    // UI overlays off -> no sky, 2D terrain, house sprite, transitLine or units on the overlay layer
    mock.reset();
    renderWorld(mock.ctx, unitWorld, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 2.0,
      gridMode: 'off',
      showProblemBadges: false,
      viewLayer: 'surface',
    });
    expect(mock.clearRectCalls).toContainEqual([0, 0, 1280, 720]);
    expect(mock.fillRectCalls.length).toBe(0);
    expect(mock.ellipseCalls).toBe(0);
    expect(mock.fillCalls).toBe(0);
    // Only the 12 ambient bird-flock strokes (4 flocks × 3 birds) run on the transparent overlay; 0 terrain/building/road/transit strokes
    expect(mock.strokeCalls).toBeLessThanOrEqual(12);
    expect(mock.linearGradCalls).toBe(0);

  });

  it('FollowCamController tracks priority units, cycles targets, converges smoothly, and stops cleanly', () => {
    const showcase = cachedShowcaseWorld();
    const fc = new FollowCamController();
    const first = fc.pickTarget(showcase);
    expect(first).not.toBeNull();
    expect(fc.isActive).toBe(true);

    const cycled = fc.cycleTarget(showcase, 1);
    expect(cycled).not.toBeNull();

    const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: 0 };
    for (let i = 0; i < 30; i++) {
      expect(fc.updateCamera(cam, showcase, 0.05)).toBe(true);
    }
    const diary = fc.describeCommuteDiary(showcase);
    expect(diary.title.length).toBeGreaterThan(0);
    expect(diary.html.length).toBeGreaterThan(0);

    fc.stop();
    expect(fc.isActive).toBe(false);
    expect(fc.updateCamera(cam, showcase, 0.05)).toBe(false);
  });

  it('renderMinimap handles all 17 OverlayMode values and null canvas context without non-finite args', () => {
    expect(ALL_OVERLAY_MODES).toHaveLength(17);
    const showcase = cachedShowcaseWorld();
    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: 0 };
    centerCameraOnTile(cam, 60 + SHOWCASE_OFFSET, 58 + SHOWCASE_OFFSET);

    const canvas = { width: 196, height: 196, getContext: () => mock.ctx } as unknown as HTMLCanvasElement;
    for (const ov of ALL_OVERLAY_MODES) {
      mock.reset();
      renderMinimap(canvas, showcase, cam, 1440, 900, ov);
      expect(mock.saveDepth).toBe(0);
      expect(mock.nonFiniteArgs).toEqual([]);
    }

    const nullCanvas = { width: 196, height: 196, getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() => renderMinimap(nullCanvas, showcase, cam, 1440, 900, 'none')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// TIER 2: Boundary & Corner Cases
// ---------------------------------------------------------------------------

describe('Tier 2 — Boundary, Corner & Invalid-Input Resilience', () => {
  it('terrain3d emits diorama edge skirts at (0,0) and (MAP_SIZE-1,MAP_SIZE-1) and vegetation3d clamps OOB tree jitter', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'grass', 1);
    const far = MAP_SIZE - 1;
    world.tiles[0][0].terrain = 'forest';
    world.tiles[far][far].terrain = 'forest';
    world.tiles[far][far].elevation = 3;
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const [cx, cy] of [
      [0, 0],
      [CHUNKS_PER_SIDE - 1, CHUNKS_PER_SIDE - 1],
    ]) {
      const ctx = makeCtx(world, mesh, cx, cy);
      buildTerrainChunk(ctx);
      buildVegetationChunk(ctx);
      assertValidBatches(ctx.batches, `edge-${cx}-${cy}`);

      // Verify diorama skirt drops to EDGE_BOTTOM = -1.1
      let minY = Infinity;
      for (let i = 1; i < ctx.batches.solid.pos.length; i += 3) {
        if (ctx.batches.solid.pos[i] < minY) minY = ctx.batches.solid.pos[i];
      }
      expect(minY).toBeCloseTo(-1.1, 3);
    }
  });

  it('terrain3d emits stratified cliffs (elev 0..4) and seawalls on pad-to-water coastlines', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'grass', 1);
    world.tiles[20][20].elevation = 0;
    world.tiles[20][20].terrain = 'water';
    placeStructureFixture(world, 21, 20, 'house');
    world.tiles[20][21].elevation = 2;
    world.tiles[20][22].elevation = 4;
    world.tiles[20][22].terrain = 'mountain';
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildTerrainChunk(ctx);
    buildWaterChunk(ctx);

    assertValidBatches(ctx.batches, 'cliffs-seawall');
    expect(ctx.batches.solid.vertexCount).toBeGreaterThan(0);
    expect(ctx.batches.water.vertexCount).toBeGreaterThan(0);
    expect(ctx.batches.water.useEmis).toBe(true);
    expect(ctx.batches.water.pos[1]).toBeCloseTo(WATER_Y, 5);
  });

  it('handles NaN dayTime, invalid multiTileSize, vw=0/vh=0, and unsupported WebGL2 safely', () => {
    const rig = computeLightingRig(Number.NaN, 'Summer');
    expect(Number.isFinite(rig.nightFactor)).toBe(true);

    const world = createIsolatedWorld();
    const badTile = world.tiles[10][10];
    badTile.structure = 'house';
    badTile.multiTileOrigin = { x: 10, y: 10 };
    badTile.multiTileSize = { w: Number.NaN, h: 0 };
    expect(getMultiTileSize(badTile)).toEqual({ w: 1, h: 1 });

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
    renderWorld(mock.ctx, world, cam, 0, 0, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 1,
    });
    expect(mock.nonFiniteArgs).toEqual([]);
    expect(Renderer3D.isSupported()).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// TIER 3: Cross-Feature Pairwise Interactions
// ---------------------------------------------------------------------------

describe('Tier 3 — Cross-Feature Pairwise Combinations', () => {
  it('elevatedDeck on adjacent road + water bridge + all 4 camera rotations preserve picking parity and finite geometry', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'water', 0);
    const br = placeStructureFixture(world, 20, 20, 'bridge');
    br.bridgeKind = 'steel_truss';
    const elevRoad = placeStructureFixture(world, 21, 20, 'road');
    elevRoad.roadStyle = 'highway_elevated';
    elevRoad.elevatedDeck = { kind: 'highway', roadDir: 2 };
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildWaterChunk(ctx);
    buildRoadsChunk(ctx);
    assertValidBatches(ctx.batches, 'elevated-adjacent-bridge');
    expect(batchVertSum(ctx.batches)).toBeGreaterThan(0);
    const gY = groundHeightAt(mesh, world.tiles, 21.5, 20.5);
    let maxY = -Infinity;
    for (const batch of [ctx.batches.ground, ctx.batches.solid, ctx.batches.metal]) {
      for (let i = 1; i < batch.pos.length; i += 3) {
        if (batch.pos[i] > maxY) maxY = batch.pos[i];
      }
    }
    expect(maxY).toBeGreaterThanOrEqual(gY + HIGHWAY_DECK_H - 0.05);

    for (const rot of [0, 1, 2, 3] as const) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.25, rotation: rot };
      for (const [tx, ty, elev] of [
        [20, 20, world.tiles[20][20].elevation],
        [21, 20, world.tiles[20][21].elevation],
      ] as const) {
        centerCameraOnTile(cam, tx, ty);
        const s = tileToScreenElevated(tx, ty, elev, cam, 1440, 900);
        const picked = screenToTileElevated(s.x, s.y + (TILE_H * cam.zoom) / 2, world.tiles, cam, 1440, 900, mesh);
        expect(picked).toEqual({ tx, ty });
      }
    }
  });

  it('tunnelTube portal + steep cliff (elev 4->1) + night lighting emits valid portal geometry', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'grass', 1);
    world.tiles[20][20].elevation = 4;
    world.tiles[20][20].terrain = 'mountain';
    const pt = placeStructureFixture(world, 20, 20, 'road');
    pt.elevation = 4;
    pt.isTunnel = true;
    pt.tunnelTube = { groupId: 1, kind: 'road', axis: 'NS', ownerCivId: 1, isPortal: true, portalDir: 4 };
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildTerrainChunk(ctx);
    buildRoadsChunk(ctx);
    assertValidBatches(ctx.batches, 'tunnel-cliff-night');

    const night = computeLightingRig(0.92, 'Summer');
    expect(night.nightFactor).toBeGreaterThan(0.7);
  });

  it('multi-tile landmark + modular building + DistrictArchTheme + night emissives emits aEmis > 0 when powered and 0 when unpowered', () => {
    const world = createIsolatedWorld();
    clearMap(world, 'sand', 1);
    const dist = world.createDistrict(1, 'Station Ward');
    dist.archTheme = 'brick_art_deco';
    const gc = placeStructureFixture(world, 20, 20, 'grand_central');
    gc.districtId = dist.id;
    gc.powered = true;
    gc.missingUtility = 'none';
    gc.plagueTimer = 0;
    gc.onFire = 0;
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildBuildingsChunk(ctx);
    assertValidBatches(ctx.batches, 'landmark-theme-night');

    const maxEmis = Math.max(
      0,
      ...ctx.batches.emissive.emis,
      ...ctx.batches.glass.emis,
      ...ctx.batches.solid.emis
    );
    expect(maxEmis).toBeGreaterThan(0);

    // Powered vs unpowered modular building (office_tower) emissive window check
    const maxBatchEmis = (b: ChunkBatches): number =>
      Math.max(0, ...b.emissive.emis, ...b.glass.emis, ...b.solid.emis);

    const wMod = createIsolatedWorld();
    clearMap(wMod, 'sand', 1);
    const modDist = wMod.createDistrict(1, 'Deco Tower Ward');
    modDist.archTheme = 'brick_art_deco';
    const otPow = placeStructureFixture(wMod, 20, 20, 'office_tower');
    otPow.districtId = modDist.id;
    otPow.powered = true;
    otPow.missingUtility = 'none';
    wMod.markAllRenderDirty();

    const mMod = new TerrainMeshCache();
    mMod.rebuildIfNeeded(wMod.tiles, wMod.renderDirtyVersion);
    const cPow = makeCtx(wMod, mMod, 1, 1);
    buildBuildingsChunk(cPow);
    assertValidBatches(cPow.batches, 'modular-powered');
    expect(maxBatchEmis(cPow.batches)).toBeGreaterThan(0);

    otPow.powered = false;
    wMod.markAllRenderDirty();
    mMod.rebuildIfNeeded(wMod.tiles, wMod.renderDirtyVersion);
    const cUnpow = makeCtx(wMod, mMod, 1, 1);
    buildBuildingsChunk(cUnpow);
    assertValidBatches(cUnpow.batches, 'modular-unpowered');
    expect(maxBatchEmis(cUnpow.batches)).toBe(0);
  });

  it('Overlay layer + underground cutaway + FollowCam + Minimap coordinate cleanly', () => {
    const showcase = cachedShowcaseWorld();
    const fc = new FollowCamController();
    fc.pickTarget(showcase);
    const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: 1 as CameraRotation };
    fc.updateCamera(cam, showcase, 0.1);

    const camera3d = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    const target3d = syncIsoCamera(camera3d, cam, 1440, 900);
    expect(Number.isFinite(target3d.x) && Number.isFinite(target3d.z)).toBe(true);

    const mock = createStrictMockCanvas2D();
    renderWorld(mock.ctx, showcase, cam, 1440, 900, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'traffic',
      timeSec: 5.0,
      viewLayer: 'underground',
    });
    expect(mock.saveDepth).toBe(0);
    expect(mock.nonFiniteArgs).toEqual([]);

    mock.reset();
    const mmCanvas = { width: 196, height: 196, getContext: () => mock.ctx } as unknown as HTMLCanvasElement;
    renderMinimap(mmCanvas, showcase, cam, 1440, 900, 'traffic');
    expect(mock.saveDepth).toBe(0);
    expect(mock.nonFiniteArgs).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// TIER 4: Real-World Showcase 64-Chunk Full Build
// ---------------------------------------------------------------------------

describe('Tier 4 — Real-World Showcase Metropolis Chunk Build & Invariants', () => {
  it('builds all CHUNKS_PER_SIDE x CHUNKS_PER_SIDE (144) chunks of cachedShowcaseWorld() with zero errors, finite buffers, and valid landmarks', () => {
    const showcase = cachedShowcaseWorld();
    expect(showcase.worldName).toBe('New Simtropolis Bay');
    expect(showcase.season).toBe('Summer');
    expect(showcase.transitLines.length).toBeGreaterThanOrEqual(6);
    expect(showcase.units.length).toBeGreaterThanOrEqual(4);
    expect(showcase.tiles[62 + SHOWCASE_OFFSET][52 + SHOWCASE_OFFSET].structure).toBe('town_hall');
    expect(showcase.tiles[61 + SHOWCASE_OFFSET][57 + SHOWCASE_OFFSET].structure).toBe('grand_central');
    expect(showcase.tiles[47 + SHOWCASE_OFFSET][71 + SHOWCASE_OFFSET].structure).toBe('cargo_seaport');
    expect(showcase.tiles[48 + SHOWCASE_OFFSET][65 + SHOWCASE_OFFSET].structure).toBe('highway_interchange');

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    let totalGround = 0;
    let totalSolid = 0;
    let totalWater = 0;
    let totalEmis = 0;

    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ctx = makeCtx(showcase, mesh, cx, cy, 'Summer');
        buildTerrainChunk(ctx);
        buildWaterChunk(ctx);
        buildRoadsChunk(ctx);
        buildBuildingsChunk(ctx);
        buildVegetationChunk(ctx);

        assertValidBatches(ctx.batches, `showcase-chunk-${cx}-${cy}`);
        totalGround += ctx.batches.ground.vertexCount;
        totalSolid += ctx.batches.solid.vertexCount;
        totalWater += ctx.batches.water.vertexCount;
        totalEmis += ctx.batches.emissive.vertexCount + ctx.batches.glass.vertexCount;
      }
    }

    expect(totalGround).toBeGreaterThan(0);
    expect(totalSolid).toBeGreaterThan(0);
    expect(totalWater).toBeGreaterThan(0);
    expect(totalEmis).toBeGreaterThan(0);
  }, WHOLE_MAP_BUILD_TIMEOUT_MS);
});
