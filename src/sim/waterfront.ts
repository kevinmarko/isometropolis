/**
 * Beaches, boardwalk piers and yacht marinas (stub: Phase 0 contract, bodies land with the waterfront agent).
 *
 * Pieces: `shore_boardwalk`, `arcade_pier`, `marina_berth`, `yacht_club`, plus the Paint Beach tool. The summary on
 * `civ.waterfront` is derived every city-systems pass and never saved.
 */
import type { Civilization, Coord, StructureType, Tile, WorldContext } from '../types.ts';

/** The pieces the waterfront is built from. */
export const WATERFRONT_PIECES = ['shore_boardwalk', 'arcade_pier', 'marina_berth', 'yacht_club'] as const;
export type WaterfrontPieceType = (typeof WATERFRONT_PIECES)[number];

/**
 * Why a waterfront piece cannot go at `(x, y)` (footprint `w` x `h`, origin first), in plain words for the player,
 * or null when the site is fine (for example, a pier that would cut the only channel to a seaport is refused).
 * Called from the engine's placement path for every structure type, so return null at once for other types. Write
 * the reason WITHOUT a trailing period: the apply message appends " (x, y)." itself.
 *
 * `arcade_pier` and `marina_berth` may stand partly over shallow water (the engine allows it); `yacht_club` and the
 * boardwalks stay on land.
 */
export function waterfrontPlacementVeto(
  _st: StructureType,
  _x: number,
  _y: number,
  _tiles: Tile[][],
  _w = 1,
  _h = 1
): string | null {
  return null;
}

/** Rebuilds `civ.waterfront` (derived, not saved). Stub: all zeros. */
export function refreshCivWaterfront(_ctx: WorldContext, civ: Civilization): void {
  civ.waterfront = { leisureScore: 0, arcadeIncome: 0, berths: 0, wellbeing: 0 };
}

/** Tiles of `civId`'s finished marina berths that a leisure boat may moor at. Stub: none. */
export function listBerthTiles(_tiles: Tile[][], _civId: number): Coord[] {
  return [];
}

export interface PaintBeachResult {
  /** Tiles that changed (the engine marks them dirty and charges gold per tile). */
  touched: Coord[];
  /** Tiles inside the brush left alone because something is built there or they are deep water. */
  skipped: number;
}

/**
 * One Paint Beach stroke centre. Never touches roads, buildings, wonders or deep water. Implementation hint:
 * `applySculptBrush({ tiles }, 'beach', [centre], { radius, strength, protect, maxChanged })` in
 * `sim/terraformBrushes.ts` does the shaping; `protect` adds wonders / deep water, `maxChanged` is the gold budget.
 * `maxTiles` is how many tiles the player can still pay for. Stub: paints nothing.
 */
export function paintBeach(
  _tiles: Tile[][],
  _centre: Coord,
  _radius: number,
  _strength: number,
  _maxTiles = Number.POSITIVE_INFINITY
): PaintBeachResult {
  return { touched: [], skipped: 0 };
}
