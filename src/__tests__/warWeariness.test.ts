/**
 * War weariness (src/sim/war/warWeariness.ts): rises at war (faster with losses), decays in peace (twice as fast with a
 * War Memorial), costs up to 20 happiness points as a "Peace" need, and makes the player accept peace offers sooner.
 */
import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { computeHappiness, invalidateHappinessCache } from '../sim/happiness.ts';
import { stepPeaceOffer } from '../sim/peaceOffers.ts';
import { AI_RIVALRY_CFG } from '../sim/aiRivalry.ts';
import { isCivAtWar, stepWeariness, wearinessHappinessPenalty } from '../sim/war/warWeariness.ts';
import type { WarEconomyState } from '../types.ts';

function econ(weariness: number): WarEconomyState {
  return { weariness, conscripts: 0, outputMult: 1, armorySupply: 1, lossesThisTick: 0 };
}

describe('stepWeariness', () => {
  it('rises at war, more with losses, and is clamped', () => {
    expect(stepWeariness(10, true, 0, false)).toBeCloseTo(10.6);
    expect(stepWeariness(10, true, 2, false)).toBeCloseTo(13.6);
    expect(stepWeariness(99.9, true, 5, false)).toBe(100);
  });

  it('decays in peace, twice as fast with a memorial, never below 0', () => {
    expect(stepWeariness(10, false, 0, false)).toBeCloseTo(8.8);
    expect(stepWeariness(10, false, 0, true)).toBeCloseTo(7.6);
    expect(stepWeariness(0.5, false, 0, false)).toBe(0);
    expect(stepWeariness(0, false, 0, true)).toBe(0);
  });
});

describe('wearinessHappinessPenalty', () => {
  it('turns weariness into a 0..20 happiness penalty', () => {
    expect(wearinessHappinessPenalty(0)).toBe(0);
    expect(wearinessHappinessPenalty(2)).toBe(0);
    expect(wearinessHappinessPenalty(55)).toBe(11);
    expect(wearinessHappinessPenalty(100)).toBe(20);
  });
});

describe('isCivAtWar', () => {
  it('is true only while at war with a living civ', () => {
    const w = new WorldState('living_pantheon', 11);
    const player = w.getChosenCiv();
    const ai = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    for (const id of Object.keys(player.relations)) if (player.relations[+id] === 'war') player.relations[+id] = 'neutral';
    expect(isCivAtWar(w, player)).toBe(false);
    player.relations[ai.id] = 'war';
    expect(isCivAtWar(w, player)).toBe(true);
    ai.isAlive = false;
    expect(isCivAtWar(w, player)).toBe(false);
  });
});

describe('weariness and happiness', () => {
  it('a weary city shows a Peace need with a lower mood', () => {
    const a = new WorldState('living_pantheon', 23);
    const b = new WorldState('living_pantheon', 23);
    b.getChosenCiv().warEconomy = econ(80);
    invalidateHappinessCache();
    const ra = computeHappiness(a, a.getChosenCiv());
    const rb = computeHappiness(b, b.getChosenCiv());
    expect(rb.score).toBeLessThan(ra.score);
    expect(ra.score - rb.score).toBeGreaterThanOrEqual(wearinessHappinessPenalty(80) - 1);
    const peace = rb.needs.find((n) => n.label === 'Peace');
    expect(peace).toBeDefined();
    expect(peace!.detail).toContain('People are tired of war.');
    expect(peace!.score).toBeGreaterThanOrEqual(0);
    expect(peace!.score).toBeLessThan(100);
    expect(ra.needs.some((n) => n.label === 'Peace')).toBe(false);
  });

  it('no penalty and no Peace need without war economy or when weariness is tiny', () => {
    const a = new WorldState('living_pantheon', 31);
    const b = new WorldState('living_pantheon', 31);
    b.getChosenCiv().warEconomy = econ(2);
    invalidateHappinessCache();
    const ra = computeHappiness(a, a.getChosenCiv());
    const rb = computeHappiness(b, b.getChosenCiv());
    expect(rb.score).toBe(ra.score);
    expect(rb.needs.length).toBe(ra.needs.length);
    expect(rb.needs.some((n) => n.label === 'Peace')).toBe(false);
  });
});

describe('weariness and peace offers', () => {
  function warWithOffer(weariness: number | null) {
    const w = new WorldState('living_pantheon', 7);
    const player = w.getChosenCiv();
    const ai = w.civs.find((c) => c.id !== player.id && c.isAlive)!;
    player.relations[ai.id] = 'war';
    ai.relations[player.id] = 'war';
    if (weariness !== null) player.warEconomy = econ(weariness);
    w.pendingPeaceOffer = {
      id: 42,
      fromCivId: ai.id,
      kind: 'exhausted',
      indemnity: 0,
      createdTick: w.totalTicks,
      expiresTick: w.totalTicks + AI_RIVALRY_CFG.peaceOfferExpiryTicks,
    };
    return { w, player, ai };
  }

  it('a war-weary player accepts an unanswered offer twice as soon', () => {
    const window = AI_RIVALRY_CFG.peaceOfferExpiryTicks;
    const half = Math.ceil(window / 2);

    const calm = warWithOffer(10);
    calm.w.totalTicks += half;
    stepPeaceOffer(calm.w);
    expect(calm.w.pendingPeaceOffer).not.toBeNull();
    expect(calm.w.pendingPeaceOffer!.expiresTick - calm.w.pendingPeaceOffer!.createdTick).toBe(window);

    const old = warWithOffer(null);
    old.w.totalTicks += half;
    stepPeaceOffer(old.w);
    expect(old.w.pendingPeaceOffer).not.toBeNull();

    const weary = warWithOffer(60);
    stepPeaceOffer(weary.w);
    // The countdown the dialog reads shrinks to half and stays there (not halved again each tick).
    expect(weary.w.pendingPeaceOffer!.expiresTick - weary.w.pendingPeaceOffer!.createdTick).toBe(half);
    stepPeaceOffer(weary.w);
    expect(weary.w.pendingPeaceOffer!.expiresTick - weary.w.pendingPeaceOffer!.createdTick).toBe(half);
    weary.w.totalTicks += half;
    stepPeaceOffer(weary.w);
    expect(weary.w.pendingPeaceOffer).toBeNull();
    expect(weary.player.relations[weary.ai.id]).not.toBe('war');
  });
});
