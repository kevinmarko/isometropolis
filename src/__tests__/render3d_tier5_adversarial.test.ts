import { cachedShowcaseWorld } from './helpers/fastWorldClone.ts';
import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';
import { centerCameraOnTile, clampZoom, screenToTileElevated, tileToScreenElevated } from '../render/isoMath.ts';
import { renderWorld } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { BUILDING_BUILDERS, buildBuildingsChunk } from '../render3d/buildings3d.ts';
import { buildInsula } from '../render3d/buildings/homeVariants.ts';
import { INDUSTRIAL_BUILDERS } from '../render3d/buildings/industrial.ts';
import { Frame, bench, frontRot, groundPlaza, hash01, localSides, type Lot, type Style } from '../render3d/buildings/kit.ts';
import { MODULAR_BUILDERS } from '../render3d/buildings/modular.ts';
import { SC3K_VARIANTS } from '../render3d/buildings/sc3kVariants.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  CHUNK,
  CHUNKS_PER_SIDE,
  ELEV_UNIT,
  HIGHWAY_DECK_H,
} from '../render3d/coords3d.ts';
import { DynamicLayer3D } from '../render3d/dynamic3d.ts';
import { NightTrailPool } from '../render3d/dynamic/trails.ts';
import { GeoBatch, rgb } from '../render3d/geoKit.ts';
import {
  Renderer3D,
  collectChunksToEnqueueOnDirty,
  collectLampPoolPlacements,
  computeChunkSignature,
  tileSig,
} from '../render3d/renderer3d.ts';
import { buildRoadsChunk, getDeckHeightAt } from '../render3d/roads3d.ts';
import { surfaceRoadYAt } from '../render3d/roads/splines.ts';
import { emitPedestrianStreetTile, emitSurfaceRoadTile } from '../render3d/roads/surfaceRoads.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { buildVegetationChunk, emitConifer } from '../render3d/vegetation3d.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';
import {
  connectSiteToRoadNetwork,
  evaluateCitySystems,
  getCachedCitySystems,
  linkDisconnectedRoadIslands,
} from '../sim/citySystems.ts';
import {
  STRUCTURE_DEFS,
  WAR_RELIC_ORDER,
  getFixedMultiTileDims,
  getMultiTileSize,
  isMultiTile2x2,
} from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { SHOWCASE_OFFSET } from '../sim/showcaseCity.ts';
import { HudView } from '../ui/hud.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import {
  MAP_SIZE,
  TILE_H,
  type CameraState,
  type DistrictArchTheme,
  type MapPreset,
  type RoadStyle,
  type StructureType,
  type TerrainType,
  type Tile,
  type WorldSnapshot,
} from '../types.ts';

// ---------------------------------------------------------------------------
// Deterministic Snapshot Cache & Helpers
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

function clearMapFull(
  world: WorldState,
  terrain: TerrainType = 'grass',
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
  cy: number
): ChunkBuildContext {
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

function placeStruct(world: WorldState, ox: number, oy: number, st: StructureType): Tile {
  const dims =
    getFixedMultiTileDims(st) ??
    (isMultiTile2x2(st) || st === 'grand_central'
      ? { w: 2, h: 2 }
      : st === 'highway_interchange'
        ? { w: 4, h: 4 }
        : { w: 1, h: 1 });
  const isMulti = dims.w > 1 || dims.h > 1;
  for (let dy = 0; dy < dims.h; dy++) {
    for (let dx = 0; dx < dims.w; dx++) {
      const cell = world.tiles[oy + dy][ox + dx];
      cell.structure = st;
      cell.ownerCivId = 1;
      cell.structureEra = 3;
      cell.level = 1;
      cell.maxHp = STRUCTURE_DEFS[st].maxHp;
      cell.hp = cell.maxHp;
      cell.buildProgress = 100;
      cell.powered = true;
      cell.missingUtility = 'none';
      cell.multiTileOrigin = isMulti ? { x: ox, y: oy } : null;
      cell.multiTileSize = isMulti ? { w: dims.w, h: dims.h } : null;
    }
  }
  return world.tiles[oy][ox];
}

function countDegenerateTris(batch: GeoBatch): number {
  let degen = 0;
  for (let i = 0; i < batch.pos.length; i += 9) {
    const ux = batch.pos[i + 3] - batch.pos[i];
    const uy = batch.pos[i + 4] - batch.pos[i + 1];
    const uz = batch.pos[i + 5] - batch.pos[i + 2];
    const vx = batch.pos[i + 6] - batch.pos[i];
    const vy = batch.pos[i + 7] - batch.pos[i + 1];
    const vz = batch.pos[i + 8] - batch.pos[i + 2];
    const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    if (area2 <= 1e-8) degen++;
  }
  return degen;
}

// ---------------------------------------------------------------------------
// Sutherland-Hodgman Coplanar Triangle Overlap Probe
// ---------------------------------------------------------------------------

type P2 = [number, number];

function clipPolyHalfPlane(poly: P2[], a: P2, b: P2): P2[] {
  if (poly.length === 0) return [];
  const ex = b[0] - a[0];
  const ey = b[1] - a[1];
  const inside = (p: P2): number => ex * (p[1] - a[1]) - ey * (p[0] - a[0]);
  const out: P2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i];
    const prev = poly[(i + poly.length - 1) % poly.length];
    const dc = inside(cur);
    const dp = inside(prev);
    if (dc >= 0) {
      if (dp < 0) {
        const t = dp / (dp - dc);
        out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
      }
      out.push(cur);
    } else if (dp >= 0) {
      const t = dp / (dp - dc);
      out.push([prev[0] + t * (cur[0] - prev[0]), prev[1] + t * (cur[1] - prev[1])]);
    }
  }
  return out;
}

function polyArea2D(poly: P2[]): number {
  if (poly.length < 3) return 0;
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return Math.abs(a) * 0.5;
}

function triOverlapArea2D(p: P2[], q: P2[]): number {
  const qArea = (q[1][0] - q[0][0]) * (q[2][1] - q[0][1]) - (q[1][1] - q[0][1]) * (q[2][0] - q[0][0]);
  const clipTri = qArea >= 0 ? q : [q[0], q[2], q[1]];
  let poly: P2[] = p;
  for (let i = 0; i < 3; i++) {
    poly = clipPolyHalfPlane(poly, clipTri[i], clipTri[(i + 1) % 3]);
    if (poly.length < 3) return 0;
  }
  return polyArea2D(poly);
}

interface CoplanarOverlapHit {
  area: number;
  colDiff: number;
  normal: [number, number, number];
  planeDist: number;
}

function findCoplanarOverlaps(batches: GeoBatch[]): CoplanarOverlapHit[] {
  interface TriRec {
    nx: number;
    ny: number;
    nz: number;
    d: number;
    ax: number;
    ay: number;
    az: number;
    bx: number;
    by: number;
    bz: number;
    cx: number;
    cy: number;
    cz: number;
    r: number;
    g: number;
    bl: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  }

  const buckets = new Map<string, TriRec[]>();
  for (const batch of batches) {
    for (let i = 0; i < batch.pos.length; i += 9) {
      if (isSmokeEmis(batch.emis[i / 3])) continue; // animated smoke puffs never z-fight
      const ax = batch.pos[i], ay = batch.pos[i + 1], az = batch.pos[i + 2];
      const bx = batch.pos[i + 3], by = batch.pos[i + 4], bz = batch.pos[i + 5];
      const cx = batch.pos[i + 6], cy = batch.pos[i + 7], cz = batch.pos[i + 8];
      const nx = batch.nor[i], ny = batch.nor[i + 1], nz = batch.nor[i + 2];
      const d = nx * ax + ny * ay + nz * az;
      const r = batch.col[i], g = batch.col[i + 1], bl = batch.col[i + 2];
      const rec: TriRec = {
        nx, ny, nz, d,
        ax, ay, az, bx, by, bz, cx, cy, cz,
        r, g, bl,
        minX: Math.min(ax, bx, cx), maxX: Math.max(ax, bx, cx),
        minY: Math.min(ay, by, cy), maxY: Math.max(ay, by, cy),
        minZ: Math.min(az, bz, cz), maxZ: Math.max(az, bz, cz),
      };
      const key = `${Math.round(nx * 20)}:${Math.round(ny * 20)}:${Math.round(nz * 20)}:${Math.round(d * 200)}`;
      let list = buckets.get(key);
      if (!list) {
        list = [];
        buckets.set(key, list);
      }
      list.push(rec);
    }
  }

  const hits: CoplanarOverlapHit[] = [];
  for (const list of buckets.values()) {
    if (list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const t1 = list[i];
      // Build local 2D plane basis for t1
      const refX = Math.abs(t1.nx) < 0.8 ? 1 : 0;
      const refY = Math.abs(t1.nx) < 0.8 ? 0 : 1;
      const refZ = 0;
      let ux = refY * t1.nz - refZ * t1.ny;
      let uy = refZ * t1.nx - refX * t1.nz;
      let uz = refX * t1.ny - refY * t1.nx;
      const uLen = Math.hypot(ux, uy, uz) || 1;
      ux /= uLen; uy /= uLen; uz /= uLen;
      const vx = t1.ny * uz - t1.nz * uy;
      const vy = t1.nz * ux - t1.nx * uz;
      const vz = t1.nx * uy - t1.ny * ux;
      const proj = (x: number, y: number, z: number): P2 => [x * ux + y * uy + z * uz, x * vx + y * vy + z * vz];
      const p1: P2[] = [proj(t1.ax, t1.ay, t1.az), proj(t1.bx, t1.by, t1.bz), proj(t1.cx, t1.cy, t1.cz)];

      for (let j = i + 1; j < list.length; j++) {
        const t2 = list[j];
        if (
          t1.maxX < t2.minX - 1e-4 || t2.maxX < t1.minX - 1e-4 ||
          t1.maxY < t2.minY - 1e-4 || t2.maxY < t1.minY - 1e-4 ||
          t1.maxZ < t2.minZ - 1e-4 || t2.maxZ < t1.minZ - 1e-4
        ) {
          continue;
        }
        const dot = t1.nx * t2.nx + t1.ny * t2.ny + t1.nz * t2.nz;
        if (dot <= 0.999) continue;
        if (Math.abs(t1.d - t2.d) >= 1e-3) continue;
        const colDiff = Math.hypot(t1.r - t2.r, t1.g - t2.g, t1.bl - t2.bl);
        if (colDiff <= 0.05) continue;
        const p2: P2[] = [proj(t2.ax, t2.ay, t2.az), proj(t2.bx, t2.by, t2.bz), proj(t2.cx, t2.cy, t2.cz)];
        const area = triOverlapArea2D(p1, p2);
        if (area > 1e-3) {
          hits.push({ area, colDiff, normal: [t1.nx, t1.ny, t1.nz], planeDist: t1.d });
        }
      }
    }
  }
  return hits;
}

function createStrictMockOverlayCanvas2D() {
  const fillCalls: string[] = [];
  const strokeCalls: string[] = [];
  const setLineDashCalls: number[][] = [];
  const fillRectCalls: string[] = [];
  let saveDepth = 0;

  const ctx = {
    canvas: { width: 1440, height: 900 },
    fillStyle: '#000',
    strokeStyle: '#000',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    font: '12px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    lineDashOffset: 0,
    save: () => { saveDepth++; },
    restore: () => { saveDepth--; },
    beginPath: () => {},
    closePath: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {},
    ellipse: () => {},
    rect: () => {},
    roundRect: () => {},
    clip: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    setTransform: () => {},
    clearRect: () => {},
    fillRect: function (this: { fillStyle: string }) { fillRectCalls.push(String(this.fillStyle)); },
    strokeRect: () => {},
    fill: function (this: { fillStyle: string }) { fillCalls.push(String(this.fillStyle)); },
    stroke: function (this: { strokeStyle: string }) { strokeCalls.push(String(this.strokeStyle)); },
    fillText: () => {},
    strokeText: () => {},
    measureText: (s: string) => ({ width: s.length * 7 }),
    setLineDash: (arr: number[]) => {
      if (arr.length > 0) setLineDashCalls.push([...arr]);
    },
    getLineDash: () => [],
    createLinearGradient: () => ({ addColorStop: () => {} }),
    createRadialGradient: () => ({ addColorStop: () => {} }),
    drawImage: () => {},
  } as unknown as CanvasRenderingContext2D;

  return {
    ctx,
    get fillStyles() { return fillCalls; },
    get fillRectStyles() { return fillRectCalls; },
    get strokeStyles() { return strokeCalls; },
    get strokeCount() { return strokeCalls.length; },
    get setLineDashCount() { return setLineDashCalls.length; },
    get saveDepth() { return saveDepth; },
  };
}

beforeAll(() => {
  createIsolatedWorld('living_pantheon', 2026);
}, 30_000);

// ---------------------------------------------------------------------------
// Tier 5 Adversarial Tests (18 Cases)
// ---------------------------------------------------------------------------

describe('Tier 5 Adversarial — Geometry, Visual Parity & Z-Fighting Guards', () => {
  // 1. Coplanar Roof / Facade Z-Fighting Guard
  it('T5-01: zero coplanar overlapping triangles across all 144 showcase building chunks, aqueduct era=0..3, villa era=5, and all 62 M2 types', () => {
    const showcase = cachedShowcaseWorld();
    const sMesh = new TerrainMeshCache();
    sMesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    // Scan ALL Showcase building chunks (12x12 = 144)
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const sCtx = makeCtx(showcase, sMesh, cx, cy);
        buildBuildingsChunk(sCtx);
        const showcaseHits = findCoplanarOverlaps([
          sCtx.batches.solid,
          sCtx.batches.emissive,
          sCtx.batches.glass,
          sCtx.batches.metal,
        ]);
        expect(showcaseHits, `coplanar Z-fighting in showcase chunk (${cx},${cy})`).toEqual([]);
      }
    }

    // Test all 62 M2 StructureTypes across themes + aqueduct (era 0..3) + villa (era 5)
    const m2Types = [...(Object.keys(BUILDING_BUILDERS) as StructureType[]), 'park' as StructureType];
    const themes: DistrictArchTheme[] = ['auto_era', 'brick_art_deco', 'classical_mediterranean', 'glass_metropolis', 'living_pantheon'];
    const world = createIsolatedWorld();
    const mesh = new TerrainMeshCache();

    for (let idx = 0; idx < m2Types.length; idx++) {
      const st = m2Types[idx];
      clearMapFull(world, 'grass', 1);
      const dist = world.createDistrict(1, `T5-${st}`);
      dist.archTheme = themes[idx % themes.length];
      const t = placeStruct(world, 20, 20, st);
      t.districtId = dist.id;
      const sz = getMultiTileSize(t);
      for (let dy = 0; dy < sz.h; dy++) {
        for (let dx = 0; dx < sz.w; dx++) {
          world.tiles[20 + dy][20 + dx].districtId = dist.id;
        }
      }
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeCtx(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      const hits = findCoplanarOverlaps([ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]);
      expect(hits, `coplanar Z-fighting on ${st}`).toEqual([]);
    }

    // Aqueduct era=1..3 (Roman stone arcade, both isolated and aqueduct-connected)
    for (const era of [1, 2, 3] as const) {
      for (const connected of [false, true]) {
        clearMapFull(world, 'grass', 1);
        const aq = placeStruct(world, 20, 20, 'aqueduct');
        aq.structureEra = era;
        if (connected) {
          const n1 = placeStruct(world, 20, 21, 'aqueduct');
          n1.structureEra = era;
          const n2 = placeStruct(world, 21, 20, 'aqueduct');
          n2.structureEra = era;
        }
        world.markAllRenderDirty();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = makeCtx(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const hits = findCoplanarOverlaps([ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]);
        expect(hits, `coplanar Z-fighting on aqueduct era=${era} connected=${connected}`).toEqual([]);
      }
    }

    // Villa era=5 across themes & levels
    for (const theme of themes) {
      for (const level of [1, 2, 3] as const) {
        clearMapFull(world, 'grass', 1);
        const dist = world.createDistrict(1, `T5-villa-${theme}-${level}`);
        dist.archTheme = theme;
        const v = placeStruct(world, 20, 20, 'villa');
        v.structureEra = 3;
        v.level = level;
        v.districtId = dist.id;
        world.markAllRenderDirty();
        mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
        const ctx = makeCtx(world, mesh, 1, 1);
        buildBuildingsChunk(ctx);
        const hits = findCoplanarOverlaps([ctx.batches.solid, ctx.batches.emissive, ctx.batches.glass, ctx.batches.metal]);
        expect(hits, `coplanar Z-fighting on villa era=5 theme=${theme} level=${level}`).toEqual([]);
      }
    }
  }, WHOLE_MAP_BUILD_TIMEOUT_MS); // meshes all showcase buildings: ~5 s on 4 cores, ~12 s on a 2-vCPU CI runner

  // 2. grand_central Night Emissive Differential
  it('T5-02: grand_central emits emissive > 0 when powered/healthy and 0 when unpowered, road-disconnected, or plagued', () => {
    const world = createIsolatedWorld();
    const mesh = new TerrainMeshCache();
    const runCase = (mutate: (t: Tile) => void): number => {
      clearMapFull(world, 'grass', 1);
      const t = placeStruct(world, 20, 20, 'grand_central');
      mutate(t);
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeCtx(world, mesh, 1, 1);
      buildBuildingsChunk(ctx);
      let maxE = 0;
      for (const e of ctx.batches.emissive.emis) if (e > maxE) maxE = e;
      return maxE;
    };

    expect(runCase(() => {})).toBeGreaterThan(0.3);
    expect(runCase((t) => { t.powered = false; })).toBe(0);
    expect(runCase((t) => { t.missingUtility = 'power'; })).toBe(0);
    expect(runCase((t) => { t.missingUtility = 'road'; })).toBe(0);
    expect(runCase((t) => { t.plagueTimer = 10; })).toBe(0);
    expect(runCase((t) => { t.hp = 1; t.maxHp = 500; })).toBeLessThan(0.3);
  });

  // 3. drawbridgeOpen true vs false Isolated Geometry Differential
  it('T5-03: drawbridgeOpen true vs false differs across spanLen 1..3 & elev 0..1 with solid 3D soffit', () => {
    const world = createIsolatedWorld();
    const mesh = new TerrainMeshCache();

    for (const elev of [0, 1] as const) {
      for (const spanLen of [1, 2, 3] as const) {
        const buildSpan = (open: boolean) => {
          clearMapFull(world, elev === 0 ? 'water' : 'grass', elev);
          for (let dx = 0; dx < spanLen; dx++) {
            const t = placeStruct(world, 20 + dx, 20, 'drawbridge');
            t.roadStyle = 'street';
            t.roadDir = 2;
            t.bridgeKind = 'drawbridge';
            t.bridgeGroupId = 42;
            t.drawbridgeOpen = open;
          }
          world.markAllRenderDirty();
          mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
          const ctx = makeCtx(world, mesh, 1, 1);
          buildRoadsChunk(ctx);
          return ctx.batches;
        };

        const closed = buildSpan(false);
        const open = buildSpan(true);
        const sigClosed = tileSig(world.tiles[20][20]);
        world.tiles[20][20].drawbridgeOpen = false;
        expect(tileSig(world.tiles[20][20])).not.toBe(sigClosed);

        const maxLeafY = (b: ChunkBatches): number => {
          let m = -Infinity;
          for (let i = 1; i < b.metal.pos.length; i += 3) if (b.metal.pos[i] > m) m = b.metal.pos[i];
          return m;
        };
        expect(maxLeafY(open)).toBeGreaterThan(maxLeafY(closed));
        expect(open.metal.vertexCount).not.toBe(closed.metal.vertexCount);

        // Open bascule leaves must have solid 3D soffits (both upward +Y and downward -Y normals in metal batch)
        let hasUp = false;
        let hasDown = false;
        for (let i = 1; i < open.metal.nor.length; i += 3) {
          if (open.metal.nor[i] > 0.3) hasUp = true;
          if (open.metal.nor[i] < -0.3) hasDown = true;
        }
        expect(hasUp).toBe(true);
        expect(hasDown).toBe(true);
      }
    }
  });

  // 4. drawbridgeOpen Dynamic Traffic & Ferry Interaction
  it('T5-04: DynamicLayer3D never spawns road vehicles inside open drawbridge and ferry routing respects drawbridgeOpen', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    for (let x = 10; x < 35; x++) {
      const t = placeStruct(world, x, 20, x === 20 || x === 21 ? 'drawbridge' : 'road');
      t.roadStyle = 'street';
      t.roadDir = 2;
      if (t.structure === 'drawbridge') {
        t.terrain = 'water';
        t.elevation = 0;
        t.bridgeKind = 'drawbridge';
        t.bridgeGroupId = 9;
        t.drawbridgeOpen = true;
      }
    }
    // Water channel NS at x=20..21 for ferry transit line
    for (let y = 12; y <= 28; y++) {
      if (y === 20) continue;
      world.tiles[y][20].elevation = 0;
      world.tiles[y][20].terrain = 'water';
      world.tiles[y][21].elevation = 0;
      world.tiles[y][21].terrain = 'water';
    }
    world.transitLines.push({
      id: 'ferry-t5',
      civId: 1,
      mode: 'ferry',
      from: { x: 20, y: 13 },
      to: { x: 20, y: 27 },
      path: Array.from({ length: 15 }, (_, k) => ({ x: 20, y: 13 + k })),
      riders: 10,
      fleetSize: 1,
    });
    world.markAllRenderDirty();

    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(20.5, 0, 20.5);
    for (let f = 0; f < 5; f++) {
      dyn.update(world, 1 + f * 0.05, 0.38, target, 40);
    }

    const root = scene.getObjectByName('dynamic-layer-3d') as THREE.Group;
    const mat = new THREE.Matrix4();
    const pos = new THREE.Vector3();
    for (const child of root.children) {
      if (!(child instanceof THREE.InstancedMesh)) continue;
      if (child.name === 'dynamic-ferry' || child.name === 'dynamic-cargo_ship' || child.name === 'dynamic-boat') continue;
      for (let i = 0; i < child.count; i++) {
        child.getMatrixAt(i, mat);
        pos.setFromMatrixPosition(mat);
        const insideGap = pos.x >= 20 && pos.x <= 22 && pos.z >= 20 && pos.z <= 21;
        expect(insideGap, `vehicle ${child.name} spawned inside open drawbridge`).toBe(false);
      }
    }

    const ferryMesh = root.getObjectByName('dynamic-ferry') as THREE.InstancedMesh;
    expect(ferryMesh.count).toBeGreaterThan(0);

    // Close drawbridge & verify ferry stops when the only water channel is blocked
    world.tiles[20][20].drawbridgeOpen = false;
    world.tiles[20][21].drawbridgeOpen = false;
    world.markAllRenderDirty();
    dyn.update(world, 2.0, 0.38, target, 40);
    expect(ferryMesh.count).toBe(0);

    // Open an alternate bypass water channel at x=22..24 -> ferry reroutes around the closed drawbridge
    for (let y = 12; y <= 28; y++) {
      for (let x = 22; x <= 24; x++) {
        const bt = world.tiles[y][x];
        bt.structure = 'none';
        bt.elevation = 0;
        bt.terrain = 'water';
      }
    }
    world.markAllRenderDirty();
    dyn.update(world, 3.0, 0.38, target, 40);
    expect(ferryMesh.count).toBeGreaterThan(0);
    for (let i = 0; i < ferryMesh.count; i++) {
      ferryMesh.getMatrixAt(i, mat);
      pos.setFromMatrixPosition(mat);
      const insideClosedBridge = pos.x >= 20 && pos.x <= 22 && pos.z >= 20 && pos.z <= 21;
      expect(insideClosedBridge).toBe(false);
    }
    dyn.dispose();
  });

  // 5. vegetation3d Tunnel-Roof, Portal & elevatedDeck Suppression
  it('T5-05: vegetation3d suppresses trees on forest tiles with isTunnel, tunnelTube, or elevatedDeck and civ_el_rail clears forest', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'forest', 1);

    world.tiles[20][20].isTunnel = true;
    world.tiles[20][21].tunnelTube = { kind: 'road', axis: 'EW', isPortal: true, portalDir: 6, groupId: 1, ownerCivId: 1 };
    world.tiles[20][22].tunnelTube = { kind: 'road', axis: 'EW', isPortal: false, groupId: 1, ownerCivId: 1 };
    world.tiles[20][23].elevatedDeck = { kind: 'highway', roadDir: 2 };
    world.tiles[20][24].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    // Clear everything else in chunk (1,1) to grass so only our 5 forest tiles are tested
    for (let y = 16; y < 32; y++) {
      for (let x = 16; x < 32; x++) {
        if (y === 20 && x >= 20 && x <= 24) continue;
        world.tiles[y][x].terrain = 'grass';
        world.tiles[y][x].structure = 'road'; // suppress grass scatter trees too
      }
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildVegetationChunk(ctx);
    expect(ctx.batches.solid.vertexCount).toBe(0);

    // civ_el_rail placement clears forest on structure === 'none'
    clearMapFull(world, 'forest', 1);
    world.infiniteMana = true;
    world.getChosenCiv().era = 3;
    const res = world.applyToolToTiles('civ_el_rail', [{ x: 20, y: 20 }, { x: 21, y: 20 }]);
    expect(res.appliedCount).toBe(2);
    expect(world.tiles[20][20].elevatedDeck?.kind).toBe('el_rail');
    expect(world.tiles[20][20].terrain).toBe('grass');
  });

  // 6. highway_ramp Height Continuity Abutting bridge, interchange & elevatedDeck
  it('T5-06: highway_ramp maintains < 0.05 height continuity abutting bridge, interchange, different-elev elevatedDeck, and diagonal ramps', () => {
    const world = createIsolatedWorld();
    const mesh = new TerrainMeshCache();

    // Case A: ramp (elev=1) -> bridge (elev=0, roadStyle='highway')
    clearMapFull(world, 'grass', 1);
    const rA = placeStruct(world, 20, 20, 'highway_ramp');
    rA.elevatedDeck = { kind: 'highway', roadDir: 2, isRamp: true, rampConnectDir: 2 };
    const bA = placeStruct(world, 21, 20, 'bridge');
    bA.elevation = 0;
    bA.terrain = 'water';
    bA.bridgeKind = 'stone_arch';
    bA.roadStyle = 'highway';
    bA.roadDir = 2;
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const rampEdgeA = getDeckHeightAt(mesh, world.tiles, 20.99, 20.5, 'highway');
    const bridgeEdgeA = getDeckHeightAt(mesh, world.tiles, 21.01, 20.5, 'bridge');
    expect(Math.abs(rampEdgeA - bridgeEdgeA)).toBeLessThan(0.05);

    // Case B: ramp (elev=1) -> elevatedDeck (elev=2)
    clearMapFull(world, 'grass', 1);
    const rB = placeStruct(world, 20, 20, 'highway_ramp');
    rB.elevatedDeck = { kind: 'highway', roadDir: 2, isRamp: true, rampConnectDir: 2 };
    const eB = world.tiles[20][21];
    eB.elevation = 2;
    eB.terrain = 'hill';
    eB.elevatedDeck = { kind: 'highway', roadDir: 2 };
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const rampEdgeB = getDeckHeightAt(mesh, world.tiles, 20.99, 20.5, 'highway');
    const elevEdgeB = getDeckHeightAt(mesh, world.tiles, 21.01, 20.5, 'highway');
    expect(Math.abs(rampEdgeB - elevEdgeB)).toBeLessThan(0.05);

    // Case C: ramp (elev=1) -> 4x4 highway_interchange
    clearMapFull(world, 'grass', 1);
    const rC = placeStruct(world, 19, 21, 'highway_ramp');
    rC.elevatedDeck = { kind: 'highway', roadDir: 2, isRamp: true, rampConnectDir: 2 };
    placeStruct(world, 20, 20, 'highway_interchange');
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const rampEdgeC = getDeckHeightAt(mesh, world.tiles, 19.99, 21.5, 'highway');
    expect(rampEdgeC).toBeCloseTo(ELEV_UNIT + HIGHWAY_DECK_H, 1);

    // Case D: diagonal rampConnectDir {1, 3, 5, 7} monotonic progression
    for (const dir of [1, 3, 5, 7] as const) {
      clearMapFull(world, 'grass', 1);
      const rd = placeStruct(world, 20, 20, 'highway_ramp');
      rd.elevatedDeck = { kind: 'highway', roadDir: dir, isRamp: true, rampConnectDir: dir };
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const dx = dir === 1 || dir === 3 ? 1 : -1;
      const dz = dir === 3 || dir === 5 ? 1 : -1;
      const lo = getDeckHeightAt(mesh, world.tiles, 20.5 - dx * 0.45, 20.5 - dz * 0.45, 'highway');
      const mid = getDeckHeightAt(mesh, world.tiles, 20.5, 20.5, 'highway');
      const hi = getDeckHeightAt(mesh, world.tiles, 20.5 + dx * 0.45, 20.5 + dz * 0.45, 'highway');
      expect(lo).toBeLessThan(mid);
      expect(mid).toBeLessThan(hi);
    }
  });

  // 7. Zero Degenerate Triangles in GeoBatch (conifer, NightTrailPool, showcase 64-chunk)
  it('T5-07: zero degenerate zero-area triangles in emitConifer, NightTrailPool (count=2..9), and full 64-chunk showcase build', () => {
    // 1. Conifer cones
    const coniferBatch = new GeoBatch();
    emitConifer(coniferBatch, 5.5, 0.34, 5.5, 1.0, [0.2, 0.5, 0.2]);
    expect(coniferBatch.vertexCount).toBeGreaterThan(0);
    expect(countDegenerateTris(coniferBatch)).toBe(0);

    // 2. NightTrailPool across count = 2..9
    const grp = new THREE.Group();
    const pool = new NightTrailPool(grp);
    const pts = new Float32Array(9 * 3);
    for (let c = 2; c <= 9; c++) {
      pool.reset();
      for (let k = 0; k < c; k++) {
        pts[k * 3] = 10 + k * 0.25;
        pts[k * 3 + 1] = 0.4;
        pts[k * 3 + 2] = 10 + Math.sin(k * 0.3) * 0.1;
      }
      pool.addFromPoints(pts, c, 2.3, 1.6, 0.7, 0.048);
      pool.commit(0.92);
      const posArr = pool.geometry.getAttribute('position').array as Float32Array;
      const idxArr = pool.geometry.getIndex()!.array;
      const drawCount = pool.geometry.drawRange.count;
      expect(drawCount).toBe(8 * 6);
      for (let i = 0; i < drawCount; i += 3) {
        const a = idxArr[i] * 3, b = idxArr[i + 1] * 3, cIdx = idxArr[i + 2] * 3;
        const ux = posArr[b] - posArr[a], uy = posArr[b + 1] - posArr[a + 1], uz = posArr[b + 2] - posArr[a + 2];
        const vx = posArr[cIdx] - posArr[a], vy = posArr[cIdx + 1] - posArr[a + 1], vz = posArr[cIdx + 2] - posArr[a + 2];
        const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        expect(area2, `degenerate trail tri for count=${c}`).toBeGreaterThan(1e-8);
      }
    }
    pool.dispose();

    // 3. Full 64-chunk showcase build
    const showcase = cachedShowcaseWorld();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    let totalDegen = 0;
    for (let cy = 0; cy < CHUNKS_PER_SIDE; cy++) {
      for (let cx = 0; cx < CHUNKS_PER_SIDE; cx++) {
        const ctx = makeCtx(showcase, mesh, cx, cy);
        buildTerrainChunk(ctx);
        buildWaterChunk(ctx);
        buildRoadsChunk(ctx);
        buildBuildingsChunk(ctx);
        buildVegetationChunk(ctx);
        for (const batch of Object.values(ctx.batches)) {
          totalDegen += countDegenerateTris(batch);
        }
      }
    }
    expect(totalDegen).toBe(0);
  }, WHOLE_MAP_BUILD_TIMEOUT_MS);

  // 8. Tunnel Portal Twin-Bore & Chunk-Straddling Ownership
  it('T5-08: twin-bore tunnelTube straddling chunk border (15,20)/(16,20) emits once from lesser coord and interior emits 0', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'mountain', 3);
    world.tiles[20][15].tunnelTube = { kind: 'road', axis: 'NS', isPortal: true, portalDir: 0, groupId: 77, ownerCivId: 1 };
    world.tiles[20][16].tunnelTube = { kind: 'road', axis: 'NS', isPortal: true, portalDir: 0, groupId: 77, ownerCivId: 1 };
    world.tiles[21][15].structure = 'road';
    world.tiles[21][15].roadStyle = 'highway';
    world.tiles[21][15].tunnelTube = { kind: 'road', axis: 'NS', isPortal: false, groupId: 77, ownerCivId: 1 };
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    // Chunk (0,1) contains (15,20) and interior (15,21)
    const ctx0 = makeCtx(world, mesh, 0, 1);
    buildRoadsChunk(ctx0);
    const verts0 = ctx0.batches.solid.vertexCount + ctx0.batches.ground.vertexCount;
    expect(verts0).toBeGreaterThan(0);

    // Chunk (1,1) contains (16,20) -> secondary twin-bore partner emits 0 portal verts
    const ctx1 = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx1);
    const verts1 = ctx1.batches.solid.vertexCount + ctx1.batches.ground.vertexCount;
    expect(verts1).toBe(0);

    // Isolated interior tunnelTube with roadStyle='highway' emits 0 surface road verts
    clearMapFull(world, 'mountain', 3);
    world.tiles[20][20].structure = 'road';
    world.tiles[20][20].roadStyle = 'highway';
    world.tiles[20][20].tunnelTube = { kind: 'road', axis: 'EW', isPortal: false, groupId: 88, ownerCivId: 1 };
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctxInt = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctxInt);
    expect(ctxInt.batches.ground.vertexCount + ctxInt.batches.solid.vertexCount).toBe(0);
  });

  // 9. 2x2 Elevated Highway Corner Elbow & Chunk Boundary Ownership
  it('T5-09: 2x2 elevated highway corner elbow straddling chunk boundary emits swept curve once from primary (15,15)', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    // Construct a 2x2 elevated highway elbow turning E+S at (15,15)..(16,16)
    for (const [x, y] of [
      [15, 15], [16, 15],
      [15, 16], [16, 16],
      [17, 15], [17, 16],
      [15, 17], [16, 17],
    ]) {
      world.tiles[y][x].elevatedDeck = { kind: 'highway', roadDir: 2 };
    }
    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const ctx00 = makeCtx(world, mesh, 0, 0);
    const ctx10 = makeCtx(world, mesh, 1, 0);
    const ctx01 = makeCtx(world, mesh, 0, 1);
    const ctx11 = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx00);
    buildRoadsChunk(ctx10);
    buildRoadsChunk(ctx01);
    buildRoadsChunk(ctx11);

    // Primary (15,15) in chunk (0,0) emits the swept 2x2 elbow; secondary cells (16,15), (15,16), (16,16) emit 0
    expect(ctx00.batches.ground.vertexCount).toBeGreaterThan(0);
    expect(ctx00.batches.solid.vertexCount).toBeGreaterThan(0);

    const tileVerts = (tx: number, ty: number): number => {
      const tCtx: ChunkBuildContext = {
        state: world,
        tiles: world.tiles,
        mesh,
        x0: tx,
        y0: ty,
        x1: tx + 1,
        y1: ty + 1,
        season: 'Summer',
        batches: makeBatches(),
      };
      buildRoadsChunk(tCtx);
      return tCtx.batches.ground.vertexCount + tCtx.batches.solid.vertexCount + tCtx.batches.metal.vertexCount;
    };
    expect(tileVerts(15, 15)).toBeGreaterThan(0);
    expect(tileVerts(16, 15)).toBe(0);
    expect(tileVerts(15, 16)).toBe(0);
    expect(tileVerts(16, 16)).toBe(0);

    expect(
      findCoplanarOverlaps([
        ctx00.batches.ground,
        ctx10.batches.ground,
        ctx01.batches.ground,
        ctx11.batches.ground,
      ])
    ).toEqual([]);

    // Verify TrafficManager builds active elevated streams across the elbow
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    dyn.update(world, 1.0, 0.38, new THREE.Vector3(16, 0, 16), 40);
    dyn.dispose();
  });

  // 10. Showcase Night DynamicLayer3D Multi-Frame Stability & Trail Budget
  it('T5-10: Showcase night DynamicLayer3D runs 60 frames stably with bounded trails, finite GPU buffers, and 0 degenerate trail tris', () => {
    const showcase = cachedShowcaseWorld();
    const scene = new THREE.Scene();
    const dyn = new DynamicLayer3D(scene);
    const target = new THREE.Vector3(58.5 + SHOWCASE_OFFSET, 0, 61.5 + SHOWCASE_OFFSET);

    const root = scene.getObjectByName('dynamic-layer-3d') as THREE.Group;
    const trailsMesh = root.getObjectByName('dynamic-night-trails') as THREE.Mesh;
    expect(trailsMesh).toBeDefined();

    const checkTrailsNonDegen = (frameLabel: string): void => {
      const posArr = trailsMesh.geometry.getAttribute('position').array as Float32Array;
      const idxArr = trailsMesh.geometry.getIndex()!.array;
      const drawCount = trailsMesh.geometry.drawRange.count;
      let degen = 0;
      for (let i = 0; i < drawCount; i += 3) {
        const a = idxArr[i] * 3;
        const b = idxArr[i + 1] * 3;
        const c = idxArr[i + 2] * 3;
        const ux = posArr[b] - posArr[a], uy = posArr[b + 1] - posArr[a + 1], uz = posArr[b + 2] - posArr[a + 2];
        const vx = posArr[c] - posArr[a], vy = posArr[c + 1] - posArr[a + 1], vz = posArr[c + 2] - posArr[a + 2];
        const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (area2 <= 1e-8) degen++;
      }
      expect(degen, `${frameLabel} degenerate trail triangles`).toBe(0);
    };

    for (let f = 0; f < 60; f++) {
      dyn.update(showcase, 1 + f * 0.033, 0.92, target, 45);
      checkTrailsNonDegen(`showcase-night-f${f}`);
    }

    expect(trailsMesh.visible).toBe(true);
    const activeTrails = trailsMesh.geometry.drawRange.count / 48;
    expect(activeTrails).toBeGreaterThan(0);
    expect(activeTrails).toBeLessThanOrEqual(160);

    const posArr = trailsMesh.geometry.getAttribute('position').array as Float32Array;
    const colArr = trailsMesh.geometry.getAttribute('color').array as Float32Array;
    for (let i = 0; i < posArr.length; i++) {
      expect(Number.isFinite(posArr[i])).toBe(true);
      expect(Number.isFinite(colArr[i])).toBe(true);
    }
    for (const child of root.children) {
      if (child instanceof THREE.InstancedMesh && child.count > 0) {
        const arr = child.instanceMatrix.array as Float32Array;
        for (let i = 0; i < child.count * 16; i++) {
          expect(Number.isFinite(arr[i])).toBe(true);
        }
      }
    }
    dyn.dispose();

    // Also verify NightTrailPool directly deduplicates repeated consecutive endpoint coordinates
    const grp = new THREE.Group();
    const pool = new NightTrailPool(grp);
    const dupPts = new Float32Array([10, 0.4, 10, 10, 0.4, 10, 11, 0.4, 10]);
    pool.addFromPoints(dupPts, 3, 2.3, 1.6, 0.7, 0.048);
    pool.commit(0.92);
    const dPos = pool.geometry.getAttribute('position').array as Float32Array;
    const dIdx = pool.geometry.getIndex()!.array;
    let dupDegen = 0;
    for (let i = 0; i < pool.geometry.drawRange.count; i += 3) {
      const a = dIdx[i] * 3, b = dIdx[i + 1] * 3, c = dIdx[i + 2] * 3;
      const ux = dPos[b] - dPos[a], uy = dPos[b + 1] - dPos[a + 1], uz = dPos[b + 2] - dPos[a + 2];
      const vx = dPos[c] - dPos[a], vy = dPos[c + 1] - dPos[a + 1], vz = dPos[c + 2] - dPos[a + 2];
      if (Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx) <= 1e-8) dupDegen++;
    }
    expect(dupDegen).toBe(0);
    pool.dispose();
  });
});

describe('Tier 5 Adversarial — Engine, Terrain Slivers, Tile Reset, Overlays & Picking', () => {
  // 11. Crossing-Slope emitClippedWall Invariant
  it('T5-11: emitClippedWall produces 0 inverted-normal bowtie slivers & 0 degenerate tris next to asymmetric slopes', () => {
    const world = createIsolatedWorld();
    const mesh = new TerrainMeshCache();

    // Exact empirical reproduction + all 4 directions around canal/drawbridge
    clearMapFull(world, 'grass', 1);
    for (const [x, y] of [[20, 20], [25, 25], [30, 20]]) {
      const c = placeStruct(world, x, y, 'canal');
      c.elevation = 1;
    }
    const db = placeStruct(world, 20, 24, 'drawbridge');
    db.elevation = 1;
    db.roadDir = 2;

    // Asymmetric steep slopes around (20,20) and (25,25) and (20,24)
    world.tiles[19][21].elevation = 0; world.tiles[19][21].terrain = 'water';
    world.tiles[19][22].elevation = 0; world.tiles[19][22].terrain = 'water';
    world.tiles[20][22].elevation = 0; world.tiles[20][22].terrain = 'water';
    world.tiles[20][21].elevation = 4; world.tiles[20][21].terrain = 'mountain';
    world.tiles[21][21].elevation = 4; world.tiles[21][21].terrain = 'mountain';
    world.tiles[21][22].elevation = 4; world.tiles[21][22].terrain = 'mountain';
    world.tiles[24][25].elevation = 4; world.tiles[24][25].terrain = 'mountain';
    world.tiles[26][25].elevation = 0; world.tiles[26][25].terrain = 'water';
    world.tiles[24][21].elevation = 4; world.tiles[24][21].terrain = 'mountain';
    world.tiles[23][21].elevation = 0; world.tiles[23][21].terrain = 'water';

    // Map border canal & slope
    const bc = placeStruct(world, 0, 20, 'canal');
    bc.elevation = 2;
    world.tiles[21][0].elevation = 4; world.tiles[21][0].terrain = 'mountain';
    world.tiles[19][0].elevation = 0; world.tiles[19][0].terrain = 'water';

    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const [cx, cy] of [[0, 1], [1, 1]]) {
      const ctx = makeCtx(world, mesh, cx, cy);
      buildTerrainChunk(ctx);
      expect(countDegenerateTris(ctx.batches.solid)).toBe(0);
      expect(countDegenerateTris(ctx.batches.ground)).toBe(0);
      // Every vertical wall quad on x=21 or x=20 border must have consistent outward normal matching its cross product
      const pos = ctx.batches.solid.pos;
      const nor = ctx.batches.solid.nor;
      for (let i = 0; i < pos.length; i += 9) {
        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        const bx = pos[i + 3], by = pos[i + 4], bz = pos[i + 5];
        const cxp = pos[i + 6], cyp = pos[i + 7], czp = pos[i + 8];
        // Check vertical wall triangles emitted at x=21.018 between canal (20,20) and mountain slope (21,20)
        if (
          Math.abs(ax - 21.018) < 0.005 &&
          Math.abs(bx - 21.018) < 0.005 &&
          Math.abs(cxp - 21.018) < 0.005 &&
          az >= 19.99 && az <= 21.01 &&
          bz >= 19.99 && bz <= 21.01 &&
          czp >= 19.99 && czp <= 21.01
        ) {
          const ux = bx - ax, uy = by - ay, uz = bz - az;
          const vx = cxp - ax, vy = cyp - ay, vz = czp - az;
          const cnx = uy * vz - uz * vy;
          const cny = uz * vx - ux * vz;
          const cnz = ux * vy - uy * vx;
          const l = Math.hypot(cnx, cny, cnz) || 1;
          expect(cnx / l).toBeLessThan(-0.99);
          expect(nor[i]).toBeLessThan(-0.99);
        }
        // Check top/bottom ordering consistency: if vertical wall on x=21 facing [-1, 0], normal MUST be [-1, 0, 0]
      }
    }

    // Verify specifically on the x=21 wall between canal(20,20) and mountain-slope(21,20) that all triangles on x=21.018 share identical X normal sign
    const ctx11 = makeCtx(world, mesh, 1, 1);
    buildTerrainChunk(ctx11);
    const x21Signs = new Set<number>();
    for (let i = 0; i < ctx11.batches.solid.pos.length; i += 9) {
      const p = ctx11.batches.solid.pos;
      if (
        Math.abs(p[i] - 21.018) < 0.005 &&
        Math.abs(p[i + 3] - 21.018) < 0.005 &&
        Math.abs(p[i + 6] - 21.018) < 0.005 &&
        p[i + 2] >= 19.99 && p[i + 2] <= 21.01 &&
        p[i + 5] >= 19.99 && p[i + 5] <= 21.01 &&
        p[i + 8] >= 19.99 && p[i + 8] <= 21.01
      ) {
        x21Signs.add(Math.sign(ctx11.batches.solid.nor[i]));
      }
    }
    expect(x21Signs.size).toBe(1);
    expect(x21Signs.has(-1)).toBe(true);
  });

  // 12. tileSig Visual-Only Equivalence Invariant
  it('T5-12: tileSig ignores non-visual hp/roadCondition/tollFee jitter while detecting visual transitions', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    const t = placeStruct(world, 20, 20, 'road');
    t.roadStyle = 'street';
    t.maxHp = 100;
    t.hp = 100;
    t.roadCondition = 100;
    t.missingUtility = 'none';
    t.tollFee = 1;

    const base = tileSig(t);
    t.hp = 80; // chip damage: still above two thirds, so the same look and no chunk rebuild
    expect(tileSig(t)).toBe(base);
    t.hp = 70;
    expect(tileSig(t)).toBe(base);
    t.hp = 100;
    t.roadCondition = 75; // >= 60
    expect(tileSig(t)).toBe(base);
    t.tollFee = 4; // unused in 3D renderer
    expect(tileSig(t)).toBe(base);

    // Visual transitions MUST change tileSig
    t.hp = 60; // below two thirds -> the battle scorch steps in (damageBucket 1)
    expect(tileSig(t)).not.toBe(base);
    t.hp = 40; // < 45% -> damaged
    expect(tileSig(t)).not.toBe(base);
    t.hp = 100;
    t.roadCondition = 50; // < 60 -> potholed
    expect(tileSig(t)).not.toBe(base);
    t.roadCondition = 100;
    t.missingUtility = 'power';
    expect(tileSig(t)).not.toBe(base);
    t.missingUtility = 'job';
    expect(tileSig(t)).not.toBe(base);
    t.missingUtility = 'water'; // buildings3d.ts dims unwatered lots, so tileSig tracks water shortage
    expect(tileSig(t)).not.toBe(base);
    t.missingUtility = 'none';
    t.districtId = 2;
    expect(tileSig(t)).not.toBe(base);
    t.districtId = null;
    t.buildProgress = 0;
    const p0 = tileSig(t);
    t.buildProgress = 50;
    const p50 = tileSig(t);
    t.buildProgress = 100;
    expect(p50).not.toBe(p0);
    expect(tileSig(t)).not.toBe(p50);
  });

  // 13. Time-Sliced / Budgeted Chunk Sync & Row-Slice Equivalence
  it('T5-13: showcase live-sim ticks keep TerrainMeshCache in sync via markTileDirty and row-sliced builders match full-chunk builds', () => {
    const showcase = cachedShowcaseWorld();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);

    // Step 12 world ticks and verify every new structure pad in tiles is reflected in TerrainMeshCache
    for (let tick = 0; tick < 12; tick++) {
      showcase.stepWorldTick();
      mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
      expect(mesh.builtVersion).toBe(showcase.renderDirtyVersion);
    }

    // Verify row-sliced buildRoadsChunk + buildBuildingsChunk (as used by Renderer3D PendingChunkJob)
    // produce exact identical vertex counts and bounds to full-chunk builds on dense showcase downtown chunk
    const denseChunk = Math.floor((58 + SHOWCASE_OFFSET) / CHUNK);
    const fullCtx = makeCtx(showcase, mesh, denseChunk, denseChunk);
    buildRoadsChunk(fullCtx);
    buildBuildingsChunk(fullCtx);

    const slicedCtx = makeCtx(showcase, mesh, denseChunk, denseChunk);
    for (let row = 0; row < CHUNK; row++) {
      const rCtx: ChunkBuildContext = {
        ...slicedCtx,
        y0: denseChunk * CHUNK + row,
        y1: denseChunk * CHUNK + row + 1,
      };
      buildRoadsChunk(rCtx);
      buildBuildingsChunk(rCtx);
    }

    expect(slicedCtx.batches.ground.vertexCount).toBe(fullCtx.batches.ground.vertexCount);
    expect(slicedCtx.batches.solid.vertexCount).toBe(fullCtx.batches.solid.vertexCount);
    expect(slicedCtx.batches.emissive.vertexCount).toBe(fullCtx.batches.emissive.vertexCount);
    expect(slicedCtx.batches.glass.vertexCount).toBe(fullCtx.batches.glass.vertexCount);
    expect(slicedCtx.batches.metal.vertexCount).toBe(fullCtx.batches.metal.vertexCount);
  });

  // 14. destroyStructureAt & smite_clear Full Field Cleanup
  it('T5-14: destroyStructureAt and smite_clear reset orphaned visual/status fields so cleared tiles emit 0 structure verts', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    world.infiniteMana = true;

    const populate = (x: number, y: number, st: StructureType) => {
      const t = world.tiles[y][x];
      t.structure = st;
      t.ownerCivId = 1;
      t.elevatedDeck = { kind: 'highway', roadDir: 2 };
      t.tunnelTube = { kind: 'road', axis: 'EW', isPortal: true, portalDir: 6, groupId: 11, ownerCivId: 1 };
      t.roadStyle = 'highway';
      t.roadDir = 2;
      t.bridgeKind = 'stone_arch';
      t.bridgeGroupId = 5;
      t.manualStopKind = 'bus';
      t.tollFee = 4;
      t.roadCondition = 40;
      t.powered = true;
      t.missingUtility = 'power';
      t.onFire = 3;
      t.plagueTimer = 5;
      t.trafficLoad = 80;
      t.dirFlow = [1, 2, 3, 4];
      t.bottleneckDelaySec = 6;
    };

    populate(20, 20, 'road');
    world.destroyStructureAt(20, 20, false);
    const t20 = world.tiles[20][20];
    expect(t20.structure).toBe('none');
    expect(t20.elevatedDeck).toBeUndefined();
    expect(t20.tunnelTube).toBeUndefined();
    expect(t20.roadStyle).toBeUndefined();
    expect(t20.bridgeKind).toBeUndefined();
    expect(t20.manualStopKind).toBeUndefined();
    expect(t20.tollFee).toBeUndefined();
    expect(t20.powered).toBe(false);
    expect(t20.missingUtility).toBe('none');
    expect(t20.onFire).toBe(0);
    expect(t20.plagueTimer).toBe(0);

    // smite_clear on road with no waterPipe + orphaned elevatedDeck on structure==='none'
    // The highway deck comes down on the first click and the road under it on the second
    populate(22, 20, 'road');
    world.applyToolToTiles('smite_clear', [{ x: 22, y: 20 }]);
    expect(world.tiles[20][22].elevatedDeck).toBeUndefined();
    expect(world.tiles[20][22].structure).toBe('road');
    world.applyToolToTiles('smite_clear', [{ x: 22, y: 20 }]);
    expect(world.tiles[20][22].structure).toBe('none');
    expect(world.tiles[20][22].tunnelTube).toBeUndefined();
    world.tiles[20][24].elevatedDeck = { kind: 'el_rail', roadDir: 2 };
    world.applyToolToTiles('smite_clear', [{ x: 24, y: 20 }]);
    expect(world.tiles[20][24].elevatedDeck).toBeUndefined();

    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ctx = makeCtx(world, mesh, 1, 1);
    buildRoadsChunk(ctx);
    buildBuildingsChunk(ctx);
    expect(ctx.batches.solid.vertexCount + ctx.batches.ground.vertexCount + ctx.batches.metal.vertexCount).toBe(0);
  });

  // 15. clearMapFull / Tile Reset Snapshot Isolation
  it('T5-15: clearMapFull resets all 34+ extended Tile fields so tileSig matches a freshly constructed clean tile', () => {
    const cleanWorld = createIsolatedWorld();
    clearMapFull(cleanWorld, 'grass', 1);
    const cleanSig = tileSig(cleanWorld.tiles[20][20]);

    const dirtyWorld = createIsolatedWorld();
    clearMapFull(dirtyWorld, 'grass', 1);
    const t = dirtyWorld.tiles[20][20];
    t.powered = true;
    t.watered = true;
    t.roadConnected = true;
    t.missingUtility = 'job';
    t.plagueTimer = 8;
    t.onFire = 4;
    t.blessedTimer = 9;
    t.historic = true;
    t.breached = true;
    t.blockaded = true;
    t.roadCondition = 12;
    t.variant = 7;
    t.wasteLoad = 99;
    t.crimeRisk = 88;
    t.trafficLoad = 77;
    t.landValue = 90;
    t.pollution = 50;
    t.manualStopKind = 'tram';
    t.tollFee = 4;
    t.dirFlow = [1, 2, 3, 4];
    t.bottleneckDelaySec = 10;
    t.hasWaterfall = true;
    t.parkingOccupancyPct = 95;
    t.retailStock = 40;
    expect(tileSig(t)).not.toBe(cleanSig);

    clearMapFull(dirtyWorld, 'grass', 1);
    expect(tileSig(dirtyWorld.tiles[20][20])).toBe(cleanSig);
  });

  // 16. photoModeClean: true Strict Clean Canvas2D Overlay
  it('T5-16: renderWorld with photoModeClean: true suppresses zone pads, trade arcs, metro dashes, and hover', () => {
    const showcase = cachedShowcaseWorld();
    const cam: CameraState = { x: 0, y: 0, zoom: 1.5, rotation: 0 };
    centerCameraOnTile(cam, 58 + SHOWCASE_OFFSET, 61 + SHOWCASE_OFFSET);
    const mock = createStrictMockOverlayCanvas2D();

    renderWorld(mock.ctx, showcase, cam, 1440, 900, {
      hoverTile: { x: 58 + SHOWCASE_OFFSET, y: 61 + SHOWCASE_OFFSET },
      selectedTile: { x: 57 + SHOWCASE_OFFSET, y: 61 + SHOWCASE_OFFSET },
      previewTiles: [{ x: 59 + SHOWCASE_OFFSET, y: 61 + SHOWCASE_OFFSET }],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'civ_metro',
      overlay: 'traffic',
      timeSec: 4.0,
      gridMode: 'full',
      routeQueryActive: true,
      showProblemBadges: true,
      viewLayer: 'surface',
      photoModeClean: true,
    });

    expect(mock.setLineDashCount).toBe(0);
    expect(mock.strokeCount).toBeLessThanOrEqual(30);
    for (const s of [...mock.fillStyles, ...mock.fillRectStyles, ...mock.strokeStyles]) {
      expect(s).not.toMatch(/4ade80|7dd3fc|fcd34d|facc15|22d3ee|cffafe|06b6d4|a855f7|c084fc/i);
    }
    expect(mock.saveDepth).toBe(0);
  });

  // 17. Renderer3D Lifecycle, Pass Disposal & Debug Hook Hygiene
  it('T5-17: Renderer3D exposes dispose(), disposes post-FX passes in setupComposer(), defers day lampPools, and main.ts clamps focusTile zoom', async () => {
    expect(typeof Renderer3D.prototype.dispose).toBe('function');
    expect(clampZoom(0)).toBeGreaterThan(0);
    expect(clampZoom(-5)).toBeGreaterThan(0);
    expect(clampZoom(99)).toBeLessThanOrEqual(2.8);

    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = new URL('../../', import.meta.url).pathname;
    const r3dSrc = fsMod.readFileSync(`${repoRoot}src/render3d/renderer3d.ts`, 'utf8');
    expect(r3dSrc).toContain('pass.dispose?.()');
    expect(r3dSrc).toContain('this.gtao.dispose()');
    expect(r3dSrc).toContain('this.bloom.dispose()');
    expect(r3dSrc).toContain('SLICE_BUDGET_MS');
    expect(r3dSrc).toContain('if (nf > 0.05 && this.lampPoolsDirty)');

    const mainSrc =
      fsMod.readFileSync(`${repoRoot}src/main.ts`, 'utf8') +
      '\n' +
      fsMod.readFileSync(`${repoRoot}src/app/photoModeController.ts`, 'utf8') +
      '\n' +
      fsMod.readFileSync(`${repoRoot}src/app/debugBridge.ts`, 'utf8');
    expect(mainSrc).toContain("document.body.classList.contains('photo-mode')");
    expect(mainSrc).toContain('clampZoom(zoom)');
    expect(mainSrc).toContain('followCam.stop()');
  });

  // 18. Edge-of-Map & elev=4 Cliff Picking Parity
  it('T5-18: screenToTileElevated accurately picks all 4 map corners and elev=4 cliff walls across rotations 0..3', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    const corners: Array<[number, number]> = [
      [0, 0],
      [0, MAP_SIZE - 1],
      [MAP_SIZE - 1, 0],
      [MAP_SIZE - 1, MAP_SIZE - 1],
    ];
    for (const [cx, cy] of corners) {
      world.tiles[cy][cx].elevation = 4;
      world.tiles[cy][cx].terrain = 'mountain';
    }
    // Interior cliff plateau at (40,40)
    world.tiles[40][40].elevation = 4;
    world.tiles[40][40].terrain = 'mountain';
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const rot of [0, 1, 2, 3] as const) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: rot };
      for (const [tx, ty] of [...corners, [40, 40] as [number, number]]) {
        centerCameraOnTile(cam, tx, ty);
        const sp = tileToScreenElevated(tx, ty, world.tiles[ty][tx].elevation, cam, 1440, 900);
        const picked = screenToTileElevated(sp.x, sp.y + (TILE_H * cam.zoom) / 2, world.tiles, cam, 1440, 900, mesh);
        expect(picked.tx, `rot=${rot} corner=(${tx},${ty})`).toBe(tx);
        expect(picked.ty, `rot=${rot} corner=(${tx},${ty})`).toBe(ty);
      }
    }
  });

  // 19. Dirty-Tracking Reset-Gap, 512 Cap Overflow & Sim Road/Site Dirty Notifications
  it('T5-19: markAllRenderDirty() + >= prevLen markTileDirty(), 512-cap overflow, and sim road/civ placements invalidate all drifted chunks', () => {
    const world = createIsolatedWorld();
    clearMapFull(world, 'grass', 1);
    const chunkSigs = Array.from({ length: CHUNKS_PER_SIDE * CHUNKS_PER_SIDE }, (_, i) =>
      computeChunkSignature(world.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE))
    );

    // Seed prevLen = 10 dirty tiles and sync
    for (let i = 0; i < 10; i++) {
      placeStruct(world, 5 + i, 5, 'house');
      world.markTileDirty(5 + i, 5);
    }
    const sync = {
      lastDirtyVersion: world.renderDirtyVersion,
      lastFullDirtyVersion: world.renderFullDirtyVersion,
      lastDirtyArrLen: world.dirtyTileCoords.length,
    };
    for (let i = 0; i < chunkSigs.length; i++) {
      chunkSigs[i] = computeChunkSignature(world.tiles, i % CHUNKS_PER_SIDE, Math.floor(i / CHUNKS_PER_SIDE));
    }
    expect(sync.lastDirtyArrLen).toBe(10);

    // Case A: markAllRenderDirty() (e.g. changing chunk (7,7)) followed by 15 (>= prevLen) markTileDirty() calls in chunk (1,1)
    placeStruct(world, 120, 120, 'town_hall');
    world.markAllRenderDirty();
    for (let i = 0; i < 15; i++) {
      placeStruct(world, 20 + i, 20, 'house');
      world.markTileDirty(20 + i, 20);
    }
    const resA = collectChunksToEnqueueOnDirty(sync, world, chunkSigs);
    expect(resA.fullScan).toBe(true);
    // Chunk (7,7) from markAllRenderDirty() AND chunk (1,1) from dirtyTileCoords[0..9] AND chunk (2,1) from dirtyTileCoords[10..14] must ALL be queued
    expect(resA.chunks).toContain(7 * CHUNKS_PER_SIDE + 7);
    expect(resA.chunks).toContain(1 * CHUNKS_PER_SIDE + 1);
    expect(resA.chunks).toContain(1 * CHUNKS_PER_SIDE + 2);
    for (const idx of resA.chunks) {
      chunkSigs[idx] = computeChunkSignature(world.tiles, idx % CHUNKS_PER_SIDE, Math.floor(idx / CHUNKS_PER_SIDE));
    }

    // Case B: Crossing the 512 cap from prevLen < 512 must catch tiles #513+
    world.markAllRenderDirty();
    const resReset = collectChunksToEnqueueOnDirty(sync, world, chunkSigs);
    for (const idx of resReset.chunks) {
      chunkSigs[idx] = computeChunkSignature(world.tiles, idx % CHUNKS_PER_SIDE, Math.floor(idx / CHUNKS_PER_SIDE));
    }
    let count = 0;
    for (let y = 0; y < 8 && count < 500; y++) {
      for (let x = 0; x < 80 && count < 500; x++) {
        placeStruct(world, x, y, 'house');
        world.markTileDirty(x, y);
        count++;
      }
    }
    expect(world.dirtyTileCoords.length).toBe(500);
    expect(world.dirtyTileCoords.length).toBeLessThan(512);
    expect(world.dirtyTileOverflow).toBe(false);
    // Sync before overflow (so prevLen < 512)
    const resPre = collectChunksToEnqueueOnDirty(sync, world, chunkSigs);
    for (const idx of resPre.chunks) {
      chunkSigs[idx] = computeChunkSignature(world.tiles, idx % CHUNKS_PER_SIDE, Math.floor(idx / CHUNKS_PER_SIDE));
    }
    expect(sync.lastDirtyArrLen).toBeLessThan(512);

    // Push past 512 and mutate tile #515 in distant chunk (6,6)
    for (let x = 0; x < 20; x++) {
      placeStruct(world, x, 30, 'house');
      world.markTileDirty(x, 30);
    }
    placeStruct(world, 100, 100, 'hospital');
    world.markTileDirty(100, 100);
    expect(world.dirtyTileOverflow).toBe(true);
    const resB = collectChunksToEnqueueOnDirty(sync, world, chunkSigs);
    expect(resB.fullScan).toBe(true);
    expect(resB.chunks).toContain(6 * CHUNKS_PER_SIDE + 6);

    // Case C: connectSiteToRoadNetwork & linkDisconnectedRoadIslands emit markTileDirty notifications
    clearMapFull(world, 'grass', 1);
    const civ = world.getChosenCiv();
    const anchor = placeStruct(world, 40, 40, 'road');
    anchor.roadStyle = 'street';
    anchor.roadConnected = true;
    const site = placeStruct(world, 44, 40, 'house');
    const vBeforeConn = world.renderDirtyVersion;
    connectSiteToRoadNetwork(world, civ, site);
    expect(world.renderDirtyVersion).toBeGreaterThan(vBeforeConn);

    const r1 = placeStruct(world, 60, 60, 'road');
    r1.roadStyle = 'street';
    r1.roadConnected = false;
    const r2 = placeStruct(world, 62, 60, 'road');
    r2.roadStyle = 'street';
    r2.roadConnected = true;
    const vBeforeLink = world.renderDirtyVersion;
    const linked = linkDisconnectedRoadIslands(world, civ.id, 4);
    expect(linked).toBeGreaterThan(0);
    expect(world.renderDirtyVersion).toBeGreaterThan(vBeforeLink);
  });

  // 20. Live-FPS Optimization Parity: Compact Serialize, TerrainMeshCache Dirty Invariance, CitySystems Cache & Sliced Builders
  it('T5-20: compact serialize round-trips losslessly, TerrainMeshCache tracks pad/water changes, getCachedCitySystems invalidates cleanly, and sliced builders match full-chunk output', () => {
    // 1) Compact serialize() vs toSnapshot() round-trip parity across all 16,384 Showcase tiles
    const showcase = cachedShowcaseWorld();
    const compactJson = showcase.serialize();
    const fullSnapJson = JSON.stringify(showcase.toSnapshot());
    expect(compactJson.length).toBeLessThan(fullSnapJson.length);
    const fromCompact = WorldState.deserialize(compactJson);
    const fromFull = WorldState.deserialize(fullSnapJson);
    expect(fromCompact.worldName).toBe(fromFull.worldName);
    expect(fromCompact.units.length).toBe(fromFull.units.length);
    expect(fromCompact.transitLines.length).toBe(fromFull.transitLines.length);
    for (let y = 0; y < MAP_SIZE; y++) {
      for (let x = 0; x < MAP_SIZE; x++) {
        expect(tileSig(fromCompact.tiles[y][x]), `tile (${x},${y})`).toBe(tileSig(fromFull.tiles[y][x]));
      }
    }

    // 2) TerrainMeshCache.rebuildIfNeeded: non-pad changes keep exact vertexH/vertexDepth, pad/water changes match fresh cache
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    const hBefore = mesh.vertexH[60 * mesh.stride + 60];
    const dBefore = mesh.vertexDepth[60 * mesh.stride + 60];
    showcase.tiles[60][60].roadStyle = 'cobble';
    showcase.markTileDirty(60, 60);
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    expect(mesh.builtVersion).toBe(showcase.renderDirtyVersion);
    expect(mesh.vertexH[60 * mesh.stride + 60]).toBe(hBefore);
    expect(mesh.vertexDepth[60 * mesh.stride + 60]).toBe(dBefore);

    // Mutate an empty grass tile into a pad on elevation 2 and verify incremental cache matches fresh TerrainMeshCache
    const padTile = showcase.tiles[25][25];
    padTile.elevation = 2;
    padTile.terrain = 'hill';
    padTile.structure = 'house';
    showcase.markTileDirty(25, 25);
    mesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    const freshMesh = new TerrainMeshCache();
    freshMesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    expect(mesh.vertexH).toEqual(freshMesh.vertexH);
    expect(mesh.vertexDepth).toEqual(freshMesh.vertexDepth);
    expect(mesh.isPad).toEqual(freshMesh.isPad);

    // 3) getCachedCitySystems validity & invalidation on dirty / tick / rush-hour transitions
    const w = createIsolatedWorld();
    const chosenId = w.chosenCivId;
    const reports = evaluateCitySystems(w);
    expect(getCachedCitySystems(w, chosenId)).toBe(reports.get(chosenId));
    w.markTileDirty(10, 10);
    expect(getCachedCitySystems(w, chosenId)).toBeUndefined();
    const reports2 = evaluateCitySystems(w);
    expect(getCachedCitySystems(w, chosenId)).toBe(reports2.get(chosenId));
    w.dayTime = 0.25; // morning_rush vs initial 0.28? still morning_rush; shift to quiet_night:
    w.dayTime = 0.92;
    expect(getCachedCitySystems(w, chosenId)).toBeUndefined();

    // 4) Sliced vegetation (8x 2-row slices) and half-row buildings (32 slices) match full-chunk builders identically
    const cx = 3;
    const cy = 3;
    const x0 = cx * CHUNK;
    const y0 = cy * CHUNK;
    const fullBatches = makeBatches();
    const fullCtx: ChunkBuildContext = {
      state: fromCompact,
      tiles: fromCompact.tiles,
      mesh: freshMesh,
      x0,
      y0,
      x1: x0 + CHUNK,
      y1: y0 + CHUNK,
      season: 'Summer',
      batches: fullBatches,
    };
    buildVegetationChunk(fullCtx);
    buildBuildingsChunk(fullCtx);

    const slicedBatches = makeBatches();
    for (let s = 0; s < 8; s++) {
      buildVegetationChunk({
        ...fullCtx,
        y0: y0 + s * 2,
        y1: y0 + s * 2 + 2,
        batches: slicedBatches,
      });
    }
    const midX = x0 + CHUNK / 2;
    for (let s = 0; s < CHUNK * 2; s++) {
      const row = s >> 1;
      const half = s & 1;
      buildBuildingsChunk({
        ...fullCtx,
        x0: half === 0 ? x0 : midX,
        x1: half === 0 ? midX : x0 + CHUNK,
        y0: y0 + row,
        y1: y0 + row + 1,
        batches: slicedBatches,
      });
    }
    expect(slicedBatches.solid.pos).toEqual(fullBatches.solid.pos);
    expect(slicedBatches.emissive.pos).toEqual(fullBatches.emissive.pos);
    expect(slicedBatches.glass.pos).toEqual(fullBatches.glass.pos);
    expect(slicedBatches.metal.pos).toEqual(fullBatches.metal.pos);
  });

  // 21. Startup Modal Popup Suppression (Showcase Milestone Dilemmas + Non-Blocking Auto-Popup)
  it('T5-21: createShowcaseMetropolis stepped across 5 ticks emits zero activeDilemma / pendingDilemmas startup popups', async () => {
    const showcase = cachedShowcaseWorld();
    expect(showcase.resolvedDilemmaIds).toContain('worlds_fair');
    expect(showcase.resolvedDilemmaIds).toContain('grand_festival');
    expect(showcase.resolvedDilemmaIds).toContain('merchant_armada');
    expect(showcase.activeDilemma).toBeNull();
    expect(showcase.pendingDilemmas.length).toBe(0);

    for (let i = 0; i < 5; i++) {
      showcase.stepWorldTick();
      expect(showcase.activeDilemma, `tick ${i + 1} activeDilemma`).toBeNull();
      expect(showcase.pendingDilemmas.length, `tick ${i + 1} pendingDilemmas`).toBe(0);
    }

    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = new URL('../../', import.meta.url).pathname;
    const mainSrc = fsMod.readFileSync(`${repoRoot}src/main.ts`, 'utf8');
    const saveStorageSrc = fsMod.readFileSync(`${repoRoot}src/app/saveStorage.ts`, 'utf8');
    expect(mainSrc).toContain("from './app/saveStorage.ts'");
    expect(saveStorageSrc).toContain('isometropolis_autosave_v9');
  });

  // 22. HUD Paused / Between-Tick Mutation Freshness (metricsKey + force = true)
  it('T5-22: HudView.updateMetrics immediately updates DOM for doctrine, relics, invasions, chronicle, taxRate, and activeDilemma when totalTicks and renderDirtyVersion are unchanged', () => {
    class MockHudEl {
      public id: string;
      public textContent = '';
      public innerHTML = '';
      public className = '';
      public hidden = false;
      public disabled = false;
      public checked = false;
      public value: string | number = '';
      public title = '';
      public childElementCount = 0;
      public dataset: Record<string, string> = {};
      public attrs = new Map<string, string>();
      public classSet = new Set<string>();
      public style = {
        width: '',
        background: '',
        borderColor: '',
        setProperty: () => {},
      };
      public classList = {
        contains: (c: string) => this.classSet.has(c),
        toggle: (c: string, force?: boolean) => {
          const next = force ?? !this.classSet.has(c);
          if (next) this.classSet.add(c);
          else this.classSet.delete(c);
        },
      };
      public childQueryHandler: ((sel: string) => MockHudEl[]) | null = null;
      constructor(id: string) {
        this.id = id;
      }
      public setAttribute(k: string, v: string): void {
        this.attrs.set(k, v);
      }
      public getAttribute(k: string): string | null {
        return this.attrs.get(k) ?? null;
      }
      public hasAttribute(k: string): boolean {
        return this.attrs.has(k);
      }
      public removeAttribute(k: string): void {
        this.attrs.delete(k);
      }
      public querySelectorAll(sel: string): MockHudEl[] {
        return this.childQueryHandler ? this.childQueryHandler(sel) : [];
      }
    }

    const elements = new Map<string, MockHudEl>();
    const getEl = (id: string): MockHudEl => {
      let el = elements.get(id);
      if (!el) {
        el = new MockHudEl(id);
        elements.set(id, el);
      }
      return el;
    };

    const doctrineBtns = (['growth', 'harmony', 'conquest'] as const).map((d) => {
      const b = new MockHudEl(`doc-${d}`);
      b.dataset.doctrine = d;
      return b;
    });
    const relicBtns = WAR_RELIC_ORDER.map((rid) => {
      const b = new MockHudEl(`relic-${rid}`);
      b.dataset.relicId = rid;
      return b;
    });
    const relicsToolbar = getEl('mil-relics-toolbar');
    relicsToolbar.childElementCount = WAR_RELIC_ORDER.length;
    relicsToolbar.childQueryHandler = (sel) => (sel.includes('data-relic-id') ? relicBtns : []);

    const prevDoc = (globalThis as { document?: unknown }).document;
    (globalThis as { document: unknown }).document = {
      getElementById: (id: string) => getEl(id),
      querySelectorAll: (sel: string) => (sel.includes('data-doctrine') ? doctrineBtns : []),
      querySelector: () => null,
    };

    try {
      const world = createIsolatedWorld('living_pantheon', 2026);
      const hud = new HudView();
      hud.updateMetrics(world);

      const ticks0 = world.totalTicks;
      const dirty0 = world.renderDirtyVersion;

      // 1) Doctrine mutation without advancing ticks or renderDirtyVersion
      world.setCivDoctrine(world.chosenCivId, 'conquest');
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(doctrineBtns.find((b) => b.dataset.doctrine === 'conquest')?.getAttribute('aria-pressed')).toBe('true');
      expect(doctrineBtns.find((b) => b.dataset.doctrine === 'growth')?.getAttribute('aria-pressed')).toBe('false');

      // 2) Relic unlock + toggle without advancing ticks or renderDirtyVersion
      const firstRelic = world.relics[0];
      firstRelic.unlocked = true;
      const toggleRes = world.toggleWarRelic(firstRelic.id);
      expect(toggleRes.ok).toBe(true);
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(getEl('mil-relics-count').textContent).toBe('1/3');
      expect(relicBtns.find((b) => b.dataset.relicId === firstRelic.id)?.getAttribute('aria-pressed')).toBe('true');

      // 3) Invasion mutation without advancing ticks or renderDirtyVersion
      world.invasions.push({
        id: 9001,
        kind: 'raider_fleet',
        title: 'Crimson Corsair Raid',
        targetCivId: world.chosenCivId,
        direction: 'East',
        spawnX: 20,
        spawnY: 20,
        leaderUnitId: null,
        unitIds: [101, 102],
        active: true,
        startedYear: world.year,
      });
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(getEl('invasion-alert-bar').hidden).toBe(false);
      expect(getEl('invasion-alert-text').textContent).toContain('Crimson Corsair Raid');

      // 4) Chronicle mutation without advancing ticks or renderDirtyVersion
      world.addChronicle('Paused decree logged immediately', 'good');
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(getEl('chronicle-history-list').innerHTML).toContain('Paused decree logged immediately');
      expect(Number(getEl('chronicle-count').textContent)).toBe(world.chronicle.length);

      // 5) Tax rate mutation without advancing ticks or renderDirtyVersion
      world.getChosenCiv().taxRate = 14;
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(getEl('city-census-panel').innerHTML).toContain('14%');

      // 6) Active dilemma mutation without advancing ticks or renderDirtyVersion
      world.activeDilemma = {
        id: 'worlds_fair',
        kind: 'worlds_fair',
        title: "World's Fair",
        description: 'Host exposition',
        choices: [{ id: 'trade_expo', label: 'Expo', summary: '+60 Gold' }],
      };
      expect(world.totalTicks).toBe(ticks0);
      expect(world.renderDirtyVersion).toBe(dirty0);
      hud.updateMetrics(world);
      expect(getEl('oracle-badge').hidden).toBe(false);
      expect(Number(getEl('oracle-badge').textContent)).toBeGreaterThanOrEqual(1);

      // 7) force = true bypasses metricsKey even for non-keyed fields (e.g. civ health)
      world.getChosenCiv().health = 42;
      hud.updateMetrics(world, true);
      expect(getEl('empire-telemetry-row').innerHTML).toContain('42%');
    } finally {
      if (prevDoc === undefined) delete (globalThis as { document?: unknown }).document;
      else (globalThis as { document: unknown }).document = prevDoc;
    }
  });

  // 23. 3D Connected-Component & Tight eps=0.004 Vertical-Support Check on SC3K_VARIANTS, MODULAR_BUILDERS (all themes incl. brick_art_deco L3) & buildInsula
  it('T5-23: SC3K_VARIANTS, buildInsula, and MODULAR_BUILDERS (all themes incl. brick_art_deco L3) benches & rooftop props have zero floating components (eps=0.004 support)', () => {
    const findFloatingComponents = (batches: GeoBatch[], eps = 0.015, groundMaxY = 0.045, supportEps = 0.004, supportGroundMaxY = 0.025): Array<{ tris: number; minY: number; maxY: number }> => {
      interface TriBox {
        minX: number; maxX: number;
        minY: number; maxY: number;
        minZ: number; maxZ: number;
      }
      const tris: TriBox[] = [];
      for (const b of batches) {
        const p = b.pos;
        for (let i = 0; i < p.length; i += 9) {
          tris.push({
            minX: Math.min(p[i], p[i + 3], p[i + 6]),
            maxX: Math.max(p[i], p[i + 3], p[i + 6]),
            minY: Math.min(p[i + 1], p[i + 4], p[i + 7]),
            maxY: Math.max(p[i + 1], p[i + 4], p[i + 7]),
            minZ: Math.min(p[i + 2], p[i + 5], p[i + 8]),
            maxZ: Math.max(p[i + 2], p[i + 5], p[i + 8]),
          });
        }
      }
      const n = tris.length;
      if (n === 0) return [];
      const cluster = (ce: number): Map<number, { tris: number; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; indices: number[] }> => {
        const parent = new Int32Array(n);
        for (let i = 0; i < n; i++) parent[i] = i;
        const find = (x: number): number => {
          while (parent[x] !== x) {
            parent[x] = parent[parent[x]];
            x = parent[x];
          }
          return x;
        };
        const unite = (a: number, b: number): void => {
          const ra = find(a), rb = find(b);
          if (ra !== rb) parent[rb] = ra;
        };
        const cell = 0.2;
        const buckets = new Map<string, number[]>();
        for (let i = 0; i < n; i++) {
          const t = tris[i];
          const gx0 = Math.floor((t.minX - ce) / cell);
          const gx1 = Math.floor((t.maxX + ce) / cell);
          const gz0 = Math.floor((t.minZ - ce) / cell);
          const gz1 = Math.floor((t.maxZ + ce) / cell);
          for (let gx = gx0; gx <= gx1; gx++) {
            for (let gz = gz0; gz <= gz1; gz++) {
              const k = `${gx}:${gz}`;
              let list = buckets.get(k);
              if (!list) {
                list = [];
                buckets.set(k, list);
              }
              for (const j of list) {
                const o = tris[j];
                if (
                  t.maxX + ce >= o.minX && o.maxX + ce >= t.minX &&
                  t.maxY + ce >= o.minY && o.maxY + ce >= t.minY &&
                  t.maxZ + ce >= o.minZ && o.maxZ + ce >= t.minZ
                ) {
                  unite(i, j);
                }
              }
              list.push(i);
            }
          }
        }
        const compStats = new Map<number, { tris: number; minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number; indices: number[] }>();
        for (let i = 0; i < n; i++) {
          const r = find(i);
          const t = tris[i];
          const st = compStats.get(r);
          if (!st) compStats.set(r, { tris: 1, minX: t.minX, maxX: t.maxX, minY: t.minY, maxY: t.maxY, minZ: t.minZ, maxZ: t.maxZ, indices: [i] });
          else {
            st.tris++;
            st.indices.push(i);
            if (t.minX < st.minX) st.minX = t.minX;
            if (t.maxX > st.maxX) st.maxX = t.maxX;
            if (t.minY < st.minY) st.minY = t.minY;
            if (t.maxY > st.maxY) st.maxY = t.maxY;
            if (t.minZ < st.minZ) st.minZ = t.minZ;
            if (t.maxZ > st.maxZ) st.maxZ = t.maxZ;
          }
        }
        return compStats;
      };

      const floating: Array<{ tris: number; minY: number; maxY: number }> = [];
      for (const st of cluster(eps).values()) {
        if (st.minY > groundMaxY) floating.push({ tris: st.tris, minY: st.minY, maxY: st.maxY });
      }
      // Tight vertical-support pass at supportEps = 0.004, supportGroundMaxY = 0.025 (catches 0.010 bench gaps even on open-bottom boxes)
      const tightComps = cluster(supportEps);
      const compOf = new Int32Array(n);
      for (const [root, st] of tightComps) for (const idx of st.indices) compOf[idx] = root;
      for (const [root, st] of tightComps) {
        if (st.minY <= supportGroundMaxY) continue;
        // Flat vertical facade attachments (panes/sills/signs/parapet quads) sit up to 0.016 in front of a wall
        const isVerticalQuad = st.maxX - st.minX < 1e-3 || st.maxZ - st.minZ < 1e-3;
        const floorXzTol = isVerticalQuad ? 0.017 : supportEps;
        let supported = false;
        for (let j = 0; j < n; j++) {
          if (compOf[j] === root) continue;
          const o = tris[j];
          const onFloorBelow =
            o.maxY >= st.minY - supportEps &&
            o.minY <= st.minY + supportEps &&
            st.maxX + floorXzTol >= o.minX && o.maxX + floorXzTol >= st.minX &&
            st.maxZ + floorXzTol >= o.minZ && o.maxZ + floorXzTol >= st.minZ;
          const onVerticalWall =
            o.minY <= st.minY + supportEps &&
            o.maxY >= st.maxY - supportEps &&
            st.maxX + 0.008 >= o.minX && o.maxX + 0.008 >= st.minX &&
            st.maxZ + 0.008 >= o.minZ && o.maxZ + 0.008 >= st.minZ;
          if (onFloorBelow || onVerticalWall) {
            supported = true;
            break;
          }
        }
        if (!supported) floating.push({ tris: st.tris, minY: st.minY, maxY: st.maxY });
      }
      return floating;
    };

    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 12; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 12; x++) {
          row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
        }
        g.push(row);
      }
      for (let x = 0; x < 12; x++) g[7][x].structure = 'road';
      if (corner) for (let y = 0; y < 12; y++) g[y][7].structure = 'road';
      return g;
    };
    const none = [false, false, false, false];
    const mkLot = (st: StructureType, tiles: Tile[][], tx: number, ty: number, w: number, h: number, style: Style, era: number, level: number, seed: number, theme: DistrictArchTheme = 'auto_era') => {
      const rot = frontRot(tiles, tx, ty, w, h);
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
      const lot: Lot = {
        t: tiles[ty][tx], st, tx, ty, w, h, y0: 0, f,
        hu: f.odd ? h / 2 : w / 2, hv: f.odd ? w / 2 : h / 2,
        style, theme, level, density: level, era,
        r: (salt) => hash01(tx + seed * 17, ty + seed * 31, salt),
        tiles, state: undefined as never, waterSides: localSides(none, rot), waterWorld: none,
        railSides: localSides(none, rot), railWorld: none,
        lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      };
      return { lot, b };
    };

    const fails: string[] = [];
    for (const entry of SC3K_VARIANTS) {
      for (const era of entry.eras) {
        for (const [w, h, corner] of [[1, 1, false], [1, 1, true], [2, 2, true]] as [number, number, boolean][]) {
          const tiles = mkGrid(corner);
          for (let seed = 0; seed < 4; seed++) {
            const style: Style = era >= 5 ? 'glass' : era === 4 ? 'brick' : 'classical';
            const { lot, b } = mkLot(entry.st, tiles, 5, 7 - h, w, h, style, era, 1 + (seed % 3), seed);
            entry.fn(lot);
            const floating = findFloatingComponents([b.s, b.e, b.g, b.m]);
            if (floating.length > 0) fails.push(`${entry.name} era=${era} ${w}x${h} corner=${corner} seed=${seed}: ${JSON.stringify(floating)}`);
          }
        }
      }
    }

    // Also verify buildInsula and MODULAR_BUILDERS benches & rooftop props across all 5 themes
    for (let seed = 0; seed < 6; seed++) {
      const tiles = mkGrid(seed % 2 === 1);
      const { lot, b } = mkLot('townhouse', tiles, 5, 6, 1, 1, 'classical', 2, 2, seed);
      buildInsula(lot);
      const floating = findFloatingComponents([b.s, b.e, b.g, b.m]);
      if (floating.length > 0) fails.push(`buildInsula seed=${seed}: ${JSON.stringify(floating)}`);
    }
    const allThemes: Array<[DistrictArchTheme, Style, number]> = [
      ['auto_era', 'brick', 4],
      ['brick_art_deco', 'brick', 4],
      ['classical_mediterranean', 'classical', 3],
      ['glass_metropolis', 'glass', 5],
      ['living_pantheon', 'pantheon', 4],
    ];
    for (const st of ['apartment', 'office_tower', 'tavern', 'emporium'] as const) {
      for (const [theme, style, era] of allThemes) {
        for (const [w, h] of [[1, 1], [2, 2]] as [number, number][]) {
          for (let seed = 0; seed < 4; seed++) {
            const tiles = mkGrid(seed % 2 === 1);
            const { lot, b } = mkLot(st, tiles, 5, 7 - h, w, h, style, era, 3, seed, theme);
            MODULAR_BUILDERS[st](lot);
            const floating = findFloatingComponents([b.s, b.e, b.g, b.m]);
            if (floating.length > 0) fails.push(`MODULAR_BUILDERS.${st} ${theme} ${w}x${h} seed=${seed}: ${JSON.stringify(floating)}`);
          }
        }
      }
    }

    // Explicit regression check for brick_art_deco level-3 pinned apartment & office_tower coordinates (benches + rooftop props)
    const mkDecoGrid = (): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 32; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 32; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 3, multiTileOrigin: null } as unknown as Tile);
        g.push(row);
      }
      for (let x = 0; x < 32; x++) {
        g[21][x].structure = 'road';
        g[23][x].structure = 'road';
      }
      return g;
    };
    const decoTiles = mkDecoGrid();
    const decoCases: Array<['office_tower' | 'apartment', number, number, number, number]> = [
      ['office_tower', 18, 18, 1, 1],
      ['office_tower', 18, 19, 1, 1],
      ['office_tower', 18, 20, 1, 1],
      ['office_tower', 18, 22, 1, 1],
      ['apartment', 18, 22, 2, 2],
      ['apartment', 20, 18, 1, 1],
      ['apartment', 20, 22, 1, 1],
      ['apartment', 20, 22, 2, 2],
    ];
    for (const [st, tx, ty, w, h] of decoCases) {
      const rot = frontRot(decoTiles, tx, ty, w, h);
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
      MODULAR_BUILDERS[st]({
        t: decoTiles[ty][tx], st, tx, ty, w, h, y0: 0, f,
        hu: f.odd ? h / 2 : w / 2, hv: f.odd ? w / 2 : h / 2,
        style: 'brick', theme: 'brick_art_deco', level: 3, density: 3, era: 4,
        r: (salt) => hash01(tx, ty, salt),
        tiles: decoTiles, state: undefined as never,
        waterSides: localSides(none, rot), waterWorld: none,
        railSides: localSides(none, rot), railWorld: none,
        lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      });
      const floating = findFloatingComponents([b.s, b.e, b.g, b.m]);
      if (floating.length > 0) fails.push(`brick_art_deco L3 ${st} (${tx},${ty}) ${w}x${h}: ${JSON.stringify(floating)}`);
    }
    expect(fails).toEqual([]);

    // Direct bench() & groundPlaza() grounding check (0 floating gap at y, both on ground and on an elevated roof deck)
    {
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, 0.5, 0.5, 0, 0);
      f.rbox(b.s, -0.3, -0.3, 0.3, 0.3, 0, 0.2, rgb('#888888'));
      const deckY = groundPlaza(f, -0.25, -0.25, 0.25, 0.25, 0.2, { benches: true, planters: true, lamps: true, lit: true });
      const benchStart = b.s.pos.length;
      bench(f, 0, 0.15, true, deckY);
      expect(findFloatingComponents([b.s, b.e, b.g, b.m])).toEqual([]);
      let benchMinY = Infinity;
      for (let i = benchStart; i < b.s.pos.length; i += 3) benchMinY = Math.min(benchMinY, b.s.pos[i + 1]);
      expect(benchMinY).toBeCloseTo(deckY, 6);
    }
  }, 90_000);

  // 24. Sloped-terrain (elev=1 -> elev=2) pedestrian_street & road emitLampPool grounding + interior canal skip
  it('T5-24: sloped terrain (elev=1 -> elev=2) lamp pools conform within 0.025 of surfaceRoadYAt and interior canal (mask=15) emits no instanced pool', () => {
    const world = createIsolatedWorld('living_pantheon', 2026);
    const mesh = new TerrainMeshCache();

    const checkSlopeStrip = (kind: 'pedestrian_street' | RoadStyle): void => {
      clearMapFull(world, 'grass', 1);
      for (let y = 18; y <= 24; y++) {
        for (let x = 21; x <= 25; x++) {
          world.tiles[y][x].elevation = 2;
        }
      }
      for (let x = 18; x <= 24; x++) {
        const t = world.tiles[20][x];
        t.structure = kind === 'pedestrian_street' ? 'pedestrian_street' : 'road';
        t.roadStyle = kind === 'pedestrian_street' ? undefined : kind;
        t.level = 2;
        t.roadDir = 2;
        t.powered = true;
      }
      world.markAllRenderDirty();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const ctx = makeCtx(world, mesh, 1, 1);
      let poolVertsChecked = 0;
      for (let tx = 19; tx <= 22; tx++) {
        const t = world.tiles[20][tx];
        if (kind === 'pedestrian_street') emitPedestrianStreetTile(ctx, tx, 20, t);
        else emitSurfaceRoadTile(ctx, tx, 20, t);
      }

      const eb = ctx.batches.emissive;
      for (let v = 0; v < eb.emis.length; v++) {
        const e = eb.emis[v];
        if (e >= 2.02 && e <= 2.06) {
          poolVertsChecked++;
          const vx = eb.pos[v * 3];
          const vy = eb.pos[v * 3 + 1];
          const vz = eb.pos[v * 3 + 2];
          const roadY = surfaceRoadYAt(mesh, world.tiles, vx, vz);
          expect(vy, `${kind} lamp pool minY >= roadY + 0.001 at (${vx.toFixed(2)},${vz.toFixed(2)})`).toBeGreaterThanOrEqual(roadY + 0.001 - 1e-5);
          expect(Math.abs(vy - roadY), `${kind} lamp pool |y - surfaceRoadYAt| <= 0.025 at (${vx.toFixed(2)},${vz.toFixed(2)})`).toBeLessThanOrEqual(0.025);
        }
      }
      expect(poolVertsChecked, `${kind} emitted sloped lamp pool vertices`).toBeGreaterThan(0);
    };

    for (const kind of ['pedestrian_street', 'cobble', 'street', 'one_way', 'tree_avenue', 'bus_tram', 'avenue_4lane', 'highway'] as const) {
      checkSlopeStrip(kind);
    }

    // Interior canal basin (3x3 at 20..22, center 21,21 has canalMask===15) must emit 0 instanced lamp pools on (21,21)
    clearMapFull(world, 'grass', 1);
    for (let y = 20; y <= 22; y++) {
      for (let x = 20; x <= 22; x++) {
        world.tiles[y][x].structure = 'canal';
      }
    }
    world.markAllRenderDirty();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const { pools } = collectLampPoolPlacements(world.tiles, mesh);
    const centerPools = pools.filter((p) => p.x >= 21 && p.x < 22 && p.z >= 21 && p.z < 22);
    expect(centerPools, 'interior canalMask===15 tile (21,21) emits zero instanced lamp pools').toEqual([]);
  });

  // 25. Multi-theme / multi-era COPLANAR_STRICT = 2e-5 sweep across all 12 M1/M2 modified builders
  it('T5-25: COPLANAR_STRICT = 2e-5 across all 12 M1/M2 modified MODULAR_BUILDERS & INDUSTRIAL_BUILDERS across themes, eras, corners & rotations', async () => {
    const COPLANAR_STRICT = 2e-5;
    const TARGET_TYPES: StructureType[] = [
      'house', 'townhouse', 'apartment',
      'market', 'tavern', 'bank', 'emporium', 'office_tower', 'stock_exchange',
      'workshop', 'warehouse', 'factory',
    ];
    const themes: DistrictArchTheme[] = [
      'auto_era',
      'brick_art_deco',
      'classical_mediterranean',
      'glass_metropolis',
      'living_pantheon',
      'nyc_brownstone',
      'parisian_haussmann',
      'tokyo_modern',
      'nordic_timber',
      'london_victorian',
      'venetian_waterfront',
      'neo_seoul_cyberpunk',
      'hong_kong_kowloon',
      'chicago_prairie',
      'gulf_arabesque',
      'latin_colonial',
      'dutch_canal',
      'ottoman_bosphorus',
    ];
    const themeStyle: Record<DistrictArchTheme, (era: number) => Style> = {
      auto_era: (era) => (era <= 2 ? 'medieval' : era === 3 ? 'classical' : era === 4 ? 'brick' : 'glass'),
      brick_art_deco: () => 'brick',
      classical_mediterranean: () => 'classical',
      glass_metropolis: () => 'glass',
      living_pantheon: () => 'pantheon',
      nyc_brownstone: () => 'brick',
      parisian_haussmann: () => 'classical',
      tokyo_modern: () => 'glass',
      nordic_timber: () => 'medieval',
      london_victorian: () => 'brick',
      venetian_waterfront: () => 'classical',
      neo_seoul_cyberpunk: () => 'glass',
      hong_kong_kowloon: () => 'glass',
      chicago_prairie: () => 'brick',
      gulf_arabesque: () => 'glass',
      latin_colonial: () => 'classical',
      dutch_canal: () => 'brick',
      ottoman_bosphorus: () => 'classical',
    };
    const mkGrid = (corner: boolean): Tile[][] => {
      const g: Tile[][] = [];
      for (let y = 0; y < 12; y++) {
        const row: Tile[] = [];
        for (let x = 0; x < 12; x++) row.push({ x, y, structure: 'none', zone: 'none', level: 2, multiTileOrigin: null } as unknown as Tile);
        g.push(row);
      }
      for (let x = 0; x < 12; x++) g[7][x].structure = 'road';
      if (corner) for (let y = 0; y < 12; y++) g[y][7].structure = 'road';
      return g;
    };
    const none = [false, false, false, false];
    const failures: string[] = [];

    const allBuilders: Record<string, (lot: Lot) => void> = {
      ...(MODULAR_BUILDERS as Record<string, (lot: Lot) => void>),
      ...(INDUSTRIAL_BUILDERS as Record<string, (lot: Lot) => void>),
    };

    const findStrict = (batches: GeoBatch[]): number => {
      interface Tri { nx: number; ny: number; nz: number; d: number; v: number[]; r: number; g: number; bl: number; bb: number[] }
      const buckets = new Map<string, Tri[]>();
      for (const bat of batches) {
        for (let i = 0; i < bat.pos.length; i += 9) {
          if (isSmokeEmis(bat.emis[i / 3])) continue; // animated smoke puffs never z-fight
          const v = Array.from(bat.pos.subarray(i, i + 9)), nx = bat.nor[i], ny = bat.nor[i + 1], nz = bat.nor[i + 2];
          const d = nx * v[0] + ny * v[1] + nz * v[2];
          const key = `${Math.round(nx * 20)}:${Math.round(ny * 20)}:${Math.round(nz * 20)}:${Math.round(d * 200)}`;
          (buckets.get(key) ?? buckets.set(key, []).get(key)!).push({
            nx, ny, nz, d, v, r: bat.col[i], g: bat.col[i + 1], bl: bat.col[i + 2],
            bb: [
              Math.min(v[0], v[3], v[6]), Math.max(v[0], v[3], v[6]),
              Math.min(v[1], v[4], v[7]), Math.max(v[1], v[4], v[7]),
              Math.min(v[2], v[5], v[8]), Math.max(v[2], v[5], v[8]),
            ],
          });
        }
      }
      let hits = 0;
      for (const list of buckets.values()) {
        for (let i = 0; i < list.length; i++) {
          const a = list[i];
          const refX = Math.abs(a.nx) < 0.8 ? 1 : 0, refY = Math.abs(a.nx) < 0.8 ? 0 : 1;
          let ux = refY * a.nz, uy = -refX * a.nz, uz = refX * a.ny - refY * a.nx;
          const ul = Math.hypot(ux, uy, uz) || 1; ux /= ul; uy /= ul; uz /= ul;
          const vx = a.ny * uz - a.nz * uy, vy = a.nz * ux - a.nx * uz, vz = a.nx * uy - a.ny * ux;
          const pr = (v: number[], k: number): P2 => [v[k] * ux + v[k + 1] * uy + v[k + 2] * uz, v[k] * vx + v[k + 1] * vy + v[k + 2] * vz];
          const pa = [pr(a.v, 0), pr(a.v, 3), pr(a.v, 6)];
          for (let j = i + 1; j < list.length; j++) {
            const q = list[j];
            if (a.bb[1] < q.bb[0] - 1e-4 || q.bb[1] < a.bb[0] - 1e-4 || a.bb[3] < q.bb[2] - 1e-4 || q.bb[3] < a.bb[2] - 1e-4 || a.bb[5] < q.bb[4] - 1e-4 || q.bb[5] < a.bb[4] - 1e-4) continue;
            if (a.nx * q.nx + a.ny * q.ny + a.nz * q.nz <= 0.999 || Math.abs(a.d - q.d) >= 1e-3) continue;
            if (Math.hypot(a.r - q.r, a.g - q.g, a.bl - q.bl) <= 0.05) continue;
            if (triOverlapArea2D(pa, [pr(q.v, 0), pr(q.v, 3), pr(q.v, 6)]) > COPLANAR_STRICT) hits++;
          }
        }
      }
      return hits;
    };

    const levelFor = (st: StructureType, era: number): number => (st === 'stock_exchange' ? 3 : era === 1 ? 1 : 2);
    const buildBatches = (st: StructureType, theme: DistrictArchTheme, era: number, w: number, h: number, corner: boolean, rot: number): GeoBatch[] => {
      const tiles = mkGrid(corner);
      const tx = 5, ty = 7 - h;
      const level = levelFor(st, era);
      const b = { s: new GeoBatch(), e: new GeoBatch(), g: new GeoBatch(), m: new GeoBatch() };
      const f = new Frame(b, tx + w / 2, ty + h / 2, 0, rot);
      allBuilders[st]({
        t: tiles[ty][tx], st, tx, ty, w, h, y0: 0, f,
        hu: f.odd ? h / 2 : w / 2, hv: f.odd ? w / 2 : h / 2,
        style: themeStyle[theme](era), theme, level, density: level, era,
        r: (salt: number) => hash01(tx + rot * 13, ty + era * 29, salt),
        tiles, state: undefined as never, waterSides: localSides(none, rot), waterWorld: none,
        railSides: localSides(none, rot), railWorld: none,
        lit: 0.75, abandoned: false, damaged: false, scorched: false, civCol: rgb('#3b82f6'), season: 'Summer', district: 'mixed',
      });
      return [b.s, b.e, b.g, b.m];
    };

    // These builders read `lot.theme` in exactly one place: modular.ts keeps the pinned brick_art_deco look at
    // level 3. Everywhere else a theme acts only through the `style` it resolves to, so 18 themes collapse to
    // the few distinct (style, pinned) looks per era and building each of those once covers the same geometry.
    // The premise check below proves that, so a builder that starts reading the theme elsewhere fails it
    // instead of hiding behind this dedupe.
    const isPinnedDeco = (theme: DistrictArchTheme, st: StructureType, era: number): boolean => theme === 'brick_art_deco' && levelFor(st, era) === 3;
    const shapes: [number, number, boolean][] = [[1, 1, false], [1, 1, true], [2, 2, true]];

    for (const st of TARGET_TYPES) {
      expect(allBuilders[st], `builder exists for ${st}`).toBeTypeOf('function');
      const built = new Set<string>();
      for (const theme of themes) {
        for (const era of [1, 3, 5]) {
          const look = `${themeStyle[theme](era)}|pinned=${isPinnedDeco(theme, st, era)}|era=${era}`;
          for (const [w, h, corner] of shapes) {
            const key = `${look}|${w}x${h}|${corner}`;
            if (built.has(key)) continue;
            built.add(key);
            for (const rot of [0, 1, 2, 3]) {
              const hits = findStrict(buildBatches(st, theme, era, w, h, corner, rot));
              if (hits > 0) failures.push(`${st} ${theme} (${look}) ${w}x${h} corner=${corner} rot=${rot}: strict=${hits}`);
            }
          }
        }
      }
    }
    expect(failures, 'COPLANAR_STRICT = 2e-5 across all 12 M1/M2 builders and all 4 rotations').toEqual([]);

    // Premise of the dedupe above: two themes that resolve to the same style (and are not the pinned
    // brick_art_deco level-3 case) build bit-identical geometry.
    const fingerprint = (bats: GeoBatch[]): string => {
      let hash = 2166136261;
      for (const bat of bats) {
        for (const arr of [bat.pos, bat.nor, bat.col]) {
          const bits = new Uint32Array(arr.buffer, arr.byteOffset, arr.length * 2);
          for (let i = 0; i < bits.length; i++) hash = Math.imul(hash ^ bits[i], 16777619);
          hash = Math.imul(hash ^ arr.length, 16777619);
        }
      }
      return String(hash >>> 0);
    };
    const sameStylePairs: [DistrictArchTheme, DistrictArchTheme][] = [
      ['nyc_brownstone', 'london_victorian'],
      ['nyc_brownstone', 'dutch_canal'],
      ['tokyo_modern', 'hong_kong_kowloon'],
      ['classical_mediterranean', 'ottoman_bosphorus'],
      ['nordic_timber', 'auto_era'], // medieval at era 1
    ];
    const notIdentical: string[] = [];
    for (const st of TARGET_TYPES) {
      for (const [a, b] of sameStylePairs) {
        for (const era of [1, 5]) {
          if (themeStyle[a](era) !== themeStyle[b](era)) continue;
          for (const [w, h, corner] of [shapes[0], shapes[2]]) {
            if (fingerprint(buildBatches(st, a, era, w, h, corner, 1)) !== fingerprint(buildBatches(st, b, era, w, h, corner, 1))) {
              notIdentical.push(`${st} era=${era} ${w}x${h}: ${a} vs ${b}`);
            }
          }
        }
      }
      // brick_art_deco is the same look as its style siblings except where it is pinned (level 3).
      for (const era of [1, 3, 5]) {
        if (isPinnedDeco('brick_art_deco', st, era)) continue;
        if (fingerprint(buildBatches(st, 'brick_art_deco', era, 1, 1, false, 1)) !== fingerprint(buildBatches(st, 'nyc_brownstone', era, 1, 1, false, 1))) {
          notIdentical.push(`${st} era=${era} 1x1: brick_art_deco vs nyc_brownstone`);
        }
      }
    }
    expect(notIdentical, 'themes with the same style must build identical geometry, or T5-25 cannot skip them').toEqual([]);
  }, 60_000);
});
