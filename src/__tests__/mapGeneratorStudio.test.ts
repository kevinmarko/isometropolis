import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createWorldMap, hashSeedString } from '../sim/mapGen.ts';
import { computeMapStats } from '../sim/mapPresetInfo.ts';
import { buildMapGenOptions, defaultMapGenStudioValues } from '../ui/mapGeneratorModal.ts';

describe('Map Generator Studio engine & options', () => {
  it('hashSeedString parses numeric seeds cleanly and hashes phrase seeds deterministically', () => {
    expect(hashSeedString('2026')).toBe(2026);
    expect(hashSeedString('  4242  ')).toBe(4242);
    expect(hashSeedString('')).toBe(2026);
    const a = hashSeedString('Emerald Harbor');
    const b = hashSeedString('Emerald Harbor');
    const c = hashSeedString('Obsidian Peak');
    expect(a).toBe(b);
    expect(a).toBeGreaterThanOrEqual(1);
    expect(a).toBeLessThan(100000);
    expect(a).not.toBe(c);
  });

  it('defaultMapGenStudioValues maps cleanly to zeroed MapGenOptions without altering map generation', () => {
    const opts = buildMapGenOptions(defaultMapGenStudioValues());
    const base = createWorldMap('coastal_highlands', 2026);
    const withDefault = createWorldMap('coastal_highlands', 2026, opts);
    expect(computeMapStats(withDefault.tiles)).toEqual(computeMapStats(base.tiles));
  });

  it('waterLevel, mountains, forests, rivers, and resources measurably shape terrain while preserving playable capitals', () => {
    const lowWater = createWorldMap('coastal_highlands', 2026, { waterLevel: -0.35 });
    const highWater = createWorldMap('coastal_highlands', 2026, { waterLevel: 0.35 });
    expect(computeMapStats(highWater.tiles).waterPct).toBeGreaterThan(computeMapStats(lowWater.tiles).waterPct);

    const flat = createWorldMap('living_pantheon', 2026, { mountains: -0.4 });
    const rugged = createWorldMap('living_pantheon', 2026, { mountains: 0.45 });
    expect(computeMapStats(rugged.tiles).highlandPct).toBeGreaterThan(computeMapStats(flat.tiles).highlandPct);

    const sparseWoods = createWorldMap('twin_continents', 2026, { forests: -0.4 });
    const denseWoods = createWorldMap('twin_continents', 2026, { forests: 0.45 });
    expect(computeMapStats(denseWoods.tiles).forestPct).toBeGreaterThan(computeMapStats(sparseWoods.tiles).forestPct);

    const dryContinents = createWorldMap('twin_continents', 2026, { rivers: 0 });
    const wateredContinents = createWorldMap('twin_continents', 2026, { rivers: 3 });
    expect(computeMapStats(wateredContinents.tiles).waterPct).toBeGreaterThan(computeMapStats(dryContinents.tiles).waterPct);
    expect(computeMapStats(wateredContinents.tiles).fertilePct).toBeGreaterThan(computeMapStats(dryContinents.tiles).fertilePct);

    const scarceRes = createWorldMap('living_pantheon', 2026, { resources: -0.4 });
    const richRes = createWorldMap('living_pantheon', 2026, { resources: 0.45 });
    expect(computeMapStats(richRes.tiles).resourceNodes).toBeGreaterThan(computeMapStats(scarceRes.tiles).resourceNodes);

    for (const s of highWater.spawns) {
      expect(highWater.tiles[s.y][s.x].elevation).toBe(1);
    }
    for (const s of wateredContinents.spawns) {
      expect(wateredContinents.tiles[s.y][s.x].elevation).toBe(1);
    }
  });

  it('WorldState launches cleanly with new presets and custom MapGenOptions', () => {
    const w = new WorldState('atoll_lagoon', 7331, false, {
      rivals: false,
      mapGen: { waterLevel: 0.1, mountains: 0.25, forests: 0.2, rivers: 1, resources: 0.25 },
    });
    expect(w.worldName).toBe('Emerald Atoll');
    expect(w.civs).toHaveLength(1);
    const cap = w.civs[0].capital!;
    expect(w.tiles[cap.y][cap.x].elevation).toBe(1);
  });
});
