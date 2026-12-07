/**
 * Which streets a computer-run civ may widen under traffic. A road keeps its type; widening only raises its level.
 * Only through-routes are widened, and only up to a share of the civ's network, so a busy city gets a few main roads
 * instead of every street growing.
 */
import type { RoadStyle, Tile } from '../types.ts';

export const AI_WIDE_ROAD_SHARE = 0.15;
/** A small town may still have one short main road. */
export const AI_WIDE_ROAD_MIN = 8;

const WIDE_STYLES: ReadonlySet<RoadStyle> = new Set<RoadStyle>(['tree_avenue', 'bus_tram', 'bus_lane', 'avenue_4lane', 'highway', 'highway_elevated']);

export function isWideRoad(t: Tile): boolean {
  return (t.level ?? 1) >= 2 || (t.roadStyle !== undefined && WIDE_STYLES.has(t.roadStyle));
}

/** Road carries on in both directions along one axis (not a dead end or a corner). */
export function isThroughRoad(tiles: Tile[][], x: number, y: number): boolean {
  const road = (dx: number, dy: number): boolean => {
    const s = tiles[y + dy]?.[x + dx]?.structure;
    return s === 'road' || s === 'bridge';
  };
  return (road(1, 0) && road(-1, 0)) || (road(0, 1) && road(0, -1));
}

/** How many more streets each civ may turn into wide roads, from a list holding all its road tiles. */
export function wideRoadRoom(candidates: readonly Tile[]): Map<number, number> {
  const total = new Map<number, number>();
  const wide = new Map<number, number>();
  for (const t of candidates) {
    if (t.structure !== 'road' || t.ownerCivId === null) continue;
    total.set(t.ownerCivId, (total.get(t.ownerCivId) ?? 0) + 1);
    if (isWideRoad(t)) wide.set(t.ownerCivId, (wide.get(t.ownerCivId) ?? 0) + 1);
  }
  const room = new Map<number, number>();
  for (const [civId, n] of total) {
    room.set(civId, Math.max(AI_WIDE_ROAD_MIN, Math.floor(n * AI_WIDE_ROAD_SHARE)) - (wide.get(civId) ?? 0));
  }
  return room;
}
