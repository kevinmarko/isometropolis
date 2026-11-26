# perf-internals

Goal: cut what the renderer draws at wide zoom, where terrain (~1.18M triangles) and trees (3.7M near / 1.55M far) dominated and buildings were only ~0.21M, without changing near-zoom visuals. A partial run (checkpoint 195a678) landed the far trees and the terrain far LOD. This round tuned and measured them, then added culling, shadow fitting, a shadow refresh policy, a build-time fix, a budget test and a worker design note.

Every optimisation has a debug switch: `window.__perfAB = { flag: false }` (see `src/render3d/perf/perfFlags.ts`). Flags marked "rebuild" also need `__isoDebug.r3d().invalidateAll()`.

## Built

### 1. Tree and terrain LOD (finished and tuned)
- **Far trees** (partial run, kept): 8-triangle bipyramid broadleaf and 4-triangle pyramid conifer. Dense stands (4+ trees on a tile) drop every third tree in the far LOD, and the survivors grow ×1.1. Flags: `farTrees`, `farThin` (rebuild).
- **Terrain far LOD** (partial run, kept): each terraced tile's 5×5 sub-grid is greedily merged into coplanar quads within `FAR_TERRAIN_TOL = 0.003` world units (`perf/terrainLod.ts`). It is drawn below `TERRAIN_LOD_ZOOM = 0.75` through the packed draw-range trick (`applyGeoLod`), with no extra draw calls. Flag: `terrainLod` (per frame).
  - *Tuning tried:* tolerance 0.006 / 0.01 / 0.02 would save another 28k / 57k / 102k triangles (−5% to −19% of far terrain), at the cost of up to ~3–6° of slope error on merged quads, which shows as flatter shading on hillsides. Kept at 0.003. The rest of far terrain is cliff walls, strata slices and road/zone tiles, which only `terrain3d.ts` can reduce.
- **New: far tree contact blobs** (`vegetation3d.ts`). The 5-triangle dark "contact" fan under each tree was 241.7k triangles, 29% of far ground, and drew at every zoom. It now goes to the ground batch's near-only range. The far range gets one triangle with the same area (circumradius ×1.353) for each tree that survives thinning. It switches with the terrain LOD, which uses the same zoom as the trees. Flag: `farBlobs` (rebuild).
- **Picking is exact and untouched.** `surfaceViewTileCorners` and `terrainSurfaceHeightAt` use the analytic terrain field, not the mesh. The far mesh differs from it by at most 0.003 world units.

### 2. Frustum and chunk culling audit (`renderer3d.ts` LOD/visibility loop)
Before: a chunk group was shown when its bounds, padded by ±3 tiles, touched the camera frustum. Group visibility gates both the main pass and the shadow pass, so the padding was a rough "shadow casters just off-screen" margin. It drew off-screen chunks in the main pass and still missed tall casters further out.

Now (flag `tightCull`, per frame):
- **Pass 1:** exact box-vs-frustum test with no padding. This also records the height range of what is visible.
- **Pass 2:** an off-screen chunk is drawn only if it can cast a shadow into the view. Its light-space rectangle has to overlap the shadow window, which is exact for an orthographic sun. It also must not lie entirely behind (anti-sun of) the farthest visible receiver. Such chunks are put on **layer 1**, and the main camera only sees layer 0. Note: three r170's shadow pass tests each object's layers against the *rendering* (main) camera, not the shadow camera (`WebGLShadowMap.renderObject`). So the renderer wraps `renderer.shadowMap.render` and enables layer 1 on that camera only while the shadow map renders. Off-screen geometry never reaches the main pass, but does reach the shadow pass.
- **Refresh frames only:** the caster test and the shadow fit run only on frames that re-render the shadow map. Other frames reuse the last caster set, since three keeps the last shadow matrix until the next shadow render anyway.
- **Shadow refresh on chunk rebuilds** only happens when the rebuilt chunk:
  - is in view now;
  - was drawn last frame (in view or as a caster), so a demolished off-screen tower clears its old shadow;
  - or now casts into the current shadow window (a new tower, or a sun-side neighbour finishing its first build after load).

  Background builds of chunks that cannot shade the view no longer re-render the shadow map. Before, every chunk the background queue finished triggered one.
- **Other refresh triggers** for the fitted window: pan, zoom, 90° rotation (including every frame of the rotation tween, since the fit depends on the frustum's yaw), window resize and quality changes.
- three.js still sphere-culls each mesh inside a visible group, in both passes.

### 3. Shadow-map tuning (`perf/shadowFit.ts`, `fitShadowCamera` in `renderer3d.ts`)
- **Fitted to the view** (flag `shadowFit`). The old shadow camera was a square of half-size `1.15·max(halfW, halfH) + 4` around the look target. Two findings from measuring it (`perfBudget.test.ts`):
  - It wasted area. The visible ground needs only 42–70% of the square (zoom 2.6 → 0.4).
  - It also missed receivers. At ground level the view is up to 17% wider than the square along one light axis, and the tops of tall towers at the top of the screen sit 20–30 tiles "behind" the target. Both fell outside the square and got no shadows.
- **How the fit works.** Receivers = the union over in-view chunks of (chunk box ∩ the view frustum between that chunk's lowest and highest point), projected onto the light axes. Projecting per chunk keeps one tall tower from stretching the whole window.
- **Texel size never changes at near zoom.** The shadow texel is the old square's (`2·ext / tier size`), so near-zoom shadow sharpness and PCF penumbra are identical. The map shrinks to the fitted window and is allocated non-square, in steps of 256 texels. It grows immediately and shrinks with hysteresis (kept until ~1.5× oversized), so a zoom gesture reallocates only a few times.
  - If the fitted window would need more than the tier's map, it is cropped rather than coarsened. The crop keeps the visible ground (the union of each in-view chunk's terrain-mesh bounds, so lifted hills are included) and trims only the tops of the tallest towers.
- **Lower resolution at wide zoom** (flag `shadowRes`). Below `TREE_LOD_ZOOM` (with hysteresis: coarse below 0.69, fine above 0.81, so zooming across 0.75 does not reallocate the map each time), texels may grow to `SHADOW_FAR_TEXEL_PX = 0.9` screen pixels (high tier was ~0.45 px at every zoom, i.e. 4× oversampled by area). `shadow.radius` is rescaled by `oldTexel / newTexel`, so the penumbra keeps its world size. The medium tier is already near 0.9 px and barely changes.
- **Static shadows refresh only when the sun moves noticeably** (flag `shadowSun`).
  - *Before:* the shadow map re-rendered every 0.002 of a day (every ~0.14 s at 1× speed) whatever the zoom, plus every 24 frames for moving casters.
  - *Sun:* now the sun triggers a refresh only once a shadow tip of the tallest caster (in view, or off-screen and casting in at the last refresh) would move `SUN_SHIFT_PX = 1.5` screen pixels, measured from the sun direction at the last refresh. It is still never more often than the old 0.002 day step.
  - *Moving casters:* traffic and boats refresh every 24 frames at near zoom (unchanged) and every 96 frames at far zoom, where a car's shadow is ~2 px.
  - *Unchanged:* camera moves, zoom changes and rotation still refresh immediately, as before.

### 4. Instanced props: evaluated, not done
Counted across the whole showcase with temporary counters: 422 street lamps (32.6k triangles including light pools, in core batches at every zoom), 231 lot lamps (~5k) and 159 benches (~1.6k), already near-only `detail()`.
- That is ~39k triangles, under 1% of the near scene.
- Instancing draws the same triangles. It would save only vertex memory (~4 MB), cost extra draw calls, and lose per-chunk culling: a three r170 `InstancedMesh` is culled all-or-nothing, so the shadow pass would draw every lamp on the map.
- The merged batches are better here. The cheaper win is making the street lamp head/arm `detail()` in `roads/surfaceRoads.ts` (owned by roads), which would trim part of their 32.6k triangles from the far view.

### 5. Web Worker chunk building: design note
`docs/perf/chunk_worker.md`. It covers what crosses the boundary (tile mirror plus deltas, `districts`, civ colour table, season; packed `Float32Array`s and LOD ranges back as transferables), what stays on the main thread (picking via the analytic field, mesh creation and upload), and a 7-step migration plan behind `__perfAB.chunkWorker`, starting with a typed-array `GeoBatch`.

### 6. Budget test (`src/__tests__/perfBudget.test.ts`)
- Per-layer near **and** far triangle budgets for the whole 256² showcase (every chunk, renderer batch layout, via `measureSceneBudget`). Headroom is ~40% for building layers, which the districts work is still filling, and ~20–25% for terrain, water and trees.
- Near LOD equals the full-detail build exactly, layer by layer. This is the "near visuals unchanged" guarantee: `measureSceneBudget(state, season, { lod: false })` builds with plain batches. It runs on a representative ~20% of chunks (every 5th plus the bookmark chunks) so the default suite builds the whole map only once; the file runs in ~12 s.
- Content-independent LOD ratios (far/near): ground < 0.6, trees < 0.25, buildings < 0.8, scene < 0.42. A builder that bypasses the LOD split fails these even when the content grows.
- Shadow-fit math: receiver containment (random visible points), exact box projection, sun-side caster detection, map planning (old square gives exactly the tier size), window cropping, and a refresh policy that never refreshes faster than the old one.
- The memoised surface sampler is bit-identical to `terrainSurfaceHeightAt` (20k probes).

### Bonus: chunk build time (`perf/surfaceMemo.ts`)
Timing every builder showed **vegetation was ~70% of all chunk build time**. `terrainSurfaceHeightAt` rebuilds a tile's full terraced surface (36 Catmull-Rom/terrace/shore samples) on every call, and each tree probes it 5 times. A per-chunk memo with identical interpolation makes the vegetation builder about 2.8× faster (8.3–8.7 s to 2.9–3.1 s over the whole map; all builders 11.9 s to 6.3–7.1 s). `terrainSurfaceHeightAt` carries a note to keep the two in sync, and a test asserts they are bit-identical. Chunk building is time-sliced on the main thread (2 ms per frame), so this shortens the time until off-screen chunks exist and reduces frame hitching on edits.

### 7. Far water LOD (`water3d.ts`, flag `farWater`)
- Shore tiles with any sample at depth < 1.0 (foam, swash, surf line) stay in `core` at full detail.
- Mid-depth tiles (1.0–4.2) drop from 4×4 to 2×2 cells in `lodFar`, reusing the same depth samples.
- Open water (depth ≥ 4.2, the reflection-tint cutoff) is greedily merged into rectangles in `lodFar`.
  - A rectangle is accepted only if the depth field stays within 0.1 of its two-triangle surface. The shader's depth bands, wobble and swell are per-fragment and look the same.
  - Each rectangle overlaps its neighbours by 0.01 world units (~0.25 px at zoom 0.75). A browser A/B showed pixel cracks along the merged edges: T-junctions where finer neighbour tiles put vertices on a big quad's edge. Water is a flat, opaque plane, so the overlap is invisible.
- The water batch gets LOD in `makeBatches`, and the water mesh is tagged `terrain`, so it switches with the ground at zoom 0.75.
- Result: water 224.5k → 116.2k far (−48%), near unchanged.
- `src/__tests__/waterFarLod.test.ts` compares the near range triangle for triangle (position, normal, colour, depth) with the plain build for every water chunk.

### 8. Far terrain merge (`perf/farTerrainMerge.ts`, `terrain3d.ts`, flags `farTerrainMerge`, `farStrataBands`)
- Of the 625k far ground triangles, 534k were terrain: riser strata 301k, flat merged grid 168k, flat plain tiles 64k.
- Changes, far only:
  - flat plain tiles merge into chunk-wide rectangles: −45k;
  - planar riser quads are cut into strata as whole quads: −37k;
  - far risers draw two strata per band in their mean colour: −134k. One stratum is ≤1.9 px at zoom 0.75.
- Result: far ground 625k → 408k (−35%), near unchanged.
  - `src/__tests__/farTerrainMerge.test.ts` checks the near range as an exact multiset of attribute bits on bay, hills, downtown, bridge and corner chunks.
  - A whole-map hash check was run once: 986 batches.
- Visual change: mean colour within 0.1/255. Strata stripes at far zoom are half as frequent. The browser A/B shows no cracks on merged plains.

### 9. Moving-caster shadows (`perf/dynShadow.ts`, `renderer3d.ts`, flag `dynShadow`)
- **Before:** cars, people and boats were in the static shadow map. It re-rendered every 24 frames near zoom (96 far) just for them, and their shadows lagged between refreshes.
- **Now, near zoom:** a companion directional light (intensity 0) carries a per-frame map with only the dynamic layer.
  - It uses the same direction, window and texel grid as the static map's last fit, at half its resolution, with the PCF radius halved.
  - A patch to three's `lights_fragment_begin` multiplies both maps into the sun's light. `src/__tests__/dynShadow.test.ts` runs three's own loop unroller over the patch.
  - The static map drops its timer. Live: 2 → 0 static refreshes per 48 frames at closeup and downtown.
- **Cost:** the dynamic layer is ~110–120k triangles in 18 calls (pedestrians ~40%), drawn every frame. Closeup quiet frame: 472k → 585k triangles, 64 → 82 calls.
- **Far zoom** (below 0.69, the coarse-texel hysteresis): a car is ~2 px and a person sub-pixel, so the per-frame pass is not worth it.
  - The companion map idles (cleared, 512²), and moving casters go back into the static map on its 96-frame timer.
  - The light stays on, because toggling `castShadow` changes the light setup and recompiles every material.
  - Wide-zoom numbers are identical with the flag on or off.
- **Measured on a real GPU** (Apple M4, Metal, 2880×1800; only `dynShadow` off vs on): +0.5–0.6 ms GPU at closeup (+9–12%) and +0.9–1.1 ms at downtown (+13–17%), with CPU unchanged. Static refreshes drop from 6 to 0–3 per 150 frames, which also removes the periodic full-shadow-pass spike. Kept on: correct moving shadows for about 1 ms of GPU on an M4 at 2× DPR. On a weak GPU this is the first switch to turn off.

### 10. GPU benchmark (`tools/perfbench.mjs`, `npm run perf:bench`, `docs/perf/perfbench.md`)
- What it measures, per bookmark, with all `__perfAB` flags off and then on, in a static and a day-cycle run:
  - rAF median and p95 frame times;
  - CPU ms in `render()`;
  - GPU ms via `EXT_disjoint_timer_query_webgl2`;
  - triangles, calls and shadow refreshes.
- How it runs: headed Chrome with Metal ANGLE on macOS, vsync off. It warns when the GL renderer is software.
- Run on an Apple M4 (Metal) on 2026-11-26; results under "Real GPU" in Numbers.

### 11. Test infrastructure: vitest `onTaskUpdate` timeout
- **Symptom:** `npm test` exited 1 with every test passing (also on `main`).
- **Cause:** a worker's RPC to vitest's main process arms a 60 s timer. A file of synchronous tests never lets the worker's event loop reach its I/O phase (`e2e_expansion` measured 67.7 s), and when the loop turns, Node runs timers before I/O.
- **Fix:** this branch first added a per-test yield, which cut the worst block to 11.7 s. `main` fixed the same cause independently and more thoroughly (`src/test/vitestSetup.ts`: a double `setImmediate` after each test, so the poll phase is guaranteed to run). The branch's version was dropped in favour of `main`'s when merging.

### 12. Wide-zoom main-thread frame: 2D overlay corner heights (`SurfaceCornerCache` in `renderer3d.ts`)
- **Symptom:** on the M4, a wide-zoom frame took ~20 ms, while `render()` used ~1.2 ms of CPU and the GPU ~7–9 ms (see "Real GPU" below).
- **How it was found:** a CPU profile of the wide bookmark, taken with Chromium's sampling profiler (CDP `Profiler`, 100 µs) on an unminified build with source maps.
  - A wrapper around `requestAnimationFrame` timed each frame's callback.
  - Main-thread JS is independent of the GPU, so SwiftShader in the container does not distort these numbers.
- **Cause:** in 3D mode, `renderWorld(..., overlayOnly)` still walks every visible tile to draw the 2D overlays (grid, badges, previews) on the lifted surface.
  - For each tile it called `surfaceViewTileCorners`, which rebuilt the tile's terraced surface (`naturalTileSurface`) just to read four corner heights.
  - That was ~2/3 of the main-thread frame at zoom 0.55 and ~70% at 0.40.
- **Fix:**
  - `SurfaceCornerCache` keeps rotation-0 corners per natural tile. It is valid under `TileHeightCache`'s rule: the 3×3 natural/sand key (`liveTileKey`, now shared from `terrainField.ts`) plus the block's height stamp.
  - A fast path returns entries already checked at the mesh's current `(builtVersion, geoVersion)`. A frame with no edit costs one array read per tile; after a sim tick each visible tile re-checks its key once.
  - In `sprites.ts`, the preview-set key string is no longer built per tile when the set is empty.
  - The utility badge is lifted by a y offset instead of `save`/`translate`/`restore` around a call that returns early for almost every tile.
- **Tests:** `surfaceCornerCache.test.ts`.
  - It covers: an exact match against a fresh derivation in all 4 rotations; 150 random edits, each followed by a rebuild; `invalidate()` at the same `builtVersion`; a world swap; and an all-hit static frame.
  - Removing the stamp check, or removing `geoVersion` from the epoch, makes it fail; both were checked by hand.

## Numbers

### Whole-map triangle budget (offline, `measureSceneBudget`, every chunk of the 256² showcase)

| layer | near | far before perf round | far at checkpoint 195a678 | far, first round | far now |
|---|---|---|---|---|---|
| ground | 1,292.9k | 1,292.9k (no LOD) | 830.8k | 625.3k | **408.2k** |
| solid | 247.7k | 175.5k | 174.4k | 174.4k | 177.0k |
| emissive | 51.5k | 26.7k | 26.7k | 26.7k | 27.0k |
| glass | 3.1k | 2.5k | 2.5k | 2.5k | 2.5k |
| metal | 49.4k | 29.3k | 29.3k | 29.3k | 26.1k |
| water | 224.5k | 224.5k | 224.5k | 224.5k | **116.2k** |
| trees | 2,719.3k | 1,146.5k | 444.6k | 444.6k | 444.6k |
| **total** | **4,588.5k** | **~2,897.9k** | 1,732.8k | 1,527.3k | **1,201.6k (−59% vs before the round)** |

- "Before perf round" means `__perfAB = { farTrees: false, farThin: false }` with no terrain LOD.
- Near is identical in every column for the same content. It rose from 4,583.7k to 4,588.5k only because `main`'s new building content (AD5) was merged in; the building-layer changes in the last column come from that too.
- The test asserts near equals the full-detail build on a representative chunk subset. The water and terrain tests compare whole attribute sets.
- Far ground: −205.5k from the far blobs and −217k from the far terrain merge (both this round), and −462k from the terrain merge of the partial run.

### Live `stats3D` (1440×900, high tier, SwiftShader, same bookmarks as `tools/capture.mjs`)

Base = checkpoint 195a678; after = this branch (`captures/perf_internals/{base,after}_stats.json`).
- "Main" = a frame without a shadow refresh; "shadow pass" = triangles a refresh frame adds.
- Refreshes = shadow re-renders in 48 frames with the day cycle advancing at 1× (60 fps assumed).

| shot | zoom | chunks drawn: base → in view + shadow-only | main tris (calls) | shadow pass tris per refresh | shadow map | refreshes / 48 frames | shadow tris per frame, averaged |
|---|---|---|---|---|---|---|---|
| closeup | 2.6 | 8 → 7 + 3 | 437k → 436k (64 → 63) | 364k → 381k, +5% | 4096² → 4096×2560 | 6 → 3 | 45k → 24k, **−48%** |
| downtown | 1.65 | 13 → 7 + 6 | 496k → 451k, −9% (67 → 64) | 452k → 469k, +4% | 4096² → 4096×2560 | 6 → 2 | 57k → 20k, **−65%** |
| coast | 1.2 | 16 → 10 + 8 | 528k → 512k, −3% (83 → 78) | 437k → 510k, +17% | 4096² → 4096×2560 | 6 → 2 | 55k → 21k, **−61%** |
| night | 1.5 | 11 → 10 + 7 | 511k → 511k (87 → 87) | 426k → 522k, +22% | 4096² → 4096×2560 | 6 → 2 | 53k → 22k, **−59%** |
| wide | 0.55 | 40 → 32 + 22 | 514k → 454k, −12% (147 → 141) | 315k → 344k, +9% | 4096² → **2048×1024** | 6 → **0** | 39k → ~4k, **−91%** |
| wide04 | 0.4 | 65 → 50 + 42 | 678k → 574k, −15% (205 → 188) | 373k → 442k, +19% | 4096² → **2048×1024** | 6 → **0** | 47k → ~5k, **−90%** |

"Averaged" = shadow-pass triangles × refreshes / 48 frames. At wide zoom, 0 refreshes in 48 frames means only the 96-frame moving-caster timer runs, about 1 refresh in 96 frames.

**Why each refresh now draws more triangles than base:**
- An earlier capture of this branch showed shadow-pass cuts of −5% to −17%. Those numbers were wrong. Off-screen caster chunks were put on layer 1, but three's shadow pass tests layers against the main camera, so they were never drawn. That was a bug: their shadows were missing. It is fixed (see section 2), and the table above was re-captured after the fix.
- Base was also cheaper because its square window missed receivers (screen corners, tower tops; see section 3), so it rendered incomplete shadows.
- The fitted window covers those receivers, and every chunk that can shade them is drawn. So one refresh now costs about as much as base or a little more (+4% to +22%). At wide zoom it writes 1/8 of the depth texels.

The saving comes from refreshing 2–6× less often.

Average refresh cost over time (1× day cycle):
- **Before:** about 1 frame in 8 paid for a full shadow pass (0.002-day step plus the 24-frame timer).
- **After, near zoom:** about 1 in 16–24.
- **After, wide zoom:** the 96-frame timer, plus a refresh whenever the sun has moved a shadow tip 1.5 px.

### Real GPU (`npm run perf:bench`, Apple M4 Mac mini, Chrome + Metal ANGLE, 1440×900 at 2× DPR, vsync off)
The Mac was busy with other work (load average 8–13 on 10 cores), so CPU ms is noisy. GPU ms (timer queries) and triangle/call counts are not affected by CPU load, and "off" and "on" ran back to back. On Metal ANGLE the GPU timer spans pipelined work, so compare off vs on rather than reading it as a frame budget.

**All switches off vs on** (100–200 frames, two instrumented runs agree):

| shot | GPU ms off → on | triangles off → on | static refreshes |
|---|---|---|---|
| closeup | 5.5 → 6.5 (+17%, includes the moving-caster map) | 473k → 583k | timer → 0 (map per frame) |
| wide 0.55 | 8.9 → 6.7–6.8 (**−24%**) | 659k → 430k (**−35%**) | 4–16 → 1–2 per 100 frames |

**Only `dynShadow` off vs on** (150 frames): see section 9. The cost is +0.5–1.1 ms GPU at near zoom, with CPU unchanged.

**Finding for the next round:** at wide zoom the rAF frame is ~20 ms in both modes, while `render()` takes ~1.2 ms of CPU and the GPU ~7–9 ms. About 10 ms per frame went somewhere outside `Renderer3D.render`. Round 2 found it in the 2D overlay pass and fixed it (section 12 and "Main-thread profile" below).

The first light-pass table reported "200/200 shadow refreshes" for every "on" row. The benchmark then counted every `shadowMap.needsUpdate`, which the moving-caster map sets each frame. One wide row also came from a run that had not settled (the first Chrome launch while the Mac's load was at 23). The tool now counts static refreshes from the renderer and reports the moving-caster map in its own column.

### Main-thread profile (round 2; container CPU, 1440×900 at 1×, CDP sampling profiler, 243 frames each)
`main` = 089a18b and "after" = this round, profiled back to back with the same probe. All values are ms per frame of main-thread JavaScript (inclusive). The container CPU is several times slower than an M4, so read the ratios, not the absolute values.

| bookmark | `tick` (all JS) | `renderWorld` (2D overlay) | corner lookups | `r.render` | rAF callback median |
|---|---|---|---|---|---|
| wide 0.55 | 32.3 → **8.0** (−75%) | 27.8 → 3.9 | 22.0 → 0.36 | 2.0 → 2.3 | 57.0 → 13.0 |
| wide04 0.40 | 55.9 → **12.9** (−77%) | 49.7 → 7.2 | 39.9 → 0.56 | 2.4 → 2.7 | 98.4 → 19.5 |
| closeup 2.6 | 4.0 → **2.8** (−30%) | 1.7 → 0.4 | 1.0 → <0.15 | 2.1 → 2.2 | 6.3 → 4.1 |

- What remains in `renderWorld` at wide zoom is the per-tile loop itself (screen transform, grid alpha) and one `save` + `transform` + `restore` per lifted tile (~1.2 ms at 0.55, ~2.6 ms at 0.40 here). See Known gaps.
- **Real GPU after round 2** (`npm run perf:bench -- --shots wide,wide04,closeup --frames 200 --no-ab`, Apple M4, Chrome + Metal ANGLE, 1440×900 at 2×, vsync off, load average ~5 on 10 cores):

  | shot | rAF frame median / p95 | CPU `render()` | GPU timer | triangles | calls |
  |---|---|---|---|---|---|
  | wide 0.55 | **3.5 / 5.3 ms** (was ~20 ms) | 1.3 ms | 6.2 ms | 408k | 149 |
  | wide04 0.40 | 5.3 / 8.3 ms | 1.9 ms | 5.3 ms | 496k | 201 |
  | closeup 2.6 | 4.1 / 4.8 ms | 3.5 ms | 6.5 ms | 575k | 82 |

  - The earlier ~20 ms was measured at load 8–13, so part of the gap is machine load. But load inflates CPU time, and the drop is far larger than that noise.
  - The frame is now shorter than the GPU timer, which confirms that on Metal ANGLE the timer spans pipelined work (section 10) and is not a per-frame cost.
  - The day-cycle runs agree to within 0.2 ms on the median.

### Visual A/B (same session, calm weather, all `__perfAB` flags off vs on; `captures/perf_internals/ab_*`, `abdiff_*`)

| shot | mean abs diff (0–255) | pixels changed > 24 | mean RGB off → on |
|---|---|---|---|
| closeup | 1.54 | 1.74% | 105.4/111.9/97.7 → 105.4/111.7/97.6 |
| downtown | 1.03 | 1.14% | identical |
| coast | 1.12 | 1.13% | 84.2/111.1/103.9 → 84.3/111.1/103.9 |
| night | 1.53 | 1.87% | 46.7/51.3/81.2 → 46.3/51.0/81.1 |
| wide | 4.49 | 7.20% | 74.0/113.7/104.5 → 74.1/113.8/104.8 |
| wide04 | 5.18 | 8.46% | 69.0/111.7/99.2 → 69.1/111.7/99.5 |

- **Near shots:** the diff images show only moving traffic, pedestrians, ferries and water animation. Shadow shapes, softness and placement are unchanged.
- **Wide shots:** the forest texture changes (far trees, thinning, blobs), and so do moving objects. City silhouettes, roofs and shadows read the same; mean colour is within 0.3.

### Chunk build time (node, whole map, quiet machine, 2 passes each)

| | vegetation | all builders + packing | worst chunk |
|---|---|---|---|
| `main` vegetation3d.ts | 8.3–8.7 s | 11.9 s | 183–222 ms |
| this branch | 2.9–3.1 s (**~2.8× faster**) | 6.3–7.1 s (**−43%**) | 155–249 ms |

Chunks build time-sliced at 2 ms per frame, so the whole map (all off-screen chunks) now finishes in roughly half the frames.

## Files
- New: `src/render3d/perf/shadowFit.ts`, `src/render3d/perf/surfaceMemo.ts`, `src/render3d/perf/farTerrainMerge.ts`, `src/render3d/perf/dynShadow.ts`, `src/__tests__/{waterFarLod,farTerrainMerge,dynShadow,surfaceCornerCache}.test.ts`, `tools/perfbench.mjs`, `docs/perf/perfbench.md`, `docs/perf/chunk_worker.md`, this file.
- Changed: `src/render3d/vegetation3d.ts` (far blobs, memoised sampler), `src/render3d/water3d.ts` (far LOD), `src/render3d/terrain3d.ts` (far merge hooks), `package.json` (`perf:bench`), `src/render3d/perf/perfFlags.ts`, `src/render3d/perf/sceneBudget.ts` (`lod: false` reference build), `src/render3d/renderer3d.ts` (chunk visibility loop, `fitShadowCamera`, shadow setup and refresh policy, rebuilt-chunk tracking in `syncChunks`), `src/__tests__/perfBudget.test.ts`, round 2: `src/render3d/renderer3d.ts` (`SurfaceCornerCache`), `src/render3d/terrainField.ts` (`tileFlags`/`liveTileKey` moved here), `src/render3d/overlays3d.ts`, `src/render/sprites.ts` (overlay loop).
- Captures: `captures/perf_internals/` (git-ignored): `base_*` = checkpoint, `after_*` = this round, `ab_off_*` / `ab_on_*` = same-session A/B, `diff_*`.

## Known gaps
- **Water shore tiles** (depth < 1.0) stay at full detail at far zoom: 77k of water's 116k far triangles. Dropping them to 2×2 would save ~45k but change the foam shape.
- **Flat terraced grid** (168k far) is not merged across tiles; that needs a chunk-level grid mixing tile resolutions. A "very far" draw range below zoom ~0.4 with 4 strata per band would save ~70k more, but needs a third packed range in `geoKit`.
- **Near trees** (2.7M over the map) are untouched by design (near visuals). The zoom band 0.75–1.1 still shows full trees over ~15–20 chunks. A mid LOD there would be the next big win if the art direction accepts it.
- **2D overlay loop, remaining cost:** each lifted tile still does `ctx.save()` + `transform` + `restore()` even when it draws nothing. Applying the transform lazily would need a guard at six draw sites, some of which (`drawOverlayTint`, `drawZonePad`) decide internally whether to draw. That is about 1–3 ms per frame on the container CPU at wide zoom (less on an M4).
- **Moving-caster shadows at far zoom** still use the static map's 96-frame timer (cars ~2 px there). At near zoom they are per-frame (section 9), at a triangle and fragment cost still to be measured on a GPU.
- **GPU texture limit:** the planned map size is capped at `renderer.capabilities.maxTextureSize`. Otherwise three would clamp it on render and the next fit would reallocate it again.
- **Reallocation hitch:** the shadow-map reallocation on zoom costs one depth-target allocation (a few ms) a handful of times per zoom gesture. Zooming across 0.69 / 0.81 reallocates once in each direction.
- **Timing caveat:** live numbers were captured with SwiftShader (software GL, headless container), so frame times are not meaningful; triangles and draw calls are. `npm run perf:bench` gave real-GPU numbers on an M4 (above). They are relative measures on a busy machine; a full 6-shot run on an idle machine would tighten them.
