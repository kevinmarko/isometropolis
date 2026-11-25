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
import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.ts';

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
  'src/__tests__/buildingVariety.test.ts', // ~25 s: sweeps every AD5 building / civic variant for z-fighting and bounds
];

const ALL_TESTS = ['src/**/*.test.ts'];

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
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
