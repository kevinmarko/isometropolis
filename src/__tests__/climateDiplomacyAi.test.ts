import { beforeEach, describe, expect, it } from 'vitest';
import type { BilateralStanding, Civilization, CivicDilemma, SeaLevelReport } from '../types.ts';
import { stepAiClimateWorks, wantsCleanPower } from '../sim/aiClimateWorks.ts';
import { chooseAiBuild, createEmptyCounts } from '../sim/civAi.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import {
  CLIMATE_DIPLOMACY,
  climateOfferFrom,
  refreshClimateOffer,
  stepClimateDiplomacyTick,
  willAcceptClimateAccord,
} from '../sim/climateDiplomacy.ts';
import { CLIMATE_ACCORD, accordLimit, climateAllowance, pledgeStatus } from '../sim/climatePledge.ts';
import { getStandingWith, stepDiplomacyAndCompetitionTick, toggleClimateAccordBetween } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
import { cachedWorldFromKey } from './helpers/fastWorldClone.ts';
import { raiseCouncilQuestion } from '../sim/world/worldTick.ts';
import { aiPowerBuildWanted } from '../sim/utilities/power.ts';

/** A world with the player and two rivals at peace. Carbon is set by hand: these tests never run the sea step. */
let w: WorldState;
let me: Civilization;
let azurea: Civilization;
let sylvan: Civilization;

function setCarbon(nets: Record<number, number>, exposedCoast = 0): void {
  const byCiv: NonNullable<SeaLevelReport['byCiv']> = {};
  for (const c of w.civs) {
    const net = nets[c.id] ?? 0;
    byCiv[c.id] = {
      civId: c.id,
      civName: c.name,
      grossCarbon: Math.max(0, net),
      sequestration: 0,
      netCarbonPerTick: net,
      fossilEmitters: 0,
      zeroCarbonGenerators: 0,
      sequestrationSites: 0,
      climateAccordActive: false,
      shieldedCoastalTiles: 0,
      vulnerableCoastalTiles: exposedCoast,
      topEmitters: [],
    };
  }
  w.seaLevelReport = { ...(w.seaLevelReport as SeaLevelReport), byCiv };
}

function trust(a: Civilization, b: Civilization, level: number): void {
  (a.diplomacyStandings ??= {})[b.id] = { ...getStandingWith(a, b.id), trust: level };
  (b.diplomacyStandings ??= {})[a.id] = { ...getStandingWith(b, a.id), trust: level };
}

const st = (a: Civilization, b: Civilization): BilateralStanding => a.diplomacyStandings![b.id];
const news = (): string => w.chronicle.map((c) => c.text).join('\n');

/** Runs only the climate talks for `ticks` ticks. */
function talk(ticks: number, each?: () => void): void {
  for (let i = 0; i < ticks; i++) {
    w.totalTicks++;
    each?.();
    stepClimateDiplomacyTick(w);
  }
}

beforeEach(() => {
  w = cachedWorldFromKey('climateDiplomacyAi:living_pantheon:1', () => new WorldState('living_pantheon', 1));
  me = w.getChosenCiv();
  [azurea, sylvan] = w.civs.filter((c) => c.id !== me.id);
  azurea.doctrine = 'peaceful';
  sylvan.doctrine = 'balanced';
  for (const c of w.civs) for (const o of w.civs) if (c !== o) c.relations[o.id] = 'neutral';
  trust(me, azurea, 50);
  trust(me, sylvan, 50);
  trust(azurea, sylvan, 50);
  setCarbon({});
});

describe('offers', () => {
  it('a green peaceful rival offers an accord to a trusted neighbour', () => {
    setCarbon({ [me.id]: 6, [azurea.id]: 4, [sylvan.id]: 5 });
    w.seaLevelCm = CLIMATE_DIPLOMACY.rivalsTalkSeaCm;
    talk(300);
    expect(st(azurea, sylvan).climateAccordActive, 'at 50 trust nobody asks').toBeFalsy();
    expect(climateOfferFrom(w, azurea.id)).toBeUndefined();

    trust(azurea, sylvan, 80);
    trust(me, azurea, 80);
    talk(130, () => {
      if (climateOfferFrom(w, azurea.id)) expect(st(me, azurea).climateAccordActive, 'never signs for the player').toBeFalsy();
    });
    expect(st(azurea, sylvan).climateAccordActive).toBe(true);
    expect(st(sylvan, azurea).climateAccordActive).toBe(true);
    expect(st(me, azurea).climateAccordActive).toBeFalsy();
    expect(news()).toContain(`${azurea.name} offers you a Climate Accord`);
  });

  it('rivals leave it to the player until king tides come', () => {
    setCarbon({ [me.id]: 6, [azurea.id]: 40, [sylvan.id]: 50 });
    trust(azurea, sylvan, 90);
    trust(me, azurea, 90);
    w.seaLevelCm = CLIMATE_DIPLOMACY.rivalsTalkSeaCm - 1;
    talk(200);
    expect(st(azurea, sylvan).climateAccordActive).toBeFalsy();
    expect(news()).toContain(`${azurea.name} offers you a Climate Accord`);
  });

  it('asks nobody while there is nothing to cut', () => {
    setCarbon({ [me.id]: 0.5, [azurea.id]: -2, [sylvan.id]: 1 });
    w.seaLevelCm = 90;
    trust(azurea, sylvan, 90);
    trust(me, azurea, 90);
    talk(400);
    expect(st(azurea, sylvan).climateAccordActive).toBeFalsy();
    expect(climateOfferFrom(w, azurea.id)).toBeUndefined();
  });

  function waitForOffer(): CivicDilemma {
    setCarbon({ [me.id]: 6, [azurea.id]: 4 });
    trust(me, azurea, 80);
    for (let i = 0; i < 600 && !climateOfferFrom(w, azurea.id); i++) talk(1);
    const offer = climateOfferFrom(w, azurea.id);
    expect(offer).toBeDefined();
    return offer!;
  }

  it('the player signs or declines on the council card, and an unanswered offer lapses', () => {
    const offer = waitForOffer();
    expect(offer.description).toContain('30%');
    expect(w.resolveCivicDilemma(offer.id, 'decline_climate_offer')).toBe(true);
    expect(st(me, azurea).climateAccordActive).toBeFalsy();
    talk(CLIMATE_DIPLOMACY.offerCooldownTicks - 10);
    expect(climateOfferFrom(w, azurea.id), 'no nagging').toBeUndefined();

    const second = waitForOffer();
    talk(CLIMATE_DIPLOMACY.offerOpenTicks + 10);
    expect(w.pendingDilemmas.some((d) => d.id === second.id)).toBe(false);
    expect(w.activeDilemma?.id).not.toBe(second.id);
    expect(st(me, azurea).climateAccordActive).toBeFalsy();

    const third = waitForOffer();
    expect(w.resolveCivicDilemma(third.id, 'accept_climate_offer')).toBe(true);
    expect(st(me, azurea).climateAccordActive).toBe(true);
    expect(st(me, azurea).climateAccordBaseline).toBe(6);
    expect(st(azurea, me).climateAccordBaseline).toBe(4);
  });

  it('an offer from the last rival is taken back once that rival is gone', () => {
    const offer = waitForOffer();
    azurea.isAlive = false;
    sylvan.isAlive = false;
    talk(1);
    expect(w.pendingDilemmas.some((d) => d.id === offer.id)).toBe(false);
    expect(w.activeDilemma?.id).not.toBe(offer.id);
  });

  /** The game is paused (no tick withdraws the offer), something changes, then the player presses Sign. */
  const stale: Array<[string, () => void, RegExp]> = [
    ['war', () => void (me.relations[azurea.id] = azurea.relations[me.id] = 'war'), /during war/],
    ['trust has fallen', () => trust(me, azurea, 30), /42\+ Trust/],
    ['a Trade Embargo', () => void w.togglePlayerTradeEmbargo(azurea.id), /trade between you is blocked/],
    ['a sanction', () => void (st(me, azurea).sanctionActive = true), /trade between you is blocked/],
    ['a cooldown', () => void (st(me, azurea).climateAccordCooldown = 30), /reopen in/],
    ['the rival falling', () => void (azurea.isAlive = false), /nobody to sign with/],
  ];
  it.each(stale)('Sign after %s signs nothing and says why', (_name, change, why) => {
    const offer = waitForOffer();
    change();
    const before = { trust: st(me, azurea).trust, embargo: st(me, azurea).playerEmbargoActive };
    expect(w.resolveCivicDilemma(offer.id, 'accept_climate_offer')).toBe(false);
    expect(st(me, azurea).climateAccordActive).toBeFalsy();
    expect(w.pendingDilemmas.some((d) => d.id === offer.id)).toBe(false);
    expect(w.activeDilemma?.id).not.toBe(offer.id);
    expect(w.resolvedDilemmaIds).not.toContain(offer.id);
    expect(news()).not.toContain('resolved "');
    expect(news()).toMatch(why);
    expect(st(me, azurea).trust, 'no signing bonus').toBe(before.trust);
    expect(st(me, azurea).playerEmbargoActive, 'the embargo stays').toBe(before.embargo);
  });

  it('the accord button does not get past an embargo just because an offer is open', () => {
    waitForOffer();
    expect(w.togglePlayerTradeEmbargo(azurea.id).active).toBe(true);
    const res = w.toggleClimateAccord(azurea.id);
    expect(res.ok).toBe(false);
    expect(res.message).toContain('trade between you is blocked');
    expect(st(me, azurea).climateAccordActive).toBeFalsy();
    expect(st(me, azurea).playerEmbargoActive).toBe(true);
  });

  it('an offer is rewritten from today\'s carbon when it is opened', () => {
    const offer = waitForOffer();
    expect(offer.description).toContain('your city +6.0');
    expect(offer.description).toContain('cuts smoke on both sides by 15% at once');
    setCarbon({ [me.id]: 20, [azurea.id]: 9 });
    const fresh = refreshClimateOffer(w, offer);
    expect(fresh.id, 'it lapses when it would have').toBe(offer.id);
    expect(fresh.description).toContain(`${azurea.name} makes +9.0 a tick, your city +20.0`);
    expect(fresh.choices[0].summary).toContain('get down to +14.0');
    expect(w.pendingDilemmas.find((d) => d.id === offer.id)?.description).toBe(fresh.description);
    expect(w.activeDilemma?.description).toBe(fresh.description);
  });

  it('the offer promises the 15% cut only to a side that does not have it yet', () => {
    const offer = waitForOffer();
    trust(me, sylvan, 80);
    expect(toggleClimateAccordBetween(w, me.id, sylvan.id).ok).toBe(true);
    let text = refreshClimateOffer(w, offer).description;
    expect(text).not.toContain('both sides');
    expect(text).toContain(`cuts ${azurea.name}'s smoke by 15% at once`);
    expect(text).toContain('your city already has that cut');

    st(azurea, sylvan).climateAccordActive = true;
    text = refreshClimateOffer(w, offer).description;
    expect(text).toContain('Both cities already have the 15% smoke cut');
    expect(text).not.toContain('at once');

    st(me, sylvan).climateAccordActive = false;
    text = refreshClimateOffer(w, offer).description;
    expect(text).toContain("cuts your city's smoke by 15% at once");
  });

  it('an open offer does not hold back the council', () => {
    waitForOffer();
    const crisis = { id: 'x', kind: 'ordinance', title: 'Q', description: '', choices: [] } as CivicDilemma;
    raiseCouncilQuestion(w, crisis);
    expect(w.activeDilemma?.id).toBe('x');
  });

  it('no rivals, no work', () => {
    const solo = cachedWorldFromKey('climateDiplomacyAi:living_pantheon:1:norivals', () => new WorldState('living_pantheon', 1, false, { rivals: false }));
    const before = JSON.stringify([solo.civs[0].diplomacyStandings, solo.chronicle.length, solo.pendingDilemmas]);
    for (let i = 0; i < 200; i++) {
      solo.totalTicks++;
      stepClimateDiplomacyTick(solo);
    }
    expect(JSON.stringify([solo.civs[0].diplomacyStandings, solo.chronicle.length, solo.pendingDilemmas])).toBe(before);
  });
});

describe('answers', () => {
  it('a heavy polluter refuses and gives a reason', () => {
    setCarbon({ [me.id]: 2, [azurea.id]: 53 });
    trust(me, azurea, 60);
    const no = willAcceptClimateAccord(w, me, azurea);
    expect(no.accept).toBe(false);
    expect(no.reason).toContain('53');
    const pressed = w.toggleClimateAccord(azurea.id);
    expect(pressed.ok).toBe(false);
    expect(pressed.message).toBe(no.reason);
    expect(st(me, azurea).climateAccordActive).toBeFalsy();

    // Either pressure or real trust brings it round.
    st(me, azurea).carbonTariffActive = true;
    expect(willAcceptClimateAccord(w, me, azurea).accept).toBe(true);
    st(me, azurea).carbonTariffActive = false;
    trust(me, azurea, 80);
    expect(willAcceptClimateAccord(w, me, azurea).accept).toBe(true);
  });

  it('refuses war, low trust, blocked trade, and a city that broke its word', () => {
    setCarbon({ [me.id]: 2, [azurea.id]: 2 });
    trust(me, azurea, 60);
    expect(willAcceptClimateAccord(w, me, azurea).accept).toBe(true);
    trust(me, azurea, 30);
    expect(willAcceptClimateAccord(w, me, azurea).reason).toContain('42');
    trust(me, azurea, 60);
    st(me, azurea).sanctionActive = true;
    expect(willAcceptClimateAccord(w, me, azurea).accept).toBe(false);
    st(me, azurea).sanctionActive = false;
    st(me, azurea).climateAccordBrokenTick = w.totalTicks;
    expect(willAcceptClimateAccord(w, me, azurea).reason).toMatch(/did not keep/);
    st(me, azurea).climateAccordBrokenTick = undefined;
    me.relations[azurea.id] = azurea.relations[me.id] = 'war';
    expect(willAcceptClimateAccord(w, me, azurea).accept).toBe(false);
  });

  it('a much dirtier player is told to cut first', () => {
    setCarbon({ [me.id]: 40, [azurea.id]: 3 });
    trust(me, azurea, 60);
    expect(willAcceptClimateAccord(w, me, azurea).reason).toContain('your city');
  });
});

describe('promises', () => {
  it('asks for a deeper cut every year and always leaves a small city room', () => {
    expect(accordLimit(50, 10000, 0)).toBe(35);
    expect(accordLimit(50, 10000, CLIMATE_ACCORD.spanTicks * 2)).toBe(30);
    expect(accordLimit(50, 10000, CLIMATE_ACCORD.spanTicks * 9)).toBe(25);
    expect(accordLimit(2, 8000, CLIMATE_ACCORD.spanTicks * 9)).toBe(climateAllowance(8000));
    expect(climateAllowance(8000)).toBe(5);
  });

  function sign(nets: Record<number, number>): void {
    setCarbon(nets);
    trust(me, azurea, 80);
    expect(toggleClimateAccordBetween(w, me.id, azurea.id).ok).toBe(true);
  }

  it('breaking the target ends the accord after one warning', () => {
    sign({ [me.id]: 20, [azurea.id]: 20 });
    setCarbon({ [me.id]: 25, [azurea.id]: 5 });
    talk(CLIMATE_ACCORD.spanTicks - 4);
    expect(st(me, azurea).climateAccordWarnedTick, 'the first year is for building').toBeUndefined();
    expect(pledgeStatus(w, me, st(me, azurea))?.state).toBe('cutting');

    talk(10);
    expect(st(me, azurea).climateAccordWarnedTick).toBeGreaterThan(0);
    expect(st(azurea, me).climateAccordWarnedTick, 'the side that keeps its word is not warned').toBeUndefined();
    expect(pledgeStatus(w, me, st(me, azurea))?.state).toBe('warned');
    expect(news().match(/over your climate promise/g)).toHaveLength(1);
    expect(st(me, azurea).climateAccordActive).toBe(true);

    const before = st(me, azurea).trust;
    talk(CLIMATE_ACCORD.warningTicks + 6);
    expect(st(me, azurea).climateAccordActive).toBe(false);
    expect(st(azurea, me).climateAccordActive).toBe(false);
    expect(st(me, azurea).trust).toBeLessThan(before - 5);
    expect(st(me, azurea).climateAccordBrokenTick).toBeGreaterThan(0);
    expect(st(azurea, me).climateAccordBrokenTick).toBeUndefined();
    expect(st(me, azurea).climateAccordCooldown).toBeGreaterThan(12);
  });

  it('getting back under the limit in time clears the warning', () => {
    sign({ [me.id]: 20, [azurea.id]: 20 });
    setCarbon({ [me.id]: 25, [azurea.id]: 5 });
    talk(CLIMATE_ACCORD.spanTicks + 6);
    expect(st(me, azurea).climateAccordWarnedTick).toBeDefined();
    setCarbon({ [me.id]: 8, [azurea.id]: 5 });
    talk(CLIMATE_ACCORD.warningTicks * 2);
    expect(st(me, azurea).climateAccordActive).toBe(true);
    expect(st(me, azurea).climateAccordWarnedTick).toBeUndefined();
  });

  it('a broken promise keeps trust down for a while', () => {
    trust(me, azurea, 60);
    trust(me, sylvan, 60);
    st(me, azurea).climateAccordBrokenTick = w.totalTicks;
    for (let i = 0; i < 25; i++) stepDiplomacyAndCompetitionTick(w);
    expect(st(me, azurea).driverSummary).toContain('Broken Climate Promise');
    // Trust in the one that broke its word, not in the one that was let down.
    expect(st(me, azurea).trust).toBeLessThan(st(azurea, me).trust - 5);
  });

  it('standings survive save/load and old saves load', () => {
    sign({ [me.id]: 20, [azurea.id]: 12.5 });
    w.totalTicks += 7;
    st(me, azurea).climateAccordWarnedTick = w.totalTicks;
    st(azurea, me).climateOfferTick = 3;
    st(azurea, me).carbonTariffAnswerTick = 4;
    // The diplomacy tick rebuilds every standing by hand: nothing may fall out of it.
    stepDiplomacyAndCompetitionTick(w);
    const copy = WorldState.deserialize(w.serialize());
    const mine = copy.getCiv(me.id)!.diplomacyStandings![azurea.id];
    const theirs = copy.getCiv(azurea.id)!.diplomacyStandings![me.id];
    expect(mine.climateAccordBaseline).toBe(20);
    expect(mine.climateAccordSinceTick).toBe(w.totalTicks - 7);
    expect(mine.climateAccordWarnedTick).toBe(w.totalTicks);
    expect(theirs.climateAccordBaseline).toBe(12.5);
    expect(theirs.climateOfferTick).toBe(3);
    expect(theirs.carbonTariffAnswerTick).toBe(4);

    // An accord from before promises existed starts its count now, from today's carbon.
    for (const s of [st(me, azurea), st(azurea, me)]) {
      delete s.climateAccordSinceTick;
      delete s.climateAccordBaseline;
      delete s.climateAccordWarnedTick;
    }
    (st(me, azurea) as unknown as Record<string, unknown>).climateAccordBrokenTick = 'junk';
    const old = WorldState.deserialize(w.serialize());
    w = old;
    me = old.getCiv(me.id)!;
    azurea = old.getCiv(azurea.id)!;
    expect(st(me, azurea).climateAccordBrokenTick).toBeUndefined();
    setCarbon({ [me.id]: 30, [azurea.id]: 4 });
    talk(6);
    expect(st(me, azurea).climateAccordBaseline).toBe(30);
    expect(st(me, azurea).climateAccordActive).toBe(true);
    expect(st(me, azurea).climateAccordWarnedTick).toBeUndefined();
  });

  it('the world tick holds the talks', () => {
    sign({ [me.id]: 20, [azurea.id]: 12 });
    delete st(me, azurea).climateAccordBaseline;
    for (let i = 0; i < 3; i++) w.stepWorldTick();
    expect(st(me, azurea).climateAccordActive).toBe(true);
    expect(st(me, azurea).climateAccordBaseline).toBeTypeOf('number');
  });

  describe('walking out on a promise you are not keeping', () => {
    /** The player signed at 20 and still makes 25 after the first cut fell due. */
    function overLimit(ticks: number): void {
      sign({ [me.id]: 20, [azurea.id]: 20 });
      setCarbon({ [me.id]: 25, [azurea.id]: 5 });
      talk(ticks);
    }

    function cancelBreaks(): void {
      const before = st(me, azurea).trust;
      const res = w.toggleClimateAccord(azurea.id);
      expect(res.ok).toBe(true);
      expect(res.active).toBe(false);
      expect(res.message).toContain('broke');
      expect(before - st(me, azurea).trust).toBe(12);
      expect(st(me, azurea).climateAccordBrokenTick).toBe(w.totalTicks);
      expect(st(azurea, me).climateAccordBrokenTick).toBeUndefined();
      expect(st(me, azurea).climateAccordCooldown).toBe(48);
      // Twelve ticks on it is still too soon, and trust alone does not buy a way back.
      for (let i = 0; i < 60; i++) {
        w.totalTicks++;
        stepDiplomacyAndCompetitionTick(w);
      }
      trust(me, azurea, 90);
      expect(willAcceptClimateAccord(w, me, azurea).reason).toMatch(/did not keep/);
    }

    it('after the warning is a broken promise', () => {
      overLimit(CLIMATE_ACCORD.spanTicks + 6);
      expect(pledgeStatus(w, me, st(me, azurea))?.state).toBe('warned');
      cancelBreaks();
    });

    it('when the warning is about to come is one too', () => {
      overLimit(0);
      w.totalTicks += CLIMATE_ACCORD.spanTicks;
      expect(pledgeStatus(w, me, st(me, azurea))?.state).toBe('behind');
      cancelBreaks();
    });

    it('while there is still time to cut is an ordinary cancel', () => {
      overLimit(10);
      expect(pledgeStatus(w, me, st(me, azurea))?.state).toBe('cutting');
      const before = st(me, azurea).trust;
      expect(w.toggleClimateAccord(azurea.id).active).toBe(false);
      expect(before - st(me, azurea).trust).toBe(5);
      expect(st(me, azurea).climateAccordBrokenTick).toBeUndefined();
      expect(st(me, azurea).climateAccordCooldown).toBe(12);
    });

    it('when only the other side is over is no breach of yours', () => {
      sign({ [me.id]: 20, [azurea.id]: 20 });
      setCarbon({ [me.id]: 5, [azurea.id]: 25 });
      talk(CLIMATE_ACCORD.spanTicks + 6);
      expect(pledgeStatus(w, azurea, st(azurea, me))?.state).toBe('warned');
      expect(w.toggleClimateAccord(azurea.id).active).toBe(false);
      expect(st(me, azurea).climateAccordBrokenTick).toBeUndefined();
      expect(st(azurea, me).climateAccordBrokenTick).toBeUndefined();
    });
  });

  it('cancelling clears the promise', () => {
    sign({ [me.id]: 20, [azurea.id]: 12 });
    expect(toggleClimateAccordBetween(w, me.id, azurea.id).active).toBe(false);
    expect(st(me, azurea).climateAccordBaseline).toBeUndefined();
    expect(st(me, azurea).climateAccordSinceTick).toBeUndefined();
  });
});

describe('tariffs', () => {
  it('a tariffed rival may retaliate, never twice in the cooldown', () => {
    setCarbon({ [me.id]: 8, [sylvan.id]: 20 });
    let answered = 0;
    let decisions = 0;
    let decidedAt = -Infinity;
    for (let round = 0; round < 40; round++) {
      expect(w.toggleCarbonTariff(sylvan.id).active).toBe(true);
      talk(6);
      const on = Boolean(st(sylvan, me).carbonTariffActive);
      const at = st(sylvan, me).carbonTariffAnswerTick!;
      if (at !== decidedAt) {
        if (Number.isFinite(decidedAt)) expect(at - decidedAt).toBeGreaterThanOrEqual(CLIMATE_DIPLOMACY.tariffAnswerCooldownTicks);
        decidedAt = at;
        decisions++;
      }
      if (on) answered++;
      // Lifting the first tariff lifts the answer too.
      expect(w.toggleCarbonTariff(sylvan.id).active).toBe(false);
      talk(6);
      expect(st(sylvan, me).carbonTariffActive).toBeFalsy();
      talk(30);
    }
    // "May": it answers some of the times it thinks about it, and thinks about it once per cooldown.
    expect(answered).toBeGreaterThan(0);
    expect(answered).toBeLessThan(decisions);
  });

  it('a rival has nothing to answer with against a clean city', () => {
    setCarbon({ [me.id]: -1, [sylvan.id]: 20 });
    w.toggleCarbonTariff(sylvan.id);
    talk(400);
    expect(st(sylvan, me).carbonTariffActive).toBeFalsy();
  });
});

describe('a rival that signed really cuts', () => {
  /** Six coal plants on the rival's own land, far more power than it needs. */
  function coalTown(): { x: number; y: number }[] {
    const c = azurea.cities[0];
    const sites: { x: number; y: number }[] = [];
    for (let r = 2; r < 9 && sites.length < 6; r++) {
      for (let dx = -r; dx <= r && sites.length < 6; dx++) {
        const t = w.tiles[c.y + r]?.[c.x + dx];
        if (!t || t.structure !== 'none' || t.terrain === 'water' || t.terrain === 'deep_water') continue;
        Object.assign(t, { ownerCivId: azurea.id, structure: 'power_plant', buildProgress: 100, hp: 200, maxHp: 200, level: 1 });
        sites.push({ x: t.x, y: t.y });
      }
    }
    expect(sites).toHaveLength(6);
    Object.assign(azurea, { era: 3, gold: 5000, wood: 500, stone: 500, population: 2000 });
    azurea.utilityLedger = {
      power: { sources: [], supplyMw: 6 * 521, demandMw: 300, fuelGoldPerTick: 0 },
      water: { sources: [], supplyResidents: 0, demandResidents: 0, towerCount: 0, contaminatedPumps: 0 },
      sewage: { sources: [], capacityResidents: 0, demandResidents: 0, untreatedPct: 0 },
      waste: { sources: [], generatedPerTick: 0, disposalCapPerTick: 0, backlog: 0, landfills: [] },
    };
    return sites;
  }
  const owned = () => w.tiles.flat().filter((t) => t.ownerCivId === azurea.id && t.structure !== 'none');
  const work = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) {
      w.totalTicks++;
      stepAiClimateWorks(w, azurea, owned());
    }
  };

  it('swaps spare coal plants for wind on the same spot, and only while the accord holds', () => {
    const sites = coalTown();
    setCarbon({ [azurea.id]: 20 });
    work(60);
    expect(sites.every((s) => w.tiles[s.y][s.x].structure === 'power_plant'), 'no promise, no cuts').toBe(true);

    trust(me, azurea, 80);
    toggleClimateAccordBetween(w, me.id, azurea.id);
    work(100);
    const kinds = sites.map((s) => w.tiles[s.y][s.x].structure);
    expect(kinds.filter((k) => k === 'wind_turbine').length).toBeGreaterThanOrEqual(5);
    expect(azurea.gold).toBeLessThan(5000);
  });

  it('never shuts a plant the city still needs', () => {
    const sites = coalTown();
    azurea.utilityLedger!.power.demandMw = 6 * 521 * 0.95;
    setCarbon({ [azurea.id]: 20 });
    trust(me, azurea, 80);
    toggleClimateAccordBetween(w, me.id, azurea.id);
    work(100);
    expect(sites.every((s) => w.tiles[s.y][s.x].structure === 'power_plant')).toBe(true);
    // It asks the builder for clean power instead, one plant at a time.
    azurea.utilityLedger!.power.sources = [{ structure: 'power_plant', count: 6, output: 6 * 521 }];
    expect(wantsCleanPower(w, azurea, () => 0)).toBe(true);
    expect(wantsCleanPower(w, azurea, (k) => (k === 'solar_farm' ? 1 : 0))).toBe(false);
    azurea.utilityLedger!.power.demandMw = 300;
    expect(wantsCleanPower(w, azurea, () => 0), 'it can shut one already').toBe(false);
  });

  it('puts up no turbine before turbines are invented', () => {
    const sites = coalTown();
    azurea.era = 1;
    setCarbon({ [azurea.id]: 20 });
    trust(me, azurea, 80);
    toggleClimateAccordBetween(w, me.id, azurea.id);
    work(100);
    expect(sites.every((s) => w.tiles[s.y][s.x].structure === 'power_plant')).toBe(true);
    expect(azurea.gold).toBe(5000);
    azurea.utilityLedger!.power.sources = [{ structure: 'power_plant', count: 6, output: 6 * 521 }];
    azurea.utilityLedger!.power.demandMw = 6 * 521;
    expect(wantsCleanPower(w, azurea, () => 0), 'nor asks the builder for one').toBe(false);
  });

  it('the rescue for a city with no coal plant does not undo the swap to wind', () => {
    Object.assign(azurea, { era: 3, gold: 5000, population: 2000, housingCap: 90000 });
    const sys = { waterStageActive: false, wateredPct: 100, avgPollution: 0, poweredPct: 100 } as CitySystemsReport;
    const wish = (unfinished: Record<string, number> = {}, skip = new Set<'wind_turbine'>(), pending = {}) => {
      const stat = createEmptyCounts();
      stat.farms = 100;
      stat.unfinished = unfinished;
      return chooseAiBuild(w, azurea, stat, sys, 0, { computer: true, tick: 1, skip, pending });
    };
    expect(wish({ wind_turbine: 1 }), 'without a promise the rescue stands').toBe('power_plant');

    trust(me, azurea, 80);
    toggleClimateAccordBetween(w, me.id, azurea.id);
    expect(wish({ wind_turbine: 1 })).not.toBe('power_plant');
    expect(wish({ solar_farm: 1 })).not.toBe('power_plant');
    expect(wish({}, undefined, { wind_turbine: 1 })).not.toBe('power_plant');
    // With no power at all it still gets some: wind first, coal only when there is no room for wind.
    expect(wish()).toBe('wind_turbine');
    expect(wish({}, new Set(['wind_turbine']))).toBe('power_plant');
  });

  it('builds no new coal or gas plant while clean power can do the job', () => {
    azurea.gold = 5000;
    azurea.population = 9000;
    const want = (unfinished = {}, skip?: Set<never>, pledged = true) =>
      aiPowerBuildWanted(azurea, 3, 0, skip, {}, unfinished, true, pledged);
    // Without a promise it stacks coal while a clean plant goes up; with one it adds turbines instead.
    expect(want({ wind_turbine: 1 }, undefined, false)).toBe('power_plant');
    expect(want({ wind_turbine: 1 })).toBe('wind_turbine');
    expect(want()).toBe('nuclear_plant');
    expect(want({}, new Set(['nuclear_plant', 'solar_farm']) as Set<never>)).toBe('wind_turbine');
  });
});
