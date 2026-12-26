import { eraWeight } from '../constants.ts';
import type { Civilization } from '../../types.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Age II spans what used to be two ages. A Kingdoms civ past this population builds like the old later one
 * (apartments, factories, emporia); before it, townhouses, warehouses and markets.
 */
export const LATE_KINGDOMS_POP = 22;

/** True from Age III, or in Age II once the city has grown past LATE_KINGDOMS_POP. */
export function isLateKingdoms(civ: Pick<Civilization, 'era' | 'population'>): boolean {
  return civ.era >= 3 || (civ.era === 2 && civ.population >= LATE_KINGDOMS_POP);
}

/**
 * Health lost to plagued tiles: 8 per tile in a town of up to 40 homes (unchanged), scaled down by city size
 * beyond that so a metropolis is hit by the share of its city that is sick, not the raw tile count. Capped at
 * 40. (Unscaled, 24 plagued tiles in the ~600-building showcase cost -192 health and crashed it below 25.)
 */
export function plagueHealthPenalty(plaguedTiles: number, totalHousing: number): number {
  if (plaguedTiles <= 0) return 0;
  const sizeScale = Math.min(1, 40 / Math.max(40, totalHousing));
  return Math.min(40, Math.round(plaguedTiles * 8 * sizeScale));
}

/**
 * Mean market score (0..100) of a city's homes below which people start to leave. A healthy city's homes average
 * 40..60 (residential desirability starts at 35 and is lifted by land value, jobs and services), so 30 only trips for a
 * city whose homes are polluted, unsafe, far from jobs and short of services together.
 */
export const EMIGRATION_HOME_SCORE_FLOOR = 30;
/**
 * Share of the city's residents that leave per tick when the homes score 0 (0.2% a tick, about 17% a pace year at the
 * very worst, and half that at a mean score of 15). It is a drift, not a stampede: newcomers are not turned away, so a city
 * that is growing fast keeps growing and only one whose growth has stalled (housing full, jobs short) actually shrinks.
 */
export const EMIGRATION_MAX_RATE = 0.002;

/**
 * 0 when the homes' mean score is at or above the floor, rising linearly to 1 at a score of 0. Only the market score
 * of the homes drives it, so it works with every crisis switched off.
 */
export function emigrationPoorness(avgHomeScore: number | undefined): number {
  if (avgHomeScore === undefined || !Number.isFinite(avgHomeScore)) return 0;
  return clamp((EMIGRATION_HOME_SCORE_FLOOR - avgHomeScore) / EMIGRATION_HOME_SCORE_FLOOR, 0, 1);
}

/**
 * Population change per tick. `avgHomeScore` (the mean desirability of the civ's finished homes, from the zone pass)
 * adds a slow drift away from a city whose homes have become undesirable: up to EMIGRATION_MAX_RATE of the residents
 * leave each tick, in proportion to how far the score sits below EMIGRATION_HOME_SCORE_FLOOR. Omitted or at or above the
 * floor, the result is exactly the old growth rule.
 */
export function computeProjectedPopDelta(
  civ: Civilization,
  desirabilityScore: number,
  openJobs: number,
  plaguedTiles = 0,
  overrideVacancy?: number,
  growthMult = 1.0,
  avgHomeScore?: number
): number {
  const base = projectedGrowth(civ, desirabilityScore, openJobs, plaguedTiles, overrideVacancy, growthMult);
  const poor = emigrationPoorness(avgHomeScore);
  if (poor <= 0) return base;
  const residents = Number.isFinite(civ.residents) ? civ.residents : civ.population;
  return Number((base - residents * EMIGRATION_MAX_RATE * poor).toFixed(1));
}

function projectedGrowth(
  civ: Civilization,
  desirabilityScore: number,
  openJobs: number,
  plaguedTiles: number,
  overrideVacancy: number | undefined,
  growthMult: number
): number {
  const prevResidents = Number.isFinite(civ.residents) ? civ.residents : civ.population;
  const vacancy = overrideVacancy !== undefined ? overrideVacancy : civ.housingCap - prevResidents;

  const plagueCrisisThreshold = Math.max(4, Math.round(prevResidents * 0.015));
  if (civ.food < 5 || civ.health < 25 || plaguedTiles > plagueCrisisThreshold) {
    return -Number(Math.min(Math.max(0, prevResidents - 1), 1.4 + plaguedTiles * 0.35).toFixed(1));
  }
  if (vacancy < -8) {
    return -Number(Math.min(-vacancy, 0.6).toFixed(1));
  }
  if (vacancy <= 0 || civ.food < 10 || civ.health < 30) {
    return 0;
  }

  const desireMult = clamp((desirabilityScore - 22) / 38, 0.35, 2.1);
  const fillRate = desirabilityScore >= 78 ? 0.28 : desirabilityScore >= 58 ? 0.2 : 0.12;
  const jobMagnet = openJobs > 0 ? Math.min(10, openJobs * 0.15) : openJobs < -15 ? -1.0 : 0;
  const clinicMult = civ.ordinances?.free_clinics ? 1.12 : 1.0;
  const safeGrowthMult = Math.max(0.2, Number.isFinite(growthMult) ? growthMult : 1.0);
  const rawDelta = Math.max(
    0.8,
    (2.2 + vacancy * fillRate + jobMagnet + (eraWeight(civ.era) - 1) * 0.65) *
      desireMult *
      clinicMult *
      safeGrowthMult
  );
  return Number(Math.min(vacancy, rawDelta).toFixed(1));
}
