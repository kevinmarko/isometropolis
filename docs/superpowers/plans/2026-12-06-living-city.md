# Living City Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Stop roads changing by themselves, make the event banner dismissible and top-right, make zoned industrial build what the city needs, and make businesses fail, areas decay, people leave and neighbourhoods renew, all visibly.

**Architecture:** One new saved tile stamp (`vacantSince`) carries "closed". Vacancy zeroes a building's jobs or housing through existing capacity functions, so population, jobs and tax follow without a per-tile occupancy array. The industrial picker reads a per-tick needs budget and only changes weights, never validity or rng draws. The renderer keys the boarded-up look on `vacantSince` / `missingUtility` through one shared helper.

**Tech Stack:** TypeScript, Vite, three@0.170, vitest.

**Spec:** `docs/superpowers/specs/2026-12-06-living-city-design.md` (read it, including "Advisor review"). Repo rules: `CLAUDE.md`.

## Global Constraints

- Agents never run dev servers or the full test suite; run only the single test files named in the task plus `npx tsc --noEmit`. The lead runs `npm test`, `npm run build` and the playtest.
- Agents edit only the files their task names, never commit, stash, checkout or reset. The lead commits.
- No new `ctx.rng()` calls and no changed draw order in existing paths; new random rolls are hashed from tile and `ctx.totalTicks` (see `tileTierRoll`, `civAi.ts` ~1622).
- Tick rules count `ctx.totalTicks`; years use the pace clock (`paceYear`), never `ctx.year`.
- No per-object meshes; keep merged-batch rendering. No whole-map scan added to the macro tick; no new `recalculatePopAndCap` call; no `WeakMap` strain state (state lives on the tile).
- New player text is plain language: what is wrong and what to build.
- A test file over ~8 s goes in `HEAVY_TESTS` in `vitest.config.ts`.

## Review Focus

- Heavy traffic on the player's roads changes no road style, with `autoBuild` on or off.
- A 12-lot industrial drag in a low-food city does not become 12 granaries (budget cap).
- Granaries and warehouses are not redeveloped away once the shortage clears (validity stays static).
- Vacancy never exceeds the zone cap (~8%) over a seeded multi-year run, and a vacant lot does not flicker open and closed.
- A game saved with vacant buildings loads identically (packed and full save), and old saves load with none vacant.
- When unemployment is high only the worst-off homes look abandoned, not the whole city.

---

## Wave 1 (parallel, disjoint files)

### Task 1: Roads never change by themselves

**Files:** Modify `src/sim/civAi.ts` (traffic auto-widening, ~5258-5306), `src/sim/citySystems.ts` (`linkDisconnectedRoadIslands` ~1887, `connectSiteToRoadNetwork` ~1540). Create `src/__tests__/roadStability.test.ts`.

**Interfaces:** Produces: no API change.

- [ ] **Step 1: Write failing tests** in `roadStability.test.ts`: (a) `roads keep structure, style and level across serialize/deserialize` over a world with every `RoadStyle`, levels 1-4; (b) `heavy traffic never restyles the player's roads`: force `trafficLoad = 95` on level-2/3 player road tiles with stone and gold plentiful, era 3, tick 200 times, assert every `roadStyle` and `level` is unchanged; (c) `link roads never copy a highway style`: an island next to a `highway` tile, after `linkDisconnectedRoadIslands`, new tiles are not `highway` or `highway_elevated`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/roadStability.test.ts`. Expected: (b) and (c) FAIL.
- [ ] **Step 3: In `civAi.ts` widening**, skip tiles where `t.ownerCivId === ctx.chosenCivId`; for other civs never assign `highway` (cap at `avenue_4lane` / `bus_tram`).
- [ ] **Step 4: In `citySystems.ts`**, the style copied onto new link tiles maps `highway` and `highway_elevated` to `cobble` (street).
- [ ] **Step 5: Run** the test file and `npx tsc --noEmit`. Expected: PASS, no type errors.

### Task 2: Event banner top-right with a dismiss button

**Files:** Modify `src/ui/eventsView.ts` (`eventBannerHtml`), `src/ui/hud.ts` (`updateEventBanner` ~1091, add `dismissedEventIds`), `src/style.css` (`.event-banner-host` ~3726), `src/ui/modals.ts` (click handler ~393). Create `src/__tests__/eventBannerDismiss.test.ts`.

**Interfaces:** Produces: `eventBannerHtml(events, civId, dismissedIds?: ReadonlySet<number>): string` (dismissed events are skipped, so `+N more` counts only undismissed). Dismiss button carries `data-event-dismiss="<id>"`.

- [ ] **Step 1: Write failing tests:** `banner contains a dismiss button with the event id`; `a dismissed event is not shown but the next event is`; `host is anchored top-right` (CSS text contains `right:` and not `left: 50%` for `.event-banner-host`); `dismissed ids clear when the world is replaced`.
- [ ] **Step 2: Run** the file; expected FAIL.
- [ ] **Step 3: Implement** the signature above; the × button stops propagation so it does not jump the camera; `HudView` keeps `dismissedEventIds` and clears it where `resetInvasionDismissal` is called on world replacement; CSS: `top: 58px; right: 12px; left: auto; transform: none`. Check it does not overlap other top-right HUD (`index.html` / `style.css`); adjust `top` if needed.
- [ ] **Step 4: Run** the file, `npx vitest run src/__tests__/cityEvents.test.ts --testTimeout=60000`, `npx tsc --noEmit`. Expected PASS.

### Task 3: Contract: `vacantSince`, `IndustrialNeeds`, `isAbandonedLook`

**Files:** Modify `src/types.ts` (`Tile.vacantSince?: number`, `IndustrialNeeds`), `src/sim/tileShape.ts` (list the field), `src/sim/engine.ts` (packed save extras, following `falloutUntil` ~9773 / 10005; full snapshot path). Create `src/sim/vacancy.ts`, `src/__tests__/vacantSave.test.ts`.

**Interfaces:** Produces (later tasks rely on these exact names):
- `Tile.vacantSince?: number` (a `ctx.totalTicks` stamp; undefined = occupied).
- `interface IndustrialNeeds { granaries: number; warehouses: number; goodsMakers: number }` in `types.ts`.
- `isVacant(t: Tile): boolean`, `isAbandonedLook(t: Tile): boolean` (true when vacant, or `missingUtility` road/job, or plague: the existing conditions at `buildings3d.ts` ~239), `VACANCY_MIN_TICKS = 48`, `VACANT_SHARE_CAP = 0.08` in `src/sim/vacancy.ts`.

- [ ] **Step 1: Write failing tests:** `vacantSince survives packed serialize/deserialize`; `survives a full snapshot round trip`; `an old save without the field loads with no vacant tiles`; `isAbandonedLook is true for vacant and false for occupied`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/vacantSave.test.ts`; expected FAIL.
- [ ] **Step 3: Implement** the field, type, packed save (extras key only when set) and `vacancy.ts` helpers.
- [ ] **Step 4: Run** the file and `npx tsc --noEmit`. Expected PASS (tileShape compile error disappears once listed).

---

## Wave 2 (after Wave 1 is committed; parallel, disjoint files)

### Task 4: Industrial zoning builds what the city needs (agent A, `civAi.ts`)

**Files:** Create `src/sim/industrialNeeds.ts`, `src/__tests__/industrialNeedsZoning.test.ts`. Modify `src/sim/civAi.ts` (`pickArchetypeForZone` 542-667, `isArchetypeValidForZoneTier` 674-730, `processZonesForCiv`, call site ~5552).

**Interfaces:** Consumes `IndustrialNeeds` (Task 3). Produces: `computeIndustrialNeeds(ctx: WorldContext, civ: Civilization, sys: CitySystemsReport): IndustrialNeeds` (pure, exported): `granaries = min(2, ceil(max(0, lowFoodMargin - netFood) / 2.5))` (granary adds +2.5 food), `warehouses = 1` when any district `cause === 'jammed_road'` or freight is congested, `goodsMakers` from `goodsDemanded - goodsProduced`. `pickArchetypeForZone(..., needs?: IndustrialNeeds)`; the demote call passes nothing.

- [ ] **Step 1: Write failing tests:** `computeIndustrialNeeds asks for granaries only when food is short, capped at 2`; `a low-food city with a zoned strip beside farms builds at least 1 and at most 2 granaries in a pass, and no forest lot becomes a granary`; `tilt is strong: with a need open, at least half of eligible lots in the pass take the needed building`; `with food high no extra granaries beyond baseline`; `granaries survive 20 ticks after food recovers`; `two seeded worlds produce identical structure grids`; `works with supply crises off`.
- [ ] **Step 2: Run**; expected FAIL.
- [ ] **Step 3: Implement.** Add `granary` to the tier 1-2 industrial pool (not `warehouse` at tier 1). In the picker, after tech, district and tier-1 terrain overrides, weight by the budget plus a radius-4 local scan (farms or industry with no granary, market or warehouse within 4.5 tiles). Spend the budget per pick; recompute per tick. Keep every existing `ctx.rng()` draw in place.
- [ ] **Step 4: Run** the file plus `rezoneZoneGrownLots` and `densityDemand` tests; `npx tsc --noEmit`. Expected PASS.

### Task 5: Vacancy, business turnover, renewal, emigration (same agent A, after Task 4)

**Files:** Modify `src/sim/civAi.ts` (zone pass: new vacant candidate list; `maxZoneUpgrades` ~1287 raised in gentrifying districts; `computeProjectedPopDelta` ~3413 emigration), `src/sim/desirability.ts` (close / reopen thresholds, reusing the `shouldDecline` margin ~487), `src/sim/vacancy.ts` (`closeCandidates`, share counting). Create `src/__tests__/vacancyTurnover.test.ts` (HEAVY).

**Interfaces:** Consumes Task 3 helpers. Produces: `shouldCloseBusiness(des: Desirability, tier, t: Tile, totalTicks: number): boolean` and `shouldReopenBusiness(...)`: close when score is below tier minimum minus 12 and share is under `VACANT_SHARE_CAP`; reopen only above the tier minimum and `totalTicks - vacantSince >= VACANCY_MIN_TICKS`; reopening stamps `builtYear`.

- [ ] **Step 1: Write failing tests:** `low-desirability shop closes (vacantSince set) and keeps its structure`; `closures per tick never exceed ceil(zoneBuildings/150)`; `vacant share never exceeds 8% over a 5-pace-year seeded run`; `no lot flips closed-open-closed inside 48 ticks`; `a vacant lot with unmet demand is replaced by a building that fills it`; `historic and under-1-year buildings never close`; `gentrifying district upgrades faster`; `poor city desirability produces slow net emigration and good desirability does not`; `AI civs do not collapse (population stays above 50% of start) over the same run`.
- [ ] **Step 2: Run**; expected FAIL.
- [ ] **Step 3: Implement** using a hashed roll (like `tileTierRoll`), a separate closure budget, the vacant-candidate list in the existing zone pass (no new scan), the replacement pick reading the per-tick `IndustrialNeeds`-style needs for commercial and industrial, and the emigration term gated on `desirability` only.
- [ ] **Step 4: Run** the file (`--testTimeout=60000`), Task 4's file, `npx tsc --noEmit`. Expected PASS.

### Task 6: Vacancy and the `job` flag in city systems (agent B)

**Files:** Modify `src/sim/serviceCapacity.ts` (`tileHousingCapacity` ~276: vacant home returns 0), `src/sim/citySystems.ts` (job count ~5392-5394: vacant shop or factory provides 0 jobs; `job` flag 5481-5506), `src/sim/neighborhoods.ts` (clear blight / stamp `builtYear` on rebuild, only if needed). Create `src/__tests__/vacancyCitySystems.test.ts`.

**Interfaces:** Consumes `isVacant` (Task 3). Produces: the `job` flag marks only the worst-off homes (lowest land value) using a 101-bucket land-value histogram over the existing job-check list, never a sort; exported helper `worstOffLandValueCutoff(values: number[], shareToFlag: number): number`.

- [ ] **Step 1: Write failing tests:** `a vacant home contributes zero housing capacity`; `a vacant shop contributes zero jobs`; `with high unemployment only the worst-off ~share of homes get the job flag, not all`; `worstOffLandValueCutoff matches a sorted reference on random data`.
- [ ] **Step 2: Run**; expected FAIL.
- [ ] **Step 3: Implement** as specified.
- [ ] **Step 4: Run** the file, `npx vitest run src/__tests__/simulation.test.ts --testTimeout=60000`, `npx tsc --noEmit`. Expected PASS.

### Task 7: The boarded-up look (agent C, render)

**Files:** Modify `src/render3d/buildings/buildings3d.ts` (~239), `src/render3d/buildings/civicExpansion.ts` (~367), `src/render3d/renderer3d.ts` (`tileSig` ~109-123, `isLotLit` ~709), `src/render3d/dynamic/pedestrians.ts` (~775). Create `src/__tests__/abandonedLook.test.ts`.

**Interfaces:** Consumes `isAbandonedLook` (Task 3). Raw `blightLevel` must not enter `tileSig`.

- [ ] **Step 1: Write failing tests:** `tileSig differs when vacantSince is set`; `tileSig does not change when only blightLevel drifts`; `isLotLit is false for a vacant building`; `all four call sites use isAbandonedLook` (grep-style assertion on source).
- [ ] **Step 2: Run**; expected FAIL.
- [ ] **Step 3: Replace** the duplicated conditions with `isAbandonedLook(t)`; call `markTileDirty` only on the transition (done in the sim side, Task 5).
- [ ] **Step 4: Run** the file and the existing render perf-budget test named in `docs/HANDOFF.md`; `npx tsc --noEmit`. Expected PASS.

### Task 8: Player text (agent D, `newsTicker.ts`, `modals.ts` inspector line)

**Files:** Modify `src/sim/newsTicker.ts` (~333), the building inspector in `src/ui/hud.ts`. Test `src/__tests__/livingCityText.test.ts`.

- [ ] **Step 1: Write failing tests:** a ticker line `Shops are closing in <district>: ...what to build` when closures exceed a threshold in a district; `Residents are leaving <district>` when emigration runs; inspector says `Closed: no customers nearby. Build ... ` for a vacant building and names a fix in plain language.
- [ ] **Step 2: Run**; FAIL. **Step 3: Implement.** **Step 4: Run** the file and `tsc`; PASS.

---

## Wave 3: verification (lead only)

- [ ] `npx tsc --noEmit && npm run build && npm test`; all green. Add new heavy files to `HEAVY_TESTS`.
- [ ] Seeded multi-year run: vacancy share, AI population, supply-chain percentage and food do not spiral; record numbers in `docs/features/living-city.md` (what the player sees, rates, API, tests).
- [ ] Playtest on port 5190 with the `playtest` skill: zone an industrial strip (granaries and warehouses appear), force a shop to starve (it boards up and is replaced), load a saved city and watch the roads, dismiss the event banner (`startCityEvent`), screenshot each.
- [ ] Update `docs/HANDOFF.md` status log; mark the PR ready.

## Self-Review

Spec coverage: roads (Task 1), banner (2), vacancy field and save (3), industrial needs (4), turnover, renewal, emigration (5), jobs and housing, job flag (6), look (7), text (8), verification (Wave 3). Type names are consistent across tasks (`vacantSince`, `IndustrialNeeds`, `isAbandonedLook`, `VACANCY_MIN_TICKS`, `VACANT_SHARE_CAP`). Open player defaults are recorded in the spec.
