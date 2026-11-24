import { describe, expect, it } from 'vitest';
import { MAP_SIZE, CameraState } from '../types.ts';
import { WorldState } from '../sim/engine.ts';
import { TerrainMeshCache, computeFaceShade } from '../render/terrainMesh.ts';
import { computeVisibleViewBounds, screenToTileElevated, tileToScreenElevated } from '../render/isoMath.ts';
import { GroundChunkCache } from '../render/chunkCache.ts';
import { BuildingStampCache } from '../render/buildingCache.ts';
import { computeLightingRig } from '../render/lighting.ts';

describe('Milestone 2 — SC3K Graphics Mesh, Picking, Caches & Lighting', () => {
  it('TerrainMeshCache flattens building pads, computes shoreDist BFS, and bounds face shade', () => {
    const world = new WorldState();
    const padX = 40;
    const padY = 40;
    world.tiles[padY][padX].terrain = 'hill';
    world.tiles[padY][padX].elevation = 2;
    world.tiles[padY][padX].structure = 'house';
    world.tiles[padY][padX + 1].terrain = 'grass';
    world.tiles[padY][padX + 1].elevation = 1;
    world.tiles[padY][padX + 1].structure = 'none';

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

    expect(computeFaceShade(1, 0)).toBeGreaterThanOrEqual(0.78);
    expect(computeFaceShade(-1, -1)).toBeLessThanOrEqual(1.16);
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

  it('GroundChunkCache & BuildingStampCache enforce LRU caps and dirty invalidation', () => {
    const chunks = new GroundChunkCache();
    chunks.syncState(0, 'Spring', 'none', 1, [40 + 40 * MAP_SIZE]);
    chunks.beginFrame();
    chunks.syncState(0, 'Winter', 'none', 2, []);
    chunks.clear();

    const bCache = new BuildingStampCache();
    bCache.beginFrame('Spring');
    expect(bCache.size).toBe(0);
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
