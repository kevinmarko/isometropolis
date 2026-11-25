/**
 * Vitest setup: two projects so the quick subset can run on its own.
 *
 *   npm test           -> both projects (the full suite, unchanged coverage)
 *   npm run test:fast  -> only `fast` (everything except HEAVY_TESTS), target < ~25 s
 *
 * A test file is "heavy" when it builds whole worlds, runs long simulations or meshes the full map. New test files
 * land in `fast` automatically; if one takes more than a few seconds, add it to HEAVY_TESTS.
 * Timings below are summed per-test durations from a full run (4 workers) on 2026-11-25.
 */
import { availableParallelism } from 'node:os';
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

/**
 * At most 4 workers, and never more than the CPUs this process may use. Many tests are long synchronous loops; with
 * more workers than cores each one runs several times slower. On GitHub's 2-vCPU runner, 4 workers made one file block
 * its worker for over 60 s, which trips vitest's worker RPC timeout ("Timeout calling onTaskUpdate") even though every
 * test passed. Capping workers only made that less likely (it still happened with 4 workers on 4 CPUs); the
 * `setupFiles` hook below removes the cause by letting the worker's event loop turn between tests. Set here rather than as a --maxWorkers flag so the scripts and CI share one value (vitest rejects a
 * repeated --maxWorkers, so a flag in package.json could not be overridden).
 */
const MAX_WORKERS = Math.max(1, Math.min(4, availableParallelism()));

export const HEAVY_TESTS = [
  'src/__tests__/e2e_expansion.test.ts', // ~100 s, 214 tests: tiered end-to-end workloads
  'src/__tests__/simulation.test.ts', // ~85 s: full civ simulation runs
  'src/__tests__/render3d_e2e_matrix.test.ts', // ~45 s: every structure through the 3D builders
  'src/__tests__/render3d_tier5_adversarial.test.ts', // ~35 s
  'src/__tests__/r1_r3_r5_regressions.test.ts', // ~14 s
  'src/__tests__/simulation_expansion.test.ts', // ~11 s
  'src/__tests__/expansionFeatures.test.ts', // ~10 s
  'src/__tests__/perfBudget.test.ts', // ~10 s: meshes the whole showcase map
  'src/__tests__/tier5_adversarial.test.ts', // ~9 s
];

const ALL_TESTS = ['src/**/*.test.ts'];

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      maxWorkers: MAX_WORKERS,
      // Yields the worker's event loop before every test, so long files of synchronous tests cannot starve vitest's
      // worker RPC past its 60 s timeout (see the file for the mechanism).
      setupFiles: ['src/__tests__/setup/yieldEventLoop.ts'],
      projects: [
        {
          extends: true,
          test: { name: 'fast', include: ALL_TESTS, exclude: ['**/node_modules/**', ...HEAVY_TESTS] },
        },
        {
          extends: true,
          test: { name: 'heavy', include: HEAVY_TESTS },
        },
      ],
    },
  })
);
