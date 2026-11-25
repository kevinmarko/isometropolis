# Post-merge review: PR #6 "AD7 people: varied civilian looks, livelier crowds, rain umbrellas"

Merge commit 9829398 (+1525/-162, 9 files). Reviewed against current main (b607a23); nothing later touched `src/render3d/dynamic/`.

## Verdict

Safe to leave merged. I found no blocking bug. The shader, instance-tint packing and custom shadow depth material are sound. The depth material's limb transform is line-for-line the same as the main material's, the classic figure is byte-identical, there is no `Math.random`, no NaN at map edges or with a huge cull radius, and the per-frame CPU cost is no worse than before (0.12 to 0.22 ms per frame). Two should-fix problems sit in the per-frame crowd budget in `pedestrians.ts`. The thinning stride jumps in steps, so panning pops 60 to 70 people in or out in one step. The budget is also not really enforced: sitters are never thinned and the in-view count uses path anchors instead of positions. Everything else is polish: umbrellas and sitters toggle for the whole crowd in one frame, the umbrella canopy casts no shadow, ambient rebuilds got about 2 ms slower, and there is some dead code, duplicated knowledge and missing tests.

Counts: 0 blocking, 2 should-fix, 7 nice-to-have.

Tests run (single files, `--maxWorkers=1`): `people_looks.test.ts` (4) and `r2_people_miracles_render.test.ts` (9) both pass.

## Findings, most severe first

### 1. should-fix | bug | `pedestrians.ts:970-984` | confirmed
**The stride budget produces a cliff, so the crowd pops while panning.** `stride = max(zoomStride, ceil(inView / budget))` and walkers are kept when `floor(phase*1009) % stride == 0`. When `inView` goes from 160 to 161, `stride` goes from 1 to 2 and half the visible crowd disappears in one frame. It does the same in reverse. The same happens when the view radius crosses 20 and 40 (zoom stride 1, 2, 3).

Measured on the showcase (units removed, camera swept 0.5 tile per step over 80 tiles): the largest step-to-step change in emitted people is 71 at the close view, 62 at downtown and 37 at coast. The old code's largest step was 5 to 9.

Suggested fix: use a continuous keep fraction. Keep walker *i* if `frac(phase * K) < min(1, budget / inView)`, so people drop out one at a time as the view gets denser. Add a little hysteresis, or smooth `inView`, so a view that hovers at the threshold does not flicker.

### 2. should-fix | bug/efficiency | `pedestrians.ts:256-284` (default `phase: 0`), `:972-977`, `:984` | confirmed
**The budget is not enforced.** Two causes:

- **Sitters are never thinned.** `walkerFrom` defaults `phase` to 0. The bench, picnic and quay sitters never set it, so `floor(0 * 1009) % stride` is always 0 and they always pass. All 91 showcase sitters share phase 0. At the largest cull radius I tried (cullR 300), 91 of the roughly 170 civilians drawn are sitters. At wide zoom the `detail()` LOD has already removed the benches and picnic tables (`bench()` and the table sit inside `detail()`), so these people sit on nothing, and they are about 2 px specks.
- **`inView` counts anchors, not positions.** `ax,az` is the start of a sidewalk leg, which can be up to 128 tiles from where the walker is now. So the count is wrong in both directions. Trace at x=134: `inView` was 160, so `stride` was 1, and 194 people were emitted.

Peak ambient people per frame, measured over the same pan sweep (the old code peaked at 182 to 190):

| View | Budget | New peak |
|---|---|---|
| close | 160 | 215 |
| downtown | 160 | 208 |
| coast | 120 | 189 |
| wide | 80 | 158 |

The CPU and GPU cost is small, so this is not a performance emergency. But `people.md` says the crowd is bounded by these budgets, and the overshoot also feeds finding 1.

Suggested fix:
- Give every seated walker a hash phase (`R(...)`), and skip seated walkers entirely beyond `THIN_R1`.
- Compute `inView` from the real position, or precompute per-walker segment centres, instead of the leg start.

### 3. nice-to-have | bug (visual) | `pedestrians.ts:883-884`, `:985`, `:1060` | confirmed
**Umbrellas and sitters toggle for the whole crowd in one frame.** `raining = precipitationAt(weather, target, reach 6) > 0.3` is a hard threshold on the camera target, with no smoothing or hysteresis. Test: a rain cell at x=140 with the camera panned past its edge flipped at x=126.5, and 106 of the 135 emitted instances switched to the umbrella look in a single frame, with all benches emptied at once. It also differs from the rain FX in `weather3d.ts`:

- The FX uses a camera-dependent `reach` and a 1.2/s smoothing, and it suppresses rain in winter. The umbrellas use a fixed `reach` of 6, no smoothing, and open in winter.
- The FX honours `window.__wx.rain`; the umbrellas only honour `__peopleRain`.

Suggested fix: give each walker its own threshold, `0.2 + 0.2*hash(phase)`, compared against a smoothed precipitation value, so umbrellas open one by one. Sitters would leave over the same window.

### 4. nice-to-have | bug (visual) | `models.ts:950-962` (`addUmbrella`), `materials.ts:167`, `dynamic3d.ts:91` | confirmed by geometry plus three's shadow rules; not rendered
**The umbrella canopy casts no shadow.** The canopy is 7 single-sided triangles with upward normals (max tilt from vertical 22.8 degrees). three's shadow pass renders the *back* faces of a FrontSide material (`WebGLShadowMap.js:31`, applied to custom depth materials too), so every triangle that faces the light is culled. I computed it from the baked normals: at sun elevation 25 degrees and above, 100% of the canopy faces the light and nothing is drawn. Only the pole casts a shadow. This is separate from the "hidden props cast no phantom shadow" goal, which does work.

Suggested fix: add 7 downward-facing triangles in the same hide mask (+7 triangles), or set `shadowSide = DoubleSide` on the dynamic vehicle material.

Context, not caused by this PR: the shadow map only refreshes every 24 frames when the camera is still (`renderer3d.ts:1689`, `shadowMap.autoUpdate = false`). So the "limbs now swing in the shadow" claim in `people.md` shows at about 2.5 Hz when still, and every frame only while panning.

### 5. nice-to-have | bug (edge) | `pedestrians.ts:511-512`, `:323-337` | confirmed (probe), reachable only rarely
**Park crowds ignore lifecycle.** `addParkLife` has no `buildProgress >= 100` check, although `isShopfront` has one. `buildBuildingsChunk` draws a construction site (no bench, table or playground) for any park with `buildProgress < 100`.

Probe: with `buildProgress = 30` the bench sitters, orbiter, loop walker and kids still spawn. Parks are placed at 100 by the player (`engine.ts:4723`) and by the AI (`civAi.ts:3750`), so this is reachable only through odd saves.

Related: after a park is bulldozed, its sitters stay for up to 2.5 s because of the rebuild throttle. Probe: 2 sitters were still there 1 s after, and 0 at 3 s.

Suggested fix: add `t.buildProgress >= 100` to the park branch. Optionally let rebuilds bypass the throttle when a park, quay or road tile changed.

### 6. nice-to-have | efficiency | `pedestrians.ts:343-344`, `:490`, `:548-555` | confirmed (timing); GC cost plausible
**The ambient rebuild is slower and allocates more.** The full-map scan runs at most every 2.5 s, whenever `renderDirtyVersion` bumps:

- Median 4.5 to 5.0 ms before, 6.0 to 7.7 ms now. p90 about 10 ms before, 13 to 14 ms now.
- Candidates went from 228 to 644 (cap 480 raised to 960). The cap is not hit on the showcase.
- Each rebuild allocates two fresh 64 KB `Uint8Array`s, one `R` closure per tile (65,536), and about 650 spread-built walker objects.

Two further quirks:
- Above the cap, decimation is `candidates[floor(i*step)]`. It splits couples and children from their leaders (offsets stay), and any change to the candidate count shifts every index, so the whole crowd reshuffles. Long runs are capped at 12 leaders however long they are.
- Swing phase uses the list index `i`, so it jumps after a rebuild.

Suggested fix: reuse module-level scratch `Uint8Array`s (`fill(0)`). Create `R` only for tiles that match a branch. Decimate by group, hashing on the group leader, instead of by index.

### 7. nice-to-have | improvement (dead code) | `models.ts:676-786`, `:29` | confirmed
**The classic figure has no production user.** The branch of `addHumanoidBase` without `looks` (86 lines, byte-identical to before; diffed) is now used only by the soldier-recipe check in `people_looks.test.ts`. `militaryModels.ts` has its own base. `HumanoidOpts.helmet`, `prop` and `hairCol` are ignored in v2. `VehicleGeoBuilder` is exported only for that test. Compatibility is therefore a test, not a render path.

Suggested fix: either delete the classic branch and its test, or move the recipe into the test as a fixture. Mark the exports as test-only if they stay.

### 8. nice-to-have | improvement (drift risk, tests) | confirmed
**Knowledge duplicated across files, and untested.**

- The two bench positions, the picnic table and playground coordinates, the Frame maths and `frontRot` are re-typed in `addParkLife` (`pedestrians.ts:611-715`) with only a comment tying them to `buildParkFurniture` (`buildings3d.ts:74-185`). Exported constants would remove the drift risk.
- `PEOPLE_MARGIN_TRIM = CHUNK*1.5 - 2` silently depends on the renderer's `CHUNK*1.5`.
- The ~25-line limb-swing GLSL is pasted into both the main shader and the depth shader (`materials.ts:77-105` and `:187-209`). It matches today. A shared GLSL string would stop the shadow drifting from the model if a limb mode is added later.
- Missing tests: depth/main parity, a sitter actually on a bench or on a quay with water beside it, the budget and thinning, and the weather-cell rain path (the test only uses the `__peopleRain` override).

### 9. nice-to-have | efficiency/improvement | `peopleLook.ts:131-160`, `materials.ts:123`, `:183` | plausible (not measured on a GPU)
**Decoding the tint costs vertex work.** `dynPeople` runs once per authored vertex, including collapsed ones: `dynLinToSrgb` (3 `pow`) plus palette indexing. Authored vertices per civilian are 921 (pedestrian) and 1461 (commuter), against 468 and 540 before. That is about 140k vertex invocations per frame at the close view versus about 65k before. It runs again in the shadow pass (depth material) when the shadow map refreshes. This is fine on desktop GPUs. An instanced attribute carrying skin/hair/look would remove the `pow` round trip and the 5-bit coat quantisation (up to 7/255 error). It would cost 4 bytes per instance.

### Minor nits (batch)
- `pedestrians.ts:690`: the jogger gets `rainLook: LOOK_UMBRELLA`, so a jogger runs with an umbrella up.
- `pedestrians.ts:170` says `lag` is "a fraction of a leg", but `:996` divides it by `segLen`, so it is a distance in tiles.
- Picnic sitter #2 and the perimeter walker draw from the same hash salts (`R(560+q)`), so they are visual clones: same coat, skin and hair, in about 29% of parks.
- Quay sitters: the figure's shins and feet end up below the quay surface, because seat height equals the quay top, and the feet are not over the water as the comment says. Computed from the model geometry; visually unverified.
- Culling trim: `viewR = cullR - 22` ignores terrain height. Ground at height H shifts the visible footprint toward the camera by 1.73*H. The highest ambient anchor in the showcase is 1.36 (2.36 tiles against a 2-tile margin), so any pop at the bottom corners is under half a tile. Only extreme hills would show it.

## Checked and fine
- **Depth vs main transform.** Same limb pivots (`abs(ds)*0.010`, wing branch on `position.x`) and the same hide collapse. `begin_vertex` and `#include <common>` exist in `depth.glsl.js`. `instanceColor` is declared by the generic vertex prefix. A custom depth material shared across pools is disposed in `disposeDynamicMaterialsNow`, so there is no leak.
- **Tint round trip.** Exact, per `people_looks.test.ts` (JS mirror of the shader). `ColorManagement` is never disabled in `src`.
- **Collapsed props.** Hidden parts become zero-area triangles at one point, in both the main and the depth shader.
- **Classic path.** `addHumanoidBase` without `looks` diffs empty against the old function body, apart from the added early return.
- **Determinism.** No `Math.random`; all hash01-based.
- **Finite output.** All instance matrices finite for targets at (0,0), (255,255) and (128,128), cullR 5 and 300, rain on and off (`DynamicLayer3D.update`, people pools). Pool counts stay under their caps.
- **Sitter geometry.** The bench seat top, picnic seat top and Frame/rot maths match `buildParkFurniture`. Quay sitters stand on quay tiles with a water neighbour, and map or tile replacement invalidates the crowd.
- **Startup.** `createArchetypeGeometries` is unchanged at about 4 ms, and the new shader strings are built lazily at first compile.
- **Picker and follow-cam.** The click picker and follow-cam use instance positions only, so hidden parts do not affect them.

## Measurements

All measured with throwaway vitest scripts in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr6/`. They ran the real `PedestrianManager` against `createShowcaseMetropolis()` with a counting no-op emitter, in Node on this machine. The old code was the pre-merge file (`9829398^1`) copied into the scratch dir with absolute imports. Bookmark cullR values come from the formula in `people.md`: people 33.9, downtown 40.5, coast 46.7, wide 73.5.

| Measure | Old | New |
|---|---|---|
| `update()` ms/frame, 300-frame average, units present | people 0.175, downtown 0.139, coast 0.196, wide 0.328 | 0.163, 0.129, 0.124, 0.218 |
| Ambient rebuild, 60 forced rebuilds, two runs each | median 5.04 / 4.49 ms, p90 10.1 / 10.4 | median 7.71 / 6.00 ms, p90 14.1 / 13.4 |
| Ambient candidates on the showcase | 228 | 644 |
| Peak people per frame, units removed, pan sweep (close / downtown / coast / wide) | 182 / 182 / 182 / 190 | 215 / 208 / 189 / 158 |
| Biggest one-step change in people count | 5 to 9 | 71 / 62 / 37 / 16 |
| `createArchetypeGeometries` median, 15 runs | 3.7 to 4.8 ms | 3.9 to 4.4 ms |
| Authored triangles (pedestrian / commuter / worker / scholar / priest / avatar) | 156 / 180 / 192 / 204 / 222 / 130 | 307 / 487 / 264 / 240 / 291 / 214 |
| Heap churn per frame, steady state, `--expose-gc`, 5000 frames (no source-level allocations; boxed doubles) | about 5.0 KB | about 5.8 KB |
| Touched modules, per-file esbuild minify (models, pedestrians, materials, peopleLook) | 34.5 KB min (about 11.8 KB gz) | about 52.5 KB min (about 19.0 KB gz), so +18 KB min / +7 KB gz |
| `npm run build` main chunk | n/a | 2,471 KB (748 KB gz); the PR adds under 1% of it |

Upload per frame: unchanged by this PR. Each active pool re-uploads its whole `instanceMatrix`, `instanceColor` and `aSwing` buffers (full-array `bufferSubData`, since there are no update ranges). People pools total about 75 KB at their caps (944 instances x 80 B). A worst-case all-pools-active frame is about 218 KB. The cost is negligible; `addUpdateRange(0, count*16)` would trim it if it ever matters.

Not measured: GPU frame time, shader compile time, and anything rendered. The dev server and the capture tool were not used. The umbrella-shadow, quay-leg and vertex-cost points come from geometry and source analysis, not from rendered output.

## Resolution

Fixed in `pedestrians.ts` (pr6 #1, #2, and nice-to-have #5):
- **#1 stride cliff:** removed the `ceil(inView/budget)` stride. Each walker has a stable `keep` hash in [0,1) (from its phase, so companions thin together; sitters hash their seat). A 1024-bin histogram of the in-view walkers' keep values gives the exact cutoff for the budget, so one more walker in view drops about one walker. The budget and the old zoom strides are now smooth functions of the view radius (`ambientBudgetFor`, `zoomKeepFor`).
- **#2 budget not enforced:** pass 1 now computes every walker's real position and counts those (no path anchors); pass 2 emits. Sitters take part in the same keep cutoff, and are hidden from view radius 20 (fade from 14) because the benches are `detail()` props, and in rain. Drawn count over the pan sweep: close 229 to 160, downtown 208 to 160, coast 197 to 124, wide 167 to 80. ms/frame about the same (0.04-0.07 before, 0.07 after, throwaway bench).
- **#5 parks under construction:** `addParkLife` now requires `buildProgress >= 100`.
- Limitation: camera zoom does not reach the people layer, so the sitter LOD uses the view radius as a proxy for `BLDG_LOD_ZOOM`.
- Skipped: #3 (umbrella smoothing) and the other nice-to-haves, out of scope.
- Tests: `src/__tests__/ambient_crowd_budget.test.ts`.
