import { describe, expect, it, vi } from 'vitest';
import { WORLD_CLIMATE_ORDER } from '../sim/climates.ts';
import { WorldState } from '../sim/engine.ts';
import { FISH_TILE_FULL, isFishShoal } from '../sim/fishing.ts';
import { hashSeedString } from '../sim/mapGen.ts';
import { MAP_PRESET_ORDER } from '../sim/mapPresetInfo.ts';
import {
  MAX_SHARE_SEED,
  SHARE_CODE_VERSION,
  computeSeedCodeChecksum,
  decodeMapSeedCode,
  encodeMapSeedCode,
  extractMapSeedConfig,
  type MapSeedConfig,
} from '../sim/seedCodes.ts';
import { resolveStudioSeed } from '../ui/mapGeneratorModal.ts';
import {
  SculptModeController,
  applySculptBrush,
  captureTerrainSnapshot,
  clampSculptBrushSize,
  getSculptFootprint,
  restoreTerrainSnapshot,
  type SculptWorldLike,
} from '../ui/sculptMode.ts';
import { MAP_SIZE, type ElevationLevel, type ResourceNode, type TerrainType, type Tile } from '../types.ts';

function makeTile(
  x: number,
  y: number,
  overrides: Partial<Tile> = {}
): Tile {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 60,
    fertility: 65,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null,
    zone: 'none',
    zoneDensity: 1,
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 100,
    maxHp: 100,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: 0,
    ...overrides,
  };
}

function makeMiniGrid(size = 9, fill?: (x: number, y: number) => Partial<Tile>) {
  const dirty: Array<[number, number]> = [];
  let allDirtyCount = 0;
  const tiles: Tile[][] = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => makeTile(x, y, fill ? fill(x, y) : undefined))
  );
  return {
    tiles,
    dirty,
    get allDirtyCount() {
      return allDirtyCount;
    },
    markTileDirty(x: number, y: number) {
      dirty.push([x, y]);
    },
    markAllRenderDirty() {
      allDirtyCount++;
    },
  };
}

describe('Map Seed Share Codes (src/sim/seedCodes.ts)', () => {
  it('round-trips deterministically across ALL MapPreset × WorldClimate × rivals combinations', () => {
    let idx = 0;
    for (const preset of MAP_PRESET_ORDER) {
      for (const climate of WORLD_CLIMATE_ORDER) {
        for (const rivals of [true, false]) {
          const seed = 1000 + idx * 7919;
          idx++;
          const cfg: MapSeedConfig = { preset, seed, climate, rivals };
          const code = encodeMapSeedCode(cfg);
          expect(code).toMatch(/^ISO1-[A-Z]{4}-[0-9A-Z]+-[A-Z]{4}-R[01]-[0-9A-Z]{2}$/);
          // Deterministic on repeated calls
          expect(encodeMapSeedCode(cfg)).toBe(code);

          const decoded = decodeMapSeedCode(code);
          expect(decoded.ok, `${preset}/${climate}/${rivals} -> ${code}`).toBe(true);
          if (decoded.ok) {
            expect(decoded.config).toEqual(cfg);
          }
        }
      }
    }
    expect(idx).toBe(MAP_PRESET_ORDER.length * WORLD_CLIMATE_ORDER.length * 2);
  });

  it('handles edge seeds (0, 1, 2026, 2^31 - 1) accurately', () => {
    const edgeSeeds = [0, 1, 2026, 65535, 123456789, MAX_SHARE_SEED];
    for (const seed of edgeSeeds) {
      const cfg: MapSeedConfig = {
        preset: 'archipelago_realms',
        seed,
        climate: 'temperate',
        rivals: true,
      };
      const code = encodeMapSeedCode(cfg);
      const decoded = decodeMapSeedCode(code);
      expect(decoded.ok, `seed=${seed} code=${code}`).toBe(true);
      if (decoded.ok) {
        expect(decoded.config.seed).toBe(seed);
      }
    }
  });

  it('resolveStudioSeed preserves exact numeric seeds >= 100000 and falls back to hashSeedString for phrases', () => {
    expect(resolveStudioSeed('0')).toBe(0);
    expect(resolveStudioSeed('2026')).toBe(2026);
    expect(resolveStudioSeed('123456789')).toBe(123456789);
    expect(resolveStudioSeed(`  ${MAX_SHARE_SEED}  `)).toBe(MAX_SHARE_SEED);
    expect(resolveStudioSeed('Atlantis')).toBe(hashSeedString('Atlantis'));
    expect(resolveStudioSeed('')).toBe(hashSeedString(''));

    // Round-trip a large seed through decode -> seedText -> resolveStudioSeed -> re-encode
    const largeCfg: MapSeedConfig = {
      preset: 'atoll_lagoon',
      seed: 123456789,
      climate: 'tropical',
      rivals: true,
    };
    const code = encodeMapSeedCode(largeCfg);
    const decoded = decodeMapSeedCode(code);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      const resolved = resolveStudioSeed(String(decoded.config.seed));
      expect(resolved).toBe(123456789);
      expect(encodeMapSeedCode({ ...decoded.config, seed: resolved })).toBe(code);
    }
  });

  it('round-trips custom Map Generator terrain sliders and omits them when all zero', () => {
    const defaultSliders: MapSeedConfig = {
      preset: 'atoll_lagoon',
      seed: 4242,
      climate: 'tropical',
      rivals: false,
      waterPct: 0,
      mountainsPct: 0,
      forestsPct: 0,
      rivers: 0,
      resourcesPct: 0,
    };
    const defaultCode = encodeMapSeedCode(defaultSliders);
    expect(defaultCode.split('-')[4]).toBe('R0');

    const custom: MapSeedConfig = {
      preset: 'alpine_fjord',
      seed: 987654,
      climate: 'nordic',
      rivals: true,
      waterPct: -25,
      mountainsPct: 45,
      forestsPct: -50,
      rivers: 3,
      resourcesPct: 50,
    };
    const customCode = encodeMapSeedCode(custom);
    expect(customCode.split('-')[4]).toMatch(/^R1T[0-9A-K]{3}[0-4][0-9A-K]$/);
    const decoded = decodeMapSeedCode(customCode);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.config).toEqual(custom);
    }
  });

  it('tolerates lowercase and surrounding whitespace', () => {
    const cfg: MapSeedConfig = {
      preset: 'canyon_gorge',
      seed: 73105,
      climate: 'arid',
      rivals: false,
    };
    const canonical = encodeMapSeedCode(cfg);
    const messy = `  \t${canonical.toLowerCase()}\n  `;
    const decoded = decodeMapSeedCode(messy);
    expect(decoded.ok).toBe(true);
    if (decoded.ok) {
      expect(decoded.config).toEqual(cfg);
    }
  });

  it('rejects corrupted checksums and tampered payloads cleanly', () => {
    const valid = encodeMapSeedCode({
      preset: 'archipelago_realms',
      seed: 72637,
      climate: 'temperate',
      rivals: true,
    });
    const parts = valid.split('-');
    // Corrupt last checksum character
    const badChk = parts[5][0] + (parts[5][1] === 'Z' ? '0' : 'Z');
    const resBadChk = decodeMapSeedCode([...parts.slice(0, 5), badChk].join('-'));
    expect(resBadChk.ok).toBe(false);
    if (!resBadChk.ok) expect(resBadChk.error).toMatch(/checksum/i);

    // Flip rivals flag R1 -> R0 without recomputing checksum
    const resTamperedFlags = decodeMapSeedCode(
      [parts[0], parts[1], parts[2], parts[3], 'R0', parts[5]].join('-')
    );
    expect(resTamperedFlags.ok).toBe(false);
    if (!resTamperedFlags.ok) expect(resTamperedFlags.error).toMatch(/checksum/i);

    // Alter seed without updating checksum
    const resTamperedSeed = decodeMapSeedCode(
      [parts[0], parts[1], '1K9Q', parts[3], parts[4], parts[5]].join('-')
    );
    expect(resTamperedSeed.ok).toBe(false);
    if (!resTamperedSeed.ok) expect(resTamperedSeed.error).toMatch(/checksum/i);
  });

  it('rejects unknown presets, unknown climates, wrong versions, and malformed codes', () => {
    const bogusPayload = `${SHARE_CODE_VERSION}-NOPE-1K9P-TEMP-R1`;
    const bogusPresetCode = `${bogusPayload}-${computeSeedCodeChecksum(bogusPayload)}`;
    const rPreset = decodeMapSeedCode(bogusPresetCode);
    expect(rPreset.ok).toBe(false);
    if (!rPreset.ok) expect(rPreset.error).toMatch(/preset/i);

    const badClimatePayload = `${SHARE_CODE_VERSION}-ARCH-1K9P-MARS-R1`;
    const rClimate = decodeMapSeedCode(`${badClimatePayload}-${computeSeedCodeChecksum(badClimatePayload)}`);
    expect(rClimate.ok).toBe(false);
    if (!rClimate.ok) expect(rClimate.error).toMatch(/climate/i);

    const rVer = decodeMapSeedCode('ISO2-ARCH-1K9P-TEMP-R1-00');
    expect(rVer.ok).toBe(false);
    if (!rVer.ok) expect(rVer.error).toMatch(/version/i);

    const rEmpty = decodeMapSeedCode('   ');
    expect(rEmpty.ok).toBe(false);

    const rShort = decodeMapSeedCode('ISO1-ARCH-1K9P');
    expect(rShort.ok).toBe(false);

    // Seed exceeding MAX_SHARE_SEED (2^31 - 1)
    const hugeSeedPayload = `${SHARE_CODE_VERSION}-ARCH-ZZZZZZ-TEMP-R1`;
    const rHuge = decodeMapSeedCode(`${hugeSeedPayload}-${computeSeedCodeChecksum(hugeSeedPayload)}`);
    expect(rHuge.ok).toBe(false);
    if (!rHuge.ok) expect(rHuge.error).toMatch(/range/i);
  });

  it('extracts a valid MapSeedConfig from a live WorldState', () => {
    const world = new WorldState('river_delta', 54321, false, { climate: 'mediterranean', rivals: false });
    const cfg = extractMapSeedConfig(world);
    expect(cfg).toEqual({
      preset: 'river_delta',
      seed: 54321,
      climate: 'mediterranean',
      rivals: false,
    });
    const decoded = decodeMapSeedCode(encodeMapSeedCode(cfg));
    expect(decoded).toEqual({ ok: true, config: cfg });
  });
});

describe('Year 0 Pre-Game Sculpt Brushes (src/ui/sculptMode.ts)', () => {
  it('computes bounded circular brush footprints for sizes 1..5', () => {
    expect(clampSculptBrushSize(0)).toBe(1);
    expect(clampSculptBrushSize(99)).toBe(5);
    expect(getSculptFootprint({ x: 10, y: 10 }, 1, 32)).toEqual([{ x: 10, y: 10 }]);
    expect(getSculptFootprint({ x: 10, y: 10 }, 2, 32).length).toBe(5);
    expect(getSculptFootprint({ x: 10, y: 10 }, 3, 32).length).toBeGreaterThan(5);
    expect(getSculptFootprint({ x: 10, y: 10 }, 5, 32).length).toBeGreaterThan(
      getSculptFootprint({ x: 10, y: 10 }, 3, 32).length
    );
    // Corner clipping stays in bounds
    const corner = getSculptFootprint({ x: 0, y: 0 }, 3, 32);
    expect(corner.every((c) => c.x >= 0 && c.y >= 0 && c.x < 32 && c.y < 32)).toBe(true);
  });

  it('raises sea tiles to coastline land and steps elevation up to mountain peaks', () => {
    const grid = makeMiniGrid(7, () => ({
      terrain: 'deep_water' as TerrainType,
      elevation: 0 as ElevationLevel,
      moisture: 100,
      fertility: 0,
      resourceNode: 'fish' as ResourceNode,
      resourceAmount: FISH_TILE_FULL,
    }));

    // Sea -> sandy coastline (elev 1) and fish cleared
    const r1 = applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(r1.changedTiles).toBe(1);
    expect(grid.tiles[3][3].elevation).toBe(1);
    expect(grid.tiles[3][3].terrain).toBe('sand');
    expect(grid.tiles[3][3].resourceNode).toBe('none');
    expect(grid.tiles[3][3].resourceAmount).toBe(0);

    // Elev 1 -> 2 hill -> 3 mountain -> 4 alpine peak
    applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(2);
    expect(grid.tiles[3][3].terrain).toBe('hill');

    applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(3);
    expect(grid.tiles[3][3].terrain).toBe('mountain');

    applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(4);
    expect(grid.tiles[3][3].terrain).toBe('mountain');

    // Already at max elev 4 -> no-op
    const rMax = applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(rMax.changedTiles).toBe(0);
  });

  it('lowers land to shallow water (clearing land deposits) and then to deep water', () => {
    const grid = makeMiniGrid(7, () => ({
      terrain: 'hill' as TerrainType,
      elevation: 2 as ElevationLevel,
      resourceNode: 'coal' as ResourceNode,
      resourceAmount: 180,
    }));

    applySculptBrush(grid, 'lower_water', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(1);
    expect(grid.tiles[3][3].terrain).toBe('grass');

    applySculptBrush(grid, 'lower_water', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(0);
    expect(grid.tiles[3][3].terrain).toBe('water');
    expect(grid.tiles[3][3].resourceNode).toBe('none');
    expect(grid.tiles[3][3].resourceAmount).toBe(0);

    // Put fish on shallow water, then lower to deep water -> fish cleared
    grid.tiles[3][3].resourceNode = 'fish';
    grid.tiles[3][3].resourceAmount = FISH_TILE_FULL;
    applySculptBrush(grid, 'lower_water', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].terrain).toBe('deep_water');
    expect(grid.tiles[3][3].resourceNode).toBe('none');
  });

  it('carves river channels, adds waterfalls on adjacent highland cliffs, and clears orphaned waterfalls when filled back', () => {
    const grid = makeMiniGrid(7, (x, y) =>
      x === 4 && y === 3
        ? { terrain: 'hill' as TerrainType, elevation: 2 as ElevationLevel }
        : { terrain: 'grass' as TerrainType, elevation: 1 as ElevationLevel, resourceNode: 'stone' as ResourceNode, resourceAmount: 100 }
    );

    const res = applySculptBrush(grid, 'carve_river', { x: 3, y: 3 }, 1);
    expect(res.changedTiles).toBe(1);
    expect(grid.tiles[3][3].elevation).toBe(0);
    expect(grid.tiles[3][3].terrain).toBe('water');
    expect(grid.tiles[3][3].resourceNode).toBe('none');
    expect(grid.tiles[3][4].hasWaterfall).toBe(true);

    // Filling the sole adjacent water tile back to land clears the orphaned waterfall flag
    applySculptBrush(grid, 'flatten_plains', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(1);
    expect(grid.tiles[3][4].hasWaterfall).toBeUndefined();

    // If two river tiles border the hill and only one is filled, the waterfall remains
    applySculptBrush(grid, 'carve_river', { x: 3, y: 3 }, 1);
    applySculptBrush(grid, 'carve_river', { x: 4, y: 2 }, 1);
    expect(grid.tiles[3][4].hasWaterfall).toBe(true);
    applySculptBrush(grid, 'raise_land', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][4].hasWaterfall).toBe(true);
    applySculptBrush(grid, 'raise_land', { x: 4, y: 2 }, 1);
    expect(grid.tiles[3][4].hasWaterfall).toBeUndefined();
  });

  it('raises mountain ridges, flattens plains, and smooths terrain deterministically', () => {
    const grid = makeMiniGrid(7);
    // Raise mountain ridge from flat grass
    applySculptBrush(grid, 'raise_mountain', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(3);
    expect(grid.tiles[3][3].terrain).toBe('mountain');
    // Second pass lifts peak to elevation 4
    applySculptBrush(grid, 'raise_mountain', { x: 3, y: 3 }, 1);
    expect(grid.tiles[3][3].elevation).toBe(4);

    // Smooth single peak surrounded by elev-1 grass -> average (4+1+1+1+1)/5 = 1.6 -> 2 (hill)
    const sm = applySculptBrush(grid, 'smooth_terrain', { x: 3, y: 3 }, 1);
    expect(sm.changedTiles).toBe(1);
    expect(grid.tiles[3][3].elevation).toBe(2);
    expect(grid.tiles[3][3].terrain).toBe('hill');

    // Flatten plains grades hill back to grass elev 1
    const fl = applySculptBrush(grid, 'flatten_plains', { x: 3, y: 3 }, 1);
    expect(fl.changedTiles).toBe(1);
    expect(grid.tiles[3][3].elevation).toBe(1);
    expect(grid.tiles[3][3].terrain).toBe('grass');
  });

  it('paints forest, stone, coal, oil, and fish deposits with strict land-only and water-only guards', () => {
    // Left half (x <= 3) is land (grass elev 1); right half (x >= 4) is shallow/deep water (elev 0).
    const grid = makeMiniGrid(8, (x) =>
      x <= 3
        ? { terrain: 'grass' as TerrainType, elevation: 1 as ElevationLevel }
        : { terrain: (x === 4 ? 'water' : 'deep_water') as TerrainType, elevation: 0 as ElevationLevel, moisture: 100, fertility: 0 }
    );

    // Forest on land succeeds; on water rejected
    expect(applySculptBrush(grid, 'paint_forest', { x: 1, y: 1 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[1][1].terrain).toBe('forest');
    expect(grid.tiles[1][1].resourceNode).toBe('timber');
    const forestOnWater = applySculptBrush(grid, 'paint_forest', { x: 5, y: 1 }, 1);
    expect(forestOnWater.changedTiles).toBe(0);
    expect(forestOnWater.skippedIncompatible).toBe(1);
    expect(grid.tiles[1][5].resourceNode).toBe('none');

    // Stone on land succeeds; on water rejected
    expect(applySculptBrush(grid, 'paint_stone', { x: 2, y: 1 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[1][2].resourceNode).toBe('stone');
    expect(applySculptBrush(grid, 'paint_stone', { x: 5, y: 2 }, 1).changedTiles).toBe(0);

    // Coal on land succeeds; on water strictly rejected
    expect(applySculptBrush(grid, 'paint_coal', { x: 1, y: 2 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[2][1].resourceNode).toBe('coal');
    expect(grid.tiles[2][1].resourceAmount).toBeGreaterThan(0);
    const coalOnWater = applySculptBrush(grid, 'paint_coal', { x: 4, y: 2 }, 1);
    expect(coalOnWater.changedTiles).toBe(0);
    expect(coalOnWater.skippedIncompatible).toBe(1);
    expect(grid.tiles[2][4].resourceNode).toBe('none');

    // Oil on land succeeds; on water strictly rejected
    expect(applySculptBrush(grid, 'paint_oil', { x: 2, y: 2 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[2][2].resourceNode).toBe('oil');
    expect(grid.tiles[2][2].resourceAmount).toBeGreaterThan(0);
    const oilOnWater = applySculptBrush(grid, 'paint_oil', { x: 5, y: 3 }, 1);
    expect(oilOnWater.changedTiles).toBe(0);
    expect(oilOnWater.skippedIncompatible).toBe(1);
    expect(grid.tiles[3][5].resourceNode).toBe('none');

    // Fish on shallow & deep water succeeds (and produces valid live shoal); on land strictly rejected
    expect(applySculptBrush(grid, 'paint_fish', { x: 4, y: 4 }, 1).changedTiles).toBe(1);
    expect(isFishShoal(grid.tiles[4][4])).toBe(true);
    expect(grid.tiles[4][4].resourceAmount).toBe(FISH_TILE_FULL);

    expect(applySculptBrush(grid, 'paint_fish', { x: 6, y: 4 }, 1).changedTiles).toBe(1);
    expect(isFishShoal(grid.tiles[4][6])).toBe(true);

    const fishOnLand = applySculptBrush(grid, 'paint_fish', { x: 1, y: 4 }, 1);
    expect(fishOnLand.changedTiles).toBe(0);
    expect(fishOnLand.skippedIncompatible).toBe(1);
    expect(grid.tiles[4][1].resourceNode).toBe('none');

    // Erase deposit clears coal, fish, and forest cleanly
    expect(applySculptBrush(grid, 'erase_deposit', { x: 1, y: 2 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[2][1].resourceNode).toBe('none');
    expect(applySculptBrush(grid, 'erase_deposit', { x: 4, y: 4 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[4][4].resourceNode).toBe('none');
    expect(applySculptBrush(grid, 'erase_deposit', { x: 1, y: 1 }, 1).changedTiles).toBe(1);
    expect(grid.tiles[1][1].terrain).toBe('grass');
    expect(grid.tiles[1][1].resourceNode).toBe('none');
  });

  it('never destroys occupied structures like Town Hall and cleanly restores Reset Terrain snapshots', () => {
    const grid = makeMiniGrid(6);
    grid.tiles[2][2].structure = 'town_hall';
    const snap = captureTerrainSnapshot(grid.tiles);

    const res = applySculptBrush(grid, 'carve_river', { x: 2, y: 2 }, 2);
    expect(res.skippedOccupied).toBe(1);
    expect(grid.tiles[2][2].structure).toBe('town_hall');
    expect(grid.tiles[2][2].elevation).toBe(1);
    // Surrounding unoccupied tiles were carved
    expect(grid.tiles[2][3].terrain).toBe('water');

    const restored = restoreTerrainSnapshot(grid, snap);
    expect(restored).toBe(res.changedTiles);
    expect(grid.tiles[2][3].terrain).toBe('grass');
    expect(grid.tiles[2][3].elevation).toBe(1);
    expect(grid.allDirtyCount).toBe(1);
  });

  it('keeps a full WorldState clean and serializable after Year 0 sculpting', () => {
    const world = new WorldState('atoll_lagoon', 2026, false, { climate: 'tropical', rivals: false });
    // Find one empty water tile and four empty land tiles away from capital
    let waterCoord: { x: number; y: number } | null = null;
    const landCoords: Array<{ x: number; y: number }> = [];
    for (let y = 10; y < MAP_SIZE - 10; y += 3) {
      for (let x = 10; x < MAP_SIZE - 10; x += 3) {
        const t = world.tiles[y][x];
        if (t.structure !== 'none') continue;
        if (!waterCoord && t.elevation === 0 && t.terrain === 'water') {
          waterCoord = { x, y };
        } else if (landCoords.length < 5 && t.elevation === 1 && t.terrain === 'grass') {
          landCoords.push({ x, y });
        }
      }
      if (waterCoord && landCoords.length >= 5) break;
    }
    expect(waterCoord).not.toBeNull();
    expect(landCoords.length).toBe(5);

    // Apply diverse terrain and deposit brushes
    applySculptBrush(world, 'paint_fish', waterCoord!, 1);
    applySculptBrush(world, 'paint_coal', landCoords[0], 1);
    applySculptBrush(world, 'paint_oil', landCoords[1], 1);
    applySculptBrush(world, 'paint_stone', landCoords[2], 1);
    applySculptBrush(world, 'raise_mountain', landCoords[3], 1);
    applySculptBrush(world, 'carve_river', landCoords[4], 1);

    // Serialize and deserialize round-trip
    const saved = world.serialize();
    const json = JSON.stringify(saved);
    const reloaded = WorldState.deserialize(JSON.parse(json));

    expect(isFishShoal(reloaded.tiles[waterCoord!.y][waterCoord!.x])).toBe(true);
    expect(reloaded.tiles[landCoords[0].y][landCoords[0].x].resourceNode).toBe('coal');
    expect(reloaded.tiles[landCoords[1].y][landCoords[1].x].resourceNode).toBe('oil');
    expect(reloaded.tiles[landCoords[2].y][landCoords[2].x].resourceNode).toBe('stone');
    expect(reloaded.tiles[landCoords[3].y][landCoords[3].x].terrain).toBe('mountain');
    expect(reloaded.tiles[landCoords[3].y][landCoords[3].x].elevation).toBe(3);
    expect(reloaded.tiles[landCoords[4].y][landCoords[4].x].terrain).toBe('water');
    expect(reloaded.tiles[landCoords[4].y][landCoords[4].x].elevation).toBe(0);
  });

  it('SculptModeController pauses sim, grants free Faith while active, and cleanly restores state on Year 1 start', () => {
    const grid = makeMiniGrid(6);
    const fakeWorld: SculptWorldLike = {
      tiles: grid.tiles,
      markTileDirty: (x, y) => grid.markTileDirty(x, y),
      markAllRenderDirty: () => grid.markAllRenderDirty(),
      infiniteMana: false,
      mapPreset: 'archipelago_realms',
      worldSeed: 72637,
      climate: 'temperate',
      civs: [{ id: 1 }, { id: 2 }],
    };
    let speed: 0 | 1 | 2 | 4 = 2;
    const syncMana = vi.fn();
    const ctrl = new SculptModeController({
      getState: () => fakeWorld,
      getSimSpeed: () => speed,
      setSimSpeed: (s) => {
        speed = s;
      },
      syncInfiniteManaSwitch: syncMana,
    });

    const entered = ctrl.enter();
    expect(entered.active).toBe(true);
    expect(speed).toBe(0);
    expect(fakeWorld.infiniteMana).toBe(true);
    expect(syncMana).toHaveBeenLastCalledWith(true);
    expect(decodeMapSeedCode(entered.shareCode).ok).toBe(true);

    ctrl.setBrush('paint_coal');
    ctrl.setBrushSize(1);
    const res = ctrl.applyAt({ x: 3, y: 3 });
    expect(res.changedTiles).toBe(1);
    expect(grid.tiles[3][3].resourceNode).toBe('coal');

    const exited = ctrl.exit({ startYear1: true });
    expect(exited.active).toBe(false);
    expect(exited.simSpeed).toBe(1);
    expect(fakeWorld.infiniteMana).toBe(false);
    expect(syncMana).toHaveBeenLastCalledWith(false);
    expect(grid.allDirtyCount).toBe(1);
  });

  it('SculptModeController restores prevSimSpeed and infiniteMana on cancel (startYear1: false) and world-swap abort', () => {
    const grid = makeMiniGrid(6);
    const fakeWorld: SculptWorldLike = {
      tiles: grid.tiles,
      markTileDirty: (x, y) => grid.markTileDirty(x, y),
      markAllRenderDirty: () => grid.markAllRenderDirty(),
      infiniteMana: false,
      mapPreset: 'living_pantheon',
      worldSeed: 2026,
      climate: 'temperate',
      civs: [{ id: 1 }],
    };
    let speed: 0 | 1 | 2 | 4 = 4;
    const syncMana = vi.fn();
    const ctrl = new SculptModeController({
      getState: () => fakeWorld,
      getSimSpeed: () => speed,
      setSimSpeed: (s) => {
        speed = s;
      },
      syncInfiniteManaSwitch: syncMana,
    });

    // Cancel path (startYear1: false) restores prior speed (4) & infiniteMana (false)
    ctrl.enter();
    expect(speed).toBe(0);
    expect(fakeWorld.infiniteMana).toBe(true);
    const cancelled = ctrl.exit({ startYear1: false });
    expect(cancelled.active).toBe(false);
    expect(cancelled.simSpeed).toBe(4);
    expect(speed).toBe(4);
    expect(fakeWorld.infiniteMana).toBe(false);
    expect(syncMana).toHaveBeenLastCalledWith(false);

    // World-swap abort path restores outgoing world's infiniteMana & prior speed before flush
    speed = 2;
    ctrl.enter();
    expect(speed).toBe(0);
    expect(fakeWorld.infiniteMana).toBe(true);
    ctrl.forceAbortForWorldSwap();
    expect(ctrl.isActive()).toBe(false);
    expect(speed).toBe(2);
    expect(fakeWorld.infiniteMana).toBe(false);
    expect(syncMana).toHaveBeenLastCalledWith(false);
  });
});
