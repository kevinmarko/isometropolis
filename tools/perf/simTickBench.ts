/**
 * Sim cost benchmark: the macro tick (`stepWorldTick`, runs every ~1.35 s at 1x) and the per-frame step
 * (`stepRealtime`) on the showcase city, with medians and tail percentiles. The tick is what the player feels as a
 * stutter, so look at p90 / p99 and max, not only the median.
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
const frameMs: number[] = [];
for (let i = 0; i < TICKS; i++) {
  for (let f = 0; f < FRAMES_PER_TICK; f++) {
    const s = performance.now();
    state.stepRealtime(1 / 60, 1 / 60);
    frameMs.push(performance.now() - s);
  }
  const s = performance.now();
  state.stepWorldTick();
  tickMs.push(performance.now() - s);
}

const stat = (a: number[]): string => {
  const s = [...a].sort((x, y) => x - y);
  const q = (p: number): number => s[Math.min(s.length - 1, Math.floor(s.length * p))];
  return `median ${q(0.5).toFixed(2)}  p90 ${q(0.9).toFixed(2)}  p99 ${q(0.99).toFixed(2)}  max ${s[s.length - 1].toFixed(2)} ms`;
};
console.log(`stepWorldTick x${tickMs.length}: ${stat(tickMs)}`);
console.log(`stepRealtime  x${frameMs.length}: ${stat(frameMs)}`);
console.log(`units: ${state.units.length}, totalTicks: ${state.totalTicks}`);
