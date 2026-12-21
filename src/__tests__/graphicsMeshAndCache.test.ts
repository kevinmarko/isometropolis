import { describe, expect, it } from 'vitest';
import { MAP_SIZE, CameraState } from '../types.ts';
import type { StyleEra } from '../render/styleEra.ts';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { computeVisibleViewBounds, screenToTileElevated, tileToScreenElevated } from '../render/isoMath.ts';
import { computeLightingRig } from '../render/lighting.ts';
import * as THREE from 'three';
import { beforeAll } from 'vitest';
import type {
  DistrictArchTheme,
  ElevationLevel,
  EraId,
  StructureType,
  TerrainType,
  ZoneDensity,
} from '../types.ts';
import { getFixedMultiTileDims, isMultiTile2x2 } from '../sim/constants.ts';
import { resolveBuildingPlacementRot } from '../sim/stationAlignment.ts';
import { CHUNK, ELEV_UNIT, hash01 } from '../render3d/coords3d.ts';
import type { ChunkBatches, ChunkBuildContext } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import {
  getEmissiveMaterial,
  getGlassMaterial,
  getMetalMaterial,
  getStdMaterial,
} from '../render3d/materials3d.ts';
import {
  BUILDING_BUILDERS,
  STRUCTURE_COVERAGE,
  assertStructureCoverage,
  buildBuildingsChunk,
} from '../render3d/buildings3d.ts';
import {
  Frame,
  frontRot,
  glassAllowed,
  localSides,
  lotMaterialKind,
  lotWalls,
  railWorldSides,
  resolveStyle,
  rgb,
  waterWorldSides,
  type Lot,
} from '../render3d/buildings/kit.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';

describe('Milestone 2 — SC3K Graphics Mesh, Picking, Caches & Lighting', () => {
  it('TerrainMeshCache flattens building pads and computes shoreDist BFS', () => {
    const world = new WorldState();
    const padX = 40;
    const padY = 40;
    world.tiles[padY][padX].terrain = 'hill';
    world.tiles[padY][padX].elevation = 2;
    world.tiles[padY][padX].structure = 'house';
    world.tiles[padY][padX + 1].terrain = 'grass';
    world.tiles[padY][padX + 1].elevation = 1;
    world.tiles[padY][padX + 1].structure = 'none';
    world.tiles[41][40].terrain = 'grass';
    world.tiles[41][40].elevation = 1;
    world.tiles[41][40].structure = 'none';

    world.tiles[42][40].terrain = 'water';
    world.tiles[42][40].elevation = 0;
    world.tiles[43][40].terrain = 'deep_water';
    world.tiles[43][40].elevation = 0;

    world.markTileDirty(padX, padY);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    expect(mesh.shoreDist[40 * MAP_SIZE + 40]).toBe(0);
    expect(mesh.shoreDist[42 * MAP_SIZE + 40]).toBe(1);

    for (const rot of [0, 1, 2, 3] as const) {
      const c = mesh.getViewTileCorners(world.tiles, padX, padY, rot);
      expect(c.planar).toBe(true);
      expect(c.hN).toBe(2);
      expect(c.hE).toBe(2);
      expect(c.hS).toBe(2);
      expect(c.hW).toBe(2);
    }
  });

  it('screenToTileElevated accurately picks sloped tiles across all 4 rotations', () => {
    const world = new WorldState();
    const tx = 50;
    const ty = 52;
    world.tiles[ty][tx].terrain = 'hill';
    world.tiles[ty][tx].elevation = 2;
    world.markTileDirty(tx, ty);
    const mesh = new TerrainMeshCache();
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);

    for (const rotation of [0, 1, 2, 3] as const) {
      const cam: CameraState = { x: 0, y: 0, zoom: 1.0, rotation };
      const top = tileToScreenElevated(tx, ty, 2, cam, 1280, 800);
      const picked = screenToTileElevated(top.x, top.y + 12, world.tiles, cam, 1280, 800, mesh);
      expect(picked.tx).toBe(tx);
      expect(picked.ty).toBe(ty);
    }
  });

  it('computeVisibleViewBounds clamps bounds strictly inside [0..MAP_SIZE-1]', () => {
    const cam: CameraState = { x: 0, y: 600, zoom: 1.2, rotation: 0 };
    const b = computeVisibleViewBounds(cam, 1280, 800, 5);
    expect(b.minRx).toBeGreaterThanOrEqual(0);
    expect(b.maxRx).toBeLessThan(MAP_SIZE);
    expect(b.minRy).toBeGreaterThanOrEqual(0);
    expect(b.maxRy).toBeLessThan(MAP_SIZE);
    expect(b.maxRx).toBeGreaterThanOrEqual(b.minRx);
    expect(b.maxRy).toBeGreaterThanOrEqual(b.minRy);
  });

  it('computeLightingRig emits coherent palettes for Daylight, Golden Hour, Twilight, Night & Winter', () => {
    const day = computeLightingRig(0.4, 'Summer');
    const golden = computeLightingRig(0.68, 'Autumn');
    const twilight = computeLightingRig(0.78, 'Spring');
    const night = computeLightingRig(0.95, 'Summer');
    const winter = computeLightingRig(0.4, 'Winter');

    expect(day.phase).toBe('daylight');
    expect(golden.phase).toBe('golden_hour');
    expect(golden.sunshaftAlpha).toBeGreaterThan(0.15);
    expect(twilight.phase).toBe('twilight');
    expect(night.phase).toBe('night');
    expect(night.nightBucket).toBe(1);
    expect(winter.skyTop).toBe('#D5E3EE');
  });
});

describe('Milestone M2.5 — 3D Building Mesh, Grounding, Variety & Waterfront Suite', () => {
  let baseWorld: WorldState;
  let baseMesh: TerrainMeshCache;

  const PATCH_X0 = 17;
  const PATCH_Y0 = 17;
  const PATCH_X1 = 30;
  const PATCH_Y1 = 30;
  const CHUNK_X0 = 16;
  const CHUNK_Y0 = 16;
  const CHUNK_X1 = 16 + CHUNK;
  const CHUNK_Y1 = 16 + CHUNK;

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

  function resetPatch(
    world: WorldState,
    x0 = PATCH_X0,
    y0 = PATCH_Y0,
    x1 = PATCH_X1,
    y1 = PATCH_Y1,
    terrain: TerrainType = 'grass',
    elevation: ElevationLevel = 1
  ): void {
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = world.tiles[y][x];
        t.terrain = terrain;
        t.elevation = elevation;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
        t.structureEra = 3;
        t.level = 1;
        t.variant = 0;
        t.zoneDensity = 1;
        t.buildProgress = 100;
        t.powered = true;
        t.missingUtility = 'none';
        t.plagueTimer = 0;
        t.onFire = 0;
        t.breached = false;
        t.blockaded = false;
        t.hp = 100;
        t.maxHp = 100;
        t.districtId = null;
        t.ownerCivId = 1;
      }
    }
    world.districts = [];
  }

  function resolveDims(st: StructureType, override?: { w: number; h: number }): { w: number; h: number } {
    const fixed = getFixedMultiTileDims(st);
    if (fixed) return fixed;
    if (override) return override;
    if (isMultiTile2x2(st)) return { w: 2, h: 2 };
    return { w: 1, h: 1 };
  }

  function placeBuildingPatch(
    world: WorldState,
    ox: number,
    oy: number,
    st: StructureType,
    era: EraId,
    opts: {
      variant?: number;
      level?: 1 | 2 | 3;
      density?: ZoneDensity;
      powered?: boolean;
      size?: { w: number; h: number };
      archTheme?: DistrictArchTheme;
    } = {}
  ): { w: number; h: number } {
    const dims = resolveDims(st, opts.size);
    let districtId: number | null = null;
    if (opts.archTheme) {
      districtId = 1;
      world.districts = [
        {
          id: 1,
          civId: 1,
          name: 'Test District',
          color: '#d97706',
          specialization: 'general',
          policies: {
            highRiseBan: false,
            ecoDistrict: false,
            freeTransitPass: false,
            taxRelief: false,
          },
          archTheme: opts.archTheme,
        },
      ];
    }
    const isMulti = dims.w * dims.h > 1;
    for (let dy = 0; dy < dims.h; dy++) {
      for (let dx = 0; dx < dims.w; dx++) {
        const t = world.tiles[oy + dy][ox + dx];
        t.structure = st;
        t.structureEra = era;
        t.variant = opts.variant ?? 0;
        t.level = opts.level ?? 1;
        t.zoneDensity = opts.density ?? 1;
        t.buildProgress = 100;
        t.powered = opts.powered ?? true;
        t.missingUtility = 'none';
        t.plagueTimer = 0;
        t.onFire = 0;
        t.breached = false;
        t.blockaded = false;
        t.hp = 100;
        t.maxHp = 100;
        t.districtId = districtId;
        t.multiTileOrigin = isMulti ? { x: ox, y: oy } : null;
        t.multiTileSize = isMulti ? { w: dims.w, h: dims.h } : null;
      }
    }
    return dims;
  }

  function buildPatchChunk(world: WorldState, mesh: TerrainMeshCache): ChunkBatches {
    const batches = makeBatches();
    const ctx: ChunkBuildContext = {
      state: world,
      tiles: world.tiles,
      mesh,
      x0: CHUNK_X0,
      y0: CHUNK_Y0,
      x1: CHUNK_X1,
      y1: CHUNK_Y1,
      season: 'Summer',
      batches,
    };
    buildBuildingsChunk(ctx);
    return batches;
  }

  interface BatchSummary {
    triCount: number;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
    maxEmis: number;
    totalVerts: number;
  }

  function validateBatches(batches: ChunkBatches, label: string): BatchSummary {
    expect(batches.ground.vertexCount, `${label} ground batch should stay empty`).toBe(0);
    expect(batches.water.vertexCount, `${label} water batch should stay empty`).toBe(0);

    let triCount = 0;
    let totalVerts = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    let maxEmis = 0;

    let nonFiniteCount = 0;
    let outOfRangeColCount = 0;
    let badNormalCount = 0;
    let degenTriCount = 0;
    let badGeomBoundsCount = 0;

    for (const [bName, batch] of [
      ['solid', batches.solid],
      ['emissive', batches.emissive],
      ['glass', batches.glass],
      ['metal', batches.metal],
    ] as const) {
      if (batch.vertexCount === 0) continue;
      if (batch.pos.length % 9 !== 0 || batch.nor.length !== batch.pos.length || batch.col.length !== batch.pos.length || batch.emis.length !== batch.vertexCount) {
        throw new Error(`${label}.${bName} buffer length mismatch`);
      }

      const pos = batch.pos;
      const nor = batch.nor;
      const col = batch.col;
      const emis = batch.emis;
      totalVerts += batch.vertexCount;
      triCount += pos.length / 9;

      for (let i = 0; i < pos.length; i += 9) {
        for (let k = 0; k < 9; k++) {
          const pk = pos[i + k];
          const nk = nor[i + k];
          const ck = col[i + k];
          if (!Number.isFinite(pk) || !Number.isFinite(nk) || !Number.isFinite(ck)) nonFiniteCount++;
          if (ck < -1e-4 || ck > 1.001) outOfRangeColCount++;
        }
        for (let v = 0; v < 3; v++) {
          const vi = i + v * 3;
          const x = pos[vi];
          const y = pos[vi + 1];
          const z = pos[vi + 2];
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
          if (z < minZ) minZ = z;
          if (z > maxZ) maxZ = z;

          const nLen = Math.hypot(nor[vi], nor[vi + 1], nor[vi + 2]);
          if (nLen <= 0.99 || nLen >= 1.01) badNormalCount++;
        }

        const ax = pos[i], ay = pos[i + 1], az = pos[i + 2];
        const ux = pos[i + 3] - ax, uy = pos[i + 4] - ay, uz = pos[i + 5] - az;
        const vx = pos[i + 6] - ax, vy = pos[i + 7] - ay, vz = pos[i + 8] - az;
        const area2 = Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
        if (!(area2 > 1e-8)) degenTriCount++;
      }

      for (let i = 0; i < emis.length; i++) {
        const e = emis[i];
        if (!Number.isFinite(e)) nonFiniteCount++;
        if (e > maxEmis && !isSmokeEmis(e)) maxEmis = e;
      }

      const geom = batch.toGeometry();
      if (!geom || !Number.isFinite(geom.boundingBox?.min.y ?? NaN) || !Number.isFinite(geom.boundingSphere?.radius ?? NaN)) {
        badGeomBoundsCount++;
      }
      geom?.dispose();
    }

    expect(nonFiniteCount, `${label} finite buffers`).toBe(0);
    expect(outOfRangeColCount, `${label} col in [-1e-4, 1.001]`).toBe(0);
    expect(badNormalCount, `${label} unit normals`).toBe(0);
    expect(degenTriCount, `${label} non-degenerate tris`).toBe(0);
    expect(badGeomBoundsCount, `${label} toGeometry finite bounds`).toBe(0);

    return { triCount, minX, maxX, minY, maxY, minZ, maxZ, maxEmis, totalVerts };
  }

  function makeLotForKitTest(
    world: WorldState,
    mesh: TerrainMeshCache,
    tx: number,
    ty: number,
    theme: DistrictArchTheme,
    era: StyleEra = 4
  ): Lot {
    const t = world.tiles[ty][tx];
    const batches = makeBatches();
    const b = { s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal };
    const f = new Frame(b, tx + 0.5, ty + 0.5, t.elevation * ELEV_UNIT, 0);
    const waterWorld = waterWorldSides(world.tiles, tx, ty, 1, 1);
    const railWorld = railWorldSides(world.tiles, tx, ty, 1, 1);
    return {
      t,
      st: t.structure,
      tx,
      ty,
      w: 1,
      h: 1,
      y0: t.elevation * ELEV_UNIT,
      f,
      hu: 0.5,
      hv: 0.5,
      style: resolveStyle(theme, era),
      theme,
      level: t.level,
      density: 2,
      era,
      r: (salt: number) => hash01(tx, ty, salt),
      tiles: world.tiles,
      state: world,
      mesh,
      waterSides: localSides(waterWorld, 0),
      waterWorld,
      railSides: localSides(railWorld, 0),
      railWorld,
      lit: 0.7,
      abandoned: false,
      damaged: false,
      scorched: false,
      civCol: rgb('#3b82f6'),
      season: 'Summer',
    };
  }

  beforeAll(() => {
    baseWorld = new WorldState();
    for (let y = 0; y < baseWorld.tiles.length; y++) {
      const row = baseWorld.tiles[y];
      for (let x = 0; x < row.length; x++) {
        const t = row[x];
        t.terrain = 'grass';
        t.elevation = 1;
        t.structure = 'none';
        t.multiTileOrigin = null;
        t.multiTileSize = null;
      }
    }
    baseWorld.districts = [];
    baseWorld.markAllRenderDirty();
    baseMesh = new TerrainMeshCache();
    baseMesh.rebuildIfNeeded(baseWorld.tiles, baseWorld.renderDirtyVersion);
  });

  it('assertStructureCoverage partitions all 95 StructureTypes and materials3d exposes valid PBR singletons', () => {
    const counts = assertStructureCoverage();
    expect(counts).toEqual({
      total: 186, // +1 [feat-resource-deposits-fish-game] (hunting lodge), +1 [feat-resource-deposits-oil] (refinery), +1 [feat-resource-deposits-oil] (derrick), +5 tourism, +5 aviation, +11 city-gameplay-infra, +4 transit-engineering, +7 clean-tech-megaprojects, +8 living-waterfronts, +1 resource-deposits +1 war memorial
      building: 172, // +1 [feat-resource-deposits-fish-game] (hunting lodge), +1 [feat-resource-deposits-oil] (refinery)
      park: 1,
      transport: 12,
      empty: 1,
    });

    const builderKeys = Object.keys(BUILDING_BUILDERS);
    expect(builderKeys.length).toBe(172); // +1 [feat-resource-deposits-fish-game] (hunting lodge), +1 [feat-resource-deposits-oil], +1 [feat-resource-deposits-oil] (refinery)
    for (const [st, layer] of Object.entries(STRUCTURE_COVERAGE)) {
      if (layer === 'building') {
        expect(typeof BUILDING_BUILDERS[st as keyof typeof BUILDING_BUILDERS]).toBe('function');
      }
    }

    const std = getStdMaterial();
    const glass = getGlassMaterial();
    const metal = getMetalMaterial();
    const emis = getEmissiveMaterial();

    expect(std).toBe(getStdMaterial());
    expect(glass).toBe(getGlassMaterial());
    expect(metal).toBe(getMetalMaterial());
    expect(emis).toBe(getEmissiveMaterial());

    expect(std).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(glass).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(metal).toBeInstanceOf(THREE.MeshStandardMaterial);
    expect(emis).toBeInstanceOf(THREE.MeshStandardMaterial);

    expect(std.metalness).toBe(0);
    expect(std.roughness).toBeGreaterThan(0.75);
    expect(glass.roughness).toBeLessThan(0.25);
    expect(glass.metalness).toBeGreaterThan(0.3);
    expect(metal.metalness).toBeGreaterThan(0.45);
    expect(emis.roughness).toBeLessThan(0.7);
  });

  it('all 61 building types x eras 1..5 (plus variants & park) obey triangle budgets, grounding, and bounds', () => {
    const ox = 20;
    const oy = 20;
    const tileY0 = ELEV_UNIT;
    const eras: EraId[] = [1, 2, 3, 3, 3];
    const allBuildingTypes = Object.keys(BUILDING_BUILDERS) as (keyof typeof BUILDING_BUILDERS)[];

    for (const st of allBuildingTypes) {
      for (const era of eras) {
        resetPatch(baseWorld);
        const dims = placeBuildingPatch(baseWorld, ox, oy, st, era, { level: 2, variant: era % 3 });
        const batches = buildPatchChunk(baseWorld, baseMesh);
        const summary = validateBatches(batches, `${st}:era${era}`);

        expect(summary.triCount, `${st}:era${era} min tris`).toBeGreaterThanOrEqual(12);
        expect(summary.triCount, `${st}:era${era} max tris`).toBeLessThanOrEqual(25000);

        const localMinY = summary.minY - tileY0;
        if (st === 'aqueduct') {
          expect(localMinY, `${st}:era${era} minY`).toBeGreaterThanOrEqual(-0.07);
          expect(localMinY, `${st}:era${era} minY`).toBeLessThanOrEqual(0.01);
        } else if (
          st === 'cargo_seaport' ||
          st === 'poseidon_harbor' ||
          st === 'water_taxi_stop' ||
          st === 'seawall' ||
          st === 'flood_dam' ||
          st === 'cargo_quay' ||
          st === 'cruise_pier'
        ) {
          expect(localMinY, `${st}:era${era} minY`).toBeGreaterThanOrEqual(-ELEV_UNIT - 0.17);
        } else {
          expect(localMinY, `${st}:era${era} minY`).toBeGreaterThanOrEqual(-0.005);
          expect(localMinY, `${st}:era${era} minY`).toBeLessThanOrEqual(0.05);
        }

        if (st === 'cargo_seaport' || st === 'gantry_crane') {
          const berthRot = resolveBuildingPlacementRot(baseWorld.tiles, st, ox, oy, dims.w, dims.h, null);
          expect(summary.minX, `${st}:era${era} minX`).toBeGreaterThanOrEqual(ox - 0.06);
          expect(summary.maxX, `${st}:era${era} maxX`).toBeLessThanOrEqual(ox + dims.w + (berthRot === 1 ? 0.39 : 0.08));
          expect(summary.minZ, `${st}:era${era} minZ`).toBeGreaterThanOrEqual(oy - 0.06);
          expect(summary.maxZ, `${st}:era${era} maxZ`).toBeLessThanOrEqual(oy + dims.h + (berthRot === 0 ? 0.39 : 0.08));
        } else {
          expect(summary.minX, `${st}:era${era} minX`).toBeGreaterThanOrEqual(ox - 0.02);
          expect(summary.maxX, `${st}:era${era} maxX`).toBeLessThanOrEqual(ox + dims.w + 0.02);
          expect(summary.minZ, `${st}:era${era} minZ`).toBeGreaterThanOrEqual(oy - 0.02);
          expect(summary.maxZ, `${st}:era${era} maxZ`).toBeLessThanOrEqual(oy + dims.h + 0.02);
        }
      }
    }

    // Also verify all 4 park variants (0..3)
    for (let variant = 0; variant < 4; variant++) {
      resetPatch(baseWorld);
      placeBuildingPatch(baseWorld, ox, oy, 'park', 3, { variant });
      const batches = buildPatchChunk(baseWorld, baseMesh);
      const summary = validateBatches(batches, `park:v${variant}`);
      expect(summary.triCount).toBeGreaterThanOrEqual(12);
      expect(summary.triCount).toBeLessThanOrEqual(25000);
      expect(summary.minY - tileY0).toBeGreaterThanOrEqual(-0.005);
      expect(summary.minX).toBeGreaterThanOrEqual(ox - 0.02);
      expect(summary.maxX).toBeLessThanOrEqual(ox + 1.02);
      expect(summary.minZ).toBeGreaterThanOrEqual(oy - 0.02);
      expect(summary.maxZ).toBeLessThanOrEqual(oy + 1.02);
    }

    // Representative rotation sweep across 0..3 via adjacent road orientations
    for (const st of ['house', 'bank', 'town_hall', 'factory'] as const) {
      for (const [rdx, rdy] of [
        [0, 1],
        [1, 0],
        [0, -1],
        [-1, 0],
      ] as const) {
        resetPatch(baseWorld);
        baseWorld.tiles[oy + rdy][ox + rdx].structure = 'road';
        placeBuildingPatch(baseWorld, ox, oy, st, 3, { level: 2, variant: 1 });
        const batches = buildPatchChunk(baseWorld, baseMesh);
        const summary = validateBatches(batches, `${st}:rot(${rdx},${rdy})`);
        expect(summary.minY - tileY0).toBeGreaterThanOrEqual(-0.005);
        expect(summary.minX).toBeGreaterThanOrEqual(ox - 0.02);
        expect(summary.maxX).toBeLessThanOrEqual(ox + 1.02);
        expect(summary.minZ).toBeGreaterThanOrEqual(oy - 0.02);
        expect(summary.maxZ).toBeLessThanOrEqual(oy + 1.02);
      }
    }
  });

  it('enforces dark-lot lit=0 zero-emissive invariant across all 61 buildings and powered emissive on lit buildings', () => {
    const ox = 20;
    const oy = 20;
    const allBuildingTypes = Object.keys(BUILDING_BUILDERS) as (keyof typeof BUILDING_BUILDERS)[];

    for (const era of [1, 4] as EraId[]) {
      for (const st of allBuildingTypes) {
        resetPatch(baseWorld);
        placeBuildingPatch(baseWorld, ox, oy, st, era, { level: 2, powered: false });
        const batches = buildPatchChunk(baseWorld, baseMesh);
        const summary = validateBatches(batches, `dark:${st}:era${era}`);
        expect(summary.maxEmis, `dark ${st}:era${era} maxEmis`).toBe(0);
        // smoke puffs live in the emissive batch (so the chunk shader can animate them), which turns the flag on
        const smokeOnly = batches.emissive.emis.length > 0 && Array.from(batches.emissive.emis).every((e) => isSmokeEmis(e));
        expect(batches.emissive.useEmis || smokeOnly, `dark ${st}:era${era} useEmis`).toBe(smokeOnly);
      }
    }

    for (const st of ['house', 'office_tower', 'town_hall', 'hospital', 'grand_central', 'stadium', 'wonder'] as const) {
      resetPatch(baseWorld);
      placeBuildingPatch(baseWorld, ox, oy, st, 3, { level: 3, powered: true });
      const batches = buildPatchChunk(baseWorld, baseMesh);
      const summary = validateBatches(batches, `lit:${st}`);
      expect(summary.maxEmis, `powered ${st} emits`).toBeGreaterThan(0);
      expect(batches.emissive.useEmis || batches.glass.useEmis, `powered ${st} useEmis`).toBe(true);
    }
  });

  it('lotMaterialKind, lotWalls, and glassAllowed produce valid palettes and prevent adjacent glass-on-glass towers', () => {
    const themes: DistrictArchTheme[] = [
      'auto_era',
      'classical_mediterranean',
      'brick_art_deco',
      'glass_metropolis',
      'living_pantheon',
    ];
    const validKinds = new Set(['brick', 'limestone', 'brownstone', 'glass', 'painted', 'concrete']);

    for (const theme of themes) {
      resetPatch(baseWorld);
      placeBuildingPatch(baseWorld, 20, 20, 'office_tower', 3, { archTheme: theme });
      const lot = makeLotForKitTest(baseWorld, baseMesh, 20, 20, theme, 4);
      const kind = lotMaterialKind(lot);
      expect(validKinds.has(kind)).toBe(true);
      const { wall, trim } = lotWalls(lot, kind);
      for (const c of [...wall, ...trim]) {
        expect(Number.isFinite(c)).toBe(true);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
      }
    }

    // Find an earlier-ordered coordinate that rolls 'glass' under glass_metropolis and test adjacent neighbor
    resetPatch(baseWorld);
    let glassX = -1;
    let glassY = -1;
    for (let y = 18; y <= 26 && glassX < 0; y++) {
      for (let x = 18; x <= 26; x++) {
        resetPatch(baseWorld);
        placeBuildingPatch(baseWorld, x, y, 'office_tower', 3, { archTheme: 'glass_metropolis' });
        const probeLot = makeLotForKitTest(baseWorld, baseMesh, x, y, 'glass_metropolis', 5);
        if (lotMaterialKind(probeLot) === 'glass') {
          glassX = x;
          glassY = y;
          break;
        }
      }
    }
    expect(glassX).toBeGreaterThanOrEqual(18);

    resetPatch(baseWorld);
    placeBuildingPatch(baseWorld, glassX, glassY, 'office_tower', 3, { archTheme: 'glass_metropolis' });
    placeBuildingPatch(baseWorld, glassX + 1, glassY, 'office_tower', 3, { archTheme: 'glass_metropolis' });
    const earlierLot = makeLotForKitTest(baseWorld, baseMesh, glassX, glassY, 'glass_metropolis', 5);
    const laterLot = makeLotForKitTest(baseWorld, baseMesh, glassX + 1, glassY, 'glass_metropolis', 5);
    expect(lotMaterialKind(earlierLot)).toBe('glass');
    expect(glassAllowed(laterLot)).toBe(false);
    expect(lotMaterialKind(laterLot)).not.toBe('glass');
  });

  it('apartment and office_tower generate distinct architectural silhouettes across deterministic coordinates', () => {
    const tileY0 = ELEV_UNIT;

    // Office tower 4 archetypes in chunk (1,1) under brick_art_deco
    const officeCoords: Array<[number, number, string]> = [
      [18, 18, 'chamfered'],
      [18, 22, 'L-shape'],
      [18, 19, 'U-shape'],
      [18, 20, 'offset-terrace'],
    ];
    const officeVerts: number[] = [];

    for (const [tx, ty, tag] of officeCoords) {
      resetPatch(baseWorld);
      placeBuildingPatch(baseWorld, tx, ty, 'office_tower', 3, {
        level: 3,
        density: 3,
        archTheme: 'brick_art_deco',
      });
      const batches = buildPatchChunk(baseWorld, baseMesh);
      const summary = validateBatches(batches, `office:${tag}`);
      officeVerts.push(summary.totalVerts);

      const pos = batches.solid.pos;
      const nor = batches.solid.nor;
      const col = batches.solid.col;
      const rot = frontRot(baseWorld.tiles, tx, ty, 1, 1);
      const frame = new Frame({ s: batches.solid, e: batches.emissive, g: batches.glass, m: batches.metal }, tx + 0.5, ty + 0.5, tileY0, rot);
      const toLocal = (wx: number, wz: number): [number, number] => {
        const dx = wx - frame.cx;
        const dz = wz - frame.cz;
        return [dx * frame.Ux + dz * frame.Uz, dx * frame.Vx + dz * frame.Vz];
      };

      if (tag === 'chamfered') {
        let diagCount = 0;
        for (let i = 0; i < pos.length; i += 3) {
          if (pos[i + 1] > tileY0 + 0.25) {
            const nx = Math.abs(nor[i]);
            const ny = Math.abs(nor[i + 1]);
            const nz = Math.abs(nor[i + 2]);
            if (ny < 0.05 && Math.abs(nx - Math.SQRT1_2) < 0.05 && Math.abs(nz - Math.SQRT1_2) < 0.05) {
              diagCount++;
            }
          }
        }
        expect(diagCount, 'chamfered office_tower emits 45-degree diagonal shaft normals').toBeGreaterThan(0);
      } else if (tag === 'L-shape') {
        let qPosCount = 0;
        let qOppMaxY = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          const [u, v] = toLocal(pos[i], pos[i + 2]);
          const y = pos[i + 1];
          // Corner plaza has a small decorative tree (<0.48), zero structural wing mass above 0.48
          if (u > 0.12 && v > 0.12 && y > tileY0 + 0.48) qPosCount++;
          if (u < -0.1 && v < -0.1 && y > qOppMaxY) qOppMaxY = y;
        }
        expect(qPosCount, 'L-shape open corner plaza has zero tower mass above 0.48').toBe(0);
        expect(qOppMaxY - tileY0, 'L-shape main wing rises tall').toBeGreaterThan(0.6);
      } else if (tag === 'U-shape') {
        let centerNotchHigh = 0;
        let leftWingMaxY = -Infinity;
        let rightWingMaxY = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          const [u, v] = toLocal(pos[i], pos[i + 2]);
          const y = pos[i + 1];
          if (Math.abs(u) < 0.11 && v > 0.12 && y > tileY0 + 0.15) centerNotchHigh++;
          if (u < -0.2 && y > leftWingMaxY) leftWingMaxY = y;
          if (u > 0.2 && y > rightWingMaxY) rightWingMaxY = y;
        }
        expect(centerNotchHigh, 'U-shape forecourt notch open above 0.15').toBe(0);
        expect(leftWingMaxY - tileY0).toBeGreaterThan(0.2);
        expect(rightWingMaxY - tileY0).toBeGreaterThan(0.2);
      } else if (tag === 'offset-terrace') {
        let greenFrontTerrace = 0;
        let backMaxY = -Infinity;
        for (let i = 0; i < pos.length; i += 3) {
          const [, v] = toLocal(pos[i], pos[i + 2]);
          const y = pos[i + 1];
          if (v > 0.25 && col[i + 1] > col[i] + 0.04 && col[i + 1] > col[i + 2] + 0.04) {
            greenFrontTerrace++;
          }
          if (v < -0.05 && y > backMaxY) backMaxY = y;
        }
        expect(greenFrontTerrace, 'offset-terrace emits green roofGarden on front podium').toBeGreaterThan(0);
        expect(backMaxY - tileY0).toBeGreaterThan(0.6);
      }
    }
    expect(new Set(officeVerts).size).toBe(4);

    // Apartment silhouettes: 2x2 courtyard insula (18,22), 1x1 L-shape (20,18), 1x1 vs 2x2 U/H-shape (20,22), 2x2 chamfered (21,27)
    resetPatch(baseWorld);
    placeBuildingPatch(baseWorld, 18, 22, 'apartment', 3, {
      level: 3,
      density: 3,
      size: { w: 2, h: 2 },
      archTheme: 'brick_art_deco',
    });
    const aptCourtyard = buildPatchChunk(baseWorld, baseMesh);
    const aptCourtyardSum = validateBatches(aptCourtyard, 'apt:2x2_courtyard');
    let centerHighVerts = 0;
    for (let i = 0; i < aptCourtyard.solid.pos.length; i += 3) {
      const u = aptCourtyard.solid.pos[i] - 19;
      const y = aptCourtyard.solid.pos[i + 1];
      const v = aptCourtyard.solid.pos[i + 2] - 23;
      if (Math.abs(u) < 0.22 && Math.abs(v) < 0.22 && y > tileY0 + 0.15) centerHighVerts++;
    }
    let fountainWaterVerts = 0;
    for (let i = 0; i < aptCourtyard.glass.pos.length; i += 3) {
      const u = aptCourtyard.glass.pos[i] - 19;
      const v = aptCourtyard.glass.pos[i + 2] - 23;
      if (Math.abs(u) < 0.25 && Math.abs(v) < 0.25) fountainWaterVerts++;
    }
    expect(centerHighVerts, '2x2 courtyard center stays open above 0.15').toBe(0);
    expect(fountainWaterVerts, '2x2 courtyard emits central fountain water').toBeGreaterThan(0);

    resetPatch(baseWorld);
    placeBuildingPatch(baseWorld, 20, 18, 'apartment', 3, {
      level: 3,
      density: 3,
      archTheme: 'brick_art_deco',
    });
    const aptL = buildPatchChunk(baseWorld, baseMesh);
    const aptLSum = validateBatches(aptL, 'apt:1x1_L');

    resetPatch(baseWorld);
    placeBuildingPatch(baseWorld, 20, 22, 'apartment', 3, {
      level: 3,
      density: 3,
      archTheme: 'brick_art_deco',
    });
    const aptU = buildPatchChunk(baseWorld, baseMesh);
    const aptUSum = validateBatches(aptU, 'apt:1x1_U');
    const aptURot = frontRot(baseWorld.tiles, 20, 22, 1, 1);
    const aptUFrame = new Frame(
      { s: aptU.solid, e: aptU.emissive, g: aptU.glass, m: aptU.metal },
      20.5,
      22.5,
      tileY0,
      aptURot
    );
    let uCenterHigh = 0;
    for (let i = 0; i < aptU.solid.pos.length; i += 3) {
      const dx = aptU.solid.pos[i] - aptUFrame.cx;
      const dz = aptU.solid.pos[i + 2] - aptUFrame.cz;
      const u = dx * aptUFrame.Ux + dz * aptUFrame.Uz;
      const v = dx * aptUFrame.Vx + dz * aptUFrame.Vz;
      const y = aptU.solid.pos[i + 1];
      if (Math.abs(u) < 0.1 && v > 0.26 && y > tileY0 + 0.15) uCenterHigh++;
    }
    expect(uCenterHigh, '1x1 H-shape apartment front-center recess stays open').toBe(0);

    resetPatch(baseWorld);
    placeBuildingPatch(baseWorld, 20, 22, 'apartment', 3, {
      level: 3,
      density: 3,
      size: { w: 2, h: 2 },
      archTheme: 'brick_art_deco',
    });
    const aptH = buildPatchChunk(baseWorld, baseMesh);
    const aptHSum = validateBatches(aptH, 'apt:2x2_H');

    resetPatch(baseWorld);
    // Seed dense office_tower neighbors just outside chunk (1,1) (y=32..34) so coreFactor raises fl >= 6
    for (let ny = 32; ny <= 34; ny++) {
      for (let nx = 18; nx <= 25; nx++) {
        baseWorld.tiles[ny][nx].structure = 'office_tower';
      }
    }
    placeBuildingPatch(baseWorld, 21, 27, 'apartment', 3, {
      level: 3,
      density: 3,
      size: { w: 2, h: 2 },
      archTheme: 'brick_art_deco',
    });
    const aptChamfer = buildPatchChunk(baseWorld, baseMesh);
    resetPatch(baseWorld, 18, 32, 25, 34);
    const aptChamferSum = validateBatches(aptChamfer, 'apt:2x2_chamfer');
    let aptDiagCount = 0;
    for (let i = 0; i < aptChamfer.solid.pos.length; i += 3) {
      if (aptChamfer.solid.pos[i + 1] > tileY0 + 0.25) {
        const nx = Math.abs(aptChamfer.solid.nor[i]);
        const ny = Math.abs(aptChamfer.solid.nor[i + 1]);
        const nz = Math.abs(aptChamfer.solid.nor[i + 2]);
        if (ny < 0.05 && Math.abs(nx - Math.SQRT1_2) < 0.05 && Math.abs(nz - Math.SQRT1_2) < 0.05) {
          aptDiagCount++;
        }
      }
    }
    expect(aptDiagCount, '2x2 chamfered apartment emits 45-degree diagonal normals').toBeGreaterThan(0);
    expect(
      new Set([
        aptCourtyardSum.totalVerts,
        aptLSum.totalVerts,
        aptUSum.totalVerts,
        aptHSum.totalVerts,
        aptChamferSum.totalVerts,
      ]).size
    ).toBe(5);
  });

  it('quay, dock, ferry_terminal, sea_fort, and aqueduct emit coastal/water/slope detail geometry cleanly', () => {
    const world = new WorldState();
    for (let y = 0; y < world.tiles.length; y++) {
      const row = world.tiles[y];
      for (let x = 0; x < row.length; x++) {
        row[x].terrain = 'grass';
        row[x].elevation = 1;
        row[x].structure = 'none';
        row[x].multiTileOrigin = null;
        row[x].multiTileSize = null;
      }
    }
    const mesh = new TerrainMeshCache();
    const tileY0 = ELEV_UNIT;

    const buildCoastalCase = (st: 'quay' | 'dock' | 'ferry_terminal', tx: number, ty: number, withWater: boolean) => {
      resetPatch(world, 17, 17, 26, 26, 'grass', 1);
      if (withWater) {
        world.tiles[ty + 1][tx].terrain = 'water';
        world.tiles[ty + 1][tx].elevation = 0;
      }
      placeBuildingPatch(world, tx, ty, st, 3);
      world.markTileDirty(tx, ty);
      world.markTileDirty(tx, ty + 1);
      mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
      const batches = buildPatchChunk(world, mesh);
      return { batches, summary: validateBatches(batches, `${st}:${withWater ? 'coastal' : 'land'}`) };
    };

    // Quay coastal vs land-locked
    const quayLand = buildCoastalCase('quay', 22, 20, false);
    const quayCoast = buildCoastalCase('quay', 22, 20, true);
    expect(quayLand.summary.minY - tileY0).toBeGreaterThanOrEqual(-0.005);
    expect(quayLand.summary.maxZ).toBeLessThanOrEqual(21.02);
    expect(quayCoast.summary.minY - tileY0).toBeLessThan(-ELEV_UNIT);
    expect(quayCoast.summary.maxZ).toBeGreaterThan(21.02);
    expect(quayCoast.batches.metal.vertexCount).toBeGreaterThan(quayLand.batches.metal.vertexCount);

    // Dock coastal vs land-locked
    const dockLand = buildCoastalCase('dock', 20, 20, false);
    const dockCoast = buildCoastalCase('dock', 20, 20, true);
    expect(dockLand.summary.minY - tileY0).toBeGreaterThanOrEqual(-0.005);
    expect(dockLand.summary.maxZ).toBeLessThanOrEqual(21.01);
    expect(dockLand.batches.metal.vertexCount).toBeGreaterThan(0);
    expect(dockCoast.summary.minY - tileY0).toBeLessThan(-ELEV_UNIT);
    expect(dockCoast.summary.maxZ).toBeGreaterThan(21.45);
    expect(dockCoast.summary.totalVerts).toBeGreaterThan(dockLand.summary.totalVerts);

    // Ferry terminal coastal vs land-locked + distinct from dock
    const ferryLand = buildCoastalCase('ferry_terminal', 20, 20, false);
    const ferryCoast = buildCoastalCase('ferry_terminal', 20, 20, true);
    expect(ferryLand.summary.minY - tileY0).toBeGreaterThanOrEqual(-0.005);
    expect(ferryLand.summary.maxZ).toBeLessThanOrEqual(21.01);
    expect(ferryLand.batches.metal.vertexCount).toBeGreaterThan(dockLand.batches.metal.vertexCount);
    expect(ferryCoast.summary.minY - tileY0).toBeLessThan(-ELEV_UNIT);
    expect(ferryCoast.summary.maxZ).toBeGreaterThan(21.45);
    expect(ferryCoast.summary.totalVerts).toBeGreaterThan(ferryLand.summary.totalVerts);
    expect(ferryCoast.summary.totalVerts).not.toBe(dockCoast.summary.totalVerts);

    // sea_fort on water vs land
    resetPatch(world, 17, 17, 26, 26, 'grass', 1);
    placeBuildingPatch(world, 20, 20, 'sea_fort', 3);
    world.markTileDirty(20, 20);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const seaFortLand = validateBatches(buildPatchChunk(world, mesh), 'sea_fort:land');
    expect(seaFortLand.minY - tileY0).toBeGreaterThanOrEqual(-0.005);

    resetPatch(world, 17, 17, 26, 26, 'water', 0);
    placeBuildingPatch(world, 20, 20, 'sea_fort', 3);
    world.tiles[20][20].terrain = 'water';
    world.tiles[20][20].elevation = 0;
    world.markTileDirty(20, 20);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const seaFortWater = validateBatches(buildPatchChunk(world, mesh), 'sea_fort:water');
    expect(seaFortWater.minY).toBeLessThan(-0.15);

    // aqueduct on sloped hill
    resetPatch(world, 17, 17, 26, 26, 'grass', 1);
    world.tiles[20][20].terrain = 'hill';
    world.tiles[20][20].elevation = 2;
    placeBuildingPatch(world, 20, 20, 'aqueduct', 2);
    world.markTileDirty(20, 20);
    world.markTileDirty(20, 21);
    mesh.rebuildIfNeeded(world.tiles, world.renderDirtyVersion);
    const aqSlope = validateBatches(buildPatchChunk(world, mesh), 'aqueduct:slope');
    expect(aqSlope.minY - 2 * ELEV_UNIT).toBeLessThan(-0.07);
  });
});
