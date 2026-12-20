/**
 * Where a mine may stand. One rule, read by the player's Mill / Mine decree (engine.ts) and by every place the
 * computer civs choose a mine or a lumber camp (civAi.ts), so the AI never picks a site the player could not.
 *
 * A Stone & Ore Mine needs a real stone or gold-ore deposit under it. A bare hill or scorched rock no longer counts.
 * A coal seam is kept for the Coal Mine: neither the Mill / Mine decree nor the AI may build over one.
 * Mines that already stand are never re-checked against this.
 */
import type { Tile } from '../types.ts';

/** True when the tile holds a stone or gold-ore deposit, the only ground a Stone & Ore Mine may be built on. */
export function hasStoneDeposit(t: Tile): boolean {
  return t.resourceNode === 'stone' || t.resourceNode === 'gold_ore';
}

/** True when the tile holds a coal seam. Looks only at the deposit, never at the terrain: seams can sit on bare grass. */
export function isCoalSeam(t: Tile): boolean {
  return t.resourceNode === 'coal';
}

/** What a player is told about where a Stone & Ore Mine goes. */
export const MINE_NEEDS_DEPOSIT_MESSAGE =
  'A Stone & Ore Mine needs a stone or gold-ore deposit under it: open the Resources overlay to find one.';

/** Why the Mill / Mine decree will not build on a coal seam. */
export const COAL_SEAM_PROTECTED_MESSAGE = 'That is a coal seam: use the Coal Mine decree to dig it.';
