/**
 * Let the vitest worker's event loop reach its poll phase, so pending worker RPC replies are read.
 *
 * src/test/vitestSetup.ts already does this between tests. That cannot help one synchronous test that runs longer
 * than vitest's fixed 60 s worker RPC timeout by itself: the expired `onTaskUpdate` call is then reported as an
 * unhandled "Timeout calling onTaskUpdate" error and the run exits 1, even though every test passed. The whole-showcase
 * sims in the `*.showcase.test.ts` files run 20-80 s locally (and ~2.2x that on CI), so they make their test `async`
 * and await this once per simulated tick. One tick is ~0.5 s of work and one yield is well under 1 ms, so the cost is
 * nothing. Two setImmediate hops, for the reason given in vitestSetup.ts. The native setImmediate is captured at load,
 * so vi.useFakeTimers() cannot turn this into a hang.
 */
// tsconfig has only browser libs (no @types/node), so declare the one Node global this needs.
declare const setImmediate: (callback: () => void) => unknown;
const realSetImmediate = setImmediate;

export function yieldToEventLoop(): Promise<void> {
  return new Promise<void>((resolve) => realSetImmediate(() => realSetImmediate(resolve)));
}
