import { describe, expect, it } from 'vitest';
import { WorldState } from '../sim/engine.ts';
import { SCENARIO_ORDER, evaluateScenarioProgress } from '../sim/scenarios.ts';
import { yieldToEventLoop } from './support/eventLoop.ts';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';

describe('Scenario launch sweep', () => {
  it(
    'launches every curated Scenario and evaluates completion medals',
    async () => {
      for (const sid of SCENARIO_ORDER) {
        const world = new WorldState();
        const sc = world.startScenario(sid);
        expect(sc.id).toBe(sid);
        expect(sc.objectives.length).toBeGreaterThanOrEqual(3);
        expect(world.activeScenario?.completed).toBe(false);
        await yieldToEventLoop();
      }

      const w = new WorldState();
      w.startScenario('caldera_recovery');
      const c = w.getChosenCiv();
      c.health = 92;
      c.population = 70;
      for (const row of w.tiles) {
        for (const t of row) {
          if (t.ownerCivId === c.id) t.pollution = 5;
        }
      }
      const evaluated = evaluateScenarioProgress(w);
      expect(evaluated?.completed).toBe(true);
      expect(evaluated?.medal).toBe('gold');
    },
    WHOLE_MAP_BUILD_TIMEOUT_MS
  );
});
