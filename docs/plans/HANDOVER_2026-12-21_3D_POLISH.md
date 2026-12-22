# Handover - 3D graphics polish pass

**Date:** 2026-12-21
**State:** the first round merged to `main` as PR #179 (`7c6262b`, 2026-12-21 00:43 UTC, merged by kevinmarko while the follow-up round was in progress). The follow-up round (roundabout wear, stronger meadow, metal statue glow, MSAA health check, bench `--ab`, docs) is in draft PR #181 on a branch cut from `main` after #180. Not merged: waiting for the user's OK.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this pass. Feature doc:
`docs/features/3d-polish-pass.md`.

## 1. What shipped
- Edge smoothing (MSAA on high, SMAA on medium, with a first-frames health check that falls back to SMAA), road wear
  (streets, roundabouts, toll plazas, pedestrian streets), meadow tint (1.5x the first weights) and grass tufts,
  floodlit town halls and wonders including the metal statues (Solar Colossus, Poseidon's trident), calmer water, and
  a fix for thin white dashes in open water that the new smoothing exposed.
- Bench: `tools/perfbench.mjs --ab aa|polish` A/B the new switches; checklist in `docs/perf/perfbench.md`.
- Work was split across five Sonnet agents on disjoint files (AA, roads, terrain and vegetation, buildings, water) after
  an Opus-written design; the lead owned `perfFlags.ts`, commits, captures and the suite. A fresh read-only reviewer
  then read the whole diff (its findings are in the ledger and below).
- Tests added: `composerAa`, `roadWear`, `meadowTint`, `grassTufts`, `floodlitLandmarks`, `waterPalette` (all fast).
- Tool added: `tools/aaEdgeProbe.mjs` (`--self-test` needs no browser; `--url http://127.0.0.1:5190/ --freeze` probes a
  running server; exit 0 pass, 1 fail, 2 capture failed).

## 2. Gotchas learned
- Canvas `antialias: true` does nothing for a composer pipeline: every `EffectComposer` target is single-sample.
  Multisampling has to be on the scene pass (`MsaaRenderPass`), and GTAO must read that pass's resolved depth
  texture (`SharedDepthGTAOPass` `depthSource`).
- Turning multisampling on exposes sub-pixel cracks that 1x rendering hid. Here: near water tiles of different
  subdivision (1, 2, 4 by depth) meet in T-junctions. Found by hiding layers, then a clear-colour change (the dashes
  turned red), then raycasts. If new thin lines appear after an AA change, test with `__isoAaForce = 'off'` first.
- `floodWash` must move solid vertices, not draw into `f.b.e` (that skips the city colour grade and dark-lot logic).
  Metal-batch pieces are tagged in place; that works only because `getMetalMaterial` now has the night-glow patch, so
  never tag a metal vertex above 0 by accident (`metalNightGlow.test.ts` guards it).
- When the sim runs through the HUD redesign menus, "Maps" is inside the top-right World menu; Playwright's role
  locators miss it, a coordinate click works. A fresh world is made with Maps -> River Delta -> Generate & Play Map;
  growing it is `getState().stepWorldTick()` in a loop (civ auto-build is on by default).
- `artReview.mjs` has no `--help`: any flag set starts a real capture. Stop it with `pkill -f tools/artReview.mjs` and
  `pkill -f "vite.js preview"`.
- `perfFlags.ts` comments: `composerAa` applies at the next composer rebuild, `waterSatCap` is read per frame, the other
  four need `invalidateAll()`.

## 3. Verification
- `npx tsc --noEmit`: clean. Targeted tests listed in the feature doc pass; the reviewer also ran `perfBudget`,
  `render3d_e2e_matrix`, `render3d_tier5_adversarial`, `realWorldBuildings`, `buildingVariety` and others.
- First `npm run check` (before the follow-up round below): build passed, 5,847 of 5,848 tests passed. The one failure, `expansionFeatures.test.ts` 'launches every curated Scenario' (a whole-sim scenario test, not rendering), timed out at 15 s under suite load (15,825 ms); it passes alone with `--testTimeout=60000` (8 of 8).
- Final `npm run check` on the finished branch (after merging main and the follow-up round: roundabout wear, stronger meadow, metal statue glow, MSAA guard): build passed, 6,313 of 6,314 tests passed. The same scenario test timed out again under suite load (17,685 ms); alone it takes 7.5 s on main and 7.1 s on this branch (`npx vitest run src/__tests__/expansionFeatures.test.ts -t 'launches every curated Scenario'`), so the branch does not slow it. AA edge probe re-run on the final code: high 0.636 vs 0.386 with AA off (1.6x), medium 0.587 vs 0.317 (1.8x), guard did not trip.
- AA edge probe, floodlight on/off and base-vs-head captures: numbers in the feature doc.
- **Not checked:** any real GPU (frame time, memory, Metal depth resolve, metal shader cost); a hand-built city; the
  Solar Colossus and wonders in a normal save (only stamped with `setStructure`); wear seams on a real roundabout or toll.

## 4. Open follow-ups (none started)
1. Run the GPU check on the Mac: `npm run build && npm run perf:bench -- --ab aa --tier high` (then `--tier medium`,
   and `--ab polish`). Accept if high rises by 1.5 ms or less and medium by 0.6 ms or less; check `stats3D().aa` shows
   msaa/4 on high, smaa on medium and no `fallback`; look for GTAO artefacts the black-frame guard cannot see. Also
   check the larger metal fragment shader's cost (`docs/perf/perfbench.md`).
2. If high still looks soft, the 1.0 composer DPR vs 1.25 canvas stretch (`getTierComposerDpr`) is the next cause.
3. Make tuft thinning stable per tile (`thinEvenly` in `vegetation3d.ts` keeps every k-th tuft, so an edit in a capped
   chunk reshuffles survivors).
4. Done, no work left: the metal pieces once listed here (Colossus drum, pauldrons, cloak, armillary ring; Poseidon
   pylon ring, lantern cage, finials, trident tips) were wrapped in `floodWash` by the later graphics pass (commit
   `53d8cd4`, PR #198). Checked on a powered 3x3 lot, `lod` off: Colossus 510 metal triangles tagged, 224 not;
   Poseidon 258 tagged, 1,492 not. The untagged ones are deliberately not lit features: dark steel fixture bodies
   (`#12161b`), quay timber and crates (Poseidon), brazier bowls, and the small brass caps drawn by shared kit helpers
   (`flagPole` finial, the gold cap on `domeOnDrum`), which every building uses.
5. Other real-world town hall looks and wonder variants outside `civic.ts`, `globalCivic.ts`, `wonders.ts` have no
   wash. Look at the toll apron wear on a real map (one quad, gradient only).
6. A hand-built city has not been looked at (the grown one was made by the auto-builder).
- Do not touch `callingallships/*` branches. The HUD redesign (PR #168) is already on main.

## 5. How to see it
- `node tools/artReview.mjs --shots wide,coast,downtown,night --base <hash> --freeze` (production builds, labelled
  compare images). Stamp a wonder with `__isoDebug.setStructure('solar_colossus', x, y)`, flip `__perfAB.floodWash`
  and call `__isoDebug.r3d().invalidateAll()`. Landing: the `land-change` skill.
