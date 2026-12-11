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

/** The seed that applies to this tile now: 0 unless one was set for the structure standing on it. */
export function effectiveDesignSeed(
  t: Pick<Tile, 'structure' | 'designSeed' | 'designSeedSt'> | null | undefined
): number {
  if (!t) return 0;
  const s = t.designSeed ?? 0;
  return s > 0 && t.designSeedSt === t.structure ? s : 0;
}

export function isValidDesignSeed(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= MAX_DESIGN_SEED;
}
