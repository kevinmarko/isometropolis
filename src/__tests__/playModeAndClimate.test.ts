import { describe, expect, it } from 'vitest';
import { TerrainMeshCache } from '../render/terrainMesh.ts';
import { GeoBatch } from '../render3d/geoKit.ts';
import { CHUNK } from '../render3d/coords3d.ts';
import { buildTerrainChunk } from '../render3d/terrain3d.ts';
import { buildVegetationChunk } from '../render3d/vegetation3d.ts';
import {
  WORLD_CLIMATE_ORDER,
  defaultClimateForPreset,
  normalizeWorldClimate,
} from '../sim/climates.ts';
import { WorldState } from '../sim/engine.ts';
import { createWorldMap } from '../sim/mapGen.ts';
import { previewPixels } from '../sim/mapPresetInfo.ts';
import {
  formatSetupSummary,
  getNewWorldSetup,
  renderPlayModePickerHtml,
  setNewWorldSetup,
  toWorldOptions,
} from '../ui/newWorldSetup.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

describe('Prominent Play Mode Picker & WorldOptions', () => {
  it('supports Solo City Builder, Peaceful (No Raids), Sandbox, and Starting Age I/II/III', () => {
    const soloModern = new WorldState('atoll_lagoon', 4242, false, {
      rivals: false,
      peaceful: true,
      sandbox: true,
      startingAge: 3,
      climate: 'tropical',
    });

    expect(soloModern.civs).toHaveLength(1);
    expect(soloModern.civs[0].id).toBe(soloModern.chosenCivId);
    expect(soloModern.civs[0].era).toBe(3);
    expect(soloModern.civs[0].gold).toBeGreaterThanOrEqual(50_000);
    expect(soloModern.infiniteMana).toBe(true);
    expect(soloModern.warfarePacingMode).toBe('peaceful_builder');
    expect(soloModern.crisisSettings.raids).toBe(false);
    expect(soloModern.crisisSettings.aiWars).toBe(false);
    expect(soloModern.climate).toBe('tropical');
    expect(soloModern.mapPreset).toBe('atoll_lagoon');

    // Starter buildings & road style reflect Age III Metropolis
    const cap = soloModern.civs[0].capital!;
    expect(soloModern.tiles[cap.y][cap.x].structureEra).toBe(3);
    expect(soloModern.tiles[cap.y][cap.x + 1].structure).toBe('road');
    expect(soloModern.tiles[cap.y][cap.x + 1].roadStyle).toBe('street');

    // Age II starter test
    const kingdomWorld = new WorldState('twin_peninsula', 4243, false, {
      rivals: true,
      startingAge: 2,
      climate: 'mediterranean',
    });
    expect(kingdomWorld.civs).toHaveLength(3);
    expect(kingdomWorld.civs.every((c) => c.era === 2)).toBe(true);
    expect(kingdomWorld.climate).toBe('mediterranean');
  });

  it('renders play mode picker HTML with Solo vs 3 Rival Realms, Peaceful, Sandbox, and Age pills', () => {
    const prev = getNewWorldSetup();
    try {
      const updated = setNewWorldSetup({
        rivals: false,
        peaceful: true,
        sandbox: true,
        startingAge: 3,
      });
      const html = renderPlayModePickerHtml('test', updated);
      expect(html).toContain('Solo City Builder');
      expect(html).toContain('3 Rival Realms');
      expect(html).toContain('Peaceful (No Raids)');
      expect(html).toContain('Sandbox / Unlimited Funds');
      expect(html).toContain('III · Metropolis');
      expect(formatSetupSummary(updated, 'tropical')).toContain('Tropical Biome');

      const opts = toWorldOptions(updated, { climate: 'arid' });
      expect(opts.rivals).toBe(false);
      expect(opts.peaceful).toBe(true);
      expect(opts.sandbox).toBe(true);
      expect(opts.startingAge).toBe(3);
      expect(opts.climate).toBe('arid');
    } finally {
      setNewWorldSetup(prev);
    }
  });
});

describe('WorldClimate save compatibility & 2D/3D biome palettes', () => {
  it('persists climate and mapPreset across compact serialize() and snapshot round-trips', () => {
    const w = new WorldState('canyon_gorge', 777, false, { climate: 'arid' });
    expect(w.climate).toBe('arid');
    expect(w.mapPreset).toBe('canyon_gorge');

    const restoredSnap = new WorldState('living_pantheon', 1, true);
    restoredSnap.restoreFromSnapshot(JSON.parse(JSON.stringify(w.toSnapshot())), true);
    expect(restoredSnap.climate).toBe('arid');
    expect(restoredSnap.mapPreset).toBe('canyon_gorge');

    const compact = w.serialize();
    const restoredCompact = WorldState.deserialize(compact);
    expect(restoredCompact.climate).toBe('arid');
    expect(restoredCompact.mapPreset).toBe('canyon_gorge');

    // Old saves without climate/mapPreset load cleanly with defaults
    const legacy = JSON.parse(compact) as Record<string, unknown>;
    delete legacy.climate;
    delete legacy.mapPreset;
    const restoredLegacy = WorldState.deserialize(JSON.stringify(legacy));
    expect(restoredLegacy.climate).toBe('temperate');
    expect(restoredLegacy.mapPreset).toBe('living_pantheon');
  });

  it('validates climate strings and maps thematic presets to fitting default climates', () => {
    expect(normalizeWorldClimate('tropical')).toBe('tropical');
    expect(normalizeWorldClimate('garbage')).toBe('temperate');
    expect(defaultClimateForPreset('atoll_lagoon')).toBe('tropical');
    expect(defaultClimateForPreset('alpine_fjord')).toBe('nordic');
    expect(defaultClimateForPreset('canyon_gorge')).toBe('arid');
  });

  it('produces distinct preview pixels and valid 3D terrain/vegetation geometry for all 5 climates', () => {
    const map = createWorldMap('atoll_lagoon', 2026);
    const sums = new Map<string, number>();
    for (const climate of WORLD_CLIMATE_ORDER) {
      const px = previewPixels(map.tiles, map.spawns, 64, climate);
      let s = 0;
      for (let i = 0; i < px.length; i += 4) s += px[i] * 3 + px[i + 1] * 5 + px[i + 2] * 7;
      sums.set(climate, s);
    }
    expect(new Set(sums.values()).size).toBe(WORLD_CLIMATE_ORDER.length);

    const mesh = new TerrainMeshCache();
    for (const climate of WORLD_CLIMATE_ORDER) {
      const w = new WorldState('atoll_lagoon', 2026, false, { climate });
      mesh.invalidate();
      mesh.rebuildIfNeeded(w.tiles, w.renderDirtyVersion);
      const cx = Math.floor((w.civs[0].capital?.x ?? 128) / CHUNK);
      const cy = Math.floor((w.civs[0].capital?.y ?? 128) / CHUNK);
      const batches = {
        solid: new GeoBatch(),
        emissive: new GeoBatch(),
        glass: new GeoBatch(),
        metal: new GeoBatch(),
        ground: new GeoBatch(),
        water: new GeoBatch(),
      };
      const ctx = {
        state: w,
        tiles: w.tiles,
        mesh,
        x0: cx * CHUNK,
        y0: cy * CHUNK,
        x1: (cx + 1) * CHUNK,
        y1: (cy + 1) * CHUNK,
        season: 'Summer' as const,
        batches,
      };
      buildTerrainChunk(ctx);
      buildVegetationChunk(ctx);
      expect(batches.ground.pos.length).toBeGreaterThan(0);
      for (const v of batches.ground.col) expect(Number.isFinite(v)).toBe(true);
      for (const v of batches.solid.pos) expect(Number.isFinite(v)).toBe(true);
    }
  }, SIM_TEST_TIMEOUT_MS);
});
