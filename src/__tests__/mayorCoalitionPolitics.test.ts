import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import {
  CAMPAIGN_PLANK_DEFS,
  evaluateElectionCampaignDilemma,
  evaluateMayorApproval,
  evaluatePromiseProgress,
  executeConfidenceVoteWithConcession,
  getMayorMandateModifiers,
  stepMayorElectionAtPaceYear,
} from '../sim/mayor.ts';

describe('Wave 3 Pillar 1: Mayor Elections, Promises & Coalition Politics', () => {
  it('offers election-year Campaign Planks, tracks promises, and penalizes broken promises with a named challenger', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 120;
    civ.gold = 500;
    civ.taxRate = 12;
    w.paceYear = 4;

    const dilemma = evaluateElectionCampaignDilemma(w, civ);
    expect(dilemma).not.toBeNull();
    expect(dilemma?.kind).toBe('campaign_plank');
    expect(dilemma?.choices.length).toBeGreaterThanOrEqual(4);

    // Pick Balanced Ledger plank (requires taxRate <= 10 by term end)
    w.pendingDilemmas = [dilemma!];
    w.activeDilemma = dilemma!;
    const resolved = w.resolveCivicDilemma(dilemma!.id, 'fiscal_discipline');
    expect(resolved).toBe(true);
    civ.population = 120;
    expect(civ.mayorPromise?.plankId).toBe('fiscal_discipline');
    expect(civ.mayorPromise?.status).toBe('active');
    expect(civ.mayorPromise?.targetValue).toBe(CAMPAIGN_PLANK_DEFS.fiscal_discipline.targetValue);

    // While taxRate stays 12, promise progress shows unmet
    const unmet = evaluatePromiseProgress(w, civ, civ.mayorPromise!);
    expect(unmet.met).toBe(false);

    // When the term closes at paceYear 8 with broken promise, a named challenger spawns and promisesBroken increments
    civ.mayorApproval = 64;
    civ.mayorPromise!.targetPaceYear = 8;
    w.paceYear = 8;
    const el = stepMayorElectionAtPaceYear(w, 8);
    expect(el.held).toBe(true);
    expect(civ.promisesBroken).toBe(1);
    expect(civ.mayorChallenger).not.toBeNull();
    expect(civ.mayorChallenger?.name).toBeTruthy();
    expect(civ.mayorChallenger?.factionId).toBe('merchants');
  });

  it('queues selectable Mandate Perks on election victory and applies perk modifiers + save/load round-trip', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 140;
    civ.mayorApproval = 84;
    civ.taxRate = 6;
    civ.lastElectionPaceYear = 0;

    // Fulfilled promise gives clean mandate victory + Mandate Perk dilemma
    w.paceYear = 4;
    const dilemma = evaluateElectionCampaignDilemma(w, civ)!;
    w.pendingDilemmas = [dilemma];
    w.activeDilemma = dilemma;
    w.resolveCivicDilemma(dilemma.id, 'fiscal_discipline');
    civ.population = 140;
    civ.mayorPromise!.targetPaceYear = 8;
    w.paceYear = 8;

    const el = stepMayorElectionAtPaceYear(w, 8);
    expect(el.held).toBe(true);
    expect(el.won).toBe(true);
    expect(civ.mayorTermStatus).toBe('mandate');
    expect(w.activeDilemma?.kind).toBe('mandate_perk');

    const pickRes = w.resolveCivicDilemma(w.activeDilemma!.id, 'civic_efficiency');
    expect(pickRes).toBe(true);
    expect(civ.mayorMandatePerk).toBe('civic_efficiency');
    expect(getMayorMandateModifiers(civ).upkeepMult).toBeLessThan(1);

    // Select another perk via WorldState helper & verify compact save/load persistence
    expect(w.selectMayorMandatePerk('transit_charter')).toBe(true);
    expect(getMayorMandateModifiers(civ).growthMult).toBeGreaterThan(1);

    const loaded = WorldState.deserialize(w.serialize());
    const lc = loaded.getChosenCiv();
    expect(lc.mayorMandatePerk).toBe('transit_charter');
    expect(lc.mayorPromise?.status).toBe('kept');
    expect(lc.electionsWon).toBeGreaterThanOrEqual(1);
  });

  it('resolves probation via faction-concession confidence vote without charging a flat 50g reroll fee', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.mayorTermStatus = 'probation';
    civ.taxRate = 9;
    civ.gold = 12; // Less than old 50g reroll cost
    civ.mayorApproval = 49;
    if (civ.factions?.merchants) civ.factions.merchants.approval = 74;

    const goldBefore = civ.gold;
    const res = w.callMayorConfidenceVote(civ.id, 'merchants');
    expect(res.ok).toBe(true);
    expect(res.won).toBe(true);
    expect(civ.gold).toBe(goldBefore); // No 50g flat fee
    expect(civ.taxRate).toBeLessThan(9); // Real policy concession applied
    expect(civ.mayorTermStatus).toBe('mandate');

    // Also test direct confidence helper failure when coalition backing is absent
    civ.mayorTermStatus = 'probation';
    civ.mayorApproval = 36;
    if (civ.factions) {
      civ.factions.merchants.approval = 30;
      civ.factions.commuters.approval = 30;
      civ.factions.ecologists.approval = 30;
      civ.factions.clergy.approval = 30;
    }
    const failVote = executeConfidenceVoteWithConcession(w, civ);
    expect(failVote.won).toBe(false);
    expect(civ.mayorTermStatus).toBe('probation');
    void evaluateMayorApproval;
  });
});
