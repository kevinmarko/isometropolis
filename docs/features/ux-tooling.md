# ux-tooling

The partial run (checkpoint 195a678) landed most of the in-game features. This pass verified each one in a real browser (Playwright, SwiftShader), fixed what was broken, and added the tooling items: `test:fast`, visual regression, the building guide and tests.

## Built

### In game
- **Time-of-day slider and day speed** (`ui/uxTooling.ts`, next to the Day Cycle toggle). The slider scrubs `state.dayTime` and shows an `HH:MM` readout. The speed select (0.25x to 8x) is remembered in localStorage (`isometropolis_day_speed_v1`); main.ts adds the extra `(speed - 1) x 0.014/s` on top of the engine's own 1x day step.
- **Smooth 90 degree rotation** (`render3d/cameraTween.ts`). `cam.rotation` still flips at once, so the sim, the 2D overlays and the legacy screen-to-tile maths are exact at the final heading. The renderer gets a decaying visual `viewYaw` plus `viewOffset` (300 ms, ease-in-out cubic). Q/E pressed mid-turn retargets without a jump. The tween is disabled under `prefers-reduced-motion`. The 2D overlay canvas is cleared during the swing, because it is drawn for the final heading.
- **3D data overlays** (`render3d/overlays3d.ts`): a traffic heatmap ribbon on roads, bridges and highway decks, and land value and pollution tints draped on the lifted terrain. These are no longer toggled from their own panel: the old "3D Data Overlays" card was removed (2026-12-06) because the World Overlays buttons read better. The Traffic button in World Overlays still paints the 3D heatmap (and the Gaps button the 3D gap markers); the Land Val tint and the pollution tint have no button any more (the layers stay in `overlays3d.ts` and in `window.__isoDebug.setOverlays`). The one thing that had no World Overlays equivalent, the **Transit lines** toggle, and the **Replay tour** button now sit at the bottom of the World Overlays card, and the trip-purpose chips moved to the Traffic Diagnosis card (shown while World Overlays is on Traffic).
- **Click inspection** (Inspect tool):
  - A building opens an info card (level, condition, zone, power, water, land value, pollution, noise, crime, historic) with a pulsing gold 3D outline sized from the real chunk geometry (`render3d/inspectHighlight.ts`).
  - A car, bus, tram or pedestrian locks the follow camera onto it (`render3d/dynamicPicker.ts`, `render/followCam.ts`). The follow diary shows kind, ward, speed and time followed. Esc or the Follow button releases it, and the camera also lets go about 1.2 s after the agent despawns.
- **Onboarding tour** (`ui/tour.ts` holds data and logic; the card is in uxTooling.ts). Seven steps fly the camera (`flyTo`), turn it the short way round, preview night, and switch overlays on and back off. It pulses the relevant HUD control. It shows once for a fresh showcase (`isometropolis_tour_seen_v1`; skipping counts as seen), is replayable from the World Overlays card, and never auto-starts under automation (`navigator.webdriver`) or for returning saves.

### Tooling
- **`npm run test:fast`**: `vitest.config.ts` defines two projects. `fast` is everything except `HEAVY_TESTS`; `heavy` is the nine E2E/simulation files that account for about 325 of the 360 test-seconds. `npm test` runs both, so it is the full suite, unchanged. New test files land in `fast` automatically; add one to `HEAVY_TESTS` if it takes more than a few seconds.
- **`tools/visual-regress.mjs`** captures the HANDOFF bookmarks the same way as `capture.mjs` (both now share `tools/captureLib.mjs`) and diffs them against `captures/reference/*.png`. It freezes the animation clock (`__isoDebug.freezeTime`) and crops to the 3D canvas, so the HUD ticker is ignored. Not part of `npm test`.
  ```bash
  node tools/visual-regress.mjs --update      # make references (on a known-good commit)
  node tools/visual-regress.mjs               # compare; exit 1 on regression
  node tools/visual-regress.mjs --shots=coast,night --threshold=0.01 --pixel-tol=16 --max-mean=3
  ```
  A shot fails when more than `threshold` of its pixels change by more than `pixel-tol`/255, **or** when the mean per-pixel difference exceeds `max-mean`. The second rule catches global lighting and grade shifts, which move every pixel a little. Measured on SwiftShader: an unchanged build gives 0.1–0.25% changed with mean 0.9–1.3; moving the coast shot's time of day from 0.38 to 0.30 gives 1.8% with mean 7.0, which fails. The only remaining run-to-run noise is one ship whose motion is not on the frozen clock. Diff images (changed pixels in red over a dimmed frame) go to `captures/visual-regress/`.
  References are **per machine**: SwiftShader and Metal never match pixel for pixel, and `captures/` is gitignored. Make them once on your machine with `--update`.
- **`tools/capture.mjs`** has the same CLI and output as before. It now also runs off the Mac: it falls back from the hard-coded Playwright path and Chrome/Metal flags to `require('playwright')` with SwiftShader.
- **`docs/guides/adding-a-building.md`**: registry → builder → kit helpers → `detail()`/LOD → tests and capture.

## Fixed in this pass (the partial run's code)
1. **Picking during the rotation tween.** Before, clicks and hover were silently dropped for the 300 ms swing. Now `pickTileAtScreen` casts the real view ray through the swung camera (`tweenedCamera` + `pickGroundAtScreen`: march down the terrain height field, then bisect), so a click lands on the tile drawn under the cursor. In the browser with the tween still running, 4/4 projected tiles picked back to themselves.
2. **Jump at the start of every rotation.** `rotateCameraBy` re-centres on the tile under the screen centre and corrects for its elevation, so the new look target is not the old one, and the tween only swung the heading. It now also eases a look-target offset. Measured first-frame movement of a ground point is 0.01–0.2 px, including on hills.
3. **Click-to-follow flew the camera to the map origin.** `pickDynamicAt` stored the instance position in a scratch vector that `worldToScreen` then overwrote with the projected (NDC) position, so every followed car was "at" about (0, 0) and was released 1.2 s later. `worldToScreen` now has its own scratch vector, and a regression test fails on the old code.
4. **Ambient effects were clickable.** The picker matched every `dynamic-*` instanced mesh, including boat wakes, night light trails, gulls, sailboats and kayaks added by other workstreams. It is now limited to the agent archetype pools (`ARCHETYPE_IDS`).
5. **Follow tracking** now predicts the next position from a smoothed velocity, so it doesn't hop to the car behind in a queue. It also centres elevated agents (bridges, hills) where they are drawn (`groundPointUnder`), not on the ground below them.
6. **Overlay rebuild rate.** `renderDirtyVersion` bumps on every sim macro tick (0.34 s at 3x), so the overlays were rebuilt that often. A version change now rebuilds at most every 0.5 s (`OVERLAY_VERSION_MIN_SEC`). Toggling a layer or moving the view far still rebuilds at once, and the 1.5 s refresh is unchanged.
7. **The tour turned the long way round** (three +90 steps for one -90). It now uses `shortestRotationSteps` and syncs the compass.
8. The building card follows its building during the swing instead of freezing.

## Fixed in the second review pass
1. **Mid-swing picks used the wrong camera.** `pickTileAtScreen` rebuilt the swung camera at the pointer event's time, but the screen shows the frame drawn earlier. At the swing's fastest point the view turns ~15 degrees per 60 fps frame, so one frame of skew moved a click up to 5.4 tiles at the screen corners (9.4 at 30 fps). The render loop now records the frame's tween time (`RotationTween.markDrawn` / `drawnMs`) and picking uses it. In the browser (SwiftShader, default 300 ms swing, click 30 ms after a frame) the old code picked 400-500 px from the cursor; the new one picks the tile under it (0-15 px from its centre).
2. **Fast panning starved the tints.** A running tint job was thrown away whenever the view moved more than `TINT_RECENTRE` (14 tiles), so at ~45 tiles/s no tint ever finished. A running job now finishes; the follow-up starts from the newest centre. Only re-enabling the layer or a new map abandons a job.
3. **Re-enabling a tint faded in the old one** (stale values, possibly another window) while the new build ran. Switching a layer off now drops its "has geometry" flag, so it fades in only once fresh.
4. **Wheel zoom and WASD/arrow pans during a swing** worked in the final heading's screen space while the picture was still swung (the cursor anchor drifted; keys panned sideways). Both now snap the swing to its end first, as a drag-pan already did.
5. **Follow tracking after a hitch.** The tracker sees positions placed by the previous render, i.e. moved over the previous frame's dt, but prediction used the current dt: after 16 ms then 100 ms it overshot ~0.8 tile at 10 tiles/s and could latch onto the next train carriage. It now uses the previous frame's dt.
6. **Tint builds cache terrain heights** (`TileHeightCache`, shared by both tints): land value 56.5 ms -> 10.1 ms per rebuild on the showcase city once warm (61.6 ms cold), output identical to the old code up to float32 rounding. See below for the invalidation rules. Also fixed: a tint window entirely off the map (view panned past an edge) no longer allocates a negative-size array.
7. **The mid-swing ray pick** memoises the tile surface across its samples (`surfaceHeightSampler`, ~12 samples per tile) and starts at `maxSurfaceHeight` (the highest tile's lifted height plus one terrace step) instead of a fixed Y = 4. It also clamps the march step (`MIN_PICK_STEP`): a step of 0 used to loop forever.
8. **visual-regress** refuses (exit 2) to capture from a build without `__isoDebug.freezeTime`, instead of silently writing references with moving cars and water.

## Overlays are a separate layer
`DataOverlays3D` owns one `THREE.Group` (`data-overlays-3d`) with three transparent, vertex-coloured meshes: `depthWrite:false`, polygon offset, no shadows, frustum culling off. It never writes to tiles or calls into the chunk pipeline. Checks:
- unit test (`uxTooling.test.ts`): own group, tiles unchanged, fade-in, rebuild cadence, dispose removes it;
- browser: `renderDirtyVersion` is unchanged by toggles, and chunk-mesh churn while toggling five times (5) equals a no-toggle control window (4: background lazy chunk builds).

Cost: 0 draw calls and 0 triangles while off (meshes invisible); +1 draw call per layer when on. At the default downtown view: traffic 864 triangles, land value 23.8k (an 89x89 tile window around the view centre, sloped tiles 2x2), pollution 872. Build cost on the showcase city (CPU, measured in Node): land value 60 ms, pollution 2.9 ms, traffic 3.2 ms. Land value was 417 ms before the code review fix, which builds each tile's terrain surface once instead of on every height lookup. An earlier version of this doc said 7.5 ms for all three, but `lastBuildMs` only held the last layer built; it now holds the total for an update. Traffic refreshes every 1.5 s. The tints refresh every 10 s and on a world change at most every 3 s, plus immediately on toggle or after the view moves 14 tiles.

Tints are **time-sliced** (`tintGeometryJob`, a generator that yields after every tile row). Each frame spends at most `TINT_SLICE_MS` (3 ms) on tints, with one row per frame guaranteed so a job always finishes. The previous tint stays visible until the new one is complete, and a newly toggled layer fades in only once it has geometry. Traffic (about 3 ms) is still built in one go, but it runs first and counts against the same budget. Measured on the showcase city in Node:

| Case | Worst frame | 90th percentile | Frames to finish |
|---|---|---|---|
| Land value switched on | 4.6–5.0 ms | 4.2 ms | 20 (~0.33 s) |
| Recentre with all three on | 5.4–5.9 ms | 4.4 ms | 20 |

Before time-slicing, land value cost one 60 ms frame (417 ms before the first review fix). The total work was then unchanged (~65 ms) but spread out; about 70% of it was terrain-surface evaluation (`naturalTileSurface`). The second review pass caches those heights across rebuilds (`TileHeightCache`, 9 samples per tile), which takes a warm land-value rebuild to ~10 ms. A tile's entry is reused while (a) the mesh's `geoVersion` is unchanged (it bumps when elevation, water or building pads change, which also covers the shore-distance field: that is derived from the water tiles) and (b) its 3x3 neighbourhood has the same natural / sand flags (zoning, roads, decks, tunnels and lava change whether a tile is terraced; sand changes the beach profile). Those are all the inputs of `naturalTileSurface`; a test checks cached and fresh builds stay identical after zoning and after raising a hill. Building the highlight adds 2 draw calls while a card is open. stats3D with everything off is unchanged (coast 87 calls / 511k triangles in this environment).

## Tuning
- Rotation: `ROTATION_TWEEN_MS` (cameraTween.ts). Debug: `__isoDebug.ux.setRotateMs(ms)`.
- Overlays: `OVERLAY_REFRESH_SEC`, `OVERLAY_VERSION_MIN_SEC` (traffic), `TINT_REFRESH_SEC`, `TINT_VERSION_MIN_SEC`, `TINT_SLICE_MS` (tints; per instance `DataOverlays3D.tintSliceMs`), `TINT_RADIUS`/`TINT_RECENTRE`, `*_ALPHA`, `ROAD_INSET` and the colour ramps `trafficColor` / `landValueColor` / `pollutionColor`.
- Picking: the `maxPx` pick radius in `pickDynamicAt`, and the tracker `radius` in `trackDynamic`.
- Tour: `TOUR_STEPS` in tour.ts (focus, `rot`, `dayTime`, `overlays`, `anchor` selector).

## Debug hooks (`window.__isoDebug`, localhost only)
`ux.startTour() / tourStep(i) / endTour()`, `ux.setOverlays({...}) / flags() / overlayTris()`, `ux.rotate(±1) / rotating() / setRotateMs(ms)`, `ux.inspectBuilding(x, y) / closeInspect()`, `ux.followAtScreen(sx, sy) / followState()`, `ux.pickAt(sx, sy)` (picks exactly as a click does), `ux.surfaceHeight(x, z)`, `ux.viewport()`, and `freezeTime(sec | null)`.

## Files
- In game: src/main.ts, src/ui/uxTooling.ts, src/ui/tour.ts, src/render3d/cameraTween.ts, src/render3d/overlays3d.ts, src/render3d/dynamicPicker.ts, src/render3d/inspectHighlight.ts, src/render/followCam.ts, plus a small hook in renderer3d.ts (`viewYaw` / `viewOffset` options).
- Tooling: vitest.config.ts, package.json (`test:fast`), tools/captureLib.mjs, tools/capture.mjs, tools/visual-regress.mjs, docs/guides/adding-a-building.md.
- Tests: src/__tests__/uxTooling.test.ts (37 tests, about 2.5 s; the overlay tests build tints one row per frame).

## Known gaps
- Overlays are shown in the 3D surface view only. The 2D overlay modes (`OverlayMode`) are separate and unchanged.
- The pedestrian pick radius is 16 px. At far zoom, people are a few pixels tall and close together, so the nearest one wins.
- The follow tracker re-finds its agent by kind and proximity each frame; the dynamic layer has no stable agent ids. Two identical cars crossing at the same spot can still swap.
- The minimap was not changed.
- Visual-regress references must be made per machine. CI would need a pinned GPU or software renderer.
