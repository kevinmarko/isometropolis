/**
 * Global vitest setup (wired up through `test.setupFiles` in vitest.config.ts).
 *
 * Why this exists: vitest workers talk to the main process over RPC (birpc). Every call, including the
 * `onTaskUpdate` progress reports the runner sends while tests run, has a fixed 60 s reply timeout. Vitest does
 * not expose that limit as an option. The reply only gets read when the worker's event loop reaches its poll
 * phase. Between tests the runner awaits only promises (microtasks), so a file full of CPU-bound synchronous
 * tests (simulation.test.ts, e2e_expansion.test.ts, render3d_*) can keep the loop from ever reaching poll. Once
 * the loop does turn, the timers phase runs before poll, so the expired 60 s timer fires first. Vitest then
 * reports an unhandled `[vitest-worker]: Timeout calling "onTaskUpdate"` error and exits 1, even when every
 * test passed. CPU contention from parallel workers stretches those blocked periods, which is why the error
 * looked intermittent.
 *
 * The fix: after each test, wait for `setImmediate` twice. Its callback runs in the "check" phase, which comes
 * after "poll", so the loop has to process pending RPC replies before the next test starts. (`setTimeout(0)`
 * would not be enough: it can resolve inside the same timers phase and skip poll.) The second hop covers tests
 * that were themselves started from a poll-phase callback: a single immediate would then fire in that same
 * iteration's check phase without a fresh poll, while an immediate queued from inside an immediate always runs in
 * the next iteration, after its poll phase. This adds well under 1 ms per test.
 *
 * The native setImmediate is captured when this file loads, before any test runs, so a test that calls
 * vi.useFakeTimers() (which replaces the global) cannot turn this hook into a hang.
 *
 * Limitation: this cannot help a single synchronous test, or a synchronous beforeAll / afterAll hook, that runs
 * longer than 60 s by itself (CI's 2-vCPU runner is ~2.2x slower than a dev machine, so budget ~25 s locally). Keep
 * each one well under that (the scene budget test in perfBudget.test.ts takes about 11 s alone), or make it async
 * and await yieldToEventLoop() (src/__tests__/support/eventLoop.ts) inside its loop, as the *.showcase.test.ts sims,
 * aiGrowth's 300-tick beforeAll, spatialSupplyChainOracle, crisisToggles and buildingVariety's sweeps do. Measured on
 * a 2-core machine before they yielded, those blocked the loop for 86, 68, 47 and 26 s; every other file stays under
 * 10 s.
 */
import { afterEach } from 'vitest';
import { CALENDAR_DEFAULTS, CLASSIC_YEAR_TICKS } from '../sim/calendar.ts';

// Calendar pacing (docs/features/calendar-pacing.md): the game defaults to a ~1 hour season cycle and a 96-tick
// (~2 min) gameplay year, but the existing tests were written against the old one-month-per-tick calendar (12 ticks
// = 1 year, a season every 3 ticks). Worlds built in tests get that classic season cycle and a 12-tick pace year
// unless a test asks otherwise; with them the simulation runs tick for tick as it did before calendar pacing.
// calendarPacing.test.ts and calendarDefault.showcase.test.ts cover the real defaults.
CALENDAR_DEFAULTS.yearLengthTicks = CLASSIC_YEAR_TICKS;
CALENDAR_DEFAULTS.paceYearTicks = 12;
// The player's stored Calendar Pace choice overrides every world's year length; tests never inherit one.
CALENDAR_DEFAULTS.playerYearLengthTicks = null;

// Vitest runs in Node, but tsconfig only has browser libs (there is no @types/node), so declare the one Node global this needs.
declare const setImmediate: (callback: () => void) => unknown;
const realSetImmediate = setImmediate;

afterEach(() => new Promise<void>((resolve) => realSetImmediate(() => realSetImmediate(resolve))));
