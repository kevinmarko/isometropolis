# Design note: building chunks in a Web Worker

Status: **design only, not implemented** (perf-internals, 2026-11-25). This note covers what crosses the worker boundary, what has to change first, and a migration plan that can land in small, testable steps.

## Why

Chunk meshes are built on the main thread. `renderer3d.ts` hides the cost by time-slicing each chunk across many frames (`stepPendingJob`: vegetation in 8 slices, roads per row, buildings in 32 slices, then 8 `toMesh` stages) within a 2 ms budget per frame (6 ms until every chunk exists). The work is still there; it is only spread out.

Offline cost (node, whole 256x256 showcase, `measureSceneBudget` order, one pass, quiet machine):

| step | before the surface memo | after it (`perf/surfaceMemo.ts`) |
|---|---|---|
| terrain | ~3.0 s | ~3.0 s |
| water | ~0.25 s | ~0.25 s |
| roads | ~0.3 s | ~0.2 s |
| buildings | ~0.35 s | ~0.3 s |
| vegetation | **~9.5 s** | ~3.7 s |
| `toGeometry` (packing) | ~0.35 s | ~0.35 s |
| **total** | ~13.7 s | ~8 s (exact numbers: docs/features/perf-internals.md) |
| worst single chunk | ~235 ms | ~190 ms |

With 2 ms per frame, a 30 ms chunk needs about 15 frames. The whole map (~8 s) needs about 4,000 frames, roughly 70 s at 60 fps, before every off-screen chunk exists. Any bulk edit (season change, `loadShowcase`, a large terraform) puts the same amount back in the queue. A worker pool removes almost all of this from the main thread and finishes it N times faster.

The remaining main-thread cost per chunk would be creating the `BufferGeometry` from the transferred arrays (no copy) and the GPU upload on the first draw. That is about 2 MB of vertex data per average chunk (16.7M vertices x 40 B / 256 chunks), roughly 0.3–1 ms per chunk, which the existing `meshStage` slicing can keep spreading over frames.

## What the builders read (inputs that must cross)

Audit of `terrain3d`, `water3d`, `roads3d` + `roads/*`, `buildings3d` + `buildings/*`, `vegetation3d` and their helpers:

| input | used by | how big | how to ship |
|---|---|---|---|
| `tiles: Tile[][]` (plain objects, ~46 fields) | all builders | 65,536 tiles; ~10–15 MB as structured clone | full snapshot once, then deltas (see below) |
| `TerrainMeshCache` (`vertexH`, `vertexDepth`, `shoreDist`, `isPad`, private pad/BFS arrays) | terrain, water, terrainField, roads | ~1 MB typed arrays | **rebuild in the worker** from its tile mirror (`rebuildIfNeeded` is deterministic, ~50 ms full); alternatively transfer the typed arrays |
| `state.districts` | `buildings3d` (district palettes) | small | send on change |
| `state.getCiv(ownerCivId)` | `buildings3d` (civ colours) | a few civs | send a `{id -> colour fields}` table on change |
| `season` | terrain/vegetation colours | enum | per job |
| static tables (`sim/constants.ts`, building registry) | buildings, roads | code | bundled into the worker |
| module caches derived from tiles: `terrainField` shore field, road spline topology | terrain, water, roads, vegetation | rebuilt lazily | worker builds its own; main keeps its own for picking |

Nothing else on `WorldState` is read by a chunk builder today (checked by grep: only `state.districts` and `state.getCiv`). Step 1 of the plan turns this into a compile-time guarantee.

**Picking stays on the main thread.** `surfaceViewTileCorners`, `terrainSurfaceHeightAt` and `overlaySurfaceTransform` use the analytic terrain field, not chunk meshes, so they keep working unchanged. Main and worker each hold a copy of the field caches (a few MB).

### Tile deltas

The renderer already finds changed chunks from `state.dirtyTileCoords` / `renderDirtyVersion` (`collectChunksToEnqueueOnDirty`) and from chunk signatures (`computeChunkSignature`). Each frame that has dirty tiles posts `{ type: 'tiles', version, tiles: [[x, y, tileClone], ...] }` before any build request that depends on them. A single `MessagePort` delivers messages in order, so a build request always sees every tile update posted before it. A full resend (`renderFullDirtyVersion`, a new `WorldState`, a map load) posts a fresh snapshot instead.

## What comes back (outputs)

Per chunk job, one message with transferables (zero copy):

```ts
interface ChunkResult {
  idx: number;          // chunk index
  sig: number;          // chunk signature the job was built for
  tileVersion: number;  // tile-mirror version the job saw
  batches: Partial<Record<'ground' | 'solid' | 'emissive' | 'glass' | 'metal' | 'water' | 'treeNear' | 'treeFar', {
    pos: Float32Array; nor: Float32Array; col: Float32Array; emis?: Float32Array; // already packed [lodNear | core | lodFar]
    lodRange?: { nearStart: number; nearCount: number; farStart: number; farCount: number };
    bbox: [number, number, number, number, number, number];
  }>>;
}
```

This is exactly what `GeoBatch.toGeometry` computes today: packing, the LOD draw ranges and the bounding box move into the worker. The main thread wraps the arrays in `BufferAttribute`s and applies the same `toMesh` flags (`castShadow`, `receiveShadow`, `forceEmis`, tags `terrain` / `lod`).

Stale results are dropped exactly as today: if the chunk's current signature no longer matches `sig`, the result is discarded and the chunk is re-queued (`syncChunks` already re-checks the signature after a job).

## Migration plan

Each step ships on its own, keeps `npm test` green and keeps the main-thread path as a fallback behind `__perfAB.chunkWorker`.

0. **Typed-array `GeoBatch` (prerequisite and a win on its own).** `GeoBatch.pos/nor/col/emis` are `number[]`, then copied into `Float32Array`s in `toGeometry`. Grow `Float32Array`s directly instead (amortised doubling) and keep the JS API (`tri`, `quad`, `box`). Today ~1 µs per emitted triangle is spent in array pushes and the later copy. Code outside geoKit that reads or pushes the arrays directly moves to accessor methods (`vertexCount`, `pushTri`, `readY(v)`). Today that is terrain3d `pushTri`, kit.ts `roofClutter` vertex ranges, water3d, overlays3d, `dynamic/models.ts` and `dynamic/lifeGeo.ts` (found with grep for `.pos.push` / `.pos.length`). Only the first three are chunk builders. Expect a 20–40% cut in build time and much less GC, with or without a worker.
1. **Narrow the builder contract.** Change `ChunkBuildContext.state` from `WorldState` to a `ChunkWorldView = { tiles; districts; getCiv(id) }` interface in `chunkTypes.ts`. Any builder that reaches for more of the sim then fails to compile. `WorldState` satisfies the interface, so the main-thread path is unchanged.
2. **Purity audit.** Builders must not touch WebGL, DOM, materials or the renderer. Today they only use `GeoBatch` and three.js math (`THREE.Color` in `rgb()`, which works in a worker). The only module-level mutable state they use is the `terrainField` cache (keyed by tiles and mesh, so safe per worker) and kit.ts's `clutterLog` WeakMap (per Frame, so safe). Add a lint-style test that imports the builder modules in a plain worker-like context (no `document` or `window`).
3. **Worker entry `src/render3d/perf/chunkWorker.ts`.** It keeps a tile mirror and its own `TerrainMeshCache`. It handles `init` (snapshot + districts + civ table), `tiles` (deltas, bumps the mirror version) and `build` (`{ idx, sig, season }`, runs `BUILDERS` on `makeBatches()`, posts a `ChunkResult` with its transfer list). Vite bundles it with `new Worker(new URL('./perf/chunkWorker.ts', import.meta.url), { type: 'module' })`.
4. **Codec test.** In vitest (node), build a chunk directly and through the encode/decode functions the worker uses. Assert byte-identical attributes and identical `lodRange` and bounding box for a sample of chunks: ground near the bay, downtown, forest and the bridge.
5. **Renderer switch.** In `syncChunks`, replace `pendingJob` + `stepPendingJob` with "post a build request for the next queued chunk while fewer than N are in flight". In-view chunks on the first frame keep the synchronous path, so the first frame is never empty. Results land in a queue, and each frame turns at most ~2 ms worth of results into meshes (existing `meshStage` budget). Shadow refresh on a rebuilt chunk keeps the visibility check from this round (`_rebuiltIdx`).
6. **Pool and priority.** Use `min(3, hardwareConcurrency - 1)` workers, each with its own mirror (tile deltas are broadcast). Sort the queue by distance to the camera, as the current queue already does. Cancelling is "ignore the result" (signature check); a worker never needs to be interrupted.
7. **Flip the default** once the codec test, the perf budget test and captures match. Keep the main-thread path for tests and tools (`measureSceneBudget` keeps calling `BUILDERS` directly).

## Risks and open questions

- **Memory.** Each worker holds a tile mirror (~10–15 MB) and field caches. Three workers add about 50 MB. Mitigation: fewer workers on low-memory devices, or a `SharedArrayBuffer` tile encoding later (needs COOP/COEP headers for the dev server and hosting).
- **Snapshot cost.** Structured-cloning 65k tile objects takes tens of ms on the main thread. It happens only on load and full invalidation, where a hitch is already expected. A compact typed-array tile encoding would make it a transfer; it can come later if needed.
- **Determinism.** Builders are deterministic functions of tiles (`hash01`, `fbm2`), so worker and main-thread builds are identical, and the codec test pins this.
- **Builders written by other workstreams** must keep to the narrowed contract (step 1 enforces this at compile time).
- **Debug A/B switches that act at build time** (`__perfAB.farTrees`, `farThin`, `farBlobs`, `__bldgLod`) must be forwarded to the worker with each `build` message.
