# Post-merge review: PR #5 "AD6: civic variety, marina, rip-rap and outcrops, hill streams, lamps and deck tone"

Merge commit `42328bb` (+3551/-71, 28 files). Reviewed against `git diff 42328bb^1 42328bb` and current `main` (`b607a23`). None of the render files this PR touched have changed since, except `buildings/registry.ts` (PR #7 civic variants, which do not overlap the AD6 types).

## Verdict

No blocking issues. The sim side is complete and safe:
- The 7 new structures are in `StructureType`, `ToolId`, `STRUCTURE_DEFS` and `TOOL_DEFS`.
- `PACKED_STRUCTURES` is appended, not reordered, so saves stay compatible (81 entries, under the 255 sentinel).
- `smartTools.ts` (added later by PR #8) maps all 7 tools in `TOOL_STRUCTURE_MAP`, so `getToolMinEra` returns the same era as `STRUCTURE_DEFS`.
- Era gates are enforced in `canPlaceDecreeAt`, `canPlaceMultiTileAt` and the multi-tile apply path. The 2x2 footprint and multi-tile primary checks behave like `cargo_seaport`.

The renderer additions are also sound:
- The new builders are cheap: 0.1–0.9 ms per lot, with far/near triangle ratios of 0.35–0.73.
- The civic variants have the same or fewer triangles than design A.
- Every emissive is gated on `lit > 0 && !boarded`, and every lamp lens is `e = 1`, so lamps stay outside the window schedule.

The real problems:
- Scenic streams go stale across chunks after any edit on a stream tile, including AI building on a hillside.
- A service plaza placed next to an elevated highway (which placement allows) is never road-connected, yet it keeps earning Gold.
- Plaza income stacks with no limit.

The rest are visual nits plus a modest triangle cost (+66k near triangles across the map from 18-triangle rocks).

Counts: blocking 0, should-fix 3, nice-to-have 10.

## Findings (most severe first)

### 1. Stream geometry goes stale in chunks that are not rebuilt
- **Severity:** should-fix
- **Category:** bug
- **Where:**
  - `src/render3d/terrain3d.ts:523-545`: `waterFeaturesFor` re-traces streams.
  - `src/render3d/terrain3d.ts:552-584`: `emitStreamPart` draws only the part of a stream inside the chunk being built.
  - `src/render3d/renderer3d.ts:166-182`: `computeChunkSignature` uses a 1-tile halo.
  - `src/render3d/renderer3d.ts:411-465`: `collectChunksToEnqueueOnDirty`.
- **What goes wrong:** a stream spans several chunks, and each chunk draws its own share. Any edit on a stream tile makes `streamStillValid` fail, and the next terrain chunk build re-traces the streams. Edits include zoning, a road, a building, AI expansion, or raising or lowering a neighbour. Only the edited tile's chunk is rebuilt, though. The other chunks' signatures do not change, so the renderer never rebuilds them, even when they are enqueued. They keep the old stream fragment until the next season change (`invalidateAll`). If the re-trace picks a new stream, that stream only appears piece by piece as its chunks happen to rebuild.
- **Confidence:** confirmed. I zoned the source tile (142,107) of showcase stream 1 and ran the renderer's own enqueue and signature logic.
  - Before the edit, chunks `5,6 8,6 9,6 5,7` draw stream colour.
  - After the edit, only chunk `8,6` is enqueued or has a changed signature.
  - A full rebuild draws streams only in `5,6 5,7`.
  - So chunk `9,6` keeps the lower half of the removed stream: a stranded fragment that starts mid-hill.
- **Fix:** when `waterFeaturesFor` re-traces, record the chunk indices covered by the old and new stream samples and force-rebuild them. For example, export a "stream chunks dirty" list that `syncChunks` drains with a forced enqueue that ignores the signature. Alternatively, fold a stream-generation number into `computeChunkSignature` for chunks that contain stream samples.

### 2. A service plaza beside an elevated highway is placed but never road-connected, and still earns Gold
- **Severity:** should-fix
- **Category:** bug
- **Where:**
  - `src/sim/engine.ts:3549-3557`: the placement rule accepts `isHighwayTile`, which includes `elevatedDeck.kind === 'highway'` (`src/sim/constants.ts:1799`).
  - `src/sim/citySystems.ts:917`: `service_plaza` is in `URBAN_ROAD_REQUIRED_STRUCTS`.
  - `src/sim/citySystems.ts:1915`: the roadside pass only links to `isNetworkAnchor(nt.structure)`. A deck tile's structure is `'none'`.
  - `src/sim/civAi.ts:1770-1772`: income is counted whatever `missingUtility` is.
- **What goes wrong:** the plaza's tooltip, the PR's own test ("An elevated highway deck next door is" enough) and the docs all say a plaza next to an El-Hwy is valid. After `evaluateCitySystems`, though, the plaza gets `missingUtility = 'road'`. In 3D it then renders abandoned (`lit = 0`, dark and boarded), it shows the missing-road badge and it adds to `unroadedBuildings`, which lowers the global `roadPenalty`. Meanwhile `servicePlazaGoldAt` keeps paying.
- **Confidence:** confirmed with a script on current main. A town hall and a street feed a highway, and the plaza is placed at (44,46):
  - Beside a surface highway: `roadConnected true, missingUtility none`.
  - Beside an El-Hwy, whose deck tile is itself `roadConnected true`: `roadConnected false, missingUtility road`.
- **Fix:** pick one rule. Either give service plazas road access when they touch a connected highway tile (special-case it in the roadside pass using `isNetworkAnchorTile`), or require a surface highway, ramp or interchange for placement and update the test. Don't switch the whole roadside pass to `isNetworkAnchorTile`: that would connect every building within 2 tiles of any El-Hwy.

### 3. Service plaza income stacks with no limit, so drag-lining a highway is a Gold exploit
- **Severity:** should-fix
- **Category:** bug (balance)
- **Where:**
  - `src/sim/civAi.ts:1640-1655`: `servicePlazaGoldAt`.
  - `src/sim/civAi.ts:1772`.
  - `src/sim/constants.ts:3550`: `civ_service_plaza` has `dragLine: true`.
- **What goes wrong:** each plaza independently earns `min(6, 1 + load/60)` from the highway tiles in its 8-neighbourhood. Neighbouring plazas count the same highway tiles again, and a plaza earns 1 Gold even with zero traffic. There is no per-civ cap or spacing rule. Two drags placed 36 plazas along one 20-tile highway. With busy traffic each one earns 6 Gold before multipliers, about 216 Gold per tick in total, from plazas that cost 8/10/10 each. For comparison, an emporium costs 22/20/16 for 6.5 Gold and needs zoning. The docs' "cap 6" suggests a bounded income was intended.
- **Confidence:** confirmed for the placement (36 of 36 applied). The income is traced from the code (the formula, plus `accumulateStructureCount` counting every primary).
- **Fix:** count each highway tile's traffic once per civ, shared between the plazas that touch it. Alternatively, add a spacing rule (no plaza within about 6 tiles of another) or a per-civ cap (for example 3 × 6 Gold), and set `dragLine: false`.

### 4. Stream ribbons dip under the terrain on side-slopes
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:**
  - `src/render3d/terrain3d.ts:566-574`: `g.ribbon(run, …, lift)` lifts both edges by the centre-line height.
  - `src/render3d/geoKit.ts:226`.
- **What goes wrong:** the analytic surface under the ribbon's edges is often higher than the centre line plus 0.014, so the channel is clipped into a narrower, broken strip along terrace risers.
- **Confidence:** confirmed. I sampled `terrainSurfaceHeightAt` at both edges of every sample on the two showcase streams. 7% of edge vertices are below the ground (20 of 274 and 25 of 362), at worst 0.057 and 0.082 deep.
- **Fix:** emit the stream with per-edge heights, `max(centre, terrainSurfaceHeightAt(edge)) + lift`, through a small `ribbonOnSurface` helper. Or clamp the width where the cross-slope is steep.

### 5. Outcrop rocks land in a stream channel and on wild trees
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:** `src/render3d/terrain3d.ts:1203-1229` (outcrops) and `src/render3d/vegetation3d.ts:161-215`.
- **What goes wrong:** outcrops ignore the stream set, and vegetation ignores outcrops. On showcase stream 1, tile (143,108) gets a 4-stone outcrop. Two of the stones sit in the channel: the main far-LOD stone (r = 0.098) is 0.096 from the centre line, and another (r = 0.050) is 0.027 from it. Separately, 11 of 786 outcrop tiles have a wild tree whose trunk is inside a boulder (for example (99,45) and (27,55)).
- **Confidence:** confirmed by replicating the placement maths against the traced stream samples and the vegetation placement.
- **Fix:** compute the stream-tile set once in `waterFeaturesFor` and skip outcrops on those tiles. The same set fixes the known forest-stream trees. Drop the 10–30% random tree on outcrop tiles, or reject tree positions within a rock's radius.

### 6. Service plaza customer cars are parked on the pump islands, one through a pump
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:** `src/render3d/buildings/civicExpansion.ts:498-499` (cars) and `:485-491` (islands and pumps).
- **What goes wrong:** the islands span u ±0.12 ± 0.03 and v −0.02..0.18, with pumps at v 0.02 and 0.14.
  - `car(f, -0.12, 0.08, …)` sits on top of the left island.
  - `car(f, 0.12, 0.02, …)` is centred exactly on the right-hand pump. The pump is 0.045 tall and the car top is at 0.037, so at near zoom the pump pokes through the car.
  - The T5-01 probe only finds coplanar overlaps, so it does not catch this.
- **Confidence:** confirmed from the coordinates.
- **Fix:** park the cars in the lanes between the islands and the canopy columns, at u ≈ ±0.05 or ±0.19 with v ≈ 0.08.

### 7. Sky Needle fins are not radial; one lies flat against the shaft
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:** `src/render3d/buildings/civicExpansion.ts:433` uses `{ rotY: -a }`.
- **What goes wrong:** `Frame.box` passes `rotY` straight to `GeoBatch.box`, where local x maps to (cos r, sin r). For a fin centred at angle `a`, a radial fin therefore needs `+a`, in all four frame rotations.
- **Confidence:** confirmed numerically through `Frame` and `GeoBatch`. With `-a`, the fins are 34°, 86° and 26° off radial in every rotation; with `+a` they are 0°. The 86° fin reads as a plate stuck on the side of the shaft. The standing-stone ring at `civic.ts:1577` (pre-existing) uses the same `-a` pattern, but its near-square stones hide the error.
- **Fix:** `{ rotY: a }`.

### 8. The Sky Needle's aviation beacon floats at far LOD
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:** `src/render3d/buildings/civicExpansion.ts:443-446`.
- **What goes wrong:** the mast is near-only (`detail()`), but the red beacon box on its tip at `dy + 0.39` is core geometry. Below zoom 0.65 a red cube hovers about 0.26 above the saucer.
- **Confidence:** confirmed from the code.
- **Fix:** move the beacon into the same `detail()`, or keep the mast in core (about 10 triangles).

### 9. The marina ignores structures on the water and is stale across chunks
- **Severity:** nice-to-have
- **Category:** bug (visual)
- **Where:** `src/render3d/buildings/civicKit.ts:120-144` (`marinaReach`) and `src/render3d/dynamic/transit.ts:76`.
- **What goes wrong:**
  - Reach counts water tiles by terrain only (`isWaterTile`), so a bridge or sea fort directly in front of a leisure dock still gets the 2-tile pontoon and moored boats drawn through it.
  - The pontoons reach up to 0.93 tiles into open water, but vessel navigation is per tile (`isNavigableWaterForVessel`), so kayaks and ferries sail through them.
  - The marina-or-wharf decision reads tiles up to 5 away, while chunk signatures have a 1-tile halo. Industry placed in a neighbouring chunk therefore leaves the marina in place until the next season change.
- **Confidence:** the first point is confirmed (`marinaReach` returns 2 with a `bridge` or a `sea_fort` on the tile in front). The other two are traced from the code.
- **Fix:** require `t.structure === 'none'` for reach tiles. Optionally treat a marina's reach tiles as blocked for leisure boats. The staleness can share the forced-rebuild mechanism from finding 1.

### 10. The classic 2D renderer draws one museum, cathedral or sized courthouse per tile
- **Severity:** nice-to-have
- **Category:** bug
- **Where:** `src/render/sprites.ts:4617` (call) and `:11467` (`drawCivicExpansionSprite`).
- **What goes wrong:** the new sprite path runs before the generic multi-tile branch and its `isMultiTileFrontCorner` guard. In the classic renderer (and in non-surface view layers), a 2x2 museum or cathedral draws 4 overlapping copies, and a dragged 3x3 courthouse or post office draws 9.
- **Confidence:** confirmed by tracing the code. I did not render it.
- **Fix:** in `drawCivicExpansionSprite`, return `true` (draw nothing) for non-front-corner tiles of a multi-tile lot, and scale the boxes by `getRotatedMultiTileDims`.

### 11. The rocks cost +66k near triangles
- **Severity:** nice-to-have
- **Category:** efficiency
- **Where:** `src/render3d/terrain3d.ts:340-359` (`emitRock`) and its call sites.
- **What goes wrong:** every stone is 18 triangles. On the whole map that is 1,472 rip-rap rocks plus 2,303 boulders, so terrain `solid` grows from 26.4k to 92.6k near triangles and from 26.4k to 38.9k far. This matches the PR doc's "+1.5% of the scene". Most of the stones are 0.03–0.08 tile across. `emitRock` also allocates 14 small arrays per rock during chunk builds.
- **Confidence:** confirmed (measured; see below).
- **Fix:**
  - Use a 10-triangle variant (5-sided base, no shoulder ring) for the small near-only stones: the second rip-rap row, outcrop satellites and scree.
  - Use a 4–6 triangle substitute for the main outcrop stone in the far LOD.
  - Reuse scratch arrays instead of allocating per rock.

### 12. A whole-map waterfall scan runs on every dirty version, and the stream trace runs inside the first chunk build
- **Severity:** nice-to-have
- **Category:** loading and efficiency
- **Where:** `src/render3d/terrain3d.ts:523-545`.
- **What goes wrong:**
  - The cache key includes `mesh.builtVersion`, which follows `renderDirtyVersion` and bumps on every sim macro tick. The next terrain chunk build after each bump therefore rescans all 65,536 tiles for `hasWaterfall` and revalidates the streams: 0.75 ms median, 1.8 ms max.
  - The cold trace lands in the first chunk build of a session or map: 50 ms in a fresh process including JIT, 7–10 ms warm. The first terrain chunk takes 41–44 ms on the base and 57–60 ms with the PR.
- **Confidence:** confirmed (measured).
- **Fix:** collect falls per chunk inside `buildTerrainChunk`; only crest tiles inside x0..x1/y0..y1 are drawn anyway. Keep the version-keyed whole-map work for the streams only.

### 13. Small consistency nits
- **Severity:** nice-to-have
- **Category:** improvement
- **Items:**
  1. Rip-rap and scree hash seeds use `hiTile.x * k + side.length`, but `'E'.length === 'S'.length === 1`. Both edges owned by the same high tile get identical rock layouts and the same 16% scree roll (`terrain3d.ts:1137,1139`). This is pre-existing for rip-rap and was copied into scree. Use `side === 'E' ? 0 : 1`.
  2. The lighthouse gallery pool uses `e = 0.9` (`civicExpansion.ts:396`), exactly the shader's `vEmis < 0.9` schedule threshold. Use `1` like the lantern so varying interpolation can never drop it into the window schedule.
  3. The HUD era lock for the 7 buttons reads `STRUCTURE_DEFS[st].minEra` (`hud.ts:952-970`), while the comment just above says gates come from `getToolMinEra`. The values are equal today; call `getToolMinEra(tid)` to keep a single source.
  4. In `TOOL_DEFS`, the Sky Needle uses the same tower icon as the lighthouse (`index.html` uses a satellite-dish icon for it), and the museum reuses the granary's amphora icon. The lighthouse description says the "beacon sweeps at night", but the 3D beam is static; the feature doc lists the sweep as a follow-up.

## Measurements

### Method
- Shell outputs:
  - `git archive 42328bb^1` (base) into the scratch dir.
  - `git archive 42328bb` (PR) into the scratch dir.
  - Current main, imported in place.
- Runner: `vite-node` scripts in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr5/`, with no repo edits.
- Builds: the whole 256² showcase, built with the renderer's own `makeBatches()` (LOD children on) and triangles counted with `batchLodTris`.
- Machine load: average 8–13 on 10 cores (other agents were running), so timings carry about ±10% noise.

| Item | Base (42328bb^1) | PR (42328bb) | Delta |
|---|---|---|---|
| Terrain, all 256 chunks, median of 7 passes | 656 ms / 732 ms (two runs) | 761 ms / 748 ms | +2% to +16% (within noise; the PR doc measured no change) |
| First terrain chunk, cold | 41 ms / 44 ms | 60 ms / 57 ms | +13 to +19 ms (stream trace) |
| Terrain `solid` triangles, near / far | 26,384 / 26,384 | 92,590 / 38,868 | +66.2k near / +12.5k far |
| Terrain `ground` triangles | 996,253 / 534,095 | same | 0 |
| Roads triangles (lamp caps, shelters) | 144,163 | 146,795 | +2.6k |
| Showcase buildings triangles, near / far | 231,178 / 112,066 | 230,003 / 111,196 | −0.5% |
| Main JS bundle (`vite build`, no tsc) | 2,287,963 B (686,097 gzip) | 2,332,155 B (701,706 gzip) | +44.2 KB (+15.6 KB gzip, +2.3%) |

### Water features (PR)
- Stream trace: cold 50.3 ms in a fresh process, warm re-trace 7–10 ms.
- Revalidation after a version bump: 0.75 ms median, 1.84 ms max.
- Showcase streams:
  - (142,107) to (145,111): 137 samples, 12 cascade segments.
  - (89,110) to (89,115): 181 samples, 11 cascade segments.
- Sim waterfalls on the showcase: 0.

### Per lot at era 4
Built alone in a reset patch with LOD batches; triangles near / far; build time is the average of 30 builds.

| Lot | Near | Far | ms |
|---|---|---|---|
| town_hall A / B (belfry) | 1980 / 994 | 1360 / 472 | 0.9 / 0.2 |
| fire_station A / B / C | 614 / 567 / 527 | 314 / 348 / 258 | ≤0.3 |
| police_station A / B | 822 / 488 | 389 / 286 | 0.2 |
| hospital A / B | 1211 / 1354 | 506 / 624 | 0.4 |
| school A / B | 548 / 564 | 281 / 337 | ≤0.3 |
| university A / B | 1709 / 962 | 1151 / 520 | ≤0.3 |
| academy A / B | 656 / 817 | 558 / 241 | 0.2 |
| shrine A / B | 786 / 539 | 786 / 539 | 0.1 |
| courthouse 1x1 | 1094 | 698 | 0.19 |
| post_office 1x1 | 528 | 185 | 0.10 |
| museum 2x2 | 1824 | 1198 | 0.30 |
| lighthouse | 510 | 374 | 0.11 |
| cathedral 2x2 | 1337 | 603 | 0.55 |
| Sky Needle | 493 | 326 | 0.09 |
| service_plaza | 304 | 192 | 0.08 |
| stadium / opera (reference) | 2310 / 1770 | 2054 / 1494 | 0.4 / 0.3 |
| marina vs working wharf (neighbour subtracted) | ≈1196 vs ≈1042 | ≈708 vs ≈570 | ≈0.25 |

### Tests
`npx vitest run src/__tests__/civicWaterfront.test.ts src/__tests__/civicLandmarksHighways.test.ts --maxWorkers=1`: 14 of 14 pass on current main.

## Resolution (service plaza, should-fix #2 and #3)
- **#2 fixed.** The roadside pass in `citySystems.ts` now has a plaza-only rule: a `service_plaza` is road-connected when it touches a road-connected highway tile (including an elevated deck). Other buildings are unchanged. `civAi.ts` also stops paying plaza Gold when `roadConnected` is false.
- **#3 fixed.** `servicePlazaGoldAt` shares each highway tile's traffic between the plazas touching it and shares the base 1 Gold between plazas within 2 tiles, so a lone plaza still earns up to 6. Placement now needs 3 tiles of spacing from another plaza, and `civ_service_plaza` has `dragLine: false`.
- Tests: `src/__tests__/servicePlazaRules.test.ts`. The other findings were not worked on here.

## Resolution

### Finding 1 (streams go stale across chunks): fixed
Branch `worktree-agent-a944a066e377a8eaa`, commit `07328c0`.
- `src/render3d/terrain3d.ts`: when `waterFeaturesFor` re-traces under kept streams, it hashes each chunk's share of the old and new stream samples (`streamChunkHashes`) and records the chunks whose hash differs. The chunk being built is left out, because it already draws the new streams. The renderer drains the list through `takeStreamDirtyChunks()`.
- `src/render3d/renderer3d.ts`: `syncChunks` drains the list every frame and calls `forceChunkRebuild`. That resets the chunk's signature so it rebuilds even though its tiles are unchanged, and keeps the old meshes up until the rebuild lands. If a pending job for the chunk has already emitted its terrain, it is re-queued when it completes. Only the changed chunks rebuild, not the whole map.
- Test: `src/__tests__/streamChunkInvalidation.test.ts` zones the source tile of showcase stream 1 and replays the renderer's path: dirty-tile enqueue filtered by signature change, then the drained stream chunks. It checks that every chunk's stream geometry matches a full rebuild. Without the fix it fails on chunk `9,6`, which reproduces this review's stranded fragment.

Not done here: widening the dirty halo for building variant routing (PR #7 review, finding 1). An enqueue-only halo does nothing, because chunks whose signature is unchanged are skipped at dequeue. A real fix would need forced rebuilds of up to 3 extra chunks on every building edit, AI expansion included. It would also need special handling for demolitions (the tile's old structure is gone) and for the full-scan path. That is neither cheap nor contained.
