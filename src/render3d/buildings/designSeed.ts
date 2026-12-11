/**
 * Reroll / pick a lot's architecture (Living Inspector): the dice side. Which design a lot gets is a pure hash of its
 * position (`Lot.r`, and the lattice picks that take tx / ty). A lot's saved `designSeed` (sim/designSeed.ts) shifts
 * that hash, so the lot rolls a different design, and the same seed always gives the same design, so it survives
 * save and load. Seed 0 is the original position hash, byte for byte.
 */
import { hash01 } from '../coords3d.ts';

export { MAX_DESIGN_SEED, effectiveDesignSeed, isValidDesignSeed } from '../../sim/designSeed.ts';

/** Per-lot dice. With seed 0 this is exactly `hash01(tx, ty, salt)`, the unseeded lot. */
export function seededR(tx: number, ty: number, seed: number): (salt: number) => number {
  if (!seed) return (salt: number) => hash01(tx, ty, salt);
  const sx = tx + seed * 7919;
  const sy = ty + seed * 104729;
  return (salt: number) => hash01(sx, sy, salt);
}

/** Lattice coordinates for the picks that index by position (stratified lattices). Seed 0 returns the real tile. */
export function seededXY(tx: number, ty: number, seed: number): [number, number] {
  return seed ? [tx + seed * 13, ty + seed * 29] : [tx, ty];
}
