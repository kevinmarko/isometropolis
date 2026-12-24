/**
 * A lot's saved architecture roll (Living Inspector > Reroll / Pick). The sim owns the saved value; the renderer turns it
 * into dice in render3d/buildings/designSeed.ts. Seed 0 / unset is the original design for the lot's position.
 *
 * The seed is bound to the structure it was set for (`designSeedSt`): rebuild something else on the lot and it no
 * longer applies, so no demolish path has to remember to clear it.
 */
import type { Tile } from '../types.ts';

/** Highest seed the Reroll button cycles to before wrapping back to the original design (0). */
export const MAX_DESIGN_SEED = 255;

type SeedTile = Pick<Tile, 'structure' | 'designSeed' | 'designSeedSt'> & Pick<Partial<Tile>, 'previewSeed'>;

/** The seed the player paid for: 0 unless one was set for the structure standing on the tile. */
export function savedDesignSeed(t: SeedTile | null | undefined): number {
  if (!t) return 0;
  const s = t.designSeed ?? 0;
  return s > 0 && t.designSeedSt === t.structure ? s : 0;
}

/** The seed that is drawn now: the one being tried on, else the saved one. */
export function effectiveDesignSeed(t: SeedTile | null | undefined): number {
  return t?.previewSeed ?? savedDesignSeed(t);
}

export function isValidDesignSeed(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_DESIGN_SEED;
}
