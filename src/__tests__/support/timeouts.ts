/**
 * Per-test timeouts for the few tests that are slow by design.
 *
 * The suite-wide default is `testTimeout` in vitest.config.ts (60 s, or TEST_TIMEOUT_MS). A timeout given as the
 * third argument of `it()` always overrides it, so only give one that is longer than the default: a shorter one makes
 * that test stricter than its neighbours, and these stay fixed even when CI raises the default.
 */

/**
 * Tests that run every builder over every chunk of the showcase map (perfBudget, the render3d e2e matrix Tier 4
 * build, render3d tier-5 T5-01 and T5-07). The chunk builds take ~10-12 s alone and ~12-14 s when 4 workers share
 * 4 cores, which made them flaky against the old 15 s default; GitHub's 2-vCPU runner is ~2.2x slower again (~27 s).
 * 60 s keeps headroom for slower machines while still catching a hang.
 */
export const WHOLE_MAP_BUILD_TIMEOUT_MS = 60_000;

/**
 * Tests that step the whole showcase world (or a full new world) for 40-130 ticks with every system on: AI rivalry
 * grace, warfare pacing, world tension and the grid / water crises at city scale (the `*.showcase.test.ts` files),
 * plus the whole-map tree-vs-stream check, which builds every showcase chunk's vegetation four times.
 * They take ~20-80 s locally and ~2.2x that on GitHub's 2-vCPU runner (up to ~175 s), far over the default.
 * 300 s keeps headroom while still catching a hang.
 */
export const SHOWCASE_SIM_TIMEOUT_MS = 300_000;

/**
 * Tests that mesh every SimCity 3000 collectible archetype (sc3kZoningAndVariety) across eras, levels, lot sizes and
 * themes and check every triangle pair for z-fighting. ~20 s locally, ~45-55 s on GitHub's 2-vCPU runner, which
 * overran the 45 s CI default. 120 s keeps headroom while still catching a hang.
 */
export const ARCHETYPE_SWEEP_TIMEOUT_MS = 120_000;

/**
 * Tests that call `applyToolToTiles` dozens of times on a full-size world (tourismArchaeology F6 regression: 31 calls).
 * Every call snapshots the whole map for undo history and diffs it afterwards (`captureForEdit` ~45 ms plus
 * `diffSinceCapture` ~340 ms), so each call costs ~0.35 s even for a single tile: ~9-10 s alone, over the 15 s default
 * on 4 busy workers, and ~2.2x that on GitHub's 2-vCPU runner (~22 s). 45 s keeps headroom while staying well under
 * vitest's 60 s worker RPC limit and still catching a hang.
 */
export const BULK_TOOL_EDIT_TIMEOUT_MS = 45_000;

/**
 * Tests that step one or two full-map worlds for 20-60 macro ticks (e.g. zoned-strip density demand comparisons in
 * densityDemand.test.ts, rival AI build runs in huntingLodge.test.ts). Under 4-worker parallel contention a single
 * 25-60 tick test takes ~10-25 s locally (~22-55 s on GitHub's 2-vCPU runner), tripping the 15 s default timeout.
 * Pair with `yieldToEventLoop()` inside tick loops so vitest's 60 s worker RPC timeout cannot fire mid-test.
 */
export const MULTI_TICK_SIM_TIMEOUT_MS = 120_000;
