/**
 * Per-test timeouts for the few tests that are slow by design.
 *
 * The suite-wide default is `testTimeout` in vitest.config.ts (15 s, or TEST_TIMEOUT_MS). A timeout given as the
 * third argument of `it()` always overrides it, so these stay fixed even when CI raises the default.
 */

/**
 * Tests that run every builder over every chunk of the showcase map (perfBudget, the render3d e2e matrix Tier 4
 * build, render3d tier-5 T5-01 and T5-07). The chunk builds take ~10-12 s alone and ~12-14 s when 4 workers share
 * 4 cores, which made them flaky against the 15 s default; GitHub's 2-vCPU runner is ~2.2x slower again (~27 s).
 * 60 s keeps headroom for slower machines while still catching a hang.
 */
export const WHOLE_MAP_BUILD_TIMEOUT_MS = 60_000;

/**
 * Tests that step the whole showcase world (or a full new world) for 40-130 ticks with every system on: AI rivalry
 * grace, warfare pacing, world tension and the grid / water crises at city scale (the `*.showcase.test.ts` files),
 * plus the whole-map tree-vs-stream check, which builds every showcase chunk's vegetation four times.
 * They take ~20-80 s locally and ~2.2x that on GitHub's 2-vCPU runner (up to ~175 s), far over the 15 s default.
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
 * Tests that step a 256x256 world a few dozen times (or build several worlds, or mesh many buildings) without being
 * a whole-showcase sim. A macro tick costs ~100-170 ms (measured 2026-12-23; ~67 ms on 2026-11-29 on the same
 * machine), so these now take 4-20 s alone and up to ~30 s when 4 workers share 4 cores: over, or close to, the 15 s
 * default, and which one tipped over changed from run to run: the same test took 1.4x longer in its slowest of three
 * full runs than its fastest (median; 2.4x worst). So give one to any test that took more than ~7.5 s in any full run
 * (half the default). 60 s is twice the slowest of them and still catches a hang.
 */
export const SIM_TEST_TIMEOUT_MS = 60_000;

/**
 * Tests that run two whole-world sims side by side, or a whole showcase world past the unit cap (densityDemand's
 * clean-vs-smoky and rich-vs-bare strips, reviewFixS2Sim's express transit). ~7-10 s alone, up to ~25 s under a full
 * run on 4 cores, over the 15 s default. They also await `yieldToEventLoop()` once per tick, so 60 s here cannot trip
 * vitest's worker RPC timeout.
 */
export const BUSY_WORLD_SIM_TIMEOUT_MS = 60_000;
