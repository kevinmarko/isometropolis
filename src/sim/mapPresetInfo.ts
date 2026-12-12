/**
 * Player-facing facts about every map preset (names, one-line pitch, picker order) and the pure pixel generator behind
 * the new-world picker's thumbnails. No DOM here: `previewPixels` returns an RGBA buffer and the dialog paints it.
 */
import { MAP_SIZE, MapPreset, Tile } from '../types.ts';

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
};

/** Picker order: the original four first, then the new maps. */
export const MAP_PRESET_ORDER: readonly MapPreset[] = [
  'living_pantheon',
  'archipelago_realms',
  'twin_continents',
  'volcanic_caldera',
  'alpine_fjord',
  'river_delta',
  'twin_peninsula',
];

/** `saveSlots.MAP_PRESET_LABELS` entries for the presets added with the world-gen wave. */
export const NEW_MAP_PRESET_LABELS: Readonly<Record<string, string>> = {
  alpine_fjord: MAP_PRESET_INFO.alpine_fjord.label,
  river_delta: MAP_PRESET_INFO.river_delta.label,
  twin_peninsula: MAP_PRESET_INFO.twin_peninsula.label,
};

/** The world name for a preset, or undefined for an id this build does not know (an old or hand-edited save). */
export function worldNameForPreset(preset: string): string | undefined {
  return (MAP_PRESET_INFO as Record<string, MapPresetInfo | undefined>)[preset]?.worldName;
}

const PREVIEW_COLORS: Readonly<Record<string, readonly [number, number, number]>> = {
  deep_water: [29, 79, 145],
  water: [59, 130, 196],
  sand: [226, 211, 160],
  grass: [124, 184, 90],
  fertile: [95, 160, 67],
  forest: [47, 110, 58],
  hill: [154, 143, 106],
  mountain: [139, 141, 148],
  lava: [232, 89, 12],
  scorched: [74, 63, 58],
};
const SNOW: readonly [number, number, number] = [241, 245, 249];
const SPAWN_DOT: readonly [number, number, number] = [253, 224, 71];

/**
 * An RGBA buffer of `size` x `size` pixels showing the map at low resolution (one sampled tile per block), with a
 * yellow dot on each capital. `size` must divide MAP_SIZE evenly enough to look right; any size 8..MAP_SIZE works.
 */
export function previewPixels(tiles: Tile[][], spawns: ReadonlyArray<{ x: number; y: number }>, size: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(size * size * 4);
  const block = MAP_SIZE / size;
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const tx = Math.min(MAP_SIZE - 1, Math.floor((px + 0.5) * block));
      const ty = Math.min(MAP_SIZE - 1, Math.floor((py + 0.5) * block));
      const t = tiles[ty][tx];
      let c = PREVIEW_COLORS[t.terrain] ?? PREVIEW_COLORS.grass;
      if (t.terrain === 'mountain' && t.elevation >= 4) c = SNOW;
      // A little relief: darker low land, lighter high land.
      const shade = t.elevation === 0 ? 1 : 0.9 + t.elevation * 0.06;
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
