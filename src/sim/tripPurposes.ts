/**
 * Trip purposes: why people travel, how far they go for it, and when in the day they do it.
 *
 * Before this module every simulated trip was a home-to-job commute. Now a household's day is a mix:
 *
 *   work      the commute. Mid-range reach (the classic gravity model), peaks at both rush hours.
 *   errand    shopping, school runs, services. Very short reach (the nearest shops win), busiest at midday.
 *   leisure   going out: bars, clubs, casinos, parks. Medium reach, builds through the evening and peaks at night.
 *   longhaul  the odd far trip across the city (a day out, family, a big shop). Almost flat in distance, a small
 *             share of trips that stays on the road all day and loads the arterials and highways.
 *
 * `rate` is trips per commuter relative to one work trip. `phase` is how much of that purpose is on the road in each
 * rush-hour phase (1 = its busiest). Road volume = trips x rate x phase, so the traffic map changes character through
 * the day: commuters at rush, shoppers at midday, a leisure crowd at night.
 *
 * Pure data and maths: shared by the solver, the diagnosis and the UI, with no sim state.
 */
import type { RushHourPhase, TripPurpose } from '../types.ts';

export type { TripPurpose };

export const TRIP_PURPOSES: readonly TripPurpose[] = ['work', 'errand', 'leisure', 'longhaul', 'tourism'];
export const PURPOSE_COUNT = TRIP_PURPOSES.length;

export const RUSH_PHASES: readonly RushHourPhase[] = ['morning_rush', 'midday_freight', 'evening_rush', 'quiet_night'];

/** Which kind of building a purpose heads for. */
export type TripAttractor = 'jobs' | 'shops' | 'fun';

export interface TripPurposeDef {
  id: TripPurpose;
  label: string;
  /** What the trip is called to a player ("going out"). */
  plain: string;
  icon: string;
  /** Overlay / chart colour. */
  color: string;
  attractor: TripAttractor;
  /** Destination weight is attraction x exp(-distance / decayTiles). */
  decayTiles: number;
  /** Trips per commuter, relative to one work trip. */
  rate: number;
  /** Most destination zones one origin zone spreads this purpose over. */
  maxDests: number;
  /** Intensity on the road in each phase, relative to this purpose's own busiest phase (0..1). */
  phase: Record<RushHourPhase, number>;
}

export const TRIP_PURPOSE_DEFS: Record<TripPurpose, TripPurposeDef> = {
  work: {
    id: 'work',
    label: 'Commute',
    plain: 'people going to work',
    icon: '💼',
    color: '#f59e0b',
    attractor: 'jobs',
    decayTiles: 18,
    rate: 1,
    maxDests: 6,
    phase: { morning_rush: 1, midday_freight: 0.3, evening_rush: 0.95, quiet_night: 0.06 },
  },
  errand: {
    id: 'errand',
    label: 'Errands',
    plain: 'short trips to shops and services',
    icon: '🛍️',
    color: '#38bdf8',
    attractor: 'shops',
    decayTiles: 5,
    rate: 0.45,
    maxDests: 3,
    phase: { morning_rush: 0.2, midday_freight: 1, evening_rush: 0.7, quiet_night: 0.05 },
  },
  leisure: {
    id: 'leisure',
    label: 'Going out',
    plain: 'people heading out for the evening',
    icon: '🌃',
    color: '#c084fc',
    attractor: 'fun',
    decayTiles: 14,
    rate: 0.3,
    maxDests: 4,
    phase: { morning_rush: 0, midday_freight: 0.2, evening_rush: 0.55, quiet_night: 1 },
  },
  longhaul: {
    id: 'longhaul',
    label: 'Long trips',
    plain: 'far trips across the city',
    icon: '🧭',
    color: '#34d399',
    attractor: 'jobs',
    decayTiles: 70,
    rate: 0.1,
    maxDests: 2,
    phase: { morning_rush: 0.5, midday_freight: 1, evening_rush: 0.6, quiet_night: 0.25 },
  },
  tourism: {
    id: 'tourism',
    label: 'Tourism',
    plain: 'Sightseeing',
    icon: '🧳',
    color: '#ec4899',
    attractor: 'fun',
    decayTiles: 24,
    rate: 0.14,
    maxDests: 6,
    phase: { morning_rush: 0.7, midday_freight: 1.25, evening_rush: 1.15, quiet_night: 0.65 },
  },
};

export function purposeIndex(p: TripPurpose): number {
  return TRIP_PURPOSES.indexOf(p);
}

/** Intensity of a purpose in a phase (0..1). */
export function purposeIntensity(p: TripPurpose, phase: RushHourPhase): number {
  return TRIP_PURPOSE_DEFS[p].phase[phase];
}

/** Daily trips of a purpose for a population of `commuters` (one work trip each). */
export function dailyTripsFor(p: TripPurpose, commuters: number): number {
  return commuters * TRIP_PURPOSE_DEFS[p].rate;
}

/** Trips of every purpose that are on the road in a phase, for `commuters` residents. */
export function phaseTripVolume(commuters: number, phase: RushHourPhase): Record<TripPurpose, number> {
  const out = { work: 0, errand: 0, leisure: 0, longhaul: 0, tourism: 0 } as Record<TripPurpose, number>;
  for (const p of TRIP_PURPOSES) out[p] = dailyTripsFor(p, commuters) * purposeIntensity(p, phase);
  return out;
}

/** The purpose a phase is most about (by trips on the road), for headlines like "midday is shopping traffic". */
export function dominantPurpose(volume: Readonly<Record<TripPurpose, number>>): TripPurpose {
  let best: TripPurpose = 'work';
  let bestV = -1;
  for (const p of TRIP_PURPOSES) {
    if (volume[p] > bestV) {
      bestV = volume[p];
      best = p;
    }
  }
  return best;
}

export const PHASE_LABELS: Record<RushHourPhase, string> = {
  morning_rush: 'Morning rush',
  midday_freight: 'Midday',
  evening_rush: 'Evening rush',
  quiet_night: 'Night',
};

/** A trip this many tiles (straight line) or more counts as long distance; under SHORT_TRIP_TILES as short. */
export const LONG_TRIP_TILES = 20;
export const SHORT_TRIP_TILES = 8;
