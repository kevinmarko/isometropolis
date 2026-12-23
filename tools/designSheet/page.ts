// In-page half of tools/designSheet.mjs: lists every building design and renders contact sheets of them with the
// game's own Renderer3D (materials, lights, shadows, post-FX, iso camera, near LOD) on a flat, empty world.
//
// How a design is put on screen: one lot is placed on the flat world and the chunk is built through the real
// buildBuildingsChunk path. For a named variant, BUILDING_BUILDERS[structure] is swapped for that variant's builder
// while it builds, so the lot gets the design directly instead of whatever the pickers would choose there. Parks and
// picks made by tile position (marina, ferry, casino, grand hotel, ...) are reached by choosing the lot's tile.
//
// Nothing here is shipped with the game. It is only bundled by the tool.
import { BUILDERS, Renderer3D, makeBatches, releaseBatches } from '../../src/render3d/renderer3d.ts';
import { buildBuildingsChunk } from '../../src/render3d/buildings3d.ts';
import { buildVegetationChunk } from '../../src/render3d/vegetation3d.ts';
import { towardCameraDir, worldToViewGrid } from '../../src/render3d/isoCamera.ts';
import { PX_PER_UNIT, CHUNK, hash01, tileBaseY } from '../../src/render3d/coords3d.ts';
import type { GeoBatch } from '../../src/render3d/geoKit.ts';
import type { ChunkBatches, ChunkBuildContext } from '../../src/render3d/chunkTypes.ts';
import { BEAM_CFG } from '../../src/render3d/dynamic/lighthouseBeams.ts';
import { getTerrainMeshCache } from '../../src/render/sprites.ts';
import { WorldState } from '../../src/sim/engine.ts';
import {
  STRUCTURE_DEFS,
  PARK_STYLES,
  getAiDefaultMultiTileDims,
  getStructureZoneCategory,
} from '../../src/sim/constants.ts';
import type { DistrictArchTheme, ParkStyle, StructureType, Tile, ZoneCategory } from '../../src/types.ts';
import { resolveStyle, type Lot } from '../../src/render3d/buildings/kit.ts';
import { BUILDING_BUILDERS, districtVariant, type M2BuildingStructureType } from '../../src/render3d/buildings/registry.ts';
import { MODULAR_BUILDERS } from '../../src/render3d/buildings/modular.ts';
import { INDUSTRIAL_BUILDERS } from '../../src/render3d/buildings/industrial.ts';
import { CIVIC_BUILDERS } from '../../src/render3d/buildings/civic.ts';
import { LANDMARK_BUILDERS } from '../../src/render3d/buildings/landmarks.ts';
import { WONDER_BUILDERS } from '../../src/render3d/buildings/wonders.ts';
import { UTILITY_PLANT_BUILDERS } from '../../src/render3d/buildings/utilityPlants.ts';
import { NIGHTLIFE_BUILDERS, CASINO_VARIANTS, casinoVariantAt } from '../../src/render3d/buildings/nightlife.ts';
import { VENUE_BUILDERS } from '../../src/render3d/buildings/venues.ts';
import { BUSINESS_BUILDERS } from '../../src/render3d/buildings/businesses.ts';
import { PARK_ATTRACTION_BUILDERS } from '../../src/render3d/buildings/parksAndAttractions.ts';
import { TOURISM_TRANSPORT_BUILDERS } from '../../src/render3d/buildings/tourismTransport.ts';
import { AVIATION_BUILDERS } from '../../src/render3d/buildings/aviationBuildings.ts';
import { stratifiedIndex } from '../../src/render3d/buildings/spatialVariety.ts';
import { setCivicVariantOverride } from '../../src/render3d/buildings/civicKit.ts';
import { buildGasPeaker, buildSolarFarm, buildWindFarm } from '../../src/render3d/buildings/powerVariants.ts';
import { pickExtractionVariant } from '../../src/render3d/buildings/extractionVariants.ts';
import { resourceVariant } from '../../src/render3d/buildings/resourceVariants.ts';
import { COMMERCIAL_INDUSTRIAL_VARIANTS, pickCommercialIndustrialVariant } from '../../src/render3d/buildings/commercialIndustrialVariants.ts';
import { RESIDENTIAL_EXPANSION_VARIANTS, pickResidentialExpansionVariant } from '../../src/render3d/buildings/residentialExpansion.ts';
import { CIVIC_STYLE_VARIANTS, pickCivicStyleVariant } from '../../src/render3d/buildings/civicStyleCatalog.ts';
import { pickWorkshopVariant } from '../../src/render3d/buildings/workshopVariants.ts';
import { HOME_VARIANTS, pickHomeVariant } from '../../src/render3d/buildings/homeVariants.ts';
import { commerceOptions, pickShopVariant } from '../../src/render3d/buildings/shopVariants.ts';
import { SC3K_VARIANTS, pickSc3kVariant } from '../../src/render3d/buildings/sc3kVariants.ts';
import { WORLD_STYLE_BUILDERS, pickOrganicWorldStyleVariant } from '../../src/render3d/buildings/worldStyles.ts';
import { REAL_WORLD_DESIGNS } from '../../src/render3d/buildings/realWorld/index.ts';
import type { VisualDistrict } from '../../src/render3d/buildings/districtStyle.ts';
import {
  MARINA_STYLES,
  FERRY_STYLES,
  BOARDWALK_STYLES,
  POCKET_PARK_STYLES,
  marinaStyleIndex,
  ferryStyleIndex,
  boardwalkStyleIndex,
  pocketParkStyleIndex,
} from '../../src/render3d/buildings/waterfrontParkStyles.ts';

type LotFn = (lot: Lot) => void;

/** Filled by the tool's Vite plugin: every top-level function of the building modules -> [source name, source file]. */
const FN_REGISTRY: Map<unknown, [string, string]> = ((globalThis as { __dsFns?: Map<unknown, [string, string]> }).__dsFns ??= new Map());

const BASE: Record<string, LotFn> = {
  ...MODULAR_BUILDERS,
  ...INDUSTRIAL_BUILDERS,
  ...CIVIC_BUILDERS,
  ...LANDMARK_BUILDERS,
  ...WONDER_BUILDERS,
  ...UTILITY_PLANT_BUILDERS,
  ...NIGHTLIFE_BUILDERS,
  ...VENUE_BUILDERS,
  ...BUSINESS_BUILDERS,
  ...PARK_ATTRACTION_BUILDERS,
  ...TOURISM_TRANSPORT_BUILDERS,
  ...AVIATION_BUILDERS,
};
const TABLE_FILES: [Record<string, unknown>, string][] = [
  [MODULAR_BUILDERS, 'modular.ts'],
  [INDUSTRIAL_BUILDERS, 'industrial.ts'],
  [CIVIC_BUILDERS, 'civic.ts'],
  [LANDMARK_BUILDERS, 'landmarks.ts'],
  [WONDER_BUILDERS, 'wonders.ts'],
  [UTILITY_PLANT_BUILDERS, 'utilityPlants.ts'],
  [NIGHTLIFE_BUILDERS, 'nightlife.ts'],
  [VENUE_BUILDERS, 'venues.ts'],
  [BUSINESS_BUILDERS, 'businesses.ts'],
  [PARK_ATTRACTION_BUILDERS, 'parksAndAttractions.ts'],
  [TOURISM_TRANSPORT_BUILDERS, 'tourismTransport.ts'],
  [AVIATION_BUILDERS, 'aviationBuildings.ts'],
];

/** Structures whose designs expect open water on the lot's front side. */
const WATER_FRONT = new Set<StructureType>([
  'dock', 'ferry_terminal', 'cargo_seaport', 'quay', 'poseidon_harbor', 'sea_fort', 'lighthouse', 'beach_resort',
  'cruise_terminal', 'water_pump', 'sewage_outfall',
]);

/** Base tile of every lot: mid-map, aligned so footprints up to 6x6 stay inside one chunk. */
const ORIGIN = { x: 8 * CHUNK + 6, y: 8 * CHUNK + 6 };

interface Design {
  id: string;
  file: string;
  label: string;
  st: StructureType;
  w: number;
  h: number;
  era: number;
  level: 1 | 2 | 3 | 4;
  theme: DistrictArchTheme;
  district: VisualDistrict;
  group: 'base' | 'variant' | 'world' | 'realWorld' | 'park' | 'state' | 'unused';
  /** Builder that replaces BUILDING_BUILDERS[st] for this lot (undefined = the game's normal routing, e.g. parks). */
  fn?: LotFn;
  /** Constant value returned by lot.r for every salt (alternate roll of a base design). */
  roll?: number;
  /** Style override (old-town look of the base homes). */
  style?: 'medieval';
  /** Zoned empty lot or construction site. */
  zone?: ZoneCategory;
  buildProgress?: number;
  parkStyle?: ParkStyle;
  /** The lot must sit on a tile where this holds (designs picked by tile position). */
  where?: (tx: number, ty: number) => boolean;
  water?: boolean;
  /**
   * Offset of an undrawn home near the lot: a dock only draws as a marina on a leisure waterfront, and an empty
   * lot only draws as a mid-block yard next to other buildings.
   */
  neighbour?: [number, number];
  neighbourSt?: StructureType;
  /** Which of a civic builder's own designs to draw (they are otherwise picked by tile position). */
  slot?: number;
  /** Other (era / level / roll) combinations that draw exactly the same geometry. */
  aliases: string[];
  /** Other structures / eras / districts the game uses this design for. */
  usedBy?: string[];
}

interface Measure {
  near: number;
  far: number;
  hash: number;
  /** Screen-plane extents [uMin, uMax, vMin, vMax] (world units) of the near geometry at the current view rotation. */
  view: [number, number, number, number];
  /** Heights of the near geometry. */
  y0: number;
  y1: number;
  error?: string;
}

const canvas = document.getElementById('gl') as HTMLCanvasElement;
let renderer: Renderer3D;
let state: WorldState;
let terrainVersionWater = false;
let lastLot: { x: number; y: number; w: number; h: number } | null = null;
let terrainStale = true;
let viewRot: 0 | 1 | 2 | 3 = 0;

/** Projects a world point onto the screen plane of the iso camera: [right, up] in world units. */
function screen(x: number, y: number, z: number): [number, number] {
  const [cx, cz] = towardCameraDir(viewRot);
  const a = cx / Math.SQRT2, b = cz / Math.SQRT2;
  return [x * b - z * a, -(x * a + z * b) * 0.5 + y * Math.cos(Math.PI / 6)];
}

/** Open water reaches this many tiles in front of and beside a waterfront lot. */
const WATER_REACH = 16;

/* ------------------------------------------------------------------------------------------ */
/* World                                                                                       */
/* ------------------------------------------------------------------------------------------ */
function flatTile(x: number, y: number): Tile {
  return {
    x, y, terrain: 'grass', elevation: 1, moisture: 0.5, fertility: 0.5, resourceNode: 'none', resourceAmount: 0,
    ownerCivId: null, zone: 'none', zoneDensity: 1, structure: 'none', structureEra: 1, level: 1, hp: 0, maxHp: 0,
    buildProgress: 100, blessedTimer: 0, plagueTimer: 0, onFire: 0, lavaAge: 0, variant: 0,
  } as Tile;
}

function makeWorld(): void {
  state = new WorldState('living_pantheon', 2026, false, { rivals: false });
  for (let y = 0; y < state.tiles.length; y++) {
    for (let x = 0; x < state.tiles[y].length; x++) state.tiles[y][x] = flatTile(x, y);
  }
  const s = state as unknown as Record<string, unknown>;
  for (const k of ['units', 'weather', 'effects', 'incidents', 'events', 'miracleHighlights', 'districts', 'tradeRoutes', 'transitLines', 'relics', 'invasions']) {
    if (Array.isArray(s[k])) s[k] = [];
  }
  state.renderDirtyVersion++;
}

function footprint(st: StructureType): { w: number; h: number } {
  return getAiDefaultMultiTileDims(st) ?? { w: 1, h: 1 };
}

function findOrigin(d: Design): { x: number; y: number } {
  if (!d.where) return ORIGIN;
  for (let i = 0; i < 4000; i++) {
    // walk tiles near the base origin, keeping the lot inside one chunk
    const cx = 8 + (Math.floor(i / 36) % 8);
    const cy = 8 + Math.floor(i / 288);
    const x = cx * CHUNK + 5 + (i % 6);
    const y = cy * CHUNK + 5 + (Math.floor(i / 6) % 6);
    if (d.where(x, y)) return { x, y };
  }
  throw new Error(`${d.id}: no tile satisfies its position rule`);
}

/** Puts design `d` (and nothing else) on the flat world; returns its origin tile. */
function place(d: Design): { x: number; y: number } {
  const o = findOrigin(d);
  if (lastLot) {
    const { x, y, w, h } = lastLot;
    for (let j = y - 6; j < y + h + WATER_REACH; j++) {
      for (let i = x - WATER_REACH; i < x + w + WATER_REACH; i++) state.tiles[j][i] = flatTile(i, j);
    }
  }
  if (terrainVersionWater || d.water) terrainStale = true;
  terrainVersionWater = !!d.water;
  lastLot = { x: o.x, y: o.y, w: d.w, h: d.h };
  const civ = state.getChosenCiv();
  const def = STRUCTURE_DEFS[d.st];
  for (let y = o.y; y < o.y + d.h; y++) {
    for (let x = o.x; x < o.x + d.w; x++) {
      const t = state.tiles[y][x];
      t.structure = d.st;
      t.ownerCivId = civ.id;
      t.structureEra = (d.era <= 1 ? 1 : d.era <= 3 ? 2 : 3) as Tile['structureEra'];
      t.level = d.level;
      t.zone = d.zone ?? (d.st === 'none' ? 'none' : getStructureZoneCategory(d.st));
      t.hp = t.maxHp = def?.maxHp ?? 100;
      t.buildProgress = d.buildProgress ?? 100;
      t.powered = true;
      t.buildingRot = 0;
      if (d.parkStyle) t.parkStyle = d.parkStyle;
      if (d.w * d.h > 1) {
        t.multiTileOrigin = { x: o.x, y: o.y };
        t.multiTileSize = { w: d.w, h: d.h };
      }
    }
  }
  if (d.neighbour) {
    const t = state.tiles[o.y + d.neighbour[1]][o.x + d.neighbour[0]];
    t.structure = d.neighbourSt ?? 'house';
    t.zone = d.neighbourSt ? 'none' : 'residential';
    t.ownerCivId = civ.id;
    // marked as a secondary tile of a merged lot, so nothing is drawn on it
    t.multiTileOrigin = { x: 0, y: 0 };
    t.multiTileSize = { w: 2, h: 1 };
  }
  if (d.water) {
    for (let y = o.y + d.h; y < o.y + d.h + WATER_REACH; y++) {
      for (let x = o.x - WATER_REACH; x < o.x + d.w + WATER_REACH; x++) {
        const t = state.tiles[y][x];
        t.terrain = 'water';
        t.elevation = 0;
      }
    }
  }
  state.renderDirtyVersion++;
  return o;
}

function syncTerrain(): void {
  const mesh = getTerrainMeshCache();
  if (terrainStale) mesh.invalidate();
  terrainStale = false;
  mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);
}

/** Swaps the design's builder in for its structure while `run` builds chunks. */
function withBuilder<T>(d: Design, run: () => T): T {
  const table = BUILDING_BUILDERS as unknown as Record<string, LotFn>;
  const original = table[d.st];
  if (d.fn) {
    const fn = d.fn;
    table[d.st] = (lot: Lot): void => {
      const roll = d.roll;
      fn({
        ...lot,
        era: d.era,
        level: d.level,
        theme: d.theme,
        style: d.style ?? resolveStyle(d.theme, d.era),
        district: d.district,
        r: roll === undefined ? lot.r : () => roll,
      });
    };
  }
  if (d.slot !== undefined) setCivicVariantOverride(d.slot);
  try {
    return run();
  } finally {
    setCivicVariantOverride(null);
    if (d.fn) table[d.st] = original;
  }
}

function include(m: Measure, u: number, v: number): void {
  if (u < m.view[0]) m.view[0] = u;
  if (u > m.view[1]) m.view[1] = u;
  if (v < m.view[2]) m.view[2] = v;
  if (v > m.view[3]) m.view[3] = v;
}

/** Triangle counts, a geometry hash and the bounds of design `d`, from the game's own chunk builders. */
/** Season the designs are measured (and enumerated, for de-duplication) in; set before the first list() / renderSheet(). */
let measureSeason: 'Summer' | 'Winter' = 'Summer';

function measure(d: Design): Measure {
  const o = place(d);
  syncTerrain();
  const batches = makeBatches();
  const cx = Math.floor(o.x / CHUNK) * CHUNK;
  const cy = Math.floor(o.y / CHUNK) * CHUNK;
  const ctx: ChunkBuildContext = {
    state, tiles: state.tiles, mesh: getTerrainMeshCache(), x0: cx, y0: cy, x1: cx + CHUNK, y1: cy + CHUNK,
    season: measureSeason, batches,
  };
  const out: Measure = { near: 0, far: 0, hash: 2166136261, view: [Infinity, -Infinity, Infinity, -Infinity], y0: Infinity, y1: -Infinity };
  try {
    // the lot only (not the neighbour some docks need), so counts and framing are the design's own
    const lot = { ...ctx, x0: o.x, y0: o.y, x1: o.x + d.w, y1: o.y + d.h };
    withBuilder(d, () => {
      buildBuildingsChunk(lot);
      buildVegetationChunk(lot);
    });
  } catch (e) {
    out.error = String((e as Error)?.stack ?? e);
  }
  const eat = (b: GeoBatch | null | undefined, grow: boolean): number => {
    if (!b) return 0;
    const pos = b.pos;
    if (grow) {
      const col = b.col;
      for (let i = 0; i < pos.length; i += 3) {
        const [u, w] = screen(pos[i], pos[i + 1], pos[i + 2]);
        include(out, u, w);
        if (pos[i + 1] < out.y0) out.y0 = pos[i + 1];
        if (pos[i + 1] > out.y1) out.y1 = pos[i + 1];
        for (let k = 0; k < 3; k++) {
          const v = pos[i + k];
          out.hash = Math.imul(out.hash ^ Math.round(v * 2000), 16777619) >>> 0;
          out.hash = Math.imul(out.hash ^ Math.round(col[i + k] * 255), 16777619) >>> 0;
        }
      }
    }
    return pos.length / 9;
  };
  // Ground and water are left out: they are the same under every design.
  const keys: (keyof ChunkBatches)[] = ['solid', 'emissive', 'glass', 'metal', 'beam', 'flag'];
  for (const k of keys) {
    const b = batches[k] as GeoBatch | undefined;
    const core = eat(b, true);
    out.near += core + eat(b?.lodNear, true);
    out.far += core + eat(b?.lodFar, false);
  }
  out.near += eat(batches.treeNear, true);
  out.far += eat(batches.treeFar, false);
  releaseBatches(batches);
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* Enumeration                                                                                 */
/* ------------------------------------------------------------------------------------------ */
const baseName = (fnName: string): string => {
  const n = fnName.replace(/^build/, '');
  return n.charAt(0).toLowerCase() + n.slice(1);
};

/** The registry entry of a builder, looking through wrappers that keep the original as `source`. */
function registered(fn: unknown): [string, string] | undefined {
  return FN_REGISTRY.get(fn) ?? FN_REGISTRY.get((fn as { source?: unknown } | undefined)?.source);
}

function reg(fn: unknown, fallbackFile: string): { name: string; file: string } {
  const r = registered(fn);
  return { name: r?.[0] ?? '', file: r?.[1] ?? fallbackFile };
}

function tableFile(st: string): string {
  return TABLE_FILES.find(([t]) => st in t)?.[1] ?? '?';
}

/** Style eras the game can draw for a structure: its age gate maps age I -> 1, II -> 2-3, III -> 4-5. */
function erasFor(st: StructureType): number[] {
  const age = STRUCTURE_DEFS[st]?.minEra ?? 1;
  return age >= 3 ? [4, 5] : age === 2 ? [2, 3, 4, 5] : [1, 2, 3, 4, 5];
}

function design(partial: Partial<Design> & Pick<Design, 'id' | 'file' | 'label' | 'st' | 'group'>): Design {
  const fp = footprint(partial.st);
  return {
    w: fp.w, h: fp.h, era: 4, level: 2, theme: 'auto_era', district: 'mixed', aliases: [],
    water: WATER_FRONT.has(partial.st), ...partial,
  };
}

/** Smallest footprint the game would give a design with these area limits. */
function sizeFor(st: StructureType, minArea = 1, maxArea = 99): { w: number; h: number } {
  const fp = footprint(st);
  if (fp.w * fp.h >= minArea && fp.w * fp.h <= maxArea) return fp;
  for (const [w, h] of [[1, 1], [2, 1], [2, 2], [3, 3], [4, 4]]) if (w * h >= minArea && w * h <= maxArea) return { w, h };
  return fp;
}

const clampEra = (want: number, min = 1, max = 5): number => Math.min(max, Math.max(min, want));

function catalogDesigns(claimed: Set<LotFn>, out: Design[]): void {
  const add = (d: Design): void => {
    if (d.fn) claimed.add(d.fn);
    out.push(d);
  };
  for (const d of REAL_WORLD_DESIGNS) {
    add(design({
      id: d.id, file: reg(d.build, 'realWorld').file, label: `${d.label} (after ${d.inspiredBy})`, st: d.structure,
      group: 'realWorld', fn: d.build, era: clampEra(4, d.minEra, d.maxEra ?? 5), ...sizeFor(d.structure, d.minArea, d.maxArea),
    }));
  }
  for (const e of RESIDENTIAL_EXPANSION_VARIANTS) {
    add(design({
      id: e.id, file: reg(e.fn, 'residentialExpansion.ts').file, label: e.label, st: e.structures[0], group: 'variant', fn: e.fn,
      era: clampEra(4, e.minEra, e.maxEra ?? 5), usedBy: [...e.structures],
    }));
  }
  for (const e of COMMERCIAL_INDUSTRIAL_VARIANTS) {
    add(design({
      id: e.name, file: reg(e.fn, 'commercialIndustrialVariants.ts').file, label: e.label ?? e.name, st: e.structures[0],
      group: 'variant', fn: e.fn, era: clampEra(4, e.minEra), usedBy: [...e.structures],
    }));
  }
  for (const c of CIVIC_STYLE_VARIANTS) {
    add(design({
      id: c.id, file: reg(c.fn, 'civicStyleCatalog.ts').file, label: c.label, st: c.structure, group: 'variant', fn: c.fn,
      era: clampEra(4, c.minEra, c.maxEra ?? 5),
    }));
  }
  for (const e of WORLD_STYLE_BUILDERS) {
    const size = e.skyscraper ? { w: 2, h: 2 } : footprint(e.st);
    add(design({
      id: e.name, file: reg(e.fn, 'worldStyles.ts').file, label: `${e.label} (${e.city})`, st: e.st, group: 'world', fn: e.fn,
      theme: e.theme, level: e.density, ...size,
    }));
  }
  for (const v of HOME_VARIANTS) {
    add(design({
      id: v.name, file: reg(v.fn, 'homeVariants.ts').file, label: v.name, st: v.types[0], group: 'variant', fn: v.fn,
      era: v.eras[v.eras.length - 1], usedBy: v.types.map((t) => `${t} e${v.eras.join('/')}`),
    }));
  }
  for (const v of SC3K_VARIANTS) {
    add(design({
      id: v.name, file: reg(v.fn, 'sc3kVariants.ts').file, label: v.name, st: v.st, group: 'variant', fn: v.fn,
      era: v.eras.includes(4) ? 4 : v.eras[0],
    }));
  }
}

/**
 * Designs no catalog table names (district archetypes, rural / power / commerce / workshop / shop variants, ...):
 * ask every picker about every structure, era, district, size and roll, and collect each builder it can return.
 */
function pickerDesigns(claimed: Set<LotFn>, out: Design[]): void {
  interface Hit { st: StructureType; era: number; d: VisualDistrict; w: number; h: number; level: number; src: string }
  const hits = new Map<LotFn, Hit[]>();
  const N = 32;
  const grid = (road: boolean): Tile[][] => {
    const rows: Tile[][] = [];
    for (let y = 0; y < N; y++) rows.push(Array.from({ length: N }, (_, x) => flatTile(x, y)));
    // streets along the back two sides of the probe lot (a corner lot)
    if (road) for (let i = 0; i < N; i++) rows[15][i].structure = rows[i][15].structure = 'road';
    return rows;
  };
  const grids = [grid(false), grid(true)];
  const rolls = [0.01, 0.06, 0.11, 0.15, 0.19, 0.23, 0.27, 0.31, 0.35, 0.39, 0.43, 0.47, 0.51, 0.55, 0.59, 0.63, 0.68, 0.75, 0.82, 0.9, 0.97];
  const districts: VisualDistrict[] = ['mixed', 'financial', 'oldtown', 'port', 'portFringe'];
  const sizes: [number, number][] = [[1, 1], [2, 1], [2, 2]];
  const types = Object.keys(BASE) as M2BuildingStructureType[];
  const pickers: [string, (st: M2BuildingStructureType, lot: Lot, d: VisualDistrict) => LotFn | null][] = [
    ['district', districtVariant],
    ['extraction', pickExtractionVariant],
    ['resource', (st, lot, d) => (st === 'lumber_camp' || st === 'mine' || st === 'forge' ? resourceVariant(st, lot, d) : null)],
    ['comInd', pickCommercialIndustrialVariant],
    ['residential', pickResidentialExpansionVariant],
    ['civic', (st, lot) => pickCivicStyleVariant(st, lot)],
    ['workshop', pickWorkshopVariant],
    ['home', pickHomeVariant],
    ['shop', pickShopVariant],
    ['sc3k', pickSc3kVariant],
    ['world', pickOrganicWorldStyleVariant],
    ['shopOptions', (st, lot, d) => {
      const opts = commerceOptions(st, lot.era, d, lot.style);
      return opts.length ? opts[Math.floor(lot.r(0) * opts.length)][0] : null;
    }],
  ];
  const t = flatTile(16, 16);
  let r = 0;
  const none = [false, false, false, false];
  const lot = {
    t, tx: 16, ty: 16, hu: 0.5, hv: 0.5, theme: 'auto_era', f: { rot: 0 }, r: () => r, y0: 0, railSides: none,
    railWorld: none, lit: 0.7, abandoned: false, damaged: false, scorched: false, season: measureSeason,
  } as unknown as Lot;
  for (const st of types) {
    t.structure = st;
    for (const era of erasFor(st)) {
      for (const d of districts) {
        for (const [w, h] of sizes) {
          for (const level of [2, 3]) {
            for (let gi = 0; gi < grids.length; gi++) {
              for (const water of gi === 0 ? [false, true] : [false]) {
                Object.assign(lot, {
                  st, w, h, era, level, district: d, style: resolveStyle('auto_era', era), tiles: grids[gi],
                  waterSides: [water, false, false, false], waterWorld: [water, false, false, false],
                });
                for (const k of rolls) {
                  r = k;
                  for (const [src, pick] of pickers) {
                    const fn = pick(st, lot, d);
                    if (!fn || claimed.has(fn) || !registered(fn)) continue;
                    let list = hits.get(fn);
                    if (!list) hits.set(fn, (list = []));
                    if (!list.some((x) => x.st === st && x.era === era && x.d === d && x.w * x.h === w * h && x.level === level)) {
                      list.push({ st, era, d, w, h, level, src });
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
  // some district picks go by tile position, not by the roll: ask again from many tiles
  Object.assign(lot, { tiles: grids[0], waterSides: none, waterWorld: none });
  for (const st of types) {
    for (const era of erasFor(st)) {
      for (const d of districts) {
        for (const level of [1, 2, 3]) {
          for (const k of [0.01, 0.2, 0.35]) {
            for (let p = 0; p < 24; p++) {
              const tx = 10 + (p % 6), ty = 10 + Math.floor(p / 6);
              Object.assign(lot, { st, w: 1, h: 1, era, level, district: d, style: resolveStyle('auto_era', era), tx, ty });
              r = k;
              const fn = districtVariant(st, lot, d);
              if (!fn || claimed.has(fn) || !registered(fn)) continue;
              let list = hits.get(fn);
              if (!list) hits.set(fn, (list = []));
              if (!list.some((x) => x.st === st && x.era === era && x.d === d && x.level === level)) {
                list.push({ st, era, d, w: 1, h: 1, level, src: 'district' });
              }
            }
          }
        }
      }
    }
  }
  const tableFns = new Set(Object.values(BASE));
  for (const [fn, list] of hits) {
    if (tableFns.has(fn)) continue;
    const { name, file } = reg(fn, '?');
    // representative context: an ordinary district first, then the middle of its eras, the smallest lot, level 2
    const inMixed = list.filter((h) => h.d === 'mixed');
    const pool = inMixed.length ? inMixed : list;
    const eras = [...new Set(pool.map((h) => h.era))].sort((a, b) => a - b);
    const era = eras.includes(4) ? 4 : eras[Math.floor(eras.length / 2)];
    const best = pool.filter((h) => h.era === era).sort((a, b) => a.w * a.h - b.w * b.h || a.level - b.level)[0];
    claimed.add(fn);
    const fp = footprint(best.st);
    out.push(design({
      id: baseName(name), file, label: baseName(name), st: best.st, group: 'variant', fn, era, district: best.d,
      level: best.level as Design['level'], ...(fp.w * fp.h > 1 ? fp : { w: best.w, h: best.h }),
      usedBy: [...new Set(list.map((h) => `${h.st} e${h.era} ${h.d}`))].slice(0, 24),
    }));
  }
}

/** The base (modular / civic / industrial / ...) designs: one per distinct look across eras, levels and rolls. */
function baseDesigns(out: Design[]): void {
  // every look of these is picked by tile position and listed by positionalDesigns()
  const positional = new Set<StructureType>(['neon_casino', 'grand_hotel', 'ferry_terminal']);
  for (const st of Object.keys(BASE) as StructureType[]) {
    if (positional.has(st)) continue;
    const fn = BASE[st];
    const file = registered(fn)?.[1] ?? tableFile(st);
    const make = (era: number, level: Design['level'], roll?: number, slot?: number): Design =>
      design({
        id: `${st}@e${era}${level !== 2 ? `.L${level}` : ''}${roll !== undefined ? `.r${Math.round(roll * 10)}` : ''}${slot !== undefined ? `.v${slot}` : ''}`,
        file, label: `${st} (base design)`, st, group: 'base', fn, era, level, roll, slot,
      });
    const kept: { d: Design; m: Measure }[] = [];
    const seen = new Map<number, Design>();
    const eras = erasFor(st);
    // every era's look at the normal level and the lot's own dice
    for (const era of eras) {
      const d = make(era, 2);
      const m = measure(d);
      const same = seen.get(m.hash);
      if (same) same.aliases.push(d.id);
      else {
        seen.set(m.hash, d);
        kept.push({ d, m });
      }
    }
    // other levels and rolls, only when the shape is clearly different from everything already kept
    let extras = 0;
    const differs = (m: Measure): boolean =>
      kept.every(({ m: k }) => {
        const tri = Math.abs(m.near - k.near) / Math.max(1, k.near);
        const height = Math.abs(m.y1 - k.y1) / Math.max(0.05, k.y1 - k.y0);
        return tri > 0.22 || height > 0.25;
      });
    for (const era of [...eras].reverse()) {
      for (const [level, roll] of [[3, undefined], [1, undefined], [2, 0.1], [2, 0.5], [2, 0.9]] as [Design['level'], number | undefined][]) {
        if (extras >= 4) break;
        const d = make(era, level, roll);
        const m = measure(d);
        if (m.error || seen.has(m.hash) || !differs(m)) continue;
        seen.set(m.hash, d);
        kept.push({ d, m });
        extras++;
      }
    }
    // civic builders hold up to three designs each, and market / farm roll one of three layouts
    const sameShape = (m: Measure, k: Measure): boolean =>
      Math.abs(m.near - k.near) / Math.max(1, k.near) < 0.03 && Math.abs(m.y1 - k.y1) < 0.03;
    const addIfNew = (d: Design): void => {
      const m = measure(d);
      if (m.error || seen.has(m.hash) || kept.some((k) => sameShape(m, k.m))) return;
      seen.set(m.hash, d);
      kept.push({ d, m });
    };
    for (const era of [...eras].reverse()) {
      for (const slot of [0, 1, 2]) addIfNew(make(era, 2, undefined, slot));
    }
    if (st === 'market' || st === 'farm') {
      const era = eras.includes(4) ? 4 : eras[0];
      for (const roll of [0.1, 0.5, 0.9]) addIfNew(make(era, 2, roll));
    }
    for (const { d } of kept) out.push(d);
  }
  // the old town draws its homes in the medieval style whatever the era
  for (const st of ['house', 'townhouse', 'apartment'] as const) {
    out.push(design({
      id: `${st}.oldtown`, file: 'modular.ts', label: `${st} (old-town look)`, st, group: 'base', fn: BASE[st],
      era: 4, style: 'medieval', district: 'oldtown',
    }));
  }
}

/** Designs chosen by the lot's tile position (same builder, several looks). */
function positionalDesigns(out: Design[]): void {
  const fileOf = 'waterfrontParkStyles.ts';
  MARINA_STYLES.forEach((s, i) => out.push(design({
    id: `marina.${i}`, file: fileOf, label: s.label, st: 'dock', group: 'variant', neighbour: [-5, -5],
    where: (x, y) => marinaStyleIndex(x, y) === i,
  })));
  FERRY_STYLES.forEach((s, i) => out.push(design({
    id: `ferry.${i}`, file: fileOf, label: s.label, st: 'ferry_terminal', group: 'variant', where: (x, y) => ferryStyleIndex(x, y) === i,
  })));
  CASINO_VARIANTS.forEach((v) => out.push(design({
    id: `neon_casino.${v}`, file: 'nightlife.ts', label: `casino: ${v}`, st: 'neon_casino', group: 'variant',
    where: (x, y) => casinoVariantAt(x, y) === v,
  })));
  for (let i = 0; i < 3; i++) {
    out.push(design({
      id: `grand_hotel.${i}`, file: 'tourismTransport.ts', label: `grand hotel ${i + 1} of 3`, st: 'grand_hotel', group: 'variant',
      where: (x, y) => stratifiedIndex(x, y, 3, 731) === i,
    }));
  }
}

function parkDesigns(out: Design[]): void {
  const park = (p: Partial<Design> & Pick<Design, 'id' | 'file' | 'label'>): void => {
    out.push(design({ st: 'park', group: 'park', era: 4, ...p }));
  };
  POCKET_PARK_STYLES.forEach((s, i) => park({
    id: `park.pocket.${i}`, file: i < 2 ? 'buildings3d.ts' : 'waterfrontParkStyles.ts', label: s.label,
    where: (x, y) => pocketParkStyleIndex(x, y, 0) === i,
  }));
  park({ id: 'park.pocket.2x2', file: 'buildings3d.ts', label: 'classic park, merged 2x2', w: 2, h: 2 });
  for (const style of PARK_STYLES) {
    if (style === 'classic') continue;
    if (style === 'beach_boardwalk') {
      BOARDWALK_STYLES.forEach((s, i) => park({
        id: `park.boardwalk.${i}`, file: 'waterfrontParkStyles.ts', label: s.label, parkStyle: style,
        where: (x, y) => boardwalkStyleIndex(x, y) === i,
      }));
      continue;
    }
    park({ id: `park.${style}`, file: 'parkStyles.ts', label: style, parkStyle: style });
    park({ id: `park.${style}.2x2`, file: 'parkStyles.ts', label: `${style}, merged 2x2`, parkStyle: style, w: 2, h: 2 });
  }
}

/** Lot states that are not a building but are drawn by this system: empty zoned lots and construction sites. */
function stateDesigns(out: Design[]): void {
  for (const zone of ['residential', 'commercial', 'industrial'] as const) {
    out.push(design({
      id: `lot.empty_${zone}`, file: 'archetypes.ts', label: `empty ${zone} lot`, st: 'none', group: 'state', zone, w: 1, h: 1,
    }));
  }
  out.push(design({
    id: 'lot.midblock_yard', file: 'archetypes.ts', label: 'empty lot inside a built-up block', st: 'none', group: 'state',
    zone: 'residential', w: 1, h: 1, neighbour: [-2, 0],
    neighbourSt: 'park',
  }));
  for (const [st, p] of [['house', 30], ['apartment', 60], ['office_tower', 75], ['factory', 50], ['stadium', 45]] as const) {
    out.push(design({
      id: `site.${st}.${p}`, file: 'constructionSite3d.ts', label: `${st} under construction, ${p}%`, st, group: 'state', buildProgress: p,
    }));
  }
}

/** Builders that exist (and are tested) but that nothing in the game draws today. */
function unusedDesigns(out: Design[]): void {
  out.push(design({
    id: 'gasPeaker.unused', file: 'powerVariants.ts', label: 'gas turbine station (not used by the game)', st: 'power_plant',
    group: 'unused', fn: buildGasPeaker, era: 4,
  }));
  out.push(design({
    id: 'windFarm.unused', file: 'powerVariants.ts', label: 'wind farm (not used by the game)', st: 'wind_turbine',
    group: 'unused', fn: buildWindFarm, era: 5, w: 2, h: 2,
  }));
  // utilityPlants.ts has its own solar farm, which is the one the game draws
  out.push(design({
    id: 'solarFarm.unused', file: 'powerVariants.ts', label: 'second solar farm (not used by the game)', st: 'solar_farm',
    group: 'unused', fn: buildSolarFarm, era: 5,
  }));
}

let DESIGNS: Design[] | null = null;
const MEASURES = new Map<string, Measure>();

/** Switches the season designs are enumerated and measured in (hashes, triangle counts and framing all depend on it). */
function setSeason(season: 'Summer' | 'Winter'): void {
  if (season === measureSeason) return;
  measureSeason = season;
  DESIGNS = null;
  MEASURES.clear();
}

function allDesigns(): Design[] {
  if (DESIGNS) return DESIGNS;
  const out: Design[] = [];
  const claimed = new Set<LotFn>();
  catalogDesigns(claimed, out);
  pickerDesigns(claimed, out);
  baseDesigns(out);
  positionalDesigns(out);
  parkDesigns(out);
  stateDesigns(out);
  unusedDesigns(out);
  // ids must be unique (they key the index and before/after comparisons): two catalogs can use the same id, so
  // the later one is told apart by its source file
  const used = new Set<string>();
  for (const d of out) {
    const plain = used.has(d.id) ? `${d.id}.${d.file.replace(/\.ts$/, '').replace(/.*\//, '')}` : d.id;
    let id = plain;
    for (let n = 2; used.has(id); n++) id = `${plain}~${n}`;
    used.add(id);
    d.id = id;
  }
  DESIGNS = out;
  return out;
}

/* ------------------------------------------------------------------------------------------ */
/* Rendering                                                                                   */
/* ------------------------------------------------------------------------------------------ */
interface SheetOptions {
  ids: string[];
  cols: number;
  cellW: number;
  cellH: number;
  night: boolean;
  /** 'Winter' draws the snowy look (white terrain, snow on roofs and paving). */
  season: 'Summer' | 'Winter';
  rot: 0 | 1 | 2 | 3;
  size: { w: number; h: number } | null;
  title: string;
  /** Before/after mode: the baseline image key, cell rect and triangle counts per design id. */
  before: Record<string, { sheet: string; x: number; y: number; w: number; h: number; near: number; far: number }> | null;
}

const LABEL_H = 54;
const HEADER_H = 26;
const images = new Map<string, HTMLImageElement>();

async function loadImage(key: string, url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode();
  images.set(key, img);
}

/** Where the design and its lot sit in the rendered image, in render pixels, and how many pixels one world unit is. */
interface Subject { x0: number; y0: number; x1: number; y1: number; unit: number }

function drawDesign(d: Design, opts: SheetOptions, rw: number, rh: number): Subject {
  const o = place(d);
  syncTerrain();
  const m = MEASURES.get(d.id)!;
  // frame the lot and everything on it
  const rot = opts.rot;
  const [cx, cz] = towardCameraDir(rot);
  const c = [cx / Math.SQRT2, cz / Math.SQRT2];
  const right = [c[1], -c[0]];
  const ground = tileBaseY(state.tiles[o.y][o.x]);
  const frame: Measure = { ...m, view: [...m.view] };
  for (const x of [o.x, o.x + d.w]) for (const z of [o.y, o.y + d.h]) include(frame, ...screen(x, ground, z));
  let [u0, u1, v0, v1] = frame.view;
  // moving parts live in the dynamic layer, outside the static geometry
  if (d.st === 'wind_turbine' || d.st === 'ferris_wheel') v1 += (v1 - v0) * 0.3;
  // the lantern's beam sweeps round the lot at night, so leave room for most of it (it is also a dynamic-layer part)
  if (d.st === 'lighthouse' && opts.night) {
    const reach = BEAM_CFG.length * 0.5;
    u0 -= reach;
    u1 += reach;
  }
  const pxPerUnit = Math.min((rw * 0.9) / (u1 - u0), (rh * 0.9) / (v1 - v0));
  // eighth-octave steps, so a small change to a design does not change its framing
  const zoom = Math.min(11, Math.max(0.8, 2 ** (Math.floor(Math.log2(pxPerUnit / PX_PER_UNIT) * 8) / 8)));
  const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  const tx = uc * right[0] - 2 * vc * c[0];
  const tz = uc * right[1] - 2 * vc * c[1];
  const [gx, gy] = worldToViewGrid(tx, tz, rot);
  const cam = { x: 24 * (gx - gy), y: 12 * (gx + gy), zoom, rotation: rot };

  // a fresh identity makes the dynamic layer (rotors, rides, ...) rescan the changed world
  const view = Object.create(state) as WorldState;
  const r = renderer as unknown as {
    buildChunk(s: WorldState, idx: number, season: string): void;
    lampPoolsDirty: boolean;
    forceShadowNext: boolean;
  };
  const dayTime = opts.night ? 0.92 : 0.38;
  view.dayTime = dayTime;
  const chunk = Math.floor(o.y / CHUNK) * (state.tiles.length / CHUNK) + Math.floor(o.x / CHUNK);
  groundChunks(chunk, opts.season);
  withBuilder(d, () => r.buildChunk(view, chunk, opts.season));
  const renderOpts = { timeSec: 12, dayTimeOverride: dayTime, seasonOverride: opts.season };
  // the clock is frozen, so snow cover would never ease in: set it outright
  const winter = opts.season === 'Winter' ? 1 : 0;
  const wx = (window as unknown as { __wx: { season?: string; winter: number } }).__wx;
  wx.season = opts.season;
  wx.winter = winter;
  (renderer as unknown as { weather: { winter: number } }).weather.winter = winter;
  for (let i = 0; i < 2; i++) {
    r.lampPoolsDirty = true;
    r.forceShadowNext = true;
    renderer.render(view, cam, rw, rh, renderOpts);
  }
  const unit = zoom * PX_PER_UNIT;
  return {
    x0: rw / 2 + (u0 - uc) * unit, x1: rw / 2 + (u1 - uc) * unit,
    y0: rh / 2 - (v1 - vc) * unit, y1: rh / 2 - (v0 - vc) * unit,
    unit,
  };
}

/**
 * Small lots hit the zoom cap, so the cell is mostly the contact sheet's bare test ground: a flat grass world with a
 * straight shoreline, whose beach bluffs, quay walls and chunk-edge cuts are the terrain's own and not the design's.
 * Fade it into the sheet background beyond the lot and the building, so it neither fills the cell nor ends in a hard
 * cut at the cell edge. A design that already fills the cell is left untouched (its window reaches past every edge).
 */
let fadeLayer: HTMLCanvasElement | null = null;
let fadeMask: HTMLCanvasElement | null = null;
function fadeGround(g: CanvasRenderingContext2D, s: Subject, rw: number, rh: number, dx: number, dy: number, dw: number, dh: number): void {
  const keep = 0.3 * s.unit, soft = 0.6 * s.unit;
  const far = soft * 4; // window sides that are past the canvas reach beyond it, so the blur never fades the cell edge
  const side = (v: number, lo: boolean, max: number): number => {
    const w = lo ? v - keep : v + keep;
    return lo ? (w <= 0 ? -far : w) : (w >= max ? max + far : w);
  };
  const x0 = side(s.x0, true, rw), x1 = side(s.x1, false, rw), y0 = side(s.y0, true, rh), y1 = side(s.y1, false, rh);
  if (x0 <= -far && y0 <= -far && x1 >= rw + far && y1 >= rh + far) {
    g.drawImage(canvas, 0, 0, rw, rh, dx, dy, dw, dh);
    return;
  }
  const layer = (fadeLayer ??= document.createElement('canvas'));
  const mask = (fadeMask ??= document.createElement('canvas'));
  for (const c of [layer, mask]) { c.width = rw; c.height = rh; }
  const m = mask.getContext('2d')!;
  m.clearRect(0, 0, rw, rh);
  m.filter = `blur(${(soft / 2).toFixed(1)}px)`;
  m.fillStyle = '#fff';
  m.fillRect(x0, y0, x1 - x0, y1 - y0);
  m.filter = 'none';
  const l = layer.getContext('2d')!;
  l.globalCompositeOperation = 'source-over';
  l.clearRect(0, 0, rw, rh);
  l.drawImage(canvas, 0, 0, rw, rh, 0, 0, rw, rh);
  l.globalCompositeOperation = 'destination-in';
  l.drawImage(mask, 0, 0);
  l.globalCompositeOperation = 'source-over';
  g.drawImage(layer, 0, 0, rw, rh, dx, dy, dw, dh);
}

/** Ground chunks around the lot's chunk; rebuilt only when the terrain (water) changes or the lot moves. */
const builtGround = new Map<number, string>();
function groundChunks(centre: number, season: 'Summer' | 'Winter'): void {
  const side = state.tiles.length / CHUNK;
  const r = renderer as unknown as { buildChunk(s: WorldState, idx: number, season: string): void };
  const water = terrainVersionWater && lastLot ? `water ${lastLot.x},${lastLot.y},${lastLot.w},${lastLot.h}` : 'flat';
  const stamp = `${season} ${water}`;
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const idx = centre + dy * side + dx;
      if (idx === centre || builtGround.get(idx) === stamp) continue;
      r.buildChunk(state, idx, season);
      builtGround.set(idx, stamp);
    }
  }
  builtGround.delete(centre);
}

interface Cell { x: number; y: number; w: number; h: number; near: number; far: number; hash: number }

async function renderSheet(opts: SheetOptions): Promise<{ png: string; cells: Record<string, Cell>; errors: string[] }> {
  if (opts.season !== measureSeason) setSeason(opts.season);
  if (opts.rot !== viewRot || opts.size) MEASURES.clear(); // cached extents are per view rotation and footprint
  viewRot = opts.rot;
  const byId = new Map(allDesigns().map((d) => [d.id, d]));
  const { cols, cellW, cellH, ids } = opts;
  const pair = opts.before ? 2 : 1;
  const rows = Math.ceil(ids.length / cols);
  const across = Math.min(cols, ids.length);
  const sheet = document.createElement('canvas');
  sheet.width = across * cellW * pair + (opts.before ? (across - 1) * 6 : 0);
  sheet.height = HEADER_H + rows * (cellH + LABEL_H);
  const g = sheet.getContext('2d')!;
  g.fillStyle = '#16181c';
  g.fillRect(0, 0, sheet.width, sheet.height);
  g.fillStyle = '#f2f2f2';
  g.font = 'bold 15px system-ui, sans-serif';
  g.textBaseline = 'middle';
  g.fillText(opts.title, 8, HEADER_H / 2);
  g.imageSmoothingQuality = 'high';
  const cells: Record<string, Cell> = {};
  const errors: string[] = [];
  // rendered at twice the cell size, then scaled down (anti-aliasing, and keeps the camera in the near LOD range)
  const rw = cellW * 2, rh = cellH * 2;
  const fit = (text: string, max: number): string => {
    if (g.measureText(text).width <= max) return text;
    let s = text;
    while (s.length > 4 && g.measureText(`${s}…`).width > max) s = s.slice(0, -1);
    return `${s}…`;
  };
  for (let i = 0; i < ids.length; i++) {
    const base = byId.get(ids[i])!;
    const d = opts.size ? { ...base, ...opts.size } : base;
    let m = MEASURES.get(d.id);
    if (!m) MEASURES.set(d.id, (m = measure(d)));
    if (m.error) errors.push(`${d.id}: ${m.error}`);
    const x = (i % cols) * (cellW * pair + (opts.before ? 6 : 0));
    const y = HEADER_H + Math.floor(i / cols) * (cellH + LABEL_H);
    const prev = opts.before?.[d.id];
    if (opts.before) {
      const img = prev && images.get(prev.sheet);
      if (img) g.drawImage(img, prev.x, prev.y, prev.w, prev.h, x, y, cellW, cellH);
      else {
        g.fillStyle = '#333';
        g.fillRect(x, y, cellW, cellH);
        g.fillStyle = '#ddd';
        g.font = '16px system-ui, sans-serif';
        g.fillText('new: not in the baseline', x + 12, y + cellH / 2);
      }
    }
    const ax = x + (opts.before ? cellW : 0);
    try {
      const subject = drawDesign(d, opts, rw, rh);
      fadeGround(g, subject, rw, rh, ax, y, cellW, cellH);
    } catch (e) {
      errors.push(`${d.id}: ${String((e as Error)?.stack ?? e)}`);
      g.fillStyle = '#600';
      g.fillRect(ax, y, cellW, cellH);
    }
    cells[d.id] = { x: ax, y, w: cellW, h: cellH, near: m.near, far: m.far, hash: m.hash };
    const width = cellW * pair - 12;
    g.fillStyle = '#ffffff';
    g.font = 'bold 14px ui-monospace, Menlo, monospace';
    g.fillText(fit(d.id, width), x + 6, y + cellH + 11);
    g.fillStyle = '#aab2bd';
    g.font = '11px ui-monospace, Menlo, monospace';
    const tris = prev
      ? `tris near ${prev.near}→${m.near} (${m.near >= prev.near ? '+' : ''}${(((m.near - prev.near) / Math.max(1, prev.near)) * 100).toFixed(0)}%) far ${prev.far}→${m.far}`
      : `tris near ${m.near} / far ${m.far}`;
    g.fillText(fit(`${d.file} · ${d.st} ${d.w}x${d.h} e${d.era}`, width), x + 6, y + cellH + 28);
    g.fillText(fit(tris, width), x + 6, y + cellH + 43);
    if (opts.before) {
      g.fillStyle = 'rgba(0,0,0,0.6)';
      g.fillRect(x, y, 56, 18);
      g.fillRect(ax, y, 46, 18);
      g.fillStyle = '#fff';
      g.font = '12px system-ui, sans-serif';
      g.fillText('before', x + 6, y + 9);
      g.fillText('after', ax + 6, y + 9);
    }
  }
  return { png: sheet.toDataURL('image/png').split(',')[1], cells, errors };
}

function init(): void {
  // no drifting cloud shadows, rain or fog: cells must be comparable with each other and between runs
  (window as unknown as Record<string, unknown>).__wx = { rain: 0, snow: 0, fog: 0, wet: 0, winter: 0, cloud: 0 };
  (globalThis as { __bldgLod?: boolean }).__bldgLod = false; // always the full-detail (near) buildings
  makeWorld();
  // trees only on the lot itself: the wild trees the game scatters over open grass would stand in front of designs
  const vegetation = BUILDERS.indexOf(buildVegetationChunk);
  if (vegetation >= 0) {
    BUILDERS[vegetation] = (ctx: ChunkBuildContext): void => {
      if (!lastLot) return;
      const { x, y, w, h } = lastLot;
      const x0 = Math.max(ctx.x0, x), y0 = Math.max(ctx.y0, y), x1 = Math.min(ctx.x1, x + w), y1 = Math.min(ctx.y1, y + h);
      if (x0 < x1 && y0 < y1) buildVegetationChunk({ ...ctx, x0, y0, x1, y1 });
    };
  }
  renderer = new Renderer3D(canvas);
  renderer.setQuality('high');
  renderer.resize(768, 680, 1);
  const r = renderer as unknown as { grade: { uniforms: Record<string, { value: unknown }> } | null; syncChunks: () => number };
  r.syncChunks = () => 0; // chunks are built one by one here, not by the whole-map streaming
  // the screen vignette would darken the corners of every cell
  if (r.grade) Object.defineProperty(r.grade.uniforms.uVignette, 'value', { get: () => 0, set: () => {} });
}

init();

(window as unknown as Record<string, unknown>).__ds = {
  list: (season: 'Summer' | 'Winter' = 'Summer') => {
    setSeason(season);
    return allDesigns().map((d) => ({
      id: d.id, file: d.file, label: d.label, structure: d.st, group: d.group, footprint: `${d.w}x${d.h}`, era: d.era,
      level: d.level, theme: d.theme, district: d.district, slot: d.slot, aliases: d.aliases, usedBy: d.usedBy,
    }));
  },
  /** Builder functions of the building modules that nothing drawn or enumerated so far has called. */
  neverRan: () => {
    const ran = (globalThis as { __dsRan?: Set<string> }).__dsRan ?? new Set<string>();
    return [...FN_REGISTRY.values()]
      .filter(([n]) => /^build[A-Z]/.test(n))
      .map(([n, f]) => `${f}:${n}`)
      .filter((key) => !ran.has(key))
      .sort();
  },
  renderSheet,
  loadImage,
  // hash01 is exposed for quick checks from the console
  hash01,
};
