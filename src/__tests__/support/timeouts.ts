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
 * Tests that step the whole showcase metropolis (or a full world) for dozens of ticks: showcasePacing's shared
 * 120-tick showcase run, gridCrisesScale's ~84-tick season run and worldTensionPacing's 60-tick peaceful-builder
 * run. A showcase tick (`stepWorldTick` + `stepRealtime(1.35)`) costs ~0.28 s alone and roughly double that when 4
 * workers share the CPU; GitHub's 2-vCPU runner is slower again, so the full-suite job's 45 s default cannot hold
 * them. 240 s leaves headroom on slow machines while still catching a hang. These tests also await
 * yieldToEventLoop() each tick (support/eventLoop.ts), which keeps the worker RPC alive past 60 s.
 */
export const WORLD_SIM_TIMEOUT_MS = 240_000;
