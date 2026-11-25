/**
 * Lets each test worker's event loop turn once before every test.
 *
 * Why: vitest's worker reports progress to the main process over birpc (`onTaskUpdate`) and arms a 60 s timer per
 * call. The runner moves from test to test with `await`, which only drains microtasks, so a file of synchronous,
 * CPU-heavy tests never returns to the event loop's I/O phase. The main process's reply then sits unread, and when the
 * loop finally turns, Node runs the timers phase before the I/O phase: the 60 s timer fires and the run fails with
 * "[vitest-worker]: Timeout calling onTaskUpdate" although every test passed. Measured: e2e_expansion.test.ts kept its
 * worker's loop blocked for ~68 s on a 4-CPU machine. Yielding a macrotask here bounds that block to one test.
 *
 * A zero-delay timeout is enough: between two tests the loop then completes an iteration, including its I/O (poll)
 * phase, where the reply is read. The real setTimeout is captured at load time, so tests that install fake timers
 * cannot make this hook hang.
 */
import { beforeEach } from 'vitest';

const realSetTimeout = globalThis.setTimeout;

beforeEach(() => new Promise<void>((resolve) => void realSetTimeout(resolve, 0)));
