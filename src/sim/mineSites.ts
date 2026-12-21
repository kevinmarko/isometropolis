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

/** True when the tile holds an oil field. Looks only at the deposit: fields sit on lowland, where cities grow. */
export function isOilField(t: Tile): boolean {
  return t.resourceNode === 'oil';
}

/** True for a deposit kept for its own decree (coal seam or oil field): nothing else may build over it. */
export function isReservedDeposit(t: Pick<Tile, 'resourceNode'>): boolean {
  return t.resourceNode === 'coal' || t.resourceNode === 'oil';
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

/**
 * True for a finished Oil Refinery. A half-built one, or ruins, gives no premium: the census counts only these, so the
 * price goes up the tick one is finished and drops back the tick the last one is gone. [feat-resource-deposits-oil]
 */
export function isWorkingRefinery(t: Pick<Tile, 'structure' | 'buildProgress'>): boolean {
  return t.structure === 'refinery' && t.buildProgress >= 100;
}

/** Why the Mill / Mine and Coal Mine decrees will not build on an oil field. */
export const OIL_FIELD_PROTECTED_MESSAGE = 'That is an oil field: use the Oil Derrick decree to pump it.';

/** Why the Refinery decree will not build on an oil field (the field would be erased). */
export const REFINERY_ON_OIL_FIELD_MESSAGE =
  'That is an oil field: build the Refinery beside it and put an Oil Derrick on the field.';

/** Why the Refinery decree will not build on a coal seam (the seam would be erased). */
export const REFINERY_ON_COAL_SEAM_MESSAGE =
  'That is a coal seam: build the Refinery beside it and put a Coal Mine on the seam.';

/** Why the Hunting Lodge decree will not build on an oil field (the field would be erased). */
export const HUNTING_LODGE_ON_OIL_FIELD_MESSAGE =
  'That is an oil field: build the Hunting Lodge on open ground beside it and keep the field for an Oil Derrick.';

/** Why the Hunting Lodge decree will not build on a coal seam (the seam would be erased). */
export const HUNTING_LODGE_ON_COAL_SEAM_MESSAGE =
  'That is a coal seam: build the Hunting Lodge on open ground beside it and keep the seam for a Coal Mine.';

/** What a player is told when the Oil Derrick decree is aimed at ground with no oil field. */
export const OIL_DERRICK_NEEDS_FIELD_MESSAGE = 'An Oil Derrick needs an oil field: open the Ore and wood map layer to find one.';

/**
 * Whether the Oil Derrick button shows for this civ. A city from before oil existed (no oil stock at all) has no fields
 * to pump and no oil to sell, so its toolbar stays as it was.
 */
export function isOilToolVisible(civ: Pick<Civilization, 'oil'>): boolean {
  return civ.oil !== undefined;
}
