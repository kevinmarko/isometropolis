import type { Tile } from '../types.ts';

/** A closed (vacant) building must stay empty at least this many `ctx.totalTicks` before it may reopen. */
export const VACANCY_MIN_TICKS = 48;

/** At most this share of a zone's buildings may be vacant at once. */
export const VACANT_SHARE_CAP = 0.08;

/** True when the building has closed down: `vacantSince` holds the `ctx.totalTicks` stamp of the closure. */
export function isVacant(t: Tile): boolean {
  return t.vacantSince !== undefined;
}

/**
 * True when a building should be drawn boarded-up and dark: it is vacant, or it has exactly the conditions the
 * renderer used before vacancy existed (no road, no job, or plague). Fields read: `vacantSince`,
 * `missingUtility` ('road' | 'job') and `plagueTimer`.
 */
export function isAbandonedLook(t: Tile): boolean {
  return (
    t.vacantSince !== undefined ||
    t.missingUtility === 'road' ||
    t.missingUtility === 'job' ||
    t.plagueTimer > 0
  );
}
