/**
 * Dedicated Web Worker entry point for off-main-thread macro ticks (`WorldState.stepWorldTick`).
 */
import { SimWorkerEngine } from './simWorkerEngine.ts';
import type { SimWorkerInMessage, SimWorkerOutMessage } from './simProtocol.ts';

interface DedicatedWorkerScopeLike {
  onmessage: ((ev: MessageEvent<SimWorkerInMessage>) => void) | null;
  postMessage(message: SimWorkerOutMessage, transfer?: Transferable[]): void;
}

const ctx = self as unknown as DedicatedWorkerScopeLike;
const engine = new SimWorkerEngine();

ctx.onmessage = (ev: MessageEvent<SimWorkerInMessage>) => {
  const outcome = engine.handleMessage(ev.data);
  if (!outcome) return;
  ctx.postMessage(outcome.message, outcome.transfer);
};
