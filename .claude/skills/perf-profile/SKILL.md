---
name: perf-profile
description: Measure, profile and A/B a performance change in Isometropolis, and prove its output is unchanged. Use when asked to optimise, speed up or profile the game, when a chunk build / panning hitch / frame time / sim tick is slow, or before claiming any perf win. Covers the CPU chunk-build benchmark with an output hash, V8 CPU profiles, interleaved A/B against main, and when to use the real-GPU perfbench instead.
---

# /perf-profile: measure first, prove the output, then claim

Isometropolis perf work has a long history (docs/perf/*.md, the Status log in docs/HANDOFF.md). Read those notes
for the area before proposing anything, so you don't redo or re-propose a measured-and-parked idea (for example
struct-of-arrays tiles in docs/perf/struct_of_arrays.md, or the chunk Web Worker design in chunk_worker.md).

## Pick the right tool for what is slow

| Symptom | Tool | Meaningful in the cloud VM? |
|---|---|---|
| Chunk meshes take long to build: panning hitches, slow load, bulk edits | `tools/perf/chunkBuildBench.ts` + `abCompare.mjs` (below) | yes (pure CPU, node) |
| A function is hot but you don't know which | `node --cpu-prof` + `tools/perf/cpuprofTop.mjs` | yes |
| Sim tick is slow | profile a late-game tick, as in docs/perf/service_capacity_census.md | yes |
| Frame time, GPU ms, shadows, post-FX | `npm run perf:bench` (docs/perf/perfbench.md) | **no**: needs a real GPU (the user's Mac). SwiftShader numbers are meaningless; only triangle and draw-call counts are |
| Triangle / draw-call budget | `stats3D` from tools/capture.mjs, `perfBudget.test.ts` | yes (counts only) |

## Chunk build workflow

1. **Baseline profile** (from the repo root):
   ```bash
   PASSES=2 node --cpu-prof --cpu-prof-dir=captures/perf node_modules/vite-node/vite-node.mjs tools/perf/chunkBuildBench.ts
   ```
   ```bash
   node tools/perf/cpuprofTop.mjs "$(ls -t captures/perf/*.cpuprofile | head -1)" --top 30
   ```
   ```bash
   node tools/perf/cpuprofTop.mjs "$(ls -t captures/perf/*.cpuprofile | head -1)" --incl buildVegetationChunk
   ```
   The bench prints per-builder ms (terrain, water, roads, buildings, vegetation), `toGeometry`, the worst chunk,
   the vertex count and an **output hash** (FNV over every attribute float of every chunk geometry).
2. **Change the code.**
3. **A/B against the base**, interleaved and with medians:
   ```bash
   node tools/perf/abCompare.mjs --base origin/main --runs 2 --passes 3
   ```
   It ends with `output hash ... IDENTICAL` or `DIFFERENT`, plus the vertex count change.
4. **Verify** as docs/HANDOFF.md requires: `npx tsc --noEmit && npm run build && npm test` (the full suite takes about
   10 min on 4 cores; run it in the background).
5. **Write it up** in `docs/perf/<topic>.md` (profile table, change, before/after numbers, what is next) and add a
   line to the Status log in docs/HANDOFF.md.

## Rules that keep perf claims honest

- **A pure performance change must keep the output hash IDENTICAL.** If it changes, find out why before going on.
  Float evaluation order matters: `a + b*c` and `(a + b)*c`, or `Math.hypot` and `Math.sqrt(x*x+y*y+z*z)`, can
  differ in the last bit. Precomputing a value with the *same expression* is safe. A visual change is expected to
  change the hash; then report the vertex and triangle delta instead.
- **Measure before you believe a profile.** In the 2026-11-30 round the profile blamed `GeoBatch.tri` (20% self
  time). Unrolling its `push` calls 10 to 4 measured as **no change**, because TurboFan already inlines `push`. The
  real cost was memory: growing and dropping huge `number[]` stores (GC 11%). Moving to growable typed arrays won
  23% (docs/perf/geobatch_typed_buffers.md). Cheap micro-benchmarks of the pattern in isolation (a plain `.mjs` in the
  scratchpad) are a fast way to find the ceiling of an idea before refactoring.
- **Self time lies under inlining.** V8 charges an inlined callee to its caller, and big allocations are charged
  to whoever allocates (page faults and zero-fill). Use `--incl <fn>` and per-line ticks.
- **Noise:** about ±5% run to run on the shared VM. Never compare a run made while something else is busy
  (a Playwright capture or a test suite eats the CPUs). Use `--runs 3+` for small effects.
- **Profile line numbers** are of vite-node's transformed module (types stripped): find functions by name.
- **V8 bytecode limit:** whole-map functions over ~60 KiB of bytecode are never optimised (about 3x slower). See the
  HANDOFF entry on the V8 bytecode limit and `jitBytecodeBudget.test.ts`. Splitting into closures fixes it.
- **GeoBatch API** (since 2026-11-30): `pos`/`nor`/`col`/`emis` are read-only `Float64Array` views. Append with
  `tri`/primitives, `pushVertex`, `pushTriRaw` or `append`; remove with `removeVertices`. Never keep a view across
  appends (a grow swaps the buffer).
- Keep the merged vertex-colour batch architecture (HANDOFF "Rules for agents"); don't add per-object meshes.

## Known open leads (check docs/perf for updates first)

- Chunk-build buffer pool is DONE (`geoKit.ts` `allocSlab*`/`freeSlab*`, released by `renderer3d.releaseBatches`;
  `chunkBuildBench.ts` now releases like the renderer). What is left is short-lived garbage: boxed doubles from
  non-inlined `quad`/`dome`/`cylinder` (`Math.hypot`; changing it risks last-bit hash changes), the `emit*` functions in
  `terrainLod.ts` / `vegetation3d.ts`, and the `toGeometry` Float32 arrays (~560 MB per whole-map pass).
- `stepElementsTick` walks every tile for active timers (docs/perf/service_capacity_census.md).
- Struct-of-arrays tiles (parked on purpose; needs the user's go-ahead).
