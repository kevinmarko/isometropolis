/**
 * Per-test timeouts for the few tests that are slow by design.
 *
 * `npm test` passes `--testTimeout=15000`. A timeout given as the third argument of `it()` overrides that flag
 * (a `testTimeout` in vitest.config.ts would not, because CLI flags win over config).
 */

/**
 * Tests that run every builder over every chunk of the showcase map (perfBudget, the render3d e2e matrix Tier 4
 * build, render3d tier-5 T5-07). Each takes ~10-12 s alone and ~12-14 s when 4 workers share 4 cores, which made
 * them flaky against the 15 s default. 60 s keeps ~4x headroom for slower machines while still catching a hang.
 */
export const WHOLE_MAP_BUILD_TIMEOUT_MS = 60_000;
