import { beforeEach, describe, expect, it } from 'vitest';
import type { BilateralStanding, Civilization, CivicDilemma, SeaLevelReport } from '../types.ts';
import { stepAiClimateWorks, wantsCleanPower } from '../sim/aiClimateWorks.ts';
import {
  CLIMATE_DIPLOMACY,
  climateOfferFrom,
  stepClimateDiplomacyTick,
  willAcceptClimateAccord,
} from '../sim/climateDiplomacy.ts';
import { CLIMATE_ACCORD, accordLimit, climateAllowance, pledgeStatus } from '../sim/climatePledge.ts';
import { getStandingWith, stepDiplomacyAndCompetitionTick, toggleClimateAccordBetween } from '../sim/diplomacy.ts';
import { WorldState } from '../sim/engine.ts';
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
  w = new WorldState('living_pantheon', 1);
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

  it('an open offer does not hold back the council', () => {
    waitForOffer();
    const crisis = { id: 'x', kind: 'ordinance', title: 'Q', description: '', choices: [] } as CivicDilemma;
    (w as unknown as { raiseCouncilQuestion(q: CivicDilemma): void }).raiseCouncilQuestion(crisis);
    expect(w.activeDilemma?.id).toBe('x');
  });

  it('no rivals, no work', () => {
    const solo = new WorldState('living_pantheon', 1, false, { rivals: false });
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
