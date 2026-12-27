# Handover - building detail pass

**Date:** 2026-12-27
**State:** on branch `goteamgo/dreamy-rubin-ien5ar`; not merged. See the branch's pull request.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this stretch of work.

## 1. What shipped

More close-up detail on existing buildings, done by ten agents in separate worktrees: two on the shared helpers in
`kit.ts`, eight on one family each. What the player sees, the costs and the limits are in
`docs/features/building-detail.md`. New files: `catalog/resTrim.ts`, `catalog/civicTrim.ts`,
`realWorld/wallDressing.ts`, `tradeDressing.ts`, `world/signature.ts` (all under `src/render3d/buildings/`).
`tools/designSheet/page.ts` `registered()` now follows the whole `.source` chain of a wrapped builder.

## 2. Gotchas learned (save yourself the hunt)

- **Two changes that are each clean can overlap together.** The new drainpipe (0.0069 off the wall) crossed a catalog
  store's 0.007 stripe and flickered; only the merged tree showed it. Run the overlap tests after merging helper work
  with design work.
- **To find which code drew a face,** wrap `GeoBatch.prototype` methods inside a temporary test and print the stack
  for new vertices on the plane in question. No source edit needed.
- **A triangle budget does not see build time.** The world-style wrapper passed the budget while costing 5x per
  design (2.6 ms against 0.47 ms); it was brought to about 1.0 ms with identical geometry, proved by hashing.
  Measure with `tools/perf/abCompare.mjs`, and per chunk for the hitch.
- **Ten agents rendering at once overload a 4-core container.** Serialise captures and keep per-agent checking small;
  `tsc`, renders and tests were killed for memory (exit 137) under that load.

## 3. Verification

See the pull request for the `npm run check` result. Triangle and build-time numbers are in the feature doc.
**Not checked:** frame time (needs a real GPU), the waterfront and gondola / funicular changes, night views of every
family, and no playtest in a browser (cloud session).

## 4. Open follow-ups (none started)

1. If edits in a dense downtown feel sticky, make `world/signature.ts` draw less or cache its survey per design;
   it is about 37% of the building step in the slowest chunks.
2. The player may want the difference to read at normal zoom: roof shapes, colour blocks and bigger yard objects
   would show, fine trim does not.
3. Look at the waterfront changes and the gondola / funicular.
4. Observatory, spa and broadcast tower yards are still bare.

## 5. How to see it

Zoom in close on any district. `node tools/designSheet.mjs` renders designs without a dev server;
`node tools/artReview.mjs --shots ... --base 5961e68` captures the city before and after. Land with `land-change`.
