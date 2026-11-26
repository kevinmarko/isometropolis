/**
 * Pure helpers behind the peace-offer dialog (modals.ts `openPeaceOffer`). The sim keeps running while the dialog is
 * open, so the offer can be auto-accepted (see sim/peaceOffers.ts `stepPeaceOffer`) or voided before the player
 * clicks. These tell the dialog what happened so it can say so instead of closing silently.
 */
import type { Civilization, PeaceOffer } from '../types.ts';

export interface PeaceOfferStatusContext {
  pendingPeaceOffer?: PeaceOffer | null;
  chosenCivId: number;
  totalTicks: number;
  getCiv(id: number): Civilization | undefined;
}

export type PeaceOfferDialogStatus =
  /** The offer shown is still open; `ticksLeft` world ticks until it is accepted on the player's behalf. */
  | { kind: 'pending'; ticksLeft: number }
  /** The offer is gone and the war with the offerer is over (signed automatically, or peace came another way). */
  | { kind: 'signed'; fromName: string }
  /** The offerer has fallen; there is no one left to sign with. */
  | { kind: 'void'; fromName: string }
  /** The offer is gone but the war goes on (it lapsed or was replaced). */
  | { kind: 'withdrawn'; fromName: string };

export function peaceOfferDialogStatus(
  ctx: PeaceOfferStatusContext,
  offer: Pick<PeaceOffer, 'id' | 'fromCivId'>
): PeaceOfferDialogStatus {
  const pending = ctx.pendingPeaceOffer;
  if (pending && pending.id === offer.id) {
    return { kind: 'pending', ticksLeft: Math.max(0, pending.expiresTick - ctx.totalTicks) };
  }
  const from = ctx.getCiv(offer.fromCivId);
  const fromName = from?.name ?? 'The enemy';
  if (!from || !from.isAlive) return { kind: 'void', fromName };
  if (from.relations[ctx.chosenCivId] !== 'war') return { kind: 'signed', fromName };
  return { kind: 'withdrawn', fromName };
}

/**
 * The countdown sentence. `secondsPerTick` is the wall-clock length of one world tick at the current speed, or null
 * while the simulation is paused (the offer then waits).
 */
export function peaceCountdownText(ticksLeft: number, secondsPerTick: number | null): string {
  if (secondsPerTick === null) return 'Unanswered, the offer is accepted when time runs again (game paused).';
  const secs = Math.max(0, Math.round(ticksLeft * secondsPerTick));
  return secs <= 0
    ? 'Unanswered, the offer is accepted any moment now.'
    : `Unanswered, the offer is accepted in about ${secs} s.`;
}

/** Plain-text message for an offer that was settled while the dialog was open (null while still pending). */
export function peaceResolvedMessage(status: PeaceOfferDialogStatus): string | null {
  switch (status.kind) {
    case 'pending':
      return null;
    case 'signed':
      return `The truce with ${status.fromName} was signed while you deliberated. The war is over.`;
    case 'void':
      return `${status.fromName} has fallen; there is no one left to sign a peace with.`;
    case 'withdrawn':
      return `${status.fromName} withdrew its offer. The war goes on.`;
  }
}
