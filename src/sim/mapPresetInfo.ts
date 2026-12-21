/**
 * Player-facing facts about every map preset (names, one-line pitch, picker order) and the pure pixel generator behind
 * the new-world picker's thumbnails. No DOM here: `previewPixels` returns an RGBA buffer and the dialog paints it.
 */
import { MAP_SIZE, MapPreset, Tile, WorldClimate } from '../types.ts';
import { CLIMATE_PREVIEW_COLORS, normalizeWorldClimate } from './climates.ts';

export interface MapPresetInfo {
  id: MapPreset;
  /** Name shown on the picker card and in the saved-games list. */
  label: string;
  /** Name the new world is given (what the HUD shows). */
  worldName: string;
  icon: string;
  /** One plain sentence: what the land looks like and what it is good for. */
  blurb: string;
}

export const MAP_PRESET_INFO: Readonly<Record<MapPreset, MapPresetInfo>> = {
  living_pantheon: {
    id: 'living_pantheon',
    label: 'Pantheon Valley',
    worldName: 'Pantheon Valley',
    icon: '🏛️',
    blurb: 'Lush continents around a central bay. A bustling start with a built-up capital.',
  },
  archipelago_realms: {
    id: 'archipelago_realms',
    label: 'Sunlit Archipelago',
    worldName: 'Sunlit Archipelago',
    icon: '🏝️',
    blurb: 'Separate islands with a harbour at every capital. Ferries and ports matter.',
  },
  twin_continents: {
    id: 'twin_continents',
    label: 'Twin Continents',
    worldName: 'Twin Continents',
    icon: '🌉',
    blurb: 'Two big landmasses split by a wide channel. Bridges decide who trades.',
  },
  volcanic_caldera: {
    id: 'volcanic_caldera',
    label: 'Caldera of Fire',
    worldName: 'Caldera of Fire',
    icon: '🌋',
    blurb: 'A ring of peaks around a lava lake, with three passes into the crater.',
  },
  alpine_fjord: {
    id: 'alpine_fjord',
    label: 'Alpine Fjords',
    worldName: 'Alpine Fjords',
    icon: '🏔️',
    blurb: 'Steep ridges and snowy peaks, deep inlets, and narrow flat valleys to build in.',
  },
  river_delta: {
    id: 'river_delta',
    label: 'River Delta',
    worldName: 'River Delta',
    icon: '🌾',
    blurb: 'A great river fans into channels before the sea. Flat fertile land and wetlands.',
  },
  twin_peninsula: {
    id: 'twin_peninsula',
    label: 'Twin Peninsulas',
    worldName: 'Twin Peninsulas',
    icon: '⚓',
    blurb: 'Two long peninsulas around a bay, joined by an isthmus. Natural harbours everywhere.',
  },
  atoll_lagoon: {
    id: 'atoll_lagoon',
    label: 'Emerald Atoll',
    worldName: 'Emerald Atoll',
    icon: '🐚',
    blurb: 'A coral-ringed lagoon dotted with reef passes and a central motu isle. Ideal for ports and bridges.',
  },
  canyon_gorge: {
    id: 'canyon_gorge',
    label: 'Grand Gorge',
    worldName: 'Grand Gorge',
    icon: '🏜️',
    blurb: 'A winding river canyon cuts between terraced plateaus into a southern bay. Bridges unite high mesas.',
  },
  coastal_highlands: {
    id: 'coastal_highlands',
    label: 'Coastal Highlands',
    worldName: 'Coastal Highlands',
    icon: '🌊',
    blurb: 'Rolling green bluffs tumble toward sheltered harbour coves and offshore barrier islets.',
  },
};

/** Picker order: the original four first, then the newer curated terrain maps. */
export const MAP_PRESET_ORDER: readonly MapPreset[] = [
  'living_pantheon',
  'archipelago_realms',
  'twin_continents',
  'volcanic_caldera',
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
  'atoll_lagoon',
  'canyon_gorge',
  'coastal_highlands',
];

/** `saveSlots.MAP_PRESET_LABELS` entries for the presets added with the world-gen wave. */
export const NEW_MAP_PRESET_LABELS: Readonly<Record<string, string>> = {
  alpine_fjord: MAP_PRESET_INFO.alpine_fjord.label,
  river_delta: MAP_PRESET_INFO.river_delta.label,
  twin_peninsula: MAP_PRESET_INFO.twin_peninsula.label,
  atoll_lagoon: MAP_PRESET_INFO.atoll_lagoon.label,
  canyon_gorge: MAP_PRESET_INFO.canyon_gorge.label,
  coastal_highlands: MAP_PRESET_INFO.coastal_highlands.label,
};

/** Summary statistics for a generated map, displayed live in the Map Generator Studio. */
export interface MapStats {
  waterPct: number;
  buildablePct: number;
  forestPct: number;
  highlandPct: number;
  fertilePct: number;
  /** Land deposits (a shoal is counted on its own as `fishShoals`, so this number is what it was before fish). */
  resourceNodes: number;
  /** Coal seams, counted on their own (they are also part of `resourceNodes`). */
  coalSeams: number;
  /** Oil fields, counted on their own (they are also part of `resourceNodes`). */
  oilFields: number;
  /** Fish shoal tiles, counted on their own: `resourceNodes` counts land deposits only. */
  fishShoals: number;
}

export function computeMapStats(tiles: Tile[][]): MapStats {
  let total = 0;
  let water = 0;
  let buildable = 0;
  let forest = 0;
  let highland = 0;
  let fertile = 0;
  let resourceNodes = 0;
  let coalSeams = 0;
  let oilFields = 0;
  let fishShoals = 0;
  for (let y = 0; y < tiles.length; y++) {
    const row = tiles[y];
    for (let x = 0; x < row.length; x++) {
      const t = row[x];
      total++;
      if (t.elevation === 0) water++;
      else if (t.elevation === 1 && t.terrain !== 'lava') buildable++;
      if (t.terrain === 'forest') forest++;
      if (t.terrain === 'hill' || t.terrain === 'mountain') highland++;
      if (t.terrain === 'fertile') fertile++;
      if (t.resourceNode === 'fish') fishShoals++;
      else if (t.resourceNode !== 'none') resourceNodes++;
      if (t.resourceNode === 'coal') coalSeams++;
      if (t.resourceNode === 'oil') oilFields++;
    }
  }
  const denom = Math.max(1, total);
  return {
    waterPct: Math.round((water / denom) * 100),
    buildablePct: Math.round((buildable / denom) * 100),
    forestPct: Math.round((forest / denom) * 100),
    highlandPct: Math.round((highland / denom) * 100),
    fertilePct: Math.round((fertile / denom) * 100),
    resourceNodes,
    coalSeams,
    oilFields,
    fishShoals,
  };
}

/** The world name for a preset, or undefined for an id this build does not know (an old or hand-edited save). */
export function worldNameForPreset(preset: string): string | undefined {
  return (MAP_PRESET_INFO as Record<string, MapPresetInfo | undefined>)[preset]?.worldName;
}

const PREVIEW_COLORS = CLIMATE_PREVIEW_COLORS.temperate;
const SNOW: readonly [number, number, number] = [241, 245, 249];
const SPAWN_DOT: readonly [number, number, number] = [253, 224, 71];

/**
 * An RGBA buffer of `size` x `size` pixels showing the map at low resolution (one sampled tile per block), with a
 * yellow dot on each capital. `size` must divide MAP_SIZE evenly enough to look right; any size 8..MAP_SIZE works.
 */
export function previewPixels(
  tiles: Tile[][],
  spawns: ReadonlyArray<{ x: number; y: number }>,
  size: number,
  climate: WorldClimate = 'temperate'
): Uint8ClampedArray {
  const palette = CLIMATE_PREVIEW_COLORS[normalizeWorldClimate(climate)] ?? PREVIEW_COLORS;
  const out = new Uint8ClampedArray(size * size * 4);
  const block = MAP_SIZE / size;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const tx = Math.min(MAP_SIZE - 1, Math.floor((px + 0.5) * block));
      const ty = Math.min(MAP_SIZE - 1, Math.floor((py + 0.5) * block));
      const t = tiles[ty][tx];
      let c = palette[t.terrain] ?? palette.grass;
      if (t.terrain === 'mountain' && t.elevation >= 4) c = SNOW;
      // NW->SE relief hillshading so ridges, fjords, and valleys pop in miniature.
      const nx = Math.max(0, tx - 1);
      const ny = Math.max(0, ty - 1);
      const sx = Math.min(MAP_SIZE - 1, tx + 1);
      const sy = Math.min(MAP_SIZE - 1, ty + 1);
      const grad = (tiles[ty][nx].elevation - tiles[ty][sx].elevation) + (tiles[ny][tx].elevation - tiles[sy][tx].elevation);
      const shade = t.elevation === 0 ? 1 : Math.max(0.76, Math.min(1.24, 0.92 + t.elevation * 0.055 + grad * 0.06));
      const i = (py * size + px) * 4;
      out[i] = Math.min(255, c[0] * shade);
      out[i + 1] = Math.min(255, c[1] * shade);
      out[i + 2] = Math.min(255, c[2] * shade);
      out[i + 3] = 255;
    }
  }
  for (const s of spawns) {
    const cx = Math.floor(s.x / block);
    const cy = Math.floor(s.y / block);
    for (let dy = 0; dy < 2; dy++) {
      for (let dx = 0; dx < 2; dx++) {
        const x = Math.min(size - 1, cx + dx);
        const y = Math.min(size - 1, cy + dy);
        const i = (y * size + x) * 4;
        out[i] = SPAWN_DOT[0];
        out[i + 1] = SPAWN_DOT[1];
        out[i + 2] = SPAWN_DOT[2];
        out[i + 3] = 255;
      }
    }
  }
  return out;
}
