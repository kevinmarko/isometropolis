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

## Numbers

### Whole-map triangle budget (offline, `measureSceneBudget`, every chunk of the 256² showcase)

| layer | near | far before perf round | far at checkpoint 195a678 | far now |
|---|---|---|---|---|
| ground | 1,292.9k | 1,292.9k (no LOD) | 830.8k | **625.3k** |
| solid | 242.6k | 175.5k | 174.4k | 174.4k |
| emissive | 51.4k | 26.7k | 26.7k | 26.7k |
| glass | 3.2k | 2.5k | 2.5k | 2.5k |
| metal | 49.7k | 29.3k | 29.3k | 29.3k |
| water | 224.5k | 224.5k | 224.5k | 224.5k |
| trees | 2,719.3k | 1,146.5k | 444.6k | 444.6k |
| **total** | **4,583.7k** | **~2,897.9k** | 1,732.8k | **1,527.3k (−47% vs before the round)** |

- "Before perf round" means `__perfAB = { farTrees: false, farThin: false }` with no terrain LOD.
- Near is identical in every column; the test asserts this exactly on a representative chunk subset.
- Far ground: −205.5k comes from the far blobs (this round) and −462k from the terrain merge (partial run).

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
- New: `src/render3d/perf/shadowFit.ts`, `src/render3d/perf/surfaceMemo.ts`, `docs/perf/chunk_worker.md`, this file.
- Changed: `src/render3d/vegetation3d.ts` (far blobs, memoised sampler), `src/render3d/perf/perfFlags.ts`, `src/render3d/perf/sceneBudget.ts` (`lod: false` reference build), `src/render3d/renderer3d.ts` (chunk visibility loop, `fitShadowCamera`, shadow setup and refresh policy, rebuilt-chunk tracking in `syncChunks`), `src/__tests__/perfBudget.test.ts`.
- Captures: `captures/perf_internals/` (git-ignored): `base_*` = checkpoint, `after_*` = this round, `ab_off_*` / `ab_on_*` = same-session A/B, `diff_*`.

## Known gaps
- **Water has no far LOD.** It is 224.5k triangles near and far, now the largest far layer after ground and trees. `water3d.ts` belongs to water-shore.
- **Far terrain** is still ~0.53M over the map: walls, strata slices and road/zone tiles. Cross-tile merging needs `terrain3d.ts` changes.
- **Near trees** (2.7M over the map) are untouched by design (near visuals). The zoom band 0.75–1.1 still shows full trees over ~15–20 chunks. A mid LOD there would be the next big win if the art direction accepts it.
- **Moving-caster shadows** still refresh on a timer (24 frames near, 96 far), so car shadows lag their cars between refreshes, as before. Correct per-frame vehicle shadows would need a separate small dynamic shadow map.
- **GPU texture limit:** the planned map size is capped at `renderer.capabilities.maxTextureSize`. Otherwise three would clamp it on render and the next fit would reallocate it again.
- **Reallocation hitch:** the shadow-map reallocation on zoom costs one depth-target allocation (a few ms) a handful of times per zoom gesture. Zooming across 0.69 / 0.81 reallocates once in each direction.
- **Timing caveat:** live numbers were captured with SwiftShader (software GL, headless container), so frame times are not meaningful; triangles and draw calls are. Re-check frame time on a GPU with `__perfAB` A/B.
