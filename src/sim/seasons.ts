import type { NightModifiers, Season, SeasonModifiers } from '../types.ts';

const SEASONAL_MODIFIERS: Record<Season, SeasonModifiers> = {
  Spring: {
    powerDemandMult: 1.0,
    harvestMult: 1.1,
    waterDemandMult: 0.95,
    growthMult: 1.14,
    label: '🌸 Spring Bloom (+14% Growth, +10% Harvest)',
  },
  Summer: {
    powerDemandMult: 1.12,
    harvestMult: 1.35,
    waterDemandMult: 1.22,
    growthMult: 1.05,
    label: '☀️ Summer Surge (+35% Harvest, +22% Water)',
  },
  Autumn: {
    powerDemandMult: 1.08,
    harvestMult: 1.16,
    waterDemandMult: 1.0,
    growthMult: 1.02,
    label: '🍂 Autumn Harvest (+16% Harvest, +8% Power)',
  },
  Winter: {
    powerDemandMult: 1.32,
    harvestMult: 0.92,
    waterDemandMult: 0.95,
    growthMult: 0.97,
    label: '❄️ Winter Freeze (+32% Power Demand, -8% Harvest)',
  },
};

/** Share of winters that bring snow; the rest are mild, cold and frosty with rain instead. */
export const SNOWY_WINTER_CHANCE = 0.55;

/**
 * Whether the winter of calendar year `winterYear` is a snowy one. Pure and deterministic: a hash of the world's seed
 * and the year, never Math.random. Visual only (snowfall, snow cover, white terrain and roof caps); Winter's gameplay
 * modifiers above do not read it.
 *
 * One key per winter: the calendar year starts in Spring, so Winter (months 10-12) never straddles a year boundary and
 * `winterYear` is simply the visible year it falls in. The build-up in late Autumn is the same year's winter; the melt
 * in early Spring belongs to the previous year's (see `winterYearAt`).
 */
export function isSnowyWinter(seed: number, winterYear: number): boolean {
  let h = (Math.imul((seed | 0) ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(Math.floor(winterYear) | 0, 0xc2b2ae35)) | 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296 < SNOWY_WINTER_CHANCE;
}

/**
 * Which winter the current moment belongs to: the second half of the year (Autumn build-up and Winter) is this year's
 * winter, the first half (the early-Spring melt) is last year's. Switches exactly at the Summer to Autumn boundary, so it
 * only ever changes together with a season change.
 */
export function winterYearAt(year: number, yearFrac: number): number {
  return Number.isFinite(yearFrac) && yearFrac < 0.5 ? year - 1 : year;
}

export function getSeasonalModifiers(season: Season): SeasonModifiers {
  return { ...(SEASONAL_MODIFIERS[season] ?? SEASONAL_MODIFIERS.Spring) };
}

/** Seasonal output multiplier for hydroelectric dams (`hydro_dam` and `flood_dam`). */
export const HYDRO_SEASON_MULT: Readonly<Record<Season, number>> = {
  Spring: 1.22,
  Summer: 0.85,
  Autumn: 1.0,
  Winter: 0.9,
};

/** Returns the seasonal hydroelectric output multiplier (1.0 when `season` is omitted). */
export function hydroSeasonFactor(season?: Season): number {
  return season ? (HYDRO_SEASON_MULT[season] ?? 1) : 1;
}

/** Seasonal food yield multiplier for Hunting Lodges (Spring=1.0 preserves baseline determinism). */
export const HUNTING_SEASON_MULT: Readonly<Record<Season, number>> = {
  Spring: 1.0,
  Summer: 1.05,
  Autumn: 1.25,
  Winter: 0.8,
};

/** Returns the seasonal hunting yield multiplier (1.0 when `season` is omitted). */
export function huntingSeasonFactor(season?: Season): number {
  return season ? (HUNTING_SEASON_MULT[season] ?? 1) : 1;
}

/** Seasonal coastal fishing baseline multiplier (single source of truth for `fishing.ts`). */
export const FISHING_SEASON_MULT: Readonly<Record<Season, number>> = {
  Spring: 1.24,
  Summer: 1.3,
  Autumn: 1.04,
  Winter: 0.74,
};

/** Returns the seasonal fishing yield multiplier (1.0 when `season` is omitted). */
export function fishingSeasonFactor(season?: Season): number {
  return season ? (FISHING_SEASON_MULT[season] ?? 1) : 1;
}

const SEASONAL_HARVEST_NOTES: Readonly<Record<Season, string>> = {
  Spring: '🌸 Spring runs: Fishing +24% · Hunting baseline',
  Summer: '☀️ Summer abundance: Fishing +30% · Hunting +5%',
  Autumn: '🍂 Autumn season: Hunting +25% · Fishing +4%',
  Winter: '❄️ Winter freeze: Fishing −26% · Hunting −20%',
};

/** Plain-language summary of current seasonal fishing & hunting conditions. */
export function formatSeasonalHarvestNote(season: Season): string {
  return SEASONAL_HARVEST_NOTES[season] ?? SEASONAL_HARVEST_NOTES.Spring;
}

const SEASONAL_UTILITY_NOTES: Readonly<Record<Season, Readonly<Record<'power' | 'water', string>>>> = {
  Spring: {
    power: '🌸 Spring snowmelt: Hydro dams +22% output · Normal grid demand',
    water: '🌸 Spring runoff: -5% water demand',
  },
  Summer: {
    power: '☀️ Summer heat: +12% power demand · Wind & Hydro -15% output',
    water: '☀️ Summer peak: +22% water demand (irrigation & cooling)',
  },
  Autumn: {
    power: '🍂 Autumn transition: +8% power demand · Nominal renewable output',
    water: '🍂 Autumn: Normal water demand',
  },
  Winter: {
    power: '❄️ Winter freeze: +32% power demand · Wind +20% · Solar -35% · Hydro -10%',
    water: '❄️ Winter: -5% water demand',
  },
};

export function formatSeasonalUtilityNote(season: Season, tab: 'power' | 'water'): string {
  return (SEASONAL_UTILITY_NOTES[season] ?? SEASONAL_UTILITY_NOTES.Spring)[tab];
}

export interface SeasonalTourismModifiers {
  beachAndWaterParkMult: number;
  cruiseMult: number;
  parksMult: number;
  cultureMult: number;
  nightlifeMult: number;
  overallMult: number;
}

const DEFAULT_SEASONAL_TOURISM_MODIFIERS: SeasonalTourismModifiers = {
  beachAndWaterParkMult: 1.0,
  cruiseMult: 1.0,
  parksMult: 1.0,
  cultureMult: 1.0,
  nightlifeMult: 1.0,
  overallMult: 1.0,
};

const SEASONAL_TOURISM_MODIFIERS: Record<Lowercase<Season>, SeasonalTourismModifiers> = {
  summer: {
    beachAndWaterParkMult: 1.28,
    cruiseMult: 1.24,
    parksMult: 1.12,
    cultureMult: 1.0,
    nightlifeMult: 1.08,
    overallMult: 1.14,
  },
  spring: {
    beachAndWaterParkMult: 1.05,
    cruiseMult: 1.08,
    parksMult: 1.18,
    cultureMult: 1.05,
    nightlifeMult: 1.0,
    overallMult: 1.05,
  },
  autumn: {
    beachAndWaterParkMult: 0.9,
    cruiseMult: 1.0,
    parksMult: 1.06,
    cultureMult: 1.16,
    nightlifeMult: 1.05,
    overallMult: 1.04,
  },
  winter: {
    beachAndWaterParkMult: 0.78,
    cruiseMult: 0.9,
    parksMult: 0.88,
    cultureMult: 1.1,
    nightlifeMult: 1.18,
    overallMult: 0.96,
  },
};

export function getSeasonalTourismModifiers(
  season?: Season | Lowercase<Season>
): SeasonalTourismModifiers {
  if (!season) return { ...DEFAULT_SEASONAL_TOURISM_MODIFIERS };
  const key = season.toLowerCase() as Lowercase<Season>;
  return { ...(SEASONAL_TOURISM_MODIFIERS[key] ?? DEFAULT_SEASONAL_TOURISM_MODIFIERS) };
}

export interface SeasonalTourismWave {
  season: Season;
  peakSector: 'beach' | 'alpine' | 'nature' | 'gardens';
  headline: string;
  beachBoardwalkMult: number;
  skiAlpineMult: number;
  gondolaScenicMult: number;
  natureReserveMult: number;
}

const SEASONAL_TOURISM_WAVES: Record<Season, SeasonalTourismWave> = {
  Summer: {
    season: 'Summer',
    peakSector: 'beach',
    headline: 'Summer Beach & Boardwalk Peak',
    beachBoardwalkMult: 1.45,
    skiAlpineMult: 0.55,
    gondolaScenicMult: 1.1,
    natureReserveMult: 1.1,
  },
  Winter: {
    season: 'Winter',
    peakSector: 'alpine',
    headline: 'Winter Ski & Alpine Gondola Wave',
    beachBoardwalkMult: 0.55,
    skiAlpineMult: 1.65,
    gondolaScenicMult: 1.5,
    natureReserveMult: 0.72,
  },
  Autumn: {
    season: 'Autumn',
    peakSector: 'nature',
    headline: 'Autumn Foliage & Nature Reserve Peak',
    beachBoardwalkMult: 0.85,
    skiAlpineMult: 0.85,
    gondolaScenicMult: 1.25,
    natureReserveMult: 1.45,
  },
  Spring: {
    season: 'Spring',
    peakSector: 'gardens',
    headline: 'Spring Gardens & Harbor Wave',
    beachBoardwalkMult: 1.05,
    skiAlpineMult: 0.95,
    gondolaScenicMult: 1.05,
    natureReserveMult: 1.2,
  },
};

export function getSeasonalTourismWave(season?: Season | Lowercase<Season>): SeasonalTourismWave {
  if (!season) return { ...SEASONAL_TOURISM_WAVES.Spring };
  const key = season.toLowerCase();
  if (key === 'summer') return { ...SEASONAL_TOURISM_WAVES.Summer };
  if (key === 'winter') return { ...SEASONAL_TOURISM_WAVES.Winter };
  if (key === 'autumn') return { ...SEASONAL_TOURISM_WAVES.Autumn };
  return { ...SEASONAL_TOURISM_WAVES.Spring };
}

export function getNightModifiers(dayTime: number): NightModifiers {
  const safeDayTime = Number.isFinite(dayTime) ? dayTime : 0.28;
  const mod = safeDayTime % 1;
  const wrapped = mod < 0 ? (mod + 1 >= 1 ? 0 : mod + 1) : mod;

  let nightFactor = 0;
  if (wrapped >= 0.86 || wrapped <= 0.08) {
    nightFactor = 1;
  } else if (wrapped > 0.68 && wrapped < 0.86) {
    nightFactor = (wrapped - 0.68) / 0.18;
  } else if (wrapped > 0.08 && wrapped < 0.2) {
    nightFactor = (0.2 - wrapped) / 0.12;
  }
  nightFactor = Math.max(0, Math.min(1, Number(nightFactor.toFixed(4))));

  const isNight = wrapped > 0.805 || wrapped < 0.18;
  const powerDemandMult = Number((1 + 0.25 * nightFactor).toFixed(3));
  const commercialNightMult = Number((1 + 0.2 * nightFactor).toFixed(3));
  const industrialDayMult = Number((1 - 0.15 * nightFactor).toFixed(3));

  let label = '☀️ Daylight Hours';
  if (isNight) {
    label = '🌙 Nightlife Hours';
  } else if (wrapped > 0.68) {
    label = '🌆 Dusk Transition';
  } else if (nightFactor > 0) {
    label = '🌅 Dawn Transition';
  }

  return {
    isNight,
    nightFactor,
    powerDemandMult,
    commercialNightMult,
    industrialDayMult,
    label,
  };
}
