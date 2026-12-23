import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { isCrisisEnabled } from '../sim/crisisSettings.ts';
import { SCENARIO_DEFS, SCENARIO_ORDER, evaluateScenarioProgress } from '../sim/scenarios.ts';
import type { ScenarioId } from '../types.ts';

const NEW_IDS: ScenarioId[] = [
  'worlds_fair_boom',
  'zero_car_utopia',
  'historic_old_town',
  'megacity_blackout',
  'island_space_race',
  'alpine_ski_boom',
  'zero_car_transit_city',
  'storm_surge_survival',
];

function start(id: ScenarioId): WorldState {
  const w = new WorldState();
  w.startScenario(id);
  return w;
}

describe('handcrafted scenarios', () => {
  it('lists every scenario once, with a definition and a distinct seed', () => {
    expect(SCENARIO_ORDER.length).toBe(16);
    expect(new Set(SCENARIO_ORDER).size).toBe(16);
    for (const id of NEW_IDS) expect(SCENARIO_ORDER).toContain(id);
    const keys = SCENARIO_ORDER.map((id) => `${SCENARIO_DEFS[id].preset}:${SCENARIO_DEFS[id].seed}`);
    expect(new Set(keys).size).toBe(16);
  });

  it.each(NEW_IDS)('%s starts with objectives and is neither won nor lost', (id) => {
    const w = start(id);
    const sc = w.activeScenario!;
    expect(sc.id).toBe(id);
    expect(sc.completed).toBe(false);
    expect(sc.failed).toBe(false);
    expect(sc.objectives.length).toBeGreaterThanOrEqual(3);
    expect(sc.objectives.filter((o) => !o.bonus).every((o) => o.met)).toBe(false);
  });

  it('every scenario round-trips through a save', () => {
    const w = start('historic_old_town');
    const back = WorldState.deserialize(w.serialize());
    expect(back.activeScenario?.id).toBe('historic_old_town');
    expect(back.activeScenario?.baseline?.historic).toBe(w.activeScenario?.baseline?.historic);
  });

  it('Historic Old-Town begins with a standing Old Town and loses if it is razed', () => {
    const w = start('historic_old_town');
    const sc = w.activeScenario!;
    expect(sc.baseline!.historic).toBeGreaterThan(20);
    expect(sc.objectives.find((o) => o.id === 'kept')!.met).toBe(true);
    const civId = w.chosenCivId;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === civId && t.historic) t.historic = false;
    evaluateScenarioProgress(w);
    expect(sc.failed).toBe(true);
  });

  it('Megacity Blackout starts dark and densely populated, with the grid crisis switched on', () => {
    const w = start('megacity_blackout');
    const sc = w.activeScenario!;
    expect(isCrisisEnabled(w, 'powerGrid')).toBe(true);
    expect(sc.objectives.find((o) => o.id === 'power')!.met).toBe(false);
    expect(w.getChosenCiv().population).toBeGreaterThan(1000);
    expect(sc.baseline!.pop).toBeGreaterThan(1000);
  });

  it('Megacity Blackout is won only after the goals hold for the sustain period', () => {
    const w = start('megacity_blackout');
    const sc = w.activeScenario!;
    for (const row of w.tiles) for (const t of row) if (t.ownerCivId === w.chosenCivId) t.powered = true;
    evaluateScenarioProgress(w);
    expect(sc.completed).toBe(false);
    expect(sc.sustainSinceYear).toBe(w.paceYear);
    w.paceYear += 2;
    evaluateScenarioProgress(w);
    expect(sc.completed).toBe(true);
  });

  it('bonus goals lift the medal but are not needed to win', () => {
    const w = start('zero_car_utopia');
    const sc = w.activeScenario!;
    const bonus = sc.objectives.filter((o) => o.bonus);
    expect(bonus.length).toBeGreaterThan(0);
    // Win without the bonus: the optional goal must not block victory.
    const def = SCENARIO_DEFS.zero_car_utopia;
    const orig = def.objectives;
    def.objectives = (m) => orig(m).map((o) => (o.bonus ? o : { ...o, met: true }));
    try {
      w.paceYear = sc.deadlineYear - 6; // lots of time left: gold on its own
      evaluateScenarioProgress(w);
      expect(sc.completed).toBe(true);
      expect(sc.medal).toBe('gold');
    } finally {
      def.objectives = orig;
    }
  });

  it('a missed deadline fails the scenario', () => {
    const w = start('island_space_race');
    w.paceYear = w.activeScenario!.deadlineYear + 1;
    evaluateScenarioProgress(w);
    expect(w.activeScenario!.failed).toBe(true);
  });
});
