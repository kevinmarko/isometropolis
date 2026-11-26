# Post-merge review: PR #7 (AD5 rounds 2–3: more homes, shops, offices, civic buildings and landmarks)

Merge commit `ec4468e` (diff `ec4468e^1..ec4468e`, +1097/-11, 9 files). Reviewed against current `main` (`becd4df`). Line numbers below are on current `main`.

## Scope note
The PR title says "rounds 2–4 … villas, markets", but the merge contains **rounds 2–3 only** (the merge commit message says 2–3). Round 4 (`d4e498e`: villas, diner, strip mall, market hall, three more offices, Queen Anne / gambrel / A-frame homes) was pushed to the branch *after* the merge and landed separately as PR #15 (`becd4df`). This review covers the `ec4468e` diff. It adds no sim, UI or `index.html` code.

## Verdict
The change is sound and safe to keep. I found no blocking or should-fix issues. The nine findings below are all nice-to-have, and the most useful ones are about test coverage and visual consistency.

- **Determinism:** every pick goes through `lot.r(salt)` (`hash01(tx, ty, salt)`) or a tile-derived `hash01`. There is no `Math.random` anywhere in `src/render3d/buildings/`. I checked the hash for correlation between the adjacent salts the router uses (401/402/403 and others) over the whole 256² map, and it is clean (chi² about 100 at df 99).
- **Geometry:** I ran a coplanar, bounds, degenerate and dark-lot sweep on **near and far LOD views**, which the PR's own test does not do. It covered 1150 lots across all rotations and 1×1, 2×1 and 1×2 footprints and found 0 problems.
- **Winding:** I traced every hand-wound face by hand (shed roof, bandshell terraces and shell, football stands, bus-garage sawtooth, Streamline drum facets). All face outward.
- **Cost:** the PR is cost-neutral to slightly cheaper. Triangles go down, chunk build time is unchanged within noise, and the bundle grows by about 1%.
- **Wiring:** no new buildables or landmarks, so nothing to wire. The router only chooses between designs for seven existing civic types and the everyday types. All seven civic types already have smart-toolbar entries (`civ_culture`, `civ_transit`, `civ_metro`, `civ_stadium`, `civ_opera`, `civ_biodome`, `civ_manor`). Era gating for the civic variants uses the tile's own `structureEra`, so it cannot flip when the civ advances. PR #8 (smart toolbar) does not overlap.

## Findings (most severe first)

### 1. Variant picks go stale in neighbouring chunks after an edit
- **Severity:** nice-to-have. **Category:** bug. **Confidence:** confirmed (code trace); the effect is not reproduced in the renderer.
- **Where:** `renderer3d.ts:450` (dirty halo) against `kit.ts` `coreFactor` (R=7), `districtStyle.ts` `portScore` (R=5), and the new gates in `registry.ts:76–86, 103–110, 123`.
- **What goes wrong:** the new routing leans on `coreFactor(lot) < 0.4`, `d !== 'financial'` and `d !== 'oldtown'`, which read tiles up to 7 tiles away. A map edit only re-enqueues chunks within a **1-tile** halo (`r = isCoastal ? SHORE_HALO : 1`). Place a tower in chunk A, and a lot 5 tiles away in chunk B keeps its old variant (say a mid-rise office where the core now says glass tower) until chunk B is rebuilt for some other reason. A fresh load or full-scan rebuild would pick differently from the same map reached by editing. This was already true of the round-1 and districts routing, and this PR adds more branches that depend on it.
- **Fix:** when a dirty tile's structure counts toward `COUNTS_AS_BUILT` or `PORT_W`, use a halo of 7 tiles, so at most 3 extra chunks rebuild, and only near chunk borders. Alternatively, document it as accepted.

### 2. Office variants have no era gate, unlike the civic variants in the same PR
- **Severity:** nice-to-have. **Category:** bug (lore and visual consistency). **Confidence:** confirmed (code reading).
- **Where:** `registry.ts:76–86` (and `archetypes.ts:1135` for `buildFinOffice`).
- **What goes wrong:**
  - `office_tower` is available from era 3 (`minEra: 3`, Medieval Kingdom, style resolves to 'classical').
  - Streamline Moderne (1930s) and the contemporary terracotta-fin office can therefore appear in an era-3 city.
  - The same PR gates football ground, glass metro pavilion, bus garage and bandshell at `era >= 4`.
  - `buildFinOffice` also replaces 8.4% of financial-core offices (`roll < 0.7`, `0.3 <= v2 < 0.42`). Its floor count is capped at 9, among 7–22-storey towers.
  - The construction site for an `office_tower` is `FLOOR_H * (8 + 3 * level)`, 1.15–1.8 high. A finished 9-storey fin office is about 1.0, so the site visibly shrinks on completion.
- **Fix:** gate `buildStreamlineOffice` and `buildFinOffice` on `lot.era >= 4`, or at least `>= 3` for Streamline. Let the core fin office scale its floors with `coreFactor`, as `buildGlassOffice` does.

### 3. The bandshell shell is emissive at exactly 0.9, the shader's threshold
- **Severity:** nice-to-have. **Category:** bug. **Confidence:** plausible (depends on GPU varying rounding).
- **Where:** `civicVariants.ts:472, 475`, against `materials3d.ts:187` (`if (vEmis < 0.9 && uNight > 0.0)`).
- **What goes wrong:** `e >= 0.9` means "always on, skips the window schedule". The inner shell uses exactly 0.9. Interpolating a constant varying can come out one ulp below 0.9 on some GPUs. Those fragments then take the schedule branch and drop out at night (`off` is scaled by 0.35 for `vEmis > 0.78`), which shows as pixel speckle inside the shell. The unit test passes because it compares `>= 0.9` on the CPU value. `civicExpansion.ts:396` has the same exact-0.9 pattern from another PR.
- **Fix:** use 0.92 (or 0.95 like the other signs) and keep the test's `>= 0.9` assertion.

### 4. In the biome domes, the pond sits on the cross path
- **Severity:** nice-to-have. **Category:** bug (cosmetic). **Confidence:** confirmed (arithmetic on the coordinates).
- **Where:** `civicVariants.ts:249` (gravel path) and `:261` (pond).
- **What goes wrong:** the horizontal path is u ∈ [-0.9, 0.9], v ∈ [0.36, 0.42] at y = 0.0095. The pond is u ∈ [0.45, 0.78], v ∈ [0.28, 0.44], with its top at 0.013. In the overlap (u 0.45–0.78, v 0.36–0.42) the path is below the water top, so the path is cut by about 0.33 tile of water.
- **Fix:** move the pond off the path (for example v 0.12–0.3 at u ≥ 0.7, clear of biome 2) or end the path at the pond.

### 5. The new test never enables LOD, so every `detail()` and `farOnly()` path is untested
- **Severity:** nice-to-have. **Category:** improvement. **Confidence:** confirmed.
- **Where:** `buildingVariety.test.ts:67` (`new GeoBatch()` with no `.enableLod()`).
- **What goes wrong:** with no LOD, `detail()` flattens into the core batch and `farOnly()` is skipped. Near and far views are never probed. The fin office's far quads, cafe tables, football chalk lines and biome ribs are only covered as one merged near mesh.
- **Result today:** clean. I ran the same coplanar probe on `core + lodNear` and `core + lodFar` for 1150 lots. The sweep included 4 everyday archetypes at 1×1, 2×1 and 1×2 over 7 street layouts, 7 civic variants, and houses and townhouses across style and era. There were 0 coplanar hits, 0 out-of-lot (> 0.02), 0 below-ground, 0 non-finite or degenerate, and 56 of 56 dark/abandoned/damaged/unlit combinations had zero emissive in every sub-batch.
- **Fix:** build the test batches with `.enableLod()` and run `coplanarHits` on both `[s, s.lodNear, e, e.lodNear, …]` and the far equivalent.

### 6. Missing tests for routing and for bounds on the everyday builders
- **Severity:** nice-to-have. **Category:** improvement. **Confidence:** confirmed.
- **What goes wrong:** the test calls the builders directly and never goes through `BUILDING_BUILDERS`, so a gate typo (era, density, district, thresholds) would pass. The in-lot bounds assertion exists only for the civic variants.
- **Result today:** with an instrumented copy of the registry, all 11 new routes are reachable (shop row, cafe, streamline, fin office, 7 civic variants). The everyday builders also pass bounds on all rotations and on 2×1 and 1×2 footprints.
- **Fix:** add a small routing test over synthetic lots that asserts each variant fires at its documented gate and never outside it. Extend the bounds loop to the everyday builders.

### 7. The Streamline Moderne corner emits mostly hidden geometry
- **Severity:** nice-to-have. **Category:** efficiency. **Confidence:** confirmed by arithmetic, not profiled.
- **Where:** `archetypes.ts:1076` (full 16-gon drum) and `:1109` (three full 16-gon speed-stripe rings).
- **What goes wrong:** only the street quarter (4 of 16 facets) is visible. The other 12 facets, plus the ring caps, sit inside the slabs. That is roughly 150 of the lot's 192 cylinder triangles. It is about 15% of the lot's near triangles (1036) and 28% of its far triangles (528), and all of it is core geometry.
- **Fix:** emit only the 4–5 facets of the street quarter (the code already loops facets for the ribbons), and one quarter-ring per stripe.

### 8. The fin office's far quads are sub-pixel
- **Severity:** nice-to-have. **Category:** efficiency. **Confidence:** plausible (arithmetic; not seen on screen).
- **Where:** `archetypes.ts:1175` (`farOnly(... c - 0.004, c + 0.004 ...)`).
- **What goes wrong:** each far fin is 0.008 world units wide. At `BLDG_LOD_ZOOM` 0.65 a unit is about 22 px, so a fin is about 0.2 px wide and the pitch is about 1.3 px; at zoom 0.3 it is about 0.08 px. The "striped read survives" claim in the docs cannot hold. Without MSAA these quads hit pixel centres only occasionally, so expect shimmer when panning. They also cost about 112 far triangles per lot (25% of its 442).
- **Fix:** draw one band per face in the average of the fin and glass colours, or use fewer, wider (at least 1 px) stripes.

### 9. Dead code and a shadowed name in `civicVariants.ts`
- **Severity:** nice-to-have. **Category:** improvement. **Confidence:** confirmed.
- **Where:** `:182` (`void aTop`), `:197` (`void domeTop`), `:485` (`void hash01`), and `:445`.
- **What:** return values are voided instead of dropped, and `hash01` is imported only to be voided. In `buildBandshell` the loop-local `const P = (rr, a, yy) => …` shadows the palette import `P`, which is used elsewhere in the same function.
- **Fix:** drop the `void` lines and the unused import, and rename the helper to `ringPt`.

## Measurements
Machine: 10 cores with load average 6–17 from other agents, so timings carry about ±10–15% noise. Triangle counts are exact. "Parent" is `392ac23` (`ec4468e^1`), "merge" is `ec4468e`. Both trees were extracted with `git archive` into the scratch dir (`rev-pr7/parent` and `rev-pr7/merge`), nothing was checked out, and the repo was not modified.

**A. Real showcase city, buildings pass only**
(`buildBuildingsChunk`, renderer LOD batches, best of 15, runs alternated, 3 runs each, JIT warmed)

| | parent | merge |
|---|---|---|
| Downtown chunk (7,7), time | 26.0 ms | 26.4 ms |
| All chunks, total time | 49.1 ms | 49.6 ms |
| Downtown chunk (7,7), near triangles | 108,576 | 107,498 (−1.0%) |
| Downtown chunk (7,7), far triangles | 46,859 | 45,151 (−3.6%) |
| Whole city, near triangles | 230,003 | 228,405 (−0.7%) |
| Whole city, far triangles | 111,196 | 108,874 (−2.1%) |

The showcase barely exercises the new variants. Among registry-routed lots it picks the metro pavilion ×5, Tudor manor ×1 and bus garage ×1. The shop row, cafe and offices need density ≤ 2 and the era gates, and the stadium, opera and dome are absent. The changes come mostly from re-rolled house types and townhouse palettes.

**B. Synthetic dense chunk**
(16×16 tiles, 144 lots: office, emporium, tavern, apartment, townhouse and house, through the real registry, shared LOD batches, best of 30)

| Scenario | parent near / far | merge near / far | Build time, parent → merge |
|---|---|---|---|
| Dense core (neighbours built, density 3) | 148,488 / 65,178 | 148,118 / 64,987 | 35.4 → 35.3 ms |
| Fringe, era 4, density 2 | 121,119 / 55,538 | 119,245 / 55,075 | 30.5 → 26.4 ms |
| Fringe, era 3, density 1 | 116,736 / 54,066 | 114,687 / 53,909 | 28.9 → 24.5 ms |
| Fringe, era 5, density 2 | 113,332 / 50,220 | 111,516 / 50,088 | 28.1 → 24.2 ms |

In the "fringe" scenarios, near/far triangles are −1.5%/−0.8%, −1.8%/−0.3% and −1.6%/−0.3%. Timings are flat within noise (the merge looks faster, but run to run it varied ±15%).

**C. Per-builder micro-benchmark**
(300 lots each, 1×1, mid-block or corner, level and density 2, renderer LOD batches; ms per lot after warm-up)

| Builder | ms/lot | near tris | far tris |
|---|---|---|---|
| shopRow (new) | 0.06 | 424 | 322 |
| cornerCafe (new) | 0.08 | 602 | 292 |
| streamlineOffice (new) | 0.17 | 1036 | 528 |
| finOffice (new) | 0.29 | 1449 | 442 |
| *old:* midRiseOffice / mixedUse / glassOffice | 0.18 / 0.13 / 0.18 | 1112 / 689 / 957 | 384 / 270 / 222 |
| base emporium / tavern / office_tower | 0.17 / 0.11 / 0.19 | 1063 / 745 / 1112 | 455 / 380 / 457 |
| football ground (stadium base) | 0.09 (0.25) | 856 (2200) | 414 (1999) |
| Beaux-Arts opera (base) | 0.16 (0.20) | 1122 (1770) | 686 (1494) |
| biome domes (base) | 0.11 (0.33) | 848 (2186) | 492 (1970) |
| Tudor manor (base) | 0.09 (0.11) | 741 (1011) | 393 (753) |
| metro pavilion (base) | 0.03 (0.05) | 250 (452) | 76 (422) |
| bus garage (base) | 0.02 (0.06) | 192 (500) | 146 (414) |
| bandshell (base) | 0.07 (0.06) | 571 (529) | 480 (509) |
| house brick era 4, mixed old+new types | 0.062 (parent 0.064) | 493 (476) | 349 (343) |

Every civic variant is lighter than the design it alternates with, except the bandshell, which is on par. The only everyday builder heavier than its neighbours is the fin office, at about +30% near and +50% time against a base office tower. Routing it to 30% of low-rise office lots gives about +4% near and +7% far per such lot, which is invisible at chunk level.

**D. Bundle size** (`npm run build` in each extracted tree; `tsc --noEmit` passes on both):

| | raw | gzip |
|---|---|---|
| parent | 2,425.82 kB | 732.93 kB |
| merge | 2,449.50 kB | 740.96 kB |
| delta | +23.7 kB (+1.0%) | +8.0 kB |

There is no module-level work beyond a few small palette `.map(rgb)` constants, so startup is unaffected.

**E. Test cost.**
- `buildingVariety.test.ts` is moved into `HEAVY_TESTS` by this PR.
- Its own five tests took about 12 s here. With round 4 on current `main`, the whole file takes 46 s under load (run once, `--maxWorkers=1`, all 7 tests pass).
- At merge time CI ran only `test:fast`, so these checks did not run in CI until PR #14 added the full-suite job.
- A 1–2 s fast subset (one seed per builder) would give the fast job some coverage.

## Method
Read the full diff and the surrounding kit and registry code. Hand-checked the winding and offsets of every hand-wound primitive. Ran four things on scratch extractions: the LOD sweep, a registry reachability count, a dark-state emissive check including LOD sub-batches, and a ray-cast check that the café's lit lettering stays visible behind its awning (it does, 100% on the front face). Ran `buildingVariety.test.ts` once on `main` as a single targeted file. Never ran the full suite and edited nothing under `src/`.
