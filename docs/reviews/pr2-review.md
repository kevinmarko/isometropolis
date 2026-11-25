# Post-merge review: PR #2 "ux-tooling: verify and fix partial features, add test:fast, visual regression, building guide"

Merge commit 4506e1a (diff `4506e1a^1..4506e1a`: +1525/-134, 15 files). Reviewed against current main (b607a23), which includes PR #14's CI changes.

## Verdict

The PR does what it says, and I found nothing blocking. The camera work is sound. The mid-rotation picking ray, the retargetable tween and the first-frame offset agree with the legacy picker on 96-99.7% of random clicks and cost 0.03-0.3 ms per pick. The click-to-follow aliasing fix and the ambient-pool filter are correct. The overlay rate-limit and time-slicing work: with all three layers on, they cost 0.27 ms per frame on average and 4 ms worst case, and I could not make an overlay stay stale after an edit. No new window or document listeners were added, so there is nothing to dispose. The PR adds about 1.9 kB gzip to the bundle and nothing eager at startup. The `fast`/`heavy` split is correct on current main: 25 + 10 = 35 files, disjoint, nothing missing. The real problems are in the first-run tour, which fights the follow camera and pins the time of day while telling the user to drag the time slider. There are also several small staleness and robustness gaps, listed below. No findings are blocking: 2 are should-fix and 7 are nice-to-have.

## Findings (most severe first)

### F1. The tour and the follow camera fight each other (should-fix, bug, confirmed by code trace)
`src/main.ts:1816-1830` (tour `onStep`), `:1933-1934` (tick), `:1619` (Escape handler).
- Step 3 ("life") tells the player to click a car to ride along. Starting the follow does not stop the tour, and `onStep` never calls `followCam.stop()`.
- When the player presses Next, `flyTo()` sets `flight`. The tick runs `if (flight) stepFlight(...) else if (!manualPanning && followCam.isActive) followCam.updateCamera(...)`. So the camera flies to the next step's focus, and as soon as the flight ends the follow camera pulls it back to the car. Steps 4-7 (rotate, time, overlays, finish) never frame their focus area for a player who followed a car.
- The step text says "press Esc or Follow to let go". But the Escape handler checks `tour.active` first and skips the whole tour. Esc cannot release the follow while the tour is open.
- Fix: in `onStep`, call `followCam.stop(); syncFollowCamUI();` unless `step.id === 'life'`. Also let Esc release an active follow before it skips the tour, or reword the step text.

### F2. Tour step "Time of day": dragging the slider does nothing, and it snaps back (should-fix, bug, confirmed by code trace)
`src/main.ts:1826`, `:2003`, `:2013`, `:1774-1777`.
- Step 5 sets `tourDayOverride = 0.78`. The renderer is given `dayTimeOverride: photoDayTimeOverride ?? tourDayOverride`, and `ux.syncTime(...)` is fed the same override.
- The step body says "Drag the time slider to move the sun". Dragging calls `setDayTime`, which writes `state.dayTime`, but the render keeps using 0.78 and the slider is reset to 0.78 on release. The sun never moves, and `hasUnsavedChanges` is set for nothing.
- Fix: in the `setDayTime` dep, clear the override with `tourDayOverride = null`. Dragging then takes over the preview, and the tour ends the override on the next step anyway.

### F3. A re-enabled (or world-swapped) tint layer fades in showing its old geometry (nice-to-have, bug, confirmed with a probe)
`src/render3d/overlays3d.ts:394` (`target = on && layer.hasGeo ? 1 : 0`) and `:398-402` (the `!on` branch).
- `hasGeo` is never cleared. Turn Land value off, edit the map, turn it on: the old tint fades in while the new job builds.
- On the showcase this was 11 frames (about 176 ms at 60 fps) with opacity up to 0.87 on pre-edit geometry. The same happens when `state.tiles` is replaced (new game or load) while a tint is on. The old map's tint stays visible until the first job finishes (16 frames).
- Traffic is unaffected, because it is built synchronously in the same `update()`.
- Fix: set `layer.hasGeo = false` once an off layer has faded to 0. In the stale branch, also set it to false when `!layer.wasOn || layer.lastTiles !== tiles`. The existing `target` expression then fades the old tint out and the new one in.

### F4. The sun and shadow direction switch to the final heading on the first frame of a rotation swing (nice-to-have, bug, confirmed by code trace; the visual pop was not captured)
`src/render3d/renderer3d.ts:1505` (`towardCameraDir(rot)` inside `updateLighting`), `:1621-1625` (`rot = getCameraRotation(cam)` is the final heading), `:1687` (`rot !== lastShadowRot` forces one shadow refresh).
- The sun is camera-relative: `hx,hz = -right - toward*(0.3+sweep)`. For heading 0 that is (-1.3, 0.7) and for heading 1 it is (0.7, 1.3) in world space.
- The camera tween swings the picture over 300 ms, but the light is at the new heading from frame 1. So every shadow flips side and every lit face changes in one frame, then the picture rotates under a world-fixed light.
- That cancels part of the smoothness the tween exists to give. It was already true before this PR (the tween landed in the checkpoint), but the PR claims smooth rotation.
- Fix: pass the tween's `viewYaw` into `updateLighting` and rotate `(tdx, tdz)` and `(rightX, rightZ)` by it. Force the shadow-map refresh each frame while `swinging`, about 18 extra shadow passes per rotation.

### F5. The building info card is a one-off snapshot (nice-to-have, bug, confirmed by code trace)
`src/ui/uxTooling.ts:236-246` (`showBuildingCard`), `src/main.ts:1852-1866`. Nothing refreshes the card after the click.
- Condition, Power, Water, Land value, Level and the others freeze while the sim runs. The 3D outline height is also measured once, so a level-up leaves the outline too short.
- The card is only closed when the tile stops being inspectable (`main.ts:1996-1999`).
- The card is also left orphaned and unpositioned if the player switches to 2D or the underground view while it is open.
- Fix: re-render the rows when `state.renderDirtyVersion` changes (at most every 0.5 s while the card is visible). Call `closeBuildingInspect()` from `toggleRenderer3D` and `toggleUndergroundMode`.

### F6. `visual-regress.mjs` waits a fixed 4.5 s per shot instead of waiting for the chunk queue (nice-to-have, improvement, plausible)
`tools/captureLib.mjs:95` (`waitForTimeout(settleMs)`) and `tools/visual-regress.mjs:58` (`settleMs: 4500`).
- Chunk meshing is time-sliced. The first shot also runs `loadShowcase()`, and the `wide` shot (zoom 0.55) needs most of the city.
- On a slower renderer such as SwiftShader or a CI runner, a half-built chunk shows up as a regression (a false positive), or as a real regression that comes and goes between runs.
- The author measured 0.1-0.25% noise on their machine, so this is about robustness elsewhere.
- Fix: poll until `__isoDebug.stats3D().buildMs` is below about 1 ms for several consecutive samples. Or add a `pendingChunks()` getter on the renderer and wait on that, keeping the fixed delay as an upper bound.

### F7. Tour auto-start may force synchronous chunk builds during first-ever load (nice-to-have, loading, plausible; not measured in a browser)
`src/main.ts:1883-1887` (`setTimeout(..., 2200)`), and the first tour step is `flyTo(128, 124, 0.62)`.
- `syncChunks` builds every unbuilt chunk that intersects the frustum synchronously inside the frame (`renderer3d.ts:1304-1328`). Out-of-view chunks are time-sliced.
- 2.2 s after load the tour pulls the camera back from zoom 1.38 to 0.62. That is about 5x the visible area, so many unbuilt chunks enter the frustum while the background queue is still draining.
- Builder cost per showcase chunk measured in Node under load (about 12 on 10 cores): median 18 ms, p90 56 ms, max 110 ms, 1.42 s for the 64 city chunks (builders only, excluding `toMesh` and upload). Expect a few 50-110 ms hitches on a fresh profile.
- A manual zoom-out does the same, but the tour does it automatically.
- Fix: start the tour only once all chunks are built. For example, expose `allBuilt` through a getter and poll it, or have the first step keep the current zoom.

### F8. Duplicated logic and drift risks (nice-to-have, improvement, confirmed)
- `overlays3d.ts:184-200` (`tileHeightSampler`) is a copy of the diagonal and bilinear branch of `terrainSurfaceHeightAt` (`terrainField.ts:411-428`). If the terrain triangulation convention changes, the overlay drapes silently diverge. Export one `sampleNaturalSurface(s, u, w)` from `terrainField.ts` and use it in both. Add a parity test over a window of the showcase.
- `docs/guides/adding-a-building.md` §6 hard-codes counts that have already rotted. It names the test "enforces exact 74 StructureType values", and the test now says 81 (`render3d_e2e_matrix.test.ts:663`). The grep it suggests (`74\b`) will miss. Point it at `ALL_STRUCTURES).toHaveLength(` instead. The kiosk example itself still type-checks on main (tsc, no errors).
- `HEAVY_TESTS` is a hand-kept list. A rename leaves a dead path in `include` and `exclude`, which fails silently. The renamed file then falls into `fast`, which stays correct but slow. A tiny test that asserts each path exists would catch it.
- `isPickablePool` is tested only against literal strings. A test that builds the dynamic layer and checks that every `dynamic3d.ts` archetype pool is pickable, and every effect pool (wakes, trails, birds, boats) is not, would catch a rename that silently kills click-to-follow.

### F9. Micro-efficiency and minor cosmetics (nice-to-have, efficiency, confirmed, negligible)
- `RotationTween.offsetAt` (`cameraTween.ts:108-111`) allocates a fresh `{x:0,z:0}` every frame, even when idle. `main.ts:1989` therefore always passes a truthy `viewOffset`, so `render()` calls `applyViewYaw` every frame, which then returns early. Returning a shared zero constant (and `undefined` when idle) avoids both.
- `poolsOf()` in `dynamicPicker.ts` allocates a closure and an array per frame while following. Caching the pool list per root would remove that.
- `DataOverlays3D.update` takes a `dtSec` it ignores (`void dtSec`).
- The "Screen → tile pick" JSDoc in `main.ts:190` now sits above `const tweenPickCamera` instead of `pickTileAtScreen`.
- `vitestSetup.ts`'s header says it is wired through `vite.config.ts`. It is in `vitest.config.ts`.
- `ux.setOverlays()` always fires `onOverlays`, so every tour step plays a click sound (`main.ts:1781`), even when no flag changed.
- A WASD pan during the 300 ms swing moves along the final heading's axes while the picture is mid-turn. Mouse-pan avoids this by calling `rotTween.cancel()`.
- `showBuildingCard` and `showTourStep` use `innerHTML` with unescaped strings. They are all internal enums today (saves come only from localStorage, so it is not exploitable). The `info.tile.structure` fallback label is the one that would matter if import or sharing is added.

## Checked and fine

- **Picking mid-rotation.** I compared `pickGroundAtScreen` against the legacy `screenToTileElevated` with `surfaceViewTileCorners` on the real showcase at 12 camera setups (3 views x 4 headings, 300 random points each). Differences are hill-edge tiles only: roughly 1-10% of hill tiles depending on the view, essentially 0 on water. That is expected, since the ray uses the true surface and the legacy picker uses planar corner quads. The default `maxY=4` is safe: the top elevation is 4 levels, about 1.87 world units after the hill lift.
- **First-frame jump.** `offset = fromTarget + current offset - toTarget` and `yaw0 = yawCur + delta` keep the visual camera continuous across retargets. The unit tests cover it, including the second key press mid-flight.
- **Aliasing fix.** `_proj` is separate from `_p`, and `pickDynamicAt` copies numbers rather than the vector.
- **Pool names.** Pools are named `dynamic-<archetype>` at `dynamic3d.ts:86`. Effect pools are named `dynamic-wakes`, `-night-trails`, `-birds-N`, `-sailboats` and `-kayaks`, so none of them collides with an archetype id. `dynamicRoot()` re-looks up its cache correctly when the root goes away.
- **Rate-limit staleness.** A skipped version change is never lost, because `lastVersion` is only stamped when a build starts, so the next frame past the window rebuilds. The worst staleness after an edit is 0.5 s for traffic and about 3 s for tints. `TINT_VERSION_MIN_SEC` and `OVERLAY_VERSION_MIN_SEC` are small and intentional.
- **Weather and fog during the swing.** Rain and snow use the swung camera's right and up vectors. Fog uses a radius, so it covers any heading.
- **Disposal.** `DataOverlays3D.apply` disposes the old geometry on each rebuild. `BuildingHighlight` and `DataOverlays3D` are created once per renderer, and `ensureRenderer3D` never recreates the renderer, so there is no scene mismatch. `UxHud` binds listeners only to nodes it owns, once, and is a page-lifetime singleton with no `dispose()`.
- **CI on current main.** `.github/workflows/ci.yml` runs `npm run build` + `npm run test:fast` in one job and `npm test` (`TEST_TIMEOUT_MS=45000`) in a parallel job. `package.json` `test:fast` is now just `vitest run --project fast`, with workers and timeout in `vitest.config.ts`. This is consistent with the PR's intent. The full job re-runs the 25 fast files, which is harmless.

## Measurements

All numbers are on the showcase city, in Node via vitest probes under heavy machine load (load average 8-15 on 10 cores), so absolute times are inflated. Probe sources are in the scratch dir `rev-pr2/probe/`.

| What | Result |
|---|---|
| Bundle, base `4506e1a^1` vs merged `4506e1a` (`git archive` + `vite build` in scratch) | 2,281.61 kB (684.52 kB gzip) to 2,286.04 kB (686.37 kB gzip): +4.43 kB, +1.85 kB gzip. Current main after later PRs: 2,449.50 kB (740.96 kB gzip). |
| Tween ray pick, 3 views x 4 headings x 300 random points | 0.034-0.314 ms per pick, 91-104 `terrainSurfaceHeightAt` calls each. Agrees with legacy pick on 96.0-99.7% of points. |
| Traffic overlay rebuild | 1.88 ms median of 15 (432 road tiles, 864 triangles) |
| Land-value tint job | 76.4 ms total, 89 rows, worst row 1.72 ms, 22.4k triangles. With 3 ms slices the first geometry appears after 16 frames. |
| Pollution tint job | 3.9 ms total, 872 triangles |
| `DataOverlays3D.update()` | 0.16 us per call with all layers off. All three on for 20 s at 60 fps with a version bump every 0.33 s: 0.27 ms per frame on average, worst frame 3.96 ms. |
| F3 repro | 11 frames (about 176 ms) of pre-edit tint visible on re-enable, opacity up to 0.87 |
| `measureTopY` on 9 real chunks (1.52 M vertices, about 168k per chunk) | median 0.77 ms, p90 1.15 ms, max 2.09 ms over 40 lots |
| Chunk builder cost, 64 city chunks (builders only) | 1424 ms total; median 18 ms, p90 56 ms, max 110 ms |
| `fast`/`heavy` split (`vitest list --filesOnly`) | 25 + 10 = 35 files, disjoint, covers all test files. `bughunt` (2.4 s) and `civicWaterfront` (1.7 s) carry 60 s explicit timeouts but are correctly in `fast`. |
| `uxTooling.test.ts` | 27/27 pass, 69 ms |

## Resolution

- F1 fixed: `flyTo` now releases an active follow camera (so tour flights are no longer pulled back to the car), and Escape during the tour releases a live follow first via `tourEscapeAction` (src/ui/tour.ts); it skips the tour only when nothing is followed.
- F2 fixed: the `setDayTime` dep clears `tourDayOverride`, so dragging the slider takes over the sun preview.
- Tests: uxTooling.test.ts (29 passing). F3-F9 not in scope (nice-to-have).
