/**
 * Sim cost benchmark: the macro tick (runs every ~1.35 s at 1x) and the per-frame step (`stepRealtime`) on the
 * showcase city, with medians and tail percentiles. The live game runs the tick in phases, one per frame
 * (`stepWorldTickSlice`), so what the player feels as a stutter is the longest phase: look at its p90 / p99 and max,
 * not only the median. "macro tick total" is the sum of the phases (the cost of a synchronous `stepWorldTick`).
 *
 * The numbers here include vite-node's export getters (the production build inlines constants and is ~25% faster);
 * to measure like the browser, bundle with `node_modules/.bin/esbuild <this file> --bundle --platform=node` (import
 * the sim by relative path first) and run the output with node.
 *
 * Run (from the repo root; vite-node only serves files under its root):
 *   node node_modules/vite-node/vite-node.mjs tools/perf/simTickBench.ts
 * With a CPU profile (then read it with tools/perf/cpuprofTop.mjs and tools/perf/cpuprofSubtree.mjs):
 *   node --cpu-prof --cpu-prof-dir=captures/perf node_modules/vite-node/vite-node.mjs tools/perf/simTickBench.ts
 * Env: TICKS (default 60 macro ticks), FRAMES (realtime frames between ticks, default 80 = ~1.35 s at 60 fps).
 *
 * Noise on the shared VM is about +-10% on the tick median and more on the tail: compare runs made back to back and
 * never while a test suite or a browser is running. Used by the /perf-profile skill.
 */
import { createShowcaseMetropolis } from '/src/sim/showcaseCity.ts';

const TICKS = Number(process.env.TICKS ?? 60);
const FRAMES_PER_TICK = Number(process.env.FRAMES ?? 80);

const t0 = performance.now();
const state = createShowcaseMetropolis();
console.log(`world built in ${(performance.now() - t0).toFixed(0)} ms; ${TICKS} ticks x ${FRAMES_PER_TICK} frames`);

const tickMs: number[] = [];
const blockMs: number[] = [];
const phaseMs = new Map<string, number[]>();
const frameMs: number[] = [];
for (let i = 0; i < TICKS; i++) {
  for (let f = 0; f < FRAMES_PER_TICK; f++) {
    const s = performance.now();
    state.stepRealtime(1 / 60, 1 / 60);
    frameMs.push(performance.now() - s);
  }
  let total = 0;
  let longest = 0;
  for (let done = false; !done; ) {
    const s = performance.now();
    const r = state.stepWorldTickSlice();
    const d = performance.now() - s;
    done = r.done;
    total += d;
    longest = Math.max(longest, d);
    const list = phaseMs.get(r.phase);
    if (list) list.push(d);
    else phaseMs.set(r.phase, [d]);
  }
  tickMs.push(total);
  blockMs.push(longest);
}

const stat = (a: number[]): string => {
  const s = [...a].sort((x, y) => x - y);
  const q = (p: number): number => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return `median ${q(0.5).toFixed(2)}  p90 ${q(0.9).toFixed(2)}  p99 ${q(0.99).toFixed(2)}  max ${s[s.length - 1].toFixed(2)} ms`;
};
console.log(`macro tick total  x${tickMs.length}: ${stat(tickMs)}`);
console.log(`longest phase     x${blockMs.length}: ${stat(blockMs)}`);
for (const [phase, ms] of phaseMs) console.log(`  ${phase.padEnd(12)}: ${stat(ms)}`);
console.log(`stepRealtime  x${frameMs.length}: ${stat(frameMs)}`);
console.log(`units: ${state.units.length}, totalTicks: ${state.totalTicks}`);
