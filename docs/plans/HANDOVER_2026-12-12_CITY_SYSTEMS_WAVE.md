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
- **Responder stall root cause is in `src/sim/units.ts`.** Ambulances dead-ended in the street follower. It was worked around from `incidents.ts` (`planStreetRoute`, `steerStuckResponder`, municipal cap `MUNICIPAL_UNIT_CAP = 300`). A proper path follower in `units.ts` is the real fix.
- **Chunk signature:** any new per-district visual must be folded into `computeChunkSignature` or chunks will not rebuild when the district changes.
- **Park dryness updates only on a running sim tick.** In captures, wait about 12 s with `shotMode(false)` before taking the shot; a frozen clock gives identical fresh and dry images.
- **Emissive bands (`materials3d.ts`):** 0.12 to 0.228 office windows, 0.23 to 0.88 residential, 0.90 to 2.0 neon only, 2.5+ steady accents; the 3.0 to 4.0 band is the steady own-colour band (lava uses 3.1 to 3.72). Pick the band before choosing a number.
- **A stray `*.test.ts` outside `src/` fails the whole suite** (`assertEveryTestFileRuns`). Scratch tests in `captures/` must be deleted.
- **Count pins:** `smartToolbar.test.ts` and `toolDeselect.test.ts` pin toolbar counts; adding tools means bumping them.
- **Capture tooling:** `tools/captureLib.mjs` `shoot()` reloads the showcase on its first call unless `window.__capInit = true`; Vite HMR from other sessions can reset the capture page. Node must be v26 (`export PATH=/opt/homebrew/bin:$PATH`).
- Tax rates 14 to 16 percent are past the income peak by design; only 4 to 13 percent are real income choices, and 4 percent is not a reliable growth win.

## 3. Verification
After merging `main` (PR #147) into the branch: `npx tsc --noEmit` clean, `npm run build` ok (only the usual large-chunk warning), `npx vitest run --maxWorkers=2` 301 files / 3979 tests passed in 1049 s.
- Before merging `main` (PR #147) in: tsc clean, build ok, full suite 296 files / 3909 tests passed in 1097 s.
- Chunk-build A/B against base `608302d` (`node tools/perf/abCompare.mjs --base 608302d --runs 3 --passes 3`, medians): total 1208 ms base vs 1207 ms head, worst chunk 41 vs 37 ms, vertices 15,525,024 vs 15,535,923 (+0.07 percent). Standard night view: base 146 draw calls / 696,303 triangles, head 148 / 697,613 (measured with a frozen clock).
- Browser: 0 console errors in the review sessions and in the final capture runs. Final shots (downtown day/night, bridges day/night, arts district, night market, fresh vs dry parks, airport day/night, fire response) were looked at.
- **Not checked:** tied-arch spans other than 11 tiles; cable-stayed hidden coplanar faces at 10+ tiles; the real Age III gate in the UI; the paired highway viaduct; LED shows at zoom 0.55; the real treasury effect of the funding sliders over a long run; ambulance standby for serious fires; airport tier-3 inspector text via a real click; Photo Mode hiding labels; dense multi-district label overlap; the blackout shot did not show a clear blackout, so blackout lighting was not re-captured after the final polish.

## 4. Open follow-ups (none started)
1. Proper path follower for emergency units in `src/sim/units.ts` (see Gotchas).
2. Buoy and bridge-cable square halos at night: chunk emissive in `bridges.ts` / `renderer3d.ts`.
3. Lighter turf patch beside the airport runway (an airport-lot lawn).
4. Lava turns white under a snowy Winter: needs a change in `materials3d.ts` `WX_SURFACE`.
5. Flat slabs at Alpine fjord heads and River Delta ponds; the cliff brush wedges look like the existing mesh.
6. Warm lamp cone on highway gantry signs (sign emissive went 2.5 to 2.32 but the cone was not changed).
7. Deviations to know about: `medic_cart` is reused for ambulances; the budget reuses the existing `taxPolicy`; E made a few out-of-brief hook edits; modular airport tier 3 and classic airports both get the noise and tech effects; the extra `lantern_string` district prop was kept on purpose.
- Do not touch the sessions and checkouts listed in `.claude/skills/land-change/SKILL.md` "Never touch".

## 5. How to run it
- In game: Blueprint tool (copy, then stamp), World/Save new-world picker for the map presets, Carve River / Make Beach / Soften Land under the sculpt tools, airport pieces in the build menu, click a district label with Inspect to rename, City Hall for the City Budget group.
- Land step: `land-change`.
