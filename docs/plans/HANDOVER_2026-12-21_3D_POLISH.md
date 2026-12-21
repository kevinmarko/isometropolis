# Handover - 3D graphics polish pass

**Date:** 2026-12-21
**State:** on branch `claude/graphics-polish-3d-pass`, draft PR #PRNUM. Not merged: the user has not given an OK to merge.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this pass. Feature doc:
`docs/features/3d-polish-pass.md`.

## 1. What shipped
- Edge smoothing (MSAA on high, SMAA on medium), road wear, meadow tint and grass tufts, floodlit town halls and
  wonders, calmer water, and a fix for thin white dashes in open water that the new smoothing exposed.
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
- `floodWash` must move vertices, not draw into `f.b.e` (that skips the city colour grade and dark-lot logic), and
  must skip the metal batch (the emissive material is matte).
- `artReview.mjs` has no `--help`: any flag set starts a real capture. Stop it with `pkill -f tools/artReview.mjs` and
  `pkill -f "vite.js preview"`.
- `perfFlags.ts` comments: `composerAa` applies at the next composer rebuild, `waterSatCap` is read per frame, the other
  four need `invalidateAll()`.

## 3. Verification
- `npx tsc --noEmit`: clean. Targeted tests listed in the feature doc pass; the reviewer also ran `perfBudget`,
  `render3d_e2e_matrix`, `render3d_tier5_adversarial`, `realWorldBuildings`, `buildingVariety` and others.
- `npm run check` on the final code commit (`fdc9d34` plus the town hall wash commit): build passed, 5,847 of 5,848 tests passed. The one failure, `expansionFeatures.test.ts` 'launches every curated Scenario' (a whole-sim scenario test, not rendering), timed out at 15 s under suite load (15,825 ms); it passes alone with `--testTimeout=60000` (8 of 8).
- AA edge probe, floodlight on/off and base-vs-head captures: numbers in the feature doc.
- **Not checked:** any real GPU (frame time, memory, Metal depth resolve); a player-built city; the roundabout and
  toll builders for wear seams; the Solar Colossus and wonders in a normal save (only stamped with `setStructure`).

## 4. Open follow-ups (none started)
1. Run `npm run perf:bench` on the Mac with `__isoAaForce` `'off'` vs default on high and medium; accept if high rises
   by 1.5 ms or less and medium by 0.6 ms or less (design numbers; start in `docs/perf/perfbench.md`).
2. If high still looks soft, the 1.0 composer DPR vs 1.25 canvas stretch (`getTierComposerDpr`) is the next cause.
3. Make tuft thinning stable per tile (`thinEvenly` in `vegetation3d.ts` keeps every k-th tuft, so an edit in a capped
   chunk reshuffles survivors).
4. Wire road wear into the roundabout, toll booth and pedestrian-street builders, and give the Helios statue a night
   look that does not use the matte emissive material.
5. Other real-world town hall looks and wonder variants outside `civic.ts`, `globalCivic.ts`, `wonders.ts` have no wash.
- Do not touch the HUD redesign branch (draft PR #168) or `callingallships/*` branches.

## 5. How to see it
- `node tools/artReview.mjs --shots wide,coast,downtown,night --base <hash> --freeze` (production builds, labelled
  compare images). Stamp a wonder with `__isoDebug.setStructure('solar_colossus', x, y)`, flip `__perfAB.floodWash`
  and call `__isoDebug.r3d().invalidateAll()`. Landing: the `land-change` skill.
