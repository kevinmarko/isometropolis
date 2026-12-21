/**
 * [feat-resource-deposits-fish-game] Fish shoals: the shared numbers and the pure helpers.
 *
 * A shoal is a `'fish'` deposit on a shallow-water tile at sea level. `resourceAmount` is the shoal's stock (0 to
 * `FISH_TILE_FULL`); a shoal fished down to nothing keeps its node and refills, so the node never clears at zero. It
 * is only ever cleared when its water stops being shallow water (raised, filled, converted).
 *
 * Nothing in the game needs fish: boats that find a shoal earn extra food on top of what they always paid.
 */
import type { Tile } from '../types.ts';

/** Stock of a full shoal tile. */
export const FISH_TILE_FULL = 60;
/** A catch smaller than this is not worth the trip: the shoal is left to refill. */
export const FISH_MIN_CATCH = 3;
/** How far (tiles, from the water beside a finished dock) a boat looks for a shoal. */
export const FISH_REACH = 16;
/** One stock refills on every shoal tile this many ticks. */
export const FISH_REGROW_TICKS = 6;

/**
 * True when the tile is a live shoal: a `fish` node on shallow water at elevation 0. A `fish` node anywhere else (land,
 * deep water, raised ground) is a stray, and is inert: nothing reads it and a load drops it.
 */
export function isFishShoal(t: Tile): boolean {
  return t.resourceNode === 'fish' && t.terrain === 'water' && t.elevation === 0;
}

/** The shoal's stock held to `0..FISH_TILE_FULL` (an unreadable stock counts as empty, so a shoal refills from 0). */
export function fishStock(t: Tile): number {
  const n = t.resourceAmount;
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(FISH_TILE_FULL, n));
}

/** Take a fish node off a tile whose water is no longer shallow water (raised, filled, converted). Other deposits stay. */
export function clearFishNode(t: Tile): void {
  if (t.resourceNode === 'fish') {
    t.resourceNode = 'none';
    t.resourceAmount = 0;
  }
}
