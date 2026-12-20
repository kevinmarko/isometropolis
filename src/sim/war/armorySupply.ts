import type { Tile } from '../../types.ts';

/** Share (0..1) of civ `civId`'s barracks, forges and citadels with a working supplier within 12 tiles; 1 with none. */
export function computeArmorySupply(_tiles: Tile[][], _civId: number): number {
  throw new Error('not implemented');
}

/** Attack multiplier from armory supply: 0.7 at no supply, 1 at full supply. */
export function armoryAttackMult(_supply: number): number {
  throw new Error('not implemented');
}
