/**
 * Trash collection & disposal (workstream C — see docs/features/utilities-overhaul.md §2 "Trash").
 *
 * SCAFFOLD: landfills and incinerators already count as collection points (recycling coverage map in
 * citySystems), and `incineratorMw` feeds power.ts. Workstream C owns this file: disposal capacity, landfill
 * fill, backlog decay, trucks.
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';

/** MW produced by one finished incinerator (waste-to-energy). Read by power.ts. */
export function incineratorMw(_ctx: WorldContext, civ: Civilization | null, _t: Tile): number {
  return (civ?.era ?? 1) >= 3 ? 45 : 25;
}

/** Tons of trash per tick one finished disposal site can take. A full landfill takes 0. */
export function disposalCapacityPerTick(t: Tile): number {
  switch (t.structure) {
    case 'landfill':
      return (t.landfillFill ?? 0) >= 100 ? 0 : 60;
    case 'incinerator':
      return 90;
    case 'recycling_center':
      return 25;
    default:
      return 0;
  }
}

/** Per-tick waste hook (landfill filling, disposal shortfall). Stub: no-op. */
export function tickWaste(_ctx: WorldContext, _civ: Civilization, _sites: ReadonlyArray<Tile>): void {
  // Workstream C.
}
