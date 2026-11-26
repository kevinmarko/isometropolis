# PR #22 review: Gameplay Wave 2 (peak-load grid crises, spatial supply chains, world tension pacing)

Merge commit `547780d` (parents `70ce991` main, `d17ab26` branch). Reviewed against `70ce991`. Line numbers are at `547780d`.

## Verdict

The code is mechanically sound. Nothing crashes, nothing goes NaN, the sim uses only the seeded RNG (no `Math.random` or `Date.now`), old saves load with sensible defaults (`dynamic_tension`, `balanced`), the merge with #13 dropped none of #13's code, and all 17 new tests pass. The problem is calibration. The new systems were tuned and tested on toy cities (population 32 to 56), but real civs reach 2,000 to 13,000. At that scale:

- Water pressure is "Low Pressure" for every civ on about 99% of ticks, and no realistic build fixes it.
- The showcase city is in permanent blackout.
- At high tension, invasions run back to back with a 3-tick gap between them.
- The computer civs from #13 cannot respond to the grid or the supply chain, so they just absorb the penalties.

There is also an exploit. The mythic war spoils are tracked in module-level `WeakSet`/`WeakMap` state, so they are paid again after every undo, redo or load. The sim cost is real too: each `evaluateCitySystems` call gets 6.5 to 13 ms slower, and it runs twice per tick, so a tick costs about 20 to 28 ms more (roughly +20 to 25%). Part of that cost is a Dijkstra pass whose result is thrown away.

I found nothing blocking. There are 6 should-fix and 10 nice-to-have findings.

## Findings (most severe first)

### F1. Water pressure is permanently "Low Pressure" at real population scale
- **Severity / category:** should-fix, bug (balance).
- **Where:** `src/sim/gridCrises.ts:317-366` (demand is `civ.population * waterDemandMult` at :331; supply is `22 + 26*aqueducts + 22*domes + 9*granaries + min(26, pipes*0.65)` at :324-330).
- **What goes wrong:** demand is in population units, which reach the thousands. Supply is in single "facility" units, roughly 50 to 150 for a normal city. The check switches on at population 28, so from early game on the ratio is 10 to 100 times over the 1.15 threshold.
  - Organic run (`living_pantheon`, seed 2026, 300 ticks): water was `low_pressure` on 298 to 299 of 300 ticks for all three civs.
  - Showcase run (100 ticks): `low_pressure` on 98 to 100% of ticks.
  - The showcase player (population 3,881) would need about 130 aqueducts to get back to "Pressurized".
  - Effect: a permanent -4 livability (`civAi.ts:2599-2604`) and a City Hall panel that tells the player to fix something they cannot fix. The tests only use populations of 32 to 56 (`gridCrises.test.ts:379, 425`), which is why they miss this.
- **Confidence:** confirmed (measured).
- **Fix:** put demand and supply in the same units. For example, base demand on serviced buildings or housing capacity, or scale supply per watered building. Then add a test on `createShowcaseMetropolis()` or a 200-tick organic world asserting that a city with normal service is "Pressurized" in spring.

### F2. The showcase opens in permanent blackout, and AI civs cannot respond to grid load
- **Severity / category:** should-fix, bug (balance and interaction with #13).
- **Where:** `src/sim/gridCrises.ts:213-312`, consumed at `civAi.ts:2034` (industry multiplier), `civAi.ts:2586-2599` (livability) and `civAi.ts:3635-3639` (health). AI build rules are at `civAi.ts:3182-3199`.
- **What goes wrong:**
  - **Showcase player.** The showcase has 1 power plant and 2 substations, which gives an effective cap of 130 MW. Demand is 430 to 510 MW, a load of 332 to 390%. In the PR that means `grid_blackout` on 100 of 100 ticks:
    - industry ×0.72,
    - health -5,
    - livability -14 (-18 with F1).
  - **Same load before the PR.** In base this load was shown in the HUD but had no gameplay effect.
  - **Emergency peaking does not fix it.** With peaking on, the load only drops to 283%, still a blackout.
  - **Computer civs.** They build power plants based on `poweredPct` (coverage) and building counts, never on load. They never build substations and never change `gridPriorityMode`. In the organic run, Sylvan spent 135 of 300 ticks in blackout and 79 in rolling brownouts, so industry ran at ×0.72 to 0.88 on 71% of ticks.
  - **Double-counting.** A civ with zero plants is now an automatic `grid_blackout` (`gridCrises.ts:221`). That stacks on top of the existing coverage-based unpowered penalties (`civAi.ts:3632`, the `missingUtility === 'power'` counts).
- **Confidence:** confirmed (measured, and AI rules read).
- **Fix:**
  - Calibrate the thresholds against the showcase's demand, or add plants to the showcase.
  - Teach `civAi` to add a power plant when `utilityPeakReport.powerLoadPct > 100`, and a substation at era 3 or later.
  - Don't apply the capacity-based blackout when the shortfall is already counted as unpowered buildings.

### F3. High tension gives back-to-back invasions with a 3-tick break; the first one hits on tick 3 of the showcase
- **Severity / category:** should-fix, bug (pacing, runaway loop).
- **Where:** `src/sim/worldTension.ts:411-438`.
- **What goes wrong:**
  - **The cooldown starts too early.** The cooldown (`cooldownTicks` 8, or 5 in mythic mode) is measured from the previous scout alert's arrival (`lastScoutResolvedTick`), not from when the invasion ended. A 60 to 100 tick invasion has long outlasted the cooldown by the time it is repelled. `justRepelledInvasion` only blocks the exact tick of the repel.
  - **No year gate.** `highTensionTrigger` (tier ≥ `armed_standoff`) has no `year >= 6` gate and no 54-tick cadence, both of which the old auto-spawn had.
  - **Positive feedback.** Repelling pays +65 Gold (more in mythic mode), which raises `goldExposure`. Tension therefore never falls after a win.
  - **Measured on the showcase,** 300 ticks with realtime stepping:
    - base: 1 invasion (starts t54);
    - PR: 4 invasions starting t3, t78, t139, t247 and ending t75, t136, t244, so a 3-tick gap each time, with an invasion active on 289 of 300 ticks.
  - **Old saves.** Any late-game save with high tension gets a scout alert on its first tick after loading.
- **Confidence:** confirmed (measured).
- **Fix:**
  - Set the cooldown when an invasion ends (in the repel branch of `stepInvasionsTick`), and make it substantial, for example 24 to 54 ticks.
  - Keep the `year >= 6` gate for the high-tension trigger.
  - Store the cooldown tick on `WorldState`, not in a module `WeakMap`, so it survives save and load (see F4).

### F4. Mythic war spoils are paid again after every undo, redo or load
- **Severity / category:** should-fix, bug (exploit, determinism).
- **Where:** `src/sim/warfare.ts:1250` (module `WeakSet<InvasionEvent>`), used at `warfare.ts:1391-1412`. Related: `worldTension.ts:350` (module `WeakMap` cooldown).
- **What goes wrong:**
  - **Why it re-pays.** `restoreFromSnapshot` (used by undo, redo and load) clones every invasion (`engine.ts:5662`). The new objects are not in the `WeakSet`. So while a mythic invasion whose leader is dead is still active, the next tick pays +60 Gold and +35 Faith again.
  - **Probe result.** There was 1 award when the leader died, then +1 after `serialize`/`deserialize` plus a tick, then +3 after three snapshot-restore-plus-tick cycles (the same path `undo()` takes).
  - **Exploit loop.** A player can repeat build, undo, wait one tick for the rest of the invasion, which is often 60 or more ticks.
  - **Switching modes also pays.** Switching to Mythic Trials after a leader has died, or just before the last raider falls, also collects the bonus.
  - **Same problem with the cooldown.** The scout cooldown `WeakMap` is also lost on load, so a loaded save and a continuous run diverge.
- **Confidence:** confirmed (probe `rev-pr22/bench/probe.ts`).
- **Fix:** put `mythicSpoilsPaid: boolean` and the pacing mode at spawn on `InvasionEvent` itself, so they are serialised. Pay only if the invasion was spawned in mythic mode. Move `lastScoutResolvedTick` onto `WorldState` and into the snapshot.

### F5. Sim cost: about +20 to 28 ms per tick, including a Dijkstra pass whose result is thrown away
- **Severity / category:** should-fix, efficiency.
- **Where:**
  - `src/sim/citySystems.ts:3529` runs `evaluateSpatialSupplyChain` for every civ inside `evaluateCitySystems`. That function runs twice per tick (`civAi.ts:3430`, `civAi.ts:4186`) and again after every player edit or undo.
  - `src/sim/supplyChain.ts:1097-1122` is the wasted pass.
- **What goes wrong:**
  - **Per call.** For the same world state, `evaluateCitySystems` costs about +8.9 ms on the organic save and +13.2 ms on the showcase (table below). About 5 ms of that is the supply chain (its 4 multi-layer and 2 road Dijkstra runs over a 3 × 65,536-node graph, plus a maritime flood that is costly on the coast). The remainder is the new tile hints and the grid scan.
  - **Per tick.** With two calls per tick, plus three tension scans (F11), that is about +20 ms (organic) to +28 ms (showcase), roughly +20 to 25%.
  - **The wasted pass.** The `multiProducersStamp` Dijkstra at :1099 only decides `activeBufferHubs`. But the test at :1116 is `c < INF_COST || blockadedPorts.length === 0`, so when no port is blockaded (nearly always) every hub is accepted whatever `c` is. That is one of the four multi-layer runs wasted.
- **Confidence:** confirmed (measured and profiled).
- **Fix:**
  - Run the multi-producer Dijkstra only when `blockadedPorts.length > 0`.
  - Compute the supply-chain report once per tick (for example in the first `evaluateCitySystems` call of `stepCivilizationsTick`) and reuse it in the `reuseBorders` post-pass and in UI-triggered evaluations, or cache it behind a structure/traffic version stamp.

### F6. Emergency Peaking fuel never touches the treasury
- **Severity / category:** should-fix, bug (exploit).
- **Where:** `src/sim/civAi.ts:2127-2148`. The fuel is subtracted inside `baseNetGold`, which is then clamped by `Math.max(0.2, …)` at :2145.
- **What goes wrong:** the "burns emergency treasury fuel" cost can never push income below +0.2 per tick, and it never draws on banked gold. A civ whose net income is already below the fuel bill gets +38% capacity for free. For example, the showcase bill is 121 Gold per tick; any civ earning less than that pays only its income. This probe did not reach the floor because both test civs earn more than the bill (showcase charged 117.6 of 121; organic 7.0 of 8). The floor itself is clear from the code.
- **Confidence:** confirmed (code trace).
- **Fix:** subtract `peakingFuelCostGold` after the floor (from `civ.gold` directly). Optionally auto-revert to `balanced` when gold runs out.

### F7. "Peaceful City-Builder" still lets #13's AI declare war on the player, and AI wars feed invasion tension
- **Severity / category:** nice-to-have, improvement (interaction with #13).
- **Where:** `src/sim/aiRivalry.ts:698` (no `warfarePacingMode` check anywhere in aiRivalry) and `worldTension.ts:245-249, 262, 281`.
- **What goes wrong:**
  - **Peaceful mode.** In a 240-tick organic run there were 0 invasions, but Sylvan declared war on the player at t200, and its army marches as usual. Once that war exists (`warCount > 0`), the "≤20" peaceful cap on tension switches off.
  - **Dynamic mode.** Each #13 war adds +18 tension, so one rival war both sends an AI army and makes edge invasions more likely. Two war systems stack on the player.
  - The mode text says "explicit wars still work", so this may be intended, but a player who chose "peaceful" will be surprised.
- **Confidence:** confirmed (measured).
- **Fix:** skip declaring war on `chosenCivId` in aiRivalry while `warfarePacingMode === 'peaceful_builder'`, or reword the mode summary. Consider weighting AI wars less in `diplomaticFrictionFactor`.

### F8. Stockout drain depends on how often the city is evaluated, not on time
- **Severity / category:** nice-to-have, bug.
- **Where:** `src/sim/supplyChain.ts:1279-1324`.
- **What goes wrong:**
  - **Rate.** Every `evaluateCitySystems` call drops a stocked-out building's `retailStock` by 28 (floor 12). That is twice per tick, plus once per player edit or undo, so the drain rate depends on how busy the player is.
  - **Flicker.** If the stockout flickers (a jam threshold crossing), stock jumps back to at least 68 at once.
  - **Non-shops.** It also creates `retailStock` on banks, offices, stock exchanges and Grand Central, which never had it.
  - **Land value.** The -8 land value is harmless, because land value is recomputed from scratch each call.
- **Confidence:** confirmed (code trace).
- **Fix:** apply the drain and refill once per world tick (for example only when called from `stepCivilizationsTick`), and only to market, tavern or emporium.

### F9. HUD load shows thousands of percent when a civ has no plant
- **Severity / category:** nice-to-have, bug (display).
- **Where:** `src/sim/gridCrises.ts:215-217`.
- **What goes wrong:** when the cap is 0 and the power stage is active, the load is `demand / max(1, 0) * 100`. The probe showed **7280%** in the HUD's "Grid: …% load" and City Hall. Base showed 100%.
- **Confidence:** confirmed (probe).
- **Fix:** keep base's 100% (or clamp, or show "no generation") when `effectivePowerCap <= 0`.

### F10. A scout warning can stack a second concurrent invasion
- **Severity / category:** nice-to-have, bug.
- **Where:** `src/sim/worldTension.ts:386-407`, and `triggerInvasionEvent` (`warfare.ts:1252`), which never checks for an active invasion.
- **What goes wrong:** if the player starts a manual trial during the 2-tick warning, the arriving raid spawns as well.
- **Confidence:** plausible (read).
- **Fix:** on arrival, drop the alert (or delay it) if `getActiveInvasion(ctx)` is non-null.

### F11. World tension is evaluated three times per tick
- **Severity / category:** nice-to-have, efficiency.
- **Where:** `warfare.ts:1434`, `worldTension.ts:362` (immediately again), `engine.ts:2359`, plus `worldTension.ts:393` on arrival.
- **What goes wrong:** each call is a full 256×256 tile scan (0.6 to 0.7 ms), about 2 ms per tick in total.
- **Confidence:** confirmed.
- **Fix:** evaluate once per tick and pass the report down. The scan could also walk the player's owned-tile list from `evaluateCitySystems`.

### F12. Changing the pacing mode marks the whole map render-dirty
- **Severity / category:** nice-to-have, efficiency.
- **Where:** `src/sim/engine.ts:1026`.
- **What goes wrong:** `markAllRenderDirty()` makes the 3D renderer re-signature all 256 chunks, but nothing visual changes.
- **Confidence:** confirmed (read).
- **Fix:** remove the call.

### F13. The HUD "Supply" row shows a made-up stock level for non-retail buildings
- **Severity / category:** nice-to-have, bug (display).
- **Where:** `src/ui/hud.ts:1575-1580`.
- **What goes wrong:** `isSupplyChainStructure` includes farms, mines and factories. These have no `retailStock`, so they show "✅ Stocked (75%)" from the `?? 75` default. Shops show stock twice, here and in the "Waste / Crime / Stock" row.
- **Confidence:** confirmed (read).
- **Fix:** show the row only for `isStage3Commercial`, or show reachability instead of stock for producers.

### F14. Dead and duplicated code
- **Severity / category:** nice-to-have, improvement.
- **Where and what:**
  - `supplyChain.ts:796-800` has two identical branches, and the `seedLayer0CleanOnly` parameter is always `false`.
  - `civAi.ts:3636-3639` has a nested `Math.min(100, Math.min(100, …))`.
  - Clearing the peaceful-mode scout alert, with its chronicle text, is done in three places (`engine.ts:1013-1022`, `warfare.ts:1435-1446`, `worldTension.ts:373-384`).
  - `WorldState.WARFARE_PACING_DEFS/ORDER/TIER_DEFS` are static members only so the UI can reach them; `modals.ts` could import them from `worldTension.ts`, as it already does for `gridCrises.ts`.
  - The constructor's `evaluateWorldTension` (`engine.ts:544`) runs before the showcase is built, so the showcase shows Tension 0 until the first tick.
- **Confidence:** confirmed.
- **Fix:** delete or merge as described.

### F15. Missing tests for the risky paths
- **Severity / category:** nice-to-have, improvement.
- **What's missing:**
  - Water and grid status on a real-scale city (F1, F2).
  - Invasion cadence across a repel (F3).
  - Spoils across snapshot restore and serialise round-trips (F4).
  - AI behaviour under grid load (F2).
  - Peaceful mode versus AI rivalry (F7).
- **Fix:** add these alongside the fixes. The probes in `rev-pr22/` are a starting point.

### F16. Allocations per call in the supply chain
- **Severity / category:** nice-to-have, efficiency.
- **Where:** `supplyChain.ts:564-570, 1064-1137, 1174`.
- **What goes wrong:** each call (per civ, twice per tick) allocates 7+ arrays, 3 spreads, a `filter`, a `Set`, 4 closures and one object per commercial building. This is small next to F5, but it is GC churn every tick.
- **Confidence:** confirmed (read).
- **Fix:** hoist the closures to module functions that take a context object, and reuse module-level scratch arrays, as the typed buffers already do.

## What I checked and found clean
- **Determinism.** No `Math.random`, `Date.now` or `performance.now` in the sim diff. Scout kind uses `ctx.rng()`. Stamp-buffer reuse in `supplyChain.ts` does not affect results. The only problem is the module state in F4.
- **Save and load.** A base save at tick 300 loads in the PR: pacing defaults to `dynamic_tension`, grid policy to `balanced`, and tension is recomputed. The new fields go through `toSnapshot`, `serialize` and `restoreFromSnapshot`. `tile.stockout` is not saved, but it is re-derived on load.
- **Integer and NaN safety.** Every new ratio has a `max(1, …)` guard and every multiplier is clamped. I saw no NaN in reports over 300 ticks.
- **Merge with #13.** The only deleted lines are the ones the PR replaced. aiRivalry, highwayBuild, rivalNews, town founding, the farm cap and the service plaza code are untouched.
- **UI.**
  - Every interpolated string (district names, labels, driver summary, scout direction and kind) goes through `esc()`, and news headlines are escaped at render time (`hud.ts:572`).
  - The grid policy buttons use the existing delegated listener.
  - The pacing buttons bind fresh listeners on nodes that are replaced on each render, so nothing leaks.
  - The modals render on open and on user actions, not every tick.

## Measurements

Node 26 via `vite-node` in my own detached worktrees `rev-pr22/wt-base` (70ce991) and `rev-pr22/wt-pr` (547780d), one process at a time under `nice`. The machine's load average was 5 to 7, so absolute times are inflated; medians are given.

| What | Base 70ce991 | PR 547780d | Delta |
|---|---|---|---|
| `evaluateCitySystems(reuseBorders)`, organic save (seed 2026, tick 300), median of 15 | 22.1 ms | 31.0 ms | +8.9 ms (+40%) |
| Same, CPU-profile inclusive per call (30 calls) | 24.9 ms | 31.4 ms | +6.5 ms, of which `evaluateSpatialSupplyChain` 4.9 ms |
| `evaluateCitySystems(reuseBorders)`, showcase tick 0, median of 15 | 25.0 ms | 38.2 ms | +13.2 ms (+53%) |
| `stepWorldTick` median, 30 ticks from the organic save (worlds diverge) | 105 ms | 132 ms | +27 ms |
| `stepWorldTick` median, 20 ticks from showcase tick 0 (worlds diverge, noisy) | 123 ms | 169 ms | +46 ms |
| `evaluateSpatialSupplyChain` per civ, hinted (showcase after 100 ticks) | n/a | player 4.6 ms, AI 0.8 / 0.55 ms | n/a |
| Same, organic after 300 ticks | n/a | 0.4 / 1.2 / 1.3 ms | n/a |
| Unhinted fallback (City Hall when no report exists) | n/a | 3.8 to 7.7 ms per civ | n/a |
| `evaluateWorldTension` | n/a | 0.59 to 0.74 ms, ×3 per tick | about +2 ms per tick |
| Production JS bundle, raw / gzip | 2,586,346 / 784,578 B | 2,633,217 / 799,123 B | +46.9 kB / +14.5 kB |

Gameplay state counts (PR):

| Run | Water `low_pressure` | Grid | Tension |
|---|---|---|---|
| Organic 300 ticks | player 299/300, Azurea 298, Sylvan 298 | player blackout 77, brownout 11; Azurea blackout 37; Sylvan blackout 135, brownout 79 | serene 199, border friction 101 |
| Showcase 100 ticks | player 100/100, AI 98 | player blackout 100/100 (load 332 to 390%) | armed standoff 39, flashpoint 61 |

Spatial supply multiplier on the organic run: player 1.06, Azurea 0.84 to 0.98, Sylvan 0.86 to 1.04.

Probes:

| Probe | Result |
|---|---|
| Invasion cadence, showcase, 300 ticks with `stepRealtime(1.35)` | Base: 1 invasion from t54. PR: 4 invasions, gaps of 3 ticks, active on 289/300 ticks. |
| Peaceful builder, organic, 240 ticks | 0 invasions; Sylvan declared war on the player at t200. |
| Mythic spoils | 1 award at the leader's death; +1 after save and load; +3 after 3 snapshot-restore cycles. |
| Zero-plant era-3 civ | `powerLoadPct` = 7280. |
| PR tests | `gridCrises`, `spatialSupplyChain` and `worldTensionPacing` pass (17 tests). Each was run alone with `--maxWorkers=1`. |

Scripts are in `rev-pr22/bench/` (`bench.ts`, `micro.ts`, `cadence.ts`, `probe.ts`, `probe2.ts`, `prof_driver.ts`, `prof.mjs`). They were run from inside each worktree as `zz_*.ts`. Both worktrees were removed after the run.

## Resolution (warfare pacing fix, branch worktree-agent-a4cdc58fd5bb5d11b)

Fixed F3: the post-invasion cooldown now counts from the repel (`lastInvasionEndTick`, set in `stepInvasionsTick`) and scales by tier and mode (dynamic 60/48/36 ticks, mythic x0.6). A grace period blocks tension-triggered scouting before tick 54 (dynamic) or 24 (mythic), as a local constant `TENSION_RAID_GRACE_TICKS`, separate from PR #13's AI grace.
Fixed F4: `spoilsAwarded` now lives on `InvasionEvent` and is serialized. Legacy saves default to "awarded" when the leader is already dead. Non-Mythic leader kills forfeit the bounty, so switching mode afterwards doesn't pay. `lastScoutResolvedTick` is persisted on the world.
Fixed F11: tension is computed once per tick in `stepInvasionsTick` and passed to `stepScoutAndTensionTick`; the post-diplomacy call in engine.ts is removed (diplomacy changes show one tick later).
Also fixed: a pending alert with auto-spawn off is now stood down instead of freezing, and Peaceful switch uses its own message.
Not touched: F10 (stacking alert), F12 and other findings outside this scope. Existing `worldTensionPacing.test.ts` tests now set `totalTicks = 60` before expecting a tick-1 scout, because of the grace period.

## Resolution (grid & water balance fix, branch worktree-agent-af7bf3441f34395b7, commit 1bd8ea4)
Fixed F1: water supply is now in residents, like demand. The sources are 1,200 per town (wells), 1,500 per aqueduct, 900 per dome, 300 per granary, and up to 1,500 from water mains, all times the Utilities budget. The thresholds are unchanged.
Fixed F2 (scale): Power Works output scales with era through `powerPlantCapacityMw`: 57, 95, 185, 315 and 521 MW for eras 1 to 5. Era 1 is unchanged. The old formula was a flat 45 + 12×era.
Fixed F6: fuel is billed only when demand is above the buffered capacity, and only if `civ.gold` can pay; otherwise there is no +38% boost. `computeRawYields` (civAi.ts) now subtracts it after the +0.2 income floor. This is the only civAi change.
Fixed F9: with no generation, the load shows 100%.
Measured over 300 ticks, single worker, with the day clock advanced; counts are before → after:

| Run | Grid | Water |
|---|---|---|
| Showcase, player | blackout 300 → nominal 178, peaking strain 100, rolling brownouts 22 (21 of them on Winter nights) | Low Pressure 300 → pressurized 300 |
| Showcase, AIs | blackout 45 / 58 → 42 / 42 | Low Pressure 298 / 298 → 0 to 7, plus Summer drawdown 12 to 14 |
| Organic (seed 2026), player | blackout 79 → 83 | Low Pressure 299 → 0 |
| Organic (seed 2026), AIs | blackout 69 / 52 → 66 / 63 | Low Pressure 298 / 298 → 10 / 1, plus Summer drawdown 15 / 17 |

Every remaining blackout is a zero-plant window. Civs reach era 3 or later at about 200 residents by tick 5 to 15, and their first Power Works only arrives around tick 70 to 90. Once a civ has a plant, its load runs at 10 to 35%.
Not done: the F2 AI items (react to load, build substations) and the zero-plant double-count. Both need civAi build-order or livability changes, and PR #13's fix agent owns that file.
Tests: added `gridCrisesScale.test.ts` (2 tests) and a peaking and treasury test. The `gridCrises.test.ts` fixtures move to real scale: the era-3 grid grows from 16 to 41 lots, and the water town from 32–44 to 1,400–2,400 residents.

## Resolution (F5, F16: sim cost)

Branch `worktree-agent-a81d409351d41ee99`, commit `3237885`. Changed `src/sim/supplyChain.ts` and the unowned-rail collection in `src/sim/citySystems.ts`. Added a test file and one `HEAVY_TESTS` line in `vitest.config.ts`. Results are bit-identical to the PR #22 algorithm.

- **F5, fixed.**
  - The wasted multi-producer Dijkstra now runs only when a port is blockaded.
  - The raw, road, full and bypass searches run only when a query needs them. The bypass search stops at the jam threshold.
  - Tile freight predicates are cached once per call, and each shop's access lists are collected once.
  - In citySystems, the unowned-rail check reads `structure` once (about −0.7 ms per call).
  - Not done: the "once per tick" reuse. It would change the F8 stockout drain, so the results would no longer be identical.
- **F16, fixed.** A reused scratch object replaces the per-call closures, spreads and `filter()` calls.
- **Equivalence test.** `spatialSupplyChainOracle.test.ts` compares every call against a copy of the old function (`support/supplyChainOracle.ts`). It covers a 24-tick showcase run, a 110-tick organic run, seeded fuzzing and 160 random synthetic cities.

**Supply chain alone, per `evaluateCitySystems` call (sum over civs):**

| World | Before | After |
|---|---|---|
| Showcase t0 | 4.2 ms | 1.5 ms |
| Showcase t200 | 6.7 ms | 2.4–2.6 ms |
| Organic t200 | 2.1 ms | 1.0 ms |

**End to end**, one process, base (70ce991) / PR / fixed run interleaved, 60 ticks each:

| World | `evaluateCitySystems` per call | Tick mean |
|---|---|---|
| Organic t200 | 22.0 / 28.1 / 24.9 ms | 107.7 / 120.1 / 115.4 ms (+11.5% → +7.2%) |
| Showcase t200 | 36.0 / 43.8 / 39.4 ms | 115.9 / 140.4 / 129.4 ms (+21% → +12%) |
| Showcase t0 | 21.8 / 28.3 / 25.0 ms | 90.2 / 103.7 / 103.4 ms |

The base world diverges from the PR worlds (the PR has invasions from t3), so the tick deltas are approximate.

**What is left versus base.** The target of about 5% is met on organic only after counting systems I don't own; it is missed on the showcase.
- **Mine (supply chain):** 1–2.5 ms per call, ×2 per tick. Most of it is the coastal barge flood, which every multi-modal search repeats.
- **Mine (collection):** about 0.7 ms per call for the unowned-tile collection and stockout clear.
- **Not mine:**
  - invasions (about 1.2 ms per tick on the showcase),
  - world tension (F11, about 1.7 ms per tick),
  - grid crises (about 0.2 ms per call).
