import {
  CIV_PRESETS,
  STRUCTURE_DEFS,
  createDefaultBudget,
  getStructureDensityTier,
  getStructureZoneCategory,
} from './constants.ts';
import {
  Civilization,
  Coord,
  ElevationLevel,
  EraId,
  MAP_SIZE,
  MapGenOptions,
  MapPreset,
  RelationState,
  ResourceNode,
  StructureType,
  TerrainType,
  Tile,
  UnitRole,
  WorldContext,
} from '../types.ts';
import { withCanonicalTileShape } from './tileShape.ts';
// [feat-resource-deposits-fish-game]
import { FISH_REACH, FISH_TILE_FULL, isFishShoal } from './fishing.ts';
// [/feat-resource-deposits-fish-game]
// [feat-worldgen-terraform]
import { finalizePresetMap, getPresetLayout, labelRegions } from './mapPresetLayouts.ts';
// [/feat-worldgen-terraform]
import {
  createDefaultDemographics,
  createDefaultMigration,
  createDefaultWorkforce,
} from './workforce.ts';
import {
  createDefaultCurationState,
  createDefaultTourismReport,
} from './tourism.ts';

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash2D(ix: number, iy: number, seed: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

function fbm(x: number, y: number, seed: number): number {
  let val = 0;
  let amp = 0.55;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < 4; i++) {
    val += amp * valueNoise(x * freq, y * freq, seed + i * 97);
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return val / norm;
}

function dist(x1: number, y1: number, x2: number, y2: number): number {
  return Math.hypot(x2 - x1, y2 - y1);
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface MapGenResult {
  tiles: Tile[][];
  spawns: Coord[];
}

/** Deterministic integer seed parser supporting both numeric strings ("2026") and text seeds ("Tokyo Bay"). */
export function hashSeedString(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 2026;
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isFinite(parsed)) return Math.abs(Math.floor(parsed)) % 100000;
  }
  let h = 2166136261;
  for (let i = 0; i < trimmed.length; i++) {
    h ^= trimmed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return 1 + ((h >>> 0) % 99999);
}

export function createWorldMap(preset: MapPreset, seed = 2026, opts: MapGenOptions = {}): MapGenResult {
  const waterShift = clamp(opts.waterLevel ?? 0, -0.5, 0.5);
  const mountainShift = clamp(opts.mountains ?? 0, -0.5, 0.5);
  const forestShift = clamp(opts.forests ?? 0, -0.5, 0.5);
  const extraRivers = clamp(Math.round(opts.rivers ?? 0), 0, 4);
  const resourceShift = clamp(opts.resources ?? 0, -0.5, 0.5);

  const rng = mulberry32(seed);
  const tiles: Tile[][] = [];
  const half = MAP_SIZE / 2;
  const scale = MAP_SIZE / 84;
  const sp = (v: number): number => clamp(Math.round(v * scale), 6, MAP_SIZE - 7);

  const presetSpawns: Record<MapPreset, Coord[]> = {
    living_pantheon: [
      { x: sp(16), y: sp(45) }, // Solaris (West Peninsula)
      { x: sp(62), y: sp(20) }, // Azurea (Northeast Haven)
      { x: sp(62), y: sp(64) }, // Sylvan (Southeast Heartland)
    ],
    archipelago_realms: [
      { x: sp(20), y: sp(21) },
      { x: sp(63), y: sp(24) },
      { x: sp(42), y: sp(63) },
    ],
    twin_continents: [
      { x: sp(21), y: sp(36) },
      { x: sp(62), y: sp(27) },
      { x: sp(62), y: sp(59) },
    ],
    volcanic_caldera: [
      { x: sp(18), y: sp(21) },
      { x: sp(64), y: sp(22) },
      { x: sp(42), y: sp(66) },
    ],
    // [feat-worldgen-terraform] the real capitals of these come from their layout (mapPresetLayouts.ts)
    alpine_fjord: [],
    river_delta: [],
    twin_peninsula: [],
    atoll_lagoon: [],
    canyon_gorge: [],
    coastal_highlands: [],
    // [/feat-worldgen-terraform]
  };

  // [feat-worldgen-terraform]
  const layout = getPresetLayout(preset, seed);
  const spawns = layout ? layout.spawns : presetSpawns[preset];
  // [/feat-worldgen-terraform]
  const baseFreq = 0.06 / Math.sqrt(scale);

  for (let y = 0; y < MAP_SIZE; y++) {
    const row: Tile[] = [];
    for (let x = 0; x < MAP_SIZE; x++) {
      const n = fbm(x * baseFreq, y * baseFreq, seed);
      const detail = fbm(x * 0.14, y * 0.14, seed + 503);
      const edgeDist = Math.max(Math.abs(x - half) / half, Math.abs(y - half) / half);
      const centerDist = dist(x, y, half, half);

      let height = n * 0.85 + detail * 0.25 - Math.pow(edgeDist, 2.4) * 0.55;

      if (preset === 'living_pantheon') {
        // Central bay at center, ringed by lush fertile continents + eastern ridge
        const bayRadius = 16 * scale;
        const spawnRadius = 18 * scale;
        const nearBay = Math.max(0, 1 - centerDist / bayRadius);
        height -= nearBay * 0.48;
        // Smoothly blend toward buildable green terrain (0.44) near each spawn without creating mountain walls
        for (const s of spawns) {
          const ds = dist(x, y, s.x, s.y);
          if (ds < spawnRadius) {
            const blend = Math.max(0, 1 - ds / spawnRadius);
            height = height * (1 - blend * 0.8) + 0.44 * (blend * 0.8);
          }
        }
        if (Math.abs(y - spawns[0].y) < 8 * scale && x > 10 * scale && x < 36 * scale) {
          height = Math.max(height, 0.42);
        }
      } else if (preset === 'archipelago_realms') {
        // [feat-worldgen-terraform] tuned: smaller islands and a lower sea floor keep the three realms on their own
        // islands (they used to merge into one landmass), the capital sits closer to its shore.
        const islandRad = 13 * scale;
        height -= 0.17;
        // [/feat-worldgen-terraform]
        for (const s of spawns) {
          const ds = dist(x, y, s.x, s.y);
          if (ds < islandRad) {
            const blend = Math.max(0, 1 - ds / islandRad);
            height = height * (1 - blend * 0.78) + 0.43 * (blend * 0.78);
          }
        }
      } else if (preset === 'twin_continents') {
        const channel = Math.exp(-Math.pow((x - half) / (6.2 * scale), 2));
        height = height + 0.06 - channel * 0.52;
      } else if (preset === 'volcanic_caldera') {
        height += 0.05;
        // [feat-worldgen-terraform] tuned: a ring-shaped rim (it used to be a solid cone with lava on the summit)
        // with three passes cut through it and a flat crater floor inside, so the crater can be reached and used.
        // [review-fix] A steeper, higher rim: a narrow inner wall that climbs from the floor to elevation 4 in a few
        // tiles, a longer outer slope, and a floor that stays flat right up to the foot of the wall.
        const rr = centerDist / scale;
        const rimC = 9.0;
        let rim = Math.exp(-Math.pow((rr - rimC) / (rr < rimC ? 1.25 : 2.0), 2));
        const ang = Math.atan2(y - half, x - half);
        let pass = 0;
        for (let k = 0; k < 3; k++) {
          let da = Math.abs(ang - (Math.PI / 2 + k * ((Math.PI * 2) / 3)));
          if (da > Math.PI) da = Math.PI * 2 - da;
          pass = Math.max(pass, Math.exp(-Math.pow((da * rr) / 1.7, 2)));
        }
        rim *= 1 - 0.88 * pass;
        height += rim * 0.66;
        if (rr < 7.6) {
          const w = 0.92 * (1 - clamp((rr - 6.0) / 1.6, 0, 1));
          height = height * (1 - w) + 0.45 * w;
        }
        // [/feat-worldgen-terraform]
      } else if (layout) {
        // [feat-worldgen-terraform] alpine_fjord, river_delta, twin_peninsula, atoll_lagoon, canyon_gorge, coastal_highlands
        height = layout.shape(x, y, height);
        // [/feat-worldgen-terraform]
      }

      if (waterShift !== 0) {
        height -= waterShift * 0.22;
      }
      if (mountainShift > 0 && height > 0.38) {
        height += (height - 0.38) * mountainShift * 1.15;
      } else if (mountainShift < 0 && height > 0.45) {
        height -= (height - 0.45) * Math.abs(mountainShift) * 1.15;
      }

      let elevation: ElevationLevel = 1;
      let terrain: TerrainType = 'grass';
      let resourceNode: ResourceNode = 'none';
      let resourceAmount = 0;

      if (height < 0.25) {
        elevation = 0;
        terrain = height < 0.16 ? 'deep_water' : 'water';
      } else if (height < 0.31) {
        elevation = 1;
        terrain = 'sand';
      } else if (height < 0.56) {
        elevation = 1;
        const moist = fbm(x * 0.10 + 30, y * 0.10 + 30, seed + 111);
        const effMoist = forestShift !== 0 ? moist + forestShift * 0.26 : moist;
        if (effMoist > 0.64) {
          terrain = 'forest';
          resourceNode = 'timber';
          const baseAmt = 75 + Math.floor(rng() * 45);
          resourceAmount = resourceShift !== 0 ? Math.max(15, Math.round(baseAmt * (1 + resourceShift * 0.9))) : baseAmt;
        } else if (effMoist > 0.52) {
          terrain = 'fertile';
          const berryProb = resourceShift !== 0 ? clamp(0.22 * (1 + resourceShift * 1.2), 0.02, 0.9) : 0.22;
          if (rng() < berryProb) {
            resourceNode = 'berries';
            resourceAmount = resourceShift !== 0 ? Math.max(15, Math.round(45 * (1 + resourceShift * 0.9))) : 45;
          }
        } else {
          terrain = 'grass';
          const berryProb = resourceShift !== 0 ? clamp(0.05 * (1 + resourceShift * 1.5), 0.01, 0.5) : 0.05;
          if (rng() < berryProb) {
            resourceNode = 'berries';
            resourceAmount = resourceShift !== 0 ? Math.max(15, Math.round(40 * (1 + resourceShift * 0.9))) : 40;
          }
        }
      } else if (height < 0.69) {
        elevation = 2;
        terrain = 'hill';
        const hillProb = resourceShift !== 0 ? clamp(0.55 * (1 + resourceShift * 1.1), 0.05, 0.95) : 0.55;
        if (rng() < hillProb) {
          resourceNode = rng() < 0.28 ? 'gold_ore' : 'stone';
          const baseAmt = 100 + Math.floor(rng() * 70);
          resourceAmount = resourceShift !== 0 ? Math.max(20, Math.round(baseAmt * (1 + resourceShift * 0.9))) : baseAmt;
        }
      } else {
        elevation = height > 0.78 ? 4 : 3;
        terrain = 'mountain';
        resourceNode = rng() < 0.32 ? 'gold_ore' : 'stone';
        resourceAmount = resourceShift !== 0 ? Math.max(25, Math.round(140 * (1 + resourceShift * 0.9))) : 140;
      }

      // [review-fix] a smaller lake (about 200 tiles, was about 320) sunk to the floor level: a crater lake, not a raised disc
      if (preset === 'volcanic_caldera' && centerDist < (2.6 + (fbm(x * 0.16, y * 0.16, seed + 777) - 0.5) * 1.1) * scale) {
        elevation = 1;
        terrain = 'lava';
        resourceNode = 'none';
        resourceAmount = 0;
      }

      const moisture =
        terrain === 'deep_water' || terrain === 'water'
          ? 100
          : terrain === 'fertile' || terrain === 'forest'
            ? 75
            : terrain === 'sand' || terrain === 'lava'
              ? 18
              : 50;

      const fertility =
        terrain === 'fertile'
          ? 88
          : terrain === 'forest'
            ? 72
            : terrain === 'grass'
              ? 60
              : terrain === 'sand'
                ? 24
                : 15;

      row.push(withCanonicalTileShape({
        x,
        y,
        terrain,
        elevation,
        moisture,
        fertility,
        resourceNode,
        resourceAmount,
        ownerCivId: null,
        zone: 'none',
        zoneDensity: 1,
        structure: 'none',
        structureEra: 1,
        level: 1,
        hp: 0,
        maxHp: 0,
        buildProgress: 100,
        blessedTimer: 0,
        plagueTimer: 0,
        onFire: 0,
        lavaAge: terrain === 'lava' ? 14 : 0,
        variant: Math.floor(rng() * 4),
        roadConnected: false,
        trafficLoad: 0,
        landValue: terrain === 'water' || terrain === 'deep_water' ? 45 : 38,
        pollution: 0,
        powered: false,
        watered: terrain === 'water' || terrain === 'deep_water' || moisture >= 45,
        missingUtility: 'none',
      }));
    }
    tiles.push(row);
  }

  // Carve safe fertile clearings at spawns and a coastal bay nearby so docks always fit nicely
  spawns.forEach((s, idx) => {
    for (let dy = -6; dy <= 6; dy++) {
      for (let dx = -6; dx <= 6; dx++) {
        const tx = s.x + dx;
        const ty = s.y + dy;
        if (tx <= 1 || ty <= 1 || tx >= MAP_SIZE - 2 || ty >= MAP_SIZE - 2) continue;
        const d = Math.hypot(dx, dy);
        if (d <= 6.2) {
          const tile = tiles[ty][tx];
          tile.elevation = 1;
          tile.terrain = d <= 2.2 ? 'fertile' : 'grass';
          tile.fertility = 82;
          tile.moisture = 72;
          tile.resourceNode = 'none';
          tile.resourceAmount = 0;
        }
      }
    }
    // Add a scenic hill with stone/gold slightly offset and a grove nearby
    const oreX = clamp(s.x + (idx === 0 ? -7 : 7), 2, MAP_SIZE - 3);
    const oreY = clamp(s.y - 5, 2, MAP_SIZE - 3);
    tiles[oreY][oreX].elevation = 2;
    tiles[oreY][oreX].terrain = 'hill';
    tiles[oreY][oreX].resourceNode = 'gold_ore';
    tiles[oreY][oreX].resourceAmount = 160;
    const stX = clamp(oreX + (idx === 0 ? 1 : -1), 2, MAP_SIZE - 3);
    tiles[oreY][stX].elevation = 2;
    tiles[oreY][stX].terrain = 'hill';
    tiles[oreY][stX].resourceNode = 'stone';
    tiles[oreY][stX].resourceAmount = 160;

    // Guarantee a lush forest patch nearby
    for (let fy = s.y + 5; fy <= s.y + 6; fy++) {
      for (let fx = s.x - 2; fx <= s.x + 2; fx++) {
        if (fx > 1 && fy > 1 && fx < MAP_SIZE - 2 && fy < MAP_SIZE - 2) {
          const ft = tiles[fy][fx];
          if (ft.elevation > 0 && ft.terrain !== 'hill') {
            ft.terrain = 'forest';
            ft.resourceNode = 'timber';
            ft.resourceAmount = 95;
          }
        }
      }
    }

    // In living_pantheon, carve a guaranteed shoreline bay touching (s.x towards center) for active Harbor Docks
    if (preset === 'living_pantheon') {
      const bayDirX = s.x < half ? 5 : -5;
      const bayX = clamp(s.x + bayDirX, 3, MAP_SIZE - 4);
      const bayY = s.y;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = 0; dx !== (bayDirX > 0 ? 5 : -5); dx += bayDirX > 0 ? 1 : -1) {
          const wx = clamp(bayX + dx, 2, MAP_SIZE - 3);
          const wy = clamp(bayY + dy, 2, MAP_SIZE - 3);
          tiles[wy][wx].elevation = 0;
          tiles[wy][wx].terrain = 'water';
          tiles[wy][wx].moisture = 100;
          tiles[wy][wx].resourceNode = 'none';
          tiles[wy][wx].resourceAmount = 0;
        }
      }
      // Make land pier tile right beside the bay
      const pierX = clamp(bayX - (bayDirX > 0 ? 1 : -1), 2, MAP_SIZE - 3);
      tiles[bayY][pierX].elevation = 1;
      tiles[bayY][pierX].terrain = 'sand';
    }
  });

  if (extraRivers > 0) {
    carveExtraRivers(tiles, spawns, seed, extraRivers);
  }

  // [feat-worldgen-terraform] coastline near every capital and a route between capitals (new + tuned presets only)
  finalizePresetMap(preset, tiles, spawns, seed);
  // [/feat-worldgen-terraform]

  seedAncientRuins(tiles, spawns, seed);

  // Coal goes in last, in its own pass keyed on hash2D: nothing above (terrain, the other deposits, ruins, the rng
  // sequence) can change, and nothing that reshapes land can wipe a seam afterwards. Every map is built here, preset
  // layouts included (`finalizePresetMap` runs above), so this is the one place that seeds coal.
  placeCoalSeams(tiles, seed, resourceShift, spawns);

  // Last of all, the same kind of guarantee for stone and gold ore (a Stone & Ore Mine needs one under it). It only
  // acts on a capital that has none in reach, so every map that already had one is untouched.
  guaranteeStoneNear(tiles, seed, spawns);

  // [feat-resource-deposits-oil] Oil is the very last pass, after the coal seams and the stone guarantee, so it only ever
  // turns empty lowland into a field: terrain, elevation, every older deposit (coal and the stone guarantee included) and
  // the rng sequence are exactly as they were.
  placeOilFields(tiles, seed, resourceShift, spawns);

  // [feat-resource-deposits-fish-game] Fish shoals come after the oil pass and, like it, only fill what is still empty:
  // here that is bare shallow water, which none of the passes above ever touch. No terrain, elevation or older deposit
  // moves, and no `rng()` call is added (the pass is hash-only), so every map at a seed keeps every tile it had.
  placeFishShoals(tiles, seed, resourceShift, spawns);

  return { tiles, spawns };
}

/** Deterministically carves `count` winding freshwater rivers into low/mid terrain without erasing capitals. */
function carveExtraRivers(tiles: Tile[][], spawns: Coord[], seed: number, count: number): void {
  const N = MAP_SIZE;
  const specs: Array<{ x0: number; y0: number; x1: number; y1: number; w0: number; w1: number }> = [
    { x0: 0.14 * N, y0: 0.14 * N, x1: 0.86 * N, y1: 0.84 * N, w0: 1.4, w1: 2.8 },
    { x0: 0.86 * N, y0: 0.16 * N, x1: 0.18 * N, y1: 0.86 * N, w0: 1.3, w1: 2.6 },
    { x0: 0.52 * N, y0: 0.08 * N, x1: 0.48 * N, y1: 0.92 * N, w0: 1.4, w1: 2.7 },
    { x0: 0.08 * N, y0: 0.48 * N, x1: 0.92 * N, y1: 0.52 * N, w0: 1.3, w1: 2.5 },
  ];
  for (let i = 0; i < count && i < specs.length; i++) {
    const s = specs[i];
    const ph = hash2D(i + 7, i * 13 + 3, seed + 4999) * Math.PI * 2;
    const amp = 10 + hash2D(i + 19, 31, seed + 5003) * 14;
    const dx = s.x1 - s.x0;
    const dy = s.y1 - s.y0;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const steps = Math.ceil(len * 1.1);
    for (let st = 0; st <= steps; st++) {
      const t = st / steps;
      const swing = Math.sin(t * Math.PI * 3.5 + ph) * amp * Math.sin(t * Math.PI);
      const cx = s.x0 + dx * t + nx * swing;
      const cy = s.y0 + dy * t + ny * swing;
      const w = s.w0 + (s.w1 - s.w0) * t;
      const reach = Math.ceil(w + 2.5);
      for (let oy = -reach; oy <= reach; oy++) {
        for (let ox = -reach; ox <= reach; ox++) {
          const tx = Math.round(cx + ox);
          const ty = Math.round(cy + oy);
          if (tx <= 1 || ty <= 1 || tx >= N - 2 || ty >= N - 2) continue;
          const tile = tiles[ty][tx];
          if (tile.terrain === 'lava') continue;
          if (spawns.some((sp) => Math.hypot(tx - sp.x, ty - sp.y) < 7.5)) continue;
          const d = Math.hypot(tx - cx, ty - cy);
          if (d <= w) {
            tile.elevation = 0;
            tile.terrain = 'water';
            tile.moisture = 100;
            tile.fertility = 15;
            tile.resourceNode = 'none';
            tile.resourceAmount = 0;
          } else if (d <= w + 2.1 && tile.elevation === 1 && (tile.terrain === 'grass' || tile.terrain === 'sand')) {
            tile.terrain = 'fertile';
            tile.fertility = 86;
            tile.moisture = 78;
          }
        }
      }
    }
  }
}

function seedAncientRuins(tiles: Tile[][], spawns: Coord[], seed: number): void {
  const placed: Coord[] = [];
  const targetCount = 28;

  const canPlaceRuinAt = (x: number, y: number, minSpawnDist: number, minRuinDist: number): boolean => {
    const t = tiles[y]?.[x];
    if (!t) return false;
    if (t.elevation < 1 || t.elevation > 2 || t.terrain === 'lava') return false;
    if (t.structure !== 'none' || t.resourceNode !== 'none') return false;
    if (spawns.some((s) => Math.hypot(s.x - x, s.y - y) < minSpawnDist)) return false;
    if (placed.some((p) => Math.hypot(p.x - x, p.y - y) < minRuinDist)) return false;
    return true;
  };

  const stampRuin = (x: number, y: number): void => {
    const t = tiles[y][x];
    t.structure = 'ruins';
    t.hp = STRUCTURE_DEFS.ruins.maxHp;
    t.maxHp = STRUCTURE_DEFS.ruins.maxHp;
    t.buildProgress = 100;
    t.ownerCivId = null;
    t.ruinArtifactSeed = 1 + Math.floor(hash2D(x, y, seed + 7919) * 0x7ffffffe);
    t.excavated = undefined;
    placed.push({ x, y });
  };

  // 1) Guarantee each spawn has a discoverable ancient ruin in its outer expansion ring (13.5..22 tiles)
  for (let si = 0; si < spawns.length && placed.length < targetCount; si++) {
    const sp = spawns[si];
    let bestX = -1;
    let bestY = -1;
    let bestScore = -1;
    for (let dy = -22; dy <= 22; dy += 2) {
      for (let dx = -22; dx <= 22; dx += 2) {
        const dist = Math.hypot(dx, dy);
        if (dist < 13.5 || dist > 22) continue;
        const x = clamp(sp.x + dx, 8, MAP_SIZE - 9);
        const y = clamp(sp.y + dy, 8, MAP_SIZE - 9);
        if (!canPlaceRuinAt(x, y, 12.5, 14)) continue;
        const score = hash2D(x, y, seed + 514229 + si * 977);
        if (score > bestScore) {
          bestScore = score;
          bestX = x;
          bestY = y;
        }
      }
    }
    if (bestX >= 0) {
      stampRuin(bestX, bestY);
    }
  }

  // 2) Distribute remaining ruins uniformly across all four quadrants of the 256x256 map
  const candidates: Array<{ x: number; y: number; score: number }> = [];
  const step = 12;
  for (let gy = 14; gy < MAP_SIZE - 14; gy += step) {
    for (let gx = 14; gx < MAP_SIZE - 14; gx += step) {
      const h1 = hash2D(gx, gy, seed + 7919);
      if (h1 < 0.34) continue;
      const dx = Math.floor(hash2D(gx + 3, gy, seed + 104729) * 7) - 3;
      const dy = Math.floor(hash2D(gx, gy + 5, seed + 1299709) * 7) - 3;
      const x = clamp(gx + dx, 8, MAP_SIZE - 9);
      const y = clamp(gy + dy, 8, MAP_SIZE - 9);
      candidates.push({ x, y, score: h1 });
    }
  }
  candidates.sort((a, b) => b.score - a.score || a.y * MAP_SIZE + a.x - (b.y * MAP_SIZE + b.x));

  for (let i = 0; i < candidates.length && placed.length < targetCount; i++) {
    const c = candidates[i];
    if (!canPlaceRuinAt(c.x, c.y, 12.5, 16)) continue;
    stampRuin(c.x, c.y);
  }
}

// Coal seams -------------------------------------------------------------------------------------------------------

/** Own hash streams for the coal pass (chance, then amount), apart from every other `hash2D` salt in this file. */
const COAL_SALT = 6700417;
const COAL_AMOUNT_SALT = 8191013;
/** Chance that a bare hill or rock tile holds a seam at the default Resource Richness. */
const COAL_BASE_CHANCE = 0.03;
/** Every capital has a coal seam within this many tiles (the test pins it). */
export const COAL_CAPITAL_REACH = 14;
/** If nothing fits within `COAL_CAPITAL_REACH`, the guarantee looks this far before giving up. */
const COAL_GUARANTEE_SEARCH = 24;
/** A guaranteed seam on plain ground stays this far from the capital, outside the starting town (cleared to 6.2 tiles). */
const COAL_GUARANTEE_MIN_DIST = 7;

/** Where a seam may go in the normal pass: dry hill, rock or scorched ground at elevation 1 or 2 with nothing on it. */
function canHoldCoal(t: Tile): boolean {
  return (
    (t.elevation === 1 || t.elevation === 2) &&
    (t.terrain === 'hill' || t.terrain === 'mountain' || t.terrain === 'scorched') &&
    t.resourceNode === 'none' &&
    t.structure === 'none'
  );
}

/** Bare dry ground of one plain terrain, the fallback home for a guaranteed seam. */
function isBarePlain(t: Tile, terrain: TerrainType): boolean {
  return (t.elevation === 1 || t.elevation === 2) && t.terrain === terrain && t.resourceNode === 'none' && t.structure === 'none';
}

/** The plain terrains a guaranteed seam falls back to, in order, when there is no hill or rock in reach. */
const COAL_FALLBACK_TERRAINS: readonly TerrainType[] = ['grass', 'fertile', 'sand'];

function setCoalSeam(t: Tile, seed: number): void {
  t.resourceNode = 'coal';
  t.resourceAmount = 90 + Math.floor(hash2D(t.x, t.y, seed + COAL_AMOUNT_SALT) * 150);
}

/**
 * Seed coal seams on a finished map. Uses only `hash2D(x, y, seed + salt)`: no `rng()`, and no terrain, elevation or
 * other deposit is touched, so a preset at a given seed keeps every tile it had. Only empty ground can take a seam
 * (`resourceNode === 'none'`), which also makes a second call a no-op. The density scales with Resource Richness
 * (`resourceShift`, -0.5..0.5: none at the scarcest setting, double at the richest). Then every capital with no seam
 * within `COAL_CAPITAL_REACH` gets one (see `guaranteeCoalNear`).
 */
export function placeCoalSeams(
  tiles: Tile[][],
  seed: number,
  resourceShift: number,
  capitals: ReadonlyArray<{ x: number; y: number }>
): void {
  const chance = Math.max(0, COAL_BASE_CHANCE * (1 + 2 * clamp(resourceShift, -0.5, 0.5)));
  if (chance > 0) {
    for (const row of tiles) {
      for (const t of row) {
        if (canHoldCoal(t) && hash2D(t.x, t.y, seed + COAL_SALT) < chance) setCoalSeam(t, seed);
      }
    }
  }
  for (const cap of capitals) guaranteeCoalNear(tiles, cap, seed);
}

/**
 * A capital with no seam in reach gets one. Several presets keep no hill within 14 tiles of a capital (the land is
 * blended flat around it, or it sits on a small island or a delta), so the order is: the nearest hill or rock, else
 * the nearest bare grass, fertile or sand tile outside the starting town (terrain is never changed to make room); the
 * same again over `COAL_GUARANTEE_SEARCH` if nothing fits within `COAL_CAPITAL_REACH`.
 */
function guaranteeCoalNear(tiles: Tile[][], cap: { x: number; y: number }, seed: number): void {
  if (nearestTile(tiles, cap, 0, COAL_CAPITAL_REACH, (t) => t.resourceNode === 'coal')) return;
  for (const reach of [COAL_CAPITAL_REACH, COAL_GUARANTEE_SEARCH]) {
    let site = nearestTile(tiles, cap, 0, reach, canHoldCoal);
    for (const terrain of COAL_FALLBACK_TERRAINS) {
      if (site) break;
      site = nearestTile(tiles, cap, COAL_GUARANTEE_MIN_DIST, reach, (t) => isBarePlain(t, terrain));
    }
    if (site) {
      setCoalSeam(site, seed);
      return;
    }
  }
}

/** The tile nearest to `at`, between `minDist` and `maxDist` tiles away, that passes `test` (first in row order on a tie). */
function nearestTile(
  tiles: Tile[][],
  at: { x: number; y: number },
  minDist: number,
  maxDist: number,
  test: (t: Tile) => boolean
): Tile | null {
  let best: Tile | null = null;
  let bestDist = Infinity;
  for (let y = Math.max(0, Math.floor(at.y - maxDist)); y <= Math.min(tiles.length - 1, Math.ceil(at.y + maxDist)); y++) {
    const row = tiles[y];
    for (let x = Math.max(0, Math.floor(at.x - maxDist)); x <= Math.min(row.length - 1, Math.ceil(at.x + maxDist)); x++) {
      const d = Math.hypot(x - at.x, y - at.y);
      if (d < minDist || d > maxDist || d >= bestDist || !test(row[x])) continue;
      best = row[x];
      bestDist = d;
    }
  }
  return best;
}

// Stone and gold-ore guarantee -------------------------------------------------------------------------------------

/** Own hash streams for the stone guarantee (which ore, then how much), apart from every other salt in this file. */
const STONE_KIND_SALT = 15485863;
const STONE_AMOUNT_SALT = 32452843;
/** A guaranteed deposit stays this far from the capital, outside the starting town (cleared to 6.2 tiles). */
const STONE_GUARANTEE_MIN_DIST = 7;

/** Dry, bare ground where a guaranteed deposit may go: land at elevation 1 or more, nothing on it, no other deposit. */
function canHoldStone(t: Tile, terrains: readonly TerrainType[]): boolean {
  return t.elevation >= 1 && t.resourceNode === 'none' && t.structure === 'none' && terrains.includes(t.terrain);
}

const STONE_ROCK_TERRAINS: readonly TerrainType[] = ['hill', 'mountain', 'scorched'];
const STONE_PLAIN_TERRAINS: readonly TerrainType[] = ['grass', 'fertile', 'sand'];

/**
 * Every capital must have a stone or gold-ore deposit within `COAL_CAPITAL_REACH` tiles on its own landmass, or a
 * player there could never build a Stone & Ore Mine (some archipelago maps leave a capital on an island with none).
 * A capital that already has one is left alone. Otherwise the nearest bare hill, rock or mountain tile on the same
 * landmass and outside the starting town takes one, else the nearest bare grass, fertile or sand tile. Uses only
 * `hash2D` (no `rng()`), writes only empty tiles and changes no terrain or elevation.
 */
export function guaranteeStoneNear(tiles: Tile[][], seed: number, capitals: ReadonlyArray<{ x: number; y: number }>): void {
  if (capitals.length === 0) return;
  const land = labelRegions(tiles, (t) => t.elevation >= 1);
  const sameLand = (cap: { x: number; y: number }, t: Tile) => land.comp[t.y * MAP_SIZE + t.x] === land.comp[cap.y * MAP_SIZE + cap.x];
  for (const cap of capitals) {
    const hasOre = (t: Tile) => (t.resourceNode === 'stone' || t.resourceNode === 'gold_ore') && sameLand(cap, t);
    if (nearestTile(tiles, cap, 0, COAL_CAPITAL_REACH, hasOre)) continue;
    let site: Tile | null = null;
    for (const terrains of [STONE_ROCK_TERRAINS, STONE_PLAIN_TERRAINS]) {
      site = nearestTile(tiles, cap, STONE_GUARANTEE_MIN_DIST, COAL_CAPITAL_REACH, (t) => canHoldStone(t, terrains) && sameLand(cap, t));
      if (site) break;
    }
    if (!site) continue;
    site.resourceNode = hash2D(site.x, site.y, seed + STONE_KIND_SALT) < 0.28 ? 'gold_ore' : 'stone';
    site.resourceAmount = 100 + Math.floor(hash2D(site.x, site.y, seed + STONE_AMOUNT_SALT) * 70);
  }
}

// Oil fields --------------------------------------------------------------------------------------------------------

/** Own hash streams for the oil pass (chance, then amount), apart from every other `hash2D` salt in this file. */
const OIL_SALT = 49979687;
const OIL_AMOUNT_SALT = 67867967;
/** Chance that a bare lowland tile holds a field at the default Resource Richness (fewer, bigger fields than coal). */
const OIL_BASE_CHANCE = 0.0005;
/** Every capital has an oil field within this many tiles (the test pins it). */
export const OIL_CAPITAL_REACH = 14;
/** If nothing fits within `OIL_CAPITAL_REACH`, the guarantee looks this far before giving up. */
const OIL_GUARANTEE_SEARCH = 24;
/** A guaranteed field stays this far from the capital, outside the starting town (cleared to 6.2 tiles). */
const OIL_GUARANTEE_MIN_DIST = 7;
/** A field holds 150 to 300 tons. */
const OIL_MIN_TONS = 150;
const OIL_TONS_SPAN = 151;

const OIL_TERRAINS: readonly TerrainType[] = ['grass', 'fertile', 'sand', 'scorched'];

/** Where a field may go: bare lowland (elevation 1) of grass, fertile land, sand or scorched ground with nothing on it. */
function canHoldOil(t: Tile): boolean {
  return t.elevation === 1 && OIL_TERRAINS.includes(t.terrain) && t.resourceNode === 'none' && t.structure === 'none';
}

/** The last resort for a capital with no lowland at all: bare grass one step up. */
function canHoldOilUphill(t: Tile): boolean {
  return t.elevation === 2 && t.terrain === 'grass' && t.resourceNode === 'none' && t.structure === 'none';
}

function setOilField(t: Tile, seed: number): void {
  t.resourceNode = 'oil';
  t.resourceAmount = OIL_MIN_TONS + Math.floor(hash2D(t.x, t.y, seed + OIL_AMOUNT_SALT) * OIL_TONS_SPAN);
}

/**
 * Seed oil fields on a finished map. Uses only `hash2D(x, y, seed + salt)`: no `rng()`, and no terrain, elevation or
 * other deposit is touched, so a map at a given seed keeps every tile it had and only gains fields. Only empty land can
 * take one (`resourceNode === 'none'`), which also makes a second call a no-op. The density scales with Resource Richness
 * (`resourceShift`, -0.5..0.5: none at the scarcest setting, double at the richest). Then every capital with no field
 * within `OIL_CAPITAL_REACH` of its own landmass gets one. Call it after the coal pass and the stone guarantee: it never
 * moves either, because it only fills what they left empty.
 */
export function placeOilFields(
  tiles: Tile[][],
  seed: number,
  resourceShift: number,
  capitals: ReadonlyArray<{ x: number; y: number }>
): void {
  const chance = Math.max(0, OIL_BASE_CHANCE * (1 + 2 * clamp(resourceShift, -0.5, 0.5)));
  if (chance > 0) {
    for (const row of tiles) {
      for (const t of row) {
        if (canHoldOil(t) && hash2D(t.x, t.y, seed + OIL_SALT) < chance) setOilField(t, seed);
      }
    }
  }
  if (capitals.length === 0) return;
  const land = labelRegions(tiles, (t) => t.elevation >= 1);
  for (const cap of capitals) guaranteeOilNear(tiles, cap, seed, land.comp);
}

/**
 * A capital with no field in reach gets one: the nearest bare lowland tile on its own landmass outside the starting
 * town, within `OIL_CAPITAL_REACH`, else within `OIL_GUARANTEE_SEARCH`; with no lowland at all, bare grass one step up.
 * A field inside the starting town does not count (the town clears it), so the check starts at the town's edge.
 */
function guaranteeOilNear(tiles: Tile[][], cap: { x: number; y: number }, seed: number, comp: ArrayLike<number>): void {
  const home = comp[cap.y * MAP_SIZE + cap.x];
  const sameLand = (t: Tile) => comp[t.y * MAP_SIZE + t.x] === home;
  if (nearestTile(tiles, cap, OIL_GUARANTEE_MIN_DIST, OIL_CAPITAL_REACH, (t) => t.resourceNode === 'oil' && sameLand(t))) return;
  for (const reach of [OIL_CAPITAL_REACH, OIL_GUARANTEE_SEARCH]) {
    for (const fits of [canHoldOil, canHoldOilUphill]) {
      const site = nearestTile(tiles, cap, OIL_GUARANTEE_MIN_DIST, reach, (t) => fits(t) && sameLand(t));
      if (site) {
        setOilField(site, seed);
        return;
      }
    }
  }
}

// Fish shoals -------------------------------------------------------------------------------------------------------

/** Own hash streams for the shoal pass (which cells are patches, then which tiles of a patch hold fish). */
const FISH_PATCH_SALT = 86028121;
const FISH_TILE_SALT = 104395301;
/** Shoals come in patches: the map is cut into square cells this many tiles across, and a patch cell is mostly shoal. */
const FISH_CELL = 5;
/** Chance that a cell is a patch at the default Resource Richness. */
const FISH_PATCH_CHANCE = 0.07;
/** Inside a patch cell, the share of its empty shallow tiles that hold fish. */
const FISH_PATCH_FILL = 0.6;
/** A coastal capital has a shoal within `FISH_REACH` of its nearest shallow water, looked for within this many tiles of it. */
export const FISH_CAPITAL_REACH = 20;
/** A guaranteed patch is this many tiles, none nearer than `FISH_GUARANTEE_MIN_DIST` to the shore tile (a boat ignores a shoal nearer than 3.2 tiles to the water beside its dock). */
const FISH_GUARANTEE_TILES = 6;
const FISH_GUARANTEE_MIN_DIST = 4;

/** Where a shoal may go: shallow water at sea level with no structure and no deposit on it (deep water never holds one). */
function canHoldFish(t: Tile): boolean {
  return t.terrain === 'water' && t.elevation === 0 && t.structure === 'none' && t.resourceNode === 'none';
}

function setFishShoal(t: Tile): void {
  t.resourceNode = 'fish';
  t.resourceAmount = FISH_TILE_FULL;
}

/**
 * Seed fish shoals on a finished map. Uses only `hash2D(x, y, seed + salt)`: no `rng()`, and no terrain, elevation or
 * other deposit is touched, so a map at a given seed keeps every tile it had and only gains shoals. Only empty shallow
 * water can take one, which also makes a second call a no-op. The map is cut into 5x5 cells; a cell is a patch with a
 * chance that scales with Resource Richness (`resourceShift`, -0.5..0.5: none at the scarcest setting, double at the
 * richest), and inside a patch 60% of the empty shallow tiles hold a full shoal, so fish lie in clumps a boat can work
 * rather than in single tiles. Then every capital with shallow water within `FISH_CAPITAL_REACH` and no shoal in reach
 * of it gets a small patch of its own.
 */
export function placeFishShoals(
  tiles: Tile[][],
  seed: number,
  resourceShift: number,
  capitals: ReadonlyArray<{ x: number; y: number }>
): void {
  const chance = FISH_PATCH_CHANCE * (1 + 2 * clamp(resourceShift, -0.5, 0.5));
  if (chance > 0) {
    for (const row of tiles) {
      for (const t of row) {
        if (!canHoldFish(t)) continue;
        const patch = hash2D(Math.floor(t.x / FISH_CELL), Math.floor(t.y / FISH_CELL), seed + FISH_PATCH_SALT);
        if (patch < chance && hash2D(t.x, t.y, seed + FISH_TILE_SALT) < FISH_PATCH_FILL) setFishShoal(t);
      }
    }
  }
  if (capitals.length === 0) return;
  const sea = labelRegions(tiles, (t) => t.elevation === 0);
  for (const cap of capitals) guaranteeFishNear(tiles, cap, sea.comp);
}

/**
 * A capital whose nearest shallow water (within `FISH_CAPITAL_REACH`) has no shoal in reach of it gets one: the six
 * nearest empty shallow tiles to the closest spot at least `FISH_GUARANTEE_MIN_DIST` out from that shore tile, all in the
 * same body of water and within `FISH_REACH` of it. If that body is too small to have such a spot (a pond), the patch goes
 * as near the shore as it fits. A capital with no shallow water that near is allowed none.
 */
function guaranteeFishNear(tiles: Tile[][], cap: { x: number; y: number }, comp: ArrayLike<number>): void {
  const shore = nearestTile(tiles, cap, 0, FISH_CAPITAL_REACH, (t) => t.terrain === 'water' && t.elevation === 0);
  if (!shore) return;
  const sea = comp[shore.y * MAP_SIZE + shore.x];
  const sameSea = (t: Tile) => comp[t.y * MAP_SIZE + t.x] === sea;
  for (const minDist of [FISH_GUARANTEE_MIN_DIST, 0]) {
    if (nearestTile(tiles, shore, minDist, FISH_REACH, (t) => isFishShoal(t) && sameSea(t))) return;
    const fits = (t: Tile) => canHoldFish(t) && sameSea(t) && Math.hypot(t.x - shore.x, t.y - shore.y) >= minDist;
    const anchor = nearestTile(tiles, shore, minDist, FISH_REACH, fits);
    if (!anchor) continue;
    for (let i = 0; i < FISH_GUARANTEE_TILES; i++) {
      const site = nearestTile(tiles, anchor, 0, FISH_REACH, (t) => fits(t) && Math.hypot(t.x - shore.x, t.y - shore.y) <= FISH_REACH);
      if (!site) break;
      setFishShoal(site);
    }
    return;
  }
}

export function createInitialCivs(spawns: Coord[]): Civilization[] {
  return CIV_PRESETS.map((p, i) => {
    const relations: Record<number, RelationState> = {};
    for (const other of CIV_PRESETS) {
      if (other.id !== p.id) {
        const initialTrade = (p.id === 1 && other.id === 2) || (p.id === 2 && other.id === 1);
        relations[other.id] = initialTrade ? 'trade' : 'neutral';
      }
    }
    const spawn = spawns[i] ? { ...spawns[i] } : null;
    return {
      id: p.id,
      name: p.name,
      color: p.color,
      accentColor: p.accentColor,
      era: 1,
      isAlive: true,
      capital: spawn,
      cities: spawn ? [{ ...spawn }] : [],
      food: 95,
      wood: 85,
      stone: 60,
      gold: 40,
      coal: 0,
      // [feat-resource-deposits-oil] every new civ starts with an empty oil stockpile (undefined stays a legacy city).
      oil: 0,
      knowledge: i === 0 ? 32 : 18,
      educationLevel: 25,
      health: 86,
      residents: 0,
      population: 0,
      housingCap: 8,
      lastPopGrowth: 0,
      doctrine: p.doctrine,
      // Player civ (index 0 / id 1) starts with Auto-Build off everywhere (new games, scenarios, Showcase City);
      // rival civs keep Auto-Build on. Players can still opt in anytime via the HUD Auto switch.
      autoBuild: i !== 0,
      rallyPoint: null,
      avatarUnitId: null,
      wonderBuilt: false,
      taxRate: 9,
      ordinances: {
        transit_subsidy: false,
        clean_air: false,
        night_markets: false,
        free_clinics: false,
        zero_waste: false,
        congestion_pricing: false,
        green_roof_mandate: false,
        nightlife_24h: false,
        historic_zone: false,
        seismic_code: false,
      },
      budget: createDefaultBudget(),
      relations,
      workforce: createDefaultWorkforce(0),
      demographics: createDefaultDemographics(0, 1),
      migration: createDefaultMigration(),
      archaeology: createDefaultCurationState(),
      tourism: createDefaultTourismReport(),
    };
  });
}

function placeCompletedStructure(
  tiles: Tile[][],
  x: number,
  y: number,
  civId: number,
  structure: StructureType,
  era: EraId = 1,
  roadStyle?: Tile['roadStyle']
): void {
  if (x < 0 || y < 0 || x >= MAP_SIZE || y >= MAP_SIZE) return;
  const tile = tiles[y][x];
  if (tile.elevation === 0 && structure !== 'bridge') return;
  const def = STRUCTURE_DEFS[structure];
  tile.ownerCivId = civId;
  tile.zone = getStructureZoneCategory(structure);
  tile.zoneDensity = getStructureDensityTier(structure);
  tile.structure = structure;
  tile.structureEra = era;
  if (roadStyle !== undefined && structure === 'road') {
    tile.roadStyle = roadStyle;
  }
  if (structure === 'aqueduct') {
    tile.waterPipe = true;
  }
  tile.level = 1;
  tile.hp = def.maxHp;
  tile.maxHp = def.maxHp;
  tile.buildProgress = 100;
  tile.resourceNode = 'none';
  tile.resourceAmount = 0;
  if (tile.terrain === 'forest' && structure !== 'lumber_camp') {
    tile.terrain = 'grass';
  }
}

export function populateStarterWorlds(
  ctx: WorldContext,
  preset: MapPreset,
  spawns: Coord[]
): void {
  const half = MAP_SIZE / 2;

  spawns.forEach((s, idx) => {
    const civ = ctx.civs[idx];
    if (!civ) return;
    const starterEra = civ.era;
    const starterRoadStyle: Tile['roadStyle'] | undefined =
      starterEra >= 3 ? 'street' : starterEra === 2 ? 'cobble' : undefined;

    placeCompletedStructure(ctx.tiles, s.x, s.y, civ.id, 'town_hall', starterEra);

    if (preset === 'living_pantheon') {
      const landSign = s.x < half ? -1 : 1; // Away from bay water
      const wallDirX = landSign * 5;

      // Lay a spacious 3x3 / 4x4 gridded village street network around the capitol
      for (let d = -5; d <= 5; d++) {
        if (d !== 0) {
          placeCompletedStructure(ctx.tiles, s.x, s.y + d, civ.id, 'road', starterEra, starterRoadStyle);
        }
      }
      for (let d = -5; d <= 5; d++) {
        if (d === 0) continue;
        // Stop before water bay on bayward side (pierX sits at +-4)
        if (landSign * d < 0 && Math.abs(d) >= 4) continue;
        placeCompletedStructure(ctx.tiles, s.x + d, s.y, civ.id, 'road', starterEra, starterRoadStyle);
      }
      // North & South neighborhood cross-streets (y = s.y - 3 and s.y + 3) + inner landward street
      for (let dx = -4; dx <= 4; dx++) {
        if (landSign * dx < 0 && Math.abs(dx) >= 4) continue;
        placeCompletedStructure(ctx.tiles, s.x + dx, s.y - 3, civ.id, 'road', starterEra, starterRoadStyle);
        placeCompletedStructure(ctx.tiles, s.x + dx, s.y + 3, civ.id, 'road', starterEra, starterRoadStyle);
      }
      for (let dy = -3; dy <= 3; dy++) {
        placeCompletedStructure(ctx.tiles, s.x + landSign * 3, s.y + dy, civ.id, 'road', starterEra, starterRoadStyle);
      }

      // Preserve exact starter house, hospital, granary, watchtower & market test anchors around plaza
      // while spreading the town across spacious blocks with pocket-park yards between buildings!
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y - 1, civ.id, 'house', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 1, s.y - 1, civ.id, 'house', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y + 1, civ.id, 'farm', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 1, s.y + 1, civ.id, 'shrine', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 2, s.y + 1, civ.id, 'market', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 2, s.y - 1, civ.id, 'watchtower', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y + 2, civ.id, 'granary', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 2, s.y - 2, civ.id, 'hospital', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y - 2, civ.id, 'house', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y - 2, civ.id, 'villa', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 1, s.y - 2, civ.id, 'townhouse', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y - 1, civ.id, 'townhouse', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y + 1, civ.id, 'farm', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y + 2, civ.id, 'aqueduct', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 1, s.y + 2, civ.id, 'amphitheater', starterEra);

      // Spread outer quarters generously across avenues (leaving green yards & parks between lots!)
      placeCompletedStructure(ctx.tiles, s.x + landSign * 4, s.y - 2, civ.id, 'villa', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + landSign * 4, s.y + 1, civ.id, 'tavern', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + landSign * 4, s.y + 4, civ.id, 'farm', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y - 4, civ.id, 'academy', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 2, s.y - 4, civ.id, 'forge', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + landSign * 4, s.y - 4, civ.id, 'mage_tower', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y + 4, civ.id, 'workshop', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + landSign * 3, s.y + 4, civ.id, 'aqueduct', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + 2, s.y + 5, civ.id, 'house', starterEra);
      placeCompletedStructure(ctx.tiles, s.x - 2, s.y + 5, civ.id, 'house', starterEra);

      // Outer Defensive Wall & Gate
      placeCompletedStructure(ctx.tiles, s.x + wallDirX, s.y - 2, civ.id, 'wall', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + wallDirX, s.y - 1, civ.id, 'wall', starterEra);
      placeCompletedStructure(ctx.tiles, s.x + wallDirX, s.y, civ.id, 'gate', starterEra);

      // Pre-zoned airy outer residential parcels ready for organic growth
      for (const zCoord of [
        { x: s.x + landSign * 4, y: s.y - 1 },
        { x: s.x - 2, y: s.y - 4 },
        { x: s.x + landSign * 2, y: s.y + 4 },
      ]) {
        const starterZoneTile = ctx.tiles[zCoord.y]?.[zCoord.x];
        if (starterZoneTile && starterZoneTile.structure === 'none' && starterZoneTile.elevation > 0) {
          starterZoneTile.ownerCivId = civ.id;
          starterZoneTile.zone = 'residential';
          starterZoneTile.zoneDensity = 2;
        }
      }

      // Harbor Dock at guaranteed shoreline pier
      const bayDirX = s.x < half ? 4 : -4;
      const pierX = clamp(s.x + bayDirX, 2, MAP_SIZE - 3);
      placeCompletedStructure(ctx.tiles, pierX, s.y, civ.id, 'dock', starterEra);

      // Spawn active starting citizens, builders, priests, specialists, and soldiers!
      const roles: Array<{ role: UnitRole; dx: number; dy: number; hp: number; atk: number }> = [
        { role: 'villager', dx: -1.4, dy: 1.2, hp: 70, atk: 5 },
        { role: 'villager', dx: -2.2, dy: 0.4, hp: 70, atk: 5 },
        { role: 'villager', dx: 0.3, dy: 2.2, hp: 70, atk: 5 },
        { role: 'villager', dx: -0.5, dy: -2.1, hp: 70, atk: 5 },
        { role: 'builder', dx: 0.8, dy: -1.3, hp: 70, atk: 5 },
        { role: 'priest', dx: 1.1, dy: 1.1, hp: 70, atk: 5 },
        { role: 'scholar', dx: -1.1, dy: -1.8, hp: 75, atk: 5 },
        { role: 'trader', dx: 2.0, dy: 0.8, hp: 70, atk: 5 },
        { role: 'soldier', dx: 2.3, dy: -0.8, hp: 110, atk: 16 },
        { role: 'archer', dx: 2.1, dy: -1.2, hp: 85, atk: 14 },
        { role: 'cavalry', dx: -2.2, dy: 1.4, hp: 135, atk: 20 },
        { role: 'mage', dx: -1.9, dy: -1.8, hp: 90, atk: 22 },
      ];

      for (const r of roles) {
        ctx.spawnUnit({
          role: r.role,
          civId: civ.id,
          x: s.x + r.dx,
          y: s.y + r.dy,
          tx: s.x + r.dx,
          ty: s.y + r.dy,
          state: 'idle',
          homeX: s.x,
          homeY: s.y,
          carryType: 'none',
          carryAmount: 0,
          hp: r.hp,
          maxHp: r.hp,
          attack: r.atk,
          cooldown: 0,
          era: civ.era,
          animPhase: ctx.rng() * Math.PI * 2,
          stateTimer: ctx.rng() * 1.2,
        });
      }

      // Spawn coastal boat and naval warship in adjacent bay water tiles
      const waterX = pierX + (s.x < half ? 1 : -1);
      if (ctx.tiles[s.y]?.[waterX]?.elevation === 0) {
        ctx.spawnUnit({
          role: 'boat',
          civId: civ.id,
          x: waterX + 0.5,
          y: s.y + 0.5,
          tx: waterX + 0.5,
          ty: s.y + 0.5,
          state: 'idle',
          homeX: pierX,
          homeY: s.y,
          carryType: 'none',
          carryAmount: 0,
          hp: 130,
          maxHp: 130,
          attack: 8,
          cooldown: 0,
          era: civ.era,
          animPhase: ctx.rng() * Math.PI * 2,
          stateTimer: 0.5,
        });
      }
      if (ctx.tiles[s.y + 1]?.[waterX]?.elevation === 0) {
        ctx.spawnUnit({
          role: 'warship',
          civId: civ.id,
          x: waterX + 0.5,
          y: s.y + 1.5,
          tx: waterX + 0.5,
          ty: s.y + 1.5,
          state: 'idle',
          homeX: pierX,
          homeY: s.y,
          carryType: 'none',
          carryAmount: 0,
          hp: 190,
          maxHp: 190,
          attack: 26,
          cooldown: 0,
          era: civ.era,
          animPhase: ctx.rng() * Math.PI * 2,
          stateTimer: 0.4,
        });
      }
    } else {
      // Fresh frontier camps for the other map presets
      placeCompletedStructure(ctx.tiles, s.x + 1, s.y, civ.id, 'road', starterEra, starterRoadStyle);
      placeCompletedStructure(ctx.tiles, s.x - 1, s.y, civ.id, 'house', starterEra);
      placeCompletedStructure(ctx.tiles, s.x, s.y + 1, civ.id, 'farm', starterEra);
      for (let v = 0; v < 4; v++) {
        ctx.spawnUnit({
          role: v === 3 ? 'builder' : 'villager',
          civId: civ.id,
          x: s.x + (ctx.rng() - 0.5) * 2.5,
          y: s.y + (ctx.rng() - 0.5) * 2.5,
          tx: s.x,
          ty: s.y,
          state: 'idle',
          homeX: s.x,
          homeY: s.y,
          carryType: 'none',
          carryAmount: 0,
          hp: 70,
          maxHp: 70,
          attack: 5,
          cooldown: 0,
          era: starterEra,
          animPhase: ctx.rng() * Math.PI * 2,
          stateTimer: ctx.rng(),
        });
      }
    }
  });

  // Ambient wildlife across scenic meadows & woods
  const targetWild = Math.round(26 * (MAP_SIZE / 84));
  let placedWild = 0;
  for (let attempts = 0; attempts < Math.max(220, targetWild * 8) && placedWild < targetWild; attempts++) {
    const wx = 3 + Math.floor(ctx.rng() * (MAP_SIZE - 6));
    const wy = 3 + Math.floor(ctx.rng() * (MAP_SIZE - 6));
    const t = ctx.tiles[wy][wx];
    if (
      t.elevation === 1 &&
      (t.structure === 'none' || (t.structure === 'ruins' && t.ownerCivId === null)) &&
      (t.terrain === 'grass' || t.terrain === 'forest')
    ) {
      ctx.spawnUnit({
        role: 'wildlife',
        civId: null,
        x: wx + 0.5,
        y: wy + 0.5,
        tx: wx + 0.5,
        ty: wy + 0.5,
        state: 'idle',
        homeX: wx,
        homeY: wy,
        carryType: 'none',
        carryAmount: 0,
        hp: 30,
        maxHp: 30,
        attack: 0,
        cooldown: 0,
        era: 1,
        animPhase: ctx.rng() * Math.PI * 2,
        stateTimer: 1 + ctx.rng() * 3,
      });
      placedWild++;
    }
  }
}
