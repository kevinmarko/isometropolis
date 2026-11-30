/**
 * Water supply & sewage (workstream B — see docs/features/utilities-overhaul.md §2 "Water" / "Sewage").
 *
 * SCAFFOLD: `waterSourceResidents` is summed into gridCrises' water supply, and every water source seeds the
 * `watered` BFS in citySystems. Workstream B owns this file: contamination, towers' pressure buffer, the
 * aqueduct fix, sewage capacity & penalties.
 */
import type { Civilization, Tile, WorldContext } from '../../types.ts';

/** Residents served by one finished water source on tile `t` (before the Utilities budget). */
export function waterSourceResidents(_ctx: WorldContext, _civ: Civilization | null, t: Tile): number {
  switch (t.structure) {
    case 'water_well':
      return 350;
    case 'water_pump':
      return 2500;
    case 'water_treatment':
      return 6000;
    case 'water_tower':
      return 0; // pressure buffer only (workstream B)
    default:
      return 0;
  }
}

/** Radius (tiles) a water source spreads `watered` over in the seeding BFS. */
export function waterSourceSeedRadius(st: Tile['structure']): number {
  return st === 'water_tower' ? 6 : 4;
}

/** Residents of wastewater one finished sewage building treats. */
export function sewageCapacityResidents(_ctx: WorldContext, _civ: Civilization | null, t: Tile): number {
  if (t.structure === 'sewage_outfall') return 3000;
  if (t.structure === 'sewage_plant') return 9000;
  return 0;
}

/** Per-tick water/sewage hook (contamination spread, untreated-sewage penalties). Stub: no-op. */
export function tickWaterAndSewage(_ctx: WorldContext, _civ: Civilization, _sources: ReadonlyArray<Tile>): void {
  // Workstream B.
}
