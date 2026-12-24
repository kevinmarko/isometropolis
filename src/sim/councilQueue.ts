import type { CivicDilemma } from '../types.ts';

/**
 * Does this queued question hold back the council's next one? A pledge offer does not: it waits until the player opens
 * it from City Hall, which may be a whole term.
 */
export function isCouncilBusy(q: CivicDilemma | null | undefined): boolean {
  return !!q && q.kind !== 'campaign_plank';
}
