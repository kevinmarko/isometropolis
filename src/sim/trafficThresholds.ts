/**
 * Shared traffic congestion thresholds (trafficLoad is 0..100).
 * Single source for the stats counter, both overlays, the AI highway builder and the smart tool.
 * The base level lives in constants.ts (the city-systems congested-roads count reads it there); this module
 * re-exports it and derives the other bands from it.
 */
import { CONGESTED_TRAFFIC_LOAD } from './constants.ts';

export { CONGESTED_TRAFFIC_LOAD };
/** "Busy" (amber) level: 0.6x of congested (= 42). */
export const BUSY_TRAFFIC_LOAD = Math.round(CONGESTED_TRAFFIC_LOAD * 0.6);
/** Severe gridlock level (smart tool suggests a subway). */
export const SEVERE_TRAFFIC_LOAD = Math.round(CONGESTED_TRAFFIC_LOAD * 1.2);
/** The AI highway builder deliberately triggers a little earlier than "congested" (fraction of it). */
export const AI_BYPASS_CONGESTION_FRACTION = 0.8;
export const AI_BYPASS_CONGESTED_LOAD = Math.round(CONGESTED_TRAFFIC_LOAD * AI_BYPASS_CONGESTION_FRACTION);

export type TrafficBand = 'free' | 'busy' | 'congested';
export function trafficBand(load: number): TrafficBand {
  return load >= CONGESTED_TRAFFIC_LOAD ? 'congested' : load >= BUSY_TRAFFIC_LOAD ? 'busy' : 'free';
}

/** Structures that carry traffic and should be coloured by load in the overlay. */
export const TRAFFIC_ROAD_STRUCTURES: ReadonlySet<string> = new Set([
  'road',
  'bridge',
  'gate',
  'drawbridge',
  'roundabout',
  'toll_booth',
  'highway_ramp',
  'highway_interchange',
]);

/** Average commute label: "n/a" when there are no trips (the solver defaults to 6). */
export function formatAvgCommute(stats: { totalDailyTrips: number; avgCommuteMin: number }): string {
  return stats.totalDailyTrips > 0 ? `${stats.avgCommuteMin}m` : 'n/a';
}

/** Flows sorted by trips (desc), top n. */
export function topFlowsByTrips<T extends { trips: number }>(flows: readonly T[], n = 4): T[] {
  return [...flows].sort((a, b) => b.trips - a.trips).slice(0, n);
}

export function worstBottleneck<T extends { delaySec: number; vcRatio: number }>(
  list: readonly T[] | undefined
): T | undefined {
  if (!list || list.length === 0) return undefined;
  return list.reduce((w, b) => (b.delaySec > w.delaySec || (b.delaySec === w.delaySec && b.vcRatio > w.vcRatio) ? b : w));
}

/**
 * Real stop count for a transit line: distinct anchors (from, to, intermediate stops).
 * Ferries are path-based: only anchors that actually sit on the routed water path count.
 */
export function countLineStops(l: {
  mode: string;
  from: { x: number; y: number };
  to: { x: number; y: number };
  stops?: ReadonlyArray<{ x: number; y: number }>;
  path?: ReadonlyArray<{ x: number; y: number }>;
}): number {
  const anchors = [l.from, l.to, ...(l.stops ?? [])];
  const seen = new Set<string>();
  const onPath = l.mode === 'ferry' && l.path && l.path.length > 0 ? new Set(l.path.map((p) => `${p.x},${p.y}`)) : null;
  for (const a of anchors) {
    const k = `${a.x},${a.y}`;
    if (onPath && !onPath.has(k)) continue;
    seen.add(k);
  }
  return Math.max(seen.size, 2);
}
