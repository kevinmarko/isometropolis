# GeoBatch typed vertex buffers (2026-11-30)

**Status:** built. Output is byte-identical: a hash of every attribute of every chunk geometry of the whole
showcase map (all LODs, emissive/glass with `aWinCell`) is `a0f850b8` before and after.

## Where the chunk build went (whole showcase map, node, `--cpu-prof`)

| Self time | Share | Notes |
|---|---|---|
| `GeoBatch.tri` | 19.8% | every primitive ends here |
| garbage collector | 11.1% | mostly the dropped `number[]` growth stores |
| terrain `pushTri` | 7.1% | ground triangles (own push path) |
| `toGeometry` | 3.4% | double -> Float32 copy |

Vegetation was 64% `tri` (tree crowns are `dome()`s). Unrolling `push` calls first (10 -> 4 per triangle) was
measured and gave **nothing** (inside noise): TurboFan already inlines `push`. The cost was memory: growing
`number[]` stores of millions of doubles and throwing them away.

## Change

- `GeoBatch` keeps `pos` / `nor` / `col` / `emis` in growable `Float64Array`s with explicit counts (capacity
  doubles). Float64, not Float32, so every value read back before `toGeometry` (lot scaling, window-cell keys,
  roof-clutter culling) is exactly what the old arrays held; `toGeometry` still rounds to Float32 in one fused loop.
- The four names are now read **views** (`subarray`, cached): `.length`, indexing, iteration, in-place writes and
  `toEqual` against another batch work as before. Appending goes through `tri`/primitives, `pushVertex` (water),
  `pushTriRaw` (terrain), `append` (merge, lotScale); removal through `removeVertices` (kit.ts roof clutter).
- `dome()` / `cylinder()` compute each grid / rim vertex once (same expressions, identical floats).
- Tests that stored `bat.pos.slice(...)` in `number[]` records now use `Array.from(bat.pos.subarray(...))`
  (a typed `.map` to strings would silently produce NaN).

## Numbers (whole map, 2 interleaved runs x 2 warm passes each, quiet 4-core VM)

| step | before | after |
|---|---|---|
| vegetation | ~2,720 ms | ~1,600 ms (−41%) |
| terrain | ~2,360 ms | ~1,990 ms (−16%) |
| toGeometry | ~620 ms | ~730 ms (+18%, allocation moved here from GC) |
| **total** | **~6,280 ms** | **~4,850 ms (−23%)** |
| worst chunk | ~183 ms | ~140 ms |

Micro-benchmark of the pattern alone: `number[]`+push 4.0–4.9 s vs Float64 buffer + f32 copy 0.86–0.96 s.

## Next

The buffer pool this section asked for exists (`allocSlab*` / `freeSlab*` in `geoKit.ts`, released by
`renderer3d.releaseBatches` after the last `toMesh`). The ~9% GC seen in whole-map profiles came from
`tools/perf/chunkBuildBench.ts` never releasing its batches; it now does (`RELEASE=0` restores the old behaviour). The
remaining GC is short-lived garbage: boxed doubles from non-inlined `quad` / `dome` / `cylinder`, the `emit*` functions
in `terrainLod.ts` / `vegetation3d.ts`, and the `toGeometry` Float32 arrays.
