/**
 * Miracles-panel raid trials must say when a raid is already under way (instead of announcing a fake new one), and
 * the peace-offer dialog must be able to tell that its offer was settled while it was open.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { stepPeaceOffer } from '../sim/peaceOffers.ts';
import { getActiveInvasion, triggerInvasionEvent } from '../sim/warfare.ts';
import { peaceCountdownText, peaceOfferDialogStatus, peaceResolvedMessage } from '../ui/peaceOfferStatus.ts';

describe('Miracles raid trial', () => {
  it('reports a spawned raid, then "already active" for a second trial without spawning another', () => {
    const w = new WorldState('living_pantheon', 101);
    expect(getActiveInvasion(w)).toBeNull();

    const first = w.triggerTrialInvasion('warband');
    expect(first.status).toBe('spawned');
    const inv = first.invasion!;
    expect(inv.active).toBe(true);
    const invasionsAfterFirst = w.invasions.length;
    const unitsAfterFirst = w.units.length;

    const second = w.triggerTrialInvasion('titan_siege');
    expect(second.status).toBe('already_active');
    expect(second.invasion).toBe(inv);
    expect(w.invasions.length).toBe(invasionsAfterFirst);
    expect(w.units.length).toBe(unitsAfterFirst);
  });

  it('leaves triggerInvasion / triggerInvasionEvent returning the running raid for their existing callers', () => {
    const w = new WorldState('living_pantheon', 101);
    const inv = w.triggerInvasion('warband')!;
    expect(inv).not.toBeNull();
    expect(w.triggerInvasion('raider_fleet')).toBe(inv);
    expect(triggerInvasionEvent(w, 'titan_siege')).toBe(inv);
  });
});

describe('Peace-offer dialog status', () => {
  function warWithOffer() {
    const w = new WorldState('living_pantheon', 7);
    const player = w.getChosenCiv();
    const ai = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.relations[ai.id] = 'war';
    ai.relations[player.id] = 'war';
    const offer = {
      id: 42,
      fromCivId: ai.id,
      kind: 'exhausted' as const,
      indemnity: 0,
      createdTick: w.totalTicks,
      expiresTick: w.totalTicks + 5,
    };
    w.pendingPeaceOffer = { ...offer };
    return { w, player, ai, offer };
  }

  it('is pending with the ticks left while the offer stands', () => {
    const { w, offer } = warWithOffer();
    expect(peaceOfferDialogStatus(w, offer)).toEqual({ kind: 'pending', ticksLeft: 5 });
    w.totalTicks += 2;
    expect(peaceOfferDialogStatus(w, offer)).toEqual({ kind: 'pending', ticksLeft: 3 });
    expect(peaceResolvedMessage(peaceOfferDialogStatus(w, offer))).toBeNull();
  });

  it('reports the truce when the offer was auto-accepted behind the open dialog, and the buttons then fail', () => {
    const { w, ai, offer } = warWithOffer();
    w.totalTicks = offer.expiresTick;
    stepPeaceOffer(w);
    expect(w.pendingPeaceOffer).toBeNull();
    const status = peaceOfferDialogStatus(w, offer);
    expect(status).toEqual({ kind: 'signed', fromName: ai.name });
    expect(peaceResolvedMessage(status)).toContain('signed while you deliberated');
    // What the dialog's Accept / Refuse would get now: false, so it must explain rather than close silently.
    expect(w.acceptPeaceOffer()).toBe(false);
    expect(w.refusePeaceOffer()).toBe(false);
  });

  it('reports a void offer when the offerer fell, and a withdrawn one when the war goes on', () => {
    const a = warWithOffer();
    a.ai.isAlive = false;
    stepPeaceOffer(a.w);
    expect(peaceOfferDialogStatus(a.w, a.offer).kind).toBe('void');

    const b = warWithOffer();
    b.w.pendingPeaceOffer = null;
    const status = peaceOfferDialogStatus(b.w, b.offer);
    expect(status.kind).toBe('withdrawn');
    expect(peaceResolvedMessage(status)).toContain('war goes on');

    // A newer offer from the same civ does not keep the old dialog alive.
    const c = warWithOffer();
    c.w.pendingPeaceOffer = { ...c.offer, id: c.offer.id + 1 };
    expect(peaceOfferDialogStatus(c.w, c.offer).kind).not.toBe('pending');
  });

  it('words the countdown from the live tick count and sim speed', () => {
    expect(peaceCountdownText(10, 1.35)).toContain('about 14 s');
    expect(peaceCountdownText(10, 0.34)).toContain('about 3 s');
    expect(peaceCountdownText(0, 1.35)).toContain('any moment');
    expect(peaceCountdownText(10, null)).toContain('paused');
  });
});
