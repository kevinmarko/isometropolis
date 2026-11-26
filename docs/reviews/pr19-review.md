# Post-merge review: PR #19 "ux-tooling review fixes: drawn-frame picking, tint starvation, terrain height cache"

Merge commit 49598fd (diff `49598fd^1..49598fd`: +512/-103, 11 files). Reviewed in the batch that is being tested (35d1d7f, which adds PR #20 on top; PR #20 does not touch these files). Line numbers are at 49598fd. Tests: `uxTooling.test.ts` passes 37/37 there.

## Verdict

The PR does what it says and I found nothing blocking. The correctness work is sound: drawn-frame picking is correct before the first frame, with 3D off and after a cancel; the new `rotTween.cancel()` calls do not fight the tour or the follow camera; a running tint job can no longer starve; and the height cache never served a wrong height in 160 random edit batches (water, sand, lava, zones, roads, elevation) on the showcase city. `maxSurfaceHeight` is a true upper bound (0 violations in 24 random worlds plus a dense scan of the showcase). The ray pick is 13x cheaper (524 to 40 us per pick). The main weakness is the headline optimisation. The tint height cache is flushed by `TerrainMeshCache.geoVersion`, which bumps whenever any building or farm appears anywhere on the map. In a running sim that is every other world tick, so a tint rebuild four seconds after the last one was a 100% cache miss in all 15 rebuilds I measured, and cost the same as before the PR (about 31 ms). The 5-8x speed-up only holds when the sim is paused or the world is quiet, and the docs say otherwise. There are also a few small gaps: a stale tint after a world swap (the second half of PR #2 F3), a cache key that is built from a stale snapshot, wheel zoom snapping the swing, and eager allocation of 2.5 MB. No findings are blocking: 1 is should-fix and 6 are nice-to-have.

## Findings (most severe first)

### F1. The tint height cache is flushed by every building anywhere, so it barely helps in a live game (should-fix, efficiency, confirmed by measurement)
`src/render/terrainMesh.ts:132-157` (`isPadFlag` goes into `gKey`, any `gKey` change does `this.geoVersion++`), `src/render3d/overlays3d.ts:200-206` (`mesh.geoVersion !== this.geo` drops the whole 65,536-tile cache).
- `NON_PAD_STRUCTURES` is just none/road/bridge/rail/canal/aqueduct/pedestrian street. Every other structure is a pad, so a farm, a house or a lumber camp appearing anywhere flips `isPad` and bumps `geoVersion`. The cache then forgets all tiles, including ones 100 tiles outside the tint window.
- I ran the showcase city for 220 world ticks (4 realtime steps plus one `stepWorldTick` each, about 300 s of game time at 1x). `geoVersion` bumped on 111 of 220 ticks (50%, in practice every second tick, about every 2.7 s). The causes are new farms, houses, shrines, lumber camps and removed roads.
- Version-triggered tint rebuilds are at least `TINT_VERSION_MIN_SEC` = 3 s apart. Rebuilding land value every 3 ticks (about 4 s) with one persistent cache gave 15 rebuilds out of 15 at 100% miss (4823 of 4823 tiles). The build took 31-38 ms, against 30-31 ms with a brand-new cache and about 34 ms before the PR.
- So the 56 to 10 ms (docs) / 34 to 4.4 ms (my measurement) win only applies while the sim is paused, or between two builds inside one quiet window (for example a fast pan with no building spawning). The doc text "terrain almost never changes between two builds 10 s apart" is wrong for a developing city. The time-slicing from PR #2 still bounds the frame cost, so this is not a regression, just a cache that mostly misses.
- Fix: invalidate locally. `rebuildIfNeeded` already compares `gKey` per tile, so have it bump a stamp per 16x16 block for every block within about 3 tiles of a changed tile (the blur and Catmull-Rom reach 2-3 tiles), and within `SHORE_HALO` (9, exported from terrainField.ts) when `wKey` changed. Store that block stamp per tile in `TileHeightCache` instead of the global `geoVersion`. At minimum, fix the doc claims.

### F2. A world swap with a tint on still shows the old map's tint for about 14 frames (nice-to-have, bug, confirmed with a probe)
`src/render3d/overlays3d.ts:456` (`layer.hasGeo = false` only in the `!on` branch) and `:471-474` (`mustRestart` when `lastTiles !== tiles`).
- This is the second half of PR #2 F3. The PR fixes re-enabling (new test) but not new game or load while a layer is on. The job restarts, but `hasGeo` stays true and the opacity stays at 1, so the previous map's tint stays at full opacity on the new map until the first build lands.
- Probe: land value on and steady at opacity 1.00, then `update()` with a cloned `tiles` array: old geometry drawn at opacity > 0.5 for 14 frames (about 230 ms at 60 fps, default 3 ms slice), then swapped.
- Fix: when `layer.lastTiles !== tiles` (a new map, not a first enable), also set `layer.hasGeo = false` so the old tint fades out while the new one builds.

### F3. The cache key comes from a job-start snapshot, but the cached heights come from the live tiles (nice-to-have, bug, confirmed with a probe, cosmetic)
`src/render3d/overlays3d.ts:264-270` (`flags` snapshot at job start), `:312-314` (`key` from the snapshot, `lookup` evaluates live tiles on a miss).
- If a tile is edited while a job is running (a job spans 5-20 frames) and the edit is undone before the next job starts, the slot holds heights of the edited state under the key of the original state. The next build hits it.
- Probe: on the showcase, a sloped natural tile (103,93), job started, zoned `commercial` mid-job, un-zoned afterwards. The next cached build differs from a fresh-cache build (`cached == fresh` is false). The same sequence on a flat tile matches. The slot stays wrong until the tile's 3x3 flags change or `geoVersion` bumps.
- Effect: the tint drapes a few hundredths to a terrace step (up to about 0.34 world units) off the ground on 1-9 tiles. It is a translucent overlay, so this is cosmetic. It needs an edit and its revert within a few frames, so it is rare.
- Fix: on a miss, recompute the key from the live tiles (the same 3x3 loop over `isNaturalTile`/sand) and store that, so the stored key always describes the stored heights. A later snapshot key that differs then just misses.

### F4. Wheel zoom snaps the whole remaining swing in one frame, including trackpad inertia (nice-to-have, improvement/UX, confirmed by code trace; frequency plausible)
`src/main.ts:1514` (`rotTween.cancel()` in the wheel handler).
- Cancelling takes the picture straight to the final heading, which is up to 90 degrees in one frame. A trackpad scroll keeps sending wheel events for roughly a second after the fingers lift, so pressing Q/E shortly after scrolling cancels the swing on the next wheel event. The rotation then never animates, which undercuts the PR's own smooth-rotation goal. The same happens during the tour's `rot` steps (the wheel already cancelled the tour flight; now it also snaps the swing).
- Held WASD/arrow keys do the same every tick (`:1949`). That is intended and matches mouse drag.
- Fix: during a swing, zoom about the screen centre (which is the swing's pivot) instead of snapping, or find the anchor with `pickTileAtScreen`, which already casts the real mid-swing ray, and apply the zoom in the final heading from that anchor.

### F5. 2.5 MB allocated at import, plus new references that keep an old map alive (nice-to-have, loading/memory, confirmed)
`src/render3d/overlays3d.ts:194` (`Float32Array(MAP_SIZE*MAP_SIZE*9)`), `:226` (`export const tintHeightCache = new TileHeightCache()`), `src/render3d/terrainField.ts:456-473` (`boundMesh`/`boundTiles`).
- `MAP_SIZE` is 256, so the heights array is 589,824 floats (2.25 MiB) and `keys` is 64k ints (256 KiB), allocated when the module loads even if no overlay is ever turned on. The cost is negligible in time (0.05 ms per construction) but it is resident for the whole session.
- `TileHeightCache.tiles` and `boundTiles` hold the last `tiles` array (65,536 Tile objects). After a new game or load the old map stays reachable until the next tint build, or the next mid-swing pick. `terrainField.getField` (`cacheTiles`) already does this, so it is one more of the same.
- Fix: compute the max elevation inside `rebuildIfNeeded`'s existing per-tile loop and expose `mesh.maxElevation`. That drops the module-level cache, the extra 65k-tile scan (0.3 ms measured, only on a `geoVersion` change) and the `tiles` reference. Hang the height cache off the mesh and allocate it lazily on first use.

### F6. Duplicated interpolation and thin test coverage of the risky parts (nice-to-have, improvement, confirmed)
- `terrainSurfaceHeightAt` (`terrainField.ts:478-493`) still inlines the diagonal/bilinear interpolation that `tileHeightSampler` (`:415-433`) implements. They now sit in one file, and the new test asserts exact equality (`toBe`) on 4000 samples, so drift is caught. It could still be `tileHeightSampler(mesh, tiles, tx, ty)(x - tx, z - ty)`.
- The cache test builds `hillyTiles()`, which has no water, so the shore field and beach-cap path (the riskiest input to `naturalTileSurface`) is not exercised. My fuzz (160 batches of 1-3 random edits on the showcase, cached vs fresh `positions` compared bit for bit) found no mismatch and runs in about 5 s under load. A trimmed version (30 batches) would make a good regression test. Tests are also missing for the world-swap case (F2), a mid-job edit (F3) and the wheel/key cancels (they live in main.ts).

### F7. `visual-regress.mjs` still sleeps a fixed 4.5 s per shot (nice-to-have, improvement, confirmed unchanged)
`tools/visual-regress.mjs:58` (`settleMs: 4500`), `tools/captureLib.mjs:107` (`waitForTimeout(settleMs)`).
- PR #2 F6 is not addressed. The PR added the `freezeTime` guard (`captureLib.mjs:78-92`, exit 2), which is correct, but chunk meshing is still waited on by clock. On a slow renderer a half-built chunk can read as a regression.
- Fix: poll `__isoDebug.stats3D().buildMs`. It is reset to 0 when a frame did no build work (`renderer3d.ts:1482`), so ten consecutive zero samples with a 20 s cap is a reliable settle test.

## Checked and fine

- **Drawn-frame picking (`RotationTween.drawnMs`/`markDrawn`)** (`cameraTween.ts:124-129`, `main.ts:199-202`, `:2013`). All four cases were checked by code trace and by probe:
  - No frame drawn yet: `drawnMs = -Infinity`. Idle gives `active` false. After `start()`, `t = -Infinity` clamps in `easeInOutCubic`, so `k = 1` and the yaw is the full `yaw0` (-1.5708) with offset (-1, 1). That is the old heading, which is what the screen shows, and nothing is NaN.
  - Start after an idle period: `drawnMs` is older than `startMs`, so the pick again sees the old heading until the first new frame is marked.
  - After `cancel()`: `running` is false, so `active(drawnMs)` is false (stale `drawnMs` is harmless) and the legacy final-heading path is used. The only mismatch is the one frame between the cancel and the next draw, which was already true before.
  - 3D off, underground view or no renderer: `in3D` is false, so `drawnMs` is never read. `markDrawn` only runs with `draw3D`, and the first frame after switching back marks before it renders.
  - The side effect of `active()` (clearing `running` when `t >= 1`) cannot clear early, because `drawnMs <= nowPerf` always, and `start()` and `markDrawn` both use `performance.now()`.
- **`rotTween.cancel()` on wheel and key pans vs tour and follow camera.** The tour's `onStep` calls `rotateCamera` (starts a swing) and then `flyTo`. A user wheel or key press cancels both the swing and the flight, which is consistent with the existing `flight = null`. `flyTo` still releases the follow (447499c), Esc still releases the follow before skipping the tour, and the wheel never touches the follow camera. No fight. Held keys cancel the swing every tick, but they also cancel the flight and the follow every tick, so a stuck key was already fatal for those.
- **Follow-cam prevDt** (`followCam.ts:93-100`). The tracker reads positions the last render placed, which moved over the previous dt, so using `prevDt` is right. The first step falls back to `dt` with `vx = 0`, which is harmless. The zero-dt early return leaves `prevDt` one tick stale, which at most over-predicts by `v * dt` (about 0.16 tile at 10 tiles/s) for one frame, well inside the 1.4 tile tracker radius.
- **Tint staleness.** A job built for an old `tiles` array is always dropped (`mustRestart`). Re-enable no longer fades the old tint in (verified by the new test). A job that finishes after the view has moved is followed immediately by a build from the newest centre, so a finished tint is at worst one job old. Per-frame cost is bounded by `tintSliceMs` plus one forced row: the worst row is 0.41 ms warm / 1.56 ms cold, panning at 12 tiles/s with all three layers on gave 0.24-0.28 ms per frame on average and p99 3.3-3.8 ms. The 32 ms first frame in that run is cold JIT and the first traffic build, not steady state.
- **Terrain height cache invalidation** (correctness, not effectiveness). The key (3x3 natural/sand flags) plus `geoVersion` covers every input of `naturalTileSurface`: the neighbours' `isNaturalTile`, sand, elevation, pads and water (the shore field is derived from the water tiles, which are in `gKey`). The fuzz found 0 mismatches in 160 batches. Identity changes of `mesh` or `tiles` flush it. Output equals the pre-PR geometry up to 1.2e-7 (float32 rounding) for both tints, same triangle counts (22,402 land value, 872 pollution).
- **`maxSurfaceHeight`.** The bound is `liftRelief(maxE * ELEV_UNIT) + ELEV_UNIT`. Terracing rounds up by at most 0.455 of a unit (the riser reaches 1 at a fractional part of 0.545), the blend is convex, and the beach cap only lowers. Showcase: ELEV_UNIT 0.3402, bound 2.2113, dense-scan peak 1.8711 (1,048,576 samples). Random worlds: 0 violations in 24, minimum slack 0.3402. A flat map gives a bound of `ELEV_UNIT`, which is still above the ground.
- **Pick accuracy.** 4000 picks (40 camera centres x 4 headings x 25 points, zoom 0.55/1.2/2.6): 3 land on a different tile from the old pick (maxY 4), at most 0.59 tile apart. Against a 0.01-step reference the old pick is wrong 0 times and the new one 1 time. This is march-phase noise at a terrace edge (start height shifts where the samples fall), not a missed hill.
- **Tooling.** The `fatal` flag survives `shoot`'s retry catch and exits 2 after closing the browser. A non-fatal error still escapes without closing it, as before.
- **Bundle and startup.** No new startup work other than the 0.05 ms allocation in F5.

## What this PR resolves from the PR #2 review

- F3 (stale tint on re-enable): half. The re-enable case is fixed (`hasGeo = false` when off, test added). The world-swap half is not (new F2).
- F8 first bullet (`tileHeightSampler` copy drifting from `terrainSurfaceHeightAt`): partly. The sampler now lives next to the original in terrainField.ts and a test asserts exact parity, but the interpolation is still written twice (new F6).
- F9 "WASD pan during the swing moves along the final heading's axes": fixed (key pans now `cancel()` the swing).
- Not touched: F4 (sun/shadow switch on the first swing frame), F5 (building card is a snapshot), F6 (fixed 4.5 s sleep, now F7), F7 (tour start forces synchronous chunk builds), F8 bullets 2-4 (guide counts, `HEAVY_TESTS`, pool test), and F9's other bullets (`offsetAt` still allocates a `{x:0,z:0}` per frame at cameraTween.ts:110, `void dtSec` at overlays3d.ts:439, the misplaced "Screen -> tile pick" JSDoc at main.ts:190, vitestSetup header, click sound on every tour step, innerHTML).

## Measurements

Node via vitest probes on the showcase city, against `git archive` copies of 49598fd^1 (base) and 49598fd (merged) in the scratch dir `rev-pr19/`. The machine was under heavy load (load average about 16 on 10 cores), so absolute times are inflated; medians are used where noted. Probes are in `rev-pr19/probe/`.

| What | Result |
|---|---|
| Bundle (`vite build`, base vs merged) | 2,523.53 kB (765.36 kB gzip) to 2,525.03 kB (765.98 kB gzip): +1.50 kB, +0.62 kB gzip |
| Land-value tint build, 89x89 window, median of 7 | old 33.9 ms; new cold 33.5 ms; new warm 4.4 ms. Second run (single sample each): old 33.8, cold 40.2, warm 6.9 ms |
| Pollution tint build, median of 7 | old 1.6 ms; cold 1.7 ms; warm 1.2 ms |
| Tint job step costs (first step / worst row) | old 1.48 / 1.24 ms; new cold 1.34 / 1.56 ms; new warm 0.73 / 0.41 ms (90 steps) |
| Tint geometry, old vs new | same topology, max position difference 1.19e-7, 22,402 and 872 triangles |
| Cache hit rate in a live sim (showcase, rebuild every 3 ticks, about 4 s) | 15 of 15 rebuilds at 100% miss (4823 of 4823 tiles); 31-38 ms each vs 30-31 ms with a fresh cache |
| `geoVersion` bump rate in a live sim | 111 bumps in 220 world ticks (50%), causes: farms, houses, shrines, lumber camps, roads removed |
| Ray pick, old vs new (4000 picks) | 524 us to 40.5 us per pick (13x); includes both the memoised sampler and `maxY` 4 to 2.21 |
| `maxSurfaceHeight` scan of 65,536 tiles | 0.3 ms (only on a `geoVersion` change, only while swinging) |
| Overlay `update()`, all three layers on, 12 tiles/s pan, version bump every 20 frames, 30 s at 60 fps | 0.24-0.28 ms average, p99 3.3-3.8 ms, worst warm frame 7.5 ms |
| World swap with a tint on | old tint at opacity above 0.5 for 14 frames (about 230 ms) |
| `new TileHeightCache()` | 0.053 ms each, 2.25 MiB heights + 256 KiB keys |
| Cache fuzz (160 edit batches, showcase) | 0 mismatches, cached vs fresh |
| `uxTooling.test.ts` at 49598fd | 37/37 pass, 2.1 s |

## Resolution

Fixed on branch `worktree-agent-af0ee7c7440afed0e` (F1, F2, F3; the rest untouched).
- F1 fixed: `TerrainMeshCache.blockStamp` holds a stamp per 16x16 block. `rebuildIfNeeded` bumps only blocks within 4 tiles of a changed tile (gKey or pad elevation) and within 12 tiles of a water change. `TileHeightCache` compares the block stamp instead of `geoVersion` (which still bumps, for `maxSurfaceHeight`). Measured on the showcase over 60 ticks, rebuilding every 3 ticks with one worker: median 13.4 ms at 0% hits before, 6.0 ms at 77% hits after (the misses are real edits inside the window).
- F3 fixed: a miss stores the key computed from the live tiles, so the stored key always describes the stored heights.
- F2 fixed: a tint layer whose `tiles` array changes clears `hasGeo`, so the old tint fades out.
- F5 partly: the cache arrays are allocated lazily. The module-level cache and `boundTiles` references remain.
- Tests: `src/__tests__/tintHeightCache.test.ts` (6 tests; 5 fail on the old code).
