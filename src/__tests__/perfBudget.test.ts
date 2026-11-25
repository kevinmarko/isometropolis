import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { formatSceneBudget, measureSceneBudget } from '../render3d/perf/sceneBudget.ts';
import { WHOLE_MAP_BUILD_TIMEOUT_MS } from './support/timeouts.ts';


describe('scene triangle budget', () => {
  // Meshes every chunk of the showcase map (~10-12 s); see support/timeouts.ts.
  it('measures', () => {
    const state = createShowcaseMetropolis();
    const b = measureSceneBudget(state);
    console.log(formatSceneBudget(b));
    expect(b.near).toBeGreaterThan(0);
  }, WHOLE_MAP_BUILD_TIMEOUT_MS);
});
