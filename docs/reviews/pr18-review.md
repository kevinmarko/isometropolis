# Post-merge review: PR #18 (AD5 round 5: industrial and port building variety)

Merge commit `e55942e` (diff `e55942e^1..e55942e`, +1209/-3, 8 files). `main` has moved on, so I reviewed it as it sits in the test batch `35d1d7f`, which adds PRs #19 and #20 on top. Those two touch no building code. The "before" baseline is `975d557` (= `e55942e^1`). Line numbers below are on `35d1d7f`. All measurements ran in my own detached worktrees (since removed). The probe scripts are in `scratchpad/rev-pr18/probe/`.

## Verdict
The change is sound and safe to keep. I found no blocking issues and no bugs. The seven new designs are deterministic, finite, free of coplanar faces on both the near and far LOD views, in bounds, and dark when unpowered, derelict or damaged. Their cost is small. The one real weakness is in the tests: they never turn LOD on, so the "keeps a light that is not detail-only" rule the design notes rely on is not actually enforced (it does hold today, I checked). The other findings are nice-to-have: a sub-pixel colonnade that should be in `detail()`, a maltings that does not grow with its lot, a test that is about 45x slower than it needs to be, and some cleanup. One thing the doc already admits is worth knowing: in the default showcase this PR changes exactly one lot (a tank farm, 1 of 256 chunks), so you will only see it in cities with era 2–3 industry or a busy port.

Counts: 0 blocking, 1 should-fix, 6 nice-to-have.

## Findings (most severe first)

### 1. The new tests never enable LOD, rotation 1–3 or 1x2 lots, so two stated invariants are unenforced
- **Severity:** should-fix. **Category:** improvement (test coverage). **Confidence:** confirmed. I read the code, and I ran the missing checks by hand (all pass today).
- **Where:** `src/__tests__/industrialVariety.test.ts:47-48` (`build`), `:156-171` (`check`), `:173-176` (`maxEmis`), `:223-271`; `kit.ts:58-73` (`detail`/`farOnly`).
- **What goes wrong:** `build()` makes plain `new GeoBatch()` objects with no `enableLod()`. In that case `detail()` just runs its callback into the core batch and `farOnly()` is skipped. So:
  - The design note "every lit design keeps a light outside `detail()` with `e >= 0.9`, or it goes dark when you zoom out" is not tested. Wrapping a yard mast lamp, the mill clock or the daylight factory letters in `detail()` would still pass, because `maxEmis` sees everything.
  - Coplanar z-fighting is checked only on the union of core, near-only and far-only triangles. A near/far pair can never be flagged, and a near-only/core pair is only flagged because the union is a superset. Far-only quads (the `windowRows` bands) are never compared with core faces on their own.
  - Rotation barely varies. For the seven land designs `frontRot()` ties go to side 0, and the "corner" 1x1 lot has no second street (the street column is at x=6, the lot at x=4), so every land case is rot 0. Only the working-quay cases vary (rot 0–2, from a back street or none). No 1x2 lot is ever built, so the `hu`/`hv` swap (`f.odd`) in the land designs is not exercised.
- **What I checked instead:** all of the following passed.
  - Seven land designs x {1x1, 2x1, 1x2, 2x2} x rot 0..3 x 4 seeds x levels {1, 3}: 896 builds.
  - Working quay x 10 water configurations (none, each single side, corners, 3 sides, 4 sides) x {1x1, 2x1, 1x2, 2x2} x rot 0..3 x 4 seeds x eras 3..5 x {powered, abandoned}: 3,840 builds.
  - Each build was checked on **[core + near] and [core + far]** separately for finite and in-range positions, colours and normals, degenerate triangles, bounds, and coplanar overlap. I made the overlap probe stricter than the PR's: all pairs per normal instead of `Math.round(d*200)` buckets, plane tolerance 2.5 mm instead of 1 mm, colour tolerance 0.02 instead of 0.05. 0 hits.
  - Unpowered, abandoned and damaged lots: max emissive 0 in core, near and far batches.
  - Powered lots: at least 10 triangles with `e >= 0.9` in the far view for every design and size.
- **Fix:** in the test harness use `new GeoBatch().enableLod()` for the four batches, run `check` on `[b, b.lodNear]` and `[b, b.lodFar]` for each, and assert max `e >= 0.9` on the far view. Build `Frame` directly with `rot` 0..3 (skip `frontRot`) for the land designs and add 1x2.

### 2. The bonded warehouse's cast-iron colonnade is in the core batch, so the far LOD keeps about 240–580 sub-pixel triangles per lot
- **Severity:** nice-to-have. **Category:** efficiency. **Confidence:** confirmed (per-source-line triangle count, LOD batches).
- **Where:** `industrialVariants.ts:587-588`.
- **What goes wrong:** each column is `f.cyl(m, ..., 0.014, ..., 8)` plus a 0.034 capital box, outside `detail()`. A column is about 1 px wide at the far LOD switch (`BLDG_LOD_ZOOM` = 0.65: a floor is about 2 px). These two lines are **238 of the 500 core triangles on a 1x1 and 578 of 930 on a 2x2** (48% and 62%). That is why the bonded warehouse's far view is 548 / 1007 triangles (1x1 / 2x2) against 346 / 530 for the base warehouse, while a design with the same massing and the colonnade in `detail()` would be about 310 / 430. The `building_lod.md` rule is "pilasters, door canopies … go in `detail()`". Scale: in a synthetic era-2 port chunk this is roughly 60% of the +2.7k far triangles (see Measurements). It affects only port and port-fringe warehouses in era 2–3.
- **Fix:** wrap the column and its capital in `detail(f, ...)`. The recessed wall, arches and lanterns already carry the far silhouette.

### 3. A 2x2 maltings is a thin strip in a big bare yard
- **Severity:** nice-to-have. **Category:** bug (layout/visual). **Confidence:** confirmed. I read the code and looked at an iso render of the geometry.
- **Where:** `industrialVariants.ts:469-473`: `depth = K - 0.024` (about 0.28) and `v1 = Math.min(hv - 0.16, depth / 2 + 0.06)`.
- **What goes wrong:** the building depth never grows with the lot. On a 2x2 lot (2.0 deep) the maltings is a 1.86 x 0.28 strip with the kilns on one end, and about 70% of the lot is empty asphalt with two lamp posts. The same applies to a lot that faces its short side to the street (`hv > hu`). The Quonset on 2x2 is similar (two huts and a lot of bare gravel), but it reads as a hut yard, which is plausible. The mill, daylight factory, distribution centre, bonded warehouse and tank farm all scale and look fine.
- **Fix:** for lots with `hv > 0.6` use two parallel malting floors, or let `depth` grow to about `0.5 * hv`, or add yard props (barley stacks, a second kiln row).

### 4. Variant picks that depend on `lotDistrict` go stale after an edit (same root cause as the PR #7 review, finding 1)
- **Severity:** nice-to-have. **Category:** bug. **Confidence:** confirmed (code trace); not reproduced in the renderer.
- **Where:** `registry.ts:167-181` (bonded warehouse, tank farm, working quay need `d === 'port'` or `'portFringe'`); `districtStyle.ts` `portScore` (radius 5); `renderer3d.ts:449-450` (inland edits dirty only a 1-tile halo).
- **What goes wrong:** the router now has three more branches that depend on district. Build the third or fourth warehouse or factory beside a promenade quay and the quay keeps its leisure look until its chunk is rebuilt for another reason (the other lot may be 2–5 tiles away, in a neighbouring chunk). A full reload picks the working quay, so the same map looks different depending on how it was reached. Quays and warehouses are the types most likely to sit on chunk borders by the water.
- **Fix:** as in the PR #7 review: use a 5-tile halo for dirty tiles whose structure is in `PORT_W`, or accept and document it.

### 5. The new test is about 45x slower than it needs to be, and its harness is a copy
- **Severity:** nice-to-have. **Category:** improvement. **Confidence:** confirmed (timed).
- **Where:** `industrialVariety.test.ts:161` (`expect(Number.isFinite(x))` per coordinate), `:162-167` (per triangle), `:198-210` (per vertex, five expects); `vitest.config.ts:42` (`HEAVY_TESTS`); same pattern in `buildingVariety.test.ts:192-197`.
- **What goes wrong:** the file takes **12.8 s** on an idle machine (first test 11.4 s) for 126 builds. It is geometry-cheap: I ran 896 + 3,840 builds with the same checks in plain loops in about 4 s. The time is a few million `expect()` calls. Replacing the three per-element expects with counted loops and one `expect(bad).toBe(0)` each, with identical coverage, took the whole file to **0.29 s**. Because it is listed in `HEAVY_TESTS`, the design checks do not run in CI on draft PRs or in `npm run test:fast`.
- **Also:** the file carries its own copy of the 150-line coplanar/bounds harness. The doc says this was to keep round 4 and round 5 independently mergeable. Both are merged now, so the harness can move to `src/__tests__/support/` and be shared by both files.
- **Fix:** counted loops in `check` and `expectInside`; drop the file from `HEAVY_TESTS`; share the harness.

### 6. Distribution centres can appear in the financial core and the old town, but the doc says "inland"
- **Severity:** nice-to-have. **Category:** improvement (district identity). **Confidence:** confirmed (code reading); whether it looks wrong is a design call.
- **Where:** `registry.ts:173` (`d !== 'port' && lot.era >= 4 && v2 < 0.35`); `docs/features/building-variety.md` table ("inland").
- **What goes wrong:** `d !== 'port'` includes `financial`, `oldtown` and `portFringe`. A 2x2 distribution centre (about 1,500 triangles, trailers and dock doors) can land in the glass core or an old-town ward. The pre-existing loft conversion on the next line has the same gap. Round 4 kept its market hall out of the financial core.
- **Fix:** add `d !== 'financial' && d !== 'oldtown'`, or reword the doc.

### 7. Cleanup: a duplicate helper, a now-pointless second type set, and unused district work
- **Severity:** nice-to-have. **Category:** improvement. **Confidence:** confirmed.
- **Where:** `industrialVariants.ts:373-376` (`mix2` is identical to `mix` in `geoKit.ts:21`, which `kit.ts:17` re-exports; the "keeps the import list short" comment is the only reason); `registry.ts:195-199` (`AD5_INDUSTRY_TYPES` exists "to ease merges", and round 4 has merged); `docs/features/building-variety.md` ("Merge-friendly routing" note).
- **Also:** the second set makes `withDistrict` call `lotDistrict()` for every factory, workshop and granary. It does an 11x11 tile scan plus a 5x5 scan and a `Set` per lot. Only the workshop reads the district. This is negligible (the whole-map build time did not move) but needless for `factory` and `granary`.
- **Fix:** import `mix` from `kit.ts`, fold the three types into `DISTRICT_TYPES`, and delete the note. Optionally compute the district lazily inside `districtVariant` only for `workshop`.

## Things I checked that are fine
- **Determinism.** There is no `Math.random`, `Date.now` or module-level mutable state in `buildings/`. Every roll is `lot.r(salt)` or a tile-derived `hash01`. I built three chunks forwards, backwards and again and hashed all positions, colours and emissive values of core, near and far batches: identical in all three orders. Fixed design salts are shared across the designs, but each lot builds only one design, so there is no collision between them. A few salts overlap inside the distribution centre on big lots (`530+i` and `540+i` for more than ten docks), which only correlates trailer presence with colour.
- **Robustness.** I fed 48 fully industrial chunks (6 rounds, 8 coastal and inland positions) through `buildBuildingsChunk` with random eras 1–5, seasons, unpowered, plague, fire, low-HP and blockaded tiles. No exception, and no non-finite position, colour, normal or emissive value.
- **Interaction with 686baf4.** `registry.ts` keeps `isMidRiseLot` and the `lot.level <= 2` office gate untouched. The PR only adds cases after `warehouse` and one set. The office branch, `variantRouting.test.ts`, `buildingLod.test.ts` and `graphicsMeshAndCache.test.ts` all pass on the batch. The new routing never uses `isMidRiseLot`, which is right for industry.
- **Winding.** The bonded warehouse's hand-wound soffit quad faces down at all four rotations. `barrelV` and `barrelU` with an end cap are already used by civic code. I also rendered each design from the geometry (near and far, 1x1 and 2x2) in a small software iso rasteriser and looked for floating or inverted parts. I found none apart from finding 3. The far-LOD yard mast keeps its 0.03 lamp head while the pole is `detail()`-only, so at far zoom the lamp floats. That is the same trade-off as `beacon()`, it is sub-pixel (about 0.5 px at zoom 0.55) and it reads as a light at night, so I do not count it.
- **Night lighting.** Windows use `windowRows` (`e` below 0.9, so they follow the schedule). Lamps, signs, the clock and logos are `e` 0.95–1 (never scheduled), and the only lit surfaces outside `detail()`. Verified on the far view (finding 1).
- **Loading.** Module-level work is a handful of small `.map(rgb)` arrays. The PR's own module is 18.7 kB minified (8.0 kB gzip), measured with an esbuild transform of `industrialVariants.ts` alone (about +0.7%).

## Measurements

### Per design (24 seeds average, street lot, LOD batches, triangles; "base" = the design it replaces)
| Design | Near 1x1 / 2x2 | Far 1x1 / 2x2 | ms per build |
|---|---|---|---|
| factory base | 930 / 1162 | 774 / 846 | 0.21 / 0.92 |
| textile mill | 939 / 1351 | 566 / 628 | 0.44 / 0.39 |
| daylight factory | 658 / 1118 | 440 / 622 | 0.17 / 0.20 |
| warehouse base | 394 / 590 | 346 / 530 | 0.08 / 0.15 |
| corrugated shed (existing) | 413 / 752 | 117 / 128 | 0.08 / 0.13 |
| distribution centre | 640 / 1531 | 251 / 345 | 0.15 / 0.34 |
| bonded warehouse | 1101 / 1924 | 548 / 1007 | 0.28 / 0.32 |
| tank farm | 616 / 1148 | 504 / 936 | 0.07 / 0.17 |
| workshop base | 440 / 516 | 244 / 254 | 0.15 / 0.16 |
| Quonset workshop | 421 / 732 | 156 / 192 | 0.09 / 0.12 |
| granary base | 656 / 1110 | 574 / 1018 | 0.12 / 0.20 |
| maltings | 541 / 819 | 350 / 498 | 0.13 / 0.16 |
| quay base | 716 / 688 | 392 / 311 | 0.15 / 0.13 |
| working quay | 750 / 1048 | 342 / 362 | 0.14 / 0.35 |

These match the doc's near numbers (Quonset 421 / 732 and tank farm 616 / 1148 exactly). The heaviest relative growth is the **bonded warehouse: 2.8x the base warehouse in near triangles and 1.6x in far**. Build time per lot is 0.07–0.44 ms for every design, so it is noise next to the chunk.

### Industrial-heavy chunk, before (`975d557`) and after (`35d1d7f`)
A synthetic 16x16 coastal chunk cut from the showcase: 66 lots, all industrial (15 factory, 14 warehouse, 7 workshop, 10 granary, 20 quay), every lot built, powered and at the same era. Built with `buildBuildingsChunk` and LOD batches. ms is the median of 12 builds.

| Era | Near tris before → after | Far tris before → after | Chunk build ms before → after |
|---|---|---|---|
| 2 | 36,672 → 45,348 (+23.7%) | 24,658 → 27,388 (+11.1%) | 5.2 → 7.4 |
| 3 | 44,241 → 47,616 (+7.6%) | 28,194 → 26,774 (-5.0%) | 6.8 → 7.2 |
| 4 | 47,634 → 45,600 (-4.3%) | 30,956 → 28,273 (-8.7%) | 7.6 → 7.0 |
| 5 | 41,918 → 43,333 (+3.4%) | 22,568 → 24,076 (+6.7%) | 6.1 → 6.3 |

Era 2 is the worst case because every warehouse in a port district has a 50% chance of becoming a bonded warehouse (394 → 1,101 near). Era 4 gets cheaper because the distribution centre and corrugated shed replace the heavier base warehouse and the daylight factory replaces the 930-triangle foundry. Build time is within about ±1 ms of 6–7 ms, which is the noise of a single-process run. The PR is not a build-time concern.

### Whole showcase map (building chunks, 128x128 city, LOD batches)
- Industrial lots: 36 (2 factory, 6 warehouse, 26 quay, 2 workshop and 2 granary, all era 1 or 4).
- Near-view triangles: 202,524 → 202,667 (**+143, +0.07%**). Far view: 92,258 → 92,592 (**+334, +0.36%**).
- Build time (5 runs, min / median): 42 / 59 ms before, 42 / 48 ms after.
- **1 of 256 chunks changes** (`8,7`, a tank farm). 25 of the 26 quays are `mixed` district, so they stay promenades. Mill, bonded warehouse, maltings, Quonset and working quay are unreachable in the default city (its factories are era 4, its workshops and granaries era 1).

### Test and bundle
- `industrialVariety.test.ts`: 12.8 s as written (single worker, idle machine); 0.29 s with counted loops and identical checks (finding 5).
- Whole bundle `index-*.js`: 2,505.12 kB → 2,529.73 kB (gzip 758.30 → 767.62 kB) from `975d557` to `35d1d7f`. That includes PRs #19 and #20; the PR's own module is the 18.7 kB (8.0 kB gzip) noted above.

## Resolution
- **#1 fixed.** `industrialVariety.test.ts` now builds LOD-enabled batches and checks the near and far views separately. Powered lots must keep an e >= 0.9 light in both views, and unlit, derelict and damaged lots must be zero emissive in every LOD batch. A new sweep covers all 4 rotations on 1x1, 1x2, 2x1 and 2x2 lots. The quay and dark cases also include 1x2 lots.
- **#5 fixed (test cost).** Counted loops with one expect per test, and the messages name design, rotation, size and vertex. The file now runs in about 0.5 s and was removed from `HEAVY_TESTS`, so it runs in the fast project. The config guard still passes.
- **#7 partly fixed.** The duplicate `mix2` is gone (`mix` is imported); no geometry change. The second type set and the lazy district lookup live in `registry.ts`, which was out of scope, so they are skipped.
