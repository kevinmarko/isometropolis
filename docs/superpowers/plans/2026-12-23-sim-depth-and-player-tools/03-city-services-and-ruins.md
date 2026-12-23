> Area spec for the plan in `../2026-12-23-sim-depth-and-player-tools.md`. It was written from a read-only check of
> `main` at 684caa3 on 2026-12-23. Line numbers move; search for the named function if one looks wrong.
> The throwaway probe scripts it mentions were not kept.

# Audit 3: Deathcare, homelessness, ruins and museums

Base: origin/main 684caa3. Read-only audit.

## Bottom line

All three areas are **already built** (commit `82a1804`, "Wave 3 simulation & gameplay depth"). No task should "build" them. The work is fixing a few real bugs, making two choices actually matter, and telling the player what to do. Performance is not a problem: on the showcase city (1,164 owned tiles) one deathcare pass took 0.16 ms and one homelessness pass 0.32 ms. **None of the tasks below needs Opus.**

**How checked:** read the code and UI; ran `deathcare`, `deathcareLifecycle`, `homelessness`, `districtHomelessness` and `supplyArchaeologyAerialDepth` tests (20/20 pass); wrote throwaway probes against the real sim. No browser playtest, so nothing here is a claim about how it looks on screen.

The showcase city has no cemetery, shelter or ruins (after 40 ticks), so it will not exercise any of this in a playtest. Build them by hand.

---

## 1. Deathcare and cemetery lifecycle

### What exists: Built

| Requested | Status | Evidence |
|---|---|---|
| Road access required | Done | `src/sim/deathcare.ts:33`, used at `:94` (cemetery) and `:117` (crematorium) |
| Hearses to plague and aging districts | Done | `src/sim/units.ts:4906-5100`: transfer, plague, aging, patrol |
| Transfer to Crematorium | Done | `deathcare.ts:321`; buttons `src/ui/hud.ts:3547-3582`; handlers `src/main.ts:4264-4300` |
| Consecrate as Memorial Park | Done | `deathcare.ts:378`; demolition blocked in `engine.ts` `canDemolish` |
| Player visibility | Done | City Hall card `src/ui/modals.ts:3505-3583`; inspector `hud.ts:3808-3853`; advisor `civAi.ts:6033-6064` |

Every "build this" claim in the request is out of date. Two nuances:
- The aging-district dispatch only works if the player has painted districts.
- Hearses are mostly flavour. The per-tick absorption does the work; a hearse trip removes one person from the backlog.

### Problems

1. **Hearses bury people in hidden plots. Confirmed by probe.** The hearse home test (`units.ts:4907-4916`) does not require the main tile of a multi-tile cemetery. With one full 2×2 cemetery, after 80 ticks the four cells held `[400, 34, -, -]` while the report said `400/400`. The hidden 34 are never counted, and are saved (`cu`).
2. **Rival towns never replace a full cemetery before era 3. Confirmed by probe.** The AI counts full cemeteries as cemeteries (`civAi.ts` picks ~`6662-6681`). At era 2, population 300 and 700, status "crisis", it asked for nothing, so the penalty is permanent. At era 3 it asks for a crematorium.
3. **The yearly cremation figure is 8× too low. Confirmed.** `deathcare.ts:305` multiplies by 12, but a real pace year is 96 ticks. City Hall (`modals.ts:3545`) and the inspector (`hud.ts:3850`, which also falls back to `?? 48`) show 48/yr; the real rate is 384/yr. `deathsPerYear` (`:182`) has the same error but is not shown.
4. **Levels are unreachable.** Capacity scales with level (400 plots, 4 cremations per level, 60 shelter beds per level), and the build text says "per level". `upgradeServiceBuilding` (`engine.ts:4360-4375`) rejects all three buildings, and I found no other level-up path.
5. **Cemeteries fill very fast** (one level-1 cemetery, production pace, 1× speed):

| Population | Ticks to full | Real time |
|---|---|---|
| 120 | 1539 | 34.6 min |
| 450 | 405 | 9.1 min |
| 1000 | 183 | 4.1 min |
| 2000+ | 134 | 3.0 min, and it cannot keep up |

Bulldozing and rebuilding resets capacity at no penalty (`engine.ts` `destroyStructureAt`, ~`3390-3450`).

6. **Misleading help (code reading).** The advisor's Fix button proposes another building even when the real problem is no road or no power (`civAi.ts:6033-6064`, shelters too). The cemetery and crematorium placement label shows a service radius (`engine.ts:7647-7666`) that deathcare never uses.

### Tasks

**D1. One rule for where a hearse can go.** Size S, Sonnet.
- Files: `src/sim/deathcare.ts`, `src/sim/units.ts`, `src/sim/civAi.ts` (hearse spawn ~`8826-8845`), `src/__tests__/deathcareLifecycle.test.ts`.
- Interfaces: `export function isHearseHome(t: Tile | undefined, civId: number): boolean` (own, finished, main tile only; cemetery not consecrated and either transferring or with space; crematorium powered and watered). Use `cemeteryLotCapacity`, not a second copy of `400 *`. `stepDeathcareTick` clears `cemeteryUsed` on non-main cemetery cells. No save format change.
- Tests: `full 2x2 cemetery takes no burials in its other cells`; `hearse re-homes only to a main tile`; `town whose only cemetery is full spawns no hearse` (count spawns over N ticks); `old hidden burials are cleared on the first tick`.
- Risk: spawn and home rules **must change together**. If only the home rule tightens, a hearse spawns and despawns every tick, which resets the idle-unit scan throttle (`noteUnitSpawned`, `units.ts:2251`).

**D2. Rival towns replace full cemeteries.** Size S, Sonnet.
- Files: `src/sim/civAi.ts` (`createEmptyCounts`, `accumulateStructureCount` ~`4179`, picks ~`6662`), test.
- Interfaces: `CivStructureCounts.openCemeteries: number` (not consecrated and has space).
- Tests: `AI town with a full cemetery wants another at era 1`; `does not want one while plots remain`.
- Risk: changes rival build order, so seeded AI tests may shift. #212 edits the same function a few lines away (the `campsite` case).

**D3. Correct yearly figures.** Size S, Sonnet.
- Files: `deathcare.ts`, `hud.ts:3850`, `modals.ts:3545`, `deathcareLifecycle.test.ts`.
- Interfaces: add `'paceYearTicks'` to the optional `Pick<WorldContext, …>` of `stepDeathcareTick`; yearly figures = rate × `(paceYearTicks ?? 12)`. Remove the `?? 48` fallback.
- Tests: `level-1 crematorium reports 384 per year on a 96-tick year`; `deaths per year scales with the pace year`.
- Risk: none for saves.

**D4. Upgrade cemetery, crematorium and shelter.** Size M, Sonnet.
- Files: `src/sim/serviceCapacity.ts`, `src/sim/engine.ts:4360`, `src/ui/hud.ts:2979-2995`, new test.
- Interfaces: `export function isUpgradeableSocialFacility(st: StructureType): boolean`; reuse `serviceUpgradeCost` and `SERVICE_MAX_LEVEL` (4). `level` is already saved.
- Tests: `level 2 doubles cemetery plots`; `level 2 shelter has 120 beds`; `upgrade charges gold and refuses when short`; `level survives save and load`.
- Risk: balance. #212 changes one unrelated line of `hud.ts`.

**D5. Fix button offers the real remedy.** Size S, Sonnet.
- Files: `civAi.ts:6033-6064`, `engine.ts:7647-7666`, test.
- Interfaces: no signature change. `toolId` becomes the road, power or water tool when an existing facility lacks it. Drop the radius text for cemetery and crematorium.
- Tests: `roadless cemetery suggests a road`; `unpowered crematorium suggests power`; `cemetery placement label has no radius`.
- Risk: low.

---

## 2. Homelessness and shelters

### What exists: Built

| Requested | Status | Evidence |
|---|---|---|
| Uses district `housingPressurePct` and `tech_hub` / `resort_strip` | Done | `homelessness.ts:108-115`, `:164`, `:207-208`, `:278-290` |
| Shelter utility and radius rules | Done | `homelessness.ts:40`, `:144-147`, `:215`, `:273` |
| Loft apartments credited | Done | `homelessness.ts:153-159`, `loftRelief` |
| Rent Stabilization policy | Done, district-only | `src/sim/districts.ts:195-262`; UI `modals.ts:2600-2680`; tax cost `citySystems.ts:7392-7416` |

"Coordinate-hashed random spots" is out of date for painted districts (the hash is only a tie-break, `:340-349`). It is **still effectively true with no painted districts**: every tile scores the same default 30, so the hash decides.

### Problems

1. **With no districts, rents do not steer camps** (`homelessness.ts:278-290`). Code reading, high confidence.
2. **The advice cannot be followed.** The summary says "enable Rent Stabilization" (`:373`, `:383`), which only exists after painting a district (`modals.ts:2545-2557`). It says "add Loft Apartments", but lofts only come from "Adapt Old Building" (era 2+, an old enough building; `src/sim/cleanTech/adaptiveReuse.ts`). In a crisis it also replaces the "your shelter lacks road, water or power" message (`:365-373`).
3. **Tents stay on land that changes hands.** A camp is only cleared by its owner's pass. Probe: set a camp tile to unowned, run 20 ticks, camp remains. Real paths: war annexation (`warfare.ts:916-931`) and unowned land after territory recalculation (`civAi.ts:2957-2969`). Mechanism confirmed; how often it happens is not measured.
4. **Crisis level ignores city size** (`:369`, `:424-431`). 40 unsheltered is a "crisis" in a city of 500 or 20,000, and the happiness penalty is `unsheltered / 10`, capped at 15. The showcase (3,387 people, 92 homeless, 2.7%) reads "crisis".
5. Minor: `getInclusionaryTaxMult` (`neighborhoods.ts:933`) is only used by tests; the live formula is in `citySystems.ts`.

### Tasks

**H1. Clear tents when land changes owner.** Size S, Sonnet.
- Files: `src/sim/civAi.ts:2957-2969`, `src/sim/warfare.ts:916-931`, `src/__tests__/homelessness.test.ts`.
- Interfaces: none; set `hasEncampment = undefined` and mark dirty.
- Tests: `tents vanish from annexed land`; `tents vanish from land left unowned`.
- Risk: low. #212 also edits `civAi.ts`, elsewhere.

**H2. Camps follow local rents without districts.** Size S, Sonnet.
- Files: `src/sim/homelessness.ts` (`districtDisplacementScore`, demand weight `:207`), `districtHomelessness.test.ts`.
- Interfaces: none public. A tile with no district scores from `tile.landValue` (the small-district rule in `emergentTraits.ts` is `(LV-45) × 0.8`), clamped 0..100.
- Tests: `with no districts the first camp appears by the most expensive homes`; existing district-order tests still pass.
- Risk: determinism of camp positions changes.

**H3. Advice the player can follow.** Size S, Sonnet.
- Files: `homelessness.ts:363-385`, `hud.ts:3855-3885`, tests.
- Interfaces: none; summary depends on whether the city has districts and its era.
- Tests: `no districts: says to paint a district first`; `early-era town is not told to add lofts`; `crisis with offline shelters says they lack road, water or power`.
- Risk: none.

**H4. Judge the crisis by share of population** (only if the owner agrees, choice 3). Size S, Sonnet.
- Files: `homelessness.ts:369`, `:424-431`, tests.
- Interfaces: unchanged signatures.
- Tests: `10,000 people with 60 unsheltered is tight, not crisis`; `penalty is equal for equal shares in small and large cities`.
- Risk: happiness feeds elections.

---

## 3. Ruins, museums and relics

### What exists: Built

| Requested | Status | Evidence |
|---|---|---|
| Fund Dig vs Preserve Park | Done | `tourism.ts:779` (45 gold: relic and 15 lore), `:858` (30 gold); buttons `hud.ts:3583-3607` |
| Museum theme sets | Done | `tourism.ts:482` set bonus; curation UI `modals.ts:2875-3140` |
| Blockbuster exhibitions | Done, weak payoff | `events.ts:1460-1478`, payout `:1094` |
| Diplomatic relic swap | Done | `tourism.ts:901`; button `modals.ts:4176-4200` |

"Auto-excavated" is out of date for **territory claims** (the player is excluded, `civAi.ts:2965-2970`). It is **still true** for many other actions.

### Problems

1. **The choice can be bypassed, for free.** Painting a zone (`engine.ts:10869`), bulldozing and building over (`:7760`, `:10694`), subway (`:11396`), water pipe (`:11537`), tunnels (`:9009`, `:9426`), highway ramps (`highwayBuild.ts:184`) and town growth (`civAi.ts:2209-2210`, `:1949`) all hand over a relic. Probe: zoning gave a relic for 0 gold **and left the ruin standing**, so it could still be preserved. A dig costs 45 gold, so it is nearly pointless; its only edge is 15 lore and a relic theme biased toward your sets.
2. **Blockbusters barely matter.** The reward is gold only: up to about +13 gold, once every 55-85 ticks (`events.ts:66`, `:1002`, `:1094`). The 1.6× crowd is cut off by the venue's capacity, so it changes nothing from about 120 population. No tourism, happiness or mayor approval: `spectacles.ts:92` skips exhibitions.
3. **Relic swap is blind and can break a set.** The button shows only the fee and count; the game picks both relics (`tourism.ts:940-965`, UI passes no ids at `modals.ts:4744`). By reading the pick order: with a single slotted 2-of-a-kind pair, the fallback gives one of them away. Only 3-of-3 sets are protected.
4. **Preserve does not warn** that preserving an unexplored ruin buries its relic for good (`hud.ts:3606`).
5. **Ruins are hard to find.** A new map had 28, the nearest 16.5 tiles from the capital. Only a one-line curator advisor hint mentions them (`advisors.ts`).

### Tasks

**R1. Zoning and town growth leave unexplored ruins alone.** Size M, Sonnet.
- Files: `src/sim/tourism.ts`, `engine.ts:10866-10872`, `civAi.ts` (lot selection before `2196`, cleanup `1940-1950`), `src/__tests__/tourismArchaeology.test.ts`.
- Interfaces: `export function isUnexploredRuin(t: Pick<Tile,'structure'|'ruinKind'|'excavated'>): boolean`.
- Tests: `zoning over unexplored ruins leaves them and gives no relic`; `your town never grows over them`; `a rival still claims the relic`.
- Risk: the growth check must reject the whole lot at selection time; skipping the cell inside the stamp loop would leave half a building. Existing tests for bulldoze and subway salvage (`e2e_wave4_tier1` T1-A5-02, `tier5` T5-06) stay green.

**R2. Deliberate demolition loses the relic** (only if the owner agrees, choice 1). Size S, Sonnet.
- Files: the demolition and build sites in Problem 1 (`engine.ts`, `highwayBuild.ts`), `tourism.ts`, the two e2e tests above.
- Interfaces: `export function destroyUnexploredRuin(ctx, civ, tile): void` (chronicle: "whatever was buried here is lost"). Rivals keep excavating.
- Tests: `bulldozing unexplored ruins gives the player no relic and says so`.
- Risk: rule change; do after R1 and R3.

**R3. Tell the player about ruins.** Size S, Sonnet.
- Files: `src/ui/problemsModel.ts` (or `advisors.ts`), `citySystems.ts` owned-tile pass, `hud.ts:3606`, test.
- Interfaces: `Civilization.unexploredRuins?: Coord[]`, derived, not saved, filled during an existing scan (no new map walk).
- Tests: `a ruin on your land is listed with a jump button`; `it goes after Dig or Preserve`; `Preserve on an unexplored ruin says the relic stays buried`.
- Risk: keep tick cost flat. #212 edits `citySystems.ts` in other places.

**R4. Blockbusters boost tourism and mood.** Size M, Sonnet. **Start after #212 merges.**
- Files: `src/types.ts`, `src/sim/spectacles.ts`, `src/sim/events.ts` (~`1067`), test.
- Interfaces: `SpectacleAfterglow.kind: SpectacleKindId | 'exhibition'`; `export const BLOCKBUSTER_PAYOFF: SpectaclePayoffDef` (suggest tourism 15, mood 3, approval 3, 14 ticks); `grantSpectacleAfterglow` accepts `'exhibition'`.
- Tests: `blockbuster leaves a tourism and mood afterglow`; `ordinary exhibition does not`; `afterglow survives save and load`.
- Risk: #212 changes this function to `kind: SpectacleKindId | null` and the call to `spectacleIdOf(ev)`. The loader keeps any string kind (`engine.ts:13299-13303`), so saves are safe.

**R5. Show and choose the swap.** Size M, Sonnet.
- Files: `tourism.ts`, `engine.ts:5954`, `modals.ts:4176-4200` and `:4741`, `supplyArchaeologyAerialDepth.test.ts`.
- Interfaces: `export function previewRelicSwap(ctx, civId, targetCivId, giveId?, takeId?): { ok: true; given: ArchaeologicalArtifact; received: ArchaeologicalArtifact } | { ok: false; reason: string }`, used by `swapRelicWithCiv` too. The automatic pick never takes from an active set.
- Tests: `preview names the relics the swap then moves`; `preview changes nothing`; `automatic pick never breaks a 2-of-3 set`.
- Risk: low.

---

## Ranking (player value against effort and risk)

1. **D1** hidden burials (real bug, small)
2. **R1** zoning no longer skips the choice
3. **D3** wrong yearly figure (trivial)
4. **D4** upgrades (answers the fast fill)
5. **D2** rival towns stuck in crisis
6. **H3** advice that can be followed
7. **R5** relic swap preview
8. **R3** finding ruins
9. **R4** blockbuster payoff (waits for #212)
10. **H2**, **H1**, **D5**
11. **R2**, **H4** (need an owner decision)

## Open PRs

- **#212** touches `civAi.ts`, `engine.ts`, `citySystems.ts`, `hud.ts`, `types.ts`, `tourism.ts`, `events.ts`, `spectacles.ts`. It does not touch `deathcare.ts` or `homelessness.ts`. Only R4 has a real dependency. Append any new `StructureType` after `naturist_camp`. It also changes park lists in `neighborhoods.ts`, which affects nothing here.
- **#213** is rendering only; no overlap seen.

## Splitting the work

`civAi.ts` is edited by D1, D2, D5, H1 and R1, `engine.ts` by D4, D5, R1, R2 and R5, and `hud.ts` by D3, D4, H3 and R3. Give each area to one agent and merge in sequence; do not run these tasks in parallel on the same file.

## Choices for the owner

1. **Should building over unexplored ruins still hand you the relic?** Recommended: no. Zoning and growth leave ruins alone (R1); bulldozing or building over them destroys the relic with a warning (R2). Otherwise Fund Dig stays pointless.
2. **How long should a cemetery last, and can you bulldoze a used one?** Recommended: raise base plots from 400 to about 1,200 (roughly 12 minutes instead of 4 at 1,000 people), add upgrades (D4), and require Transfer or Consecrate before demolishing one with burials.
3. **Is homelessness a crisis by headcount or by share?** Recommended: share (4% or more).
4. **Should hearses really carry the dead, so traffic and distance limit capacity?** Recommended: no. Units move per frame, so burial throughput would depend on frame rate and speed. Keep them as visible flavour.
