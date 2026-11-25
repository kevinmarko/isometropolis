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
- **Pass 2:** an off-screen chunk is drawn only if it can cast a shadow into the view. Its light-space rectangle has to overlap the shadow window, which is exact for an orthographic sun. Such chunks are put on **layer 1**, which the sun's shadow camera renders and the main camera does not. Off-screen geometry no longer reaches the main pass at all.
- **Shadow refresh on chunk rebuilds** only happens when the rebuilt chunk is drawn (in view or casting into it). Background builds of far-away chunks no longer re-render the shadow map. Before, every chunk the background queue finished triggered one.
- three.js still sphere-culls each mesh inside a visible group, in both passes.

### 3. Shadow-map tuning (`perf/shadowFit.ts`, `fitShadowCamera` in `renderer3d.ts`)
- **Fitted to the view** (flag `shadowFit`). The old shadow camera was a square of half-size `1.15·max(halfW, halfH) + 4` around the look target. Two findings from measuring it (`perfBudget.test.ts`):
  - It wasted area. The visible ground needs only 42–70% of the square (zoom 2.6 → 0.4).
  - It also missed receivers. At ground level the view is up to 17% wider than the square along one light axis, and the tops of tall towers at the top of the screen sit 20–30 tiles "behind" the target. Both fell outside the square and got no shadows.
- **How the fit works.** Receivers = the union over in-view chunks of (chunk box ∩ the view frustum between that chunk's lowest and highest point), projected onto the light axes. Projecting per chunk keeps one tall tower from stretching the whole window.
- **Texel size never changes at near zoom.** The shadow texel is the old square's (`2·ext / tier size`), so near-zoom shadow sharpness and PCF penumbra are identical. The map shrinks to the fitted window and is allocated non-square, in steps of 256 texels. It grows immediately and shrinks with hysteresis (kept until ~1.5× oversized), so a zoom gesture reallocates only a few times.
  - If the fitted window would need more than the tier's map, it is cropped rather than coarsened. The crop keeps the visible ground band (lowest visible point + 4) and trims only the tops of the tallest towers.
- **Lower resolution at wide zoom** (flag `shadowRes`). Below `TREE_LOD_ZOOM`, texels may grow to `SHADOW_FAR_TEXEL_PX = 0.9` screen pixels (high tier was ~0.45 px at every zoom, i.e. 4× oversampled by area). `shadow.radius` is rescaled by `oldTexel / newTexel`, so the penumbra keeps its world size. The medium tier is already near 0.9 px and barely changes.
- **Static shadows refresh only when the sun moves noticeably** (flag `shadowSun`).
  - *Before:* the shadow map re-rendered every 0.002 of a day (every ~0.14 s at 1× speed) whatever the zoom, plus every 24 frames for moving casters.
  - *Sun:* now the sun triggers a refresh only once a shadow tip of the tallest visible caster would move `SUN_SHIFT_PX = 1.5` screen pixels, measured from the sun direction at the last refresh. It is still never more often than the old 0.002 day step.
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
- Near LOD equals the full-detail build exactly, layer by layer. This is the "near visuals unchanged" guarantee: `measureSceneBudget(state, season, { lod: false })` builds with plain batches.
- Content-independent LOD ratios (far/near): ground < 0.6, trees < 0.25, buildings < 0.8, scene < 0.42. A builder that bypasses the LOD split fails these even when the content grows.
- Shadow-fit math: receiver containment (random visible points), exact box projection, sun-side caster detection, map planning (old square gives exactly the tier size), window cropping, and a refresh policy that never refreshes faster than the old one.
- The memoised surface sampler is bit-identical to `terrainSurfaceHeightAt` (20k probes).

### Bonus: chunk build time (`perf/surfaceMemo.ts`)
Timing every builder showed **vegetation was ~70% of all chunk build time**. `terrainSurfaceHeightAt` rebuilds a tile's full terraced surface (36 Catmull-Rom/terrace/shore samples) on every call, and each tree probes it 5 times. A per-chunk memo with identical interpolation makes the vegetation builder about 2.6× faster. Chunk building is time-sliced on the main thread (2 ms per frame), so this shortens the time until off-screen chunks exist and reduces frame hitching on edits.

## Numbers

[[NUMBERS]]

## Files
- New: `src/render3d/perf/shadowFit.ts`, `src/render3d/perf/surfaceMemo.ts`, `docs/perf/chunk_worker.md`, this file.
- Changed: `src/render3d/vegetation3d.ts` (far blobs, memoised sampler), `src/render3d/perf/perfFlags.ts`, `src/render3d/perf/sceneBudget.ts` (`lod: false` reference build), `src/render3d/renderer3d.ts` (chunk visibility loop, `fitShadowCamera`, shadow setup and refresh policy, rebuilt-chunk tracking in `syncChunks`), `src/__tests__/perfBudget.test.ts`.
- Captures: `captures/perf_internals/` (git-ignored): `base_*` = checkpoint, `after_*` = this round, `ab_off_*` / `ab_on_*` = same-session A/B, `diff_*`.

## Known gaps
- **Water has no far LOD.** It is 224.5k triangles near and far, now the largest far layer after ground and trees. `water3d.ts` belongs to water-shore.
- **Far terrain** is still ~0.53M over the map: walls, strata slices and road/zone tiles. Cross-tile merging needs `terrain3d.ts` changes.
- **Near trees** (2.7M over the map) are untouched by design (near visuals). The zoom band 0.75–1.1 still shows full trees over ~15–20 chunks. A mid LOD there would be the next big win if the art direction accepts it.
- **Moving-caster shadows** still refresh on a timer (24 frames near, 96 far), so car shadows lag their cars between refreshes, as before. Correct per-frame vehicle shadows would need a separate small dynamic shadow map.
- **Reallocation hitch:** the shadow-map reallocation on zoom costs one depth-target allocation (a few ms) a handful of times per zoom gesture.
- **Timing caveat:** live numbers were captured with SwiftShader (software GL, headless container), so frame times are not meaningful; triangles and draw calls are. Re-check frame time on a GPU with `__perfAB` A/B.
