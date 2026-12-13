# Handover - City systems wave (blueprints, map presets, bridges and lights, airports, districts, budget and emergencies)

**Date:** 2026-12-12
**State:** branch `feat/city-systems-wave`, one combined PR #148. Built from `main` at `608302d` (PR #146), then merged with `main` at `b5e1381` (PR #147: milestones, tick slicing, night streets) before landing. Nothing else in flight from this wave.

Read `docs/HANDOFF.md` first for the stack, verify commands and rules; this file only covers this wave. Each feature has its own doc in `docs/features/`.

## 1. What shipped

Seven features, built by six build agents in parallel worktrees, merged in the order A, B, C, D, E, F, reviewed by two art directors and two game developers who played the real build, then fixed by nine fix agents in one polish commit (`9e431d9`).

- **Blueprints and stamps** (`docs/features/blueprints.md`): copy a city block, stamp it with rotate, mirror and a green/red ghost preview. The capture dialog stays open after you release the mouse; duplicate imports are skipped.
- **Map presets and terraform brushes** (`docs/features/map-presets-terraform.md`): seven map shapes with previews, and sculpt brushes now named Carve River, Make Beach and Soften Land. After review: `separateCapitalIslands` makes Archipelago a real archipelago on all 9 tested seeds, Twin Peninsulas uses smooth curves, harbours get tapered channels and graded shores, Alpine has a meandering crest, the Caldera has a steeper rim and a lava lake.
- **Bridges, highway and harbor lighting** (`docs/features/infra-lighting.md`, `docs/features/night-lights.md`): tied-arch bridges, bridge light shows, lit highway gantries, blinking harbour buoys.
- **Airports and aviation** (`docs/features/aviation.md`): build an airport piece by piece; planes take off, circle the bay and land. After review: pieces cannot overlap (`airportPieceOverlap`), extra airports have diminishing returns (100/60/35/20/10 percent), the jet bridge lines up with a stand.
- **District identity** (`docs/features/district-identity.md`): floating district labels you can rename (click a label with the Inspect tool), four new specialties, street props. After review: `computeChunkSignature(tiles, cx, cy, districtSigs?)` folds each district specialization into the chunk signature, so changing a specialty rebuilds the right chunks (this was the review blocker: props never appeared). Props are about 2.3x larger.
- **Budget and emergency response** (`docs/features/budget-and-emergency.md`): separate R/C/I taxes, service funding sliders, loans and bonds, ambulances, repair crews, blackout, flood and medical calls. After review: one City Budget group with folds (Taxes, Service funding, Loans and bonds) replaced the two conflicting UIs; the credit rating is leverage- and income-relative (`budget.ts`, `macroFinance.ts`); flat and split tax share `taxIncomeBase`, `taxSectorShares`, `collectTaxGold`; bond buttons preview the rating and debt after (`issueBond` on a copy); each funding slider has its own multiplier.
- **Review-driven rendering fixes:** Alpine rock and snow by height, lava heat ramp that glows at night (emissive tags 3.1 to 3.72), dry-park lawn tint (`dryParkLawn()`), round flashing beacons on responding emergency units only (`render3d/dynamic/emergencyLights.ts`), soft round light dots instead of octahedra.

## 2. Gotchas learned (save yourself the hunt)
- **Responder stall root cause is in `src/sim/units.ts`.** Ambulances dead-ended in the street follower. It was worked around from `incidents.ts` (`planStreetRoute`, `steerStuckResponder`, municipal cap `MUNICIPAL_UNIT_CAP = 300`). A proper path follower in `units.ts` is the real fix. **Fixed (fix/wave-followups):** `stepEmergencyResponder` now drives a planned street route (`src/sim/responderPath.ts`, plan once per goal, replan on a broken road / stall), home too; the `incidents.ts` workaround is gone (the municipal cap stays).
- **Chunk signature:** any new per-district visual must be folded into `computeChunkSignature` or chunks will not rebuild when the district changes.
- **Park dryness updates only on a running sim tick.** In captures, wait about 12 s with `shotMode(false)` before taking the shot; a frozen clock gives identical fresh and dry images.
- **Emissive bands (`materials3d.ts`):** 0.12 to 0.228 office windows, 0.23 to 0.88 residential, 0.90 to 2.0 neon only, 2.5+ steady accents; the 3.0 to 4.0 band is the steady own-colour band (lava uses 3.1 to 3.72). Pick the band before choosing a number.
- **A stray `*.test.ts` outside `src/` fails the whole suite** (`assertEveryTestFileRuns`). Scratch tests in `captures/` must be deleted.
- **Count pins:** `smartToolbar.test.ts` and `toolDeselect.test.ts` pin toolbar counts; adding tools means bumping them.
- **Capture tooling:** `tools/captureLib.mjs` `shoot()` reloads the showcase on its first call unless `window.__capInit = true`; Vite HMR from other sessions can reset the capture page. Node must be v26 (`export PATH=/opt/homebrew/bin:$PATH`).
- **Tax curve (follow-up PR):** tax income now rises over the whole 4 to 16 percent range (flatter above 12). Growth: `taxGrowthMult` in `budget.ts` is exactly 1 at 9 percent again (default pace and `aiGrowth.test.ts` thresholds as on main), -2 percent per point of a 40/30/30 growth-weighted rate; above 9 percent auto-build also skips some housing turns (`taxHousingTurn`, `TAX_HOUSING_CFG`). 16 percent ends clearly smaller (about -27 percent, 8/8 seeds). 4 percent does NOT beat 9: with the default pace it ends about 7 to 9 percent smaller on 8 seeds even with every tax growth lever off, and with tax demand pull or tax happiness switched off, or 47 extra gold a tick; building housing earlier (`lookaheadPerPoint`) makes it worse because the player builds one thing per plan (data in `captures/followups/e2/`).

## 3. Verification
**Follow-up PR (`fix/wave-followups`, after merging `main` at PR #149):** `npx tsc --noEmit` clean, `npm run build` ok, `npx vitest run --maxWorkers=2` full suite green (the run before the `main` merge was 304 files / 3995 tests, 916 s; the post-merge run is recorded in the PR). Chunk-build A/B against `0c5a68b` (`node tools/perf/abCompare.mjs --base 0c5a68b --runs 3 --passes 3`): total 1033 vs 1030 ms, worst chunk 29 vs 29 ms, vertices identical (15,535,923), output hash identical. Standard night view 150 draw calls / 698,169 triangles. Responders, measured headless on the showcase: medical calls mean 4.1 to 2.5 s, max 13.9 to 6.2 s, stuck 3 to 0 of 27; blackout calls mean 2.4 to 2.0 s, none stuck. Blackout lighting re-captured (centre building dark with a spark glow, `captures/followups/blackout3_z26_b.png`). Not checked in the follow-up: low-quality mode with the new bloom, rain or snow at night with the new bloom, a classic airport in snowy Winter, an open drawbridge on the only link.

**Original wave verification:**
After merging `main` (PR #147) into the branch: `npx tsc --noEmit` clean, `npm run build` ok (only the usual large-chunk warning), `npx vitest run --maxWorkers=2` 301 files / 3979 tests passed in 1049 s.
- Before merging `main` (PR #147) in: tsc clean, build ok, full suite 296 files / 3909 tests passed in 1097 s.
- Chunk-build A/B against base `608302d` (`node tools/perf/abCompare.mjs --base 608302d --runs 3 --passes 3`, medians): total 1208 ms base vs 1207 ms head, worst chunk 41 vs 37 ms, vertices 15,525,024 vs 15,535,923 (+0.07 percent). Standard night view: base 146 draw calls / 696,303 triangles, head 148 / 697,613 (measured with a frozen clock).
- Browser: 0 console errors in the review sessions and in the final capture runs. Final shots (downtown day/night, bridges day/night, arts district, night market, fresh vs dry parks, airport day/night, fire response) were looked at.
- **Not checked:** tied-arch spans other than 11 tiles; cable-stayed hidden coplanar faces at 10+ tiles; the real Age III gate in the UI; the paired highway viaduct; LED shows at zoom 0.55; the real treasury effect of the funding sliders over a long run; ambulance standby for serious fires; airport tier-3 inspector text via a real click; Photo Mode hiding labels; dense multi-district label overlap; the blackout shot did not show a clear blackout, so blackout lighting was not re-captured after the final polish.

## 4. Open follow-ups (none started)
1. Fixed in the follow-up PR: responder path follower (`src/sim/responderPath.ts`), round bloom for night lights (`bloomBlurCoefficients` in `materials3d.ts`, applied in `renderer3d.ts`), airport lot turf blends with the terrain, lava keeps its colour under snow (`isLavaEmis`), blackout lighting re-captured, tax curve (see Gotchas).
2. Structural tax fix: DONE in part (E2). Default pace restored (move-in exactly 1 at 9 percent); high taxes slow housing turns. Still open: low taxes do not grow a bigger city at the default pace; something other than demand pull, tax happiness, gold or the flat-rate paths makes 9 percent the best rate (next suspects: `taxJobsDelta`, sector mix of what grows under the +14 demand lift).
3. Industrial-only and commercial-only low tax give little or no growth bonus; cheap industry seems to bring offsetting side effects, not investigated.
4. Lava heat ramp at night shows per-tile steps (checkerboard).
5. Flat slabs at Alpine fjord heads and River Delta ponds; the cliff brush wedges look like the existing mesh.
6. Warm lamp cone on highway gantry signs (sign emissive went 2.5 to 2.32 but the cone was not changed).
7. An open drawbridge on the only street link makes a responder use up its replans and be released; there is no dedicated wait at the bridge. The dispatcher may re-send the nearest unit to an unreachable site about every 3 s (bounded).
8. Deviations to know about: `medic_cart` is reused for ambulances; the budget reuses the existing `taxPolicy`; E made a few out-of-brief hook edits; modular airport tier 3 and classic airports both get the noise and tech effects; the extra `lantern_string` district prop was kept on purpose.
- Do not touch the sessions and checkouts listed in `.claude/skills/land-change/SKILL.md` "Never touch".

## 5. How to run it
- In game: Blueprint tool (copy, then stamp), World/Save new-world picker for the map presets, Carve River / Make Beach / Soften Land under the sculpt tools, airport pieces in the build menu, click a district label with Inspect to rename, City Hall for the City Budget group.
- Land step: `land-change`.
