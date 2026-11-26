# PR #24 post-merge review: AD5 round 6 (farms, utilities, power plants)

Diff reviewed: `git diff d547d90^1 d547d90` (merge commit d547d90 against its first parent; the suggested `73f6a3f^ d547d90` range pulled in unrelated PRs). Read-only review; nothing under src/ was touched.

## Verdict

Clean render work with no blocking issues. Variant picks are deterministic. Seasonal orchards add no extra chunk rebuilds. The existing tests (`ruralUtilityVariety`, `powerVariety`) pass, and I widened them to 16 seeds per design and 8 for the rotation sweep with no failures (finite coordinates, no degenerate or coplanar triangles, inside the lot, dark when unlit). The one real concern is triangle cost on the most common building. The file header promises farms stay "close to the base farm", but four of the five new farm designs are about 2 to 3 times it at near LOD, so an era 4-5 farm mix averages roughly +87% near triangles. Everything else is minor.

## Findings (most severe first)

### 1. Farm variants cost about 2 to 3 times the base farm at near LOD
- Severity: should-fix (low)
- Category: efficiency
- Location: `src/render3d/buildings/ruralVariants.ts:15-17` (the header claim) and `registry.ts` `case 'farm'`. The test budget `ruralUtilityVariety.test.ts:348` allows 1300 near / 800 far, about 3 times the base, so it cannot catch this.
- Measured (1x1, near / far, 8 seeds, `rev-pr24/tris.ts`):

| Design | Near | Far |
|---|---|---|
| base farm (era 1-5) | 397-426 | 290-375 |
| longhouse | 565 | 320 |
| dairy | 892 | 300 |
| grain | 882 | 534 |
| orchard (Summer) | 1138 | 614 |
| orchard (Winter) | 838 | 514 |
| vineyard | 896 | 422 |

  For 2x2 lots: grain 1248 / 748, orchard 983 / 536, base 529-536 / 393-492.
- Weighted by the registry odds, an era 5 farm now averages about 740 near tris against 397 (+87%). Far LOD is about +18% (422 against 359). Orchard also builds in 158 us against 62 us for the base farm (2.5x; `rev-pr24/tris.ts`, build time only, a few ms per map, no load issue).
- Why it matters: farms are the most common non-road structure on a rural map, so near-LOD triangle count scales with them. It costs GPU time only when zoomed in.
- Confidence: confirmed (measured).
- Fix: reduce orchard tree count or segments, or put the tree rows (`ellipsoid(..., 5, 3)`, about 20 crowns) through `detail()` and use one large far crown row. Raise the budget test to something near 1.5x base so regressions show.

### 2. `lotDistrict` now runs for farm, power plant and aqueduct lots, and its result is unused
- Severity: nice-to-have
- Category: efficiency
- Location: `src/render3d/buildings/registry.ts:225-232` (`withDistrict` now wraps four more types) and `districtVariant`'s `case 'farm' / 'power_plant' / 'aqueduct'`, none of which read `d`. Only `substation` uses `d` (financial).
- What goes wrong: `lot.district = lotDistrict(lot)` does about 120-300 tile reads plus a `Set` allocation (`portScore`). It cost 7.3 us per call on an empty test map, against 62-158 us for the farm geometry, so it is 5-12% of a farm lot's build time. Before the PR, farms returned `base` directly.
- Confidence: confirmed (code and measurement).
- Fix: in `withDistrict`, compute the district lazily, only for types that use it. For example make `d` a getter on first read, or skip `lotDistrict` for `farm`, `power_plant` and `aqueduct`.

### 3. Far-view orchard crowns and lamps float slightly above the ground
- Severity: nice-to-have
- Category: bug (cosmetic)
- Location: `ruralVariants.ts` around lines 498-510 (orchard crowns) and `yardLamp` (line 80), plus far-view lamps in `powerVariants.ts`.
- What goes wrong:
  - Orchard crowns are ellipsoids centred at `Y0 + 0.062k` with half-height `0.032k`, so their bottom is about 0.03-0.04 tile above the grass. The trunks that bridge the gap are `detail()` only, so in the far view the crowns hover with no trunk. In winter the bare cylinder starts at `Y0 + 0.03k`, with the same gap.
  - Lamp boxes sit on the top of a pole that is also near-only, so far-view lamps float by the pole height (0.075 for orchards). That is intentional so the light still shows at far zoom.
- My connected-component probe (`rev-pr24/float.ts`, far view) found 134 floating components over the orchard sweeps. All were 0.04-0.10 tile above ground and tiny. Other flagged components were intentional (steam plumes, chimney flue tips, catenary-like conductors in the transmission yard, far-only lamps).
- Confidence: confirmed (measured) that the geometry floats; visible impact is low at far zoom.
- Fix: lower the far-only crown by its gap, or add a thin trunk outside `detail()` (6 triangles per tree).

### 4. Triangle counts of large power plants
- Severity: nice-to-have
- Category: efficiency
- Location: `powerVariants.ts` (`buildSolarFarm`, `buildGasPeaker`, `buildGasworks`)
- What goes wrong: the solar farm scales with lot area (1x1: 496 near / 174 far; 2x2: 1652 / 364; 3x3: 3525 / 648; base plant 958-976 near). Gasworks 2x2 is 1698 near against 430 for the era 2 base plant, and peaker 2x2 is 1649 against 976. This is cheap in practice because power plants are rare, and the far counts stay under 1300 (the base era 3-4 plant is 1067-1254 far).
- Confidence: confirmed (measured).
- Fix: cap solar table rows the way `cropRows` caps its strips (`min(10, ...)`).

### 5. Substation and pumping-station variants read tiles beyond the chunk signature halo
- Severity: nice-to-have
- Category: bug (plausible, stale look only)
- Location: `registry.ts:198-204` (`d === 'financial'` uses `coreFactor` / `portScore`, radius about 5), `utilityVariants.ts:366` (`isLoneAqueduct` reads the 4 neighbours, which is covered by the 1-tile halo)
- What goes wrong: `computeChunkSignature` folds in a 1-tile halo, but district classification looks about 5 tiles out. A substation on a chunk edge can keep an old variant after a distant building changes. The same limitation already applied to other district variants, so this extends rather than introduces it. `isLoneAqueduct` is fine: `tileSig` includes `waterPipe`, and neighbours are within the halo.
- Confidence: plausible.
- Fix: none for this PR; widen the halo for district-sensitive types if it shows up as a visual bug.

## Checked and fine

- **Seasonal orchards and chunk rebuilds.** Orchard and vineyard read `lot.season`, but `syncChunks` (`renderer3d.ts:1524-1535`) already calls `invalidateAll()` on any season change, so the season dependence adds no new rebuild. Rebuild count per season change is unchanged: every chunk, once. Within a season, nothing in the new code reads time, `lit`-varying state beyond what the other builders already read, or a random source. Winter orchards are 838 near / 514 far against 1138 / 614 in summer.
- **Determinism.** Picks use `lot.r(402)`, which is `hash01(tx, ty, salt)` of the tile coordinate. There is no `Math.random`, `Date.now` or `performance.now` in the three new files. Variant choice depends only on `v2`, `lot.era`, the district for substations, and `isLoneAqueduct`; all derive from tile state. Rotation uses `frontRot`, same as other builders. The only visible instability is an era change swapping a design, which is expected.
- **Z-fighting.** The shipped test probes coplanar overlap on near and far views for 1x1, 1x2, 2x1 and 2x2 lots, street and corner, at four rotations. My wider sweep (up to 16 seeds per design, plus seasons and unlit, derelict and damaged states) found no failures. I did not test terrain with slopes under farms or plants; `buildPumpingStation` handles slopes with its footing, and `isLoneAqueduct` rejects tiles steeper than 0.1.
- **Leaks.** The new files only draw into the lot's four `GeoBatch`es; they create no geometries, materials or listeners.
- **Aqueduct dispatch.** Layer coverage for `aqueduct` is `building`, so the pumping station is actually reached from `buildBuildingsChunk`.
- **Bundle.** Source added: `ruralVariants.ts` 29 KB, `utilityVariants.ts` 25 KB, `powerVariants.ts` 43 KB. `npm run build` gives a single 2,783 kB JS bundle (852 kB gzip). I have no pre-PR build to diff against, so the increase is not measured; it is plausibly 25-35 kB minified.

## Measurements

- Triangle counts: `rev-pr24/tris.ts` (vite-node). It builds each design with LOD enabled on a street-front lot, 8 seeds, level 3, and sums core plus `lodNear` for near or core plus `lodFar` for far. The full per-design table, including eras, is in the output of that script; the key rows are in finding 1 and 4.
- `lotDistrict`: 7.3 us per call, 20,000 calls on a 14x14 map. Base farm build 62 us, orchard build 158 us (2,000 builds each, whole-lot build including batches).
- Tests run: `ruralUtilityVariety.test.ts` and `powerVariety.test.ts` (single worker, 11 tests, 2.3 s, all pass).

Scratch scripts are in `/private/tmp/claude-501/-Users-kevinlee--gemini-antigravity-scratch-isometropolis/f2043cba-57ae-4820-b8fa-aed616f4bb07/scratchpad/rev-pr24/` (`tris.ts`, `float.ts`, `wide.ts`).

## Resolution

- #1 fixed (branch worktree-agent-a64cc07443a6d6677). Near / far triangles, 1x1 era 5 (before to after): dairy 892 / 300 to 520 / 236, grain 879 / 544 to 555 / 430, orchard 1138 / 614 to 550 / 356, vineyard 896 / 422 to 428 / 252. 2x2: grain 1248 / 748 to 650 / 514, orchard 982 / 536 to 636 / 430. Done by merging per-row soil strips into one slab, fewer and cheaper trees (3x3 or 4x3 grid), fewer hoops, posts, barrels and cows, and coarser cylinders and domes. The budget test now caps farms at 620 / 460 (1x1) and 720 / 560 (2x2).
- #3 fixed for orchard crowns: trunks are now 4-triangle cones drawn in the core, so crowns do not float in the far view (test added). Far-view lamps are intentional and left alone.
- #2 fixed: `DISTRICT_FREE_TYPES` (farm, aqueduct, power_plant) in registry.ts skip `lotDistrict`; substation still computes it. Same picks and geometry (the base builders that read `lot.district` are quay, mixed-use, townhouse and house). A/B in one process, same 4,000 lots: 129 vs 137 us per farm lot (-5.4%). Guard test in ruralUtilityVariety.test.ts checks every district gives these types the same pick (a planted `d === 'port'` farm pick fails it).
- #4 fixed: solar rows cap at 12 (deeper lots spread them) and tables at 2 per block (wider lots get longer strings). 1x1 and 2x2 are byte-identical; 3x3 3,521 / 648 to 1,649 / 364 near / far, 4x4 likewise capped. New powerVariety test covers 3- and 4-wide merged lots (players can merge up to 4x4): clean, inside the lot, within 1.1x the 2x2 farm.
- #5 fixed, for every design that reads the neighbourhood (substations, but also banks, towers, apartments, houses, quays, docks and the round 7 trades; `readsNeighbourhood()` in registry.ts). A probe on the showcase map confirmed the bug: 3x3 edits 2-8 tiles outside a chunk changed its geometry with no signature change (for example a dock whose `marinaReach` saw new industry 5 tiles away). Rather than widen the 1-tile halo (8 tiles would rebuild a 2x2 block of chunks per house), `computeChunkSignature` now folds the *readings* those lots take from the halo: coreFactor and portScore bands, cobble streets, the rounded height terms, the quay and dock marina checks, and (round 7 follow-up) which street run past a strip mall is longer (buildings/neighbourhoodSig.ts). They are memoised per chunk on the hash of every structure within 8 tiles, so an unchanged check costs ~0.09 ms and a recompute ~1.1 ms on the busiest showcase chunk (94 such lots). A merged lot sticking out of its chunk now also folds the ring of tiles around its footprint (frontage, water and rail sides) beyond the 1-tile window. Dirty tiles enqueue chunks within 8 tiles for a signature check (was 1, or 9 on the coast); chunks still rebuild only when the signature changes. Probe result: 420 far edits, 3 geometry changes, 0 missed; 25 rebuilt without a visible change (the readings are a superset of what each design uses). Guard: `neighbourhoodSig.test.ts` (heavy tier, ~9 s) checks geometry change implies signature change for 300+ such edits, fails if none change geometry (so it cannot pass vacuously), and covers the merged-lot ring and memo reverts. Still not covered: a district's arch theme, which is not tile state.
