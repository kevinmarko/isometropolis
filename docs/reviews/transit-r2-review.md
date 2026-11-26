# Review, round 2: the AD9 transit system on main

I reviewed the transit system as it stands on `origin/main` (070a343). The transit code is the same as at 6f23f8b; the commits since then do not touch it. This covers the redesign (54913db, d588771, 7e1e70f, 5b0501b, 557d4d9 on base e394b71) plus the review fixes in a5ce1af (merged as ef0ead2 and 2089b58) and d520242. I read the code without changing it.

I ran three test files with one worker: `elRailRamps.test.ts` and `transitAd9.test.ts` (36 tests) and `perfBudget.test.ts` (12 tests). All pass. I also ran four small probe files from `scratchpad/rev-transit2/`. They import the repo's `src`, and the repo's src matches origin/main.

## Verdict

The round-1 fixes hold. The ramp planner is now a pure function of the base topology, and I could not make it oscillate:
- It is idempotent on every fixture I tried, including T-junctions, both map edges and a save/load round trip. `rampOrigin` survives the packed save.
- It never puts a slope over a road.
- It re-plans correctly when the track under a ramp is bulldozed.

The bus turn, the ramp taper, the tram dirtying and the tram layering are fixed as the Resolution section describes.

The weak point is now the `railTopologyVersion` gate rather than the planner:
- **Tool ordering.** The plain rail, road and building tools write tiles, run `evaluateCitySystems`, and only *then* mark the tiles dirty (`applyToolToTiles`). Inside the player's own territory, nothing else marks a tile first. So laying track up to a viaduct end leaves the old direct join (a cliff) until the next evaluation: one macro tick in play, and indefinitely while paused.
- **Slow safety net.** The 300-tick resync is about 6.75 minutes at 1x.
- **T-junctions.** The viaduct-side fallback can slope a viaduct junction tile, so the branch deck meets a sloped deck.

Everything else is nice-to-have: stale vehicle caches after line edits, a misleading "routed" label on line cards, and the three efficiency items left open in round 1 (#10, #11 and #13), all still present.

**Counts:** 0 blocking, 2 should-fix, 10 nice-to-have, plus test gaps.

## Round-1 fixes: verification

| Round 1 | Claim | Verified on main |
|---|---|---|
| #1 | Recompute from the base topology; the tool builds over ground-origin ramps | **Holds.** `ensureElRailRamps` plans from `isPlayerElRail`, `isBaseGroundTrack`, `isLevelCrossing` and `isOpenGround`, and the apply step never changes any of them for a well-formed tile. The tool skips only `isPlayerElRail` (engine.ts:4922). The "extend past ramp" tests pass. |
| #2 | `rampOrigin`, no oscillation, a viaduct tile is never deleted | **Holds.** Short-viaduct and crossing fixtures settle in one pass. Probe: a save/load round trip keeps every ramp and `rampOrigin`, and a second run returns `[]`. One gap is in old saves only (finding 10). |
| #3 | No ramp over a road; no road arm into a rail ramp | **Holds.** Cases 2 and 3b require `isOpenGround`. Rail ramps are excluded in `isRampConnectedFromDir` (splines.ts:188), splines.ts:1180 and `traffic.ts:549`. |
| #4 | Buses and ferries turn round as a whole formation | **Holds.** `arrive` stays fixed through the dwell and the formation rotates π about the stop point. The test's step stays under 0.04. |
| #5 | Ramp tiles taper toward single-track neighbours | **Holds** (elevated.ts:925-927). It matches `railTrackFactorAt`. |
| #6 | Fix-up gated on `railTopologyVersion` | **Holds**, but see findings 1 and 5. A gated call costs about 0.06 µs. On the showcase the gate opened in 3 of 30 ticks, all from buildings growing within 2 tiles of the viaduct. |
| #7 | Tram masks built in a scratch buffer and marked dirty | **Holds** (citySystems.ts:339-378). There are no per-step arrays and no per-tile clear. |
| #8 | Tram bed at +0.0062 and rails at +0.0076 | **Holds** (tramway.ts:22-23). Sampling the slope from the spline is still open (finding 11). |
| #9 | Ramp re-planned or dropped when its track goes | **Holds.** Probe: bulldozing track tile 41 moves the ramp to the viaduct side (`39:R0v`). Bridge, station and depot joins are still skipped (finding 10). |
| #12 | `routeKey` includes a shape hash | **Holds.** Reversed lines are still not handled (finding 9). |
| #14 | Per-tile triangle caps | **Holds.** `perfBudget.test.ts` has an "AD9 transit per-tile triangle caps" block, and it passes. |

## Findings

### 1. Rail, road and building tools run the city evaluation before they mark tiles, so new ramps only appear a tick later
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/sim/engine.ts:4034-4045`. `applyToolToTiles` calls `markTileDirty` for the coords only *after* `applyToolInner` returns. The per-coordinate placement path at engine.ts:5230-5551 writes `structure` with no `markTileDirty`, then calls `recalculateTerritories` and `evaluateCitySystems` (5550-5551). Multi-tile placement at engine.ts:5150-5202 does the same.
- **What goes wrong:**
  - `syncElRailRamps` runs at the start of that inner evaluation and sees an unchanged `railTopologyVersion`, so it skips.
  - The version is only bumped afterwards, so the ramp is planned on the *next* evaluation: the next macro tick in play (1.35 s at 1x), or never while paused until the player does something else.
  - Meanwhile the chunk is built with the direct viaduct-to-ground cliff, then rebuilt when the ramp appears.
  - It only shows inside the player's own territory. On unclaimed land, `recalculateTerritories` happens to mark the newly claimed neighbours first (civAi.ts:1186), and that bumps the version.
  - The same ordering affects any tool on this path that changes `isOpenGround` under a viaduct, for example a building placed under a viaduct-side ramp.
- **Confidence:** confirmed. Probe `probe4.test.ts`: four town halls own the area, the viaduct is at 30–39, then `applyToolToTiles('civ_rail', 40..46)`. Tiles 37–44 read `D D D G G G G G` right after the tool, and `D D D R12g R02g G G G` only after one more `evaluateCitySystems`. Without owned territory the bump came from `recalculateTerritories`, and the ramps appeared at once, which is why the existing tests pass.
- **Fix:** In `applyToolToTiles`, before calling `applyToolInner`, bump `railTopologyVersion` once if any coordinate `touchesElRail`. The alternative is to call `markTileDirty` per placed tile inside the per-coordinate and multi-tile paths, as the el-rail tool already does at engine.ts:4943. Add a test that lays track inside owned territory.
- **Files a fix touches:** `src/sim/engine.ts`, plus a new test (for example `src/__tests__/transitR2.test.ts`).

### 2. The viaduct-side and level-crossing ramps can slope a viaduct junction tile
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/sim/elRailRamps.ts:160-174` (case 2) and `:183-187` (case 3b)
- **What goes wrong:**
  - Case 2 turns the end tile `e` and the tile behind it `bi` into ramp steps. Case 3b turns `e` into a steep ramp.
  - Neither checks for player viaduct tiles *across* the axis. When `bi` (or `e`) is a T or L junction, the branch's level deck meets a sloped tile.
  - At `bi`'s side edge the step-1 deck sits at about 84 % of deck height, so the step is roughly 0.09. The parapets and retaining walls of the ramp also run straight across the junction.
- **Confidence:**
  - The plan is confirmed. Probe `probe1.test.ts` "T-junction": an east–west viaduct at 30–39, one track tile at 40, a house at 41, and a branch going south from 38. The result is `38:R122v 39:R022v` with the branch tile at (38, 51) still a level deck `D`.
  - The visual effect is plausible; I did not see it rendered.
- **Fix:**
  - In cases 2 and 3b, skip the position when `e` or `bi` has a player el-rail neighbour on the perpendicular axis. The join then falls through to the "leave it" case.
  - Alternatively, add every junction tile to `level` before the loop.
  - Add the fixture to `elRailRamps.test.ts`.
- **Files a fix touches:** `src/sim/elRailRamps.ts`, `src/__tests__/elRailRamps.test.ts`

### 3. Vehicles ignore line edits until a tile changes: colour, fleet on auto lines, the articulated flag, stops
- **Severity:** nice-to-have
- **Category:** bug
- **Location:** `src/render3d/dynamic/transit.ts:480-492` (the cache key is the state, the tiles, `renderDirtyVersion` and the line count), plus `:500` (tint), `:543` (articulated flag) and `:569-582` (grouping)
- **What goes wrong:**
  - `updateTransitLine` and `cycleTransitLineSchedule` re-run `evaluateCitySystems`, but that changes no tile, so `renderDirtyVersion` stays the same.
  - The cached splines keep the old tint, stops and consist. Auto lines are rebuilt as new objects on every evaluation (citySystems.ts:2602-2970), so `ts.line` keeps pointing at the previous evaluation's object. A fleet change made from the line card (modals.ts:391) is therefore not seen either.
  - In play this lasts up to one macro tick, because `renderDirtyVersion` bumps every tick. While paused it lasts until the next edit.
  - It contradicts the transitService.ts header ("the vehicles' livery, the UI swatch, the 3D line overlay and the underground view always agree"). The overlay uses its signature string, so the overlay *does* update.
- **Confidence:** confirmed for colour. Probe `probe1.test.ts` "paused line edit": `renderDirtyVersion` stays at 66305 across `updateTransitLine({ fleetSize: 4, color: '#00ff00' })`, the same manager keeps emitting tint `fb7185`, and a fresh manager emits `ff00`. For auto-line fleet changes it is plausible (traced, not run).
- **Fix:** Add `WorldState.transitLinesVersion`:
  - Bump it in `createTransitLine`, `updateTransitLine`, `cycleTransitLineSchedule` and `deleteTransitLine`.
  - Bump it in `evaluateCitySystems` when the rebuilt lines differ: a cheap numeric hash of id length, colour, fleet, stops, path length and `overcrowded`.
  - Add the version to the TransitManager cache key.
- **Files a fix touches:** producer: `src/sim/engine.ts`, `src/sim/citySystems.ts`. Consumer: `src/render3d/dynamic/transit.ts`.

### 4. Line cards say "routed" for custom lines whose routing failed
- **Severity:** nice-to-have
- **Category:** bug (UI)
- **Location:** `src/sim/engine.ts:2261` (`path: fullPath.length >= 2 ? fullPath : anchors`) and `src/ui/modals.ts:1011` (`routed = path.length >= 2`)
- **What goes wrong:**
  - When `findShortestGridPath` fails, the path falls back to the two anchors, so `routed` is always true. The card shows "2 tiles · 2 stops" and never the "⚠️ not routed" warning.
  - Meanwhile `planLineRoute` rejects the chord across buildings and runs no vehicles.
  - The AD9 line card was meant to show exactly this case.
- **Confidence:** confirmed (code trace)
- **Fix:** In modals.ts compute `routed` as `planLineRoute(l, state.tiles) !== null`. That is cheap: at most 8 cards, and only when the panel renders. Keep the anchor fallback for the sim's riders and contagion maths.
- **Files a fix touches:** `src/ui/modals.ts`

### 5. The ramp safety-net resync is 6.75 minutes of play
- **Severity:** nice-to-have
- **Category:** bug and efficiency
- **Location:** `src/sim/elRailRamps.ts:276` (`EL_RAIL_RESYNC_TICKS = 300`)
- **What goes wrong:**
  - A macro tick is 1.35 s at 1x (calendar.ts `MACRO_TICK_SECONDS_1X`), and calendar pacing did not change that. So a tile write that skips `markTileDirty` near a viaduct stays wrong for up to 6.75 minutes at 1x.
  - Examples of such writes: a missionary shrine or a wall repair in units.ts:1483 and :3036, and multi-tile placement on open ground.
  - A full recompute is one map scan, about 0.5 ms in a production build (see Measurements).
- **Confidence:** confirmed (constants)
- **Fix:** Lower the resync to about 24–48 ticks (30–65 s at 1x). Once finding 1 is fixed, this is only a safety net.
- **Files a fix touches:** `src/sim/elRailRamps.ts`

### 6. Round-1 #11 still open: the whole instance buffer is uploaded every frame for every active pool
- **Severity:** nice-to-have
- **Category:** efficiency
- **Location:** `src/render3d/dynamic3d.ts:236-249`
- **What goes wrong:**
  - `needsUpdate = true` is set with no update range. In three r170, `WebGLAttributes.js:83-86` (`updateRanges.length === 0`) then calls `bufferSubData` on the whole array.
  - So `train_coach` (192 slots), `emu_cab` and `emu_car` (96 each), `tram` (96), `freight_car` (96) and the rest each upload their full capacity whenever even one instance is drawn. The same applies to colour and swing.
- **Confidence:** confirmed (three r170 source)
- **Fix:** Per active pool, call `clearUpdateRanges()` and then `addUpdateRange(0, count * 16)` (`* 3` for colour, and the swing item size).
- **Files a fix touches:** `src/render3d/dynamic3d.ts`

### 7. Round-1 #10 still open: the overlay builds a signature string every frame while shown
- **Severity:** nice-to-have
- **Category:** efficiency
- **Location:** `src/render3d/transitOverlay3d.ts:42-46` and `:202-207`
- **What goes wrong:** While the overlay is shown, it concatenates a string over every line on every frame, which is GC churn. It also rebuilds once a second whenever `renderDirtyVersion` moves, and that happens every tick. The signature also misses moved stops when the stop count is unchanged.
- **Confidence:** confirmed (code)
- **Fix:** Key the rebuild on `transitLinesVersion` from finding 3 instead of the string. Rebuild on tile changes only when a dirty tile lies on a line path, or keep the 1 s throttle.
- **Files a fix touches:** `src/render3d/transitOverlay3d.ts`. This depends on the counter from finding 3, so read it as optional until that lands.

### 8. Round-1 #13 still open: underground view stop cache and per-frame allocations
- **Severity:** nice-to-have
- **Category:** efficiency and bug
- **Location:** `src/render/undergroundRenderer.ts:26-47` and `:370-372`, plus `metroPointAt` at `:50-63`
- **What goes wrong:**
  - The cache is keyed on the path array, so a custom line keeps stale stop positions when a station is added or removed without the path changing.
  - `filter` and `forEach` closures allocate every frame.
  - New detail: `metroPointAt` scans the path linearly for every roundel and for every car of every train, every frame: O(path length × (stops + 3 × fleet)).
- **Confidence:** confirmed (code)
- **Fix:**
  - Add a stop signature to the cache key, or key it on `transitLinesVersion`.
  - Use plain loops.
  - Keep a per-run cursor, or binary-search `cum` in `metroPointAt`.
- **Files a fix touches:** `src/render/undergroundRenderer.ts`

### 9. Round-1 #12 partly open: reversed lines on one track run independent timetables
- **Severity:** nice-to-have
- **Category:** bug
- **Location:** `src/render3d/dynamic/transit.ts:536`
- **What goes wrong:**
  - A→B and B→A get different keys, so their timetables are independent.
  - With right-hand running, A's outbound and B's return trips share a track. Whether they collide depends only on the `i * 0.37` phase.
- **Confidence:** plausible. Probe `probe3.test.ts` ran one reversed pair of rail lines for 200 s: the minimum distance between them on the same track was 1.12 tiles, so they did not collide there. More lines or bigger fleets on one corridor are untested.
- **Fix:** Normalise the key on the sorted endpoints plus a direction-independent shape hash, and offset a reversed line's slots by half a cycle.
- **Files a fix touches:** `src/render3d/dynamic/transit.ts`

### 10. Round-1 #9 leftovers, plus old-save origin inference
- **Severity:** nice-to-have
- **Category:** bug
- **Location:** `src/sim/elRailRamps.ts:53-57` and `:125-189`
- **What goes wrong:**
  - **Non-track joins.** A viaduct that ends at a `rail_bridge`, station, depot or portal still gets no ramp, so the step remains.
  - **Old-save inference.** A ramp without `rampOrigin` is treated as ground-origin whenever the tile underneath is `rail_track`. Saves made between 5b0501b and a5ce1af can hold old steep crossing ramps on a viaduct tile laid over track. On load, that player viaduct tile is deleted (`elevatedDeck = undefined`) unless it is re-planned. This affects development saves only.
- **Confidence:** plausible
- **Fix:**
  - Decide whether bridge and station joins get a matched deck height or a ramp on the viaduct side.
  - For a ramp with no origin, infer `viaduct` when `rampLen === 1` and the downhill neighbour is a level crossing, which was the old case-4 shape.
- **Files a fix touches:** `src/sim/elRailRamps.ts`

### 11. Round-1 #8 leftover: tram track samples the road height on its own points
- **Severity:** nice-to-have
- **Category:** bug (z-fighting on slopes)
- **Location:** `src/render3d/roads/tramway.ts:71-75`
- **What goes wrong:** The tram centreline samples `surfaceRoadYAt` at 5–7 points per tile, while the road ribbon interpolates its own vertices. With the +6.2 mm lift, a visible gap now needs a larger error, so this is less likely than in round 1.
- **Confidence:** plausible (not seen rendered)
- **Fix:** Sample from the road spline's centreline points, or add a small slope-proportional extra lift.
- **Files a fix touches:** `src/render3d/roads/tramway.ts`

### 12. Freight trains run loco-last on every return leg
- **Severity:** nice-to-have
- **Category:** improvement (visual)
- **Location:** `src/render3d/dynamic/transitService.ts:480-485` and `src/render3d/dynamic/transit.ts:945`
- **What goes wrong:** Freight keeps a fixed formation (`turnsAtTerminus` is false and `flip` is false). On the way back the single loco trails at the rear, facing away from the direction of travel and pushing five wagons. Passenger stock has a cab at each end; freight has none.
- **Confidence:** confirmed (code)
- **Fix:** Either swap the freight formation at the terminus dwell, the way buses turn, or add a rear `freight_loco` with `flip: true`.
- **Files a fix touches:** `src/render3d/dynamic/transitService.ts`, `src/render3d/dynamic/transit.ts`

### Interaction with calendar pacing and Wave 3 contagion
- **Calendar pacing:**
  - `dirtyTileCoords` is now trimmed by the renderer every frame. The ramp marks and tram marks go through `markTileDirty` and the 1-tile chunk halo, so the halo rebuilds neighbouring chunks correctly.
  - Vehicles run on real seconds, so the slower calendar does not affect them.
  - Only the resync window is measured in macro ticks (finding 5).
- **Contagion and quarantine** (disasters.ts:663-750) read only `line.from`, `line.to`, `overcrowded` and `peakLoadPct`. I found no AD9 interaction bug. Plague marks near a viaduct open the ramp gate, which is cheap.

### Test gaps (improvement)
Each of these lacks a test:
- Laying rail track into an existing viaduct end *inside owned territory*, using the plain drag (finding 1).
- T and L viaduct junctions next to a join (finding 2).
- A line edit with no tile change refreshing the vehicles: colour, and fleet on an auto line (finding 3).
- The line-card "not routed" state (finding 4).
- The ferry terminus turn (only the bus is tested).
- Reversed and duplicate lines on one corridor (finding 9).

Short routes are now covered by my probe: 2-tile bus, rail and tram lines emitted 10,800 vehicles with 0 non-finite values. That would make a cheap permanent test.

## Measurements

All runs used vitest 3.2.7 with one worker on this machine, using the probes in `scratchpad/rev-transit2/`.

**Full-recompute cost of `ensureElRailRamps`** (5 runs of 100 calls each, after warm-up):

| Case | ms per call |
|---|---|
| Showcase (13 el-rail tiles) | 2.62–3.11 |
| Default world (0 el-rail) | 2.77–3.21 |
| The same scan written inline, `MAP_SIZE` imported | 2.77–3.26 |
| The same scan, `MAP_SIZE` copied to a local const | 0.47–0.57 |

**Caveat:** about 2.4 ms of each vitest number is the SSR import binding. Vitest turns each `MAP_SIZE` read in the loop condition into a property load on the module object. A production Rollup bundle hoists it to a plain const, so the real recompute is about 0.5 ms. Round 1's 2.5–2.8 ms figures for the old fix-up were probably inflated the same way.

**Gate on the showcase** (30 `stepWorldTick` calls): `railTopologyVersion` changed in 3 of 30 ticks. That was 142 marks, all from apartments and townhouses growing within 2 tiles of the viaduct at x 119–122, y 113–123. A gated `syncElRailRamps` call takes 0.06 ms per 1,000 calls.

**Planner fixtures:**
- T-junction: the junction tile is sloped (finding 2).
- An east–west stub off a north–south column: settles in one pass.
- Both map edges: a ramp on the viaduct side, with no index wrap into the neighbouring rows.
- Save/load: identical ramps, and `rampOrigin` is kept.

**Tool ordering (finding 1):** right after `civ_rail` in owned territory the row reads `D D D G G G G G`. After one more evaluation it reads `D D D R12g R02g G G G`.

**Tests:** `elRailRamps.test.ts` and `transitAd9.test.ts` passed 36 of 36 in 14.8 s. `perfBudget.test.ts` passed 12 of 12.

## Suggested fix split

Each group touches its own files. The only dependency between them is the `WorldState.transitLinesVersion: number` counter: group B adds it, and group C reads it as optional (`state.transitLinesVersion ?? 0`) so C can land first.

| Group | Files | Findings |
|---|---|---|
| **A: ramp planner** | `src/sim/elRailRamps.ts`, `src/__tests__/elRailRamps.test.ts` | 2, 5, 10 |
| **B: sim tool path and line metadata** | `src/sim/engine.ts`, `src/sim/citySystems.ts`, `src/ui/modals.ts`, new `src/__tests__/transitR2.test.ts` | 1, 4, and the producer half of 3 (`transitLinesVersion`) |
| **C: transit renderers** | `src/render3d/dynamic/transit.ts`, `src/render3d/dynamic/transitService.ts`, `src/render3d/transitOverlay3d.ts`, `src/render/undergroundRenderer.ts`, `src/__tests__/transitAd9.test.ts` | the consumer half of 3, 7, 8, 9, 12, and the ferry-turn test |
| **D: GPU upload and tram geometry** | `src/render3d/dynamic3d.ts`, `src/render3d/roads/tramway.ts` | 6, 11 |

## Resolution

Fixed by four agents working on disjoint file groups, then merged together and run through the full suite.

- **Group A (`elRailRamps.ts`): #2, #5, #10 fixed.**
  - Viaduct-side ramps and crossing fallbacks skip a tile that has a viaduct neighbour across the axis, so T and L junction tiles are never sloped.
  - `EL_RAIL_RESYNC_TICKS` went from 300 to 36, about 50 s at 1x.
  - A ground-level `rail_bridge`, station or depot is treated like a level crossing.
  - A one-tile ramp in an old save that has no `rampOrigin` is inferred as viaduct origin instead of being deleted.
  - 5 new tests fail on the old planner and pass now.
- **Group B (`engine.ts`, `citySystems.ts`, `modals.ts`, `types.ts`): #1, #4 and the producer half of #3 fixed.**
  - `applyToolToTiles` bumps `railTopologyVersion` *before* the tool runs when any coordinate touches el-rail. The ramp is therefore planned in the tool's own evaluation, inside owned territory and while paused. The regression test fails with the bump removed.
  - Line cards derive "routed" from `planLineRoute`; ferries keep the path-length check. This change is not covered by a test.
  - New optional `WorldContext.transitLinesVersion` is bumped on line create, update, cycle, delete and the war cull. `evaluateCitySystems` also bumps it when a hash of the lines changes.
- **Group C (dynamic transit, overlay, underground): consumer half of #3, plus #7, #8, #9, #12 fixed.**
  - Vehicles, overlay and underground view rebuild when `transitLinesVersion` changes. The old triggers are kept as a fallback.
  - The overlay's per-frame signature string is replaced by the counter or an allocation-free hash.
  - The metro stop cache is keyed on path, version and stop hash. Its closures became plain loops, and `metroPointAt` now uses a binary search.
  - The route key no longer depends on direction, so a reversed line shares the timetable half a cycle out.
  - Freight runs push-pull with a rear loco. This takes 2 of the 32 loco pool slots per freight train.
  - 7 new tests in `transitR2Render.test.ts`.
- **Group D (`dynamic3d.ts`, `tramway.ts`): #6 and #11 fixed.**
  - Instance matrix, swing and colour buffers upload only the used prefix, using `markUsedRange` (new `instanceUpload.ts`) with `addUpdateRange`.
  - Interior tram track points are lifted by half the second difference of road height (capped at 0.02) so the road ribbon can't poke through on curved slopes. Endpoints are unchanged.
  - The tram change has not been checked visually.
- Nothing was skipped.
