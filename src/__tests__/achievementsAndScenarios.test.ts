import { describe, expect, it } from 'vitest';
import {
  ACHIEVEMENT_DEFS,
  evaluateAchievements,
  parseStoredAchievements,
  serializeStoredAchievements,
} from '../sim/achievements.ts';
import { WorldState } from '../sim/engine.ts';
import { SCENARIO_DEFS, SCENARIO_ORDER, evaluateScenarioProgress } from '../sim/scenarios.ts';

describe('Achievements & Challenge Scenarios', () => {
  it('evaluates unlocks deterministically and round-trips storage JSON safely', () => {
    const w = new WorldState();
    const civ = w.getChosenCiv();
    civ.population = 1200;
    civ.gold = 6000;
    civ.creditRating = 'AAA';
    civ.ordinances.seismic_code = true;
    civ.earthquakesSurvived = 1;

    const unlocked = new Map();
    const firstBatch = evaluateAchievements(w, unlocked, '2026-12-21T00:00:00Z');
    const ids = firstBatch.map((a) => a.id);
    expect(ids).toContain('first_metropolis');
    expect(ids).toContain('balanced_books');
    expect(ids).toContain('shake_it_off');

    for (const a of firstBatch) unlocked.set(a.id, a);
    // Re-evaluating should not duplicate already unlocked achievements
    expect(evaluateAchievements(w, unlocked)).toEqual([]);

    const json = serializeStoredAchievements(unlocked);
    const parsed = parseStoredAchievements(json);
    expect(parsed.size).toBe(unlocked.size);
    expect(parsed.get('shake_it_off')?.cityName).toBe(w.worldName);

    // Malformed storage resilience
    expect(parseStoredAchievements('{bad json').size).toBe(0);
    expect(parseStoredAchievements(JSON.stringify([{ id: 'unknown_id' }])).size).toBe(0);
    expect(ACHIEVEMENT_DEFS.length).toBeGreaterThanOrEqual(16);
  });

  it('initializes and evaluates seismic_faultline and affordability_crisis scenarios', () => {
    expect(SCENARIO_ORDER).toContain('seismic_faultline');
    expect(SCENARIO_ORDER).toContain('affordability_crisis');

    const wQuake = new WorldState();
    const scQuake = wQuake.startScenario('seismic_faultline');
    expect(scQuake.id).toBe('seismic_faultline');
    expect(scQuake.completed).toBe(false);
    expect(scQuake.objectives.some((o) => o.id === 'seismic_code')).toBe(true);
    expect(scQuake.objectives.some((o) => o.id === 'quakes')).toBe(true);

    const cQuake = wQuake.getChosenCiv();
    cQuake.residents = 800;
    cQuake.population = 800;
    cQuake.health = 85;
    cQuake.ordinances.seismic_code = true;
    cQuake.earthquakesSurvived = 1;
    evaluateScenarioProgress(wQuake);
    expect(wQuake.activeScenario?.completed).toBe(true);

    const wHome = new WorldState();
    const scHome = wHome.startScenario('affordability_crisis');
    expect(scHome.id).toBe('affordability_crisis');
    expect(scHome.completed).toBe(false);
    expect(wHome.getChosenCiv().homelessCount).toBeGreaterThan(0);
    expect(SCENARIO_DEFS.affordability_crisis.durationYears).toBe(8);
  });
});
