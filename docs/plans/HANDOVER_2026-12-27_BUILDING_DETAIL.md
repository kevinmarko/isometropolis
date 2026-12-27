# Handover - building detail pass

**Date:** 2026-12-27
**State:** branch `goteamgo/dreamy-rubin-ien5ar`, pull request
[kevinmarko/isometropolis#245](https://github.com/kevinmarko/isometropolis/pull/245). **Conflicts resolved, all tests
passing, real-GPU perf & art review checked; ready for owner review/merge** (do not merge without owner OK).

Read `docs/HANDOFF.md` and `CLAUDE.md` first for the stack, verify commands and rules. What was asked for: "more detail
and design into the buildings that we already have", with a team of 10 agents, using the project skills. Design note:
`docs/superpowers/specs/2026-12-26-building-detail-design.md`. What the player sees and what it costs:
`docs/features/building-detail.md`.

## 0. First: merge `main` in — DONE (`214842a7`)

Merged `origin/main` (`d9645c59`, PRs #241 to #244) into `goteamgo/dreamy-rubin-ien5ar`. Resolved all four conflicts
(`civic.ts`, `commerceVariants.ts`, `modular.ts`, `docs/HANDOFF.md`) while keeping the civic split on `main` and
porting all 6 PR #245 hunks for `buildShrine`, `buildWatchtower`, and `shrinePagoda` into `civicMilitarySacred.ts`.

## 1. The 5 failing tests — DONE (no triangle limits raised)

Re-measuring post-merge exposed all budget overshoots inside `ruralUtilityVariety` (78 failures across 5 designs) and
`commerceLogisticsVariety` (51 failures across 4 designs) alongside `powerVariety`, `realWorldBuildings`, and
`grandCentralTerrace`. All were resolved by trimming close-view detail without raising any triangle limit:

- **`kit.ts`:** added `BlockStyle.dress?: 'none'` (wired into `windowedBlock`); kept only the roof quad in `car()`
  `trim()`; `fenceOpen()` raised `FENCE_BAY` to `0.95`, capped `n` at `2`, dropped top-cap quads, and switched 2-rail
  threshold to `h >= 0.036`; raised `hvac()` louvre threshold to `0.05×0.042×0.022` and `pitchedRoof()` trim threshold
  to `0.18×0.24×0.03`.
- **`ruralVariants.ts` & `utilityVariants.ts`:** `farmhouse()` passes `dress: 'none'`; removed PR #245's added
  `propFenceRun` from `dairyFarm` and `grainFarm`; trimmed `orchard` `yardShrub` 3 → 2; `transmissionYard` control
  block passes `dress: 'none'` and busbar/insulator segments trimmed 5 → 4.
- **`commerceVariants.ts`:** `jewelBoxBank` replaced double 5-seg `archFace` rear/side lights with framed rectangular
  `f.face` windows and a compact framed rear door; secondary annex passes `entrance: false, dress: 'none'`.
- **`realWorld/commerce.ts` & `wallDressing.ts`:** `buildWalledBank` balustrade spacing `0.046 → 0.05` on `area >= 4`;
  `dressLot` multi-tile cap `11500 → 11200`.
- **`grandCentralTerrace.test.ts`:** confirmed `grandCentralHall.ts` is unchanged vs `origin/main` and the uniform
  `+558` vertex delta across all sizes and rotations comes from `kit.ts` `bench`, `lampPost`, `clockFace`, and
  `domeOnDrum` close-view detail; re-recorded `GROUND_SIGNATURES`.
- **`sc3kZoningAndVariety.test.ts`:** lowered two pinned counts (`6900 → 6876`, `5742 → 5622`) after the `kit.ts`
  trims.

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

## 3. Verification (2026-12-27, post-merge + trims)

- `npm run build` (`tsc --noEmit && vite build`): exited 0 cleanly (11.51s).
- Full suite (`npx vitest run --maxWorkers=2`): **612/612 test files, 8,745/8,745 tests passed** (0 failures, 13m21s).
- `perfBudget.test.ts` showcase triangles: `solid` near `363.7k` (far `164.6k`), `metal` near `66.0k` (far `30.1k`),
  `TOTAL` near `3,902.8k`, far `1,107.9k` (256 chunks, 1,042 meshes).
- Real-GPU `npm run perf:bench -- --port 4174` (Apple M5 Max, Metal, `high` `msaa/4`, 1440×900 @2x): static `on` frame
  medians `closeup` **2.20 ms**, `downtown` **2.10 ms**, `coast` **3.20 ms**, `night` **2.60 ms**, `wide` **3.90 ms**,
  `wide04` **5.10 ms**; 0 console warnings, 0 page errors, 0 MSAA fallback.
- `node tools/artReview.mjs --dpr 2 --metrics --freeze --base origin/main --shots closeup,wide,night`: 0 draw-call delta
  (`127` / `189` / `158`), `wide` `0.0%` tris (`404,482`), `closeup` `+6.8%` tris / `+4.2%` sharpness, `night` `+6.3%`
  tris / `+1.2%` sharpness. Visually inspected all three comparison PNGs: crisp close-view detail, unchanged far view,
  clean night lighting, no flickering or floating props.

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
