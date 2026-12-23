import type { StructureType, Tile } from '../../types.ts';
import { isMultiTilePrimary } from '../constants.ts';
import { isStage2LogisticsBuffer, isStage2Processor } from '../supplyChain.ts';
import { ARMORY_ATTACK_BASE, ARMORY_SUPPLY_RADIUS } from './warEconomyConfig.ts';

function isMilitaryStructure(st: StructureType): boolean {
  return st === 'barracks' || st === 'forge' || st === 'citadel';
}

/**
 * A working supplier for civ `civId`: a processor or logistics buffer that is the civ's own or unowned (an enemy
 * factory across the front does not arm your barracks) and is neither in stockout nor blockaded.
 */
function isWorkingSupplier(t: Tile, civId: number): boolean {
  if (t.ownerCivId !== null && t.ownerCivId !== civId) return false;
  return (isStage2Processor(t.structure) || isStage2LogisticsBuffer(t.structure)) && !t.stockout && !t.blockaded;
}

/**
 * Share (0..1) of civ `civId`'s barracks, forges and citadels with a working supplier within ARMORY_SUPPLY_RADIUS
 * tiles (Chebyshev); 1 with none. A forge is itself a processor, so a working forge supplies itself. Multi-tile
 * buildings count once, by their primary tile. One pass over the grid finds military tiles; only their windows
 * are scanned after that. A caller that already holds the civ's built tiles passes them as `built`, which saves
 * that pass.
 */
export function computeArmorySupply(tiles: Tile[][], civId: number, built?: readonly Tile[]): number {
  const h = tiles.length;
  if (h === 0) return 1;
  const military: Tile[] = [];
  const add = (t: Tile): void => {
    if (t.ownerCivId === civId && isMilitaryStructure(t.structure) && isMultiTilePrimary(t)) military.push(t);
  };
  if (built) built.forEach(add);
  else for (const row of tiles) row.forEach(add);
  if (military.length === 0) return 1;

  const r = ARMORY_SUPPLY_RADIUS;
  let supplied = 0;
  for (const m of military) {
    const y0 = Math.max(0, m.y - r);
    const y1 = Math.min(h - 1, m.y + r);
    let found = false;
    for (let y = y0; y <= y1 && !found; y++) {
      const row = tiles[y];
      const x0 = Math.max(0, m.x - r);
      const x1 = Math.min(row.length - 1, m.x + r);
      for (let x = x0; x <= x1; x++) {
        if (isWorkingSupplier(row[x], civId)) {
          found = true;
          break;
        }
      }
    }
    if (found) supplied++;
  }
  return supplied / military.length;
}

/** Attack multiplier from armory supply: 0.7 at no supply, 1 at full supply. */
export function armoryAttackMult(supply: number): number {
  const s = Number.isNaN(supply) ? 0 : Math.min(1, Math.max(0, supply));
  return ARMORY_ATTACK_BASE + (1 - ARMORY_ATTACK_BASE) * s;
}
