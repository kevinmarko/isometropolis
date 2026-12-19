/**
 * Pure simulation-safe climate/biome metadata, normalization, preset defaults, and 2D preview/minimap palettes.
 * Full 3D terrain, vegetation, and water palettes live in `src/render3d/climatePalettes.ts`.
 */
import type { MapPreset, WorldClimate } from '../types.ts';

export interface ClimateInfo {
  id: WorldClimate;
  icon: string;
  label: string;
  blurb: string;
  /** Three hex swatches shown in the Map Generator Studio: [foliage, sand/rock, water]. */
  swatches: readonly [string, string, string];
}

export const WORLD_CLIMATE_ORDER: readonly WorldClimate[] = [
  'temperate',
  'mediterranean',
  'tropical',
  'nordic',
  'arid',
];

export const CLIMATE_INFO: Readonly<Record<WorldClimate, ClimateInfo>> = {
  temperate: {
    id: 'temperate',
    icon: '🌿',
    label: 'Temperate',
    blurb: 'Verdant meadows, warm limestone cliffs, cherry-blossom springs, and deep cobalt seas.',
    swatches: ['#66983a', '#e6d8b8', '#2a7eb8'],
  },
  mediterranean: {
    id: 'mediterranean',
    icon: '☀️',
    label: 'Mediterranean',
    blurb: 'Sun-warmed olive hills, travertine cream coasts, terracotta rock strata, and Aegean azure bays.',
    swatches: ['#7f994a', '#dfd0a8', '#1f88c9'],
  },
  tropical: {
    id: 'tropical',
    icon: '🌴',
    label: 'Tropical',
    blurb: 'Lush emerald jungles, coastal palm groves, ivory coral sand, and glowing turquoise lagoons.',
    swatches: ['#3ea64b', '#f5ead0', '#20d4c4'],
  },
  nordic: {
    id: 'nordic',
    icon: '❄️',
    label: 'Nordic / Alpine',
    blurb: 'Deep spruce forests, mossy tundra heaths, slate granite cliffs, and crisp glacial fjord waters.',
    swatches: ['#3d6e4c', '#8b949c', '#2b6a8a'],
  },
  arid: {
    id: 'arid',
    icon: '🏜️',
    label: 'Arid Desert',
    blurb: 'Golden dune plains, red-rock sandstone canyons, fertile oasis palms, and sapphire oasis waters.',
    swatches: ['#b99b52', '#c96f44', '#2e88a6'],
  },
};

export function normalizeWorldClimate(raw: unknown): WorldClimate {
  if (typeof raw === 'string' && raw in CLIMATE_INFO) {
    return raw as WorldClimate;
  }
  return 'temperate';
}

export function defaultClimateForPreset(preset: MapPreset): WorldClimate {
  switch (preset) {
    case 'atoll_lagoon':
      return 'tropical';
    case 'alpine_fjord':
      return 'nordic';
    case 'canyon_gorge':
      return 'arid';
    case 'archipelago_realms':
      return 'mediterranean';
    default:
      return 'temperate';
  }
}

export const CLIMATE_PREVIEW_COLORS: Readonly<
  Record<WorldClimate, Readonly<Record<string, readonly [number, number, number]>>>
> = {
  temperate: {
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
  },
  mediterranean: {
    deep_water: [20, 74, 148],
    water: [42, 138, 204],
    sand: [235, 221, 182],
    grass: [138, 166, 86],
    fertile: [110, 152, 68],
    forest: [62, 102, 54],
    hill: [176, 150, 112],
    mountain: [164, 144, 122],
    lava: [232, 89, 12],
    scorched: [74, 63, 58],
  },
  tropical: {
    deep_water: [16, 98, 156],
    water: [44, 206, 196],
    sand: [244, 234, 198],
    grass: [72, 174, 78],
    fertile: [58, 158, 66],
    forest: [34, 116, 54],
    hill: [122, 152, 92],
    mountain: [120, 122, 116],
    lava: [232, 89, 12],
    scorched: [74, 63, 58],
  },
  nordic: {
    deep_water: [24, 58, 96],
    water: [48, 108, 142],
    sand: [188, 194, 196],
    grass: [96, 140, 94],
    fertile: [82, 130, 84],
    forest: [38, 86, 62],
    hill: [122, 130, 134],
    mountain: [134, 142, 152],
    lava: [232, 89, 12],
    scorched: [74, 63, 58],
  },
  arid: {
    deep_water: [28, 84, 138],
    water: [56, 144, 176],
    sand: [228, 190, 124],
    grass: [194, 166, 104],
    fertile: [112, 154, 64],
    forest: [98, 122, 62],
    hill: [196, 126, 82],
    mountain: [176, 98, 68],
    lava: [232, 89, 12],
    scorched: [74, 63, 58],
  },
};

export interface ClimateMinimapColors {
  deepWater: string;
  water: string;
  sand: string;
  mountainHigh: string;
  mountain: string;
  hill: string;
  forest: string;
  fertile: string;
  scorched: string;
  grass: string;
}

export const CLIMATE_MINIMAP_COLORS: Readonly<Record<WorldClimate, ClimateMinimapColors>> = {
  temperate: {
    deepWater: '#124270',
    water: '#1c6aac',
    sand: '#d8bc80',
    mountainHigh: '#edf2f7',
    mountain: '#7f8690',
    hill: '#7d965a',
    forest: '#346834',
    fertile: '#4a8b40',
    scorched: '#4a433d',
    grass: '#5e9444',
  },
  mediterranean: {
    deepWater: '#104480',
    water: '#1f88c9',
    sand: '#dfd0a8',
    mountainHigh: '#efe9dc',
    mountain: '#9c8a74',
    hill: '#9c8d64',
    forest: '#3e6636',
    fertile: '#6e9844',
    scorched: '#4a433d',
    grass: '#7f994a',
  },
  tropical: {
    deepWater: '#0e5c8f',
    water: '#22bcb2',
    sand: '#eee3c0',
    mountainHigh: '#e8eceb',
    mountain: '#737872',
    hill: '#68924e',
    forest: '#227436',
    fertile: '#3a9e42',
    scorched: '#4a433d',
    grass: '#48ae4e',
  },
  nordic: {
    deepWater: '#16385e',
    water: '#2e6a8c',
    sand: '#aeb6bc',
    mountainHigh: '#f1f5f9',
    mountain: '#7e8892',
    hill: '#6e7c76',
    forest: '#26563e',
    fertile: '#528254',
    scorched: '#4a433d',
    grass: '#5f8b5e',
  },
  arid: {
    deepWater: '#1a5082',
    water: '#3286a6',
    sand: '#dcaf64',
    mountainHigh: '#e8d0b8',
    mountain: '#a85a3c',
    hill: '#b87448',
    forest: '#5e763a',
    fertile: '#6c963c',
    scorched: '#4a433d',
    grass: '#ba9a58',
  },
};
