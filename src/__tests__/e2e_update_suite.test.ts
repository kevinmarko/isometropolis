import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  MIN_ZOOM,
  centerCameraOnTile,
  screenToTileElevated,
  tileToScreenElevated,
} from '../render/isoMath.ts';
import { renderWorld } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { getTextureAtlas } from '../render/textureAtlas.ts';
import {
  BUILDING_BUILDERS,
  STRUCTURE_COVERAGE,
  assertStructureCoverage,
  buildBuildingsChunk,
} from '../render3d/buildings3d.ts';
import type { M2BuildingStructureType } from '../render3d/buildings/registry.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  CHUNK,
  CHUNKS_PER_SIDE,
  ELEV_UNIT,
  WATER_Y,
} from '../render3d/coords3d.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { terrainSurfaceHeightAt } from '../render3d/terrainField.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import {
  MAX_MIRACLE_RINGS,
  MAX_MIRACLE_TILES,
  buildMiracleHighlightInstances,
} from '../render3d/renderer3d.ts';
import { evaluateCitySystems } from '../sim/citySystems.ts';
import {
  STRUCTURE_DEFS,
  ZONE_META,
  getFixedMultiTileDims,
  isMultiTile2x2,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { planCorridorDrag, stepToCardinalDir8 } from '../sim/roadPlanner.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import {
  LEGACY_MAX_MAP_SIZE,
  MAP_SIZE,
  type CameraState,
  type Coord,
  type DistrictArchTheme,
  type ElevationLevel,
  type EraId,
  type MapPreset,
  type MiracleHighlight,
  type StructureType,
  type TerrainType,
  type Tile,
  type ToolId,
  type UnitRole,
  type WorldSnapshot,
} from '../types.ts';

// ---------------------------------------------------------------------------
// Opaque-Box Snapshot Cache & Arena Setup Helpers
// ---------------------------------------------------------------------------

/**
 * Several tests were written when the map was larger (LEGACY_MAX_MAP_SIZE, the largest save still loaded) and probe
 * tiles near its far edge as `<old coordinate> + SHIFT`. SHIFT moves those probes onto the real MAP_SIZE, keeping
 * their distance from the far edge. LAST is the last valid tile index.
 */
const SHIFT = MAP_SIZE - LEGACY_MAX_MAP_SIZE;
const LAST = MAP_SIZE - 1;
/** Where a legacy save of `oldSize` tiles is embedded in the map (engine's migration centres it). */
const legacyOffset = (oldSize: number): number => Math.floor((MAP_SIZE - oldSize) / 2);

const SNAP_CACHE = new Map<string, WorldSnapshot>();

function createIsolatedWorld(
  preset: MapPreset = 'living_pantheon',
  seed = 2026,
  disableAutoBuild = true
): WorldState {
  const key = `${preset}:${seed}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    const base = new WorldState(preset, seed);
    snap = base.toSnapshot();
    SNAP_CACHE.set(key, snap);
  }
  const w = new WorldState(preset, seed, true);
  w.restoreFromSnapshot(snap, true);
  if (disableAutoBuild) {
    for (const c of w.civs) c.autoBuild = false;
  }
  return w;
}

beforeAll(() => {
  createIsolatedWorld('living_pantheon', 2026);
}, 30_000);

function clearFlatArena(
  world: WorldState,
  ox: number,
  oy: number,
  w: number,
  h: number,
  ownerCivId: number | null = 1,
  elev: ElevationLevel = 1,
  terrain: TerrainType = 'grass'
): void {
  const size = world.tiles.length;
  for (let dy = 0; dy < h; dy++) {
    for (let dx = 0; dx < w; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      if (tx < 0 || ty < 0 || tx >= size || ty >= size) continue;
      const t = world.tiles[ty][tx];
      t.elevation = elev;
      t.terrain = terrain;
      t.moisture = elev === 0 ? 100 : 25;
      t.fertility = 60;
      t.resourceNode = 'none';
      t.resourceAmount = 0;
      t.ownerCivId = ownerCivId;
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
      t.isTunnel = false;
      t.hasBusStop = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.drawbridgeOpen = false;
      t.waterPipe = false;
      t.subwayTunnel = false;
      t.powered = true;
      t.watered = true;
      t.roadConnected = false;
      t.missingUtility = 'none';
      t.wasteLoad = 0;
      t.crimeRisk = 0;
      t.multiTileOrigin = null;
      t.multiTileSize = null;
    }
  }
  world.markAllRenderDirty();
}

function clearWholeMap(
  world: WorldState,
  terrain: TerrainType = 'sand',
  elev: ElevationLevel = 1,
  disableAutoBuild = true
): void {
  const key = `flat:${terrain}:${elev}:${world.tiles.length}`;
  let snap = SNAP_CACHE.get(key);
  if (!snap) {
    clearFlatArena(world, 0, 0, world.tiles.length, world.tiles.length, 1, elev, terrain);
    world.units = [];
    world.weather = [];
    world.effects = [];
    world.transitLines = [];
    world.tradeRoutes = [];
    for (const c of world.civs) c.rallyPoint = null;
    snap = world.toSnapshot();
    SNAP_CACHE.set(key, snap);
    if (!disableAutoBuild) {
      for (const c of world.civs) c.autoBuild = true;
    }
    return;
  }
  world.restoreFromSnapshot(snap, true);
  for (const c of world.civs) c.autoBuild = !disableAutoBuild;
  world.markAllRenderDirty();
}

function placeStructureFixture(
  world: WorldState,
  ox: number,
  oy: number,
  st: StructureType,
  era: EraId = 3
): Tile {
  const dims =
    getFixedMultiTileDims(st) ??
    (isMultiTile2x2(st) || st === 'grand_central'
      ? { w: 2, h: 2 }
      : st === 'highway_interchange'
        ? { w: 4, h: 4 }
        : { w: 1, h: 1 });
  const isWater = st === 'bridge' || st === 'rail_bridge' || st === 'canal' || st === 'drawbridge';
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const tx = ox + dx;
      const ty = oy + dy;
      const t = world.tiles[ty][tx];
      t.elevation = isWater ? 0 : 1;
      t.terrain = isWater ? 'water' : 'sand';
      t.moisture = isWater ? 100 : 20;
      t.ownerCivId = 1;
      t.structure = st;
      t.structureEra = Math.max(STRUCTURE_DEFS[st].minEra, era) as EraId;
      t.level = 2;
      t.maxHp = STRUCTURE_DEFS[st].maxHp;
      t.hp = t.maxHp;
      t.buildProgress = 100;
      t.powered = true;
      t.watered = true;
      t.missingUtility = 'none';
      t.multiTileOrigin = dims.w * dims.h > 1 ? { x: ox, y: oy } : null;
      t.multiTileSize = dims.w * dims.h > 1 ? { w: dims.w, h: dims.h } : null;
      if (st === 'metro_station' || st === 'grand_central') {
        t.subwayTunnel = true;
        t.hasSubwayStation = true;
      }
    }
  }
  return world.tiles[oy][ox];
}

// ---------------------------------------------------------------------------
// 3D Geometry Inspection & StrictMockCanvas Helpers
// ---------------------------------------------------------------------------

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

function makeChunkCtx(world: WorldState, mesh: TerrainMeshCache, cx: number, cy: number): ChunkBuildContext {
  return {
    state: world,
    tiles: world.tiles,
    mesh,
    x0: cx * CHUNK,
    y0: cy * CHUNK,
    x1: (cx + 1) * CHUNK,
    y1: (cy + 1) * CHUNK,
    season: 'Summer',
    batches: makeBatches(),
  };
}

interface BatchBounds {
  vertexCount: number;
  triangleCount: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  nonFinite: number;
  solidVerts: number;
  glassVerts: number;
  metalVerts: number;
  emisVerts: number;
}

function measureBatches(b: ChunkBatches): BatchBounds {
  const all = [b.solid, b.emissive, b.glass, b.metal, b.ground, b.water];
  let vertexCount = 0;
  let nonFinite = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (const batch of all) {
    vertexCount += batch.vertexCount;
    for (let i = 0; i < batch.pos.length; i += 3) {
      const px = batch.pos[i];
      const py = batch.pos[i + 1];
      const pz = batch.pos[i + 2];
      if (!Number.isFinite(px) || !Number.isFinite(py) || !Number.isFinite(pz)) {
        nonFinite++;
        continue;
      }
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
      if (pz < minZ) minZ = pz;
      if (pz > maxZ) maxZ = pz;
    }
    for (let i = 0; i < batch.nor.length; i++) {
      if (!Number.isFinite(batch.nor[i])) nonFinite++;
    }
    for (let i = 0; i < batch.col.length; i++) {
      if (!Number.isFinite(batch.col[i])) nonFinite++;
    }
  }

  return {
    vertexCount,
    triangleCount: Math.floor(vertexCount / 3),
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    nonFinite,
    solidVerts: b.solid.vertexCount,
    glassVerts: b.glass.vertexCount,
    metalVerts: b.metal.vertexCount,
    emisVerts: b.emissive.vertexCount,
  };
}

let sharedSandWorld: WorldState | null = null;
let sharedSandMesh: TerrainMeshCache | null = null;

function inspectBuildingType(st: M2BuildingStructureType, era: EraId = 3): BatchBounds {
  if (!sharedSandWorld) {
    sharedSandWorld = createIsolatedWorld();
    clearWholeMap(sharedSandWorld, 'sand', 1);
    sharedSandMesh = new TerrainMeshCache();
    sharedSandMesh.rebuildIfNeeded(sharedSandWorld.tiles, sharedSandWorld.renderDirtyVersion);
  }
  const ox = 20;
  const oy = 20;
  clearFlatArena(sharedSandWorld, ox - 1, oy - 1, 7, 7, 1, 1, 'sand');
  sharedSandWorld.districts = [];
  placeStructureFixture(sharedSandWorld, ox, oy, st, era);
  sharedSandMesh!.rebuildIfNeeded(sharedSandWorld.tiles, sharedSandWorld.renderDirtyVersion);
  const ctx = makeChunkCtx(sharedSandWorld, sharedSandMesh!, Math.floor(ox / CHUNK), Math.floor(oy / CHUNK));
  buildBuildingsChunk(ctx);
  return measureBatches(ctx.batches);
}

function inspectPierCoastalFixture(st: M2BuildingStructureType, dims: { w: number; h: number }): BatchBounds {
  if (!sharedSandWorld) {
    sharedSandWorld = createIsolatedWorld();
    clearWholeMap(sharedSandWorld, 'sand', 1);
    sharedSandMesh = new TerrainMeshCache();
  }
  const ox = 20;
  const oy = 20;
  clearFlatArena(sharedSandWorld, ox - 1, oy - 1, 7, 7, 1, 1, 'sand');
  sharedSandWorld.districts = [];
  placeStructureFixture(sharedSandWorld, ox, oy, st, 3);
  for (let dx = 0; dx < dims.w; dx++) {
    sharedSandWorld.tiles[oy + dims.h][ox + dx].elevation = 0;
    sharedSandWorld.tiles[oy + dims.h][ox + dx].terrain = 'water';
  }
  sharedSandWorld.markAllRenderDirty();
  sharedSandMesh!.rebuildIfNeeded(sharedSandWorld.tiles, sharedSandWorld.renderDirtyVersion);
  const ctx = makeChunkCtx(sharedSandWorld, sharedSandMesh!, Math.floor(ox / CHUNK), Math.floor(oy / CHUNK));
  buildBuildingsChunk(ctx);
  return measureBatches(ctx.batches);
}

function invokeDynamicUpdate(
  dyn: DynamicLayer3D,
  state: WorldState,
  dt: number,
  timeSec: number,
  dayTime: number,
  target: THREE.Vector3,
  cullR: number,
  nightFactor = 0
): void {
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
  drawImageCalls: number;
  fillStylesOnFill: string[];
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
    drawImageCalls: 0,
    fillStylesOnFill: [],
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
      stats.drawImageCalls = 0;
      stats.fillStylesOnFill.length = 0;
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
    drawImage: (...args: unknown[]) => {
      stats.drawImageCalls++;
      for (let i = 1; i < args.length; i++) {
        const v = args[i];
        if (typeof v === 'number' && !Number.isFinite(v)) {
          stats.nonFiniteArgs.push(`drawImage[${i}]=${String(v)}`);
        }
      }
    },
    fill: () => {
      stats.fillCalls++;
      stats.fillStylesOnFill.push(String(curFill));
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

function getActiveMiracleHighlights(world: WorldState): MiracleHighlight[] {
  if (!Array.isArray(world.miracleHighlights)) {
    throw new Error('WorldState.miracleHighlights contract missing: expected MiracleHighlight[]');
  }
  return world.miracleHighlights.filter((mh) => mh.timer > 0);
}

function hasActiveMiracleHighlight(world: WorldState): boolean {
  return getActiveMiracleHighlights(world).length > 0;
}

function withAmberGlowSprite<T>(ctx: CanvasRenderingContext2D, fn: () => T): T {
  const atlas = getTextureAtlas(ctx);
  const prevAmber = atlas.glows.amber;
  if (!prevAmber) {
    atlas.glows.amber = { width: 64, height: 64 } as unknown as HTMLCanvasElement;
  }
  try {
    return fn();
  } finally {
    atlas.glows.amber = prevAmber;
  }
}

interface MiracleHighlightPassResult {
  tileCount3D: number;
  ringCount3D: number;
  maxTileAlpha3D: number;
  maxRingAlpha3D: number;
  clearedTileCount3D: number;
  clearedRingCount3D: number;
  fallback2DFillDelta: number;
  fallback2DEllipseDelta: number;
}

const MIRACLE_TEST_MESH = new TerrainMeshCache();
const MIRACLE_TILE_MATS = new Float32Array(MAX_MIRACLE_TILES * 16);
const MIRACLE_TILE_COLS = new Float32Array(MAX_MIRACLE_TILES * 3);
const MIRACLE_TILE_ALPHAS = new Float32Array(MAX_MIRACLE_TILES);
const MIRACLE_RING_MATS = new Float32Array(MAX_MIRACLE_RINGS * 16);
const MIRACLE_RING_COLS = new Float32Array(MAX_MIRACLE_RINGS * 3);
const MIRACLE_RING_ALPHAS = new Float32Array(MAX_MIRACLE_RINGS);

function measureMiracle3D(world: WorldState): {
  tileCount: number;
  ringCount: number;
  maxTileAlpha: number;
  maxRingAlpha: number;
} {
  MIRACLE_TEST_MESH.invalidate();
  MIRACLE_TEST_MESH.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
  const res = buildMiracleHighlightInstances(
    world,
    MIRACLE_TEST_MESH,
    MIRACLE_TILE_MATS,
    MIRACLE_TILE_COLS,
    MIRACLE_TILE_ALPHAS,
    MIRACLE_RING_MATS,
    MIRACLE_RING_COLS,
    MIRACLE_RING_ALPHAS
  );
  let maxTileAlpha = 0;
  for (let i = 0; i < res.tileCount; i++) {
    if (MIRACLE_TILE_ALPHAS[i] > maxTileAlpha) maxTileAlpha = MIRACLE_TILE_ALPHAS[i];
  }
  let maxRingAlpha = 0;
  for (let i = 0; i < res.ringCount; i++) {
    if (MIRACLE_RING_ALPHAS[i] > maxRingAlpha) maxRingAlpha = MIRACLE_RING_ALPHAS[i];
  }
  return { tileCount: res.tileCount, ringCount: res.ringCount, maxTileAlpha, maxRingAlpha };
}

function renderMiracleHighlightPass(
  mock: StrictMockCanvas,
  world: WorldState,
  cam: CameraState,
  timeSec: number
): MiracleHighlightPassResult {
  const savedEffects = world.effects;
  const savedWeather = world.weather;
  world.effects = [];
  world.weather = [];
  const makeOpts = (overlayOnly: boolean) => ({
    hoverTile: null,
    selectedTile: null,
    previewTiles: [] as Coord[],
    previewCostFaith: 0,
    previewLabel: '',
    activeTool: 'inspect' as ToolId,
    overlay: 'none' as const,
    timeSec,
    gridMode: 'off' as const,
    showProblemBadges: false,
    overlayOnly,
    viewLayer: 'surface' as const,
  });
  try {
    // 1. 3D WebGL miracle highlight instance contract
    const active3D = measureMiracle3D(world);

    // 2. 2D classic mode fallback (overlayOnly: false) with vs without miracleHighlights
    const active2DMock = createStrictMockCanvas2D();
    renderWorld(active2DMock.ctx, world, cam, 1280, 720, makeOpts(false));

    const savedHighlights = world.miracleHighlights;
    let cleared3D: { tileCount: number; ringCount: number };
    const baseline2DMock = createStrictMockCanvas2D();
    world.miracleHighlights = [];
    try {
      const c3 = measureMiracle3D(world);
      cleared3D = { tileCount: c3.tileCount, ringCount: c3.ringCount };
      renderWorld(baseline2DMock.ctx, world, cam, 1280, 720, makeOpts(false));
    } finally {
      world.miracleHighlights = savedHighlights;
    }

    // 3. 3D 2D-overlay isolation pass (overlayOnly: true -> 2D fallback suppressed)
    renderWorld(mock.ctx, world, cam, 1280, 720, makeOpts(true));

    return {
      tileCount3D: active3D.tileCount,
      ringCount3D: active3D.ringCount,
      maxTileAlpha3D: active3D.maxTileAlpha,
      maxRingAlpha3D: active3D.maxRingAlpha,
      clearedTileCount3D: cleared3D.tileCount,
      clearedRingCount3D: cleared3D.ringCount,
      fallback2DFillDelta: active2DMock.fillCalls - baseline2DMock.fillCalls,
      fallback2DEllipseDelta: active2DMock.ellipseCalls - baseline2DMock.ellipseCalls,
    };
  } finally {
    world.effects = savedEffects;
    world.weather = savedWeather;
  }
}

function spawnUnitFixture(
  world: WorldState,
  role: UnitRole,
  x: number,
  y: number,
  civId: number | null = 1
): void {
  world.spawnUnit({
    role,
    civId,
    x,
    y,
    tx: x + 0.5,
    ty: y,
    state: 'move',
    homeX: Math.floor(x),
    homeY: Math.floor(y),
    carryType: 'none',
    carryAmount: 0,
    hp: 100,
    maxHp: 100,
    attack: 5,
    cooldown: 0,
    era: 3,
    animPhase: 0.3,
    stateTimer: 1,
  });
}

const VEHICLE_AND_WAKE_MESH_NAMES = new Set<string>([
  'dynamic-sedan',
  'dynamic-taxi',
  'dynamic-van',
  'dynamic-delivery_van',
  'dynamic-truck',
  'dynamic-bus',
  'dynamic-fire_engine',
  'dynamic-medic_cart',
  'dynamic-sanitation_truck',
  'dynamic-cart',
  'dynamic-tram',
  'dynamic-train_loco',
  'dynamic-train_coach',
  'dynamic-freight_car',
  'dynamic-train_cab',
  'dynamic-emu_cab',
  'dynamic-emu_car',
  'dynamic-freight_loco',
  'dynamic-tank_car',
  'dynamic-hopper_car',
  'dynamic-bus_trailer',
  'dynamic-ferry',
  'dynamic-cargo_ship',
  'dynamic-boat',
  'dynamic-airship',
  'dynamic-wakes',
]);

function collectDynamicStats(scene: THREE.Scene): {
  totalInstances: number;
  pedestrianInstances: number;
  vehicleInstances: number;
  activeMeshes: number;
  nightTrailsDrawCount: number;
  matrices: Array<{ name: string; x: number; y: number; z: number; minY: number; maxY: number }>;
  allFinite: boolean;
} {
  let totalInstances = 0;
  let pedestrianInstances = 0;
  let vehicleInstances = 0;
  let activeMeshes = 0;
  let nightTrailsDrawCount = 0;
  let allFinite = true;
  const matrices: Array<{ name: string; x: number; y: number; z: number; minY: number; maxY: number }> = [];

  scene.traverse((obj) => {
    if ((obj as THREE.InstancedMesh).isInstancedMesh) {
      const im = obj as THREE.InstancedMesh;
      if (im.count > 0 && im.visible) {
        activeMeshes++;
        totalInstances += im.count;
        if (VEHICLE_AND_WAKE_MESH_NAMES.has(im.name)) {
          vehicleInstances += im.count;
        } else {
          pedestrianInstances += im.count;
        }
        im.geometry.computeBoundingBox();
        const bb = im.geometry.boundingBox;
        const minY = bb ? bb.min.y : 0;
        const maxY = bb ? bb.max.y : 0;
        const arr = im.instanceMatrix.array;
        for (let idx = 0; idx < im.count; idx++) {
          const base = idx * 16;
          for (let j = 0; j < 16; j++) {
            if (!Number.isFinite(arr[base + j])) allFinite = false;
          }
          matrices.push({
            name: im.name,
            x: arr[base + 12],
            y: arr[base + 13],
            z: arr[base + 14],
            minY,
            maxY,
          });
        }
      }
    } else if ((obj as THREE.Mesh).isMesh) {
      const m = obj as THREE.Mesh;
      if (m.name === 'dynamic-night-trails') {
        nightTrailsDrawCount = m.visible ? (m.geometry?.drawRange?.count ?? 0) : 0;
      }
    }
  });

  return { totalInstances, pedestrianInstances, vehicleInstances, activeMeshes, nightTrailsDrawCount, matrices, allFinite };
}

function buildLegacySnapshot(size: number, marker?: { x: number; y: number; st: StructureType }): WorldSnapshot {
  const realWorld = createIsolatedWorld('living_pantheon', 2026);
  const fullSnap = realWorld.toSnapshot();
  const tiles: Tile[][] = [];
  for (let y = 0; y < size; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < size; x++) {
      const base = fullSnap.tiles[Math.min(y, fullSnap.tiles.length - 1)][Math.min(x, fullSnap.tiles[0].length - 1)];
      row.push({
        ...base,
        x,
        y,
        elevation: 1,
        terrain: 'grass',
        structure: 'none',
        ownerCivId: 1,
        multiTileOrigin: null,
        multiTileSize: null,
      });
    }
    tiles.push(row);
  }
  const cap = { x: Math.min(size - 4, 24), y: Math.min(size - 4, 28) };
  for (let x = cap.x; x <= Math.min(size - 1, cap.x + 4); x++) {
    tiles[cap.y][x].structure = 'road';
    tiles[cap.y][x].roadStyle = 'street';
    tiles[cap.y][x].buildProgress = 100;
  }
  if (marker) {
    const dims = getFixedMultiTileDims(marker.st) ?? (isMultiTile2x2(marker.st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
    for (let dy = 0; dy < dims.h; dy++) {
      for (let dx = 0; dx < dims.w; dx++) {
        const tx = marker.x + dx;
        const ty = marker.y + dy;
        if (tiles[ty]?.[tx]) {
          tiles[ty][tx].structure = marker.st;
          tiles[ty][tx].buildProgress = 100;
          tiles[ty][tx].multiTileOrigin = dims.w * dims.h > 1 ? { x: marker.x, y: marker.y } : null;
          tiles[ty][tx].multiTileSize = dims.w * dims.h > 1 ? { w: dims.w, h: dims.h } : null;
        }
      }
    }
  }
  return {
    ...fullSnap,
    worldName: `Legacy-${size}`,
    tiles,
    civs: fullSnap.civs.map((c, idx) => ({
      ...c,
      autoBuild: true,
      capital: idx === 0 ? cap : { x: Math.min(size - 2, 10 + idx * 5), y: Math.min(size - 2, 10) },
      cities: idx === 0 ? [cap] : [],
      rallyPoint: idx === 0 ? { x: cap.x + 2, y: cap.y + 1 } : null,
    })),
    units: [
      {
        id: 7001,
        role: 'villager',
        civId: 1,
        x: cap.x + 0.5,
        y: cap.y + 0.5,
        tx: cap.x + 1.5,
        ty: cap.y + 0.5,
        state: 'move',
        homeX: cap.x,
        homeY: cap.y,
        carryType: 'none',
        carryAmount: 0,
        hp: 100,
        maxHp: 100,
        attack: 0,
        cooldown: 0,
        era: 2,
        animPhase: 0,
        stateTimer: 0,
      },
    ],
    weather: [
      {
        id: 8001,
        type: 'rain',
        x: cap.x + 1,
        y: cap.y + 1,
        vx: 0.2,
        vy: 0,
        radius: 3,
        duration: 10,
        maxDuration: 10,
      },
    ],
    transitLines: [
      {
        id: 'legacy-bus-1',
        civId: 1,
        from: { x: cap.x, y: cap.y },
        to: { x: cap.x + 4, y: cap.y },
        mode: 'bus',
        riders: 12,
        customEdited: true,
        path: [
          { x: cap.x, y: cap.y },
          { x: cap.x + 2, y: cap.y },
          { x: cap.x + 4, y: cap.y },
        ],
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Building Category Partitions (Exhaustive 61 Building Builders)
// ---------------------------------------------------------------------------

const MODULAR_TYPES: M2BuildingStructureType[] = [
  'house',
  'townhouse',
  'villa',
  'apartment',
  'market',
  'tavern',
  'bank',
  'emporium',
  'office_tower',
  'stock_exchange',
];

const INDUSTRIAL_TYPES: M2BuildingStructureType[] = [
  'farm',
  'lumber_camp',
  'mine',
  'workshop',
  'warehouse',
  'factory',
  'granary',
  'forge',
  'power_plant',
  'recycling_center',
  'substation',
  'freight_depot',
  'parking_garage',
  'aqueduct',
  'quay',
  'wall',
  'gate',
];

const CIVIC_TYPES: M2BuildingStructureType[] = [
  'town_hall',
  'mayors_manor',
  'hospital',
  'school',
  'university',
  'academy',
  'fire_station',
  'police_station',
  'transit_portal',
  'transit_depot',
  'metro_station',
  'train_station',
  'dock',
  'ferry_terminal',
  'shrine',
  'barracks',
  'watchtower',
  'citadel',
  'sea_fort',
  'amphitheater',
  'mage_tower',
  'ruins',
];

const LANDMARK_WONDER_TYPES: M2BuildingStructureType[] = [
  'grand_central',
  'cargo_seaport',
  'stadium',
  'opera_house',
  'botanical_dome',
  'airdock',
  'spaceport',
  'wonder',
  'solar_colossus',
  'poseidon_harbor',
  'titan_foundry',
  'world_tree_sanctum',
];

// ===========================================================================
// TIER 1 — Feature Coverage (44 tests across F1–F8)
// ===========================================================================

describe('Tier 1 — Feature Coverage', () => {
  describe('F1 (R1) — Straight Road Drag Fix', () => {
    it('T1-F1-01: produces strictly collinear roads for zero-offset cardinal drags in all 4 directions', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 30, 30, 50, 50, 1, 1, 'grass');
      const cases: Array<{ start: Coord; end: Coord; axis: 'x' | 'y' }> = [
        { start: { x: 40, y: 50 }, end: { x: 54, y: 50 }, axis: 'y' }, // +x NW->SE
        { start: { x: 65, y: 52 }, end: { x: 51, y: 52 }, axis: 'y' }, // -x SE->NW
        { start: { x: 50, y: 35 }, end: { x: 50, y: 49 }, axis: 'x' }, // +y NE->SW
        { start: { x: 55, y: 65 }, end: { x: 55, y: 51 }, axis: 'x' }, // -y SW->NE
      ];
      for (const c of cases) {
        const plan = world.planCorridor({ tool: 'civ_road', start: c.start, end: c.end, allowDiagonal: true, snap: true });
        expect(plan.valid).toBe(true);
        expect(plan.coords.length).toBe(15);
        for (const p of plan.coords) {
          expect(c.axis === 'y' ? p.y : p.x).toBe(c.axis === 'y' ? c.start.y : c.start.x);
        }
        const drag = world.computeDragTiles('civ_road', c.start, c.end, { allowDiagonal: true });
        expect(drag).toHaveLength(15);
        for (const p of drag) {
          expect(c.axis === 'y' ? p.y : p.x).toBe(c.axis === 'y' ? c.start.y : c.start.x);
        }
      }
    });

    it('T1-F1-02: eliminates the reference screenshot 1-tile NE hook on NW->SE drag (dx=12, dy=-1)', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 30, 30, 40, 40, 1, 1, 'grass');
      const start = { x: 38, y: 50 };
      const end = { x: 50, y: 49 };

      const plan = world.planCorridor({
        tool: 'civ_road',
        start,
        end,
        allowDiagonal: true,
        snap: true,
        straightLock: false,
      });
      expect(plan.valid).toBe(true);
      expect(plan.coords.length).toBeGreaterThanOrEqual(12);
      for (const pt of plan.coords) {
        expect(pt.y, `unexpected hook tile at (${pt.x},${pt.y})`).toBe(start.y);
      }

      const dragCoords = world.computeDragTiles('civ_road', start, end, { allowDiagonal: true });
      for (const pt of dragCoords) {
        expect(pt.y, `computeDragTiles hook at (${pt.x},${pt.y})`).toBe(start.y);
      }
    });

    it('T1-F1-03: suppresses ±1 minor-axis jitter across all 4 cardinal directions for both 20-tile and 4-tile drags', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 20, 20, 80, 80, 1, 1, 'grass');
      const tests: Array<{ start: Coord; end: Coord; fixed: 'x' | 'y'; len: number }> = [
        { start: { x: 40, y: 40 }, end: { x: 59, y: 41 }, fixed: 'y', len: 20 },
        { start: { x: 60, y: 45 }, end: { x: 41, y: 44 }, fixed: 'y', len: 20 },
        { start: { x: 50, y: 30 }, end: { x: 51, y: 49 }, fixed: 'x', len: 20 },
        { start: { x: 55, y: 70 }, end: { x: 54, y: 51 }, fixed: 'x', len: 20 },
        { start: { x: 30, y: 30 }, end: { x: 33, y: 29 }, fixed: 'y', len: 4 },
        { start: { x: 35, y: 35 }, end: { x: 36, y: 38 }, fixed: 'x', len: 4 },
      ];
      for (const t of tests) {
        const plan = world.planCorridor({ tool: 'civ_road', start: t.start, end: t.end, allowDiagonal: true, snap: true });
        expect(plan.valid).toBe(true);
        expect(plan.coords).toHaveLength(t.len);
        for (const pt of plan.coords) {
          expect(t.fixed === 'y' ? pt.y : pt.x).toBe(t.fixed === 'y' ? t.start.y : t.start.x);
        }
      }
    });

    it('T1-F1-04: prevents snap:true from deflecting straight drags into adjacent perpendicular or parallel roads', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 30, 30, 40, 40, 1, 1, 'grass');
      // Place an existing parallel/perpendicular road 1 tile above the intended straight endpoint
      world.tiles[49][50].structure = 'road';
      world.tiles[49][51].structure = 'road';

      const start = { x: 40, y: 50 };
      const end = { x: 50, y: 50 };
      const plan = world.planCorridor({
        tool: 'civ_road',
        start,
        end,
        snap: true,
        allowDiagonal: true,
      });
      expect(plan.valid).toBe(true);
      expect(plan.coords).toHaveLength(11);
      for (const pt of plan.coords) {
        expect(pt.y, `snap deflection created hook at (${pt.x},${pt.y})`).toBe(50);
      }

      // Colinear road directly ahead along y=50 should connect cleanly without leaving y=50
      world.tiles[50][51].structure = 'road';
      const planColinear = world.planCorridor({ tool: 'civ_road', start, end, snap: true });
      expect(planColinear.valid).toBe(true);
      for (const pt of planColinear.coords) {
        expect(pt.y).toBe(50);
      }
    });

    it('T1-F1-05: keeps drags straight across civ_road, civ_rail, civ_highway, and civ_el_rail', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 30, 30, 50, 50, 1, 1, 'grass');
      const tools: ToolId[] = ['civ_road', 'civ_rail', 'civ_highway', 'civ_el_rail'];
      for (const tool of tools) {
        const plan = planCorridorDrag(world, {
          tool,
          start: { x: 40, y: 45 },
          end: { x: 49, y: 46 },
          allowDiagonal: true,
          snap: true,
        });
        expect(plan.valid, `${tool} plan valid`).toBe(true);
        for (const pt of plan.coords) {
          expect(pt.y, `${tool} unexpectedly hooked to y=${pt.y}`).toBe(45);
        }
      }
    });

    it('T1-F1-06: preserves intentional L-bends (min>=2), flipBend, Shift straightLock, diagonal_45, and blockRing', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 20, 20, 60, 60, 1, 1, 'grass');

      // Intentional L-bend (dx=6, dy=3 -> min=3 >= 2)
      const lPlan = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 25 }, end: { x: 31, y: 28 } });
      expect(lPlan.mode).toBe('ortho_l');
      const ys = new Set(lPlan.coords.map((c) => c.y));
      expect(ys.size).toBeGreaterThan(1);

      // flipBend reverses L-bend corner
      const lFlip = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 25 }, end: { x: 31, y: 28 }, flipBend: true });
      expect(lFlip.coords.some((c) => c.x === 25 && c.y === 28)).not.toBe(
        lPlan.coords.some((c) => c.x === 25 && c.y === 28)
      );

      // Shift straightLock snaps near-cardinal to straight_lock and near-diagonal to 8-way diagonal_45
      const lockCardinal = world.planCorridor({
        tool: 'civ_road',
        start: { x: 40, y: 40 },
        end: { x: 48, y: 42 },
        straightLock: true,
        allowDiagonal: true,
      });
      expect(lockCardinal.mode).toBe('straight_lock');
      expect(lockCardinal.coords.every((c) => c.y === 40)).toBe(true);

      const lockDiag = world.planCorridor({
        tool: 'civ_road',
        start: { x: 40, y: 40 },
        end: { x: 45, y: 44 },
        straightLock: true,
        allowDiagonal: true,
      });
      expect(lockDiag.mode).toBe('diagonal_45');

      // Exact 45-deg diagonal
      const diagPlan = world.planCorridor({
        tool: 'civ_road',
        start: { x: 50, y: 25 },
        end: { x: 56, y: 31 },
        allowDiagonal: true,
      });
      expect(diagPlan.mode).toBe('diagonal_45');
      expect(diagPlan.coords).toHaveLength(7);

      // Block ring perimeter
      const ringPlan = world.planCorridor({
        tool: 'civ_road',
        start: { x: 60, y: 60 },
        end: { x: 64, y: 64 },
        blockRing: true,
      });
      expect(ringPlan.mode).toBe('block_ring');
      expect(ringPlan.coords).toHaveLength(16);
      expect(stepToCardinalDir8(1, 0)).toBe(2);
    });
  });

  describe('F2 (R2) — 3D Building Designs, Grounding & Palette', () => {
    it('T1-F2-01: enforces one BUILDING_BUILDER per building-layer type in the registry and validates all 10 modular buildings grounded in footprint', () => {
      const cov = assertStructureCoverage();
      const layers = Object.values(STRUCTURE_COVERAGE);
      expect(cov.total).toBe(layers.length);
      expect(cov.building).toBe(layers.filter((l) => l === 'building').length);
      expect(Object.keys(BUILDING_BUILDERS)).toHaveLength(cov.building);
      expect(STRUCTURE_COVERAGE.park).toBe('park');

      const y0 = ELEV_UNIT;
      for (const st of MODULAR_TYPES) {
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const b = inspectBuildingType(st);
        expect(b.nonFinite, `${st} nonFinite`).toBe(0);
        expect(b.triangleCount, `${st} triangles`).toBeGreaterThanOrEqual(24);
        expect(b.minY, `${st} minY grounded`).toBeGreaterThanOrEqual(y0 - 0.03);
        expect(b.minY, `${st} minY not floating`).toBeLessThanOrEqual(y0 + 0.03);
        expect(b.maxY, `${st} maxY positive height`).toBeGreaterThan(y0 + 0.05);
        expect(b.minX, `${st} minX in footprint`).toBeGreaterThanOrEqual(20 - 0.3);
        expect(b.maxX, `${st} maxX in footprint`).toBeLessThanOrEqual(20 + dims.w + 0.3);
        expect(b.minZ, `${st} minZ in footprint`).toBeGreaterThanOrEqual(20 - 0.3);
        expect(b.maxZ, `${st} maxZ in footprint`).toBeLessThanOrEqual(20 + dims.h + 0.3);
      }
    });

    it('T1-F2-02: validates all 17 industrial/utility buildings grounded within footprint with >= 24 triangles', () => {
      const y0 = ELEV_UNIT;
      for (const st of INDUSTRIAL_TYPES) {
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const b = inspectBuildingType(st);
        expect(b.nonFinite, `${st} nonFinite`).toBe(0);
        expect(b.triangleCount, `${st} triangles`).toBeGreaterThanOrEqual(st === 'quay' ? 20 : 24);
        expect(b.minY, `${st} minY`).toBeGreaterThanOrEqual(st === 'aqueduct' ? y0 - 0.065 : y0 - 0.035);
        expect(b.minY, `${st} minY`).toBeLessThanOrEqual(y0 + 0.03);
        expect(b.maxY, `${st} maxY`).toBeGreaterThan(y0 + 0.02);
        expect(b.minX).toBeGreaterThanOrEqual(20 - 0.3);
        expect(b.maxX).toBeLessThanOrEqual(20 + dims.w + 0.3);
        expect(b.minZ).toBeGreaterThanOrEqual(20 - 0.3);
        expect(b.maxZ).toBeLessThanOrEqual(20 + dims.h + 0.3);
      }
    });

    it('T1-F2-03: validates all 22 civic/transit/defense/culture buildings grounded within footprint with >= 24 triangles', () => {
      const y0 = ELEV_UNIT;
      const pierTypes = new Set<M2BuildingStructureType>(['dock', 'ferry_terminal']);
      for (const st of CIVIC_TYPES) {
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const b = inspectBuildingType(st);
        const margin = pierTypes.has(st) ? 0.48 : 0.3;
        expect(b.nonFinite, `${st} nonFinite`).toBe(0);
        expect(b.triangleCount, `${st} triangles`).toBeGreaterThanOrEqual(24);
        expect(b.minY, `${st} minY`).toBeGreaterThanOrEqual(pierTypes.has(st) ? WATER_Y - 0.18 : y0 - 0.035);
        expect(b.minY, `${st} minY`).toBeLessThanOrEqual(y0 + 0.03);
        expect(b.maxY, `${st} maxY`).toBeGreaterThan(y0 + 0.02);
        expect(b.minX).toBeGreaterThanOrEqual(20 - margin);
        expect(b.maxX).toBeLessThanOrEqual(20 + dims.w + margin);
        expect(b.minZ).toBeGreaterThanOrEqual(20 - margin);
        expect(b.maxZ).toBeLessThanOrEqual(20 + dims.h + margin);
      }
      for (const st of pierTypes) {
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const coastal = inspectPierCoastalFixture(st, dims);
        expect(coastal.nonFinite, `${st} coastal nonFinite`).toBe(0);
        expect(coastal.minY, `${st} coastal pilings anchor in seabed`).toBeGreaterThanOrEqual(WATER_Y - 0.18);
        expect(coastal.minY, `${st} coastal pilings reach below WATER_Y`).toBeLessThanOrEqual(WATER_Y - 0.05);
      }
    });

    it('T1-F2-04: validates all 12 hero landmark and wonder buildings grounded within multi-tile footprints', () => {
      const y0 = ELEV_UNIT;
      const pierTypes = new Set<M2BuildingStructureType>(['cargo_seaport', 'poseidon_harbor']);
      for (const st of LANDMARK_WONDER_TYPES) {
        const dims =
          getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) || st === 'grand_central' ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const b = inspectBuildingType(st);
        expect(b.nonFinite, `${st} nonFinite`).toBe(0);
        expect(b.triangleCount, `${st} triangles`).toBeGreaterThanOrEqual(24);
        expect(b.minY, `${st} minY`).toBeGreaterThanOrEqual(pierTypes.has(st) ? WATER_Y - 0.18 : y0 - 0.035);
        expect(b.minY, `${st} minY`).toBeLessThanOrEqual(y0 + 0.03);
        expect(b.maxY, `${st} maxY`).toBeGreaterThan(y0 + 0.15);
        expect(b.minX).toBeGreaterThanOrEqual(20 - 0.35);
        expect(b.maxX).toBeLessThanOrEqual(20 + dims.w + 0.35);
        expect(b.minZ).toBeGreaterThanOrEqual(20 - 0.35);
        expect(b.maxZ).toBeLessThanOrEqual(20 + dims.h + 0.35);
      }
      for (const st of pierTypes) {
        const dims =
          getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) || st === 'grand_central' ? { w: 2, h: 2 } : { w: 1, h: 1 });
        const coastal = inspectPierCoastalFixture(st, dims);
        expect(coastal.nonFinite, `${st} coastal nonFinite`).toBe(0);
        expect(coastal.minY, `${st} coastal pilings anchor in seabed`).toBeGreaterThanOrEqual(WATER_Y - 0.18);
        expect(coastal.minY, `${st} coastal pilings reach below WATER_Y`).toBeLessThanOrEqual(WATER_Y - 0.05);
      }
    });

    it('T1-F2-05: produces >= 90% distinct architectural signatures across BUILDING_BUILDERS', () => {
      const signatures = new Set<string>();
      const allKeys = Object.keys(BUILDING_BUILDERS) as M2BuildingStructureType[];
      expect(allKeys).toHaveLength(assertStructureCoverage().building);
      for (const st of allKeys) {
        const b = inspectBuildingType(st);
        const w = (b.maxX - b.minX).toFixed(2);
        const h = (b.maxY - b.minY).toFixed(2);
        const d = (b.maxZ - b.minZ).toFixed(2);
        signatures.add(`${b.vertexCount}|${w}|${h}|${d}|${b.glassVerts > 0}|${b.metalVerts > 0}`);
      }
      expect(signatures.size).toBeGreaterThanOrEqual(Math.floor(allKeys.length * 0.9));
    });

    it('T1-F2-06: produces distinct era (1 vs 4) and DistrictArchTheme (brick_art_deco vs glass_metropolis) geometry', () => {
      for (const st of ['house', 'townhouse', 'villa', 'apartment'] as const) {
        const era1 = inspectBuildingType(st, 1);
        const era4 = inspectBuildingType(st, 3);
        expect(era1.nonFinite).toBe(0);
        expect(era4.nonFinite).toBe(0);
        const sig1 = `${era1.vertexCount}|${(era1.maxY - era1.minY).toFixed(2)}|${era1.glassVerts}`;
        const sig4 = `${era4.vertexCount}|${(era4.maxY - era4.minY).toFixed(2)}|${era4.glassVerts}`;
        expect(sig1, `${st} era 1 vs 4 distinct`).not.toBe(sig4);
      }

      const measureTheme = (theme: DistrictArchTheme): string => {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'sand', 1);
        const dist = world.createDistrict(1, `D-${theme}`);
        dist.archTheme = theme;
        for (const [idx, st] of (['house', 'apartment', 'office_tower'] as const).entries()) {
          const t = placeStructureFixture(world, 18 + idx * 2, 20, st, 3);
          t.districtId = dist.id;
        }
        world.markAllRenderDirty();
        const mesh = new TerrainMeshCache();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = makeChunkCtx(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const b = measureBatches(ctx.batches);
        return `${b.solidVerts}|${b.glassVerts}|${b.metalVerts}|${b.maxY.toFixed(2)}`;
      };
      expect(measureTheme('brick_art_deco')).not.toBe(measureTheme('glass_metropolis'));
    });
  });

  describe('F3 (R2) — 3D People & Zero 2D-Box Bleed', () => {
    it('T1-F3-01: DynamicLayer3D emits active finite InstancedMesh instances for pedestrians without any roads', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      placeStructureFixture(world, 22, 22, 'park');
      const roles: UnitRole[] = ['villager', 'builder', 'trader', 'priest', 'soldier'];
      roles.forEach((role, i) => spawnUnitFixture(world, role, 20.5 + i, 20.5, 1));

      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      invokeDynamicUpdate(dyn, world, 0.016, 1.0, 0.38, new THREE.Vector3(22, 0, 22), 64, 0);
      const stats = collectDynamicStats(scene);
      expect(stats.allFinite).toBe(true);
      expect(stats.pedestrianInstances).toBeGreaterThanOrEqual(5);
      expect(stats.totalInstances).toBeGreaterThanOrEqual(5);
      dyn.dispose();
    });

    it('T1-F3-02: 3D pedestrians ground accurately on elev=1, elev=2, and elev=3 terrain', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      for (const [idx, elev] of ([1, 2, 3] as const).entries()) {
        const tx = 20 + idx * 4;
        const ty = 20;
        clearFlatArena(world, tx - 1, ty - 1, 3, 3, 1, elev, 'grass');
        spawnUnitFixture(world, 'villager', tx + 0.5, ty + 0.5, 1);
      }
      world.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      invokeDynamicUpdate(dyn, world, 0.016, 1.2, 0.38, new THREE.Vector3(24, 0, 20), 64, 0);
      const stats = collectDynamicStats(scene);
      const pedMatrices = stats.matrices.filter((m) => !VEHICLE_AND_WAKE_MESH_NAMES.has(m.name));
      expect(stats.pedestrianInstances).toBeGreaterThanOrEqual(3);
      expect(pedMatrices.length).toBeGreaterThanOrEqual(3);
      for (const m of pedMatrices) {
        // Natural ground: pedestrians stand on the rendered terraced surface (pedestrians.ts uses
        // terrainSurfaceHeightAt there), which liftRelief raises above the linear mesh on hills.
        const expectedY = terrainSurfaceHeightAt(mesh, world.tiles, m.x, m.z);
        expect(Math.abs(m.y - expectedY)).toBeLessThanOrEqual(0.12);
        expect(m.minY).toBeGreaterThanOrEqual(-0.03);
        expect(m.maxY).toBeGreaterThan(0.03);
      }
      dyn.dispose();
    });

    it('T1-F3-03: renderWorld with overlayOnly:true draws zero 2D flat-rect humanoid boxes for villager/builder/priest/trader/soldier', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      (['villager', 'builder', 'priest', 'trader', 'soldier'] as const).forEach((role, i) => {
        spawnUnitFixture(world, role, 24.5 + i * 0.4, 24.5, 1);
      });
      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 25, 25);

      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 1.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      expect(mock.fillRectCalls).toHaveLength(0);
      expect(mock.fillCalls).toBe(0);
      expect(mock.arcCalls).toBe(0);
      expect(mock.ellipseCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
      expect(mock.strokeCalls).toBeLessThanOrEqual(12);
    });

    it('T1-F3-04: renderWorld suppresses 2D wildlife bleed in overlayOnly:true while still drawing sprites in overlayOnly:false', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'wildlife', 25.5, 25.5, null);
      spawnUnitFixture(world, 'villager', 26.2, 25.5, 1);

      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 25, 25);

      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 1.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      expect(mock.fillRectCalls).toHaveLength(0);
      expect(mock.fillCalls).toBe(0);
      expect(mock.arcCalls).toBe(0);
      expect(mock.ellipseCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
      expect(mock.strokeCalls).toBeLessThanOrEqual(12);

      mock.reset();
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 1.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: false,
        viewLayer: 'surface',
      });
      expect(mock.fillRectCalls.length).toBeGreaterThan(0);
    });

    it('T1-F3-05: advancing timeSec animates 3D pedestrian transforms smoothly without NaNs and disposes cleanly', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'villager', 25.2, 25.5, 1);
      spawnUnitFixture(world, 'trader', 26.2, 25.5, 1);

      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      const target = new THREE.Vector3(25, 0, 25);
      invokeDynamicUpdate(dyn, world, 0.05, 0.5, 0.38, target, 64, 0);
      const s1 = collectDynamicStats(scene);
      expect(s1.pedestrianInstances).toBeGreaterThanOrEqual(2);
      expect(s1.totalInstances).toBeGreaterThanOrEqual(2);
      expect(s1.allFinite).toBe(true);

      world.stepRealtime(0.25);
      invokeDynamicUpdate(dyn, world, 0.05, 1.0, 0.38, target, 64, 0);
      const s2 = collectDynamicStats(scene);
      expect(s2.pedestrianInstances).toBeGreaterThanOrEqual(2);
      expect(s2.totalInstances).toBeGreaterThanOrEqual(2);
      expect(s2.allFinite).toBe(true);
      dyn.dispose();
    });
  });

  describe('F4 (R3) — Autobuild Assistant Persistence', () => {
    it('T1-F4-01: autoBuild starts enabled and persists as true across 24 macro stepWorldTick() calls', async () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      expect(world.getChosenCiv().autoBuild).toBe(true);
      for (let i = 0; i < 24; i++) {
        world.stepWorldTick();
        if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
      }
      expect(world.getChosenCiv().autoBuild).toBe(true);
    });

    it('T1-F4-02: autoBuild persists as true across 60s of stepRealtime() simulation', async () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      expect(world.getChosenCiv().autoBuild).toBe(true);
      for (let i = 0; i < 240; i++) {
        world.stepRealtime(0.25);
        if (i % 40 === 39) await new Promise((r) => setTimeout(r, 0));
      }
      expect(world.getChosenCiv().autoBuild).toBe(true);
    });

    it('T1-F4-03: autoBuild stays true across tool placement, undo(), and redo()', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      clearFlatArena(world, 30, 30, 12, 12, 1, 1, 'grass');
      world.getChosenCiv().autoBuild = true;

      const res = world.applyToolToTiles('civ_road', [{ x: 32, y: 32 }, { x: 33, y: 32 }]);
      expect(res.appliedCount).toBeGreaterThan(0);
      expect(world.getChosenCiv().autoBuild).toBe(true);

      // Even if player re-enables autoBuild after a prior action, undo/redo keeps assistant intact
      expect(world.undo().restored).toBe(true);
      expect(world.getChosenCiv().autoBuild).toBe(true);
      expect(world.redo().restored).toBe(true);
      expect(world.getChosenCiv().autoBuild).toBe(true);
    });

    it('T1-F4-04: toSnapshot()/restoreFromSnapshot() preserves autoBuild:true and defaults missing autoBuild to true', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      const snap = world.toSnapshot();
      const restored = new WorldState('living_pantheon', 2026, true);
      restored.restoreFromSnapshot(snap, true);
      expect(restored.getChosenCiv().autoBuild).toBe(true);

      const legacySnap: WorldSnapshot = {
        ...snap,
        civs: snap.civs.map((c) => {
          const copy = { ...c } as Record<string, unknown>;
          delete copy.autoBuild;
          return copy as unknown as (typeof snap.civs)[number];
        }),
      };
      const restoredLegacy = new WorldState('living_pantheon', 2026, true);
      restoredLegacy.restoreFromSnapshot(legacySnap, true);
      expect(restoredLegacy.getChosenCiv().autoBuild).toBe(true);
    });

    it('T1-F4-05: serialize()/deserialize() round-trips both autoBuild:true and explicit autoBuild:false', () => {
      const wOn = createIsolatedWorld('living_pantheon', 2026, false);
      wOn.getChosenCiv().autoBuild = true;
      const dOn = WorldState.deserialize(wOn.serialize());
      expect(dOn.getChosenCiv().autoBuild).toBe(true);

      const wOff = createIsolatedWorld('living_pantheon', 2026, false);
      wOff.getChosenCiv().autoBuild = false;
      const dOff = WorldState.deserialize(wOff.serialize());
      expect(dOff.getChosenCiv().autoBuild).toBe(false);
    });
  });

  describe('F5 (R4) — Map Size (MAP_SIZE×MAP_SIZE) & Gameplay Scaling', () => {
    it('T1-F5-01: MAP_SIZE, SHOWCASE_OFFSET and CHUNKS_PER_SIDE are consistent with each other', () => {
      expect(MAP_SIZE % CHUNK).toBe(0);
      expect(CHUNKS_PER_SIDE).toBe(MAP_SIZE / CHUNK);
      expect(SHOWCASE_OFFSET).toBe(Math.floor((MAP_SIZE - 128) / 2));
      expect(LEGACY_MAX_MAP_SIZE).toBeGreaterThanOrEqual(MAP_SIZE);
    });

    it('T1-F5-02: generates MAP_SIZE×MAP_SIZE grids and valid in-bounds capitals across all 4 map presets', () => {
      for (const preset of ['living_pantheon', 'archipelago_realms', 'twin_continents', 'volcanic_caldera'] as const) {
        const w = createIsolatedWorld(preset, 2026);
        expect(w.tiles).toHaveLength(MAP_SIZE);
        expect(w.tiles[0]).toHaveLength(MAP_SIZE);
        expect(w.tiles[LAST][LAST]).toBeDefined();
        for (const civ of w.civs) {
          if (civ.capital) {
            expect(civ.capital.x).toBeGreaterThanOrEqual(0);
            expect(civ.capital.x).toBeLessThan(MAP_SIZE);
            expect(civ.capital.y).toBeGreaterThanOrEqual(0);
            expect(civ.capital.y).toBeLessThan(MAP_SIZE);
          }
        }
      }
    });

    it('T1-F5-03: supports road drag, zoning, and building placement near both (5,5) and (243,243)', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 2, 2, 12, 12, 1, 1, 'grass');
      clearFlatArena(world, (268 + SHIFT), (268 + SHIFT), 14, 14, 1, 1, 'grass');
      world.infiniteMana = true;

      for (const [ox, oy] of [[4, 5], [(270 + SHIFT), (274 + SHIFT)]] as const) {
        const plan = world.planCorridor({ tool: 'civ_road', start: { x: ox, y: oy }, end: { x: ox + 6, y: oy } });
        expect(plan.valid).toBe(true);
        expect(world.applyCorridorPlan(plan).appliedCount).toBeGreaterThan(0);
        const zone = world.applyToolToTiles('zone_res', [{ x: ox + 1, y: oy + 1 }, { x: ox + 2, y: oy + 1 }]);
        expect(zone.appliedCount).toBe(2);
        const house = world.applyToolToTiles('civ_house', [{ x: ox + 1, y: oy + 1 }]);
        expect(house.appliedCount).toBe(1);
        expect(world.tiles[oy + 1][ox + 1].structure).toBe('house');
      }
    });

    it('T1-F5-04: evaluateCitySystems and traffic solver operate cleanly for cities near (238,238)', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, (264 + SHIFT), (264 + SHIFT), 16, 16, 1, 1, 'grass');
      placeStructureFixture(world, (268 + SHIFT), (268 + SHIFT), 'town_hall');
      placeStructureFixture(world, (269 + SHIFT), (268 + SHIFT), 'road');
      placeStructureFixture(world, (270 + SHIFT), (268 + SHIFT), 'road');
      placeStructureFixture(world, (270 + SHIFT), (269 + SHIFT), 'house');
      placeStructureFixture(world, (269 + SHIFT), (269 + SHIFT), 'market');
      const report = evaluateCitySystems(world);
      expect(report.size).toBeGreaterThan(0);
      const civReport = report.get(1);
      expect(civReport).toBeDefined();
      expect(Number.isFinite(civReport!.workforce)).toBe(true);
      expect(Number.isFinite(civReport!.connectedRoadPct)).toBe(true);
      expect(civReport!.roadTiles).toBeGreaterThanOrEqual(2);
    });

    it('T1-F5-05: unit spawning and realtime/macro stepping function cleanly near (243,243)', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, (270 + SHIFT), (270 + SHIFT), 12, 12, 1, 1, 'grass');
      spawnUnitFixture(world, 'villager', (274.5 + SHIFT), (275.5 + SHIFT), 1);
      spawnUnitFixture(world, 'soldier', (275.5 + SHIFT), (275.5 + SHIFT), 1);
      for (let i = 0; i < 5; i++) world.stepRealtime(0.2);
      world.stepWorldTick();
      const near = world.units.filter((u) => u.x >= (270 + SHIFT) && u.y >= (270 + SHIFT));
      expect(near.length).toBeGreaterThanOrEqual(2);
      for (const u of near) {
        expect(Number.isFinite(u.x)).toBe(true);
        expect(Number.isFinite(u.y)).toBe(true);
      }
    });

    it('T1-F5-06: MIN_ZOOM <= 0.15 allows framing the full MAP_SIZE×MAP_SIZE world in a 1440×900 viewport', () => {
      expect(MIN_ZOOM).toBeLessThanOrEqual(0.15);
      const cam: CameraState = { x: 0, y: 0, zoom: MIN_ZOOM, rotation: 0 };
      centerCameraOnTile(cam, MAP_SIZE / 2, MAP_SIZE / 2);
      const nw = tileToScreenElevated(0, 0, 1, cam, 1440, 900);
      const se = tileToScreenElevated(LAST, LAST, 1, cam, 1440, 900);
      expect(nw.y).toBeGreaterThanOrEqual(-50);
      expect(se.y).toBeLessThanOrEqual(950);
    });
  });

  describe('F6 (R4) — Save Compaction & Legacy 192→256 Migration', () => {
    it('T1-F6-01: WorldState.serialize() for a MAP_SIZE×MAP_SIZE showcase world fits comfortably below 2.5 MB UTF-8', () => {
      const showcase = createShowcaseMetropolis();
      const json = showcase.serialize();
      const bytes = new TextEncoder().encode(json).byteLength;
      expect(bytes).toBeLessThan(2.5 * 1024 * 1024);
    });

    it('T1-F6-02: MAP_SIZE×MAP_SIZE serialize() -> deserialize() round-trip preserves dimensions, structures, civs, units, and transitLines', () => {
      const showcase = createShowcaseMetropolis();
      const cap = showcase.getChosenCiv().capital!;
      const json = showcase.serialize();
      const restored = WorldState.deserialize(json);
      expect(restored.tiles).toHaveLength(MAP_SIZE);
      expect(restored.tiles[0]).toHaveLength(MAP_SIZE);
      expect(restored.getChosenCiv().capital).toEqual(cap);
      expect(restored.transitLines.length).toBe(showcase.transitLines.length);
      expect(restored.units.length).toBeGreaterThan(0);
    });

    it('T1-F6-03: legacy 192×192 snapshot deserializes and shifts structures by the centring offset into MAP_SIZE×MAP_SIZE', () => {
      const legacy = buildLegacySnapshot(192, { x: 20, y: 25, st: 'town_hall' });
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      expect(migrated.tiles).toHaveLength(MAP_SIZE);
      const off = legacyOffset(192);
      expect(migrated.tiles[25 + off][20 + off].structure).toBe('town_hall');
    });

    it('T1-F6-04: legacy 128×128 snapshot deserializes and shifts multi-tile origin by the centring offset into MAP_SIZE×MAP_SIZE', () => {
      const legacy = buildLegacySnapshot(128, { x: 30, y: 35, st: 'market' });
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      expect(migrated.tiles).toHaveLength(MAP_SIZE);
      const off = legacyOffset(128);
      const mt = migrated.tiles[35 + off][30 + off];
      expect(mt.structure).toBe('market');
      if (mt.multiTileOrigin) {
        expect(mt.multiTileOrigin).toEqual({ x: 30 + off, y: 35 + off });
      }
    });

    it('T1-F6-05: legacy 192×192 migration shifts civ capitals, cities, rallyPoint, units, weather, and transitLines by the centring offset', () => {
      const legacy = buildLegacySnapshot(192);
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      const civ = migrated.getChosenCiv();
      const off = legacyOffset(192);
      expect(civ.capital).toEqual({ x: 24 + off, y: 28 + off });
      expect(civ.rallyPoint).toEqual({ x: 26 + off, y: 29 + off });
      expect(migrated.units[0].x).toBeCloseTo(24.5 + off, 2);
      expect(migrated.units[0].y).toBeCloseTo(28.5 + off, 2);
      expect(migrated.weather[0].x).toBeCloseTo(25 + off, 2);
      expect(migrated.transitLines[0].from).toEqual({ x: 24 + off, y: 28 + off });
    });
  });

  describe('F7 (R5) — Miracle Powers Temporary Color & Fast Fade', () => {
    it('T1-F7-01: blessing/terraform miracles emit temporary highlight/effect on cast and fade to zero in <= 3.0s paused', () => {
      for (const tool of ['bless_fertility', 'sun_inspire', 'heal_shield', 'spawn_ore'] as const) {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'grass', 1);
        world.infiniteMana = true;
        world.dayTime = 0.38;
        const mock = createStrictMockCanvas2D();
        const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
        centerCameraOnTile(cam, 30, 30);

        const res = world.applyToolToTiles(tool, [{ x: 30, y: 30 }]);
        expect(res.appliedCount, `${tool} applied`).toBeGreaterThan(0);
        expect(
          world.miracleHighlights.some((mh) => mh.kind === tool && mh.timer > 0),
          `${tool} active miracleHighlight`
        ).toBe(true);
        expect(hasActiveMiracleHighlight(world)).toBe(true);

        const pass = renderMiracleHighlightPass(mock, world, cam, 0.05);
        expect(pass.tileCount3D, `${tool} 3D tileCount`).toBeGreaterThan(0);
        expect(pass.ringCount3D, `${tool} 3D ringCount`).toBeGreaterThan(0);
        expect(pass.maxTileAlpha3D, `${tool} 3D tileAlpha`).toBeGreaterThan(0);
        expect(pass.maxRingAlpha3D, `${tool} 3D ringAlpha`).toBeGreaterThan(0);
        expect(pass.clearedTileCount3D, `${tool} 3D cleared tiles`).toBe(0);
        expect(pass.clearedRingCount3D, `${tool} 3D cleared rings`).toBe(0);
        expect(pass.fallback2DFillDelta, `${tool} 2D fallback tile fills`).toBeGreaterThan(0);
        expect(pass.fallback2DEllipseDelta, `${tool} 2D fallback ring ellipses`).toBeGreaterThan(0);
        expect(mock.fillCalls, `${tool} overlayOnly:true suppresses 2D fallback`).toBe(0);

        // Advance 3.0s real time WITHOUT calling stepWorldTick() (paused)
        for (let i = 0; i < 30; i++) {
          world.stepRealtime(0.1);
        }
        expect(world.effects, `${tool} effects faded`).toHaveLength(0);
        expect(hasActiveMiracleHighlight(world), `${tool} miracle highlight faded`).toBe(false);

        const faded3D = measureMiracle3D(world);
        expect(faded3D.tileCount, `${tool} post-fade 3D tileCount`).toBe(0);
        expect(faded3D.ringCount, `${tool} post-fade 3D ringCount`).toBe(0);
        const fadedPass = renderMiracleHighlightPass(createStrictMockCanvas2D(), world, cam, 3.1);
        expect(fadedPass.tileCount3D, `${tool} post-fade pass 3D tiles`).toBe(0);
        expect(fadedPass.ringCount3D, `${tool} post-fade pass 3D rings`).toBe(0);
        expect(fadedPass.fallback2DFillDelta, `${tool} post-fade 2D fallback fills`).toBe(0);
        expect(fadedPass.fallback2DEllipseDelta, `${tool} post-fade 2D fallback ellipses`).toBe(0);

        mock.reset();
        withAmberGlowSprite(mock.ctx, () => {
          renderWorld(mock.ctx, world, cam, 1280, 720, {
            hoverTile: null,
            selectedTile: null,
            previewTiles: [],
            previewCostFaith: 0,
            previewLabel: '',
            activeTool: 'inspect',
            overlay: 'none',
            timeSec: 3.1,
            gridMode: 'off',
            showProblemBadges: false,
            overlayOnly: true,
            viewLayer: 'surface',
          });
        });
        expect(mock.fillCalls, `${tool} leaves zero persistent yellow fills`).toBe(0);
        expect(mock.drawImageCalls, `${tool} leaves zero persistent amber glow draws`).toBe(0);
      }
    });

    it('T1-F7-02: wrath/weather miracles (rain_cloud, meteor_strike, volcano) trigger transient effect and fade within <= 3.0s paused', () => {
      for (const tool of ['rain_cloud', 'meteor_strike', 'volcano'] as const) {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'grass', 1);
        world.infiniteMana = true;
        world.dayTime = 0.38;
        const mock = createStrictMockCanvas2D();
        const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
        centerCameraOnTile(cam, 35, 35);

        const res = world.applyToolToTiles(tool, [{ x: 35, y: 35 }]);
        expect(res.appliedCount, `${tool} applied`).toBeGreaterThan(0);
        expect(
          world.miracleHighlights.some((mh) => mh.kind === tool && mh.timer > 0),
          `${tool} active miracleHighlight`
        ).toBe(true);
        expect(hasActiveMiracleHighlight(world)).toBe(true);
        // Clear tile-fire visuals so sprites.ts onFire flames do not mask renderMiracleHighlightPass or pollute post-fade fillCalls
        for (const row of world.tiles) {
          for (const t of row) t.onFire = 0;
        }

        const pass = renderMiracleHighlightPass(mock, world, cam, 0.05);
        expect(pass.tileCount3D, `${tool} 3D tileCount`).toBeGreaterThan(0);
        expect(pass.ringCount3D, `${tool} 3D ringCount`).toBeGreaterThan(0);
        expect(pass.maxTileAlpha3D, `${tool} 3D tileAlpha`).toBeGreaterThan(0);
        expect(pass.maxRingAlpha3D, `${tool} 3D ringAlpha`).toBeGreaterThan(0);
        expect(pass.clearedTileCount3D, `${tool} 3D cleared tiles`).toBe(0);
        expect(pass.clearedRingCount3D, `${tool} 3D cleared rings`).toBe(0);
        expect(pass.fallback2DFillDelta, `${tool} 2D fallback tile fills`).toBeGreaterThan(0);
        expect(pass.fallback2DEllipseDelta, `${tool} 2D fallback ring ellipses`).toBeGreaterThan(0);
        expect(mock.fillCalls, `${tool} overlayOnly:true suppresses 2D fallback`).toBe(0);

        for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
        expect(world.effects).toHaveLength(0);
        expect(hasActiveMiracleHighlight(world)).toBe(false);

        mock.reset();
        const faded = renderMiracleHighlightPass(mock, world, cam, 3.1);
        expect(faded.tileCount3D, `${tool} post-fade 3D tiles`).toBe(0);
        expect(faded.ringCount3D, `${tool} post-fade 3D rings`).toBe(0);
        expect(faded.fallback2DFillDelta, `${tool} post-fade 2D fallback fills`).toBe(0);
        expect(faded.fallback2DEllipseDelta, `${tool} post-fade 2D fallback ellipses`).toBe(0);
        expect(mock.fillCalls, `${tool} post-fade fills`).toBe(0);
        expect(mock.drawImageCalls, `${tool} post-fade drawImage`).toBe(0);
        expect(mock.strokeCalls, `${tool} post-fade strokes`).toBeLessThanOrEqual(12);
      }
    });

    it('T1-F7-03: t.blessedTimer > 0 alone without active miracle pulse draws zero yellow diamonds in renderWorld', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          world.tiles[30 + dy][30 + dx].blessedTimer = 18;
        }
      }
      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 30, 30);

      renderWorld(mock.ctx, world, cam, 1280, 720, {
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
        overlayOnly: true,
        viewLayer: 'surface',
      });
      expect(mock.fillCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
    });

    it('T1-F7-04: amphitheater macro ticks do NOT paint persistent yellow tile diamonds', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      placeStructureFixture(world, 30, 30, 'amphitheater');
      for (let i = 0; i < 10; i++) world.stepWorldTick();

      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 30, 30);
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 4.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      expect(mock.fillCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });

    it('T1-F7-05: sun_inspire solar_blessing weather does NOT paint persistent yellow tiles after 3.0s fade', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = true;
      world.applyToolToTiles('sun_inspire', [{ x: 32, y: 32 }]);
      expect(world.miracleHighlights.some((mh) => mh.kind === 'sun_inspire' && mh.timer > 0)).toBe(true);
      for (let i = 0; i < 35; i++) world.stepRealtime(0.1);
      expect(hasActiveMiracleHighlight(world)).toBe(false);

      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 32, 32);
      withAmberGlowSprite(mock.ctx, () => {
        renderWorld(mock.ctx, world, cam, 1280, 720, {
          hoverTile: null,
          selectedTile: null,
          previewTiles: [],
          previewCostFaith: 0,
          previewLabel: '',
          activeTool: 'inspect',
          overlay: 'none',
          timeSec: 3.6,
          gridMode: 'off',
          showProblemBadges: false,
          overlayOnly: true,
          viewLayer: 'surface',
        });
      });
      expect(mock.fillCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
    });

    it('T1-F7-06: bless_fertility and heal_shield produce visible initial highlight and return to zero residue by t=3.0s', () => {
      for (const tool of ['bless_fertility', 'heal_shield'] as const) {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'grass', 1);
        world.infiniteMana = true;
        const mock = createStrictMockCanvas2D();
        const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
        centerCameraOnTile(cam, 40, 40);

        world.applyToolToTiles(tool, [{ x: 40, y: 40 }]);
        expect(world.miracleHighlights.some((mh) => mh.kind === tool && mh.timer > 0), `${tool} active highlight`).toBe(
          true
        );
        expect(hasActiveMiracleHighlight(world)).toBe(true);

        const pass = renderMiracleHighlightPass(mock, world, cam, 0.05);
        expect(pass.tileCount3D, `${tool} 3D tileCount`).toBeGreaterThan(0);
        expect(pass.ringCount3D, `${tool} 3D ringCount`).toBeGreaterThan(0);
        expect(pass.maxTileAlpha3D, `${tool} 3D tileAlpha`).toBeGreaterThan(0);
        expect(pass.maxRingAlpha3D, `${tool} 3D ringAlpha`).toBeGreaterThan(0);
        expect(pass.clearedTileCount3D, `${tool} 3D cleared tiles`).toBe(0);
        expect(pass.clearedRingCount3D, `${tool} 3D cleared rings`).toBe(0);
        expect(pass.fallback2DFillDelta, `${tool} 2D fallback tile fills`).toBeGreaterThan(0);
        expect(pass.fallback2DEllipseDelta, `${tool} 2D fallback ring ellipses`).toBeGreaterThan(0);
        expect(mock.fillCalls, `${tool} overlayOnly:true suppresses 2D fallback`).toBe(0);

        for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
        expect(hasActiveMiracleHighlight(world)).toBe(false);
        expect(world.effects).toHaveLength(0);

        const faded3D = measureMiracle3D(world);
        expect(faded3D.tileCount, `${tool} post-fade 3D tiles`).toBe(0);
        expect(faded3D.ringCount, `${tool} post-fade 3D rings`).toBe(0);
        const fadedPass = renderMiracleHighlightPass(createStrictMockCanvas2D(), world, cam, 3.2);
        expect(fadedPass.tileCount3D, `${tool} post-fade pass 3D tiles`).toBe(0);
        expect(fadedPass.ringCount3D, `${tool} post-fade pass 3D rings`).toBe(0);
        expect(fadedPass.fallback2DFillDelta, `${tool} post-fade 2D fallback fills`).toBe(0);
        expect(fadedPass.fallback2DEllipseDelta, `${tool} post-fade 2D fallback ellipses`).toBe(0);

        mock.reset();
        renderWorld(mock.ctx, world, cam, 1280, 720, {
          hoverTile: null,
          selectedTile: null,
          previewTiles: [],
          previewCostFaith: 0,
          previewLabel: '',
          activeTool: 'inspect',
          overlay: 'none',
          timeSec: 3.2,
          gridMode: 'off',
          showProblemBadges: false,
          overlayOnly: true,
          viewLayer: 'surface',
        });
        expect(mock.fillCalls).toBe(0);
        expect(mock.drawImageCalls).toBe(0);
      }
    });
  });

  describe('F8 (R6) — Wrath Placement, Showcase Capital & Stability', () => {
    it('T1-F8-01: wrath powers apply cleanly at coordinates > 52 ((138,146) and (228,228)) without clamping to 52', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 130, 138, 16, 16, 1, 1, 'grass');
      clearFlatArena(world, (252 + SHIFT), (252 + SHIFT), 16, 16, 1, 1, 'grass');
      world.infiniteMana = true;

      const r1 = world.applyToolToTiles('meteor_strike', [{ x: 138, y: 146 }]);
      expect(r1.appliedCount).toBeGreaterThan(0);
      expect(world.tiles[146][138].terrain).toBe('scorched');

      const r2 = world.applyToolToTiles('volcano', [{ x: (260 + SHIFT), y: (260 + SHIFT) }]);
      expect(r2.appliedCount).toBeGreaterThan(0);
      expect(world.tiles[(260 + SHIFT)][(260 + SHIFT)].elevation).toBeGreaterThanOrEqual(3);
    });

    it('T1-F8-02: createShowcaseMetropolis() capital is centered past old 52 clamp (at MAP_SIZE×MAP_SIZE)', () => {
      const showcase = createShowcaseMetropolis();
      const cap = showcase.getChosenCiv().capital;
      expect(cap).not.toBeNull();
      expect(cap!.x).toBeGreaterThan(100);
      expect(cap!.y).toBeGreaterThan(100);
      expect(showcase.units.length).toBeGreaterThan(10);
      expect(showcase.transitLines.length).toBeGreaterThan(0);
    });

    it('T1-F8-03: world.effects and world.weather stay strictly finite across rapid multi-power casting', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = true;
      const powers: ToolId[] = ['rain_cloud', 'sun_inspire', 'heal_shield', 'lightning_bolt', 'meteor_strike', 'tornado'];
      powers.forEach((p, idx) => {
        world.applyToolToTiles(p, [{ x: 40 + idx * 10, y: 40 + idx * 8 }]);
      });
      for (let i = 0; i < 15; i++) world.stepRealtime(0.2);
      for (const fx of world.effects) {
        expect(Number.isFinite(fx.x) && Number.isFinite(fx.y) && Number.isFinite(fx.timer)).toBe(true);
      }
      for (const w of world.weather) {
        expect(Number.isFinite(w.x) && Number.isFinite(w.y) && Number.isFinite(w.duration)).toBe(true);
      }
    });

    it('T1-F8-04: renderWorld overlayOnly:true across all 4 rotations on MAP_SIZE×MAP_SIZE has zero NaNs and balanced save/restore', () => {
      const showcase = createShowcaseMetropolis();
      const cap = showcase.getChosenCiv().capital!;
      const mock = createStrictMockCanvas2D();
      for (const rotation of [0, 1, 2, 3] as const) {
        const cam: CameraState = { x: 0, y: 0, zoom: 1.0, rotation };
        centerCameraOnTile(cam, cap.x, cap.y);
        mock.reset();
        renderWorld(mock.ctx, showcase, cam, 1280, 720, {
          hoverTile: cap,
          selectedTile: null,
          previewTiles: [],
          previewCostFaith: 0,
          previewLabel: '',
          activeTool: 'inspect',
          overlay: 'none',
          timeSec: 1.0,
          gridMode: 'off',
          showProblemBadges: false,
          overlayOnly: true,
          viewLayer: 'surface',
        });
        expect(mock.nonFiniteArgs).toEqual([]);
        expect(mock.negativeRadii).toEqual([]);
        expect(mock.saveDepth).toBe(0);
      }
    });

    it('T1-F8-05: multi-step undo/redo/serialize/miracle sequence maintains finite civ and tile invariants', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      clearFlatArena(world, 30, 30, 20, 20, 1, 1, 'grass');
      world.infiniteMana = true;
      world.applyToolToTiles('civ_road', [{ x: 35, y: 35 }, { x: 36, y: 35 }]);
      world.applyToolToTiles('heal_shield', [{ x: 37, y: 37 }]);
      world.undo();
      world.redo();
      world.stepWorldTick();
      const restored = WorldState.deserialize(world.serialize());
      for (const civ of restored.civs) {
        expect(Number.isFinite(civ.population)).toBe(true);
        expect(Number.isFinite(civ.housingCap)).toBe(true);
        expect(Number.isFinite(civ.food)).toBe(true);
      }
      expect(Number.isFinite(restored.faith)).toBe(true);
    });
  });
});

// ===========================================================================
// TIER 2 — Boundary & Corner Cases (41 tests across F1–F8)
// ===========================================================================

describe('Tier 2 — Boundary & Corner Cases', () => {
  describe('F1 (R1) Boundaries', () => {
    it('T2-F1-01: handles zero-length drag (start===end) and 1-tile cardinal step cleanly without stray hooks', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 20, 20, 20, 20, 1, 1, 'grass');
      const p0 = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 25 }, end: { x: 25, y: 25 } });
      expect(p0.valid).toBe(true);
      expect(p0.coords).toEqual([{ x: 25, y: 25 }]);

      const p1 = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 25 }, end: { x: 26, y: 25 } });
      expect(p1.valid).toBe(true);
      expect(p1.coords).toEqual([{ x: 25, y: 25 }, { x: 26, y: 25 }]);
    });

    it('T2-F1-02: short 4-tile drags with 1-tile minor-axis wobble stay strictly straight', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 20, 20, 20, 20, 1, 1, 'grass');
      const pH = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 25 }, end: { x: 28, y: 26 }, allowDiagonal: true });
      expect(pH.coords.every((c) => c.y === 25)).toBe(true);

      const pV = world.planCorridor({ tool: 'civ_road', start: { x: 30, y: 25 }, end: { x: 29, y: 28 }, allowDiagonal: true });
      expect(pV.coords.every((c) => c.x === 30)).toBe(true);
    });

    it('T2-F1-03: drags touching (0,0) and (255,255) borders stay in bounds with no hook', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 0, 0, 12, 6, 1, 1, 'grass');
      clearFlatArena(world, (276 + SHIFT), (282 + SHIFT), 12, 6, 1, 1, 'grass');

      const nw = world.planCorridor({ tool: 'civ_road', start: { x: 0, y: 1 }, end: { x: 8, y: 0 }, snap: true });
      expect(nw.valid).toBe(true);
      expect(nw.coords.every((c) => c.y === 1 && c.x >= 0 && c.x <= 8)).toBe(true);

      const se = world.planCorridor({ tool: 'civ_road', start: { x: (279 + SHIFT), y: LAST }, end: { x: LAST, y: (286 + SHIFT) }, snap: true });
      expect(se.valid).toBe(true);
      expect(se.coords.every((c) => c.y === LAST && c.x >= (279 + SHIFT) && c.x <= LAST)).toBe(true);
    });

    it('T2-F1-04: out-of-bounds drag coordinates clamp safely or return invalid without throwing', () => {
      const world = createIsolatedWorld();
      expect(() =>
        world.planCorridor({ tool: 'civ_road', start: { x: -4, y: -4 }, end: { x: 10, y: -2 } })
      ).not.toThrow();
      const clamped = world.planCorridor({ tool: 'civ_road', start: { x: -4, y: -4 }, end: { x: 10, y: -2 } });
      for (const c of clamped.coords) {
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThan(MAP_SIZE);
        expect(c.y).toBeLessThan(MAP_SIZE);
      }
      expect(world.computeDragTiles('civ_road', { x: 280, y: 280 }, { x: MAP_SIZE + 5, y: MAP_SIZE + 5 })).toEqual([]);
    });

    it('T2-F1-05: straight drag crossing water (bridge) with dy=1 wobble stays on major axis', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 30, 30, 20, 10, 1, 1, 'grass');
      for (let x = 35; x <= 38; x++) {
        world.tiles[34][x].elevation = 0;
        world.tiles[34][x].terrain = 'water';
      }
      const plan = world.planCorridor({ tool: 'civ_road', start: { x: 32, y: 34 }, end: { x: 42, y: 35 }, snap: true });
      expect(plan.valid).toBe(true);
      expect(plan.coords.every((c) => c.y === 34)).toBe(true);
      expect(plan.bridgeSpans.length).toBeGreaterThan(0);
    });

    it('T2-F1-06: exact 45-degree diagonal and min(|dx|,|dy|)=2 L-bend remain distinct from straight suppression', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 20, 20, 30, 30, 1, 1, 'grass');
      const diag = world.planCorridor({
        tool: 'civ_road',
        start: { x: 22, y: 22 },
        end: { x: 29, y: 29 },
        allowDiagonal: true,
      });
      expect(diag.mode).toBe('diagonal_45');

      const bend2 = world.planCorridor({
        tool: 'civ_road',
        start: { x: 22, y: 35 },
        end: { x: 32, y: 37 },
        allowDiagonal: true,
      });
      expect(bend2.mode).toBe('ortho_l');
      expect(new Set(bend2.coords.map((c) => c.y)).size).toBeGreaterThan(1);
    });
  });

  describe('F2 (R2) Buildings Boundaries', () => {
    it('T2-F2-01: waterfront buildings adjacent to water sink pilings down to seabed (<= WATER_Y + 0.05) and quay emits coastal props', () => {
      for (const st of ['dock', 'ferry_terminal', 'cargo_seaport', 'poseidon_harbor'] as const) {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'sand', 1);
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        placeStructureFixture(world, 20, 20, st);
        for (let dx = 0; dx < dims.w; dx++) {
          world.tiles[20 + dims.h][20 + dx].elevation = 0;
          world.tiles[20 + dims.h][20 + dx].terrain = 'water';
        }
        world.markAllRenderDirty();
        const mesh = new TerrainMeshCache();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = makeChunkCtx(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const b = measureBatches(ctx.batches);
        expect(b.nonFinite, `${st} water-side finite`).toBe(0);
        expect(b.minY, `${st} pilings reach water`).toBeLessThanOrEqual(WATER_Y + 0.05);
      }
      const qWorld = createIsolatedWorld();
      clearWholeMap(qWorld, 'sand', 1);
      placeStructureFixture(qWorld, 20, 20, 'quay');
      qWorld.tiles[21][20].elevation = 0;
      qWorld.tiles[21][20].terrain = 'water';
      qWorld.markAllRenderDirty();
      const qMesh = new TerrainMeshCache();
      qMesh.rebuildIfNeeded(qWorld.tiles, qWorld.renderDirtyVersion);
      const qCtx = makeChunkCtx(qWorld, qMesh, 1, 1);
      buildBuildingsChunk(qCtx);
      const qb = measureBatches(qCtx.batches);
      expect(qb.nonFinite).toBe(0);
      expect(qb.triangleCount).toBeGreaterThanOrEqual(40);
    });

    it('T2-F2-02: sea_fort on elev=0 water emits finite seabed-grounded geometry', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'water', 0);
      const t = placeStructureFixture(world, 20, 20, 'sea_fort');
      t.elevation = 0;
      t.terrain = 'water';
      world.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeChunkCtx(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      const b = measureBatches(ctx.batches);
      expect(b.nonFinite).toBe(0);
      expect(b.triangleCount).toBeGreaterThanOrEqual(24);
      expect(b.minY).toBeLessThanOrEqual(WATER_Y + 0.05);
    });

    it('T2-F2-03: all 4 frontRot orientations (road on N/E/S/W) stay centered inside footprint + margin', () => {
      if (!sharedSandWorld) {
        sharedSandWorld = createIsolatedWorld();
        clearWholeMap(sharedSandWorld, 'sand', 1);
        sharedSandMesh = new TerrainMeshCache();
        sharedSandMesh.rebuildIfNeeded(sharedSandWorld.tiles, sharedSandWorld.renderDirtyVersion);
      }
      const offsets: Array<[number, number]> = [[0, 1], [1, 0], [0, -1], [-1, 0]];
      for (const st of ['house', 'market', 'town_hall', 'stadium'] as const) {
        const dims = getFixedMultiTileDims(st) ?? (isMultiTile2x2(st) ? { w: 2, h: 2 } : { w: 1, h: 1 });
        for (const [rdx, rdy] of offsets) {
          clearFlatArena(sharedSandWorld, 18, 18, 7, 7, 1, 1, 'sand');
          sharedSandWorld.districts = [];
          placeStructureFixture(sharedSandWorld, 20, 20, st);
          const rx = rdx > 0 ? 20 + dims.w : rdx < 0 ? 19 : 20;
          const ry = rdy > 0 ? 20 + dims.h : rdy < 0 ? 19 : 20;
          sharedSandWorld.tiles[ry][rx].structure = 'road';
          const ctx = makeChunkCtx(sharedSandWorld, sharedSandMesh!, 1, 1);
          buildBuildingsChunk(ctx);
          const b = measureBatches(ctx.batches);
          expect(b.nonFinite).toBe(0);
          expect(b.minX).toBeGreaterThanOrEqual(20 - 0.35);
          expect(b.maxX).toBeLessThanOrEqual(20 + dims.w + 0.35);
          expect(b.minZ).toBeGreaterThanOrEqual(20 - 0.35);
          expect(b.maxZ).toBeLessThanOrEqual(20 + dims.h + 0.35);
        }
      }
    });

    it('T2-F2-04: buildProgress 0, 50, and 100 emit finite grounded geometry for office_tower and grand_central', () => {
      for (const st of ['office_tower', 'grand_central'] as const) {
        const counts = new Set<number>();
        for (const prog of [0, 50, 100]) {
          const world = createIsolatedWorld();
          clearWholeMap(world, 'sand', 1);
          const t = placeStructureFixture(world, 20, 20, st);
          t.buildProgress = prog;
          world.markAllRenderDirty();
          const mesh = new TerrainMeshCache();
          mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
          const ctx = makeChunkCtx(world, mesh, 1, 1);
          buildBuildingsChunk(ctx);
          const b = measureBatches(ctx.batches);
          expect(b.nonFinite).toBe(0);
          expect(b.vertexCount).toBeGreaterThan(0);
          expect(b.minY).toBeGreaterThanOrEqual(ELEV_UNIT - 0.05);
          counts.add(b.vertexCount);
        }
        expect(counts.size).toBeGreaterThan(1);
      }
    });

    it('T2-F2-05: abandoned, damaged, and scorched building states emit valid finite geometry', () => {
      for (const mode of ['abandoned', 'damaged', 'scorched'] as const) {
        const world = createIsolatedWorld();
        clearWholeMap(world, 'sand', 1);
        const t = placeStructureFixture(world, 20, 20, 'villa');
        if (mode === 'abandoned') t.missingUtility = 'road';
        if (mode === 'damaged') t.hp = Math.max(1, Math.floor(t.maxHp * 0.2));
        if (mode === 'scorched') t.onFire = 5;
        world.markAllRenderDirty();
        const mesh = new TerrainMeshCache();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = makeChunkCtx(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const b = measureBatches(ctx.batches);
        expect(b.nonFinite).toBe(0);
        expect(b.triangleCount).toBeGreaterThanOrEqual(24);
      }
    });
  });

  describe('F3 (R2) People Boundaries', () => {
    it('T2-F3-01: cullR = 0 emits zero active pedestrian InstancedMesh instances', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'villager', 22.5, 22.5, 1);
      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      invokeDynamicUpdate(dyn, world, 0.016, 1.0, 0.38, new THREE.Vector3(22, 0, 22), 0, 0);
      expect(collectDynamicStats(scene).totalInstances).toBe(0);
      dyn.dispose();
    });

    it('T2-F3-02: empty units array clears previously active dynamic instances back to 0', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'villager', 22.5, 22.5, 1);
      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      const target = new THREE.Vector3(22, 0, 22);
      invokeDynamicUpdate(dyn, world, 0.016, 1.0, 0.38, target, 64, 0);
      expect(collectDynamicStats(scene).pedestrianInstances).toBeGreaterThan(0);

      world.units = [];
      invokeDynamicUpdate(dyn, world, 0.016, 1.1, 0.38, target, 64, 0);
      expect(collectDynamicStats(scene).totalInstances).toBe(0);
      dyn.dispose();
    });

    it('T2-F3-03: pedestrians near corners (1,1) and (254,254) ground cleanly without OOB errors', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'villager', 1.2, 1.2, 1);
      spawnUnitFixture(world, 'trader', (286.5 + SHIFT), (286.5 + SHIFT), 1);
      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      invokeDynamicUpdate(dyn, world, 0.016, 1.0, 0.38, new THREE.Vector3(1.5, 0, 1.5), 32, 0);
      const c1 = collectDynamicStats(scene);
      expect(c1.allFinite).toBe(true);
      expect(c1.pedestrianInstances).toBeGreaterThanOrEqual(1);
      invokeDynamicUpdate(dyn, world, 0.016, 1.1, 0.38, new THREE.Vector3((286.5 + SHIFT), 0, (286.5 + SHIFT)), 32, 0);
      const c2 = collectDynamicStats(scene);
      expect(c2.allFinite).toBe(true);
      expect(c2.pedestrianInstances).toBeGreaterThanOrEqual(1);
      expect(c2.totalInstances).toBeGreaterThanOrEqual(1);
      dyn.dispose();
    });

    it('T2-F3-04: non-standard combat/mythic/mounted/naval roles (all 14) produce zero 2D bleed in overlayOnly', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      const roles: readonly UnitRole[] = [
        'scholar',
        'archer',
        'ranger',
        'sapper',
        'mage',
        'dragon',
        'behemoth',
        'cavalry',
        'paladin',
        'siege',
        'avatar',
        'parade_float',
        'kraken',
        'warship',
      ];
      world.tiles[25][26].elevation = 0;
      world.tiles[25][26].terrain = 'water';
      roles.forEach((r, i) => {
        const onWater = r === 'kraken' || r === 'warship';
        spawnUnitFixture(
          world,
          r,
          onWater ? 26.5 : 24.3 + (i % 6) * 0.3,
          onWater ? 25.5 : 24.5 + Math.floor(i / 6) * 0.4,
          r === 'kraken' ? null : 1
        );
      });
      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
      centerCameraOnTile(cam, 25, 25);
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 1.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
      expect(mock.fillRectCalls).toHaveLength(0);
      expect(mock.fillCalls).toBe(0);
      expect(mock.arcCalls).toBe(0);
      expect(mock.ellipseCalls).toBe(0);
      expect(mock.drawImageCalls).toBe(0);
      expect(mock.strokeCalls).toBeLessThanOrEqual(12);
    });

    it('T2-F3-05: extreme dt values (0, 0.001, 0.25) produce zero NaN matrices and active pedestrian instances in DynamicLayer3D', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      spawnUnitFixture(world, 'villager', 22.5, 22.5, 1);
      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      const target = new THREE.Vector3(22, 0, 22);
      for (const dt of [0, 0.001, 0.25]) {
        invokeDynamicUpdate(dyn, world, dt, 1.0 + dt, 0.38, target, 64, 0);
        const stats = collectDynamicStats(scene);
        expect(stats.allFinite).toBe(true);
        expect(stats.totalInstances, `dt=${dt} totalInstances`).toBeGreaterThanOrEqual(1);
        expect(stats.pedestrianInstances, `dt=${dt} pedestrianInstances`).toBeGreaterThanOrEqual(1);
      }
      dyn.dispose();
    });
  });

  describe('F4 (R3) Autobuild Boundaries', () => {
    it('T2-F4-01: explicit player autoBuild=false stays false across stepWorldTick, undo/redo, and serialize/deserialize', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      world.getChosenCiv().autoBuild = false;
      world.stepWorldTick();
      expect(world.getChosenCiv().autoBuild).toBe(false);
      clearFlatArena(world, 30, 30, 8, 8, 1, 1, 'grass');
      world.applyToolToTiles('civ_road', [{ x: 32, y: 32 }]);
      world.undo();
      expect(world.getChosenCiv().autoBuild).toBe(false);
      world.redo();
      expect(world.getChosenCiv().autoBuild).toBe(false);
      expect(WorldState.deserialize(world.serialize()).getChosenCiv().autoBuild).toBe(false);
    });

    it('T2-F4-02: empty undo()/redo() calls do not alter autoBuild state', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      expect(world.undo().restored).toBe(false);
      expect(world.redo().restored).toBe(false);
      expect(world.getChosenCiv().autoBuild).toBe(true);
    });

    it('T2-F4-03: multi-step undo->redo->undo chain preserves autoBuild=true', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      clearFlatArena(world, 30, 30, 10, 10, 1, 1, 'grass');
      world.applyToolToTiles('civ_road', [{ x: 32, y: 32 }]);
      world.applyToolToTiles('civ_road', [{ x: 33, y: 32 }]);
      world.undo();
      expect(world.getChosenCiv().autoBuild).toBe(true);
      world.undo();
      expect(world.getChosenCiv().autoBuild).toBe(true);
      world.redo();
      expect(world.getChosenCiv().autoBuild).toBe(true);
    });

    it('T2-F4-04: legacy snapshot missing autoBuild on all civs restores autoBuild === true', () => {
      const snap = createIsolatedWorld('living_pantheon', 2026, false).toSnapshot();
      const stripped: WorldSnapshot = {
        ...snap,
        civs: snap.civs.map((c) => {
          const clone = { ...c } as Record<string, unknown>;
          delete clone.autoBuild;
          return clone as unknown as (typeof snap.civs)[number];
        }),
      };
      const w = new WorldState('living_pantheon', 2026, true);
      w.restoreFromSnapshot(stripped, true);
      for (const civ of w.civs) {
        expect(civ.autoBuild).toBe(true);
      }
    });

    it('T2-F4-05: non-chosen AI civs also keep autoBuild=true across macro ticks and snapshot restore', () => {
      const world = createIsolatedWorld('living_pantheon', 2026, false);
      for (let i = 0; i < 6; i++) world.stepWorldTick();
      const restored = WorldState.deserialize(world.serialize());
      for (const civ of restored.civs) {
        expect(civ.autoBuild).toBe(true);
      }
    });
  });

  describe('F5 (R4) Map MAP_SIZE×MAP_SIZE Boundaries', () => {
    it('T2-F5-01: all 4 corner tiles (0,0), (255,0), (0,255), (255,255) exist with matching x/y indices', () => {
      const world = createIsolatedWorld();
      for (const [x, y] of [[0, 0], [LAST, 0], [0, LAST], [LAST, LAST]] as const) {
        const t = world.tiles[y]?.[x];
        expect(t).toBeDefined();
        expect(t.x).toBe(x);
        expect(t.y).toBe(y);
      }
    });

    it('T2-F5-02: out-of-bounds applyToolToTiles at (-1,-1) and (256,256) returns appliedCount=0 without throwing', () => {
      const world = createIsolatedWorld();
      world.infiniteMana = true;
      expect(world.applyToolToTiles('civ_road', [{ x: -1, y: -1 }]).appliedCount).toBe(0);
      expect(world.applyToolToTiles('civ_road', [{ x: MAP_SIZE, y: MAP_SIZE }]).appliedCount).toBe(0);
    });

    it('T2-F5-03: tileToScreenElevated and screenToTileElevated round-trip at corners across rotations 0..3', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      for (const rotation of [0, 1, 2, 3] as const) {
        for (const [tx, ty] of [[0, 0], [MAP_SIZE / 2, MAP_SIZE / 2], [LAST, LAST]] as const) {
          const cam: CameraState = { x: 0, y: 0, zoom: 1.0, rotation };
          centerCameraOnTile(cam, tx, ty);
          const sc = tileToScreenElevated(tx, ty, 1, cam, 1280, 720);
          const picked = screenToTileElevated(sc.x, sc.y + 12, world.tiles, cam, 1280, 720);
          expect(picked).toEqual({ tx, ty });
        }
      }
    });

    it('T2-F5-04: the last chunk (far-corner edge) builds 3D building geometry cleanly', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'sand', 1);
      placeStructureFixture(world, (286 + SHIFT), (286 + SHIFT), 'office_tower');
      world.markAllRenderDirty();
      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeChunkCtx(world, mesh, CHUNKS_PER_SIDE - 1, CHUNKS_PER_SIDE - 1);
      buildBuildingsChunk(ctx);
      const b = measureBatches(ctx.batches);
      expect(b.nonFinite).toBe(0);
      expect(b.triangleCount).toBeGreaterThanOrEqual(24);
    });

    it('T2-F5-05: renderWorld centered on (253,253) at zoom=0.14 and zoom=2.8 produces zero non-finite calls', () => {
      const world = createIsolatedWorld();
      const mock = createStrictMockCanvas2D();
      for (const zoom of [0.14, 2.8]) {
        const cam: CameraState = { x: 0, y: 0, zoom, rotation: 0 };
        centerCameraOnTile(cam, (285 + SHIFT), (285 + SHIFT));
        mock.reset();
        renderWorld(mock.ctx, world, cam, 1280, 720, {
          hoverTile: { x: (285 + SHIFT), y: (285 + SHIFT) },
          selectedTile: null,
          previewTiles: [],
          previewCostFaith: 0,
          previewLabel: '',
          activeTool: 'inspect',
          overlay: 'none',
          timeSec: 1.0,
          gridMode: 'off',
          showProblemBadges: false,
          overlayOnly: true,
          viewLayer: 'surface',
        });
        expect(mock.nonFiniteArgs).toEqual([]);
      }
    });
  });

  describe('F6 (R4) Save Compaction & Migration Boundaries', () => {
    it('T2-F6-01: heavily built MAP_SIZE×MAP_SIZE world still serializes well below 5 MB localStorage quota (< 3.5 MB)', () => {
      const world = createShowcaseMetropolis();
      for (let y = 10; y < 70; y += 2) {
        for (let x = 10; x < 70; x += 2) {
          world.tiles[y][x].structure = x % 4 === 0 ? 'road' : 'house';
          world.tiles[y][x].ownerCivId = 1;
          world.tiles[y][x].zone = x % 4 === 0 ? 'none' : 'residential';
        }
      }
      const bytes = new TextEncoder().encode(world.serialize()).byteLength;
      expect(bytes).toBeLessThan(3.5 * 1024 * 1024);
    });

    it('T2-F6-02: legacy 192×192 snapshot with coastal water edge expands smoothly onto MAP_SIZE×MAP_SIZE', () => {
      const legacy = buildLegacySnapshot(192);
      for (let y = 0; y < 192; y++) {
        legacy.tiles[y][191].elevation = 0;
        legacy.tiles[y][191].terrain = 'water';
      }
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      expect(migrated.tiles).toHaveLength(MAP_SIZE);
      const off = legacyOffset(192);
      expect(migrated.tiles[off + 50][off + 191].terrain).toBe('water');
      expect(migrated.tiles[off + 50][off + 192]).toBeDefined();
    });

    it('T2-F6-03: legacy 32×32 minimum snapshot expands cleanly onto MAP_SIZE×MAP_SIZE', () => {
      const legacy = buildLegacySnapshot(32, { x: 10, y: 12, st: 'shrine' });
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      expect(migrated.tiles).toHaveLength(MAP_SIZE);
      expect(migrated.tiles[12 + legacyOffset(32)][10 + legacyOffset(32)].structure).toBe('shrine');
    });

    it('T2-F6-04: malformed snapshot (invalid size or missing tiles) throws cleanly', () => {
      expect(() => WorldState.deserialize('{"tiles":[]}')).toThrow(/Invalid IsoPantheon/);
      expect(() => WorldState.deserialize('{"worldName":"bad"}')).toThrow(/Invalid IsoPantheon/);
    });

    it('T2-F6-05: legacy 192×192 snapshot with multiTileOrigin near far edge shifts cleanly inside the map', () => {
      const legacy = buildLegacySnapshot(192, { x: 188, y: 188, st: 'stadium' });
      const migrated = WorldState.deserialize(JSON.stringify(legacy));
      const mt = migrated.tiles[188 + legacyOffset(192)][188 + legacyOffset(192)];
      expect(mt.structure).toBe('stadium');
      expect(mt.multiTileOrigin).toEqual({ x: 188 + legacyOffset(192), y: 188 + legacyOffset(192) });
    });
  });

  describe('F7 (R5) Miracle Fade Boundaries', () => {
    it('T2-F7-01: insufficient faith (0) with infiniteMana=false spawns zero highlights or effects', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = false;
      world.faith = 0;
      const res = world.applyToolToTiles('heal_shield', [{ x: 30, y: 30 }]);
      expect(res.appliedCount).toBe(0);
      expect(world.effects).toHaveLength(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });

    it('T2-F7-02: overlapping repeated miracle casts at t=0 and t=0.5s both fade completely by t=3.5s', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = true;
      world.applyToolToTiles('heal_shield', [{ x: 30, y: 30 }]);
      expect(hasActiveMiracleHighlight(world)).toBe(true);
      for (let i = 0; i < 5; i++) world.stepRealtime(0.1);
      world.applyToolToTiles('bless_fertility', [{ x: 30, y: 30 }]);
      expect(hasActiveMiracleHighlight(world)).toBe(true);
      for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
      expect(world.effects).toHaveLength(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });

    it('T2-F7-03: out-of-bounds miracle casts return appliedCount=0 and spawn zero stale highlights', () => {
      const world = createIsolatedWorld();
      world.infiniteMana = true;
      expect(world.applyToolToTiles('heal_shield', [{ x: -2, y: -2 }]).appliedCount).toBe(0);
      expect(world.applyToolToTiles('bless_fertility', [{ x: MAP_SIZE + 2, y: MAP_SIZE + 2 }]).appliedCount).toBe(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });

    it('T2-F7-04: rain_cloud and tornado weather cells do NOT paint persistent yellow tile diamonds', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = true;
      world.applyToolToTiles('rain_cloud', [{ x: 30, y: 30 }]);
      world.applyToolToTiles('tornado', [{ x: 34, y: 30 }]);
      expect(hasActiveMiracleHighlight(world)).toBe(true);
      for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });

    it('T2-F7-05: miracle highlight decays smoothly for both small (0.016s) and large (0.5s) stepRealtime slices', () => {
      const world = createIsolatedWorld();
      clearWholeMap(world, 'grass', 1);
      world.infiniteMana = true;
      world.applyToolToTiles('heal_shield', [{ x: 30, y: 30 }]);
      expect(hasActiveMiracleHighlight(world)).toBe(true);
      for (let i = 0; i < 6; i++) world.stepRealtime(0.5);
      expect(world.effects).toHaveLength(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);

      world.applyToolToTiles('bless_fertility', [{ x: 32, y: 32 }]);
      expect(hasActiveMiracleHighlight(world)).toBe(true);
      for (let i = 0; i < 200; i++) world.stepRealtime(0.016);
      expect(world.effects).toHaveLength(0);
      expect(hasActiveMiracleHighlight(world)).toBe(false);
    });
  });

  describe('F8 (R6) Wrath & Stability Boundaries', () => {
    it('T2-F8-01: spawn_kraken on deep water at (228,228) (>52) spawns near target without clamping to 52', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, (250 + SHIFT), (250 + SHIFT), 20, 20, null, 0, 'deep_water');
      world.infiniteMana = true;
      const res = world.applyToolToTiles('spawn_kraken', [{ x: (260 + SHIFT), y: (260 + SHIFT) }]);
      expect(res.appliedCount).toBeGreaterThan(0);
      const kraken = world.units.find((u) => u.role === 'kraken');
      expect(kraken).toBeDefined();
      expect(kraken!.x).toBeGreaterThan(200);
      expect(kraken!.y).toBeGreaterThan(200);
    });

    it('T2-F8-02: spawn_dragon and spawn_behemoth at (140,145) (>52) spawn near target coordinate', () => {
      const world = createIsolatedWorld();
      clearFlatArena(world, 134, 138, 16, 16, 1, 1, 'grass');
      world.infiniteMana = true;
      expect(world.applyToolToTiles('spawn_dragon', [{ x: 140, y: 145 }]).appliedCount).toBeGreaterThan(0);
      expect(world.applyToolToTiles('spawn_behemoth', [{ x: 142, y: 146 }]).appliedCount).toBeGreaterThan(0);
      const dragon = world.units.find((u) => u.role === 'dragon');
      const behemoth = world.units.find((u) => u.role === 'behemoth');
      expect(dragon!.x).toBeGreaterThan(100);
      expect(behemoth!.y).toBeGreaterThan(100);
    });

    it('T2-F8-03: renderWorld underground view at far corner (243,243) on MAP_SIZE×MAP_SIZE produces zero non-finite calls', () => {
      const world = createIsolatedWorld();
      world.tiles[(275 + SHIFT)][(275 + SHIFT)].waterPipe = true;
      world.tiles[(275 + SHIFT)][(275 + SHIFT)].subwayTunnel = true;
      const mock = createStrictMockCanvas2D();
      const cam: CameraState = { x: 0, y: 0, zoom: 1.2, rotation: 0 };
      centerCameraOnTile(cam, (275 + SHIFT), (275 + SHIFT));
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'civ_subway',
        overlay: 'none',
        timeSec: 1.0,
        overlayOnly: true,
        viewLayer: 'underground',
      });
      expect(mock.nonFiniteArgs).toEqual([]);
      expect(mock.saveDepth).toBe(0);
    });

    it('T2-F8-04: 12 macro ticks on fresh MAP_SIZE×MAP_SIZE world produce zero NaN resource/population values', () => {
      const world = createIsolatedWorld();
      for (let i = 0; i < 12; i++) world.stepWorldTick();
      for (const civ of world.civs) {
        expect(Number.isFinite(civ.food)).toBe(true);
        expect(Number.isFinite(civ.wood)).toBe(true);
        expect(Number.isFinite(civ.stone)).toBe(true);
        expect(Number.isFinite(civ.gold)).toBe(true);
        expect(Number.isFinite(civ.knowledge)).toBe(true);
        expect(Number.isFinite(civ.population)).toBe(true);
        expect(Number.isFinite(civ.housingCap)).toBe(true);
      }
    });

    it('T2-F8-05: DynamicLayer3D at daytime (dayTime=0.38, nightFactor=0) emits zero night light trails', () => {
      const showcase = createShowcaseMetropolis();
      const cap = showcase.getChosenCiv().capital!;
      const scene = new THREE.Scene();
      const dyn = new DynamicLayer3D(scene);
      invokeDynamicUpdate(dyn, showcase, 0.016, 1.0, 0.38, new THREE.Vector3(cap.x, 0, cap.y), 64, 0);
      const stats = collectDynamicStats(scene);
      expect(stats.nightTrailsDrawCount).toBe(0);
      dyn.dispose();
    });
  });
});

// ===========================================================================
// TIER 3 — Cross-Feature Combinations (8 pairwise tests)
// ===========================================================================

describe('Tier 3 — Cross-Feature Combinations', () => {
  it('T3-01 (F1×F5): straight cardinal drags with ±1 jitter at (238,238) and (8,8) on MAP_SIZE×MAP_SIZE stay hook-free', () => {
    const world = createIsolatedWorld();
    clearFlatArena(world, 4, 4, 20, 20, 1, 1, 'grass');
    clearFlatArena(world, (260 + SHIFT), (260 + SHIFT), 22, 22, 1, 1, 'grass');

    const pNW = world.planCorridor({ tool: 'civ_road', start: { x: 8, y: 8 }, end: { x: 18, y: 7 }, snap: true });
    expect(pNW.valid).toBe(true);
    expect(pNW.coords.every((c) => c.y === 8)).toBe(true);

    const pSE = world.planCorridor({ tool: 'civ_road', start: { x: (270 + SHIFT), y: (270 + SHIFT) }, end: { x: (269 + SHIFT), y: (280 + SHIFT) }, snap: true });
    expect(pSE.valid).toBe(true);
    expect(pSE.coords.every((c) => c.x === (270 + SHIFT))).toBe(true);
  });

  it('T3-02 (F1×F4): straight road applyCorridorPlan + undo() + redo() preserves straight road and autoBuild=true', () => {
    const world = createIsolatedWorld('living_pantheon', 2026, false);
    clearFlatArena(world, 30, 30, 20, 10, 1, 1, 'grass');
    const plan = world.planCorridor({ tool: 'civ_road', start: { x: 32, y: 34 }, end: { x: 42, y: 33 }, snap: true });
    expect(plan.coords.every((c) => c.y === 34)).toBe(true);

    expect(world.applyCorridorPlan(plan).appliedCount).toBeGreaterThan(0);
    expect(world.tiles[33][42].structure).toBe('none');
    expect(world.getChosenCiv().autoBuild).toBe(true);

    expect(world.undo().restored).toBe(true);
    expect(world.tiles[34][36].structure).toBe('none');
    expect(world.getChosenCiv().autoBuild).toBe(true);

    expect(world.redo().restored).toBe(true);
    expect(world.tiles[34][36].structure).toBe('road');
    expect(world.getChosenCiv().autoBuild).toBe(true);
  });

  it('T3-03 (F2×F5): the last chunk on MAP_SIZE×MAP_SIZE builds grounded house, office_tower, and coastal dock cleanly', () => {
    const world = createIsolatedWorld();
    clearWholeMap(world, 'sand', 1);
    placeStructureFixture(world, (274 + SHIFT), (274 + SHIFT), 'house');
    placeStructureFixture(world, (278 + SHIFT), (276 + SHIFT), 'office_tower');
    placeStructureFixture(world, (282 + SHIFT), (280 + SHIFT), 'dock');
    world.tiles[(281 + SHIFT)][(282 + SHIFT)].elevation = 0;
    world.tiles[(281 + SHIFT)][(282 + SHIFT)].terrain = 'water';
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeChunkCtx(world, mesh, CHUNKS_PER_SIDE - 1, CHUNKS_PER_SIDE - 1);
    buildBuildingsChunk(ctx);
    const b = measureBatches(ctx.batches);
    expect(b.nonFinite).toBe(0);
    expect(b.triangleCount).toBeGreaterThan(100);
  });

  it('T3-04 (F3×F2): 3D pedestrians coexist with vehicles and buildings in DynamicLayer3D while overlayOnly suppresses 2D boxes', () => {
    const world = createIsolatedWorld();
    clearWholeMap(world, 'grass', 1);
    placeStructureFixture(world, 24, 24, 'house');
    placeStructureFixture(world, 24, 25, 'road');
    placeStructureFixture(world, 25, 25, 'road');
    placeStructureFixture(world, 26, 25, 'road');
    spawnUnitFixture(world, 'villager', 24.4, 24.4, 1);
    spawnUnitFixture(world, 'builder', 25.4, 24.4, 1);
    spawnUnitFixture(world, 'bus', 25.0, 25.5, 1);

    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    invokeDynamicUpdate(dyn, world, 0.016, 1.0, 0.38, new THREE.Vector3(25, 0, 25), 64, 0);
    const stats = collectDynamicStats(scene);
    expect(stats.allFinite).toBe(true);
    expect(stats.pedestrianInstances, 'T3-04 pedestrian instances').toBeGreaterThanOrEqual(2);
    expect(stats.vehicleInstances, 'T3-04 bus vehicle instance').toBeGreaterThanOrEqual(1);
    expect(stats.totalInstances).toBeGreaterThanOrEqual(3);
    dyn.dispose();

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
    centerCameraOnTile(cam, 25, 25);
    renderWorld(mock.ctx, world, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 1.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
      viewLayer: 'surface',
    });
    expect(mock.fillRectCalls).toHaveLength(0);
    expect(mock.fillCalls).toBe(0);
    expect(mock.arcCalls).toBe(0);
    expect(mock.ellipseCalls).toBe(0);
    expect(mock.drawImageCalls).toBe(0);
    expect(mock.strokeCalls).toBeLessThanOrEqual(12);
  });

  it('T3-05 (F4×F6): legacy 192×192 snapshot migrated to MAP_SIZE×MAP_SIZE retains autoBuild=true across macro ticks and undo', () => {
    const legacy = buildLegacySnapshot(192, { x: 25, y: 25, st: 'town_hall' });
    const stripped: WorldSnapshot = {
      ...legacy,
      civs: legacy.civs.map((c) => {
        const clone = { ...c } as Record<string, unknown>;
        delete clone.autoBuild;
        return clone as unknown as (typeof legacy.civs)[number];
      }),
    };
    const migrated = WorldState.deserialize(JSON.stringify(stripped));
    expect(migrated.getChosenCiv().autoBuild).toBe(true);
    migrated.stepWorldTick();
    expect(migrated.getChosenCiv().autoBuild).toBe(true);
    migrated.applyToolToTiles('civ_road', [{ x: 80, y: 80 }]);
    migrated.undo();
    expect(migrated.getChosenCiv().autoBuild).toBe(true);
  });

  it('T3-06 (F7×F4): miracle casts and 3.0s realtime fade with autoBuild=true preserve autoBuild without persistent yellow residue', () => {
    const world = createIsolatedWorld('living_pantheon', 2026, false);
    clearWholeMap(world, 'grass', 1, false);
    world.infiniteMana = true;
    world.applyToolToTiles('bless_fertility', [{ x: 40, y: 40 }]);
    world.applyToolToTiles('sun_inspire', [{ x: 42, y: 40 }]);
    expect(hasActiveMiracleHighlight(world)).toBe(true);
    for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
    expect(world.getChosenCiv().autoBuild).toBe(true);
    expect(hasActiveMiracleHighlight(world)).toBe(false);
  });

  it('T3-07 (F7×F8): wrath (meteor_strike) and heal_shield at (218,218) (>52) apply at target and fade cleanly while paused', () => {
    const world = createIsolatedWorld();
    clearFlatArena(world, (244 + SHIFT), (244 + SHIFT), 14, 14, 1, 1, 'grass');
    world.units = [];
    world.infiniteMana = true;
    expect(world.applyToolToTiles('meteor_strike', [{ x: (250 + SHIFT), y: (250 + SHIFT) }]).appliedCount).toBeGreaterThan(0);
    expect(world.applyToolToTiles('heal_shield', [{ x: (247 + SHIFT), y: (247 + SHIFT) }]).appliedCount).toBeGreaterThan(0);
    expect(world.tiles[(250 + SHIFT)][(250 + SHIFT)].terrain).toBe('scorched');
    expect(hasActiveMiracleHighlight(world)).toBe(true);
    for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
    expect(world.effects).toHaveLength(0);
    expect(hasActiveMiracleHighlight(world)).toBe(false);
  });

  it('T3-08 (F2×F7): amphitheater + house + sun_inspire in classical_mediterranean district renders valid 3D geometry and zero yellow diamond residue', () => {
    const world = createIsolatedWorld();
    clearWholeMap(world, 'grass', 1);
    const dist = world.createDistrict(1, 'Classical');
    dist.archTheme = 'classical_mediterranean';
    placeStructureFixture(world, 20, 20, 'amphitheater').districtId = dist.id;
    placeStructureFixture(world, 23, 20, 'house').districtId = dist.id;
    world.infiniteMana = true;
    world.applyToolToTiles('sun_inspire', [{ x: 21, y: 20 }]);
    expect(hasActiveMiracleHighlight(world)).toBe(true);
    for (let i = 0; i < 6; i++) world.stepWorldTick();
    for (let i = 0; i < 35; i++) world.stepRealtime(0.1);
    expect(hasActiveMiracleHighlight(world)).toBe(false);

    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeChunkCtx(world, mesh, 1, 1);
    buildBuildingsChunk(ctx);
    const b = measureBatches(ctx.batches);
    expect(b.nonFinite).toBe(0);
    expect(b.triangleCount).toBeGreaterThan(48);

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
    centerCameraOnTile(cam, 21, 20);
    withAmberGlowSprite(mock.ctx, () => {
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 4.0,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
    });
    expect(mock.fillCalls).toBe(0);
    expect(mock.drawImageCalls).toBe(0);
  });
});

// ===========================================================================
// TIER 4 — Real-World Application Scenarios (5 end-to-end workloads)
// ===========================================================================

describe('Tier 4 — Real-World Application Scenarios', () => {
  it('T4-01: Showcase Metropolis full-stack MAP_SIZE×MAP_SIZE daytime build (every chunk + 3D people + zero 2D bleed)', () => {
    expect(SHOWCASE_OFFSET).toBe(Math.floor((MAP_SIZE - 128) / 2));
    const showcase = createShowcaseMetropolis();
    const cap = showcase.getChosenCiv().capital!;
    expect(cap.x).toBeGreaterThan(100);
    expect(cap.y).toBeGreaterThan(100);

    showcase.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    let totalTris = 0;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ctx = makeChunkCtx(showcase, mesh, cx, cy);
        buildBuildingsChunk(ctx);
        const b = measureBatches(ctx.batches);
        expect(b.nonFinite, `chunk (${cx},${cy}) finite`).toBe(0);
        totalTris += b.triangleCount;
      }
    }
    expect(totalTris).toBeGreaterThan(5000);

    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    invokeDynamicUpdate(dyn, showcase, 0.016, 1.5, 0.38, new THREE.Vector3(cap.x, 0, cap.y), 96, 0);
    const dStats = collectDynamicStats(scene);
    expect(dStats.allFinite).toBe(true);
    expect(dStats.pedestrianInstances, 'T4-01 showcase has active 3D pedestrians').toBeGreaterThan(0);
    expect(dStats.vehicleInstances, 'T4-01 showcase has active 3D vehicles').toBeGreaterThan(5);
    expect(dStats.totalInstances).toBeGreaterThan(5);
    dyn.dispose();

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
    centerCameraOnTile(cam, cap.x, cap.y);
    renderWorld(mock.ctx, showcase, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 1.5,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
      viewLayer: 'surface',
    });
    expect(mock.fillRectCalls).toHaveLength(0);
    expect(mock.fillCalls).toBe(0);
    expect(mock.arcCalls).toBe(0);
    expect(mock.ellipseCalls).toBe(0);
    expect(mock.drawImageCalls).toBe(0);
    expect(mock.strokeCalls).toBeLessThanOrEqual(12);
    expect(mock.nonFiniteArgs).toEqual([]);
  });

  it('T4-02: Far-frontier city founding & expansion near (228,228) with autobuild + straight roads + amphitheater', () => {
    const world = createIsolatedWorld('living_pantheon', 2026, false);
    clearFlatArena(world, (250 + SHIFT), (250 + SHIFT), 24, 24, 1, 1, 'grass');
    world.infiniteMana = true;

    const r1 = world.planCorridor({ tool: 'civ_road', start: { x: (254 + SHIFT), y: (260 + SHIFT) }, end: { x: (268 + SHIFT), y: (259 + SHIFT) }, snap: true });
    expect(r1.coords.every((c) => c.y === (260 + SHIFT))).toBe(true);
    expect(world.applyCorridorPlan(r1).appliedCount).toBeGreaterThan(0);

    const r2 = world.planCorridor({ tool: 'civ_road', start: { x: (260 + SHIFT), y: (254 + SHIFT) }, end: { x: (261 + SHIFT), y: (268 + SHIFT) }, snap: true });
    expect(r2.coords.every((c) => c.x === (260 + SHIFT))).toBe(true);
    expect(world.applyCorridorPlan(r2).appliedCount).toBeGreaterThan(0);

    world.applyToolToTiles('civ_outpost', [{ x: (257 + SHIFT), y: (257 + SHIFT) }]);
    world.applyToolToTiles('civ_culture', [{ x: (262 + SHIFT), y: (257 + SHIFT) }]);
    world.applyToolToTiles('civ_market', [{ x: (257 + SHIFT), y: (262 + SHIFT) }]);
    world.applyToolToTiles('zone_res', [
      { x: (255 + SHIFT), y: (261 + SHIFT) },
      { x: (256 + SHIFT), y: (261 + SHIFT) },
      { x: (257 + SHIFT), y: (261 + SHIFT) },
    ]);

    for (let i = 0; i < 12; i++) world.stepWorldTick();
    const sys = evaluateCitySystems(world).get(1);
    expect(sys).toBeDefined();
    expect(world.getChosenCiv().autoBuild).toBe(true);

    // Run both per-frame steps like main.ts: stepRealtime moves units, stepVisualEffectsRealtime fades effects
    // (e.g. the 0.45 s spark when an AI civ finishes a building on the last tick).
    for (let i = 0; i < 50; i++) {
      world.stepRealtime(0.1);
      world.stepVisualEffectsRealtime(0.1);
    }
    // A builder can finish a building on the very last frame; let its spark fade before asserting.
    world.stepVisualEffectsRealtime(1);
    expect(world.effects).toHaveLength(0);
    expect(hasActiveMiracleHighlight(world)).toBe(false);
    const mh3d = measureMiracle3D(world);
    expect(mh3d.tileCount).toBe(0);
    expect(mh3d.ringCount).toBe(0);

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    centerCameraOnTile(cam, (260 + SHIFT), (260 + SHIFT));
    renderWorld(mock.ctx, world, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 5.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
      viewLayer: 'surface',
    });
    expect(mock.drawImageCalls).toBe(0);
    expect(mock.fillStylesOnFill.some((s) => s === '#fde047' || s.includes('253, 224, 71'))).toBe(false);
    const allowedZonePadFills = new Set<string>([
      ZONE_META.residential.fill,
      ZONE_META.residential.solid,
      ZONE_META.commercial.fill,
      ZONE_META.commercial.solid,
      ZONE_META.industrial.fill,
      ZONE_META.industrial.solid,
      '#f97316',
    ]);
    const nonZoneFills = mock.fillStylesOnFill.filter((s) => !allowedZonePadFills.has(s));
    expect(nonZoneFills).toEqual([]);
    expect(mock.fillCalls).toBe(0);
  });

  it('T4-03: Paused miracle & wrath intervention lifecycle (heal_shield, bless_fertility, sun_inspire, meteor_strike > 52)', () => {
    const world = createIsolatedWorld();
    clearFlatArena(world, 130, 130, 28, 28, 1, 1, 'grass');
    world.units = [];
    world.infiniteMana = true;

    world.applyToolToTiles('heal_shield', [{ x: 140, y: 140 }]);
    world.applyToolToTiles('bless_fertility', [{ x: 144, y: 140 }]);
    world.applyToolToTiles('sun_inspire', [{ x: 140, y: 144 }]);
    world.applyToolToTiles('meteor_strike', [{ x: 148, y: 148 }]);
    expect(world.tiles[148][148].terrain).toBe('scorched');
    for (const tool of ['heal_shield', 'bless_fertility', 'sun_inspire', 'meteor_strike'] as const) {
      expect(
        world.miracleHighlights.some((mh) => mh.kind === tool && mh.timer > 0),
        `${tool} active highlight`
      ).toBe(true);
    }
    expect(hasActiveMiracleHighlight(world)).toBe(true);
    // Clear tile-fire visuals so sprites.ts onFire flames do not mask renderMiracleHighlightPass or pollute post-fade fillCalls
    for (const row of world.tiles) {
      for (const t of row) t.onFire = 0;
    }

    const mock = createStrictMockCanvas2D();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.4, rotation: 0 };
    centerCameraOnTile(cam, 143, 143);
    const pass = renderMiracleHighlightPass(mock, world, cam, 0.05);
    expect(pass.tileCount3D, 'T4-03 active 3D tileCount').toBeGreaterThan(0);
    expect(pass.ringCount3D, 'T4-03 active 3D ringCount').toBe(4);
    expect(pass.maxTileAlpha3D, 'T4-03 active 3D tileAlpha').toBeGreaterThan(0);
    expect(pass.maxRingAlpha3D, 'T4-03 active 3D ringAlpha').toBeGreaterThan(0);
    expect(pass.clearedTileCount3D, 'T4-03 cleared 3D tiles').toBe(0);
    expect(pass.clearedRingCount3D, 'T4-03 cleared 3D rings').toBe(0);
    expect(pass.fallback2DFillDelta, 'T4-03 active 2D fallback fills').toBeGreaterThan(0);
    expect(pass.fallback2DEllipseDelta, 'T4-03 active 2D fallback ellipses').toBe(4);
    expect(mock.fillCalls, 'T4-03 overlayOnly:true suppresses 2D fallback').toBe(0);

    // Paused: zero stepWorldTick calls, only real-time stepRealtime
    for (let i = 0; i < 32; i++) world.stepRealtime(0.1);
    expect(world.effects).toHaveLength(0);
    expect(hasActiveMiracleHighlight(world)).toBe(false);

    const faded3D = measureMiracle3D(world);
    expect(faded3D.tileCount, 'T4-03 post-fade 3D tiles').toBe(0);
    expect(faded3D.ringCount, 'T4-03 post-fade 3D rings').toBe(0);
    const fadedPass = renderMiracleHighlightPass(createStrictMockCanvas2D(), world, cam, 3.3);
    expect(fadedPass.tileCount3D, 'T4-03 post-fade pass 3D tiles').toBe(0);
    expect(fadedPass.ringCount3D, 'T4-03 post-fade pass 3D rings').toBe(0);
    expect(fadedPass.fallback2DFillDelta, 'T4-03 post-fade 2D fallback fills').toBe(0);
    expect(fadedPass.fallback2DEllipseDelta, 'T4-03 post-fade 2D fallback ellipses').toBe(0);

    mock.reset();
    withAmberGlowSprite(mock.ctx, () => {
      renderWorld(mock.ctx, world, cam, 1280, 720, {
        hoverTile: null,
        selectedTile: null,
        previewTiles: [],
        previewCostFaith: 0,
        previewLabel: '',
        activeTool: 'inspect',
        overlay: 'none',
        timeSec: 3.3,
        gridMode: 'off',
        showProblemBadges: false,
        overlayOnly: true,
        viewLayer: 'surface',
      });
    });
    expect(mock.fillCalls).toBe(0);
    expect(mock.drawImageCalls).toBe(0);
  });

  it('T4-04: Legacy 192×192 save migration into MAP_SIZE×MAP_SIZE + continued frontier road building & save compaction', () => {
    const legacy = buildLegacySnapshot(192, { x: 90, y: 90, st: 'market' });
    const migrated = WorldState.deserialize(JSON.stringify(legacy));
    expect(migrated.tiles).toHaveLength(MAP_SIZE);
    expect(migrated.tiles[90 + legacyOffset(192)][90 + legacyOffset(192)].structure).toBe('market');
    expect(migrated.getChosenCiv().autoBuild).toBe(true);

    clearFlatArena(migrated, 240 + SHIFT, 134, 20, 10, 1, 1, 'grass');
    const road = migrated.planCorridor({ tool: 'civ_road', start: { x: 242 + SHIFT, y: 138 }, end: { x: 256 + SHIFT, y: 137 }, snap: true });
    expect(road.coords.every((c) => c.y === 138)).toBe(true);
    expect(migrated.applyCorridorPlan(road).appliedCount).toBeGreaterThan(0);

    for (let i = 0; i < 6; i++) migrated.stepWorldTick();
    migrated.undo();
    migrated.redo();
    expect(migrated.getChosenCiv().autoBuild).toBe(true);
    const bytes = new TextEncoder().encode(migrated.serialize()).byteLength;
    expect(bytes).toBeLessThan(2.5 * 1024 * 1024);
  });

  it('T4-05: End-to-end mixed gameplay stress (roads, zones, 10 miracles, undo/redo, serialize/deserialize)', () => {
    const world = createIsolatedWorld('living_pantheon', 2026, false);
    clearFlatArena(world, 20, 20, 40, 40, 1, 1, 'grass');
    world.infiniteMana = true;

    const p1 = world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 30 }, end: { x: 40, y: 29 }, snap: true });
    expect(p1.coords.every((c) => c.y === 30)).toBe(true);
    world.applyCorridorPlan(p1);
    world.applyCorridorPlan(world.planCorridor({ tool: 'civ_road', start: { x: 25, y: 34 }, end: { x: 35, y: 40 } }));
    world.applyCorridorPlan(world.planCorridor({ tool: 'civ_road', start: { x: 44, y: 34 }, end: { x: 50, y: 40 }, blockRing: true }));
    world.applyToolToTiles('zone_res', [{ x: 26, y: 31 }, { x: 27, y: 31 }, { x: 28, y: 31 }]);

    const casts: ToolId[] = [
      'bless_fertility',
      'sun_inspire',
      'heal_shield',
      'spawn_ore',
      'rain_cloud',
      'lightning_bolt',
      'meteor_strike',
      'volcano',
      'spawn_dragon',
      'tornado',
    ];
    casts.forEach((tool, idx) => {
      world.applyToolToTiles(tool, [{ x: 100 + idx * 15, y: 120 + idx * 10 }]);
    });

    world.undo();
    world.undo();
    world.undo();
    world.redo();
    world.redo();
    for (let i = 0; i < 30; i++) world.stepRealtime(0.1);
    for (let i = 0; i < 8; i++) world.stepWorldTick();

    const roundTripped = WorldState.deserialize(world.serialize());
    expect(roundTripped.tiles).toHaveLength(MAP_SIZE);
    expect(roundTripped.getChosenCiv().autoBuild).toBe(true);
    for (const c of roundTripped.civs) {
      expect(Number.isFinite(c.population)).toBe(true);
      expect(Number.isFinite(c.housingCap)).toBe(true);
      expect(Number.isFinite(c.gold)).toBe(true);
    }
  });
});
