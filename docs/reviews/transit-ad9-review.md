# Review: AD9 transit redesign (branch `worktree-agent-a6990c2f72d002f24`, not merged)

Commits 54913db, d588771, 7e1e70f, 5b0501b, 557d4d9 against merge-base e394b71. I read the code without changing it. I ran `transitAd9.test.ts`, `elRailRamps.test.ts` and `perfBudget.test.ts` from the worktree with `--maxWorkers=1`, and all 37 tests pass. I also ran small probe tests from `scratchpad/rev-ad9/`. Each one imports either the worktree's `src` or a `git archive` of e394b71 as the "before" baseline.

## Verdict

Most of the work is solid. The service model is pure, deterministic and allocation-free per frame, and the update loop does not allocate. Static track respects the near/far LOD: sleepers, wires and masts are near-only, and a ground track tile now costs fewer far-zoom triangles than before. `tramRouteMask` does not leak into the packed save, and old saves load and get their ramps on the first evaluation. No NaN paths turned up.

The weak part is the el-rail ramp fix-up. It only ever adds ramps. It never removes a ramp that has ended up in the middle of a viaduct, and the el-rail tool skips ramp tiles. So the most natural player action, extending a viaduct past an existing ramp, leaves a ramp down to grade followed by a 0.58 cliff back up to the deck, and drawing over it cannot fix that. The fallback for a level crossing has its own problems:
- A one-tile viaduct next to a crossing either flips between two states on every evaluation, or deletes the player's viaduct tile.
- It can put a ramp over a road, and cars then jump 0.55 onto the slope.

The fix-up also costs about 2.6 ms per evaluation, even on maps with no el-rail at all.

I would fix the ramp issues before merging. The rest are polish.

**Counts:** 1 blocking, 7 should-fix, 6 nice-to-have, plus test gaps.

## Findings

### 1. Extending a viaduct past an existing ramp leaves a dip and a 0.58 cliff
- **Severity:** blocking
- **Category:** bug
- **Location:** `src/sim/elRailRamps.ts:79-100` (pass 1 only checks a ramp's uphill side) and `src/sim/engine.ts:4599` (the el-rail tool `continue`s on any tile that already has an `el_rail` deck, ramps included)
- **What goes wrong:** Lay a viaduct onto ground track, which makes a ramp on tiles 40–41. Then drag el-rail further along, over 39–46. Tiles 40–41 are skipped and stay a ramp down to grade, and 42 onward become level deck. Nothing removes the ramp, because pass 1 only drops a ramp whose *uphill* neighbour has gone. Result: 41 sits at ground level next to 42 at deck height, with no join between them.
  - The same happens with a viaduct-side ramp (38–39) when the player then lays deck on the ground track beyond it (40+).
  - The player has to bulldoze to recover, and nothing tells them so.
- **Confidence:** confirmed. Probe `ramps.test.ts` cases 1b and 2b: after extending, the row reads `40:R(step1) 41:R(step0) 42:D …` and `38:R 39:R 40:D …`.
- **Fix:** In pass 1, also turn a ramp back into level deck when its downhill neighbour along the axis is an el-rail deck or ramp, so it no longer leads to ground. Also, let the el-rail tool overwrite `isRamp` tiles; treat them as level deck for placement.

### 2. Crossing fallback: a one-tile viaduct oscillates forever, or the player's tile is deleted
- **Severity:** should-fix
- **Category:** bug and efficiency
- **Location:** `src/sim/elRailRamps.ts:128` with `:91-97`
- **What goes wrong:** Case 4 (a level crossing next to the viaduct end) turns the end tile `e` itself into a one-tile ramp. Pass 1 requires a ramp's uphill neighbour to be a level deck. On a one-tile viaduct, or a viaduct whose other end is also ramped, that neighbour isn't one, so the next evaluation reverts it and pass 2 re-adds it.
  - **On open ground:** `ensureElRailRamps` returns 1–3 changed tiles on *every* call and never settles. Probe counts per call were `3,2,2,2,2`, `2,3,3,3,3` and `1,2,2,2,2`. Each call does `markTileDirty`, which bumps `renderDirtyVersion` every evaluation. That forces a `TransitManager` spline rebuild (1.1 ms on the showcase), a transit-overlay rebuild once a second while it is shown, and growth of `dirtyTileCoords` towards the 512 overflow. Past 512, every version change does a full chunk-signature scan.
  - **When `e` was laid over existing `rail_track`:** the revert writes `elevatedDeck = undefined`. The player's paid-for viaduct tile disappears on the second evaluation and stays gone.
- **Confidence:** confirmed. Probe `ramps.test.ts` case 3, and `probe2.test.ts` "after 2nd eval: 39 null".
- **Fix:** Only use the case-4 ramp when `e`'s uphill neighbour is a level deck, otherwise leave the join alone. In pass 1, revert a ramp to *level deck* whenever the tile carried a viaduct before the fix-up made it a ramp, rather than keying the choice on `structure === 'rail_track'`. Storing an `origin: 'ground' | 'viaduct'` flag on the deck would make this unambiguous.

### 3. The crossing fallback ramp is placed without a ground check, so cars ride it and roads branch into it
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/sim/elRailRamps.ts:128`, `src/render3d/dynamic/paths.ts:86`, `src/render3d/roads/splines.ts:798` and `:186`
- **What goes wrong:**
  - **Ramp over a road.** Case 4 never calls `isOpenGround(e)`, so the steep ramp can sit over a road the viaduct crosses. `sampleWorldHeight` sends any `elevatedDeck.isRamp` tile through `getRoadDeckHeightAt`, which returns the ramp height "on every layer", so surface cars on that road follow the slope. Probe heights for a car along that road were 0.352, then 0.904 at the tile edge, 0.636, 0.368, then 0.352 again.
  - **Road stub into a ramp.** `isRampConnectedFromDir` treats any `elevatedDeck.isRamp` neighbour, el-rail included, as a road connection. A level-crossing road next to a ground-side ramp therefore gains a road arm into the ramp: `orthoMask` is 13 instead of 5. The renderer will draw a road stub into the rail ramp, and traffic may route onto it.
- **Confidence:** confirmed for both, via probe `topo.test.ts`. The visual effect has not been seen in the app.
- **Fix:**
  - Require `isOpenGround(e)` in case 4, and otherwise leave the join for the player.
  - In `sampleWorldHeight` and `getRoadDeckHeightAt`, apply the el-rail ramp height only for the `rail` layer.
  - In `isRampConnectedFromDir`, `computeRoadTileTopology` (`selfIsRamp`) and `splines.ts:1179`, check `kind === 'highway'`.

### 4. Articulated buses swap halves at every terminus
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/render3d/dynamic/transit.ts:884`
- **What goes wrong:** For turning vehicles, `carS = sC + dir * car.offset`. When `dir` flips half way through the terminus dwell, the bus (offset +0.122) and its trailer (offset −0.172) swap ends instantly. The bus jumps 0.24 tiles, the trailer 0.34, and both rotate 180°.
  - It happens on any bus line with fleet ≥ 3 or one that is overcrowded.
  - The docs claim "consists never flip at termini"; that holds for trains and trams only.
- **Confidence:** confirmed by code trace; offsets computed from `CAR_LENGTH` and `layout()`.
- **Fix:** Drive buses like trams through the dwell: keep the formation fixed (`carS = sC + car.offset`) and turn the whole consist around a pivot over the dwell. Alternatively, hide the swap by keeping the pre-turn layout until the departure leg starts and sweeping the heading over the second half of the dwell.

### 5. A steep one-tile ramp next to a single-track piece: trains run off the drawn rails
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/render3d/roads/elevated.ts:923` against `src/render3d/roads/railGeom.ts:73`
- **What goes wrong:** `emitElRailRampTile` always draws full double track (`() => 1`). `railTrackFactorAt` still tapers vehicles on that tile toward a single-track neighbour such as a station, depot or portal. Probe values on such a ramp were factor 1.00, 1.00, 0.60 and 0.20 at x = 0.1, 0.5, 0.7 and 0.9 across the tile. That means up to 0.1 tile of lateral error, so trains visibly ride between the tracks.
- **Confidence:** confirmed. Probe `probe2.test.ts`: viaduct over a road, then track, then a station, which leads to the case-3 ramp.
- **Fix:** Pass the same `railEdgeFactor` taper the viaduct and track tiles use (low edge = `rampConnectDir` side, high edge = opposite side) into `emitDoubleTrackAlong` on ramp tiles.

### 6. `ensureElRailRamps` costs about 2.6 ms per evaluation, even with no el-rail
- **Severity:** should-fix
- **Category:** efficiency
- **Location:** `src/sim/elRailRamps.ts:79-135`, called from `src/sim/citySystems.ts:1325`
- **What goes wrong:** It makes three full 256 × 256 scans (pass 1 runs twice, then pass 2) through helper calls on megamorphic tile objects. I measured 2.5 ms on the default world (0 el-rail tiles) and 2.8 ms on the showcase (13).
  - For scale, a single bare `elevatedDeck` scan takes 0.5–1.3 ms.
  - `evaluateCitySystems` runs several times per sim tick: after tools, twice per AI turn in `civAi`, plus advisors and factions.
  - Interleaved runs in one process: showcase evaluation went from 29.0–29.8 ms before to 33.4–36.1 ms after, and the default world from 18.5–19.8 ms to 23.5–25.7 ms. Those numbers are noisy, but the ramps account for about 2.6 ms and the mask clear (finding 7) for about 0.5 ms.
- **Confidence:** confirmed (measured).
- **Fix:**
  - Collect the `el_rail` deck and ramp tiles once, in the existing pass-1 tile loop or in one scan, and run both passes over that list only.
  - Better still, skip the fix-up entirely unless an el-rail or rail tile changed since the last run. A counter bumped in `markTileDirty` for rail tiles, or a cached el-rail tile count, would do.

### 7. `tramRouteMask` changes are never marked render-dirty, so tram track can lag by seconds
- **Severity:** should-fix
- **Category:** bug
- **Location:** `src/sim/citySystems.ts:1467` and `:2979-2990`
- **What goes wrong:** The mask is cleared and re-stamped without `markTileDirty`. `createTransitLine` and `deleteTransitLine` don't dirty the path either. New or removed tram track therefore only shows up when the renderer's round-robin signature scan reaches that chunk. It checks one chunk per frame and there are 256, so up to about 4 s at 60 fps, unless something else happens to dirty those chunks.
- **Cost and saves:** The stamp itself is cheap. It walks only the tram paths, but allocates a 2-element array per path step (`:2985`). The per-tile clear adds about 0.5 ms per evaluation, measured as a missing-property read over the map. It does not leak into saves: the packed serializer whitelists fields, and `toSnapshot` copies it into undo snapshots, but `restoreFromSnapshot` drops it and re-evaluates.
- **Confidence:** plausible. The dirty path was traced in `renderer3d.ts:1455-1527`; not observed in the app.
- **Fix:** Compute the new masks into a scratch `Uint8Array`, then write them back and call `markTileDirty` only for tiles whose mask changed. That also removes the per-tile property read from the hot loop and the per-step array.

### 8. Tram rails are coplanar with cobble pavers, and hidden under zebra crossings
- **Severity:** should-fix
- **Category:** bug (z-fighting)
- **Location:** `src/render3d/roads/tramway.ts:74-76`, against `src/render3d/roads/surfaceRoads.ts:702-704` and `:305`, `:727-730`
- **What goes wrong:**
  - **Cobble streets:** paver boxes span +0.002 to +0.004 and the tram rail ribbons sit at +0.004, so the two faces are coplanar and will z-fight. The tram bed at +0.0025 sits under the pavers and shows only in the gaps between cells.
  - **Crossings:** zebra stripes span +0.003 to +0.005, so wherever a tram crosses a crosswalk the stripes cover the rails.
  - **Slopes:** the bed and rails sample `surfaceRoadYAt` at 5–7 points per tile, while the road ribbon interpolates its own centreline vertices. On curved terrain the 0.0025 gap can close (plausible).
- **Confidence:** the coplanarity is confirmed from the numbers; not seen rendered.
- **Fix:**
  - Lift the tram bed to about +0.005 and the rails to about +0.007 above the road.
  - On tiles with `tramRouteMask`, skip cobble cells and crosswalk stripes that overlap the track band.
  - Sample the tram centreline from the road spline's own centreline points.

### 9. Smaller ramp gaps
- **Severity:** nice-to-have
- **Category:** bug
- **Location:** `src/sim/elRailRamps.ts`
- **What goes wrong:**
  - A ramp whose *downhill* ground track is bulldozed is kept, so it slopes down to nothing.
  - A viaduct that meets a `rail_bridge`, or any non-`rail_track` rail piece, gets no ramp, so the step remains.
  - `t.elevation > 0` in `isOpenGround` is the only water guard on the viaduct side.
  - Map edges are handled correctly (`at()` is bounds-checked; probe case 7).
  - Determinism is fine: there is no `Math.random`, and the passes visit tiles in a fixed row-major order.
- **Confidence:** plausible (bridge heights not checked).
- **Fix:** Drop ramps whose downhill neighbour isn't rail. Decide whether bridge joins need a ramp or a matched deck height.

### 10. Transit overlay builds a signature string every frame and rebuilds every second in a busy city
- **Severity:** nice-to-have
- **Category:** efficiency
- **Location:** `src/render3d/transitOverlay3d.ts:202-207`
- **What goes wrong:** While the overlay is on, `transitOverlaySignature` concatenates a string for every line on every frame, which is GC churn. Any `renderDirtyVersion` change, and those come almost every tick, triggers a full rebuild at most once a second. A rebuild runs `planLineRoute` and height sampling for every line and makes a new `BufferGeometry` upload. That is acceptable for an optional overlay.
- **Confidence:** confirmed (code); build cost not measured.
- **Fix:** Bump a `transitLinesVersion` in `evaluateCitySystems` and the line-edit methods, compare that number instead of the string, and rebuild on tile changes only for tiles on line paths.

### 11. Whole instance buffers are uploaded every frame, and the pool caps grew
- **Severity:** nice-to-have
- **Category:** efficiency
- **Location:** `src/render3d/dynamic/types.ts:181-249`, `src/render3d/dynamic3d.ts:243`
- **What goes wrong:** `instanceMatrix.needsUpdate` with no update range uploads the full capacity of every active pool. AD9 adds about 690 instance slots: `train_coach` 72 → 192, `tram` 48 → 96, `freight_car` 48 → 96, plus 7 new pools. Worst case that is about 52 KB more upload per frame when every pool is in use. The pattern already existed; AD9 amplifies it.
- **Confidence:** plausible (three r170 behaviour).
- **Fix:** Call `inst.instanceMatrix.clearUpdateRanges(); addUpdateRange(0, count * 16)`, and the same for colour and swing.

### 12. `routeKey` ignores direction and route shape
- **Severity:** nice-to-have
- **Category:** bug
- **Location:** `src/render3d/dynamic/transit.ts:533`
- **What goes wrong:** Two lines A→B and B→A on the same track get different keys, so they still run independent timetables and can overlap on one track. Two different routes with the same endpoints and tile count share a key.
- **Confidence:** plausible.
- **Fix:** Normalise the key, for example as `min(first,last)|max(first,last)|len` plus a hash of the path. When the endpoints are reversed, offset that line's timetable by half a cycle.

### 13. Underground view caches stops per path array and allocates per frame
- **Severity:** nice-to-have
- **Category:** efficiency
- **Location:** `src/render/undergroundRenderer.ts:32` and `:370`
- **What goes wrong:**
  - `metroRunCache` is keyed on the path array. Auto lines get a new array on every evaluation, which is harmless. Custom lines keep stale stop positions if a station is added or removed without the path changing.
  - `filter` and `forEach` closures allocate every frame; the old code used `forEach` closures too.
- **Confidence:** confirmed (code).
- **Fix:** Include a stop signature in the cache key, and use a plain loop.

### 14. `perfBudget` does not cover ground double track
- **Severity:** nice-to-have
- **Category:** improvement
- **What goes wrong:** The showcase has **0** `rail_track` tiles (13 el-rail decks, 16 tram tiles), so the near 4,657.8k / far 1,212.2k budget says nothing about AD9's ground track cost. The per-tile numbers under Measurements are the real picture: a city with 2,000 track tiles gets about +375k near-zoom triangles, while far zoom gets cheaper.
- **Fix:** Add a rail-heavy fixture, or a per-tile triangle-cap assertion, for track, viaduct, ramp and tram tiles.

### Test gaps (improvement)

**`elRailRamps.test.ts`** checks stability (`ensureElRailRamps` returns `[]`) only for the simple two-tile ground-side case. Nothing covers:
- extending a viaduct past a ramp (finding 1);
- one-tile and short viaducts next to crossings (finding 2);
- a ramp over a road or next to a road (finding 3);
- a ramp next to a station (finding 5).

A cheap guard: on a set of fixtures, assert that a second `ensureElRailRamps` call returns `[]` and that no player-placed el-rail tile disappears.

**`transitAd9.test.ts`** covers the rail consist, dwell, taper and overlay well. Nothing covers:
- the bus terminus (finding 4);
- `tramRouteMask` dirtying (finding 7);
- vehicles staying finite on very short (2-tile) routes.

## Measurements

Probe tests run in vitest 3.2.7 from the worktree, one worker. "Before" is a `git archive` of merge-base e394b71.

**Per-tile triangles** (`buildRoadsChunk`, LOD batches, 16-tile straight run):

| Tile | Before | After: core (every zoom) | After: near-only |
|---|---|---|---|
| `rail_track` | 186 | 179 | 194 |
| el-rail viaduct | 399 | 411 | 221 |
| road with tram mask | 689 | 737 | 41 |
| two-tile ramp plus ground track (per tile) | 292 | 322 | 213 |

All three AD9 detail kinds (sleepers, wires, masts) are in the near-only tier, so LOD is respected.

**Showcase roads, all 256 chunks:** 38 ms / 146.8k triangles before, 42 ms / 146.2k core + 3.5k near-only after.

**`ensureElRailRamps`:** 2.5 ms per call on the default world, 2.8 ms on the showcase. A bare full-map property scan takes 0.24–0.5 ms.

**`evaluateCitySystems`**, interleaved before/after, 20 iterations:

| World | Before (ms) | After (ms) |
|---|---|---|
| Showcase | 29.0–29.8 | 33.4–36.1 |
| Default world | 18.5–19.8 | 23.5–25.7 |

**`TransitManager.update`** on the showcase (43 lines): 1.09 ms when the splines rebuild, 0.043 ms in steady state with night trails on.

**`perfBudget.test.ts`:** passes, near 4,657.8k / far 1,212.2k. That matches the docs, but see finding 14.

Note: one of my probe runs mistakenly picked up the baseline copy's own `src/__tests__` (an include glob that was too broad). I stopped it after two files and narrowed the glob; it ran nothing from the worktree.

## Resolution

Fixed on branch `worktree-agent-a14d3d208570af506`, commit a5ce1af. All findings were re-checked against main first, and all were confirmed.

- **#1 (blocking): fixed.** `ensureElRailRamps` now recomputes the ramp set from the base topology on every run: the player's viaduct tiles (level decks and viaduct-origin ramps), ground track (plain or under a ground-origin ramp), level crossings and the ground under the deck. Stale ramps are levelled or removed and new ones are added. The fix-up never changes that base, so it is idempotent and settles in one pass. The el-rail tool now builds over ground-origin ramps and treats viaduct-origin ramps as already built. Tests cover extending past a ground-side ramp, and past a viaduct-side ramp.
- **#2: fixed.** Ramps carry `rampOrigin` (a new optional field in `types.ts`). A viaduct tile reverts to level deck and is never deleted. Each join claims its tiles in a fixed order, and a join with no valid position is left as it is, so nothing oscillates. Tested over 5 evaluations, both on open ground and over track, plus a set of short-viaduct fixtures; `renderDirtyVersion` stays unchanged.
- **#3: fixed.** The steep ramp at a crossing now needs open ground, so no ramp is ever placed over a road. `isRampConnectedFromDir` and the interchange slip check in `splines.ts` ignore el-rail ramps (a one-line change outside my files). The `sampleWorldHeight` change was not needed once no ramp can sit over a road.
- **#4: fixed.** `ServiceSample.turn` reports progress through the terminus dwell. Buses and ferries swing the whole formation 180° about the stop, so the halves no longer swap. The test measures a per-frame step under 0.04 (it was 0.24) and checks the coupling stays constant.
- **#5: fixed.** Ramp tiles pass the `railEdgeFactor` taper to `emitDoubleTrackAlong`.
- **#6: fixed.** `syncElRailRamps` is gated on `WorldState.railTopologyVersion`, which `markTileDirty` bumps when an el-rail tile is within 2 tiles. It also reruns after `renderFullDirtyVersion` changes, plus a resync every 300 ticks. A recompute is one scan, and it stops there when the map has no el-rail. Measured on the showcase: the fix-up went from 2.6–3.0 ms (6.7 ms when interleaved) to 0.002 ms when gated, and a full recompute now takes 0.9–1.5 ms. `evaluateCitySystems` on the showcase took 20.1 ms, against 26.5 ms with the old fix-up added back, interleaved. The default world took 12.5 ms against 17.7 ms. Caveat: a tile write that skips `markTileDirty` is only picked up by the next relevant mark or the 300-tick resync.
- **#7: fixed.** Tram masks are built in a scratch `Uint8Array` and written back only where they changed, with `markTileDirty`. The per-tile clear and the per-step arrays are gone. This is a change in `citySystems.ts` outside the ramp call.
- **#8: fixed.** The tram bed is now at +0.0062 and the rails at +0.0076, above the pavers (+0.004) and the zebra stripes (+0.005). This change is in `tramway.ts`, not `surfaceRoads.ts`. The point about sampling slopes from the spline centreline was skipped.
- **#9: partly fixed.** A ramp whose ground track is removed is now re-planned or dropped. Joins with a bridge are skipped.
- **#12: partly fixed.** `routeKey` now includes a route-shape hash. Reversed A→B and B→A lines are skipped.
- **#14: fixed.** `perfBudget.test.ts` gained per-tile triangle caps for track, viaduct, ramp and tram.
- **#10, #11, #13:** skipped, because those files are not mine.
