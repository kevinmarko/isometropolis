/**
 * Dedicated Web Worker entry point for chunk geometry builds.
 *
 * Bundled by Vite via `new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' })`.
 */
import { ChunkWorkerEngine } from './chunkWorkerEngine.ts';
import type { WorkerInMessage, WorkerOutMessage } from './protocol.ts';

interface DedicatedWorkerScopeLike {
  onmessage: ((ev: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage(message: WorkerOutMessage, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as DedicatedWorkerScopeLike;
const engine = new ChunkWorkerEngine();

workerScope.onmessage = (ev: MessageEvent<WorkerInMessage>): void => {
  const outcome = engine.handleMessage(ev.data);
  if (outcome) {
    workerScope.postMessage(outcome.message, outcome.transfer);
  }
};
