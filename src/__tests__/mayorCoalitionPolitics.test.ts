import { describe, expect, it } from 'vitest';
import { computeEconomyBreakdown } from '../sim/civAi.ts';
import { WorldState } from '../sim/engine.ts';
import { createInitialFactions } from '../sim/factions.ts';
import { RUNNING_COST_RAMP_TICKS } from '../sim/runningCosts.ts';
import type { MandatePerkId, StructureType } from '../types.ts';
import {
  CAMPAIGN_PLANK_DEFS,
  CAMPAIGN_PLANK_ORDER,
  applyCampaignPlankChoice,
  campaignPlankTarget,
  challengerStandDownHint,
  generateOppositionChallenger,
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
    // A brand new town has next to no smog, so only the other three planks are on offer
    expect(dilemma?.choices.length).toBeGreaterThanOrEqual(3);

    // Pick Balanced Ledger plank (tax 12% now, so the pledge asks for 10%)
    w.pendingDilemmas = [dilemma!];
    w.activeDilemma = dilemma!;
    const resolved = w.resolveCivicDilemma(dilemma!.id, 'fiscal_discipline');
    expect(resolved).toBe(true);
    civ.population = 120;
    expect(civ.mayorPromise?.plankId).toBe('fiscal_discipline');
    expect(civ.mayorPromise?.status).toBe('active');
    expect(civ.mayorPromise?.targetValue).toBe(10);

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
    w.setTaxRate(civ.id, 5); // the pledge asked for 5% (6% when offered): deliver it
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

    // Select another perk via WorldState helper (mid-term now, so it costs the charter fee) & verify compact save/load
    civ.gold = 200;
    expect(w.selectMayorMandatePerk('transit_charter')).toBe(true);
    expect(civ.gold).toBe(140);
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

/** A town big enough to vote, in an election year, with nothing else waiting. */
function electionCity() {
  const w = new WorldState();
  const civ = w.getChosenCiv();
  civ.population = 120;
  civ.gold = 500;
  w.paceYear = 4;
  return { w, civ };
}

describe('election pledges have to be earned', () => {
  it('no offered pledge is already met', () => {
    for (const plankId of CAMPAIGN_PLANK_ORDER) {
      const atMost = CAMPAIGN_PLANK_DEFS[plankId].metric.startsWith('max_');
      for (let now = 0; now <= 120; now++) {
        const target = campaignPlankTarget(plankId, now);
        if (target === null) continue;
        expect(atMost ? target < now : target > now, `${plankId} at ${now} asks for ${target}`).toBe(true);
      }
    }
    const { w, civ } = electionCity();
    const offer = evaluateElectionCampaignDilemma(w, civ)!;
    expect(offer.choices.length).toBeGreaterThan(0);
    for (const ch of offer.choices) {
      applyCampaignPlankChoice(w, civ, ch.id, ch.pledgeTarget);
      expect(evaluatePromiseProgress(w, civ, civ.mayorPromise!).met, ch.id).toBe(false);
    }
  });

  it('sets each target from where the city stands, and drops a plank with nothing left to do', () => {
    expect(campaignPlankTarget('fiscal_discipline', 9)).toBe(7);
    expect(campaignPlankTarget('fiscal_discipline', 16)).toBe(10);
    expect(campaignPlankTarget('fiscal_discipline', 6)).toBe(5);
    expect(campaignPlankTarget('fiscal_discipline', 5)).toBeNull();
    expect(campaignPlankTarget('green_accord', 27)).toBe(21);
    expect(campaignPlankTarget('green_accord', 80)).toBe(28);
    expect(campaignPlankTarget('green_accord', 5)).toBe(3);
    expect(campaignPlankTarget('green_accord', 3)).toBeNull();
    expect(campaignPlankTarget('transit_push', 0)).toBe(35);
    expect(campaignPlankTarget('transit_push', 50)).toBe(62);
    expect(campaignPlankTarget('transit_push', 92)).toBe(95);
    expect(campaignPlankTarget('transit_push', 95)).toBeNull();
    expect(campaignPlankTarget('civic_harmony', 41)).toBe(65);
    expect(campaignPlankTarget('civic_harmony', 69)).toBe(75);
    expect(campaignPlankTarget('civic_harmony', 89)).toBe(90);
    expect(campaignPlankTarget('civic_harmony', 90)).toBeNull();
  });

  it('a 9% tax city is asked to reach 7%', () => {
    const { w, civ } = electionCity();
    w.setTaxRate(civ.id, 9);
    const ch = evaluateElectionCampaignDilemma(w, civ)!.choices.find((c) => c.id === 'fiscal_discipline')!;
    expect(ch.pledgeTarget).toBe(7);
    expect(ch.summary).toContain('now 9%, pledge 7%');
  });

  it('smog pledge is not offered when the city has almost none', () => {
    const { w, civ } = electionCity();
    const offer = evaluateElectionCampaignDilemma(w, civ)!;
    expect(offer.choices.map((c) => c.id)).not.toContain('green_accord');
  });

  it('the target shown is the target kept after tax changes and a save round-trip', () => {
    const { w, civ } = electionCity();
    w.setTaxRate(civ.id, 9);
    const offer = evaluateElectionCampaignDilemma(w, civ)!;
    w.pendingDilemmas = [offer];
    w.activeDilemma = offer;
    w.setTaxRate(civ.id, 6); // changed before answering: the pledge on screen still says 7%

    const fromSnapshot = new WorldState();
    fromSnapshot.restoreFromSnapshot(w.toSnapshot());
    for (const loaded of [WorldState.deserialize(w.serialize()), fromSnapshot]) {
      expect(loaded.resolveCivicDilemma(offer.id, 'fiscal_discipline')).toBe(true);
      const promise = loaded.getChosenCiv().mayorPromise!;
      expect(promise.targetValue).toBe(7);
      expect(promise.summary).toContain('7%');
    }
  });

  it('a pledge waiting in an old save keeps the old fixed target', () => {
    const { w, civ } = electionCity();
    const offer = evaluateElectionCampaignDilemma(w, civ)!;
    for (const ch of offer.choices) delete ch.pledgeTarget;
    w.pendingDilemmas = [offer];
    w.activeDilemma = offer;
    const loaded = WorldState.deserialize(w.serialize());
    expect(loaded.resolveCivicDilemma(offer.id, 'civic_harmony')).toBe(true);
    expect(loaded.getChosenCiv().mayorPromise!.targetValue).toBe(CAMPAIGN_PLANK_DEFS.civic_harmony.targetValue);
  });
});

/** A lone paying city with a school bill, the phase-in of running costs behind it. */
function billedCity(perk: MandatePerkId) {
  const w = new WorldState('living_pantheon', 7, false, { rivals: false });
  w.infiniteMana = false;
  const civ = w.getChosenCiv();
  civ.autoBuild = false;
  civ.gold = 5000;
  let schools = 12;
  let taverns = 12;
  for (const row of w.tiles) {
    for (const t of row) {
      if (schools + taverns === 0) break;
      if (t.structure !== 'none' || t.elevation <= 0) continue;
      const structure: StructureType = schools > 0 ? 'school' : 'tavern';
      if (schools > 0) schools--;
      else taverns--;
      Object.assign(t, { ownerCivId: civ.id, structure, level: 1, buildProgress: 100, hp: 100, maxHp: 100 });
    }
  }
  civ.mayorTermStatus = 'mandate';
  civ.mayorMandatePerk = perk;
  w.stepWorldTick();
  civ.cityBills!.startTick = w.totalTicks - RUNNING_COST_RAMP_TICKS;
  w.stepWorldTick();
  return { w, civ };
}

describe('mandate perks do what they say', () => {
  it('Civic Efficiency lowers the city\'s running bill by 3%, in the game and in the budget panel', () => {
    const plain = billedCity('tax_dividend');
    const lean = billedCity('civic_efficiency');
    const bill = (c: ReturnType<typeof billedCity>) => computeEconomyBreakdown(c.w, c.civ).runningCostsPerTick;
    expect(bill(plain)).toBeGreaterThan(2);
    expect(bill(lean) / bill(plain)).toBeCloseTo(0.97, 2);

    const p = plain.w.budgetProjection(plain.civ.id)!;
    const q = lean.w.budgetProjection(lean.civ.id)!;
    expect(p.fundingPerMonth).toBeGreaterThan(0);
    expect(q.fundingPerMonth).toBeLessThan(p.fundingPerMonth);
    expect(q.fundingPerMonth / p.fundingPerMonth).toBeCloseTo(0.97, 1);
    const panel = (b: typeof p) => b.buildingsPerMonth + b.roadsPerMonth + b.fundingPerMonth;
    expect(panel(q) / panel(p)).toBeCloseTo(0.97, 1);
  });

  it('changing a perk picked in the dialog costs 60 gold mid-term', () => {
    const { w, civ } = electionCity();
    civ.mayorApproval = 80;
    expect(stepMayorElectionAtPaceYear(w, 4).won).toBe(true);
    w.paceYear = 5;
    civ.gold = 200;
    expect(w.resolveCivicDilemma(w.activeDilemma!.id, 'civic_efficiency')).toBe(true);
    expect(civ.mayorMandatePerkLockedUntilYear).toBe(8);
    expect(w.selectMayorMandatePerk('cultural_renaissance')).toBe(true);
    expect(civ.gold).toBe(140);
  });

  it('a perk picked in City Hall closes the waiting dialog question, so there is no free second pick', () => {
    const { w, civ } = electionCity();
    civ.mayorApproval = 80;
    stepMayorElectionAtPaceYear(w, 4);
    w.paceYear = 5;
    const question = w.activeDilemma!.id;
    expect(w.selectMayorMandatePerk('civic_efficiency')).toBe(true);
    expect(w.pendingDilemmas).toEqual([]);
    expect(w.activeDilemma).toBeNull();
    expect(w.resolveCivicDilemma(question, 'transit_charter')).toBe(false);
    expect(civ.mayorMandatePerk).toBe('civic_efficiency');
  });
});

describe('challengers you can see off', () => {
  /** A campaigning town: every faction content unless a test says otherwise. */
  function campaignTown() {
    const { w, civ } = electionCity();
    w.paceYear = 3;
    civ.factions = createInitialFactions(62);
    const tick = () => evaluateMayorApproval(w, civ, [], true);
    const said = () => w.chronicle.filter((c) => c.text.includes('stands down'));
    return { w, civ, tick, said };
  }

  it('a challenger stands down when the angry faction recovers', () => {
    const { civ, tick, said } = campaignTown();
    civ.factions!.clergy.approval = 30;
    tick();
    expect(civ.mayorChallenger).toMatchObject({ factionId: 'clergy', cause: 'faction' });
    expect(challengerStandDownHint(civ)).toContain('55%');

    civ.factions!.clergy.approval = 54;
    tick();
    expect(civ.mayorChallenger).not.toBeNull();

    civ.factions!.clergy.approval = 55;
    tick();
    expect(civ.mayorChallenger).toBeNull();
    expect(said()).toHaveLength(1);
  });

  it('a challenger to an off-track pledge stands down once the pledge is back on track, not before', () => {
    const { w, civ, tick, said } = campaignTown();
    w.setTaxRate(civ.id, 9);
    applyCampaignPlankChoice(w, civ, 'fiscal_discipline', 7);
    civ.mayorPromise!.targetPaceYear = 4;
    civ.mayorPromise!.ticksTracked = 12; // a pace year of 9% tax so far (the grace after answering is over)
    tick();
    expect(civ.mayorChallenger).toMatchObject({ factionId: 'merchants', cause: 'promise' });
    expect(challengerStandDownHint(civ)).toContain('tax at or below 7%');

    w.setTaxRate(civ.id, 7);
    tick(); // meets it now, but has held it for one tick in fourteen
    expect(civ.mayorChallenger).not.toBeNull();
    for (let i = 0; i < 20; i++) tick();
    expect(civ.mayorChallenger).toBeNull();
    expect(said()).toHaveLength(1); // and it does not bounce in and out
  });

  it('after a broken pledge the challenger stays for a year, then needs the faction content', () => {
    const { w, civ, tick } = campaignTown();
    civ.mayorTermStatus = 'probation';
    civ.mayorChallenger = generateOppositionChallenger(1, 4, 'merchants', 'Broken promise', 10, 'promise');
    civ.factions!.merchants.approval = 70;
    w.paceYear = 5;
    tick();
    expect(civ.mayorChallenger).not.toBeNull();
    expect(challengerStandDownHint(civ)).toContain('stand down at the start of Year 6'); // approval is fine: only time left
    w.paceYear = 6;
    civ.factions!.merchants.approval = 50;
    tick();
    expect(civ.mayorChallenger).not.toBeNull();
    civ.factions!.merchants.approval = 60;
    tick();
    expect(civ.mayorChallenger).toBeNull();
  });

  it('a ballot records why its challenger came', () => {
    const broken = campaignTown();
    broken.w.setTaxRate(broken.civ.id, 9);
    applyCampaignPlankChoice(broken.w, broken.civ, 'fiscal_discipline', 7);
    broken.civ.mayorPromise!.targetPaceYear = 4;
    broken.civ.mayorApproval = 10;
    stepMayorElectionAtPaceYear(broken.w, 4);
    expect(broken.civ.mayorChallenger?.cause).toBe('promise');

    const angry = campaignTown();
    angry.civ.factions!.ecologists.approval = 20;
    angry.civ.mayorApproval = 10;
    stepMayorElectionAtPaceYear(angry.w, 4);
    expect(angry.civ.mayorChallenger?.cause).toBe('faction');
  });

  it('rival cities never raise challengers, and one from an old save is dropped', () => {
    const { w } = campaignTown();
    const rival = w.civs.find((c) => c.id !== w.chosenCivId)!;
    rival.population = 200;
    rival.factions = createInitialFactions(10);
    evaluateMayorApproval(w, rival, [], true);
    expect(rival.mayorChallenger ?? null).toBeNull();
    rival.mayorChallenger = generateOppositionChallenger(1, 3, 'clergy', 'Temples', 5);
    evaluateMayorApproval(w, rival, [], true);
    expect(rival.mayorChallenger).toBeNull();
  });

  it('the cause survives a save round-trip, and old saves read as a faction grievance', () => {
    const { w, civ } = campaignTown();
    civ.mayorChallenger = generateOppositionChallenger(1, 3, 'merchants', 'Off-track', 7, 'promise');
    expect(WorldState.deserialize(w.serialize()).getChosenCiv().mayorChallenger?.cause).toBe('promise');
    const copy = new WorldState();
    copy.restoreFromSnapshot(w.toSnapshot());
    expect(copy.getChosenCiv().mayorChallenger?.cause).toBe('promise');

    const raw = JSON.parse(w.serialize());
    delete raw.civs[0].mayorChallenger.cause;
    expect(WorldState.deserialize(JSON.stringify(raw)).getChosenCiv().mayorChallenger?.cause).toBe('faction');
  });
});
