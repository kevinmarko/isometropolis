/**
 * 3D terrain, vegetation, and water shader palettes for each `WorldClimate`
 * (temperate, mediterranean, tropical, nordic, arid).
 *
 * `temperate` preserves the exact historical RGB constants so existing worlds and
 * triangle/hash tests are byte-identical.
 */
import type { MapPreset, WorldClimate } from '../types.ts';
import { normalizeWorldClimate } from '../sim/climates.ts';
import { RGB, rgb } from './geoKit.ts';
import { perfOn } from './perf/perfFlags.ts';

export interface ClimateTerrainPalette {
  grassA: RGB;
  grassB: RGB;
  grassC: RGB;
  fertile: RGB;
  forestFloor: RGB;
  hill: RGB;
  dryGrass: RGB;
  sand: RGB;
  sandWet: RGB;
  sandSheen: RGB;
  alpineRockA: RGB;
  alpineRockB: RGB;
  rock: RGB;
  rockDark: RGB;
  rockLight: RGB;
  cliffLip: RGB;
  boulderA: RGB;
  boulderB: RGB;
  boulderC: RGB;
  outcropA: RGB;
  outcropB: RGB;
  outcropDark: RGB;
  strata: readonly [RGB, RGB, RGB, RGB];
  snow: RGB;
  snowShade: RGB;
}

export interface ClimateVegetationPalette {
  leaf: readonly RGB[];
  pine: readonly RGB[];
  pineDark: RGB;
  standDeep: RGB;
  standYoung: RGB;
  pineStand: RGB;
  palmFrond: readonly RGB[];
  /** Bias added to conifer ratio (-0.35..+0.35). */
  coniferBias: number;
  /** Probability of coastal/oasis palm trees on eligible lowland tiles (0 = none). */
  palmChance: number;
  /** Scale factor for Spring cherry-blossom petals (0..1). */
  blossomWeight: number;
  /** Scale factor for Autumn leaf fall (0..1). */
  autumnLeafWeight: number;
}

export interface ClimateWaterPalette {
  /** sRGB 0..1 triples converted to linear in the water shader (matching water3d.ts pow(c, 2.2)). */
  sand: readonly [number, number, number];
  shallow: readonly [number, number, number];
  lagoon: readonly [number, number, number];
  shelf: readonly [number, number, number];
  mid: readonly [number, number, number];
  deep: readonly [number, number, number];
  abyss: readonly [number, number, number];
  reefStrength: number;
}

export interface ClimatePalette3D {
  terrain: ClimateTerrainPalette;
  vegetation: ClimateVegetationPalette;
  water: ClimateWaterPalette;
}

const TEMPERATE_TERRAIN: ClimateTerrainPalette = {
  grassA: rgb('#66983a'),
  grassB: rgb('#538731'),
  grassC: rgb('#7baa46'),
  fertile: rgb('#72a342'),
  forestFloor: rgb('#46792b'),
  hill: rgb('#619138'),
  dryGrass: rgb('#9fb35a'),
  sand: rgb('#f1dc9c'),
  sandWet: rgb('#c9ad72'),
  sandSheen: rgb('#d6d0b6'),
  alpineRockA: rgb('#958d7d'),
  alpineRockB: rgb('#aca594'),
  rock: rgb('#cfc2a6'),
  rockDark: rgb('#b6a684'),
  rockLight: rgb('#ddd2bb'),
  cliffLip: rgb('#84b249'),
  boulderA: rgb('#a39a8a'),
  boulderB: rgb('#8f8678'),
  boulderC: rgb('#b8ae9c'),
  outcropA: rgb('#9c9180'),
  outcropB: rgb('#7f776a'),
  outcropDark: rgb('#655f55'),
  strata: [rgb('#e6d8b8'), rgb('#cbb38a'), rgb('#ddcca8'), rgb('#a8916c')],
  snow: rgb('#eef3f7'),
  snowShade: rgb('#c4d2df'),
};

const TEMPERATE_VEG: ClimateVegetationPalette = {
  leaf: [rgb('#5bb33f'), rgb('#3f9a3a'), rgb('#7bc146'), rgb('#2f7f36'), rgb('#a0cc4d')],
  pine: [rgb('#25623a'), rgb('#1f5434'), rgb('#2e7242')],
  pineDark: rgb('#1d4a2e'),
  standDeep: rgb('#24672f'),
  standYoung: rgb('#9cc84a'),
  pineStand: rgb('#1b4a35'),
  palmFrond: [rgb('#4ea942'), rgb('#66bc4a')],
  coniferBias: 0,
  palmChance: 0,
  blossomWeight: 1,
  autumnLeafWeight: 1,
};

const TEMPERATE_WATER: ClimateWaterPalette = {
  sand: [0.93, 0.85, 0.58],
  shallow: [0.32, 0.93, 0.86],
  lagoon: [0.12, 0.86, 0.84],
  shelf: [0.09, 0.69, 0.80],
  mid: [0.085, 0.48, 0.74],
  deep: [0.075, 0.35, 0.60],
  abyss: [0.052, 0.24, 0.46],
  reefStrength: 0.35,
};

const PALETTES: Readonly<Record<WorldClimate, ClimatePalette3D>> = {
  temperate: {
    terrain: TEMPERATE_TERRAIN,
    vegetation: TEMPERATE_VEG,
    water: TEMPERATE_WATER,
  },
  mediterranean: {
    terrain: {
      ...TEMPERATE_TERRAIN,
      grassA: rgb('#839c4b'),
      grassB: rgb('#6c873e'),
      grassC: rgb('#99ad57'),
      fertile: rgb('#74a046'),
      forestFloor: rgb('#537333'),
      hill: rgb('#8b9752'),
      dryGrass: rgb('#bfa967'),
      sand: rgb('#f2e2b6'),
      sandWet: rgb('#d0ba88'),
      sandSheen: rgb('#dfd6bd'),
      alpineRockA: rgb('#a9967f'),
      alpineRockB: rgb('#bfb099'),
      rock: rgb('#decbb0'),
      rockDark: rgb('#bfa684'),
      rockLight: rgb('#ece0ca'),
      cliffLip: rgb('#94ad56'),
      boulderA: rgb('#b6a389'),
      boulderB: rgb('#9b886e'),
      boulderC: rgb('#c9b89e'),
      outcropA: rgb('#ae9a7f'),
      outcropB: rgb('#8e7b62'),
      outcropDark: rgb('#6f5f4b'),
      strata: [rgb('#ead8b6'), rgb('#d6b68a'), rgb('#dfc89e'), rgb('#b88e64')],
    },
    vegetation: {
      leaf: [rgb('#769b48'), rgb('#64883e'), rgb('#8ca956'), rgb('#537636'), rgb('#a4b663')],
      pine: [rgb('#2b5c3b'), rgb('#244f32'), rgb('#376a45')],
      pineDark: rgb('#1f452b'),
      standDeep: rgb('#466832'),
      standYoung: rgb('#9eb35b'),
      pineStand: rgb('#234c33'),
      palmFrond: [rgb('#589b44'), rgb('#70ad4e')],
      coniferBias: 0.14,
      palmChance: 0.18,
      blossomWeight: 0.85,
      autumnLeafWeight: 0.75,
    },
    water: {
      sand: [0.94, 0.87, 0.66],
      shallow: [0.24, 0.86, 0.90],
      lagoon: [0.10, 0.75, 0.88],
      shelf: [0.08, 0.58, 0.84],
      mid: [0.07, 0.41, 0.78],
      deep: [0.055, 0.28, 0.62],
      abyss: [0.038, 0.18, 0.46],
      reefStrength: 0.65,
    },
  },
  tropical: {
    terrain: {
      ...TEMPERATE_TERRAIN,
      grassA: rgb('#47a846'),
      grassB: rgb('#369138'),
      grassC: rgb('#62bc52'),
      fertile: rgb('#3fa242'),
      forestFloor: rgb('#266f2c'),
      hill: rgb('#4d9942'),
      dryGrass: rgb('#88ad52'),
      sand: rgb('#f7ecd0'),
      sandWet: rgb('#d8c698'),
      sandSheen: rgb('#ece4cf'),
      alpineRockA: rgb('#7e7b72'),
      alpineRockB: rgb('#969287'),
      rock: rgb('#beb49a'),
      rockDark: rgb('#998e73'),
      rockLight: rgb('#d2c8ae'),
      cliffLip: rgb('#5ab44b'),
      boulderA: rgb('#938c7c'),
      boulderB: rgb('#787164'),
      boulderC: rgb('#aba392'),
      outcropA: rgb('#878072'),
      outcropB: rgb('#6e685c'),
      outcropDark: rgb('#555046'),
      strata: [rgb('#dfd2b4'), rgb('#bfa984'), rgb('#cfc09f'), rgb('#927d5f')],
    },
    vegetation: {
      leaf: [rgb('#36a846'), rgb('#288f3b'), rgb('#53bd4c'), rgb('#1f7832'), rgb('#74cc54')],
      pine: [rgb('#1f6b43'), rgb('#195937'), rgb('#297d4e')],
      pineDark: rgb('#164d2f'),
      standDeep: rgb('#1b6d33'),
      standYoung: rgb('#6ec84f'),
      pineStand: rgb('#175639'),
      palmFrond: [rgb('#3fb349'), rgb('#66cc52')],
      coniferBias: -0.22,
      palmChance: 0.62,
      blossomWeight: 0.55,
      autumnLeafWeight: 0.2,
    },
    water: {
      sand: [0.97, 0.92, 0.76],
      shallow: [0.34, 0.97, 0.90],
      lagoon: [0.10, 0.92, 0.87],
      shelf: [0.08, 0.76, 0.84],
      mid: [0.07, 0.54, 0.78],
      deep: [0.06, 0.37, 0.64],
      abyss: [0.042, 0.23, 0.48],
      reefStrength: 1.0,
    },
  },
  nordic: {
    terrain: {
      ...TEMPERATE_TERRAIN,
      grassA: rgb('#5a8052'),
      grassB: rgb('#466c44'),
      grassC: rgb('#6e915c'),
      fertile: rgb('#5c8552'),
      forestFloor: rgb('#36573b'),
      hill: rgb('#5e7956'),
      dryGrass: rgb('#8c966e'),
      sand: rgb('#bec3c4'),
      sandWet: rgb('#949ca0'),
      sandSheen: rgb('#cfd6da'),
      alpineRockA: rgb('#7b8590'),
      alpineRockB: rgb('#97a2ad'),
      rock: rgb('#a8b1b8'),
      rockDark: rgb('#828d96'),
      rockLight: rgb('#c3cbd1'),
      cliffLip: rgb('#6f8e64'),
      boulderA: rgb('#8b939b'),
      boulderB: rgb('#717982'),
      boulderC: rgb('#a6aeb6'),
      outcropA: rgb('#838b94'),
      outcropB: rgb('#6a727a'),
      outcropDark: rgb('#525860'),
      strata: [rgb('#b8c0c7'), rgb('#8f99a3'), rgb('#a4aeb7'), rgb('#6f7983')],
    },
    vegetation: {
      leaf: [rgb('#55874d'), rgb('#467443'), rgb('#709859'), rgb('#376037'), rgb('#9ab05d')],
      pine: [rgb('#1c4e3e'), rgb('#174033'), rgb('#255c48')],
      pineDark: rgb('#13352a'),
      standDeep: rgb('#2c5838'),
      standYoung: rgb('#8ea65c'),
      pineStand: rgb('#143e34'),
      palmFrond: [rgb('#4ea942'), rgb('#66bc4a')],
      coniferBias: 0.36,
      palmChance: 0,
      blossomWeight: 0.25,
      autumnLeafWeight: 0.85,
    },
    water: {
      sand: [0.74, 0.77, 0.78],
      shallow: [0.22, 0.68, 0.74],
      lagoon: [0.11, 0.56, 0.68],
      shelf: [0.08, 0.44, 0.62],
      mid: [0.065, 0.32, 0.52],
      deep: [0.052, 0.23, 0.42],
      abyss: [0.036, 0.15, 0.31],
      reefStrength: 0.0,
    },
  },
  arid: {
    terrain: {
      ...TEMPERATE_TERRAIN,
      grassA: rgb('#b79953'),
      grassB: rgb('#a38344'),
      grassC: rgb('#c9ab62'),
      fertile: rgb('#6e9b43'),
      forestFloor: rgb('#757c3f'),
      hill: rgb('#b87d4b'),
      dryGrass: rgb('#d2b068'),
      sand: rgb('#e8bd74'),
      sandWet: rgb('#c79652'),
      sandSheen: rgb('#ead29e'),
      alpineRockA: rgb('#a96444'),
      alpineRockB: rgb('#c47e58'),
      rock: rgb('#d28d5d'),
      rockDark: rgb('#ab633e'),
      rockLight: rgb('#e3aa79'),
      cliffLip: rgb('#c09252'),
      boulderA: rgb('#b5754e'),
      boulderB: rgb('#945838'),
      boulderC: rgb('#cb8d62'),
      outcropA: rgb('#aa6742'),
      outcropB: rgb('#8a4e30'),
      outcropDark: rgb('#6b3b24'),
      strata: [rgb('#d8905c'), rgb('#b8683e'), rgb('#e2b07a'), rgb('#984c2e')],
    },
    vegetation: {
      leaf: [rgb('#7c8e43'), rgb('#697c38'), rgb('#949e4d'), rgb('#556b32'), rgb('#aba853')],
      pine: [rgb('#456736'), rgb('#38572c'), rgb('#52743e')],
      pineDark: rgb('#2e4924'),
      standDeep: rgb('#536932'),
      standYoung: rgb('#a79e4f'),
      pineStand: rgb('#3b552d'),
      palmFrond: [rgb('#559a42'), rgb('#72b34c')],
      coniferBias: -0.18,
      palmChance: 0.45,
      blossomWeight: 0,
      autumnLeafWeight: 0.15,
    },
    water: {
      sand: [0.91, 0.78, 0.50],
      shallow: [0.24, 0.80, 0.76],
      lagoon: [0.12, 0.68, 0.74],
      shelf: [0.09, 0.54, 0.70],
      mid: [0.075, 0.39, 0.64],
      deep: [0.062, 0.28, 0.52],
      abyss: [0.044, 0.19, 0.39],
      reefStrength: 0.0,
    },
  },
};

export function getClimatePalette(climate?: WorldClimate): ClimatePalette3D {
  return PALETTES[normalizeWorldClimate(climate)];
}

export function getClimateTerrainPalette(climate?: WorldClimate): ClimateTerrainPalette {
  return getClimatePalette(climate).terrain;
}

export function getClimateVegetationPalette(climate?: WorldClimate): ClimateVegetationPalette {
  return getClimatePalette(climate).vegetation;
}

/**
 * Ceiling on HSL saturation per depth band. The raw water constants sit at 0.76-0.91 (near-maximum colour) and the
 * shader then brightens them further, which read as neon; capping keeps each band's hue and lightness, so the
 * sand -> shallow -> lagoon -> shelf -> mid -> deep -> abyss gradient still falls in luma. Sand is never capped.
 */
export const WATER_SAT_CAP = {
  shallow: 0.58,
  lagoon: 0.55,
  shelf: 0.58,
  mid: 0.6,
  deep: 0.6,
  abyss: 0.62,
} as const;
/** Added to every band's cap for the tropical climate and the `atoll_lagoon` preset, which keep a little more colour. */
export const WATER_SAT_CAP_TROPICAL_BONUS = 0.06;

/**
 * HSL: same hue and lightness, saturation `min(S, cap)`. Colours already at or under the cap (and greys) come back as
 * a copy of the input. Scaling each channel's distance from the lightness `L` by `cap / S` is exactly the HSL change,
 * so no trigonometry is needed and the result stays inside 0..1.
 */
export function capSaturation(c: readonly [number, number, number], cap: number): [number, number, number] {
  const [r, g, b] = c;
  const hi = Math.max(r, g, b);
  const lo = Math.min(r, g, b);
  const l = (hi + lo) * 0.5;
  const chroma = hi - lo;
  const span = 1 - Math.abs(2 * l - 1);
  if (chroma <= 1e-12 || span <= 1e-12) return [r, g, b];
  const s = chroma / span;
  if (s <= cap) return [r, g, b];
  const k = Math.max(cap, 0) / s;
  return [l + (r - l) * k, l + (g - l) * k, l + (b - l) * k];
}

function capWaterPalette(raw: ClimateWaterPalette, bonus: number): ClimateWaterPalette {
  return {
    ...raw,
    shallow: capSaturation(raw.shallow, WATER_SAT_CAP.shallow + bonus),
    lagoon: capSaturation(raw.lagoon, WATER_SAT_CAP.lagoon + bonus),
    shelf: capSaturation(raw.shelf, WATER_SAT_CAP.shelf + bonus),
    mid: capSaturation(raw.mid, WATER_SAT_CAP.mid + bonus),
    deep: capSaturation(raw.deep, WATER_SAT_CAP.deep + bonus),
    abyss: capSaturation(raw.abyss, WATER_SAT_CAP.abyss + bonus),
  };
}

/** Capped palettes by `climate|preset`. `setWaterClimate` asks every frame, so build each combination once. */
const cappedWaterCache = new Map<string, ClimateWaterPalette>();

/**
 * Water palette for a climate and map preset. The saturation cap (`__perfAB.waterSatCap`, default on) is applied last,
 * after the preset overrides, so every climate x preset is covered by one rule and the raw constants stay as they are.
 */
export function getClimateWaterPalette(
  climate?: WorldClimate,
  preset?: MapPreset
): ClimateWaterPalette {
  if (!perfOn('waterSatCap')) return rawClimateWaterPalette(climate, preset);
  const normalized = normalizeWorldClimate(climate);
  const key = preset ? `${normalized}|${preset}` : normalized;
  let capped = cappedWaterCache.get(key);
  if (!capped) {
    const bonus = normalized === 'tropical' || preset === 'atoll_lagoon' ? WATER_SAT_CAP_TROPICAL_BONUS : 0;
    capped = capWaterPalette(rawClimateWaterPalette(normalized, preset), bonus);
    cappedWaterCache.set(key, capped);
  }
  return capped;
}

function rawClimateWaterPalette(
  climate?: WorldClimate,
  preset?: MapPreset
): ClimateWaterPalette {
  const base = getClimatePalette(climate).water;
  if (preset === 'atoll_lagoon') {
    return {
      ...base,
      shallow: [
        Math.max(base.shallow[0], 0.32),
        Math.max(base.shallow[1], 0.95),
        Math.max(base.shallow[2], 0.88),
      ],
      lagoon: [
        base.lagoon[0],
        Math.max(base.lagoon[1], 0.90),
        Math.max(base.lagoon[2], 0.86),
      ],
      reefStrength: Math.max(base.reefStrength, 1.0),
    };
  }
  if (preset === 'archipelago_realms') {
    return {
      ...base,
      reefStrength: Math.max(base.reefStrength, 0.65),
    };
  }
  return base;
}
