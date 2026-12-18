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

/**
 * Lattice coordinates for the picks that index by position (stratified lattices). Seed 0 returns the real tile.
 *
 * The lattice only guarantees "no repeat next door" when neighbouring picks sit one cell apart. A 2x2 or 3x3 lot's
 * neighbour starts 2 or 3 tiles away, which skips straight past the guarantee (and for some pool sizes lands on the
 * same index again). So a lot of w x h tiles samples the lattice in lot units: the next lot over is one step away.
 * 1x1 lots are unchanged, so existing cities keep their looks.
 */
export function seededXY(tx: number, ty: number, seed: number, w = 1, h = 1): [number, number] {
  const lx = w > 1 ? Math.floor(tx / w) : tx;
  const ly = h > 1 ? Math.floor(ty / h) : ty;
  return seed ? [lx + seed * 13, ly + seed * 29] : [lx, ly];
}

/** Lattice coordinates of a lot (see `seededXY`), for pickers that use the real, unseeded tile. */
export function latticeXY(lot: { tx: number; ty: number; w?: number; h?: number }): [number, number] {
  return seededXY(lot.tx, lot.ty, 0, lot.w, lot.h);
}
