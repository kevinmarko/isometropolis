/**
 * The seven map presets: every one is playable, puts all three capitals on buildable land with open water close by,
 * can be reached, and is a pure function of the seed. The two untouched originals still generate byte-for-byte what
 * they did before the world-gen wave; the two deliberately tuned ones are pinned to their new output.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createWorldMap, type MapGenResult } from '../sim/mapGen.ts';
import {
  GUARANTEED_COAST_TILES,
  SEA_MIN_TILES,
  isBuildableTile,
  isWaterTile,
  labelRegions,
  nearestSea,
} from '../sim/mapPresetLayouts.ts';
import { MAP_PRESET_INFO, MAP_PRESET_ORDER, previewPixels, worldNameForPreset } from '../sim/mapPresetInfo.ts';
import { MAP_PRESET_LABELS } from '../sim/saveSlots.ts';
import { MAP_SIZE, type MapPreset } from '../types.ts';

const ALL: readonly MapPreset[] = MAP_PRESET_ORDER;
const NEW_PRESETS: readonly MapPreset[] = ['alpine_fjord', 'river_delta', 'twin_peninsula'];
const SEED = 2026;

const cache = new Map<string, MapGenResult>();
function map(preset: MapPreset, seed = SEED): MapGenResult {
  const key = `${preset}:${seed}`;
  let m = cache.get(key);
  if (!m) {
    m = createWorldMap(preset, seed);
    cache.set(key, m);
  }
  return m;
}

/** FNV-1a over every tile's terrain, elevation, moisture, fertility, resources, variant and structure, plus the capitals. */
function fingerprint(m: MapGenResult): string {
  let h = 0x811c9dc5;
  const mix = (n: number): void => {
    for (let b = 0; b < 3; b++) {
      h ^= (n >>> (8 * b)) & 0xff;
      h = Math.imul(h, 0x01000193);
    }
  };
  const str = (s: string): void => {
    for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
  };
  for (let y = 0; y < MAP_SIZE; y++) {
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = m.tiles[y][x];
      str(t.terrain);
      mix(t.elevation);
      mix(t.moisture);
      mix(t.fertility);
      str(t.resourceNode);
      mix(t.resourceAmount);
      mix(t.variant);
      str(t.structure);
    }
  }
  for (const s of m.spawns) {
    mix(s.x);
    mix(s.y);
  }
  return (h >>> 0).toString(16);
}

describe('map presets: the list', () => {
  it('has seven presets, each named, labelled for the saved-games list and given a world name', () => {
    expect(ALL).toHaveLength(7);
    expect(new Set(ALL).size).toBe(7);
    for (const id of ALL) {
      expect(MAP_PRESET_INFO[id].label.length).toBeGreaterThan(3);
      expect(MAP_PRESET_INFO[id].blurb.length).toBeGreaterThan(20);
      expect(MAP_PRESET_LABELS[id]).toBe(MAP_PRESET_INFO[id].label);
      expect(worldNameForPreset(id)).toBe(MAP_PRESET_INFO[id].worldName);
    }
    expect(worldNameForPreset('not_a_preset')).toBeUndefined();
  });
});

describe('map presets: playable maps', () => {
  for (const preset of ALL) {
    it(`${preset}: land and buildable ground in a sane range, every tile well formed, no NaN`, () => {
      const m = map(preset);
      expect(m.tiles).toHaveLength(MAP_SIZE);
      let land = 0;
      let buildable = 0;
      let malformed = 0;
      for (let y = 0; y < MAP_SIZE; y++) {
        expect(m.tiles[y]).toHaveLength(MAP_SIZE);
        for (let x = 0; x < MAP_SIZE; x++) {
          const t = m.tiles[y][x];
          const water = t.terrain === 'water' || t.terrain === 'deep_water';
          const ok =
            t.x === x &&
            t.y === y &&
            Number.isInteger(t.elevation) &&
            t.elevation >= 0 &&
            t.elevation <= 4 &&
            Number.isFinite(t.moisture) &&
            Number.isFinite(t.fertility) &&
            Number.isFinite(t.resourceAmount) &&
            Number.isFinite(t.landValue) &&
            // Water terrain exactly where the elevation is 0.
            water === (t.elevation === 0);
          if (!ok) malformed++;
          if (t.elevation > 0) land++;
          if (isBuildableTile(t)) buildable++;
        }
      }
      expect(malformed).toBe(0);
      const total = MAP_SIZE * MAP_SIZE;
      expect(land / total).toBeGreaterThan(0.25);
      expect(land / total).toBeLessThan(0.85);
      expect(buildable / total).toBeGreaterThan(0.2);
    });

    it(`${preset}: three capitals on dry buildable ground, apart from each other, each in a big buildable region`, () => {
      const m = map(preset);
      expect(m.spawns).toHaveLength(3);
      const land = labelRegions(m.tiles, isBuildableTile);
      for (const s of m.spawns) {
        expect(s.x).toBeGreaterThanOrEqual(2);
        expect(s.y).toBeGreaterThanOrEqual(2);
        expect(s.x).toBeLessThanOrEqual(MAP_SIZE - 3);
        expect(s.y).toBeLessThanOrEqual(MAP_SIZE - 3);
        const t = m.tiles[s.y][s.x];
        expect(t.elevation).toBe(1);
        expect(['fertile', 'grass']).toContain(t.terrain);
        const id = land.comp[s.y * MAP_SIZE + s.x];
        expect(id).toBeGreaterThanOrEqual(0);
        expect(land.sizes[id]).toBeGreaterThanOrEqual(900);
      }
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          expect(Math.hypot(m.spawns[i].x - m.spawns[j].x, m.spawns[i].y - m.spawns[j].y)).toBeGreaterThan(40);
        }
      }
    });
  }
});

describe('map presets: a coastline near every capital', () => {
  for (const preset of ALL) {
    // The new and the tuned presets promise open water within GUARANTEED_COAST_TILES of each capital. The two original
    // presets that were left byte-for-byte alone keep whatever shore they always had, so they get a looser bound.
    const guaranteed = preset !== 'living_pantheon' && preset !== 'twin_continents';
    const limit = guaranteed ? GUARANTEED_COAST_TILES : 40;
    it(`${preset}: open water within ${limit} tiles of each capital`, () => {
      const m = map(preset);
      const water = labelRegions(m.tiles, isWaterTile);
      for (const s of m.spawns) {
        if (guaranteed) {
          const sea = nearestSea(m.tiles, water, s, 60);
          expect(sea).not.toBeNull();
          expect(sea!.d).toBeLessThanOrEqual(limit);
          expect(water.sizes[water.comp[sea!.y * MAP_SIZE + sea!.x]]).toBeGreaterThanOrEqual(SEA_MIN_TILES);
        } else {
          let best = Infinity;
          for (let y = Math.max(0, s.y - limit); y <= Math.min(MAP_SIZE - 1, s.y + limit); y++) {
            for (let x = Math.max(0, s.x - limit); x <= Math.min(MAP_SIZE - 1, s.x + limit); x++) {
              if (m.tiles[y][x].elevation === 0) best = Math.min(best, Math.hypot(x - s.x, y - s.y));
            }
          }
          expect(best).toBeLessThanOrEqual(limit);
        }
      }
    });
  }
});

describe('map presets: no capital is cut off', () => {
  // twin_continents is deliberately two continents split by a wide channel (its output is pinned to main), so its
  // eastern and western capitals need a bridge or a ship. Every other preset guarantees a land or sea route.
  for (const preset of ALL.filter((p) => p !== 'twin_continents')) {
    it(`${preset}: every pair of capitals shares buildable land or the same sea`, () => {
      const m = map(preset);
      const land = labelRegions(m.tiles, isBuildableTile);
      const water = labelRegions(m.tiles, isWaterTile);
      const seaOf = (s: { x: number; y: number }): number => {
        const n = nearestSea(m.tiles, water, s, 60);
        return n ? water.comp[n.y * MAP_SIZE + n.x] : -1;
      };
      for (let i = 0; i < 3; i++) {
        for (let j = i + 1; j < 3; j++) {
          const a = land.comp[m.spawns[i].y * MAP_SIZE + m.spawns[i].x];
          const b = land.comp[m.spawns[j].y * MAP_SIZE + m.spawns[j].x];
          const byLand = a >= 0 && a === b;
          const bySea = seaOf(m.spawns[i]) >= 0 && seaOf(m.spawns[i]) === seaOf(m.spawns[j]);
          expect(byLand || bySea).toBe(true);
        }
      }
    });
  }

  it('the new presets keep that promise on other seeds too', () => {
    for (const preset of NEW_PRESETS) {
      for (const seed of [7, 4242]) {
        const m = map(preset, seed);
        const land = labelRegions(m.tiles, isBuildableTile);
        const water = labelRegions(m.tiles, isWaterTile);
        for (const s of m.spawns) {
          expect(m.tiles[s.y][s.x].elevation).toBe(1);
          const sea = nearestSea(m.tiles, water, s, 60);
          expect(sea).not.toBeNull();
          expect(sea!.d).toBeLessThanOrEqual(GUARANTEED_COAST_TILES);
          expect(land.sizes[land.comp[s.y * MAP_SIZE + s.x]]).toBeGreaterThanOrEqual(900);
        }
      }
    }
  });
});

describe('map presets: deterministic', () => {
  for (const preset of ALL) {
    it(`${preset}: the same seed gives the same map, another seed gives another`, () => {
      const a = fingerprint(createWorldMap(preset, 31337));
      const b = fingerprint(createWorldMap(preset, 31337));
      const c = fingerprint(createWorldMap(preset, 31338));
      expect(a).toBe(b);
      expect(c).not.toBe(a);
    });
  }
});

describe('map presets: the originals did not drift', () => {
  // Fingerprints of the four original presets, taken from main (608302d) before any world-gen change.
  const ORIGINAL: Record<string, Record<number, string>> = {
    living_pantheon: { 2026: '2c774640', 7: 'cfcc47f6' },
    twin_continents: { 2026: '9451a1ef', 7: '6242bb2c' },
    archipelago_realms: { 2026: '1c686bee', 7: 'd8fc06b5' },
    volcanic_caldera: { 2026: '42dec4a2', 7: '129b7eb1' },
  };
  for (const preset of ['living_pantheon', 'twin_continents'] as const) {
    it(`${preset} generates exactly what it did before (seeds 2026 and 7)`, () => {
      expect(fingerprint(createWorldMap(preset, 2026))).toBe(ORIGINAL[preset][2026]);
      expect(fingerprint(createWorldMap(preset, 7))).toBe(ORIGINAL[preset][7]);
    });
  }
  for (const preset of ['archipelago_realms', 'volcanic_caldera'] as const) {
    it(`${preset} was tuned on purpose: it no longer matches main, and is pinned to the tuned output`, () => {
      const tuned: Record<string, Record<number, string>> = {
        archipelago_realms: { 2026: '3a72b46d', 7: '7640ceeb' },
        volcanic_caldera: { 2026: '3835f069', 7: 'b616147d' },
      };
      for (const seed of [2026, 7]) {
        const fp = fingerprint(createWorldMap(preset, seed));
        expect(fp).not.toBe(ORIGINAL[preset][seed]);
        expect(fp).toBe(tuned[preset][seed]);
      }
    });
  }
});

describe('map presets: what the tuning fixed', () => {
  it('Archipelago: islands are big enough to build on, and no capital sits far from its shore', () => {
    const m = map('archipelago_realms');
    const land = labelRegions(m.tiles, (t) => t.elevation >= 1);
    // Every land region holds a capital or is at least 90 tiles: no unbuildable specks left.
    const holdsCapital = new Set(m.spawns.map((s) => land.comp[s.y * MAP_SIZE + s.x]));
    land.sizes.forEach((n, id) => {
      if (!holdsCapital.has(id)) expect(n).toBeGreaterThanOrEqual(90);
    });
  });

  it('Caldera: the rim has passes, so the crater floor can be walked into from outside', () => {
    const m = map('volcanic_caldera');
    const half = MAP_SIZE / 2;
    const passable = labelRegions(m.tiles, (t) => t.elevation >= 1 && t.elevation <= 2);
    // The crater floor (a few tiles out from the lava lake) and a capital's land are one region.
    const floor = passable.comp[Math.round(half + 14) * MAP_SIZE + Math.round(half)];
    const capital = passable.comp[m.spawns[0].y * MAP_SIZE + m.spawns[0].x];
    expect(floor).toBeGreaterThanOrEqual(0);
    expect(floor).toBe(capital);
    // The lava lake itself still exists.
    let lava = 0;
    for (const row of m.tiles) for (const t of row) if (t.terrain === 'lava') lava++;
    expect(lava).toBeGreaterThan(100);
  });
});

describe('map presets: the new maps have the right character', () => {
  it('Alpine Fjords: high snow-line peaks, deep inlets, and flat valley floors between them', () => {
    const m = map('alpine_fjord');
    let peaks = 0;
    let deep = 0;
    for (const row of m.tiles) {
      for (const t of row) {
        if (t.elevation === 4) peaks++;
        if (t.terrain === 'deep_water') deep++;
      }
    }
    expect(peaks).toBeGreaterThan(1500);
    expect(deep).toBeGreaterThan(5000);
    // Valley floors: a capital's surroundings are flat (elevation 1) while mountains stand within a short walk.
    for (const s of m.spawns) {
      let flat = 0;
      let high = 0;
      for (let dy = -22; dy <= 22; dy++) {
        for (let dx = -22; dx <= 22; dx++) {
          const t = m.tiles[Math.max(0, Math.min(MAP_SIZE - 1, s.y + dy))][Math.max(0, Math.min(MAP_SIZE - 1, s.x + dx))];
          if (t.elevation === 1) flat++;
          if (t.elevation >= 3) high++;
        }
      }
      expect(flat).toBeGreaterThan(300);
      expect(high).toBeGreaterThan(30);
    }
  });

  it('River Delta: one big river that splits into many channels before the sea, on flat fertile land', () => {
    const m = map('river_delta');
    const water = labelRegions(m.tiles, isWaterTile);
    // River and sea are one body (the river reaches the sea).
    const north = water.comp[2 * MAP_SIZE + MAP_SIZE / 2];
    const south = water.comp[(MAP_SIZE - 5) * MAP_SIZE + MAP_SIZE / 2];
    expect(north).toBeGreaterThanOrEqual(0);
    expect(north).toBe(south);
    // Count the water runs along a row across the delta: several channels, not one.
    const runs = (y: number): number => {
      let n = 0;
      let inWater = false;
      for (let x = 0; x < MAP_SIZE; x++) {
        const w = m.tiles[y][x].elevation === 0 && water.comp[y * MAP_SIZE + x] === north && x > 40 && x < MAP_SIZE - 40;
        if (w && !inWater) n++;
        inWater = w;
      }
      return n;
    };
    expect(runs(Math.round(MAP_SIZE * 0.2))).toBeLessThanOrEqual(2);
    expect(Math.max(runs(Math.round(MAP_SIZE * 0.72)), runs(Math.round(MAP_SIZE * 0.75)), runs(Math.round(MAP_SIZE * 0.77)))).toBeGreaterThanOrEqual(4);
    let flat = 0;
    let fertile = 0;
    let land = 0;
    for (const row of m.tiles) {
      for (const t of row) {
        if (t.elevation > 0) land++;
        if (t.elevation === 1) flat++;
        if (t.terrain === 'fertile') fertile++;
      }
    }
    expect(flat / land).toBeGreaterThan(0.8);
    expect(fertile / land).toBeGreaterThan(0.15);
  });

  it('Twin Peninsulas: two arms around a bay, joined by land, with a sheltered inner bay behind the isthmus', () => {
    const m = map('twin_peninsula');
    const land = labelRegions(m.tiles, (t) => t.elevation >= 1);
    // One landmass.
    expect(land.sizes.filter((n) => n > 500)).toHaveLength(1);
    // A row through the middle of the arms crosses land, open bay, land.
    const row = Math.round(MAP_SIZE * 0.6);
    let leftLand = false;
    let bay = 0;
    let rightLand = false;
    for (let x = 0; x < MAP_SIZE; x++) {
      const t = m.tiles[row][x];
      if (x < MAP_SIZE * 0.4 && t.elevation > 0) leftLand = true;
      if (x >= MAP_SIZE * 0.4 && x < MAP_SIZE * 0.6 && t.elevation === 0) bay++;
      if (x >= MAP_SIZE * 0.6 && t.elevation > 0) rightLand = true;
    }
    expect(leftLand).toBe(true);
    expect(rightLand).toBe(true);
    expect(bay).toBeGreaterThan(30);
    // The isthmus: land across the middle of the bay a little further north.
    const isthmusRow = Math.round(MAP_SIZE * 0.46);
    for (let x = Math.round(MAP_SIZE * 0.4); x < Math.round(MAP_SIZE * 0.6); x++) {
      expect(m.tiles[isthmusRow][x].elevation).toBeGreaterThanOrEqual(1);
    }
  });
});

describe('map presets: a new world on each preset starts properly', () => {
  for (const preset of NEW_PRESETS) {
    it(`${preset}: WorldState starts with its own name and a town hall for each civ on dry land`, () => {
      const w = new WorldState(preset, SEED);
      expect(w.worldName).toBe(MAP_PRESET_INFO[preset].worldName);
      expect(w.civs.length).toBe(3);
      for (const civ of w.civs) {
        expect(civ.capital).not.toBeNull();
        const t = w.tiles[civ.capital!.y][civ.capital!.x];
        expect(t.structure).toBe('town_hall');
        expect(t.elevation).toBeGreaterThanOrEqual(1);
      }
    });
  }
});

describe('map presets: thumbnails', () => {
  it('previewPixels paints an opaque square image with a dot for each capital, and differs per preset', () => {
    const size = 48;
    const seen = new Set<string>();
    for (const preset of ALL) {
      const m = map(preset);
      const px = previewPixels(m.tiles, m.spawns, size);
      expect(px.length).toBe(size * size * 4);
      for (let i = 3; i < px.length; i += 4) expect(px[i]).toBe(255);
      let dots = 0;
      for (let i = 0; i < px.length; i += 4) if (px[i] === 253 && px[i + 1] === 224 && px[i + 2] === 71) dots++;
      expect(dots).toBeGreaterThanOrEqual(3);
      seen.add(Array.from(px.slice(0, 4000)).join(','));
    }
    expect(seen.size).toBe(ALL.length);
  });
});
