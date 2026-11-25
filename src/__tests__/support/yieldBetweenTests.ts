/**
 * Global setup (vitest.config.ts `setupFiles`): give the worker's event loop one real turn after every test.
 *
 * Why: most tests here are synchronous. Between tests vitest only awaits already-resolved promises (microtasks), so
 * a file of many sync tests never reaches the event loop's I/O phase. The worker's RPC calls to the main process
 * (e.g. `onTaskUpdate`, sent when a test starts) arm a 60 s reply timer; if the worker stays busy for longer than
 * that, the reply sits unread in the IPC pipe and, because Node runs expired timers before reading I/O, the timer
 * fires first: "[vitest-worker]: Timeout calling "onTaskUpdate"". All tests still pass, but the run exits 1.
 * Measured before this hook: e2e_expansion.test.ts blocked its worker for 108 s straight (214 sync tests),
 * render3d_e2e_matrix.test.ts for 59 s. With a setImmediate after each test the longest stretch is the slowest
 * single test (~14 s). Cost: one event-loop turn per test (~610 in total), well under a millisecond each.
 *
 * Two hops: an immediate queued from inside another immediate always runs in the *next* loop iteration, so the
 * poll phase (where RPC replies are read) is guaranteed to run in between, whichever phase the tests ran from.
 * The native setImmediate is captured at load time so a test that calls vi.useFakeTimers() cannot turn this
 * hook into a hang. (Typed locally: the project's tsconfig is browser-only, without Node types.)
 */
import { afterEach } from 'vitest';

type SetImmediate = (callback: () => void) => unknown;
const realSetImmediate = (globalThis as unknown as { setImmediate: SetImmediate }).setImmediate;

afterEach(() => new Promise<void>((resolve) => realSetImmediate(() => realSetImmediate(resolve))));
