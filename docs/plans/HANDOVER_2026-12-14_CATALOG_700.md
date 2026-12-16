# Handover - 700 new building looks and six new district styles

**Date:** 2026-12-14
**State:** on branch `feat/catalog-700-designs`, draft PR #154. Not merged. Nothing else in flight. `~/Isometropolis` was not touched.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this wave. The rules and counts for the catalog itself are in `docs/features/catalog-700-designs.md`.

## 1. What shipped

### PR #154 - 700 new looks, six new district themes
- Six new district styles you can paint in City Hall: Hong Kong Kowloon, Chicago Prairie, Gulf Arabesque, Latin Colonial, Dutch Canal, Ottoman Bosphorus (`DistrictArchTheme` ids `hong_kong_kowloon`, `chicago_prairie`, `gulf_arabesque`, `latin_colonial`, `dutch_canal`, `ottoman_bosphorus`; builders in `src/render3d/buildings/world/{hongKong,chicago,gulf,latinColonial,dutch,ottoman}Buildings.ts`). 35 designs each, 210 in total.
- 490 more looks for buildings that already exist, 35 per file in 14 files: `catalog/{resHouses,resTownhouses,resVillas,resApartments,comShopsFood,comRetailBanks,comOffices,indHeavy,indLogistics,civicServices,civicCultureTransit}.ts` and `realWorld/{globalHomes,globalCommerce,globalCivic}.ts`. They feed `RESIDENTIAL_EXPANSION_VARIANTS`, `COMMERCIAL_INDUSTRIAL_VARIANTS`, `CIVIC_STYLE_VARIANTS` and `REAL_WORLD_DESIGNS`.
- These are new looks on existing structure types, not new toolbar types. The sim is untouched apart from `districts.ts` (+24 lines) and `types.ts` (+8): same costs, jobs, growth.
- Neighbouring lots no longer pick the same look. Picks use `stratifiedIndex` / `stratifiedPick` (`spatialVariety.ts`), and the thinning gate for the real-world and district looks is `thin()` in `registry.ts`.
- Two things the catalog must not override (found by existing tests): a freight depot with a rail siding or elevated spur always keeps its base look (`depotKeepsBaseDesign` in `registry.ts`), and hospitals with a catalog look get no windsock or helipad beacon (`resolveHospitalRoofAnchor` in `dynamic/landmarksAnim.ts`).

### Tests added or changed
- New: `catalog700.test.ts` (61 tests, strict z-fight check on all 700), `antiClustering700.test.ts` (5), and a hospital case in `landmarksAnim.test.ts`.
- Counts bumped: `render3d_e2e_matrix.test.ts` (18 themes), `nycSubwayBridgesStyles.test.ts` (17 themes, 578 builders; now one build test per theme), `tourismBuildings3d.test.ts` (grand hotel lot lattice), `buildingVariety.test.ts` (pergola probe scans seeds).
- Moved into `HEAVY_TESTS`: `realWorldBuildings`, `catalog700`, `nycSubwayBridgesStyles`, `commercialIndustrialAndVariety`, `waterAndCivicVariety`.

## 2. Gotchas learned (save yourself the hunt)
- Never put a small-modulus lattice in front of another lattice. Two lattices multiply: lots that pass the first gate all land on the same cells of the second, and one look dominated. The drifting-checkerboard `thin(lot, rng, v2, share, salt)` replaced it (salts 801-899).
- Strict z-fight bar: `COPLANAR_STRICT = 2e-5` in `helpers/coplanarProbe.ts`; the plane distance is under 1e-3, so even a 0.0005 offset counts. An offset of 0.004 collides with `windowedBlock` window rows; use 0.0075 or more.
- `kit.ts gradeCol` re-tints pale flat roofs to terracotta. Builders work around it with a `deck()` helper or saturated colours.
- `tools/catalog700/check.sh` reads a stale `tsc.txt` snapshot unless it is refreshed; trust `npx tsc --noEmit`.
- `sc3kZoningAndVariety.test.ts` has its own local copy of the coplanar probe. Debugging it needs a temporary `console.log` plus `--silent=false`.
- Picks must be pure functions of tile, seed, era and lot size so the renderer and the Living Inspector (`describeRciExpansionBuilding`, `describeCivicWaterfrontBuilding`, `describeLotDesign`) agree. Any new gate added to `pickVariant` must be mirrored in the `describe*` function.
- `nycSubwayBridgesStyles` cost is about 2 s per skyscraper (old and new alike), so one test for all 274 can't fit in any sane timeout. Keep it split per theme.
- Small groups of lots: a menu with few designs at an early era keeps the base building on about 63 percent of lots. That is the menu size, not the picker.

## 3. Verification
- `npx tsc --noEmit` clean; `npm run build` passes (re-run after the second pass, 18.9 s).
- First pass, last full local run: 307 files, 4598 tests, 4595 passed. The 3 failures were the `nycSubwayBridgesStyles` timeout (fixed by the per-theme split, 24 tests pass in 11 min 19 s) and two `r2RoadLatency` timing assertions (unrelated, wall-clock flake; GitHub Actions fails only on it, 105 ms vs 100 ms; Actions is not a merge gate).
- Sim and economy tests (8 files, 70 tests) pass: the catalog is render-only.
- Anti-clustering, rows with 6 or more designs and over 5 percent touching repeats: 1x1 13 to 7, 2x2 46 to 8, 3x3 24 to 12.

### Second pass (six agents, 2026-12-14 afternoon)
- Night sheets of all 17 catalog files were reviewed and fixed (windows in the wrong emissive band, blown cream roofs, dark facades, lit entrances for fire, police and hospital lots). Day sheets of all 20 files were reviewed earlier.
- Pools in `catalog/resVillas.ts` now use `POOL_E = 2.6` (steady accent band); big glass walls came down to 0.42-0.5 so no residential window is above 0.88.
- Lighthouse beams (`dynamic/lighthouseBeams.ts`): 1.5 tiles long, radius 0.11, opacity 0.3, fade baked into vertex colour (dark at the lantern, peak about 0.5 tile out, black at the tip); still one instanced mesh; secondary tiles of a multi-tile lot no longer spawn beams. Test: `lighthouseBeamSoft.test.ts`. The beam origin still comes from `lighthouseBeacon` in `civicExpansion.ts`, which uses the standard tower height, not the Smeaton lantern.
- Shoreline art: `smeaton_oak_lighthouse` had a full-lot opaque blue slab (now an inset shingle pad); `tools/designSheet/page.ts` fades bare test terrain past the lot. The `bayfront_clock_ferry` pier and boat sit on the land side when the water is on the +v side; lot orientation was left alone.
- Real-world homes (`realWorld/globalHomes.ts`): all 35 doc comments now say Reference / Verified / Not verified. 18 had geometry fixes against sources (Wikipedia, ArchDaily, UNESCO, Historic England and similar). Conflicts left as is: Unite d'Habitation storeys (12 vs 18 in two sources); Painted Ladies turrets unsourced. Table: `rw5/accuracy.md` in the session scratchpad, summarised in each design's doc comment. `globalCommerce` and `globalCivic` were not re-verified; the world themes and `catalog/*` looks are still stylised from memory.
- In-game playtest (headless Chromium via `window.__isoDebug`, showcase city): 0 console errors over about 10 sessions; the six themes painted onto a district render distinct skylines day and night; mid zoom 601k-632k triangles, 113 draw calls (base 622k, 113); no hospital with a catalog look draws a floating windsock or ring (resolver scanned over all 256 design seeds: no anchor for 178 catalog or 35 real-world looks; base looks keep theirs). The pole seen on sheets is the sheet tool forcing designs onto lots.
- Found and fixed in play: the Collegiate Brick Infirmary (`civicStyleCatalog.ts`) went nearly dark at night; it now has a lit casualty door and four lit ward windows.
- After the second pass `nycSubwayBridgesStyles` passes again (24 tests) and `npm run test:fast` ran 234 files, 2231 tests: 2230 passed, 1 failed (`r2RoadLatency`, the same unrelated timing flake). The heavy catalog files were run individually as listed next.
- Tests re-run after the second pass: `catalog700`, `realWorldBuildings`, `antiClustering700`, `lighthouseBeamSoft`, `aiHighwaysLandmarks`, `landmarksAnim`, `rciExpansionVariety`, `waterAndCivicVariety`, `commercialIndustrialAndVariety` (982 tests pass, 2 min 55 s); `civicWaterfront`, `decayAndFireFx`, `constructionRender` (19 pass).
- **Not checked:** (beams on a real GPU were checked in the third pass) the Smeaton lantern height; `globalCommerce`/`globalCivic` accuracy; dark roofs in the Dutch, Ottoman and Latin themes stay near-black under the blue night ambient (lifted only slightly); big single glass faces are on or off per face in the shader (the glass lantern tower top and the heritage glass cube stay dark, the Vancouver tower blooms mid-floor, from shared window-row lighting in `kit.ts`); the Hancock tower is black by design.

### Third pass (2026-12-15): real GPU, a player-built city, round towers
- Real GPU: a scratch build of this branch ran on the Mac in the built-in browser (WebGL renderer `ANGLE (Apple, ANGLE Metal Renderer: Apple M4)`, bloom on at strength 0.55, threshold 0.84). A fresh River Delta world was built with the player's own tools (road grid, nine zoned blocks, coal and water-well tiles) and stepped about 594 macro ticks: 8771 pop, 255 buildings. Day at zoom 1.2: 630k to 770k triangles, 113 to 136 draw calls, about 21 ms per frame. No console errors.
- Anti-clustering in that city (via `describeLotDesign`): 354 lots, 193 with catalog or real-world looks, 50 same-type touching pairs and 0 repeats. 65 apartments used 36 distinct looks, 21 townhouse lots 16, 14 villa lots 10, 8 grocers 7.
- Lighthouse beams on the GPU: two soft, faint cones from the lantern, not blown out by bloom. Seen from a high angle the beam is easy to miss; it swings out of frame at close zoom. Time-boxed finding: while debugging, no cones drew at all. Cause was a stale beam list, not a bug: the list (`LighthouseBeams.rescan`) refreshes when `renderDirtyVersion` changes, which moves on every sim macro tick in a running game, but the test froze time and flipped `powered` by hand. `beams.invalidate()` fixed it. A lighthouse needs real power (`powered`), a road link and a sea side, or it shows a lantern and no beam.
- Round towers (`worldStyles.ts`): `WorldStyleBuilderEntry.silhouette?: 'round'` tags Hopewell, Highcliff and IFC Two (Hong Kong) and the Aldar disc, Doha cylinder, Al Bahar drums, Almas and Rose Tower (Gulf). `pickGenericTheme` lets the family stand only on `silhouetteSlotCell` lots (one lot in five on a quincunx, never touching, same pattern for every structure type of the theme) and rotates the other lots through the rest of the pool. The round design on a slot comes from `silhouetteIndex`, a lattice over the slot's own cell with a computed shear, because a plain lattice over the lot position gave every round tower in a row the same design (found by the "whole catalog" test, which scans one row). Only used while the other designs still make a pool of 4 or more. Test: `towerSilhouetteSpacing.test.ts` (17): no touching round towers in any pool or across pools, no repeats next to itself, every round design still used; it fails against the earlier per-type version. Checked in game by painting district 122 of the showcase city Gulf and Hong Kong: round towers are spread out and the skylines read varied.
- Tests after this pass: `nycSubwayBridgesStyles` "dispatches its whole catalog" passes; `catalog700`, `antiClustering700`, `realWorldBuildings`, `realWorldRouting`, `render3d_e2e_matrix`, `render3d_tier5_adversarial`, `towerSilhouetteSpacing` (7 files, 1194 tests) pass; tsc and `npm run build` clean. The 23 per-theme build tests of `nycSubwayBridgesStyles` passed once on the first commit of this pass; builders did not change afterwards, so they were not re-run.
- **Not checked:** the tagging is only done for Hong Kong and Gulf; the other four new themes were not looked at for similar families. Slot spacing is in lot units, so lots of different sizes next to each other (a 1x1 beside a 3x3) can still put two round towers closer than 2 lots. Night skyline of the player-built city was only seen at dusk and at 23:17 (sparse lit windows, the game's own schedule); it was not compared with the original buildings in the same city.

## 4. Open follow-ups (none started)
1. Done in the third pass (real GPU, player-built city); see above. Still open from it: look at the night skyline of a player-built city next to the original buildings, and give the other four new themes the same family check.
2. Provenance of the world-theme and `catalog/*` looks (still from memory) and of `globalCommerce` / `globalCivic`.
3. Done in the third pass (round towers); the `silhouette` tag can be reused for another family if one shows up.
4. Industrial lots get no ground lamp pools (set in `renderer3d.ts`), so night industrial reads dark between buildings.
5. Saved cities will see some lots change look after loading, because the pick pool grew. The sim state is unchanged.
6. `r2RoadLatency` is flaky on a loaded machine; raise its limit or make it relative.
7. New themes have no era field; every theme can appear in every era.

## 5. How to run it
- Look at designs: `PLAYWRIGHT_PATH=/opt/npm-tools/node_modules/playwright node tools/designSheet.mjs --files catalog/resHouses --size 2x2 [--night] --out <dir>`; batches in `tools/catalog700/sheets.sh` and `sheetsRealWorld.sh`.
- Check one builder file: `tools/catalog700/check.sh <group> <file>`.
- Land it: `land-change` locally. In the cloud keep the PR as a draft.
