/**
 * The placement rules that the player's decrees and the advice given to the player share, so that advice never names a
 * spot the game would then refuse.
 */
import type { StructureType, Tile } from '../types.ts';
import { isMegaWonder } from './constants.ts';
import { cemeteryKeepReason } from './deathcare.ts';
import { viaductBlocks } from './elRailPlacement.ts';

/** Whether a decree of `civId` may replace whatever is on `cell` with `st`. */
export function canBuildOver(tiles: Tile[][], cell: Tile, civId: number, st?: StructureType): boolean {
  if (cell.ownerCivId !== null && cell.ownerCivId !== civId && cell.structure !== 'none') {
    return false;
  }
  if (cell.historic) return false;
  if (cemeteryKeepReason(tiles, cell)) return false;
  if (cell.structure === 'town_hall' || cell.structure === 'wonder' || isMegaWonder(cell.structure)) {
    return false;
  }
  if (cell.sunkenHighway) return false;
  if (cell.tunnelTube || cell.isTunnel) {
    const compatible =
      (st === 'road' && cell.tunnelTube?.kind === 'road') ||
      (st === 'rail_track' && cell.tunnelTube?.kind === 'rail');
    if (!compatible) return false;
  }
  return true;
}

/**
 * Whether `civId` can put the mine or derrick `st` on the deposit under `t`, on ground with nothing on it. Another
 * civ's land is left out: advice should not send the player onto it.
 */
export function canDigDeposit(tiles: Tile[][], t: Tile, st: StructureType, civId: number): boolean {
  return (
    t.structure === 'none' &&
    (t.ownerCivId === null || t.ownerCivId === civId) &&
    t.terrain !== 'lava' &&
    t.elevation >= 1 &&
    t.elevation <= 2 &&
    ((t as { resourceAmount?: number }).resourceAmount ?? 1) > 0 &&
    !viaductBlocks(t, st, tiles) &&
    canBuildOver(tiles, t, civId, st)
  );
}
