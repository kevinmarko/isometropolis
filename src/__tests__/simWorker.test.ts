import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSimLoopController } from '../app/simLoopController.ts';
import { WorldState } from '../sim/engine.ts';
import { SimWorkerClient, isSimWorkerEnabled, setSimWorkerEnabled, type SimWorkerLike } from '../sim/worker/simWorkerClient.ts';
import { SimWorkerEngine } from '../sim/worker/simWorkerEngine.ts';
import type { SimWorkerInMessage, SimWorkerOutMessage } from '../sim/worker/simProtocol.ts';

function createInMemoryWorker(engine: SimWorkerEngine, opts?: { defer?: boolean; failOnTick?: boolean }): {
  worker: SimWorkerLike;
  flush: () => void;
} {
  const queue: SimWorkerInMessage[] = [];
  const worker: SimWorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage(msg: SimWorkerInMessage) {
      if (opts?.defer) {
        queue.push(msg);
        return;
      }
      deliver(msg);
    },
    terminate() {
      queue.length = 0;
    },
  };

  function deliver(msg: SimWorkerInMessage) {
    if (opts?.failOnTick && msg.type === 'tick') {
      worker.onmessage?.({
        data: {
          type: 'error',
          jobId: msg.jobId,
          generation: msg.generation,
          message: 'simulated worker failure',
        },
      } as MessageEvent<SimWorkerOutMessage>);
      return;
    }
    const out = engine.handleMessage(msg);
    if (out) {
      worker.onmessage?.({ data: structuredClone(out.message) } as MessageEvent<SimWorkerOutMessage>);
    }
  }

  return {
    worker,
    flush() {
      while (queue.length > 0) {
        deliver(queue.shift()!);
      }
    },
  };
}

function stableJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + v.map(stableJson).join(',') + ']';
  const rec = v as Record<string, unknown>;
  const keys = Object.keys(rec).sort();
  const parts: string[] = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    if (rec[k] !== undefined) parts.push(JSON.stringify(k) + ':' + stableJson(rec[k]));
  }
  return '{' + parts.join(',') + '}';
}

function hashWorld(w: WorldState): string {
  const s = stableJson(JSON.parse(w.serialize()));
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${s.length}:${h >>> 0}`;
}

describe('SimWorkerEngine & SimWorkerClient', () => {
  // Off in the game (see isSimWorkerEnabled); these tests keep the worker itself working until it is repaired.
  beforeAll(() => setSimWorkerEnabled(true));
  afterAll(() => setSimWorkerEnabled(undefined));

  it('matches synchronous WorldState.stepWorldTick bit-for-bit across multiple ticks', () => {
    const snap = new WorldState('living_pantheon', 2026).serialize();
    const syncWorld = WorldState.deserialize(snap);
    const workerWorld = WorldState.deserialize(snap);

    const engine = new SimWorkerEngine();
    const { worker } = createInMemoryWorker(engine);
    const client = new SimWorkerClient({ workerFactory: () => worker });

    expect(client.isAvailable()).toBe(true);
    for (let t = 0; t < 4; t++) {
      syncWorld.stepWorldTick();
      expect(client.requestTick(workerWorld)).toBe(true);
      const res = client.pollCompleted(workerWorld);
      expect(res).not.toBeNull();
    }

    expect(client.getStats().ticksOffloaded).toBe(4);
    expect(workerWorld.totalTicks).toBe(syncWorld.totalTicks);
    expect(hashWorld(workerWorld)).toBe(hashWorld(syncWorld));
    client.dispose();
  }, 60_000);

  it('discards stale in-flight results when invalidated mid-tick', () => {
    const world = new WorldState('living_pantheon', 2026);
    const engine = new SimWorkerEngine();
    const { worker, flush } = createInMemoryWorker(engine, { defer: true });
    const client = new SimWorkerClient({ workerFactory: () => worker });

    expect(client.requestTick(world)).toBe(true);
    expect(client.isTickInFlight()).toBe(true);

    // Player edits world before worker finishes -> invalidates generation
    client.invalidate();
    expect(client.isTickInFlight()).toBe(false);

    // Stale worker result arrives and must be discarded
    flush();
    expect(client.pollCompleted(world)).toBeNull();
    expect(client.getStats().staleDrops).toBeGreaterThanOrEqual(1);
    expect(client.getStats().ticksOffloaded).toBe(0);
    expect(world.totalTicks).toBe(0);
    client.dispose();
  }, 60_000);

  it('falls back cleanly when the worker reports an error', () => {
    const world = new WorldState('living_pantheon', 2026);
    const engine = new SimWorkerEngine();
    const { worker } = createInMemoryWorker(engine, { failOnTick: true });
    const client = new SimWorkerClient({ workerFactory: () => worker });

    expect(client.isAvailable()).toBe(true);
    client.requestTick(world);
    expect(client.isAvailable()).toBe(false);
    expect(client.getStats().lastError).toBe('simulated worker failure');
    client.dispose();
  }, 60_000);
});

describe('the world tick in the game loop', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('stays on the main thread unless asked, so a choice made between ticks is still there after the next one', () => {
    // A browser that has Web Workers, like the player's.
    vi.stubGlobal(
      'Worker',
      class {
        constructor() {
          return createInMemoryWorker(new SimWorkerEngine()).worker;
        }
      }
    );

    const world = new WorldState('living_pantheon', 2026);
    const loop = createSimLoopController({ getState: () => world, onTickCompleted: () => {} });
    let macroAccum = 0;
    const runTicks = (n: number): void => {
      const until = world.totalTicks + n;
      for (let frame = 0; frame < 2000 && world.totalTicks < until; frame++) {
        macroAccum = loop.advanceRunning({
          simDt: 0.05,
          dt: 0.05,
          unitDt: 0.05,
          daySpeed: 1,
          tickDuration: 1.35,
          macroAccum: macroAccum + 0.05,
          canStartMacroTick: true,
        }).macroAccum;
      }
      expect(world.totalTicks).toBeGreaterThanOrEqual(until);
    };

    runTicks(2);
    loop.settleWorldTick();
    const autoBuild = !world.getChosenCiv().autoBuild;
    world.getChosenCiv().autoBuild = autoBuild;
    const doctrine = world.getChosenCiv().doctrine === 'conquest' ? 'peaceful' : 'conquest';
    world.setCivDoctrine(world.chosenCivId, doctrine);
    runTicks(3);
    expect(world.getChosenCiv().autoBuild).toBe(autoBuild);
    expect(world.getChosenCiv().doctrine).toBe(doctrine);
    expect(isSimWorkerEnabled()).toBe(false);
    expect(loop.getWorkerStats()).toMatchObject({ enabled: false, ticksOffloaded: 0 });
    loop.dispose();
  }, 60_000);
});
