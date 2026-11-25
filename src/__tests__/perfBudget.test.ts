import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { formatSceneBudget, measureSceneBudget } from '../render3d/perf/sceneBudget.ts';

describe('scene triangle budget', () => {
  it('measures', () => {
    const state = createShowcaseMetropolis();
    const b = measureSceneBudget(state);
    console.log(formatSceneBudget(b));
    expect(b.near).toBeGreaterThan(0);
  }, 60_000); // whole-map measurement: ~11-17 s on a 4-core runner, over the suite's 15 s default under load
});
