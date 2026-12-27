# Handover - building detail pass

**Date:** 2026-12-27
**State:** branch `goteamgo/dreamy-rubin-ien5ar`, pull request
[kevinmarko/isometropolis#245](https://github.com/kevinmarko/isometropolis/pull/245). **Not ready to merge: it
conflicts with `main` and 5 tests fail** (sections 0 and 1). Nothing else is in flight; the ten worker copies hold
nothing that is not in the branch.

Read `docs/HANDOFF.md` and `CLAUDE.md` first for the stack, verify commands and rules. What was asked for: "more detail
and design into the buildings that we already have", with a team of 10 agents, using the project skills. Design note:
`docs/superpowers/specs/2026-12-26-building-detail-design.md`. What the player sees and what it costs:
`docs/features/building-detail.md`.

## 0. First: merge `main` in

The branch starts from `5961e68`. `main` is now at `d9645c5` (pull requests #241 to #244: player tools and camera,
gameplay depth, two "wave 10" art and performance passes). A trial merge (`git merge-tree`, nothing changed) conflicts
in:

| File | Conflicting blocks |
|---|---|
| `src/render3d/buildings/civic.ts` | 4 |
| `src/render3d/buildings/commerceVariants.ts` | 1 (also home of the failing `jewelBoxBank`) |
| `src/render3d/buildings/modular.ts` | 1 |
| `docs/HANDOFF.md` | 1 (the Status log: keep both entries) |

Merge rather than rebase (the branch is pushed). `main` changed how commerce looks by era and added seasonal detail, so
**the test results below were measured without it**: re-run the suite after the merge before trusting any number, and
expect triangle limits and recorded counts to move.

## 1. Your job: the 5 failing tests

All five come from the new detail. `tsc --noEmit` passes. Numbers are from the last run on this code.

| Test file | Failure | Where to look |
|---|---|---|
| `commerceLogisticsVariety` | `jewelBoxBank` 1x1 era 3: 694 near triangles, limit 650 | `buildings/commerceVariants.ts` `buildJewelBoxBank` |
| `ruralUtilityVariety` | `longhouseFarm` 1x1 era 1: 643, limit 620 | `buildings/ruralVariants.ts` `buildLonghouseFarm` |
| `powerVariety` | `solarFarm` 4x4 era 4: 2114, limit 2061 (1.1x its own 2x2) | `buildings/powerVariants.ts` `buildSolarFarm` |
| `realWorldBuildings` | `walled_stone_bank` 4x4: 12,058, limit 12,000 | `buildings/realWorld/commerce.ts` `buildWalledBank`; the fill cap `11500` in `wallDressing.ts` `dressLot` is the other lever |
| `grandCentralTerrace` | ground-mode checksums differ (10317 to 10971 vertices for 2x2) | `GROUND_SIGNATURES` in the test |

- **The four triangle limits:** the lead's intent was to trim new detail and leave the limits alone; they protect frame
  rate and farms are common. The overshoots are 23 to 58 triangles.
- **Grand Central:** `grandCentralHall.ts` was not edited, so the likely cause is the shared helpers in `kit.ts` (not
  traced). The checksums guard the terrace work against changing the ground station by accident. Confirm the difference
  is only the new helper detail, then re-record the twelve strings.

## 2. Fixed after the pull request was opened

The first full run on the merged code had 9 failures. These 4 are fixed and their files pass:

- **Floodlit town halls changed trim with the lights** (`floodlitLandmarks`, 2 tests). `wallDressing.ts` `rects()`
  skips glowing surfaces, so floodlit walls (glow under 0.12, moved to the emissive batch) stopped counting as walls.
  `collect()` now reads them as plain solid walls.
- **Streamline school flickered** (`catalog700` civicServices). A bench's back rail shared a plane with the new window
  frame on the stair tower; the bench moved 0.012 out (`catalog/civicServices.ts`).
- **Chicago office grew taller up close than far off** (`rciExpansionVariety`). The new finial on `kit.ts` `waterTank`
  added 0.010 and there was 0.001 to spare; the finial is gone. `sc3kZoningAndVariety` counts were re-recorded (-36
  vertices per tank).

Before that, at merge: a new drainpipe crossed a catalog store's wall stripe (0.0069 against 0.007) and flickered; the
pipe now stands at 0.0085.

## 3. Verification so far

- Full suite on commit `93c6713`, in 8 parts (`npx vitest run --shard=N/8`): 8,697 passed, 9 failed. `tsc --noEmit &&
  vite build` passed on that code.
- After the 4 fixes: `floodlitLandmarks` 18/18, `catalog700` civicServices 6/6, `rciExpansionVariety` 4/4,
  `sc3kZoningAndVariety` 12/12, `tsc --noEmit` clean.
- **The full suite and `npm run check` have not been run since those fixes.** Run it before merging.

**Not checked at all:** frame rate (needs a real GPU: `npm run perf:bench` on a Mac), a playtest in a browser, and
before / after captures of the city. The per-agent contact sheets lived in a temporary folder and are not in the repo;
regenerate with `node tools/designSheet.mjs` (no dev server) or
`node tools/artReview.mjs --shots wide,night --base 5961e68`.

## 4. Gotchas (save yourself the hunt)

- **Cloud container:** it was restarted once mid-suite and the run was lost. Run the suite as 8 shards in the
  foreground (4 to 10 minutes each on 4 cores), each to its own log.
- **Two changes that are each clean can overlap together.** Run the overlap tests after merging helper work with design
  work.
- **To find which code drew a face,** wrap `GeoBatch.prototype` methods in a temporary test and print the stack for new
  vertices on the plane in question. Import `buildings/registry.ts` before a `catalog/` module, or the import fails.
- **Anything that dresses a building by looking at what was drawn** can change with lit / floodlit state. Only
  `wallDressing.ts` was found doing so; `world/signature.ts`, `catalog/resTrim.ts`, `catalog/civicTrim.ts` and
  `tradeDressing.ts` were not audited for it.
- **A triangle budget does not see build time.** The world-style wrapper passed the budget while costing 5x per design
  before it was optimised. Measure with `tools/perf/abCompare.mjs`, and per chunk for the hitch.

## 5. Open follow-ups after the tests (none started)

1. Edits in a dense downtown pause about 50 ms longer (chunk #119: 97 to 149 ms). About 37% of the building step there
   is `world/signature.ts`; make it draw less or cache its survey if it feels sticky.
2. The change is subtle at normal zoom. Roof shapes, colour blocks and bigger yard objects would read; fine trim does
   not.
3. Look at the waterfront, gondola and funicular changes (never rendered), and night views.
4. Observatory, spa and broadcast tower yards are still bare.

## 6. Rules

Develop on the branch above. Do not merge without the owner's OK. Do not skip or loosen a test to get green without
saying so. See `docs/features/building-detail.md` for the two drawing rules this work added.
