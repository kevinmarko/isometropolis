/**
 * Civic spectacles the player can trigger or the seasons schedule: parades on plazas, harbor regattas and night
 * drone / fireworks shows (stub: Phase 0 contract, bodies land with the spectacles agent). They extend the
 * city-event system in `sim/events.ts`; they are not a separate system.
 */
import type { CityEvent, CityEventKind, WorldContext } from '../types.ts';

/** The spectacle kinds the player can trigger from a button. */
export const TRIGGERABLE_SPECTACLES = ['parade', 'harbor_fireworks', 'regatta', 'drone_show'] as const;
export type SpectacleKind = (typeof TRIGGERABLE_SPECTACLES)[number];

export type SpectacleResult = { ok: true; event: CityEvent } | { ok: false; reason: string };

/**
 * Start a spectacle for `civId` at tile `(x, y)` (a bay, a plaza, a landmark). Refuses with a plain reason and no
 * gold spent when it cannot run (no navigable water for a regatta, daytime or no landmark for a drone show).
 * Stub: always refuses.
 */
export function triggerSpectacle(
  _ctx: WorldContext,
  _civId: number,
  _kind: CityEventKind,
  _x: number,
  _y: number
): SpectacleResult {
  return { ok: false, reason: 'Not available yet' };
}
