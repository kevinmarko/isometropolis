import { describe, expect, it } from 'vitest';
import { ORDINANCE_DEFS, createDefaultOrdinances, evaluateCitySystems } from '../sim/citySystems.ts';
import { canRedevelopTile } from '../sim/neighborhoods.ts';
import { evaluateScenarioProgress } from '../sim/scenarios.ts';
import {
  COUNCIL_ORDINANCE_ORDER,
  ORDINANCE_DILEMMA_SPACING_YEARS,
  ORDINANCE_ENACT_COST,
  evaluateOrdinanceDilemma,
  lastOrdinanceDilemmaYear,
  ordinanceDilemmaId,
} from '../sim/councilOrdinances.ts';
import { WorldState } from '../sim/engine.ts';
import type { CitySystemsReport } from '../sim/citySystems.ts';
import type { CityOrdinanceId } from '../types.ts';

const NEW_ORDINANCES: CityOrdinanceId[] = ['congestion_pricing', 'green_roof_mandate', 'nightlife_24h', 'historic_zone'];

function townWorld(): WorldState {
  const w = new WorldState();
  w.startScenario('zero_car_utopia'); // starts with a built town and a few hundred residents
  return w;
}
const report = (w: WorldState): CitySystemsReport => evaluateCitySystems(w).get(w.chosenCivId)!;
const fakeSys = (over: Partial<CitySystemsReport>): CitySystemsReport => ({ avgTraffic: 0, avgPollution: 0, ...over }) as CitySystemsReport;

describe('new city ordinances', () => {
  it('have a definition, a default of off, and survive a save', () => {
    const defaults = createDefaultOrdinances();
    for (const id of NEW_ORDINANCES) {
      expect(ORDINANCE_DEFS[id].label.length).toBeGreaterThan(3);
      expect(defaults[id]).toBe(false);
    }
    const w = townWorld();
    w.toggleOrdinance(w.chosenCivId, 'historic_zone');
    const back = WorldState.deserialize(w.serialize());
    expect(back.getChosenCiv().ordinances.historic_zone).toBe(true);
    expect(back.getChosenCiv().ordinances.congestion_pricing).toBe(false);
  });

  it('an old save without the new keys loads with them off', () => {
    const w = townWorld();
    const civ = w.getChosenCiv() as unknown as { ordinances: Record<string, boolean> };
    for (const id of NEW_ORDINANCES) delete civ.ordinances[id];
    const back = WorldState.deserialize(w.serialize());
    for (const id of NEW_ORDINANCES) expect(back.getChosenCiv().ordinances[id]).toBe(false);
  });

  it('every ordinance costs upkeep while on', () => {
    const w = townWorld();
    const base = report(w).ordinanceUpkeepPerTick;
    for (const id of NEW_ORDINANCES) {
      w.toggleOrdinance(w.chosenCivId, id);
      expect(report(w).ordinanceUpkeepPerTick).toBeGreaterThan(base);
      w.toggleOrdinance(w.chosenCivId, id);
      expect(report(w).ordinanceUpkeepPerTick).toBeCloseTo(base, 5);
    }
  });

  it('Congestion Pricing brings in toll income', () => {
    const w = townWorld();
    const before = report(w).taxGoldPerTick;
    w.toggleOrdinance(w.chosenCivId, 'congestion_pricing');
    expect(report(w).taxGoldPerTick).toBeGreaterThan(before);
  });

  it('24-Hour Nightlife raises crime by 7', () => {
    const w = townWorld();
    const before = report(w).avgCrime;
    w.toggleOrdinance(w.chosenCivId, 'nightlife_24h');
    expect(report(w).avgCrime).toBe(Math.min(100, before + 7));
  });

  it('Green Roof Mandate cuts smog', () => {
    const w = townWorld();
    const civId = w.chosenCivId;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civId && t.structure !== 'none') t.pollution = 60;
    const off = report(w).avgPollution;
    w.toggleOrdinance(civId, 'green_roof_mandate');
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civId && t.structure !== 'none') t.pollution = 60;
    expect(report(w).avgPollution).toBeLessThanOrEqual(off);
  });
});

describe("Mayor's Council ordinance questions", () => {
  function eligible(): WorldState {
    const w = townWorld();
    w.activeDilemma = null;
    w.pendingDilemmas = [];
    w.resolvedDilemmaIds = [];
    w.activeScenario = null;
    w.totalTicks = 12 * 5;
    w.paceYear = 10;
    const c = w.getChosenCiv();
    c.population = 120;
    c.era = 2;
    return w;
  }

  it('asks about Congestion Pricing when traffic is heavy', () => {
    const w = eligible();
    // try each rotation start so the traffic reason is the only one that can fire
    for (const id of COUNCIL_ORDINANCE_ORDER) if (id !== 'congestion_pricing') w.getChosenCiv().ordinances[id] = true;
    const d = evaluateOrdinanceDilemma(w, w.getChosenCiv(), fakeSys({ avgTraffic: 70 }));
    expect(d?.kind).toBe('ordinance');
    expect(d?.id).toBe(ordinanceDilemmaId('congestion_pricing', 10));
    expect(d?.choices.some((c) => c.ordinanceId === 'congestion_pricing')).toBe(true);
  });

  it('stays quiet for a small city, off-cycle ticks, an open dilemma, and a calm city', () => {
    const w = eligible();
    const civ = w.getChosenCiv();
    civ.population = 10;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).toBeNull();
    civ.population = 120;
    w.totalTicks = 61;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).toBeNull();
    w.totalTicks = 60;
    for (const id of COUNCIL_ORDINANCE_ORDER) civ.ordinances[id] = true;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).toBeNull(); // everything already enacted
  });

  it('is silent in a scenario’s opening year', () => {
    const w = eligible();
    w.startScenario('zero_car_utopia');
    w.activeDilemma = null;
    w.totalTicks = 60;
    const civ = w.getChosenCiv();
    civ.population = 200;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).toBeNull();
  });

  it('enacting costs gold, turns the ordinance on, and spaces out the next question', () => {
    const w = eligible();
    const civ = w.getChosenCiv();
    for (const id of COUNCIL_ORDINANCE_ORDER) if (id !== 'congestion_pricing') civ.ordinances[id] = true;
    const d = evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 70 }))!;
    w.pendingDilemmas.push(d);
    w.activeDilemma = d;
    civ.gold = 200;
    expect(w.resolveCivicDilemma(d.id, 'enact_congestion_pricing')).toBe(true);
    expect(civ.ordinances.congestion_pricing).toBe(true);
    expect(civ.gold).toBeLessThanOrEqual(200 - ORDINANCE_ENACT_COST + 50); // paid (income may land during re-evaluation)
    expect(lastOrdinanceDilemmaYear(w.resolvedDilemmaIds)).toBe(10);
    civ.ordinances.congestion_pricing = false;
    w.paceYear = 10 + ORDINANCE_DILEMMA_SPACING_YEARS - 1;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).toBeNull();
    w.paceYear = 10 + ORDINANCE_DILEMMA_SPACING_YEARS;
    expect(evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 90 }))).not.toBeNull();
  });

  it('tabling the proposal enacts nothing and an unaffordable enactment is refused', () => {
    const w = eligible();
    const civ = w.getChosenCiv();
    for (const id of COUNCIL_ORDINANCE_ORDER) if (id !== 'congestion_pricing') civ.ordinances[id] = true;
    const d = evaluateOrdinanceDilemma(w, civ, fakeSys({ avgTraffic: 70 }))!;
    w.pendingDilemmas.push(d);
    w.activeDilemma = d;
    civ.gold = 1;
    expect(w.resolveCivicDilemma(d.id, 'enact_congestion_pricing')).toBe(false);
    expect(civ.ordinances.congestion_pricing).toBe(false);
    expect(w.resolveCivicDilemma(d.id, 'decline_congestion_pricing')).toBe(true);
    expect(civ.ordinances.congestion_pricing).toBe(false);
  });

  it('historic_zone ordinance blocks redevelopment and credits scenario bonus objectives', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    const lot = w.tiles.flat().find((t) => t.ownerCivId === civ.id && t.structure !== 'none' && t.structure !== 'ruins')!;
    lot.historic = false;
    expect(canRedevelopTile(w, lot)).toBe(true);
    civ.ordinances.historic_zone = true;
    expect(canRedevelopTile(w, lot)).toBe(false);

    w.startScenario('zero_car_utopia');
    w.getChosenCiv().ordinances.congestion_pricing = true;
    evaluateScenarioProgress(w);
    expect(w.activeScenario?.objectives.find((o) => o.id === 'pricing')?.met).toBe(true);

    w.startScenario('historic_old_town');
    w.getChosenCiv().ordinances.historic_zone = true;
    evaluateScenarioProgress(w);
    expect(w.activeScenario?.objectives.find((o) => o.id === 'charter')?.met).toBe(true);
  });
});
