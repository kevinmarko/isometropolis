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
    harvestMult: 0.78,
    waterDemandMult: 0.95,
    growthMult: 0.92,
    label: '❄️ Winter Freeze (+32% Power Demand, -22% Harvest)',
  },
};

export function getSeasonalModifiers(season: Season): SeasonModifiers {
  return { ...(SEASONAL_MODIFIERS[season] ?? SEASONAL_MODIFIERS.Spring) };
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
