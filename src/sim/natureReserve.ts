/**
 * Modular Nature Reserves (stub: Phase 0 contract, bodies land with the nature-reserve agent).
 *
 * A reserve grows around a natural setpiece (waterfall, reef, canyon): a `reserve_lodge` anchors it and
 * `nature_boardwalk`, `wildlife_enclosure` and `coastal_aquarium` pieces snap on, like the modular seaport
 * (`sim/seaport.ts`). The summary on `civ.natureReserve` is derived every city-systems pass and never saved.
 */
import type { Civilization, StructureType, Tile, WorldContext } from '../types.ts';

/** The pieces a Nature Reserve is built from. */
export const RESERVE_PIECES = ['reserve_lodge', 'nature_boardwalk', 'wildlife_enclosure', 'coastal_aquarium'] as const;
export type ReservePieceType = (typeof RESERVE_PIECES)[number];

/**
 * Why a reserve-related piece cannot go at `(x, y)` (footprint `w` x `h`, origin first), in plain words for the
 * player, or null when the site is fine. Called from the engine's placement path for every structure type, so return
 * null at once for types this module does not govern. Write the reason WITHOUT a trailing period: the apply message
 * appends " (x, y)." itself.
 */
export function reservePlacementVeto(
  _st: StructureType,
  _x: number,
  _y: number,
  _tiles: Tile[][],
  _w = 1,
  _h = 1
): string | null {
  return null;
}

/** Rebuilds `civ.natureReserve` (derived, not saved). Stub: all zeros. */
export function refreshCivNatureReserve(_ctx: WorldContext, civ: Civilization): void {
  civ.natureReserve = { complexes: 0, bestTier: 0, arrivalWeight: 0, wellbeing: 0 };
}

/**
 * Should a `botanical_dome` / `observation_tower` at `(x, y)` be allowed on gently uneven ground? When this returns
 * true the engine lets the footprint differ by one elevation step (never water, roads or buildings) and keeps the
 * trees and resource nodes on it instead of clearing them. Stub: false (no behaviour change).
 */
export function reserveRelaxesTerrain(_st: StructureType, _x: number, _y: number, _tiles: Tile[][]): boolean {
  return false;
}
