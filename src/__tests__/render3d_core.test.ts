import * as THREE from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  clampZoom,
  MAX_ZOOM,
  MIN_ZOOM,
  screenToTileElevated,
  tileToScreenElevated,
} from '../render/isoMath.ts';
import { renderWorld } from '../render/sprites.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import {
  BRIDGE_DECK_Y,
  CHUNK,
  ELEV_UNIT,
  groundHeightAt,
  HIGHWAY_DECK_H,
  PX_PER_UNIT,
  ROAD_LIFT,
  tileCornerHeights,
} from '../render3d/coords3d.ts';
import { GeoBatch, rgb, smoothPolyline, type V3 } from '../render3d/geoKit.ts';
import {
  cameraLookTarget,
  syncIsoCamera,
  towardCameraDir,
  viewGridToWorld,
  worldToViewGrid,
} from '../render3d/isoCamera.ts';
import * as rendererMod from '../render3d/renderer3d.ts';
import { Renderer3D } from '../render3d/renderer3d.ts';
import * as roads3dMod from '../render3d/roads3d.ts';
import { buildRoadsChunk } from '../render3d/roads3d.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { STRUCTURE_DEFS } from '../sim/constants.ts';
import { WorldState } from '../sim/engine.ts';
import { SHOWCASE_OFFSET, createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import {
  MAP_SIZE,
  TILE_H,
  type CameraRotation,
  type CameraState,
  type MapPreset,
  type StructureType,
  type WorldSnapshot,
} from '../types.ts';
import { centerCameraOnTile } from '../render/isoMath.ts';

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

function clearFlatGrass(world: WorldState, elev: 0 | 1 | 2 | 3 | 4 = 1): void {
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = world.tiles[y][x];
      t.elevation = elev;
      t.terrain = elev === 0 ? 'water' : 'grass';
      t.moisture = elev === 0 ? 100 : 20;
      t.ownerCivId = 1;
      t.zone = 'none';
      t.zoneDensity = 1;
      t.structure = 'none';
      t.structureEra = 3;
      t.level = 1;
      t.hp = 0;
      t.maxHp = 0;
      t.buildProgress = 100;
      t.districtId = null;
      t.roadStyle = undefined;
      t.roadDir = undefined;
      t.diagEdges = undefined;
      t.bridgeKind = undefined;
      t.bridgeGroupId = undefined;
      t.elevatedDeck = undefined;
      t.tunnelTube = undefined;
      t.isTunnel = false;
      t.hasBusStop = false;
      t.hasSubwayStation = false;
      t.hasRailCrossing = false;
      t.hasOverpass = false;
      t.drawbridgeOpen = false;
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

function makeChunkContext(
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

function setStruct(world: WorldState, x: number, y: number, st: StructureType): void {
  const t = world.tiles[y][x];
  t.structure = st;
  t.ownerCivId = 1;
  t.structureEra = 3;
  t.maxHp = STRUCTURE_DEFS[st].maxHp;
  t.hp = t.maxHp;
  t.buildProgress = 100;
}

beforeAll(() => {
  createIsolatedWorld('living_pantheon', 2026);
}, 30_000);

// ---------------------------------------------------------------------------
// Suite 1: Chunk Dirty-Tracking & 1-Tile Border Invalidation
// ---------------------------------------------------------------------------

describe('M8 3D Core — Chunk Dirty-Tracking & Border Invalidation', () => {
  it('WorldState.markTileDirty increments renderDirtyVersion, tracks bounded dirtyTileCoords, and ignores OOB', () => {
    const world = createIsolatedWorld();
    const v0 = world.renderDirtyVersion;
    expect(v0).toBeGreaterThanOrEqual(1);
    expect(Array.isArray(world.dirtyTileCoords)).toBe(true);

    // Out-of-bounds coordinates must be safe no-ops
    world.markTileDirty(-1, 0);
    world.markTileDirty(0, -1);
    world.markTileDirty(MAP_SIZE, 0);
    world.markTileDirty(0, MAP_SIZE);
    expect(world.renderDirtyVersion).toBe(v0);

    // In-bounds dirty mark
    world.markAllRenderDirty();
    const vBase = world.renderDirtyVersion;
    expect(world.dirtyTileCoords).toEqual([]);

    world.markTileDirty(16, 32);
    expect(world.renderDirtyVersion).toBe(vBase + 1);
    expect(world.dirtyTileCoords).toContain(32 * MAP_SIZE + 16);

    // Cap at 512 coords while version continues incrementing
    for (let i = 0; i < 600; i++) {
      world.markTileDirty(i % MAP_SIZE, Math.floor(i / MAP_SIZE) % MAP_SIZE);
    }
    expect(world.renderDirtyVersion).toBe(vBase + 601);
    expect(world.dirtyTileCoords.length).toBeLessThanOrEqual(512);

    // markAllRenderDirty resets dirtyTileCoords
    world.markAllRenderDirty();
    expect(world.renderDirtyVersion).toBe(vBase + 602);
    expect(world.dirtyTileCoords).toEqual([]);
  });

  it('TerrainMeshCache.rebuildIfNeeded short-circuits on unchanged version and updates pads on dirty bump', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const ver0 = world.renderDirtyVersion;
    expect(mesh.builtVersion).toBe(ver0);
    expect(mesh.isPad[40 * MAP_SIZE + 40]).toBe(0);

    // Mutate without marking dirty -> cache stays unchanged
    world.tiles[40][40].structure = 'house';
    world.tiles[40][40].elevation = 2;
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    expect(mesh.builtVersion).toBe(ver0);
    expect(mesh.isPad[40 * MAP_SIZE + 40]).toBe(0);

    // Mark dirty -> cache rebuilds and flattens pad
    world.markTileDirty(40, 40);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    expect(mesh.builtVersion).toBe(world.renderDirtyVersion);
    expect(mesh.isPad[40 * MAP_SIZE + 40]).toBe(1);
    const corners = mesh.getViewTileCorners(world.tiles, 40, 40, 0);
    expect(corners.planar).toBe(true);
    expect(corners.hN).toBe(2);
    expect(corners.hE).toBe(2);
    expect(corners.hS).toBe(2);
    expect(corners.hW).toBe(2);
  });

  it('cross-chunk 1-tile border mutation at (16,16) invalidates adjacent chunks (0,1), (1,0), (0,0) terrain seams', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const captureChunkHeights = (cx: number, cy: number): number[] => {
      const ctx = makeChunkContext(world, mesh, cx, cy);
      buildTerrainChunk(ctx);
      const ys: number[] = [];
      for (let i = 1; i < ctx.batches.ground.pos.length; i += 3) {
        ys.push(ctx.batches.ground.pos[i]);
      }
      return ys;
    };

    const before00 = captureChunkHeights(0, 0);
    const before10 = captureChunkHeights(1, 0);
    const before01 = captureChunkHeights(0, 1);

    // Raise corner tile (16,16) which sits at the NW corner of chunk (1,1), bordering (0,0), (1,0), (0,1)
    world.tiles[16][16].elevation = 3;
    world.tiles[16][16].terrain = 'hill';
    world.markTileDirty(16, 16);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const after00 = captureChunkHeights(0, 0);
    const after10 = captureChunkHeights(1, 0);
    const after01 = captureChunkHeights(0, 1);

    expect(after00).not.toEqual(before00);
    expect(after10).not.toEqual(before10);
    expect(after01).not.toEqual(before01);
  });

  it('tileSig and computeChunkSignature distinguish structure, elevation, roadStyle, zone, districtId, buildProgress, and 1-tile halos', () => {
    const mod = rendererMod as unknown as {
      tileSig?: (t: WorldState['tiles'][0][0]) => number;
      computeChunkSignature?: (tiles: WorldState['tiles'], cx: number, cy: number) => number;
    };

    // M4 requirement: renderer3d.ts must export pure dirty-tracking functions
    expect(typeof mod.tileSig).toBe('function');
    expect(typeof mod.computeChunkSignature).toBe('function');
    if (typeof mod.tileSig !== 'function' || typeof mod.computeChunkSignature !== 'function') return;

    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    const t = world.tiles[20][16]; // First column of chunk (1,1), adjacent to chunk (0,1)
    const baseSig = mod.tileSig(t);

    // 1. structure sensitivity
    t.structure = 'house';
    expect(mod.tileSig(t)).not.toBe(baseSig);
    t.structure = 'none';

    // 2. elevation sensitivity
    t.elevation = 3;
    expect(mod.tileSig(t)).not.toBe(baseSig);
    t.elevation = 1;

    // 3. roadStyle sensitivity
    t.structure = 'road';
    t.roadStyle = 'street';
    const sigStreet = mod.tileSig(t);
    t.roadStyle = 'bus_tram';
    expect(mod.tileSig(t)).not.toBe(sigStreet);
    t.structure = 'none';
    t.roadStyle = undefined;

    // 4. zone sensitivity ('commercial' and 'industrial' both have length 10 — must NOT collide)
    t.zone = 'commercial';
    const sigCom = mod.tileSig(t);
    t.zone = 'industrial';
    const sigInd = mod.tileSig(t);
    expect(sigInd).not.toBe(sigCom);
    t.zone = 'none';

    // 5. districtId sensitivity
    t.districtId = 1;
    const sigD1 = mod.tileSig(t);
    t.districtId = 2;
    expect(mod.tileSig(t)).not.toBe(sigD1);
    expect(sigD1).not.toBe(baseSig);
    t.districtId = null;

    // 6. buildProgress granularity (0 vs 50 vs 100)
    t.structure = 'office_tower';
    t.buildProgress = 0;
    const sigP0 = mod.tileSig(t);
    t.buildProgress = 50;
    const sigP50 = mod.tileSig(t);
    t.buildProgress = 100;
    const sigP100 = mod.tileSig(t);
    expect(sigP50).not.toBe(sigP0);
    expect(sigP100).not.toBe(sigP50);
    expect(sigP100).not.toBe(sigP0);
    t.structure = 'none';

    // 7. 1-tile border chunk halo at (16, 20): invalidates chunk (1,1) AND (0,1), leaves (2,1) unchanged
    const c11Before = mod.computeChunkSignature(world.tiles, 1, 1);
    const c01Before = mod.computeChunkSignature(world.tiles, 0, 1);
    const c21Before = mod.computeChunkSignature(world.tiles, 2, 1);
    t.elevation = 4;
    expect(mod.computeChunkSignature(world.tiles, 1, 1)).not.toBe(c11Before);
    expect(mod.computeChunkSignature(world.tiles, 0, 1)).not.toBe(c01Before);
    expect(mod.computeChunkSignature(world.tiles, 2, 1)).toBe(c21Before);
  });
});

// ---------------------------------------------------------------------------
// Suite 2: Tile Picking & Camera Projection Parity
// ---------------------------------------------------------------------------

describe('M8 3D Core — Tile Picking & 2D/3D Camera Projection Parity', () => {
  it('viewGridToWorld and worldToViewGrid are exact inverses and towardCameraDir matches all 4 rotations', () => {
    const expectedDirs: Record<CameraRotation, [number, number]> = {
      0: [1, 1],
      1: [1, -1],
      2: [-1, -1],
      3: [-1, 1],
    };
    const samples: Array<[number, number]> = [
      [0, 0],
      [12.34, 56.78],
      [64, 64],
      [MAP_SIZE - 0.5, 0.25],
      [MAP_SIZE, MAP_SIZE],
    ];

    for (const rot of [0, 1, 2, 3] as const) {
      expect(towardCameraDir(rot)).toEqual(expectedDirs[rot]);
      for (const [rx, ry] of samples) {
        const [wx, wz] = viewGridToWorld(rx, ry, rot);
        const [rx2, ry2] = worldToViewGrid(wx, wz, rot);
        expect(rx2).toBeCloseTo(rx, 10);
        expect(ry2).toBeCloseTo(ry, 10);
      }
    }
  });

  it('cameraLookTarget aligns with centerCameraOnTile across rotations 0..3 and syncIsoCamera sets exact ortho frustum', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    const vw = 1440;
    const vh = 900;

    for (const rot of [0, 1, 2, 3] as const) {
      for (const [tx, ty] of [
        [0, 0],
        [52 + SHOWCASE_OFFSET, 62 + SHOWCASE_OFFSET],
        [64, 64],
        [MAP_SIZE - 1, MAP_SIZE - 1],
      ]) {
        const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: rot };
        centerCameraOnTile(cam, tx, ty);
        const look = cameraLookTarget(cam);
        expect(look.x).toBeCloseTo(tx + 0.5, 6);
        expect(look.y).toBe(0);
        expect(look.z).toBeCloseTo(ty + 0.5, 6);

        const target = syncIsoCamera(camera, cam, vw, vh);
        expect(target.x).toBeCloseTo(tx + 0.5, 6);
        expect(target.z).toBeCloseTo(ty + 0.5, 6);

        const expectedHalfW = vw / 2 / (cam.zoom * PX_PER_UNIT);
        const expectedHalfH = vh / 2 / (cam.zoom * PX_PER_UNIT);
        expect(camera.right).toBeCloseTo(expectedHalfW, 10);
        expect(camera.left).toBeCloseTo(-expectedHalfW, 10);
        expect(camera.top).toBeCloseTo(expectedHalfH, 10);
        expect(camera.bottom).toBeCloseTo(-expectedHalfH, 10);
      }
    }
  });

  it('THREE.OrthographicCamera projection matches tileToScreenElevated to < 1e-4 px across rotations, zooms, and elevations', () => {
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1000);
    const vw = 1440;
    const vh = 900;
    const tilesToCheck: Array<[number, number, 0 | 1 | 2 | 3 | 4]> = [
      [10, 15, 0],
      [52, 62, 1],
      [65, 48, 2],
      [44, 43, 3],
      [110, 95, 4],
    ];

    for (const rot of [0, 1, 2, 3] as const) {
      for (const zoom of [0.28, 1.0, 1.38, 2.8]) {
        const cam: CameraState = { x: 180, y: -95, zoom, rotation: rot };
        syncIsoCamera(camera, cam, vw, vh);

        for (const [tx, ty, elev] of tilesToCheck) {
          const p = new THREE.Vector3(tx + 0.5, elev * ELEV_UNIT, ty + 0.5).project(camera);
          const sx3d = (p.x * 0.5 + 0.5) * vw;
          const sy3d = (-p.y * 0.5 + 0.5) * vh;

          const top2d = tileToScreenElevated(tx, ty, elev, cam, vw, vh);
          const cx2d = top2d.x;
          const cy2d = top2d.y + (TILE_H * zoom) / 2;

          expect(Math.abs(sx3d - cx2d)).toBeLessThan(1e-4);
          expect(Math.abs(sy3d - cy2d)).toBeLessThan(1e-4);
        }
      }
    }
  });

  it('screenToTileElevated(..., mesh) picks sloped tiles (requiring mesh), building pads, elevatedDeck ground footprints (t.elevation), and showcase landmarks across rot 0..3 & zoom [0.28, 2.8]', () => {
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);

    // Sloped hill (elev 3) at (50,50), flattened building pad (elev 2) at (54,54),
    // elevatedDeck at (58,58) (picked at ground footprint t.elevation per isoMath.ts),
    // and separate slope cliff at (40,40)-(41,40) creating steep slope on (40,39)
    world.tiles[50][50].elevation = 3;
    world.tiles[50][50].terrain = 'hill';
    world.tiles[40][40].elevation = 3;
    world.tiles[40][40].terrain = 'hill';
    world.tiles[40][41].elevation = 4;
    world.tiles[40][41].terrain = 'mountain';
    world.tiles[54][54].elevation = 2;
    setStruct(world, 54, 54, 'house');
    world.tiles[58][58].elevation = 1;
    setStruct(world, 58, 58, 'road');
    world.tiles[58][58].elevatedDeck = { kind: 'highway', roadDir: 2 };
    world.markAllRenderDirty();

    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const vw = 1440;
    const vh = 900;

    for (const rot of [0, 1, 2, 3] as const) {
      for (const zoom of [0.28, 1.0, 2.8]) {
        const cam: CameraState = { x: 0, y: 0, zoom, rotation: rot };
        for (const [tx, ty] of [
          [50, 50],
          [54, 54],
          [58, 58], // elevatedDeck tile picked at its ground footprint (t.elevation = 1)
        ]) {
          centerCameraOnTile(cam, tx, ty);
          const corners = mesh.getViewTileCorners(world.tiles, tx, ty, rot);
          const avgE = (corners.hN + corners.hE + corners.hS + corners.hW) / 4;
          const top = tileToScreenElevated(tx, ty, avgE, cam, vw, vh);
          const picked = screenToTileElevated(
            top.x,
            top.y + (TILE_H * zoom) / 2,
            world.tiles,
            cam,
            vw,
            vh,
            mesh
          );
          expect(picked).toEqual({ tx, ty });
        }
      }
    }

    // Off-center sloped-tile click on synthetic slope fixture (41, 41):
    // Raised North corner (touching hill (40,40) & mountain (41,40)) lifts pN above t.elevation = 1,
    // so screenToTileElevated(..., mesh) hits (41, 41) while screenToTileElevated(..., undefined) misses it!
    {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.0, rotation: 0 };
      centerCameraOnTile(cam, 41, 41);
      const topSlope = tileToScreenElevated(41, 41, world.tiles[41][41].elevation, cam, vw, vh);
      const slopeClickX = topSlope.x;
      const slopeClickY = topSlope.y - 6;
      expect(screenToTileElevated(slopeClickX, slopeClickY, world.tiles, cam, vw, vh, mesh)).toEqual({
        tx: 41,
        ty: 41,
      });
      expect(screenToTileElevated(slopeClickX, slopeClickY, world.tiles, cam, vw, vh, undefined)).not.toEqual({
        tx: 41,
        ty: 41,
      });
    }

    // Showcase metropolis landmarks (including seaport (71+O, 47+O) where mesh is required at rot 1 & 2)
    const showcase = createShowcaseMetropolis();
    const sMesh = new TerrainMeshCache();
    sMesh.rebuildIfNeeded(showcase.tiles, showcase.renderDirtyVersion);
    for (const rot of [0, 1, 2, 3] as const) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.38, rotation: rot };
      const seaX = 71 + SHOWCASE_OFFSET;
      const seaY = 47 + SHOWCASE_OFFSET;
      for (const [tx, ty] of [
        [52 + SHOWCASE_OFFSET, 62 + SHOWCASE_OFFSET], // City Hall
        [57 + SHOWCASE_OFFSET, 61 + SHOWCASE_OFFSET], // Grand Central
        [seaX, seaY], // Cargo Seaport
        [65 + SHOWCASE_OFFSET, 48 + SHOWCASE_OFFSET], // Cloverleaf
      ]) {
        centerCameraOnTile(cam, tx, ty);
        const corners = sMesh.getViewTileCorners(showcase.tiles, tx, ty, rot);
        const avgE = (corners.hN + corners.hE + corners.hS + corners.hW) / 4;
        const top = tileToScreenElevated(tx, ty, avgE, cam, vw, vh);
        const picked = screenToTileElevated(
          top.x,
          top.y + (TILE_H * cam.zoom) / 2,
          showcase.tiles,
          cam,
          vw,
          vh,
          sMesh
        );
        expect(picked).toEqual({ tx, ty });
        if (tx === seaX && ty === seaY && (rot === 1 || rot === 2)) {
          const pickedNoMesh = screenToTileElevated(
            top.x,
            top.y + (TILE_H * cam.zoom) / 2,
            showcase.tiles,
            cam,
            vw,
            vh,
            undefined
          );
          expect(pickedNoMesh).not.toEqual({ tx: seaX, ty: seaY });
        }
      }
    }

    // clampZoom bounds
    expect(MIN_ZOOM).toBe(0.13);
    expect(MAX_ZOOM).toBe(2.8);
    expect(clampZoom(0.05)).toBe(0.13);
    expect(clampZoom(1.5)).toBe(1.5);
    expect(clampZoom(9.0)).toBe(2.8);

    // tileCornerHeights & groundHeightAt consistency (flat pad vs sloped hill vs OOB clamp)
    expect(tileCornerHeights(mesh, world.tiles, 54, 54)).toEqual([
      2 * ELEV_UNIT,
      2 * ELEV_UNIT,
      2 * ELEV_UNIT,
      2 * ELEV_UNIT,
    ]);
    expect(groundHeightAt(mesh, world.tiles, 54.5, 54.5)).toBeCloseTo(2 * ELEV_UNIT, 6);
    expect(groundHeightAt(mesh, world.tiles, -5, -5)).toBeCloseTo(
      groundHeightAt(mesh, world.tiles, 0, 0),
      6
    );
  });
});

// ---------------------------------------------------------------------------
// Suite 3: Spline Road Geometry & Height Alignment
// ---------------------------------------------------------------------------

describe('M8 3D Core — Spline Road Generation & Height Alignment', () => {
  it('smoothPolyline preserves endpoints, copies <3 pts safely, and subdivides >=3 pts finitely', () => {
    const two: V3[] = [
      [1, 0.2, 2],
      [3, 0.2, 4],
    ];
    const copyTwo = smoothPolyline(two, 4);
    expect(copyTwo).toEqual(two);
    expect(copyTwo).not.toBe(two);

    const pts: V3[] = [
      [10.5, 0.35, 10.5],
      [11.5, 0.35, 10.5],
      [12.5, 0.35, 11.5],
      [12.5, 0.35, 12.5],
    ];
    const out = smoothPolyline(pts, 4);
    expect(out.length).toBe((pts.length - 1) * 4 + 1);
    expect(out[0]).toEqual(pts[0]);
    expect(out[out.length - 1]).toEqual(pts[pts.length - 1]);
    // Catmull-Rom midpoint between [11.5, 0.35, 10.5] and [12.5, 0.35, 11.5] must curve away from linear [12, 0.35, 11]
    expect(Math.hypot(out[6][0] - 12, out[6][2] - 11)).toBeGreaterThan(0.05);
    for (const p of out) {
      expect(Number.isFinite(p[0])).toBe(true);
      expect(Number.isFinite(p[1])).toBe(true);
      expect(Number.isFinite(p[2])).toBe(true);
      expect(p[0]).toBeGreaterThanOrEqual(10);
      expect(p[0]).toBeLessThanOrEqual(13);
      expect(p[2]).toBeGreaterThanOrEqual(10);
      expect(p[2]).toBeLessThanOrEqual(13);
    }
  });

  it('GeoBatch.ribbon and wallAlong emit finite triangles with unit normals and handle degenerate inputs', () => {
    const emptyBatch = new GeoBatch();
    emptyBatch.ribbon([[1, 0, 1]], 0.5, rgb('#4a4e54'));
    expect(emptyBatch.vertexCount).toBe(0);

    const batch = new GeoBatch();
    const curve = smoothPolyline(
      [
        [2.5, 0.35, 2.5],
        [3.5, 0.35, 2.5],
        [4.5, 0.35, 3.5],
        [4.5, 0.35, 4.5],
      ],
      4
    );
    batch.ribbon(curve, 0.56, rgb('#3f444c'), ROAD_LIFT);
    batch.wallAlong(curve, 0.3, 0.05, 0.04, rgb('#9a968c'));
    expect(batch.vertexCount).toBeGreaterThan(0);
    assertValidBatch(batch, 'ribbon+wallAlong');

    // Coincident duplicate points must not emit NaNs
    const dupBatch = new GeoBatch();
    dupBatch.ribbon(
      [
        [5, 0.35, 5],
        [5, 0.35, 5],
        [6, 0.35, 5],
      ],
      0.5,
      rgb('#555555')
    );
    dupBatch.wallAlong(
      [
        [5, 0.35, 5],
        [5, 0.35, 5],
        [6, 0.35, 5],
      ],
      0.2,
      0.1,
      0.04,
      rgb('#777777')
    );
    assertValidBatch(dupBatch, 'coincident-pts');
  });

  it('M1 spline road & height helpers (src/render3d/roads/*.ts) match ROAD_LIFT, BRIDGE_DECK_Y, HIGHWAY_DECK_H, and monotonic ramps', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      existsSync(p: string): boolean;
      readdirSync(p: string): string[];
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const roadsDir = `${repoRoot}src/render3d/roads`;
    const candidateMods: Array<Record<string, unknown>> = [
      roads3dMod as unknown as Record<string, unknown>,
    ];
    if (fsMod.existsSync(roadsDir)) {
      for (const entry of fsMod.readdirSync(roadsDir)) {
        if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) {
          const mod = (await import(/* @vite-ignore */ `${roadsDir}/${entry}`)) as Record<
            string,
            unknown
          >;
          candidateMods.push(mod);
        }
      }
    }

    const findExport = (name: string): ((...args: unknown[]) => unknown) | undefined => {
      for (const m of candidateMods) {
        if (typeof m[name] === 'function') {
          return m[name] as (...args: unknown[]) => unknown;
        }
      }
      return undefined;
    };

    const buildRoadSpline = findExport('buildRoadSpline');
    const getDeckHeightAt = findExport('getDeckHeightAt');

    // PROJECT.md Interface Contract 3 requires M1 to export buildRoadSpline & getDeckHeightAt
    expect(typeof buildRoadSpline).toBe('function');
    expect(typeof getDeckHeightAt).toBe('function');
    if (!buildRoadSpline || !getDeckHeightAt) return;

    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);

    // Surface road 2-arm 90° bend: (10,10) -> (11,10) -> (11,11)
    setStruct(world, 10, 10, 'road');
    world.tiles[10][10].roadStyle = 'street';
    world.tiles[10][10].roadDir = 2;
    setStruct(world, 11, 10, 'road');
    world.tiles[10][11].roadStyle = 'street';
    setStruct(world, 11, 11, 'road');
    world.tiles[11][11].roadStyle = 'street';

    // Water bridge isolated at (x=12, y=12) so (11,10) stays a genuine 2-arm 90° bend
    world.tiles[12][12].elevation = 0;
    world.tiles[12][12].terrain = 'water';
    setStruct(world, 12, 12, 'bridge');
    world.tiles[12][12].bridgeKind = 'causeway';

    // Elevated highway (x=14, y=10)
    setStruct(world, 14, 10, 'road');
    world.tiles[10][14].roadStyle = 'highway_elevated';
    world.tiles[10][14].elevatedDeck = { kind: 'highway', roadDir: 2 };

    // Ramp connecting from ground (west -> east along rampConnectDir: 2) at (x=16, y=10)
    setStruct(world, 16, 10, 'highway_ramp');
    world.tiles[10][16].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };

    world.markAllRenderDirty();
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    const gRoad = groundHeightAt(mesh, world.tiles, 10.5, 10.5);
    const gHwy = groundHeightAt(mesh, world.tiles, 14.5, 10.5);

    const hRoad = getDeckHeightAt(mesh, world.tiles, 10.5, 10.5) as number;
    const hBridge = getDeckHeightAt(mesh, world.tiles, 12.5, 12.5) as number;
    const hHwy = getDeckHeightAt(mesh, world.tiles, 14.5, 10.5) as number;

    expect(hRoad).toBeCloseTo(gRoad + ROAD_LIFT, 3);
    expect(hBridge).toBeGreaterThanOrEqual(BRIDGE_DECK_Y - 0.01);
    expect(hBridge).toBeLessThanOrEqual(BRIDGE_DECK_Y + 0.04);
    expect(hHwy).toBeCloseTo(gHwy + HIGHWAY_DECK_H, 3);

    // Ramp monotonic progression across [16.1 .. 16.9]
    const rampSamples = [16.1, 16.3, 16.5, 16.7, 16.9].map(
      (x) => getDeckHeightAt(mesh, world.tiles, x, 10.5) as number
    );
    const diffs = rampSamples.slice(1).map((v, idx) => v - rampSamples[idx]);
    const monotonicUp = diffs.every((d) => d >= -1e-5) && rampSamples[4] > rampSamples[0];
    const monotonicDown = diffs.every((d) => d <= 1e-5) && rampSamples[0] > rampSamples[4];
    expect(monotonicUp || monotonicDown).toBe(true);

    // Verify spline centerline points on 2-arm 90° bend (11, 10)
    const splineRes =
      buildRoadSpline.length >= 3
        ? buildRoadSpline(world.tiles, mesh, 11, 10)
        : buildRoadSpline(
            [
              [11, hRoad, 10.5],
              [11.5, hRoad, 10.5],
              [11.5, hRoad, 11],
            ],
            4
          );
    const splinePts: V3[] = Array.isArray(splineRes)
      ? (splineRes as V3[])
      : ((splineRes as { centerline?: V3[] })?.centerline ?? []);
    expect(Array.isArray(splinePts)).toBe(true);
    expect(splinePts.length).toBeGreaterThanOrEqual(3);
    for (const p of splinePts) {
      expect(Number.isFinite(p[0]) && Number.isFinite(p[1]) && Number.isFinite(p[2])).toBe(true);
    }
    // Endpoints must connect West edge (11, 10.5) and South edge (11.5, 11)
    const pStart = splinePts[0];
    const pEnd = splinePts[splinePts.length - 1];
    const westDist = Math.min(
      Math.hypot(pStart[0] - 11, pStart[2] - 10.5),
      Math.hypot(pEnd[0] - 11, pEnd[2] - 10.5)
    );
    const southDist = Math.min(
      Math.hypot(pStart[0] - 11.5, pStart[2] - 11),
      Math.hypot(pEnd[0] - 11.5, pEnd[2] - 11)
    );
    expect(westDist).toBeLessThan(0.05);
    expect(southDist).toBeLessThan(0.05);
    // Midpoint must curve smoothly toward tile center (11.5, 10.5), rejecting straight diagonal chord (11,10.5)-(11.5,11)
    const midPt = splinePts[Math.floor(splinePts.length / 2)];
    const distFromStraightChord = Math.abs((midPt[0] - 11) - (midPt[2] - 10.5)) / Math.SQRT2;
    const distToCorner = Math.hypot(midPt[0] - 11.5, midPt[2] - 10.5);
    expect(distFromStraightChord).toBeGreaterThan(0.1);
    expect(distToCorner).toBeLessThan(0.28);
  });

  it('buildRoadsChunk emits finite isolated diagEdges, highway_ramp, and 4x4 highway_interchange geometry at HIGHWAY_DECK_H', () => {
    const minMaxY = (ctx: ChunkBuildContext): { minY: number; maxY: number } => {
      let minY = Infinity;
      let maxY = -Infinity;
      for (const batch of [ctx.batches.ground, ctx.batches.solid, ctx.batches.metal]) {
        for (let i = 1; i < batch.pos.length; i += 3) {
          if (batch.pos[i] < minY) minY = batch.pos[i];
          if (batch.pos[i] > maxY) maxY = batch.pos[i];
        }
      }
      return { minY, maxY };
    };

    // 1. Isolated diagEdges tile with diagonal neighbors (19,19) and (21,21) in chunk (1,1)
    {
      const world = createIsolatedWorld();
      clearFlatGrass(world, 1);
      for (const [tx, ty] of [
        [19, 19],
        [20, 20],
        [21, 21],
      ] as const) {
        setStruct(world, tx, ty, 'road');
        world.tiles[ty][tx].roadStyle = 'avenue_4lane';
      }
      world.markAllRenderDirty();

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

      const noDiag = makeChunkContext(world, mesh, 1, 1);
      buildRoadsChunk(noDiag);

      world.tiles[20][20].diagEdges = 0b1010;
      const withDiag = makeChunkContext(world, mesh, 1, 1);
      buildRoadsChunk(withDiag);

      expect(withDiag.batches.ground.vertexCount).toBeGreaterThan(noDiag.batches.ground.vertexCount);
      expect(withDiag.batches.solid.vertexCount).not.toBe(noDiag.batches.solid.vertexCount);
      assertValidBatch(withDiag.batches.ground, 'diag-ground');
      assertValidBatch(withDiag.batches.solid, 'diag-solid');
    }

    // 2. Isolated highway_ramp
    {
      const world = createIsolatedWorld();
      clearFlatGrass(world, 1);
      setStruct(world, 20, 20, 'highway_ramp');
      world.tiles[20][20].elevatedDeck = { kind: 'highway', isRamp: true, rampConnectDir: 2 };
      world.markAllRenderDirty();

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeChunkContext(world, mesh, 1, 1);
      buildRoadsChunk(ctx);
      expect(ctx.batches.solid.vertexCount).toBeGreaterThan(0);
      expect(ctx.batches.ground.vertexCount).toBeGreaterThan(0);
      const baseY = groundHeightAt(mesh, world.tiles, 20.5, 20.5);
      expect(minMaxY(ctx).maxY).toBeGreaterThanOrEqual(baseY + HIGHWAY_DECK_H - 0.05);
      assertValidBatch(ctx.batches.ground, 'ramp-ground');
      assertValidBatch(ctx.batches.solid, 'ramp-solid');
    }

    // 3. Isolated 4x4 highway_interchange
    {
      const world = createIsolatedWorld();
      clearFlatGrass(world, 1);
      for (let dy = 0; dy < 4; dy++) {
        for (let dx = 0; dx < 4; dx++) {
          const tx = 8 + dx;
          const ty = 8 + dy;
          setStruct(world, tx, ty, 'highway_interchange');
          world.tiles[ty][tx].multiTileOrigin = { x: 8, y: 8 };
          world.tiles[ty][tx].multiTileSize = { w: 4, h: 4 };
          world.tiles[ty][tx].elevatedDeck = { kind: 'highway', interchangeId: 1, roadDir: 4 };
        }
      }
      world.markAllRenderDirty();

      const mesh = new TerrainMeshCache();
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const ctx = makeChunkContext(world, mesh, 0, 0);
      buildRoadsChunk(ctx);
      expect(ctx.batches.ground.vertexCount).toBeGreaterThan(0);
      expect(ctx.batches.solid.vertexCount).toBeGreaterThan(0);
      expect(ctx.batches.metal.vertexCount).toBeGreaterThan(0);
      const baseY = groundHeightAt(mesh, world.tiles, 10, 10);
      expect(minMaxY(ctx).maxY).toBeGreaterThanOrEqual(baseY + HIGHWAY_DECK_H - 0.05);
      assertValidBatch(ctx.batches.ground, 'cloverleaf-ground');
      assertValidBatch(ctx.batches.solid, 'cloverleaf-solid');
      assertValidBatch(ctx.batches.metal, 'cloverleaf-metal');
      assertValidBatch(ctx.batches.emissive, 'cloverleaf-emissive');
    }
  });
});

// ---------------------------------------------------------------------------
// Suite 4: Summer-Only Lock & Static Port Contract
// ---------------------------------------------------------------------------

describe('M8 3D Core — Summer-Only Lock & Static Port Contract', () => {
  it('Renderer3D.isSupported() returns false cleanly in headless Node', () => {
    expect(Renderer3D.isSupported()).toBe(false);
  });

  it('Renderer3D locks season to Summer and renderWorld overlayOnly suppresses Winter motes', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      readFileSync(filePath: string, encoding: string): string;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const rendererSrc = fsMod.readFileSync(`${repoRoot}src/render3d/renderer3d.ts`, 'utf8');
    expect(rendererSrc).toMatch(/const\s+season:\s*Season\s*=\s*['"]Summer['"]/);

    // Check renderWorld suppresses seasonal motes under Winter when overlayOnly: true
    const world = createIsolatedWorld();
    clearFlatGrass(world, 1);
    world.units = [];
    world.effects = [];
    world.weather = [];
    world.transitLines = [];
    world.season = 'Winter';
    world.dayTime = 0.4;

    let arcCalls = 0;
    let fillRectCount = 0;
    const stubCtx = {
      canvas: { width: 1280, height: 720 },
      fillStyle: '#000',
      strokeStyle: '#000',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      lineDashOffset: 0,
      font: '12px sans-serif',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      save: () => {},
      restore: () => {},
      beginPath: () => {},
      closePath: () => {},
      moveTo: () => {},
      lineTo: () => {},
      quadraticCurveTo: () => {},
      bezierCurveTo: () => {},
      arc: () => {
        arcCalls++;
      },
      ellipse: () => {},
      rect: () => {},
      roundRect: () => {},
      fillRect: () => {
        fillRectCount++;
      },
      strokeRect: () => {},
      clearRect: () => {},
      fill: () => {},
      stroke: () => {},
      clip: () => {},
      translate: () => {},
      rotate: () => {},
      scale: () => {},
      setTransform: () => {},
      setLineDash: () => {},
      fillText: () => {},
      strokeText: () => {},
      measureText: (txt: string) => ({ width: (txt?.length ?? 0) * 6.5 }),
      createLinearGradient: () => ({ addColorStop: () => {} }),
      createRadialGradient: () => ({ addColorStop: () => {} }),
    } as unknown as CanvasRenderingContext2D;

    const cam: CameraState = { x: 0, y: 0, zoom: 1, rotation: 0 };
    centerCameraOnTile(cam, 64, 64);

    world.season = 'Summer';
    renderWorld(stubCtx, world, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 3.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: false,
    });
    const arcsSummer = arcCalls;

    arcCalls = 0;
    fillRectCount = 0;
    world.season = 'Winter';
    renderWorld(stubCtx, world, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 3.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: false,
    });
    const arcsWinter = arcCalls;
    const rectsWinter = fillRectCount;
    expect(arcsWinter).toBeGreaterThan(arcsSummer);
    expect(rectsWinter).toBeGreaterThan(0);

    arcCalls = 0;
    fillRectCount = 0;
    renderWorld(stubCtx, world, cam, 1280, 720, {
      hoverTile: null,
      selectedTile: null,
      previewTiles: [],
      previewCostFaith: 0,
      previewLabel: '',
      activeTool: 'inspect',
      overlay: 'none',
      timeSec: 3.0,
      gridMode: 'off',
      showProblemBadges: false,
      overlayOnly: true,
    });
    expect(arcCalls).toBe(0);
    expect(fillRectCount).toBe(0);
  });

  it('enforces port 5189 and zero occurrences of forbidden legacy port across src/, configs, and test docs', async () => {
    const fsMod = (await import('node:fs' as string)) as {
      existsSync(p: string): boolean;
      readFileSync(filePath: string, encoding: string): string;
      readdirSync(p: string, opts: { withFileTypes: boolean }): Array<{
        name: string;
        isDirectory(): boolean;
      }>;
    };
    const repoRoot = decodeURIComponent(new URL('../../', import.meta.url).pathname);
    const forbiddenPort = ['51', '73'].join('');

    const collectTsFiles = (dir: string): string[] => {
      const out: string[] = [];
      for (const entry of fsMod.readdirSync(dir, { withFileTypes: true })) {
        const full = `${dir}/${entry.name}`;
        if (entry.isDirectory()) out.push(...collectTsFiles(full));
        else if (entry.name.endsWith('.ts') || entry.name.endsWith('.css') || entry.name.endsWith('.html')) {
          out.push(full);
        }
      }
      return out;
    };

    const filesToCheck = [
      `${repoRoot}index.html`,
      `${repoRoot}package.json`,
      `${repoRoot}vite.config.ts`,
      ...collectTsFiles(`${repoRoot}src`),
    ];

    const teamworkRoot = '/Users/kevinlee/.gemini/antigravity/scratch/teamwork/76b9433c-3d03-4a57-b88d-b651424e10e1/.agents/teamwork';
    for (const docName of ['TEST_INFRA.md', 'TEST_READY.md']) {
      const docPath = `${teamworkRoot}/${docName}`;
      if (fsMod.existsSync(docPath)) filesToCheck.push(docPath);
    }

    for (const filePath of filesToCheck) {
      const content = fsMod.readFileSync(filePath, 'utf8');
      expect(content, `Forbidden port leaked in ${filePath}`).not.toContain(forbiddenPort);
    }

    const viteCfg = fsMod.readFileSync(`${repoRoot}vite.config.ts`, 'utf8');
    const pkgJson = fsMod.readFileSync(`${repoRoot}package.json`, 'utf8');
    expect(viteCfg).toContain('port: 5189');
    expect(viteCfg).toContain("host: '127.0.0.1'");
    expect(pkgJson).toContain('5189');
  });
});

describe('close zoom in 3D', () => {
  it('allows street-level zoom only while the 3D renderer is active', async () => {
    const { MAX_ZOOM_3D, setCloseZoomAllowed } = await import('../render/isoMath.ts');
    try {
      setCloseZoomAllowed(true);
      expect(clampZoom(9)).toBe(9);
      expect(clampZoom(99)).toBe(MAX_ZOOM_3D);
      setCloseZoomAllowed(false);
      expect(clampZoom(9)).toBe(MAX_ZOOM);
    } finally {
      setCloseZoomAllowed(false);
    }
  });
});
