/**
 * Dedicated Web Worker entry point for chunk geometry builds.
 *
 * Bundled by Vite via `new Worker(new URL('./chunkWorker.ts', import.meta.url), { type: 'module' })`.
 */
import { requestCatalogPacks } from '../buildings/catalogLoader.ts';
import { ChunkWorkerEngine } from './chunkWorkerEngine.ts';
import type { WorkerInMessage, WorkerOutMessage } from './protocol.ts';

interface DedicatedWorkerScopeLike {
  onmessage: ((ev: MessageEvent<WorkerInMessage>) => void) | null;
  postMessage(message: WorkerOutMessage, transfer?: Transferable[]): void;
}

const workerScope = self as unknown as DedicatedWorkerScopeLike;
const engine = new ChunkWorkerEngine();
let pendingPacks: Promise<void> = Promise.resolve();

workerScope.onmessage = (ev: MessageEvent<WorkerInMessage>): void => {
  const msg = ev.data;
  if (msg.type === 'loadPacks') {
    pendingPacks = pendingPacks.then(() => requestCatalogPacks(msg.packs)).catch(() => {});
    return;
  }
  if (msg.type === 'build') {
    void pendingPacks.then(() => {
      const outcome = engine.handleMessage(msg);
      if (outcome) {
        workerScope.postMessage(outcome.message, outcome.transfer);
      }
    });
    return;
  }
  const outcome = engine.handleMessage(msg);
  if (outcome) {
    workerScope.postMessage(outcome.message, outcome.transfer);
  }
};
