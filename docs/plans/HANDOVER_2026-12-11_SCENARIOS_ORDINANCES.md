# Handover - Handcrafted Scenarios, Mayor's Council Ordinances & Chronicle Trends

**Date:** 2026-12-11
**State:** Ready for final full-suite run and PR on branch `feat/scenarios-ordinances` (6 commits on top of `5ffae68`, PR #141) in worktree `/Users/kevinlee/.gemini/antigravity/scratch/isometropolis/.claude/worktrees/scenarios-ordinances`. Not pushed, no PR opened yet. `~/Isometropolis` is untouched.

Read `docs/HANDOFF.md` first for the stack, verify commands, and rules; this file only covers this branch.

## 1. What shipped

### Five New Handcrafted Scenarios (`d69e923`, `6a110f3`)
- Added five playable scenarios to `SCENARIO_DEFS` (`src/sim/scenarios.ts`, bringing total to 9):
  1. **World's Fair Tourism Boom** (`worlds_fair_boom`): coastal festival & tourism push with visitor, hospitality, and landmark targets.
  2. **Zero-Car Transit Utopia** (`zero_car_utopia`): modal-shift challenge with optional Congestion Pricing bonus medal objective.
  3. **Historic Old-Town Preservation** (`historic_old_town`): starts with a seeded historic old town (`src/sim/scenarioSeeds.ts`); razing it fails, and enacting Historic Preservation lifts the medal.
  4. **Megacity Blackout Rescue** (`megacity_blackout`): starts dark and densely populated with grid crises enabled (`sustainYears: 2` hold period displayed as `Hold X/2 yrs` in `src/ui/hud.ts`).
  5. **Island Space Race** (`island_space_race`): archipelago tech/spaceport race.
- Reuses the 4 existing map presets (`src/sim/mapGen.ts`) with new seeds and sculpted starting districts (`src/sim/scenarioSeeds.ts`). Optional `bonus: true` objectives lift the earned medal (`bronze`/`silver`/`gold`) without blocking victory.
- `anyCongestionPricing` and `anyHistoricCharter` credit both district policies and the new citywide ordinances.
- Tests: `src/__tests__/scenariosNew.test.ts` (12 tests).

### Mayor's Council & Four New City Ordinances (`a16a740`, `6a110f3`)
- Extended `CityOrdinanceId` and `ORDINANCE_DEFS` (`src/types.ts`, `src/sim/citySystems.ts`) with four citywide ordinances toggled in City Hall (`index.html`, `src/ui/hud.ts`):
  - `congestion_pricing` (**Congestion Pricing**): boosts transit mode share and cordon road impedance in `src/sim/trafficSolver.ts` (`activeCongestionOrdByCiv`, acting as at least `'standard'` cordon tier across `tilePricingImpedance`, TAZ `cordonTier`, and `pairCordonTier`), shifts Ecologists `+5` and Commuters `-9` (`src/sim/factions.ts`).
  - `green_roof_mandate` (**Green Roof Mandate**): cuts city smog and boosts land appeal; Ecologists `+8`, Merchants `-3`.
  - `nightlife_24h` (**24-Hour Nightlife District**): raises commercial tax/night activity; Merchants `+8`, Clergy `-5`.
  - `historic_zone` (**Historic Preservation Zone**): protects standing non-ruin structures via `canRedevelopTile` and `finalizeBucketMetrics(..., citywideHistoric)` in `src/sim/neighborhoods.ts`, boosts heritage tourism; Clergy `+4`, Merchants `-3`.
- Added periodic Council ordinance dilemmas (`src/sim/councilOrdinances.ts`, `evaluateOrdinanceDilemma`, `ORDINANCE_DILEMMA_SPACING_YEARS`, `ORDINANCE_ENACT_COST`) wired into `WorldState.resolveCivicDilemma` (`src/sim/engine.ts`). Silent in a scenario's opening year.
- Tests: `src/__tests__/ordinances.test.ts` (13 tests).

### City Chronicle Trends Dashboard (`df8512f`, `6a110f3`)
- Added `WorldState.yearLedger` (1 `YearRecord` per completed pace year, capped at `YEAR_LEDGER_MAX = 40` in `src/sim/calendar.ts`) and `WorldState.yearEvents` (`YearEvent` markers for enacted ordinances, council decisions, and scenarios) — both optional in saves with safe old-save defaults (no `schemaRevision` bump).
- Added pure SVG dashboard renderer `src/ui/chronicleDashboard.ts` (`TREND_METRICS`, `renderTrendChart`, `renderTrendsPanel`, `trendsKey`) inside `#chronicle-popover` with `Log | Trends` tabs (`index.html`, `src/ui/hud.ts`, `src/style.css`).
- Director polish grouped same-year markers (`📜×2` with multi-line `<title>`), raised `PAD_T` to `16`, added `🏛 council` to the legend, and folded the newest event's year/text into `trendsKey`.
- Tests: `src/__tests__/chronicleDashboard.test.ts` (13 tests).

### 3D Ordinance Map Visuals (`5720f85`, `683605e`, `6a110f3`)
- Derived non-saved `Tile.ordLook` bitmask (`src/sim/ordinanceLooks.ts`: `ORD_LOOK.GREEN_ROOF | TOLL_CORDON | NEON | HERITAGE`) rebuilt during `evaluateCitySystems`, included in `tileSig` (`src/render3d/renderer3d.ts`) and `tileShape.ts`. Zero work when no look-ordinances are active.
- **Green Roof Mandate** (`src/render3d/buildings/kit.ts`): planted sedum roofs with walkways and shrubs on finished buildings (zero z-fight with roof clutter).
- **Congestion Pricing** (`src/render3d/roads/surfaceRoads.ts`, `emitTollGantry`): toll gantry frames + painted white carriageway threshold + true-hue steady teal sign (`e = 3.7`, dark when unpowered) at radial straight-street crossings on `CORDON_RADIUS = 9` (odd non-multiple of 4/5 so grid avenues do not sit on the cordon ring).
- **24-Hour Nightlife** & **Historic Preservation** (`src/render3d/buildings/ordinanceDressing.ts`, called from `src/render3d/buildings3d.ts`): steady true-hue neon fascias & blade signs (`e = 3.65..3.85`) on powered commercial lots; wrought-iron heritage lamps (`e = 2.85`, unlit when unpowered or damaged) on historic buildings.
- Tests: `src/__tests__/ordinanceVisuals.test.ts` (7 tests).

## 2. Guardrails (do not break)
- **Calendar clock guard:** `calendarClockGuard.test.ts` rejects `.year` / `.month` property accesses in `src/sim`, `src/ui`, `src/render*`, `main.ts`. Always use `paceYear` or `at` on ledger/event records.
- **Emissive bands (`materials3d.ts`):** `e` in `0.9..2.0` blends warm orange and flickers; `e = 3.2` decodes dim. Use `e = 3.65..3.85` for steady true-hue neon/signs and `e = 2.75..2.90` for warm street/heritage lamps. Unpowered/damaged/abandoned lots must emit zero emissive (`e = 0`).
- **Save compatibility:** `yearLedger`, `yearEvents`, and the 4 new `CityOrdinanceId` keys load cleanly from older saves without bumping `schemaRevision`. `Tile.ordLook` is derived, never saved.
- **Test fixtures:** Adding a `CityOrdinanceId` requires updating the 10 test fixture files that construct full `Record<CityOrdinanceId, boolean>` objects.

## 3. Verification
- **Ran after final commit `6a110f3`:**
  - `npx tsc --noEmit` — pass (0 errors).
  - `npm run build` — pass (`dist/assets/index-DDKQduVK.js`, 4.04s).
  - `npx vitest run --maxWorkers=2 src/__tests__/ordinanceVisuals.test.ts src/__tests__/ordinances.test.ts src/__tests__/scenariosNew.test.ts src/__tests__/chronicleDashboard.test.ts src/__tests__/factionsCouncil.test.ts src/__tests__/neighborhoodEvolution.test.ts src/__tests__/calendarClockGuard.test.ts src/__tests__/perfBudget.test.ts src/__tests__/buildingLod.test.ts` — 9 files, 78/78 tests passed (ordinanceVisuals 7/7 re-verified after the `CORDON_RADIUS = 9` radial crossing fix).
- **Playtest / visual check:** Verified Scenario pill, City Hall ordinance switches, Chronicle Trends tab, and all four 3D ordinance visuals in headless Chrome (`channel: 'chrome'`, Metal ANGLE) prior to the final `6a110f3` polish commit; screenshots saved in conversation artifacts (`scenario_pill.png`, `city_hall_ordinances.png`, `chronicle_trends.png`, `ord_*.png`).
- **Not checked:**
  - Full `npm test` suite (~250+ files) was not run after `6a110f3` to stay within session budget; run `npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2` before opening a PR. (Note: `simBalanceOverhaul.test.ts > Tier-2 zoning stability` was already failing on clean base `5ffae68`.)
  - Post-`6a110f3` re-capture of the refined radial toll gantries (`CORDON_RADIUS = 9`) and `e = 3.7` true-hue neon fascias in Chrome was not re-shot; do a quick `playtest` visual pass before merging.

## 4. Open follow-ups (none started)
1. **P2 Scenario balance & anti-exploit polish (`src/sim/scenarios.ts`):**
   - `historic_old_town`: track per-tile baseline IDs instead of raw count so players cannot demolish Old Town and stamp `historic` on random shacks elsewhere.
   - `megacity_blackout`: verify tick-0 brownout recovery pacing over a full simulated play-through.
   - `worlds_fair_boom`: add a mid-scenario Mayor's Council exhibition choice if desired.
2. **Sibling worktree / do not touch:**
   - Sibling worktree `.claude/worktrees/architecture-seasons` (`feat/architecture-seasons`) holds Group 2 (Architecture Catalog, 3 new themes, Seasonal Living World) — land independently or rebase cleanly after this PR merges.
   - Never touch `~/Isometropolis`, port 5189, `callingallships/*`, or `~/Isometropolis-perfbench`.

## 5. How to run and land it
- Start dev server inside this worktree (use a free port like `5191`, never `5189`): `npx vite --port 5191`.
- In game: **Scenarios** modal shows all 9 scenarios; **City Hall → Ordinances** toggles the 4 new ordinances; **Chronicle popover → Trends** shows the multi-year SVG charts.
- When ready to ship, run the full verify command (`npx tsc --noEmit && npm run build && npx vitest run --maxWorkers=2`) and follow `.claude/skills/land-change/SKILL.md`.
