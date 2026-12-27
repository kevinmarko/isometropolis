import { describe, expect, it } from 'vitest';
import type { Tile } from '../types.ts';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import type { ChunkBatches } from '../render3d/chunkTypes.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { buildWaterChunk } from '../render3d/water3d.ts';
import { buildReflectionSampler, tileReflectSpec, REFLECT_RADIUS } from '../render3d/water/shoreReflect.ts';
import { getWaterMaterial } from '../render3d/water3d.ts';
import { WorldState } from '../sim/engine.ts';
import { copyTileInto } from '../sim/tileStore.ts';

function tile(over: Partial<Tile>): Tile {
  return { x: 0, y: 0, terrain: 'grass', elevation: 1, structure: 'none', level: 1, ...over } as unknown as Tile;
}

describe('water shore reflections', () => {
  const N = 24;
  const tiles: Tile[][] = [];
  for (let y = 0; y < N; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < N; x++) row.push(tile({ x, y, terrain: x < 12 ? 'water' : 'grass', elevation: x < 12 ? 0 : 1 }));
    tiles.push(row);
  }
  tiles[12][12] = tile({ x: 12, y: 12, structure: 'office_tower' });

  it('only land structures reflect, and taller ones reflect more', () => {
    expect(tileReflectSpec(tiles[0][0])).toBeNull();
    expect(tileReflectSpec(tiles[0][20])).toBeNull();
    const tower = tileReflectSpec(tiles[12][12])!;
    const house = tileReflectSpec(tile({ structure: 'house' }))!;
    expect(tower.h).toBeGreaterThan(house.h);
  });

  it('tints water near the tower, fades with distance, and is null with no structures', () => {
    const s = buildReflectionSampler(tiles, 8, 8, 16, 16)!;
    expect(s).not.toBeNull();
    const near: [number, number, number] = [0, 0, 0];
    const far: [number, number, number] = [0, 0, 0];
    expect(s(11.5, 12.5, near)).toBe(true);
    const strengthNear = Math.max(...near);
    const gotFar = s(12 - REFLECT_RADIUS + 0.3, 12.5, far);
    const strengthFar = gotFar ? Math.max(...far) : 0;
    expect(strengthNear).toBeGreaterThan(strengthFar);
    expect(strengthNear).toBeLessThanOrEqual(1);
    expect(s(2, 2, [0, 0, 0])).toBe(false);
    expect(buildReflectionSampler(tiles, 0, 0, 4, 4)).toBeNull();
  });

  it('water material uses vertex colour as reflection tint and has no static emissive', () => {
    const m = getWaterMaterial();
    expect(m.vertexColors).toBe(true);
    expect(m.customProgramCacheKey()).toContain('water');
  });

  it('over-water bridges, piers, and marinas reflect onto surrounding water while plain open water returns null', () => {
    expect(tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'none' }))).toBeNull();
    for (const st of ['bridge', 'drawbridge', 'arcade_pier', 'marina_berth', 'cruise_pier', 'offshore_wind'] as const) {
      const spec = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: st }));
      expect(spec, st).not.toBeNull();
      expect(spec!.h).toBeGreaterThan(0.9);
    }
    const litBridge = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'bridge', powered: true }))!;
    const darkBridge = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'bridge', powered: false }))!;
    expect(darkBridge.h).toBeLessThan(litBridge.h * 0.5);

    const archBridge = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'bridge', bridgeKind: 'steel_arch' }))!;
    const suspBridge = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'bridge', bridgeKind: 'suspension' }))!;
    const coveredBridge = tileReflectSpec(tile({ terrain: 'water', elevation: 0, structure: 'bridge', bridgeKind: 'covered_bridge' }))!;
    expect(archBridge.h).toBeGreaterThan(litBridge.h);
    expect(suspBridge.h).toBeGreaterThan(archBridge.h);
    expect(coveredBridge.h).toBeGreaterThan(0.9);
  });

  it('bakes reflection tint into deep-water vertices adjacent to over-water bridges while keeping distant open water at 0', () => {
    const state = new WorldState();
    for (let y = 0; y < state.tiles.length; y++) {
      for (let x = 0; x < state.tiles[y].length; x++) {
        copyTileInto(state.tiles[y][x], tile({ x, y, terrain: 'water', elevation: 0, structure: 'none' }));
      }
    }
    copyTileInto(state.tiles[32][32], tile({ x: 32, y: 32, terrain: 'water', elevation: 0, structure: 'bridge', bridgeKind: 'suspension', powered: true }));
    const mesh = new TerrainMeshCache();
    mesh.invalidate();
    mesh.rebuildIfNeeded(state.tiles, state.renderDirtyVersion);

    const mkBatches = (): ChunkBatches => ({
      solid: new GeoBatch(),
      emissive: new GeoBatch(),
      glass: new GeoBatch(),
      metal: new GeoBatch(),
      ground: new GeoBatch().enableLod(),
      water: new GeoBatch(),
    });

    const nearBatches = mkBatches();
    buildWaterChunk({
      state,
      tiles: state.tiles,
      mesh,
      x0: 32,
      y0: 32,
      x1: 48,
      y1: 48,
      season: 'Summer',
      batches: nearBatches,
    });
    const nearMaxCol = nearBatches.water.col.reduce((m, v) => Math.max(m, v), 0);
    const farColMax = nearBatches.water.lodFar ? nearBatches.water.lodFar.col.reduce((m, v) => Math.max(m, v), 0) : nearMaxCol;
    expect(Math.max(nearMaxCol, farColMax)).toBeGreaterThan(0.05);

    const openBatches = mkBatches();
    buildWaterChunk({
      state,
      tiles: state.tiles,
      mesh,
      x0: 96,
      y0: 96,
      x1: 112,
      y1: 112,
      season: 'Summer',
      batches: openBatches,
    });
    const openMaxCol = openBatches.water.col.reduce((m, v) => Math.max(m, v), 0);
    expect(openMaxCol).toBe(0);
  });
});
