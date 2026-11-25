import { describe, expect, it } from 'vitest';
import { createShowcaseMetropolis } from '../sim/showcaseCity.ts';
import { formatSceneBudget, measureSceneBudget } from '../render3d/perf/sceneBudget.ts';

/**
 * Builds every chunk of the showcase city, the same work the renderer does. About 11 s on one idle core
 * (roughly 7 s vegetation, 2 s terrain, 1 s city generation), so the 15 s global `--testTimeout` is too tight
 * once the parallel suite competes for CPU. The explicit timeout leaves room for a loaded 4-core machine.
 * Keep the test synchronous and well under 60 s: see src/test/vitestSetup.ts for vitest's worker RPC limit.
 */
const SCENE_BUDGET_TIMEOUT_MS = 90_000;

describe('scene triangle budget', () => {
  it(
    'measures',
    () => {
      const state = createShowcaseMetropolis();
      const b = measureSceneBudget(state);
      console.log(formatSceneBudget(b));
      expect(b.near).toBeGreaterThan(0);
    },
    SCENE_BUDGET_TIMEOUT_MS,
  );
});
