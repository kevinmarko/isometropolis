/**
 * Save-file backward-compatibility regression tests.
 *
 * Verifies that older save JSON snapshots — minimal legacy v1 unpacked saves (5-era schema, missing
 * districts/transitLines/ordinances/tradeRoutes/deposits/diplomacy/disasters/draftPlan/paceYear),
 * smaller legacy maps (64x64 expanded via expandLegacySnapshot), and stripped packed saves — all
 * deserialize cleanly through `WorldState.deserialize()`, step a full world tick without throwing,
 * and re-serialize into the current packed v6 format cleanly.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { MAP_SIZE } from '../types.ts';

function makeMinimalLegacyTile(x: number, y: number) {
  return {
    x,
    y,
    terrain: 'grass',
    elevation: 1,
    moisture: 60,
    fertility: 55,
    resourceNode: 'none',
    resourceAmount: 0,
    ownerCivId: null as number | null,
    zone: 'none',
    structure: 'none',
    structureEra: 1,
    level: 1,
    hp: 0,
    maxHp: 0,
    buildProgress: 100,
    blessedTimer: 0,
    plagueTimer: 0,
    onFire: 0,
    lavaAge: 0,
    variant: (x + y) % 4,
  };
}

function makeMinimalLegacySave(size: number, opts: { legacyFiveEra?: boolean; includeTunnel?: boolean } = {}) {
  const tiles = Array.from({ length: size }, (_, y) =>
    Array.from({ length: size }, (_, x) => makeMinimalLegacyTile(x, y))
  );
  const cx = Math.floor(size / 2);
  const cy = Math.floor(size / 2);

  // Claim a small settlement around the capital with road, hall, houses, market, farm, power plant
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -6; dx <= 6; dx++) {
      tiles[cy + dy][cx + dx].ownerCivId = 1;
    }
  }
  const hall = tiles[cy][cx];
  hall.structure = 'town_hall';
  hall.hp = 500;
  hall.maxHp = 500;
  hall.structureEra = opts.legacyFiveEra ? 5 : 1;

  for (let dx = -3; dx <= 3; dx++) {
    const r = tiles[cy + 1][cx + dx];
    r.structure = 'road';
    r.hp = 60;
    r.maxHp = 60;
  }
  const house = tiles[cy + 2][cx - 1];
  house.structure = 'house';
  house.zone = 'residential';
  house.hp = 100;
  house.maxHp = 100;
  house.structureEra = opts.legacyFiveEra ? 4 : 1;

  const market = tiles[cy + 2][cx + 1];
  market.structure = 'market';
  market.zone = 'commercial';
  market.hp = 120;
  market.maxHp = 120;

  const farm = tiles[cy - 2][cx];
  farm.structure = 'farm';
  farm.hp = 90;
  farm.maxHp = 90;

  if (opts.includeTunnel) {
    // Legacy mountain tunnel tile with `isTunnel: true` but no `tunnelTube` object
    const tun = tiles[cy + 1][cx + 4] as Record<string, unknown>;
    tun.structure = 'road';
    tun.elevation = 3;
    tun.terrain = 'mountain';
    tun.isTunnel = true;
  }

  // Minimal legacy v1 JSON: omits districts, transitLines, aerialLines, tradeRoutes, ordinances,
  // budget, factions, diplomacyStandings, workforce, demographics, migration, tourism, archaeology,
  // activeDisaster, draftPlan, crisisSettings, paceYear, paceMonth, calendarTick, seaLevelCm,
  // serviceCapacityRules, rivalNews, coal/oil, etc.
  return {
    version: 1,
    worldName: 'Ancient Save',
    year: 14,
    month: 6,
    totalTicks: 42,
    chosenCivId: 1,
    tiles,
    civs: [
      {
        id: 1,
        name: 'Founders',
        color: '#3b82f6',
        isPlayer: true,
        isAlive: true,
        era: opts.legacyFiveEra ? 5 : 1,
        population: 60,
        food: 120,
        wood: 100,
        stone: 80,
        gold: 300,
        knowledge: 40,
        happiness: 75,
        capital: { x: cx, y: cy },
      },
    ],
    units: [],
  };
}

describe('WorldState.deserialize backward compatibility', () => {
  it('loads a minimal legacy v1 unpacked 5-era save, defaults missing systems, ticks, and re-serializes', () => {
    const raw = makeMinimalLegacySave(MAP_SIZE, { legacyFiveEra: true, includeTunnel: true });
    const world = WorldState.deserialize(JSON.stringify(raw));

    expect(world.worldName).toBe('Ancient Save');
    expect(world.tiles.length).toBe(MAP_SIZE);
    expect(world.tiles[0].length).toBe(MAP_SIZE);

    // 5-era legacy values fold onto the modern 3-era scale
    const civ = world.getChosenCiv();
    expect(civ.era).toBe(3);
    const cx = Math.floor(MAP_SIZE / 2);
    const cy = Math.floor(MAP_SIZE / 2);
    expect(world.tiles[cy][cx].structure).toBe('town_hall');
    expect(world.tiles[cy][cx].structureEra).toBe(3);
    expect(world.tiles[cy + 2][cx - 1].structureEra).toBeLessThanOrEqual(3);

    // Legacy mountain tunnel without `tunnelTube` is migrated cleanly
    const tunnelTile = world.tiles[cy + 1][cx + 4];
    expect(tunnelTile.isTunnel).toBe(true);
    expect(tunnelTile.tunnelTube).toBeDefined();
    expect(tunnelTile.tunnelTube?.kind).toBe('road');

    // Missing top-level optional systems & clocks default cleanly
    expect(world.districts).toEqual([]);
    expect(world.transitLines).toEqual([]);
    expect(world.aerialLines).toEqual([]);
    expect(world.invasions).toEqual([]);
    expect(world.activeDisaster).toBeNull();
    expect(world.draftPlan).toEqual({ active: false, items: [] });
    expect(world.paceYear).toBe(14);
    expect(world.paceMonth).toBe(6);
    expect(Number.isFinite(world.calendarTick)).toBe(true);
    expect(world.serviceCapacityPhaseInStartTick).toBe(42);
    expect(world.warfarePacingMode).toBe('dynamic_tension');
    expect(world.seaLevelCm).toBe(0);

    // Missing civ subsystems hydrate cleanly; legacy absent coal/oil stays undefined
    expect(civ.ordinances).toBeDefined();
    expect(civ.budget).toBeDefined();
    expect(civ.factions).toBeDefined();
    expect(civ.workforce).toBeDefined();
    expect(civ.demographics).toBeDefined();
    expect(civ.migration).toBeDefined();
    expect(civ.tourism).toBeDefined();
    expect(civ.archaeology).toBeDefined();
    expect(civ.warEconomy).toBeUndefined();
    expect(civ.coal).toBeUndefined();
    expect(civ.oil).toBeUndefined();

    // Stepping a full world tick and re-serializing to packed v6 must succeed cleanly
    expect(() => world.stepWorldTick()).not.toThrow();
    const resaved = world.serialize();
    const parsedResave = JSON.parse(resaved) as { version: number; tileEncoding: string; mapSize: number };
    expect(parsedResave.version).toBe(6);
    expect(parsedResave.tileEncoding).toBe('packed_b64_v1');
    expect(parsedResave.mapSize).toBe(MAP_SIZE);

    const reloaded = WorldState.deserialize(resaved);
    expect(reloaded.tiles[cy][cx].structure).toBe('town_hall');
    expect(reloaded.worldName).toBe('Ancient Save');
  });

  it('expands a legacy smaller 64x64 save onto MAP_SIZE, shifts coordinates, and steps cleanly', () => {
    const oldSize = 64;
    const raw = makeMinimalLegacySave(oldSize);
    const world = WorldState.deserialize(JSON.stringify(raw));

    expect(world.tiles.length).toBe(MAP_SIZE);
    expect(world.tiles[0].length).toBe(MAP_SIZE);
    const offset = Math.floor((MAP_SIZE - oldSize) / 2);
    const expectedCenter = Math.floor(oldSize / 2) + offset;
    expect(world.tiles[expectedCenter][expectedCenter].structure).toBe('town_hall');
    expect(world.getChosenCiv().capital).toEqual({ x: expectedCenter, y: expectedCenter });
    expect(world.chronicle.some((c) => c.text.includes('64×64'))).toBe(true);

    expect(() => world.stepWorldTick()).not.toThrow();
    expect(() => WorldState.deserialize(world.serialize())).not.toThrow();
  });

  it('loads a packed_b64_v1 save stripped of newer optional fields and sanitizes legacy quirks', () => {
    const source = new WorldState('living_pantheon', 1999, false, { rivals: false });
    const civ = source.getChosenCiv();
    civ.autoBuild = false;
    // Plant a stray fish deposit on raised grass (should be cleaned on load) and an AI police_car (should be pruned)
    const strayX = 30;
    const strayY = 30;
    source.tiles[strayY][strayX].terrain = 'grass';
    source.tiles[strayY][strayX].elevation = 1;
    source.tiles[strayY][strayX].resourceNode = 'fish';
    source.tiles[strayY][strayX].resourceAmount = 120;

    const payload = JSON.parse(source.serialize()) as Record<string, unknown>;
    // Strip newer optional top-level fields to emulate an older packed_b64_v1 save
    for (const k of [
      'districts',
      'transitLines',
      'aerialLines',
      'tradeRoutes',
      'activeDisaster',
      'draftPlan',
      'crisisSettings',
      'rivalNews',
      'spectacleRefunds',
      'serviceCapacityRules',
      'paceYear',
      'paceMonth',
      'paceMonthTick',
      'calendarTick',
      'yearLengthTicks',
      'seaLevelCm',
      'warfarePacingMode',
      'activeRegionalMegaproject',
      'completedRegionalMegaprojects',
      'yearLedger',
      'yearEvents',
      'timelapseFrames',
      'borderConnections',
      'macroCycle',
      'worldTension',
    ]) {
      delete payload[k];
    }
    // Strip newer optional civ fields
    const civs = payload.civs as Array<Record<string, unknown>>;
    for (const c of civs) {
      for (const k of [
        'ordinances',
        'budget',
        'factions',
        'diplomacyStandings',
        'workforce',
        'demographics',
        'migration',
        'tourism',
        'archaeology',
        'warEconomy',
        'coal',
        'oil',
        'taxPolicy',
        'serviceFunding',
        'gridStorageMwh',
        'exportContracts',
        'supplyProfits',
      ]) {
        delete c[k];
      }
    }
    // Inject a legacy rival police_car unit (older saves could carry them; deserialize filters them out)
    payload.units = [
      {
        id: 999,
        civId: civ.id + 1,
        role: 'police_car',
        x: 32.5,
        y: 32.5,
        tx: 35.5,
        ty: 32.5,
        hp: 20,
        maxHp: 20,
        homeX: 32,
        homeY: 32,
        state: 'patrol',
        stateTimer: 5,
        animPhase: 0,
        carryType: 'none',
        carryAmount: 0,
        attack: 0,
        cooldown: 0,
        era: 3,
      },
    ];

    const loaded = WorldState.deserialize(JSON.stringify(payload));
    expect(loaded.tiles[strayY][strayX].resourceNode).toBe('none');
    expect(loaded.tiles[strayY][strayX].resourceAmount).toBe(0);
    expect(loaded.units.some((u) => u.role === 'police_car' && u.civId !== loaded.chosenCivId)).toBe(false);
    expect(loaded.districts).toEqual([]);
    expect(loaded.transitLines).toEqual([]);
    expect(loaded.activeDisaster).toBeNull();

    expect(() => loaded.stepWorldTick()).not.toThrow();
    expect(() => WorldState.deserialize(loaded.serialize())).not.toThrow();
  });

  it('preserves diagEdges undefined vs non-zero bitmasks across serialize/deserialize and snapshots', () => {
    const w = new WorldState('living_pantheon', 2026);
    const plain = w.tiles[12][12];
    const diag = w.tiles[12][13];
    plain.diagEdges = undefined;
    diag.diagEdges = 1 | 4;

    const fromSave = WorldState.deserialize(w.serialize());
    expect(fromSave.tiles[12][12].diagEdges).toBeUndefined();
    expect(fromSave.tiles[12][13].diagEdges).toBe(1 | 4);

    // Legacy unpacked JSON carrying `diagEdges: 0` or omitting `diagEdges` normalizes to undefined too.
    const legacy = makeMinimalLegacySave(MAP_SIZE);
    (legacy.tiles[12][12] as Record<string, unknown>).diagEdges = 0;
    (legacy.tiles[12][13] as Record<string, unknown>).diagEdges = 2 | 8;
    const fromLegacy = WorldState.deserialize(JSON.stringify(legacy));
    expect(fromLegacy.tiles[12][12].diagEdges).toBeUndefined();
    expect(fromLegacy.tiles[12][14].diagEdges).toBeUndefined();
    expect(fromLegacy.tiles[12][13].diagEdges).toBe(2 | 8);

    const restored = new WorldState('living_pantheon', 2026);
    restored.restoreFromSnapshot(w.toSnapshot());
    expect(restored.tiles[12][12].diagEdges).toBeUndefined();
    expect(restored.tiles[12][13].diagEdges).toBe(1 | 4);
  });

  it('rejects malformed or truncated snapshots with clear errors', () => {
    expect(() => WorldState.deserialize('{}')).toThrow(/Invalid IsoPantheon world snapshot/);
    expect(() =>
      WorldState.deserialize(JSON.stringify({ tileEncoding: 'packed_b64_v1', mapSize: 16, packedTiles: '' }))
    ).toThrow(/Invalid IsoPantheon world snapshot/);
    expect(() =>
      WorldState.deserialize(JSON.stringify({ tileEncoding: 'packed_b64_v1', mapSize: 64, packedTiles: 'AAAA' }))
    ).toThrow(/Invalid IsoPantheon packed tile buffer/);
  });
});
