/**
 * One source of truth for how fast a road tile drives and how much traffic it carries.
 *
 * The traffic solver (free-flow speed and capacity per link), the city-systems traffic-load pass and the bottleneck
 * report all read this, so a road that looks jammed on the overlay is the one the solver routes around. Speeds are
 * relative (a level-1 street = 1.0); capacity is in the solver's vehicle units per tile.
 */
import { getEffectiveRoadStyle } from './constants.ts';
import type { RoadStyle, Tile } from '../types.ts';

export interface RoadSpec {
  /** Free-flow speed, relative to a level-1 street (1.0). */
  speed: number;
  /** Capacity in solver vehicle units per tile (both directions together). */
  capacity: number;
  /** Lanes in each direction (one-ways: all lanes, one direction). */
  lanesPerDir: number;
  /** True for any piece of the motorway network (surface expressway, deck, ramp, interchange). */
  motorway: boolean;
}

/** Base speed / capacity / lanes per style at level 1. */
const STYLE_SPEC: Record<RoadStyle, { speed: number; capacity: number; lanesPerDir: number }> = {
  dirt: { speed: 0.72, capacity: 16, lanesPerDir: 1 },
  cobble: { speed: 1.0, capacity: 28, lanesPerDir: 1 },
  street: { speed: 1.0, capacity: 28, lanesPerDir: 1 },
  tree_avenue: { speed: 1.2, capacity: 38, lanesPerDir: 1 },
  bike_green: { speed: 1.2, capacity: 38, lanesPerDir: 1 },
  bus_tram: { speed: 1.2, capacity: 38, lanesPerDir: 1 },
  bus_lane: { speed: 1.1, capacity: 28, lanesPerDir: 1 },
  one_way: { speed: 1.32, capacity: 44, lanesPerDir: 2 },
  avenue_4lane: { speed: 1.45, capacity: 55, lanesPerDir: 2 },
  highway: { speed: 2.2, capacity: 75, lanesPerDir: 3 },
  highway_elevated: { speed: 2.2, capacity: 75, lanesPerDir: 3 },
};

/** Capacity of a level-1 street: the unit the load pass normalizes by. */
export const STREET_CAPACITY = 28;
/** trafficLoad normalizer for a level-1 street (the value the old street capacityCap used). */
export const STREET_LOAD_CAP = 1.15;

/** Capacity gained per widening level above 1 (every style). */
const LEVEL_CAPACITY_STEP = 0.25;

export function roadSpec(
  t: Pick<Tile, 'structure' | 'roadStyle' | 'level' | 'roadCondition'> & {
    elevatedDeck?: Tile['elevatedDeck'];
    noStreetParking?: boolean;
  }
): RoadSpec {
  const deckHwy = t.elevatedDeck?.kind === 'highway';
  const ramp = t.structure === 'highway_ramp' || t.structure === 'highway_interchange';
  const style: RoadStyle = deckHwy ? 'highway' : getEffectiveRoadStyle(t);
  const base = STYLE_SPEC[style] ?? STYLE_SPEC.street;
  let speed = base.speed;
  let capacity = base.capacity;
  const lv = Math.max(1, Math.min(4, Math.round(t.level || 1)));
  capacity *= 1 + (lv - 1) * LEVEL_CAPACITY_STEP;
  if (lv >= 4) speed *= 1.12;
  if (t.structure === 'roundabout') {
    speed *= 1.15;
    capacity *= 1.25;
  }
  const motorway = deckHwy || ramp || style === 'highway' || style === 'highway_elevated';
  if (t.noStreetParking && !motorway && (t.structure === 'road' || t.structure === 'bridge')) {
    // Reclaiming the curbside parking lane boosts flow & capacity without changing roadStyle
    capacity *= 1.18;
    speed *= 1.08;
  }
  if ((t.roadCondition ?? 100) < 60) speed *= 0.65; // potholes
  return {
    speed,
    capacity,
    lanesPerDir: base.lanesPerDir,
    motorway,
  };
}

/** Styles whose buses and trams run in their own lane and so ignore the general-traffic congestion on the tile. */
const TRANSIT_PRIORITY_STYLES: ReadonlySet<RoadStyle> = new Set<RoadStyle>(['bus_lane', 'bus_tram']);

/**
 * True when transit (bus / tram) on this tile ignores congestion: the solver keeps its free-flow speed instead of
 * the volume-delay penalty cars pay.
 */
export function isTransitPriority(
  t: Pick<Tile, 'structure' | 'roadStyle'> & { elevatedDeck?: Tile['elevatedDeck']; hasBusLane?: boolean }
): boolean {
  if (t.elevatedDeck?.kind === 'highway') return false;
  if (t.structure !== 'road' && t.structure !== 'bridge') return false;
  return Boolean(t.hasBusLane) || TRANSIT_PRIORITY_STYLES.has(getEffectiveRoadStyle(t));
}
