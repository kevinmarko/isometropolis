import type { EraId } from '../types.ts';

/**
 * Architectural look a renderer draws. The game has three ages, but the art covers five looks:
 * 1 tribal, 2 classical, 3 medieval, 4 modern, 5 astral. Age I draws tribal; Age II mixes classical and
 * medieval quarters; Age III is modern with the odd astral quarter. Which look a quarter gets is fixed by
 * its map position, so a district keeps its character and nothing flickers between frames.
 */
export type StyleEra = 1 | 2 | 3 | 4 | 5;

/** Side length, in tiles, of a quarter that shares one look. */
const QUARTER = 6;

function quarterHash(seedA: number, seedB: number): number {
  let h = Math.imul(seedA | 0, 0x27d4eb2d) ^ Math.imul(seedB | 0, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return h >>> 0;
}

/** Look for an age, picked by a stable seed pair. */
export function styleEraFor(age: EraId | number, seedA: number, seedB = 0): StyleEra {
  if (age <= 1) return 1;
  const h = quarterHash(seedA, seedB);
  if (age === 2) return (h & 1) === 0 ? 2 : 3;
  return h % 4 === 0 ? 5 : 4;
}

/** Look for a building or road on tile (x, y) built in `age`. */
export function tileStyleEra(age: EraId | number, x: number, y: number): StyleEra {
  return styleEraFor(age, Math.floor(x / QUARTER) + 1, Math.floor(y / QUARTER) + 1);
}

/** Look for a unit of `age`, picked by its id. */
export function unitStyleEra(age: EraId | number, id: number): StyleEra {
  return styleEraFor(age, id + 7919, 31);
}
