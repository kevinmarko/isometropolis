/**
 * Where a mine may stand. One rule, read by the player's Mill / Mine decree (engine.ts) and by every place the
 * computer civs choose a mine or a lumber camp (civAi.ts), so the AI never picks a site the player could not.
 *
 * A Stone & Ore Mine needs a real stone or gold-ore deposit under it. A bare hill or scorched rock no longer counts.
 * A coal seam is kept for the Coal Mine: neither the Mill / Mine decree nor the AI may build over one, and the Coal
 * Mine decree builds on nothing else.
 * Mines that already stand are never re-checked against this.
 */
import type { Civilization, Tile } from '../types.ts';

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
  'A Stone & Ore Mine needs a stone or gold-ore deposit under it: open the Ore and wood map layer to find one.';

/** Why the Mill / Mine decree will not build on a coal seam. */
export const COAL_SEAM_PROTECTED_MESSAGE = 'That is a coal seam: use the Coal Mine decree to dig it.';

/** What a player is told when the Coal Mine decree is aimed at ground with no coal seam. */
export const COAL_MINE_NEEDS_SEAM_MESSAGE = 'A Coal Mine needs a coal seam: open the Ore and wood map layer to find one.';

/**
 * Whether the Coal Mine button shows for this civ. A city from before coal existed (no coal stock at all) has no seams
 * to dig and no coal to sell, so its toolbar stays as it was.
 */
export function isCoalMineToolVisible(civ: Pick<Civilization, 'coal'>): boolean {
  return civ.coal !== undefined;
}
