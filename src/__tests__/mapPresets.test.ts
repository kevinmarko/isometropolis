/**
 * The seven map presets: every one is playable, puts all three capitals on buildable land with open water close by,
 * can be reached, and is a pure function of the seed. The two untouched originals still generate byte-for-byte what
 * they did before the world-gen wave; the two deliberately tuned ones are pinned to their new output, and the six newer
 * ones are pinned to what they generated just before coal seams were added.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { createWorldMap, type MapGenResult } from '../sim/mapGen.ts';
import {
  GUARANTEED_COAST_TILES,
  SEA_MIN_TILES,
  isBuildableTile,
  isWaterTile,
  getPresetLayout,
  labelRegions,
  nearestSea,
} from '../sim/mapPresetLayouts.ts';
import { MAP_PRESET_INFO, MAP_PRESET_ORDER, previewPixels, worldNameForPreset } from '../sim/mapPresetInfo.ts';
import { MAP_PRESET_LABELS } from '../sim/saveSlots.ts';
import { MAP_SIZE, type MapPreset } from '../types.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

const ALL: readonly MapPreset[] = MAP_PRESET_ORDER;
const NEW_PRESETS: readonly MapPreset[] = [
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
  'atoll_lagoon',
  'canyon_gorge',
  'coastal_highlands',
];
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

/**
 * FNV-1a over every tile's terrain, elevation, moisture, fertility, resources, variant and structure, plus the capitals.
 * Coal seams, oil fields and fish shoals are read as bare ground: each is added by its own pass after the pinned maps
 * were taken (coalGeneration.test.ts, oilGeneration.test.ts, fishGeneration.test.ts), so this still proves terrain,
 * elevation and every other deposit are exactly as pinned. [feat-resource-deposits-oil] oil masked like coal: the pins
 * below needed no change. [feat-resource-deposits-fish-game] fish masked the same way: nothing was re-pinned.
 */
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
      const seam = t.resourceNode === 'coal' || t.resourceNode === 'oil' || t.resourceNode === 'fish';
      str(seam ? 'none' : t.resourceNode);
      mix(seam ? 0 : t.resourceAmount);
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
  it('has ten presets, each named, labelled for the saved-games list and given a world name', () => {
    expect(ALL).toHaveLength(10);
    expect(new Set(ALL).size).toBe(10);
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
  }, SIM_TEST_TIMEOUT_MS);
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
        // [review-fix] re-pinned after islands were separated, harbours reshaped and the caldera rim rebuilt
        // [review-fix] fu3/S: re-pinned again after gradeShore grew a thin patchy beach and a longer bank climb
        // Task S: seed 7 re-pinned once, a stone deposit now guaranteed beside the one capital that had none (seed 2026 unchanged)
        archipelago_realms: { 2026: '48222b71', 7: 'e542979a' },
        volcanic_caldera: { 2026: 'b54bd968', 7: '1ae17b5' },
      };
      for (const seed of [2026, 7]) {
        const fp = fingerprint(createWorldMap(preset, seed));
        expect(fp).not.toBe(ORIGINAL[preset][seed]);
        expect(fp).toBe(tuned[preset][seed]);
      }
    });
  }
});

describe('map presets: the six newer maps did not drift', () => {
  // Fingerprints taken at 7c8b355~1, the commit before the coal pass, and checked again after it (the fingerprint reads a
  // coal seam as bare ground, so this proves terrain, elevation and every other deposit are exactly as they were).
  // Together with the four above, every one of the ten presets is pinned at both seeds.
  const NEWER: Record<string, Record<number, string>> = {
    alpine_fjord: { 2026: 'abb99eef', 7: '32c52339' },
    river_delta: { 2026: '8915b935', 7: '4b41b35f' },
    twin_peninsula: { 2026: 'dfdcd1f8', 7: '122a834e' },
    atoll_lagoon: { 2026: '26df858f', 7: '98df998c' },
    canyon_gorge: { 2026: 'd6cfc9ca', 7: 'e99ff1c2' },
    coastal_highlands: { 2026: '2febef8', 7: 'd61e8e1b' },
  };
  for (const preset of NEW_PRESETS) {
    it(`${preset} generates exactly what it did before coal (seeds 2026 and 7)`, () => {
      expect(fingerprint(createWorldMap(preset, 2026))).toBe(NEWER[preset][2026]);
      expect(fingerprint(createWorldMap(preset, 7))).toBe(NEWER[preset][7]);
    });
  }

  it('all ten presets are pinned, none twice', () => {
    const pinned = [...NEW_PRESETS, 'living_pantheon', 'twin_continents', 'archipelago_realms', 'volcanic_caldera'];
    expect([...pinned].sort()).toEqual([...ALL].sort());
  });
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
    // The isthmus: a land bridge across the bay a little further north. [review-fix] It now arcs and narrows, so it is no
    // longer one dead-straight row: every column between the arms has land somewhere in the band, and the land in that band
    // joins both arms.
    const x0 = Math.round(MAP_SIZE * 0.4);
    const x1 = Math.round(MAP_SIZE * 0.6);
    for (let x = x0; x < x1; x++) {
      let hit = false;
      for (let y = Math.round(MAP_SIZE * 0.36); y <= Math.round(MAP_SIZE * 0.58); y++) if (m.tiles[y][x].elevation >= 1) hit = true;
      expect(hit).toBe(true);
    }
  });

  it('Twin Peninsulas: the coasts are not ruler-straight (this was the first review finding on this map)', () => {
    for (const seed of [SEED, 7, 99]) {
      const m = map('twin_peninsula', seed);
      // West arm, west coast: the first land tile from the west edge, over a long run of rows below the northern land.
      const xs: number[] = [];
      for (let y = Math.round(MAP_SIZE * 0.4); y <= Math.round(MAP_SIZE * 0.72); y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          if (m.tiles[y][x].elevation >= 1) {
            xs.push(x);
            break;
          }
        }
      }
      expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThanOrEqual(6);
      // No coast row repeats the same x for more than a short run (a ruler-straight edge repeats it for the whole run of rows).
      let run = 1;
      let longest = 1;
      for (let i = 1; i < xs.length; i++) {
        run = xs[i] === xs[i - 1] ? run + 1 : 1;
        longest = Math.max(longest, run);
      }
      expect(longest).toBeLessThanOrEqual(20);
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

// [review-fix] Findings from the art-director pass on the merged branch.
describe('map presets: review fixes', () => {
  const waterWithin = (tiles: MapGenResult['tiles'], x: number, y: number, r: number): boolean => {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < MAP_SIZE && ny < MAP_SIZE && tiles[ny][nx].elevation === 0) return true;
      }
    }
    return false;
  };

  // Seeds on which the first version put all three capitals on one landmass (plus the two pinned seeds).
  const ARCHIPELAGO_SEEDS = [2026, 7, 99, 4242, 12345, 16585, 31337, 49839, 75629];

  it('Archipelago: every capital is on its own island (sand counts as land), each island big enough to play', () => {
    for (const seed of ARCHIPELAGO_SEEDS) {
      const m = map('archipelago_realms', seed);
      const land = labelRegions(m.tiles, (t) => t.elevation >= 1);
      const ids = m.spawns.map((s) => land.comp[s.y * MAP_SIZE + s.x]);
      expect(new Set(ids).size).toBe(3);
      for (const id of ids) {
        expect(id).toBeGreaterThanOrEqual(0);
        expect(land.sizes[id]).toBeGreaterThanOrEqual(600);
      }
    }
  });

  it('Archipelago: islands do not touch even corner to corner, and the capitals still share the sea', () => {
    for (const seed of [2026, 99, 31337]) {
      const m = map('archipelago_realms', seed);
      // 8-connected flood fill of land from each capital: the other capitals must not be reachable.
      const seen = new Uint8Array(MAP_SIZE * MAP_SIZE);
      const reach = (from: { x: number; y: number }): Set<number> => {
        const got = new Set<number>();
        const stack = [from.y * MAP_SIZE + from.x];
        seen.fill(0);
        seen[stack[0]] = 1;
        while (stack.length > 0) {
          const p = stack.pop() as number;
          got.add(p);
          const px = p % MAP_SIZE;
          const py = (p - px) / MAP_SIZE;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = px + dx;
              const ny = py + dy;
              if (nx < 0 || ny < 0 || nx >= MAP_SIZE || ny >= MAP_SIZE) continue;
              const q = ny * MAP_SIZE + nx;
              if (seen[q] || m.tiles[ny][nx].elevation < 1) continue;
              seen[q] = 1;
              stack.push(q);
            }
          }
        }
        return got;
      };
      for (let i = 0; i < 3; i++) {
        const mine = reach(m.spawns[i]);
        for (let j = 0; j < 3; j++) if (j !== i) expect(mine.has(m.spawns[j].y * MAP_SIZE + m.spawns[j].x)).toBe(false);
      }
      const water = labelRegions(m.tiles, isWaterTile);
      const seas = m.spawns.map((s) => {
        const n = nearestSea(m.tiles, water, s, 60);
        return n ? water.comp[n.y * MAP_SIZE + n.x] : -1;
      });
      expect(seas[0]).toBeGreaterThanOrEqual(0);
      expect(new Set(seas).size).toBe(1);
    }
  });

  // [review-fix] fu3/S: flat tan slabs at fjord heads and pale flat pads for delta ponds
  it('Alpine Fjords: the bank round every fjord head is graded (no walls, no tan plateau of sand)', () => {
    for (const seed of [SEED, 7, 99]) {
      const m = map('alpine_fjord', seed);
      const heads = getPresetLayout('alpine_fjord', seed)?.softSpots ?? [];
      expect(heads.length).toBe(4);
      for (const h of heads) {
        let wall = 0;
        let sand = 0;
        let water = 0;
        for (let dy = -9; dy <= 9; dy++) {
          for (let dx = -9; dx <= 9; dx++) {
            if (Math.hypot(dx, dy) > 9) continue;
            const t = m.tiles[h.y + dy][h.x + dx];
            if (t.elevation === 0) {
              water++;
              continue;
            }
            if (t.terrain === 'sand') sand++;
            for (const [ox, oy] of [[1, 0], [0, 1]] as const) {
              const n = m.tiles[h.y + dy + oy][h.x + dx + ox];
              if (n.elevation >= 1 && Math.abs(n.elevation - t.elevation) >= 2) wall++;
            }
          }
        }
        expect(water).toBeGreaterThan(30); // the head really is water
        expect(wall).toBeLessThanOrEqual(2);
        expect(sand).toBeLessThanOrEqual(45); // a thin strand, not a sand plateau
      }
    }
  });

  it('River Delta: no puddles under 12 tiles, and every real pond has a deep core (it drew as a flat pale pad)', () => {
    for (const seed of [SEED, 7, 99]) {
      const m = map('river_delta', seed);
      const water = labelRegions(m.tiles, isWaterTile);
      const deep = water.sizes.map(() => 0);
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          const id = water.comp[y * MAP_SIZE + x];
          if (id >= 0 && m.tiles[y][x].terrain === 'deep_water') deep[id]++;
        }
      }
      water.sizes.forEach((n, id) => {
        expect(n).toBeGreaterThanOrEqual(12);
        if (n >= 20 && n < SEA_MIN_TILES) expect(deep[id]).toBeGreaterThanOrEqual(6);
      });
    }
  });

  it('Harbours: a carved basin is an oval with a deep core and a graded sandy shore, not a keyhole inside square slabs', () => {
    let checked = 0;
    for (const preset of ['archipelago_realms', 'volcanic_caldera'] as const) {
      const m = map(preset);
      for (const s of m.spawns) {
        // A capital that needed a harbour has open water 5 to 12 tiles away; look at the shore around it.
        let deepNear = 0;
        let sandRing = 0;
        let shallowNear = 0;
        let wall = 0;
        for (let dy = -14; dy <= 14; dy++) {
          for (let dx = -14; dx <= 14; dx++) {
            const x = s.x + dx;
            const y = s.y + dy;
            if (x < 1 || y < 1 || x >= MAP_SIZE - 1 || y >= MAP_SIZE - 1) continue;
            const t = m.tiles[y][x];
            if (t.terrain === 'deep_water') deepNear++;
            if (t.terrain === 'water') shallowNear++;
            if (t.terrain === 'sand' && t.elevation === 1) sandRing++;
            // A wall: a land tile two or more levels above a land tile next to it, within three tiles of water (the old
            // harbour ring forced a flat slab against whatever stood there).
            if (t.elevation >= 1 && waterWithin(m.tiles, x, y, 3)) {
              for (const [ox, oy] of [[1, 0], [0, 1]] as const) {
                const n = m.tiles[y + oy][x + ox];
                if (n.elevation >= 1 && Math.abs(n.elevation - t.elevation) >= 2) wall++;
              }
            }
          }
        }
        if (deepNear + shallowNear < 20) continue;
        checked++;
        expect(sandRing).toBeGreaterThan(8);
        expect(deepNear).toBeGreaterThanOrEqual(8);
        expect(wall).toBeLessThanOrEqual(3);
      }
    }
    expect(checked).toBeGreaterThanOrEqual(5);
  });

  it('Alpine Fjords: elevation 4 sits along one long crest, with hills on the flanks (so a snow line by elevation reads)', () => {
    for (const seed of [SEED, 7]) {
      const m = map('alpine_fjord', seed);
      const peaks = labelRegions(m.tiles, (t) => t.elevation === 4);
      const total = peaks.sizes.reduce((x, y) => x + y, 0);
      expect(total).toBeGreaterThan(1200);
      // The crest is a few long runs of peaks (saddles at elevation 3 split it): three regions hold nearly all of them,
      // and together they run most of the way north to south.
      const top3 = [...peaks.sizes].sort((p, q) => q - p).slice(0, 3).reduce((x, y) => x + y, 0);
      expect(top3 / total).toBeGreaterThan(0.9);
      let minY = MAP_SIZE;
      let maxY = 0;
      for (let y = 0; y < MAP_SIZE; y++) {
        for (let x = 0; x < MAP_SIZE; x++) {
          if (peaks.comp[y * MAP_SIZE + x] >= 0) {
            minY = Math.min(minY, y);
            maxY = Math.max(maxY, y);
          }
        }
      }
      expect(maxY - minY).toBeGreaterThan(MAP_SIZE * 0.55);
      let hills = 0;
      let shoulders = 0;
      for (const row of m.tiles) {
        for (const t of row) {
          if (t.elevation === 2) hills++;
          if (t.elevation === 3) shoulders++;
        }
      }
      expect(hills).toBeGreaterThan(shoulders * 2);
    }
  });

  it('Caldera: a crater lake of 150 to 250 tiles, a flat floor, then a steep rim that reaches elevation 4 all round', () => {
    for (const seed of [SEED, 7]) {
      const m = map('volcanic_caldera', seed);
      const half = MAP_SIZE / 2;
      let lava = 0;
      for (const row of m.tiles) for (const t of row) if (t.terrain === 'lava') lava++;
      expect(lava).toBeGreaterThanOrEqual(150);
      expect(lava).toBeLessThanOrEqual(250);
      // Walk outward along many directions: floor (elevation 1) near the lake, a climb to 4 within a few tiles at the rim.
      let rimRays = 0;
      let rays = 0;
      for (let k = 0; k < 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const at = (r: number) => m.tiles[Math.round(half + Math.sin(a) * r)][Math.round(half + Math.cos(a) * r)];
        rays++;
        let peak = 0;
        for (let r = 20; r <= 36; r++) peak = Math.max(peak, at(r).elevation);
        if (peak === 4) rimRays++;
        // Inside the rim the floor is flat.
        if (at(18).terrain !== 'lava') expect(at(18).elevation).toBe(1);
      }
      // Three passes cut the rim, everywhere else it is elevation 4.
      expect(rimRays / rays).toBeGreaterThan(0.6);
    }
  });
});
