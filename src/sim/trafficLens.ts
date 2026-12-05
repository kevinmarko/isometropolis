/**
 * Traffic lens: view the traffic heatmap for one trip purpose (just the commuters, just the shoppers, ...) instead of
 * all traffic. Pure: the overlay builders and the tests share this one maths.
 *
 * A lens tile's load is that purpose's peak-hour vehicles over the road's capacity, on the same 0..100 scale as
 * `trafficLoad` (CONGESTED_TRAFFIC_LOAD = 1.0 v/c), so red still means "this alone fills the road". With `atPeak` the
 * purpose is shown at its own busiest hour instead of the current one, which answers "where do commuters pile up?"
 * at midday too.
 */
import { CONGESTED_TRAFFIC_LOAD } from './constants.ts';
import { roadSpec } from './roadSpec.ts';
import { TRIP_PURPOSES, purposeIntensity } from './tripPurposes.ts';
import { getRushHourWindow } from './transitEconomics.ts';
import type { RushHourPhase, Tile, TripPurpose } from '../types.ts';

export type LensPurpose = TripPurpose | 'all';

export interface TrafficLens {
  purpose: LensPurpose;
  /** Show the purpose at its own busiest hour rather than the current phase. */
  atPeak: boolean;
}

export const ALL_TRAFFIC: TrafficLens = { purpose: 'all', atPeak: false };

export function isAllTraffic(l: TrafficLens | null | undefined): boolean {
  return !l || l.purpose === 'all';
}

/** What the overlay builder reads each rebuild: the lens, the per-purpose volumes and the phase they describe. */
export interface LensData {
  lens: TrafficLens;
  volumes: ReadonlyArray<Float32Array> | undefined;
  phase: RushHourPhase;
}

export function lensKey(d: LensData | null | undefined): string {
  if (!d || isAllTraffic(d.lens)) return 'all';
  return `${d.lens.purpose}|${d.lens.atPeak ? 'peak' : d.phase}`;
}

/** A lens resolved once per overlay build (purpose index, volume array, peak divisor) so per-tile reads are cheap. */
export interface PreparedLens {
  /** This purpose's per-tile peak volumes, or undefined before the solver has run (the lens then paints 0). */
  vol: Float32Array | undefined;
  atPeak: boolean;
  /** The purpose's intensity this phase (only used with atPeak). */
  inten: number;
}

/** Resolve a lens for a whole build; null means "all traffic" (use each tile's own trafficLoad). */
export function prepareLens(d: LensData | null | undefined): PreparedLens | null {
  if (!d || isAllTraffic(d.lens)) return null;
  const purpose = d.lens.purpose as TripPurpose;
  const pi = TRIP_PURPOSES.indexOf(purpose);
  return {
    vol: d.volumes?.[pi],
    atPeak: d.lens.atPeak,
    inten: d.lens.atPeak ? purposeIntensity(purpose, d.phase) : 1,
  };
}

/** Fast lens load for a tile given its road capacity (or the tile, to look the capacity up). Same maths as lensLoadAt. */
export function lensLoadFast(p: PreparedLens, capacityOrTile: number | Tile, idx: number): number {
  const vol = p.vol;
  if (!vol) return 0;
  let v = vol[idx];
  if (p.atPeak) v = p.inten > 0.05 ? v / p.inten : 0;
  const capacity = typeof capacityOrTile === 'number' ? capacityOrTile : roadSpec(capacityOrTile).capacity;
  const cap = Math.max(1, capacity);
  return Math.max(0, Math.min(100, Math.round((v / cap) * CONGESTED_TRAFFIC_LOAD)));
}

/**
 * The 0..100 load a lens paints on a road tile, or undefined for "all traffic" (use the tile's own trafficLoad).
 * Without volumes (no solver run yet) a purpose lens paints nothing (0). Builders that read many tiles should use
 * `prepareLens` + `lensLoadFast` instead.
 */
export function lensLoadAt(d: LensData | null | undefined, t: Tile, idx: number): number | undefined {
  const p = prepareLens(d);
  return p ? lensLoadFast(p, t, idx) : undefined;
}

export function phaseOfDayTime(dayTime: number): RushHourPhase {
  return getRushHourWindow(dayTime).id;
}
