import type { CityIncident, Tile, UnitRole, WorldContext } from '../../types.ts';

/** Maybe set a building on fire after a combat hit. `roll01` comes from `siegeRoll`, so this stays deterministic. */
export function maybeStartSiegeFire(
  _ctx: WorldContext,
  _tile: Tile,
  _attackerRole: UnitRole,
  _roll01: number
): CityIncident | null {
  throw new Error('not implemented');
}

/** Deterministic roll in [0, 1) for a siege hit. */
export function siegeRoll(_totalTicks: number, _x: number, _y: number, _unitId: number): number {
  throw new Error('not implemented');
}

/** Restore hp on civ `civId`'s damaged buildings that are clear of enemies. Returns how many tiles were repaired. */
export function stepWarRepairs(_ctx: WorldContext, _civId: number): number {
  throw new Error('not implemented');
}
