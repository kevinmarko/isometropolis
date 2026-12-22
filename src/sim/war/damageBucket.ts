/**
 * How hurt a building looks, in three steps. Pure numbers, so the sim (which decides when a hit changes the look) and
 * the renderer (which draws it) share one definition.
 *
 *   bucket 0:  hp/maxHp  >  2/3
 *   bucket 1:  hp/maxHp  <= 2/3  and  > 1/3     (exactly two thirds is already scuffed)
 *   bucket 2:  hp/maxHp  <= 1/3                 (exactly a third is already charred; zero hp too)
 *
 * The comparisons are written `hp * 3 > maxHp * 2` rather than `hp / maxHp > 2 / 3`: with whole numbers the product
 * form is exact (200/300 is bucket 1 on the nose), where a divided ratio can land one ulp on the wrong side of 2/3.
 *
 * Edge cases: a building with no hit points (`maxHp` zero, negative, NaN or infinite) cannot be damaged, so bucket 0.
 * A NaN hp is a bug somewhere else, and showing a healthy building for it is kinder than showing a ruin. Zero or
 * negative hp on a building that does have hit points is bucket 2 (it is about to become ruins).
 */

/** 0 = untouched (above two thirds hp), 1 = scuffed (a third to two thirds), 2 = charred (a third or less). */
export type DamageBucket = 0 | 1 | 2;

export function damageBucket(hp: number, maxHp: number): DamageBucket {
  if (!(maxHp > 0) || maxHp === Number.POSITIVE_INFINITY) return 0;
  if (Number.isNaN(hp)) return 0;
  if (hp <= 0) return 2;
  if (hp * 3 > maxHp * 2) return 0;
  if (hp * 3 > maxHp) return 1;
  return 2;
}

/** True when going from `hpBefore` to `hpAfter` moves a building into a different bucket (damage or repair). */
export function bucketCrossed(hpBefore: number, hpAfter: number, maxHp: number): boolean {
  return damageBucket(hpBefore, maxHp) !== damageBucket(hpAfter, maxHp);
}

/** True when going from `hpBefore` to `hpAfter` crosses any renderer HP visual threshold (damageBucket 2/3, 1/3, or battered 0.45). */
export function hpVisualCrossed(hpBefore: number, hpAfter: number, maxHp: number): boolean {
  if (!(maxHp > 0)) return false;
  if (bucketCrossed(hpBefore, hpAfter, maxHp)) return true;
  return (hpBefore < maxHp * 0.45) !== (hpAfter < maxHp * 0.45);
}
