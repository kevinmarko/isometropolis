import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { isSmokeEmis } from '../render3d/smoke.ts';
import { buildTerrainChunk, terrainFeatureStats } from '../render3d/terrain3d.ts';
import { getWaterClimateState, setWaterClimate } from '../render3d/water3d.ts';
import { WorldState } from '../sim/engine.ts';

function buildVolcanicMapChunks(w: WorldState): { steamVerts: number; glassVerts: number } {
  const mesh = new TerrainMeshCache();
  mesh.invalidate();
  mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
  let steamVerts = 0;
  let glassVerts = 0;
  // Build chunks near map center (caldera rim & crater floor)
  for (let cy = 5; cy <= 10; cy++) {
    for (let cx = 5; cx <= 10; cx++) {
      const batches = {
        solid: new GeoBatch(),
        emissive: new GeoBatch(),
        glass: new GeoBatch(),
        metal: new GeoBatch(),
        ground: new GeoBatch(),
        water: new GeoBatch(),
      };
      buildTerrainChunk({
        state: w,
        tiles: w.tiles,
        mesh,
        x0: cx * CHUNK,
        y0: cy * CHUNK,
        x1: (cx + 1) * CHUNK,
        y1: (cy + 1) * CHUNK,
        season: 'Summer',
        batches,
      });
      for (const e of batches.emissive.emis) {
        if (isSmokeEmis(e)) steamVerts++;
      }
      glassVerts += batches.glass.pos.length;
    }
  }
  return { steamVerts, glassVerts };
}

describe('Underwater Reefs & Natural Setpieces', () => {
  it('boosts glowing coral reefs on Emerald Atoll and Tropical climates', () => {
    setWaterClimate('temperate', 'atoll_lagoon', 2026);
    const atoll = getWaterClimateState();
    expect(atoll.reefBoost).toBe(1.0);

    setWaterClimate('tropical', 'living_pantheon', 77);
    expect(getWaterClimateState().reefBoost).toBe(1.0);

    setWaterClimate('nordic', 'alpine_fjord', 77);
    expect(getWaterClimateState().reefBoost).toBe(0);
  });

  it('emits geothermal steam vents and rising GPU steam plumes on Caldera of Fire', () => {
    const before = terrainFeatureStats().geothermalVents;
    const caldera = new WorldState('volcanic_caldera', 2026);
    const res = buildVolcanicMapChunks(caldera);
    const after = terrainFeatureStats().geothermalVents;

    expect(after - before).toBeGreaterThan(5);
    expect(res.steamVerts).toBeGreaterThan(0);
    expect(res.glassVerts).toBeGreaterThan(0);
  });
});
