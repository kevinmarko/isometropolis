import { describe, expect, it } from 'vitest';
import { evaluateCitySystems, getLatestCitySystemsReport } from '../sim/citySystems.ts';
import { WorldState } from '../sim/engine.ts';
import { SIM_TEST_TIMEOUT_MS } from './support/timeouts.ts';

describe('History sample reuses the latest city-systems report', () => {
  it('returns the report of the latest pass from this tick or the previous one, and nothing older', () => {
    const world = new WorldState();
    const civId = world.chosenCivId;
    evaluateCitySystems(world, { reuseBorders: true });
    const report = getLatestCitySystemsReport(world, civId);
    expect(report).toBeDefined();

    // Tile changes since the pass do not matter (unlike getCachedCitySystems), age in world ticks does.
    world.markTileDirty?.(5, 5);
    expect(getLatestCitySystemsReport(world, civId)).toBe(report);
    world.totalTicks += 1;
    expect(getLatestCitySystemsReport(world, civId)).toBe(report);
    world.totalTicks += 1;
    expect(getLatestCitySystemsReport(world, civId)).toBeUndefined();
    // A restore to an earlier point in time (in place, same object) must not see the newer world's report.
    world.totalTicks -= 10;
    expect(getLatestCitySystemsReport(world, civId)).toBeUndefined();
  });

  it('a history sample records the previous tick\'s last report instead of evaluating again', () => {
    const world = new WorldState();
    const civId = world.chosenCivId;
    world.stepWorldTick();
    let checked = 0;
    for (let i = 0; i < 30; i++) {
      const pre = getLatestCitySystemsReport(world, civId);
      if (!pre) continue;
      // Sentinel no real evaluation produces: if the sample evaluated afresh it would record a real land value.
      pre.avgLandValue = -12345;
      const n = world.history.length;
      world.stepWorldTick();
      if (world.history.length === n) continue;
      expect(world.history[world.history.length - 1].landValue).toBe(-12345);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  }, SIM_TEST_TIMEOUT_MS);
});
