# Handover - 400 more building looks

**Date:** 2026-12-23
**State:** merged to `main` as PR #211 (merge commit `12c1dc0`). `~/Isometropolis` was not touched; it needs a pull.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this wave. Counts, files and
night-window rules are in `docs/features/catalog-700-designs.md` ("Second wave").

## 1. What shipped

### PR #211 - 400 more looks for existing buildings
- 40 designs in each of ten files, `catalog/*2.ts`. Ten builder agents, one file each; contact sheets reviewed and weak
  designs sent back (duplicate villas replaced, bare roofs fixed, dark facades relit).
- `catalog/mottleWindows.ts`: per-face night on/off roll for the new designs.
- Separate commit: six older fire stations (`fire_romanesque_house`, `fire_art_deco_hall`, `fire_midcentury_station`,
  `fire_alpine_brigade`, `fire_contemporary_glass`, `fire_dutch_gable`) had their apron hidden under the plaza deck
  (`civicStyleCatalog.ts` `fireStationYard`, `yApron` 0.010 to 0.013).
- Fourteen new looks had surfaces that could flicker (ribs, mullions, seams, planters); fixed before the PR.
- `rciExpansionVariety.test.ts`: the share of first-expansion looks in Age I is lower because the pools are longer
  (commercial 0.216, threshold now 0.2; industrial 0.270, threshold 0.25; Age II distinct industrial 29, threshold 28).
- `tools/catalog700/check.sh` now fails when the type check is killed; before, it printed "no type errors".

## 2. Gotchas learned
- A full `tsc` killed for memory (10 agents on 2 cores) writes no errors. Only a finished run counts.
- Wrapping a build function hides it from `tools/designSheet.mjs` ("nothing matches"), because it maps functions to
  files by identity. Keep `fn.source` on any wrapper.
- Overlaid strips (ribs, mullions) must be exactly parallel to the surface under them, or stand well clear. A vault's
  ribs should be the vault scaled evenly. The older tests stop at the first overlap, so scan all designs at once.
- A fire apron or other flat marking must sit above 0.011, the plaza deck.
- A full-width glowing slab on a small roof blooms into a bright square at night (clover drum lantern).

## 3. Verification
Run on a 2-core, 7 GB cloud container.
- `npm run check`: `tsc --noEmit` and `vite build` passed. The full suite did **not** pass in one run: 6 failed, 7,055
  passed, 5 skipped, 3 worker crashes (476 files, 91 min). That run started before the last fixes.
- The 3 real failures (two in `rciExpansionVariety`, one in `commercialIndustrialAndVariety`) are fixed.
- The timeouts (`coalSales`, `coalSeamProtection`, `calendarDefault.showcase`, `showcasePacing`) and
  `render3d_tier5_adversarial` passed when rerun alone with `TEST_TIMEOUT_MS=300000 --maxWorkers=1`.
- `e2e_expansion` (208 tests) and `e2e_update_suite` (98 tests) run out of memory as whole files, on unchanged `main`
  too. All passed when run one tier at a time (`-t "Tier 1"` and so on).
- On the final code: `tsc --noEmit`, `npm run build`, and the building tests (catalog700, antiClustering700,
  waterAndCivicVariety, commercialIndustrialAndVariety, rciExpansionVariety, mottleWindows, towerSilhouetteSpacing;
  159 tests) passed, plus 328 tests in the matrix, mesh-cache and budget files.
- A temporary probe built all 400 new looks at six tiles, three sizes and two eras: no overlapping faces.
- **Not checked:** in-game playtest, real GPU, frame time with the longer pools, the anti-clustering report table (the
  test passes; the table was not regenerated), accuracy of real-world references.


After the merge, on `main` at `210120b` (includes PR #210), same container, 2026-12-23:
- `tsc --noEmit` and `vite build` passed.
- Everything except the two large e2e files, `--maxWorkers=2`, `TEST_TIMEOUT_MS=300000`: 6,963 of 6,963 tests in
  477 files passed (76 min).
- `e2e_expansion` (208) and `e2e_update_suite` (98), one tier at a time: all passed.
- Screenshots of the sample city, day and night, with and without district styles (software renderer): nothing broken
  seen at those zooms.

## 4. Open follow-ups (none started)
0. The new looks are rarely seen. In the sample city (`createShowcaseMetropolis`), 2 of 167 eligible buildings use
   one of the 400, because most of it is painted district styles, which never use them. With the styles removed it is
   19 of 167. In a synthetic unpainted modern city the share by type is low for common types (workshop 2%, factory 4%,
   office tower 6%, warehouse 7%, market 9%, house 12%; mean of 39 types 17.7%), because `realWorldVariant`,
   `districtVariant` and earlier pickers in `AD5_R8_PICKERS` (`registry.ts`) choose first. Raising the share is a
   look-changing decision for the player; not done.
1. The six older fire stations have large plain roofs (`civicStyleCatalog.ts`).
2. The first 700 looks can still go black at once where they reuse one emissive value; try `mottled()` on those arrays
   and review night sheets.
3. Industrial looks are dim late at night; decide whether that is wanted.

## 5. How to run it
- See any design: `node tools/designSheet.mjs --files catalog/resHouses2 --size 2x2 [--night] --out <dir>`.
- Land with `land-change`.
