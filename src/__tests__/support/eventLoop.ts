/**
 * Yield to the worker's event loop from inside a long synchronous test.
 *
 * src/test/vitestSetup.ts already yields between tests, but its own comment names the gap this fills: it "cannot
 * help a single synchronous test that runs longer than 60 s by itself". Vitest's worker RPC (`onTaskUpdate`) has a
 * fixed 60 s reply timeout and the reply is only read when the event loop reaches its poll phase, so a test that
 * steps a whole city for a minute without returning to the loop makes the run exit 1 with
 * `[vitest-worker]: Timeout calling "onTaskUpdate"` even though every assertion passes.
 *
 * Await this inside such a loop (once per world tick is fine: it costs well under 1 ms). It waits for
 * `setImmediate` twice, like the setup hook, so the loop always passes through a fresh poll phase. The native
 * setImmediate is captured at load time so tests using vi.useFakeTimers() cannot turn it into a hang.
 */

// tsconfig only has browser libs (no @types/node), so declare the one Node global this needs (as vitestSetup.ts does).
declare const setImmediate: (callback: () => void) => unknown;
const realSetImmediate = setImmediate;

export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => realSetImmediate(() => realSetImmediate(resolve)));
}
