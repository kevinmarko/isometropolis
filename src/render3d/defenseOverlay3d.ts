// [feat-terrain-combat] Task 2.5 (Agent E): the "Defense" data overlay. Stub: colour rule only until implemented.
import type { Tile } from '../types.ts';

/** RGBA 0..1 for a tile on the Defense overlay, or null for no tint. `playerCivId` is the viewer's civ. */
export function defenseOverlayColor(_tile: Tile, _choke: number, _playerCivId: number | null): [number, number, number, number] | null {
  return null;
}
