# Post-merge review: PR #3 "AD5: everyday building variety + 3D empty lots"

Merge commit d2b897b. The PR's own commit is 564d4ff (diff `564d4ff^..564d4ff`: +1399/-44, 10 files). `git diff d2b897b^1 d2b897b` is empty, because the first parent 34c2130 is an earlier local "Merge PR #3" that already contains the PR. Reviewed against current main (becd4df, which includes AD5 rounds 2-4). Every finding below was re-checked on main, and the line numbers are main's.

## Verdict

The PR is safe to ship: no crashes, no NaN or degenerate geometry, no `Math.random`, no leaks and no save/load impact. Cost is negligible: +20 kB raw (+7.5 kB gzip) of bundle and about +2 ms to build every building chunk of the showcase. The problems are in what the new code draws and when it gets chosen.

- Every bay window the PR adds is wound inside-out. Under the front-face-only building materials, bays are invisible from the street. The townhouse bay box they replaced was visible, so that one is a regression.
- The density gate for the mid-rise archetypes keys on `zoneDensity`, which is 3 for every apartment, emporium and office tower in the showcase. The Parisian block, the apartment/emporium shop-house and the ribbon office are therefore never built there (0 of 65 candidates).
- Outside the showcase, the same gate lets nearly every organic apartment through.
- In 3D the replacement empty lots lose the "no road nearby" warning and the density pips that the 2D pad showed.
- Empty-lot pads are flat, while the terrain under a zoned tile is not flattened, so on slopes they will float or sink.
- The 2D path and the other render modes still draw zone pads exactly as before, and picking is unaffected. Picking is pure geometry in `pickTileAtScreen`, and `isInspectableBuilding` excludes `structure === 'none'`.

Counts: 0 blocking, 4 should-fix, 5 nice-to-have.

## Findings (most severe first)

### F1. `bayStack` is wound inside-out, so every bay window is culled (should-fix, bug, confirmed)
`src/render3d/buildings/kit.ts:2763-2765` (walls), `:2768-2771` (cap), `:2780-2785` (windows), `:2791-2793` (string courses).
- The comment says "travel A->B->C->D keeps the outward normal on the left", but the code calls `wq(B, A)`, `wq(C, B)`, `wq(D, C)`. That is the reverse travel, so the normals point at the building. The cap's top quad is also wound downward. The window offset (`lerp(..., -0.003)`) goes inward for the same reason.
- Every vertical triangle of a bay has an inward normal: 30 of 30, against 0 of 80 for `cornerTurret`, which is correct. The solid, emissive, glass and metal materials are `FrontSide` (`flatShading: true`, no `DoubleSide`), so the whole bay is culled from any street-side camera. I confirmed this with a three.js `Raycaster` (it honours `FrontSide` culling) from four iso azimuths:
  - The bay's front face is hit only from the two back azimuths, i.e. from inside the building. A plain reference box is hit from the two front azimuths.
  - The cap top is never hit from above.
- User-visible effect: no visible bay on the cross-gable and foursquare houses, on `buildMixedUse` and on townhouse units. The townhouse bays used to be a visible box (`rbox`), so those rows now look plainer than before the PR. The invisible quads still cast shadows. At night the lit bay windows (`e` 0.5-0.8) are culled too.
- main has 8 `bayStack` call sites. This PR added 4 of them (3 in `modular.ts`, 1 in `archetypes.ts`); later rounds added the rest, so the bug has spread.
- Fix: swap the order everywhere, to `wq(A,B)`, `wq(B,C)`, `wq(C,D)`. Do the same for the cap sides, the window loop (`[[A,B,0],[B,C,1],[C,D,2]]`) and the string courses. Order the cap top quad A,B,C,D. Keep the -0.003 window offset, which is outward for A->B. I applied exactly this to a scratch copy: the front face is then hit from the front azimuths and the cap top from above.
- Add a test that checks the vertical triangles of each new kit helper have `normal . (centroid - helper centre line) >= 0`. `buildingVariety.test.ts` checks finite values, degenerate triangles and coplanarity, but not winding.

### F2. The mid-rise gate uses `zoneDensity`, which does not track building height (should-fix, bug / design, confirmed)
`src/render3d/buildings/registry.ts:73` (`midRise = lot.density <= 2`, used at `:78`, `:92`, `:95` and `:103`); `src/render3d/buildings3d.ts:229` (`density: t.zoneDensity || getStructureDensityTier(...)`).
- `zoneDensity` is the density the tile was zoned or built at.
  - In the showcase, all 42 apartments, 16 office towers and 7 emporia are `zoneDensity 3`.
  - I instrumented a scratch copy of the registry and built the 64 city chunks: apartments 41 `d3` base or oldtown-wrapper plus 1 loft, emporia 7 `d3` base, office towers 3 glass office + 2 `buildPodiumTower` + 11 base.
  - Result: no `buildParisianBlock`, no `buildMixedUse` from apartments or emporia, and no `buildMidRiseOffice`. Only `buildPodiumTower` (not gated) appears, 2 times.
  - The headline showcase therefore shows none of the new mid-rise archetypes.
- In organic play the gate is arbitrary the other way. A new `living_pantheon` world (seed 4242, 276 ticks) had 195 1x1 apartments, all with `zoneDensity 1`, and none at 3. Once a civ reaches era 3 or later, nearly every apartment with `small` true is eligible: 12-50% become a Parisian block or shop-house, depending on corner and `v2`.
- The documented intent ("density-3 lots stay towers and courtyard blocks") is not what the data implements.
- Fix: gate on something that varies with the building, such as `lot.level <= 2` plus footprint and `coreFactor`, or drop `midRise` and rely on `small` and `coreFactor`. Add a routing test on `createShowcaseMetropolis()` asserting that each new archetype is reachable at least once.

### F3. 3D no longer shows the "no road nearby" warning or density pips on empty zoned lots (should-fix, UX regression, confirmed by code trace)
`src/render/sprites.ts:8402` (new early return), with the dropped code at `:8407-8431` (`needsRoadWarning`) and `:8470-8478` (pips).
- In 3D (`overlayOnly`) the pad now draws only under the zoning overlay or a `zone_*` tool. That pad was the only on-map signal for an unconnected zone: an orange outline and orange pips. It also showed 1-3 density pips.
- The 3D lots carry the zone colour only on the sale board. They show neither density nor road status.
- Non-zoning tools therefore give no cue that a zone will never develop. 2D (`overlayOnly` false) and the underground layer are unchanged. A `ruins` tile (layer `building` in 3D) also loses its zone pad.
- Side benefit: the per-frame path, fill, stroke and 9x9 road scan per empty tile in 3D mode is gone.
- Fix: keep the early return for the pad and gridlines, but still draw the small orange outline or pips when `needsRoadWarning`. Alternatively, tint the sale board orange in `buildEmptyLot` when `!t.roadConnected`.

### F4. Empty-lot pads are flat at `tileBaseY`, but the terrain under a zoned tile is not flattened (should-fix, bug, mismatch confirmed, visual impact plausible)
`src/render3d/buildings3d.ts:192` plus `buildEmptyLot` (`archetypes.ts:626`).
- `TerrainMeshCache.isPad` is 0 for `structure === 'none'`, and `isNaturalTile` is false when `zone !== 'none'`. So the ground under a zoned empty tile is the linear `vertexH` surface (`tileCornerHeights`), while the pad, fence and board sit at `elevation * ELEV_UNIT`.
- Measured on the showcase map: if every empty land tile in the 64..192 city box were zoned, 41% (3,822 of 9,391) have a corner height that differs from the pad. The difference is 0.07 to 0.34 world units (0.2 to 1.0 `ELEV_UNIT`), and up to 1.0 on cliffs. The pad is a 6 mm slab, so on those tiles it floats over the slope or sinks into it. Fence posts reach 0.05 to 0.1 above it.
- The 6 empty zoned showcase tiles were all flat, and a live world after 120 ticks had no empty zoned tiles, so only players zoning on slopes will see it.
- Fix: in `buildBuildingsChunk`, build the lot only when the four `tileCornerHeights` equal `tileBaseY` (otherwise leave the old pad or nothing). Or add `zone !== 'none'` to the pad rule in `TerrainMeshCache` so the terrain is flat there.

### F5. New coplanar overlaps: shop pilasters against the plinth, and the foursquare driveway against the fence and flower bed (nice-to-have, bug, confirmed)
`kit.ts:2742-2746` (pilaster `rbox` at `edge .. edge + 0.006`) against the plinth front at `v1 + 0.006` (`kit.ts:844`). `modular.ts:378` (driveway `pad` ending at `hv - 0.03`) against the fence front rail at `hv - 0.03` (`modular.ts:118`), and against `gardenBeds`' top at y 0.014 (`modular.ts:253`).
- My coplanar probe (T5-01's algorithm, area >= 2e-5, colour difference > 0.03, near LOD) over 24 seeds, mid-block and corner lots, with the oldtown and mixed districts:
  - Every `buildParisianBlock` has pilaster-vs-plinth hits (all hits at y 0.008..0.048, normal +z).
  - Non-old-town `buildMixedUse`: 48 of 96 lots.
  - Apartments: 722-783 hits in 82-87 of 96 lots, where the pre-PR tree had 96-192 hits in 48-96 lots.
  - Classical/brick emporia: 29 of 96 lots, where the pre-PR tree had none.
  - `foursquareHouse`: driveway against fence, front plane z = hv - 0.03.
- The overlapping patches are tiny, 12 mm x 40 mm to 180 mm x 6 mm, so it is a shimmer on the pilasters, not a big artifact. The test's 1e-3 area threshold lets all of them through.
- Fix: put the pilaster front at `edge + 0.008`, or start it at `y + plinthH` (0.04). End the driveway pad at `hv - 0.036`. Skip `gardenBeds`' beds and the front-corner tree (`modular.ts:251`) on the garage flank.

### F6. Per-unit shopfront detail is core, not near-only, so far-LOD triangles rise 47-114% on shop blocks (nice-to-have, efficiency, confirmed)
`kit.ts:2696` (`shopfrontUnits`) and `:2665` (`stripedAwning`).
- Sign boards, the lit lettering and the plain or striped awnings (about 10 stripes at 4 triangles each) all go into the base batches. Only the pilasters use `detail()`. (The unit glazing goes through `windowRows`, which already has its own near/far split.)
- `windowedBlock` with `shop: true`, 4 floors, averaged over 40 seeds (core + far triangles):

  | Block width | Plain shop | `shopUnits` | Change |
  |---|---|---|---|
  | 1 tile | 156 | 229 | +47% |
  | 2 tiles | 180 | 339 | +88% |
  | 3 tiles | 203 | 435 | +114% |

- The showcase far total did not move (+13 triangles), but a city with hundreds of shops pays +70 to +230 triangles per lot at the zoom where the stripes are sub-pixel.
- Fix: draw stripes under `detail()` with one `farOnly` plain awning, and keep the sign boards and lettering (the lettering is the night glow) as core.

### F7. `shopUnits` ignores `awning: null`, and the corner-return path is dead code (nice-to-have, plausible)
`kit.ts:863` (`awnings: true`), `kit.ts:2675` (`ShopUnitOpts.side`, `.units`, `.fasciaY`).
- Callers pass `awning: null` to suppress awnings, for example one wing of `lShapeBlock`. With `shopUnits`, every wing front gets unit awnings regardless. Fix: pass `awnings: !!st.awning`.
- `windowedBlock` is the only caller of `shopfrontUnits`, and it never passes `side`, `units` or `fasciaY`. The side 1 and 3 branches of the tangent mapping are untested. Delete them or add a test.

### F8. Empty zoned tiles build a full `Lot` before the cheap branch (nice-to-have, efficiency, confirmed)
`buildings3d.ts:196-245`.
- A fully zoned 16x16 chunk now costs 2.6-2.9 ms best (5.6-6.9 ms median), where it cost 0.01 ms. That is about 10 µs per tile.
- Each tile builds a `Lot`: `frontRot`, `getCiv`, `waterWorldSides`, `railWorldSides`, two `localSides` arrays, a hash closure and a `civCol`, and uses only `t`, `f`, `r`, `tiles` and `tx`/`ty`.
- Each lot emits about 90 triangles in a merged parcel (16 core, 74 near) and 243 for an isolated lot (17 core, 226 near). A fully zoned chunk is about 23k near triangles.
- Fix: branch before the `Lot` allocation and pass a minimal object. Also skip interior fence rails on rows of lots that are all the same zone (`same` already merges the pad but not the posts).

### F9. Dead code, an unindented block and missing tests (nice-to-have, improvement)
- `kit.ts:2848` has `void ap;`, and `archetypes.ts:817` has `void s;`.
- `modular.ts:806` has `isShop ? fl - 1 : fl - 1`.
- `archetypes.ts:413` is an `else {` whose whole body is unindented. It is the old shed roof inside the new barrel-vault branch.
- Missing tests:
  - Winding (F1).
  - Routing reachability (F2).
  - The `drawZonePad` gating (F3).
  - Coplanarity below 1e-3 area (F5).

## What I checked and found clean
- **Determinism:** no `Math.random`, `Date.now` or `performance.now` in the added lines. Everything goes through `lot.r`, `hash01(tx, ty, salt)` or `hash01(tx*7+i, ty, salt)`. The only chunk-edge dependence is `cornerSide` and `buildEmptyLot`'s `same[]`, which read at most 1 tile out, and `computeChunkSignature` already covers a 1-tile halo. `tileSig` includes `zone` and `zoneDensity`, so zoning and dezoning rebuild the chunk.
- **Bounds and NaN:** I fuzzed 150 lots per builder: 7 new or changed archetypes plus 7 registry types, with w/h of 1 or 2, rotations, corner sides, levels 1-5, eras 1-6, all styles and districts, lit/abandoned/damaged/scorched. Result: 0 non-finite values, 0 degenerate triangles and 0 vertices more than 0.04 beyond the tile.
- **Z-fighting:** `buildMidRiseOffice`, `buildPodiumTower`, `buildEmptyLot`, `buildLoftWarehouse` (with penthouse) and `buildCorrugatedShed` (barrel variant) have 0 coplanar hits at the finer threshold, near and far, at 1x1 and 2x1. The jettied and cross-gable houses add none.
- **Density gate:** `buildMidRiseOffice`, `buildParisianBlock` and the apartment and emporium `buildMixedUse` are gated by `midRise` as intended; see F2 for why that gate does not work. `buildPodiumTower` is deliberately ungated. Its floor count is `min(22, 7 + level*3 + density*2 + ...)`, so a density-1 lot is still at least 9 storeys, but only in the financial core.
- **Empty lots:** never emissive. `STRUCTURE_COVERAGE` routing is right: `none` is the only 'empty' structure, and decks, tunnels and water are excluded. Vegetation already skips zoned tiles, so there are no trees poking through the pads.
- **Overlays:** `TERRAIN_LIFT` (0.035) sits above the pad (0.006-0.008). The pad stays under the tint, and the fence and board poke through it.
- **Leaks and state:** no disposables, listeners or module state were added. The only static state is the new constant palettes.

## Measurements
Method: `git archive` of 195a678 (pre-PR) and 564d4ff into scratch trees; vite-node and vite build run there. Machine load average was 6-10 from other work, so single runs are noisy and only the steady-state numbers are quoted. All scripts are in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr3/`.

| Measure | Pre-PR | PR | Notes |
|---|---|---|---|
| Bundle `index-*.js` | 2,231.93 kB (665.25 kB gzip) | 2,252.12 kB (672.78 kB gzip) | +20.2 kB raw (+0.9%), +7.5 kB gzip |
| `buildBuildingsChunk`, 64 showcase chunks, warm, 25 runs, min / median | 33-34 / 38-42 ms | 35-36 / 41-43 ms | about +2 ms (+6%) |
| Showcase building triangles, core+near / core+far | 203,752 / 96,393 | 207,649 / 96,406 | +1.9% / +0.0% |
| One fully zoned empty 16x16 chunk, min of 30 | 0.01 ms | 2.6-2.9 ms | 4,136 core + 19,006 near triangles |
| Isolated empty lot | n/a | 17 core + 226 near triangles | |
| Shop block triangles (see F6) | 156 / 180 / 203 | 229 / 339 / 435 | far view, widths 1 / 2 / 3 |

Per-lot builder cost, 200 seeds, µs per lot (noisy): glass office 342-378, Parisian block 440, shop-house 325, ribbon office 301, podium tower 531.

Triangles per lot, core / near / far:

| Builder | Core | Near | Far |
|---|---|---|---|
| `buildParisianBlock` | 250 | 706 | 128 |
| `buildMixedUse` | 302 | 496 | 88 |
| `buildMidRiseOffice` | 185 | 934 | 188 |
| `buildPodiumTower` | 356 | 953 | 138 |

I did not measure heap allocation. The per-unit loops allocate a few closures and tuples per unit, but they are dominated by the `GeoBatch` array pushes.

## Resolution (should-fix F1-F4, fix agent branch worktree-agent-ab6912c2af9c4f3e8)

- **F1 fixed.** `bayStack` walls, cap sides, cap top, windows and string courses now travel A->B->C->D, so normals point outward. All 8 callers share the one helper, so every one is fixed. New `bayStackWinding.test.ts` checks every vertical triangle faces away from the bay centre line and the cap faces up, for all four rotations.
- **F2 fixed.** The gate no longer uses `zoneDensity`. New `isMidRiseLot` in `registry.ts`: `level <= 2` or `coreFactor < 0.3`. Showcase now builds 4 Parisian blocks and 3 shop-houses (was 0). The ribbon office stays rare (the showcase has about one eligible non-financial office lot), so `variantRouting.test.ts` asserts it on a synthetic density-3, level-2 lot instead. Organic (living_pantheon, seed 4242) apartments are mostly level 1, so they pass the gate, and the remaining limits (era 3+, not glass, the `v2` roll) keep the share modest: 2 mixed-use in that sample (it is era 5, mostly glass style).
- **F3 fixed.** `drawZonePad` outside the zoning overlay now draws only the orange no-road outline and the density pips (`drawZonePips`), not the fill or gridlines. Test: `emptyLotSignals.test.ts`.
- **F4 fixed (approach differs from the review).** `buildEmptyLot` samples `tileCornerHeights`, lifts the lot to the highest corner and extends the pad down to the lowest one as a skirt, so there is no gap on slopes. Flat tiles are unchanged. Test: `emptyLotSignals.test.ts`.
- **F5 partly fixed (nice-to-have, done as part of finding 4 of the task).** Pilaster front moved to `edge + 0.008` and the foursquare driveway now ends at `hv - 0.036`. The coplanar test uses a 2e-5 area threshold for the AD5 archetypes and empty lots. Older builders (houses, villas) still have small overlaps below 1e-3, so the loose threshold stays for them. I did not skip `gardenBeds` on the garage flank (the planes differ, so no coplanar hit).
