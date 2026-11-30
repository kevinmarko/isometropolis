# Utilities Overhaul — Power, Water, Sewage & Trash

Status: **plan + scaffold landed; 4 parallel workstreams (A–D) in flight.** Lead: chief game dev session, 2026-11-30.

## 1. Why (what is wrong today)

| System | Today | Problem |
|---|---|---|
| Power | One `power_plant` type. MW depends only on the age (57 / 185 / 521). Coal, gas, solar and wind are only *looks*, picked by a hash in `registry.ts`. | No choice. A "solar farm" that you didn't pick still smokes (24 smog), and a solar plant at night works like a coal plant. |
| Water | `aqueduct` / water pipe tiles both **carry** water and **count as supply**. `gridCrises.scanCivUtilityBuffers` counts every finished aqueduct tile as a 1,500-resident source. | No pumps, towers or wells to build. A 20-tile aqueduct run supplies 30,000 people (a balance bug). Shoreline tiles water land for free. |
| Sewage | Not modelled. | Nothing to build, and no downside to a big city on a lake. |
| Trash | `wasteLoad` (0–100) builds up per tile (`civAi.ts` ~4530). Being inside a `recycling_center`'s radius (r 14) takes off 8 per tick. | Trash disappears into nowhere: no dump, no capacity, nothing fills up. Collection and disposal are the same thing. |

**Design goal (SimCity-style):** each utility is a **source → network → consumer** chain, has a **capacity** that a growing city outgrows, and offers **trade-offs** (cheap & dirty vs. clean & expensive) that change how you lay out the map.

## 2. The new buildings (12 new structures + 3 reworked)

Sizes are tiles. Ages: I = Dawn, II = Kingdoms, III = Metropolis. Numbers are starting values; each workstream tunes them and records the final ones here.

### Power ⚡ (workstream A)
| Structure | Tool | Size | Age | Output | Smog | Notes |
|---|---|---|---|---|---|---|
| `power_plant` → **Coal Power Plant** | `civ_power` | 1x1 | I | 57 / 185 / 521 MW (unchanged) | 24 r3 | Old saves keep working. Looks limited to gasworks/coal. |
| `gas_plant` | `civ_gas_plant` | 2x1 | II | — / 150 / 360 MW | 10 r3 | Burns gold as fuel every tick; can be throttled. |
| `wind_turbine` | `civ_wind_turbine` | 1x1 | II | 14 / 22 / 34 MW | 0 | ×1.35 on hills (elev 2), Winter ×1.2, Summer ×0.85. Small noise. |
| `solar_farm` | `civ_solar_farm` | 2x2 | III | 240 MW by day | 0 | **0 at night** (uses `nightMods`), Winter ×0.6. Makes the night peak a real puzzle. |
| `nuclear_plant` | `civ_nuclear_plant` | 3x3 | III | 1,600 MW | 0 | Expensive. With the *disasters* crisis on, a meltdown chance when HP < 40% or the Utilities budget < 70%: long-lived fallout pollution r10. |
| `incinerator` (see Trash) | | | | 25 / 45 MW | | Waste-to-energy: the power comes from `waste.ts`. |

### Water 💧 (workstream B)
Sources produce supply in **residents served** (the existing unit in `gridCrises.ts`). Pipes and aqueducts become **distribution only**.
| Structure | Tool | Size | Age | Supply | Placement | Notes |
|---|---|---|---|---|---|---|
| `water_well` | `civ_water_well` | 1x1 | I | 350 | anywhere on land | Halved when local pollution > 40. |
| `water_pump` | `civ_water_pump` | 1x1 | II | 2,500 | **must touch water** | Output × (1 − contamination of the water next to it). |
| `water_tower` | `civ_water_tower` | 1x1 | II | 0 | anywhere | **Pressure buffer** (+10% supply each, cap +40%, like substations) and spreads water r6. One per ~3,000 residents stops *summer drawdown*. |
| `water_treatment` | `civ_water_treatment` | 2x2 | III | 6,000 | must touch water | Ignores contamination. |
| `aqueduct` / pipe (existing) | `civ_aqueduct` | drag | I | **fix:** one network-wide spring of 1,500, plus 4 per tile capped at 1,500 | | Fixes the per-tile 1,500 bug without breaking Age I cities. |

### Sewage 🚽 (workstream B)
| Structure | Tool | Size | Age | Treats | Notes |
|---|---|---|---|---|---|
| `sewage_outfall` | `civ_sewage_outfall` | 1x1 | II | 3,000 residents | Must touch water. Dumps raw sewage: **contamination** on water tiles r8 (new tile field `waterContam`), which hurts pumps downstream, and −land value on the shore r3. |
| `sewage_plant` | `civ_sewage_plant` | 2x2 | III | 9,000 residents | Clean. Mild smell (smog 6 r2). |

Untreated sewage (Age II+, population ≥ 60, demand > capacity) costs health, lowers land value, and multiplies the plague chance. It does **not** stop buildings from growing (it is not a new `UtilityShortage`) because the growth rules are already crowded.

### Trash 🗑️ (workstream C)
Splits **collection** (coverage radius, as today) from **disposal** (tons per tick of capacity).
| Structure | Tool | Size | Age | Disposal | Notes |
|---|---|---|---|---|---|
| `landfill` | `civ_landfill` | 3x3 | I | 60 t/tick until full | Fills up (`landfillFill` 0–100%, saved). Smog 16 r4, −20 land value r5. When full it stops taking trash; bulldozing a full landfill leaves a meadow park. |
| `incinerator` | `civ_incinerator` | 2x2 | II | 90 t/tick | Smog 30 r4, gold upkeep, makes MW (feeds power). |
| `recycling_center` (existing) | `civ_sanitation` | 1x1 | II | 25 t/tick | Also cuts trash generated in its radius by 30%, and keeps the Wood/Stone reclaim. |

Each building makes trash as today (3, or 5 for factory/market). If disposal capacity is short, collected tiles only shrink by `8 × capacity/demand`, so the backlog shows up on the map and in the ledger. Garbage trucks (`sanitation_truck`) also leave from landfills and incinerators.

## 3. Architecture (how the code fits)

```
              src/sim/utilities/
 ┌───────────── power.ts  (A) ── isPowerSource, powerSourceCapacityMw, evaluatePower
 │              water.ts  (B) ── isWaterSource, waterSourceResidents, evaluateWaterAndSewage
 │              waste.ts  (C) ── evaluateWaste, incineratorMw, landfill fill
 │              ledger.ts (lead) ─ UtilityLedger builder + empty ledger
 │              hooks.ts  (lead) ─ collectUtilitySite / runUtilityHooks (the only calls citySystems makes)
 │              common.ts (lead) ─ type sets, isPowerSourceType, needsWaterIntake, touchesIntakeWater
 │
 ├─ citySystems.ts  calls the hooks (seeding BFS, capacity sums, ledger)
 ├─ gridCrises.ts   takes the summed supply instead of count × constant
 ├─ civAi.ts        AI build choices + per-tile trash tick (C)
 └─ civ.utilityLedger (types.ts: UtilityLedger)  ──►  UI (D): report panel, overlay picker, inspector
```

* **The contract between sim and UI is `UtilityLedger` in `src/types.ts`.** Sim workstreams fill their own section; D only reads it. Do not change its shape without telling the lead. *Adding* optional fields is fine.
* **Why a stub module per system?** Four agents editing `citySystems.ts` at once would conflict. The lead's scaffold already put a one-line call to each module's function in the shared files, so each workstream mostly edits its own new file.
* **Cross-module dependency:** power (A) gets incinerator MW by calling `incineratorMw()` from `waste.ts` (C). The scaffold stub returns a fixed 25/45 MW so A is never blocked.

## 4. Workstreams & file ownership

| | Owns (edit freely) | May touch (small, own hunks only) |
|---|---|---|
| **A Power** | `src/sim/utilities/power.ts`, new tests `src/__tests__/utilPower*.test.ts` | `citySystems.ts` (power seeding/pollution, `'power_plant'` sweeps), `gridCrises.ts` (power section), `disasters.ts` (meltdown), `civAi.ts` (AI power choice) |
| **B Water & Sewage** | `src/sim/utilities/water.ts`, tests `utilWater*.test.ts` | `citySystems.ts` (water seeding, contamination), `gridCrises.ts` (water section, aqueduct fix), `civAi.ts` (AI water/sewage, health), `neighborhoods.ts` |
| **C Trash** | `src/sim/utilities/waste.ts`, tests `utilWaste*.test.ts` | `civAi.ts` (trash tick ~4530, AI dump choice), `units.ts` (trucks), `citySystems.ts` (recycling coverage block ~3097), `engine.ts` (only the bulldoze-full-landfill → park rule) |
| **D Visuals & UI** | new `src/render3d/buildings/utilityPlants.ts`, `src/render/utilityOverlay.ts`, tests `utilVisual*.test.ts` / `utilUi*.test.ts` | `registry.ts`, `buildings3d.ts`, `hud.ts`, `modals.ts`, `main.ts`, `index.html`, `style.css`, `minimap.ts`, `undergroundRenderer.ts`, advisor text in `civAi.ts` (~3430), `showcaseCity.ts` (a few demo buildings) |

**Scaffold hook points (already wired — extend through your module, don't re-wire):**
* Power seeding: `isPowerSourceType(st)` replaced every `st === 'power_plant'` grid check in `citySystems.ts`.
* Power capacity: `basePowerCapacity = (acc.powerPlants × powerPlantCapacityMw(era) + acc.utilSourceMw) × budget`; `utilSourceMw` sums `power.ts powerSourceCapacityMw()` for every non-coal source.
* Water seeding: every `WATER_SOURCE_TYPES` tile seeds the `watered` BFS with radius `water.ts waterSourceSeedRadius()`.
* Water supply: `gridCrises.scanCivUtilityBuffers` adds `water.ts waterSourceResidents()` to `waterSupplyCap`.
* Trash collection: landfills & incinerators join `recyclingByCiv` (same coverage radius as recycling centres).
* Per-tick: `runUtilityHooks` → `tickPowerSources`, `tickWaterAndSewage`, `tickWaste` (each gets the civ's finished utility primaries), then `buildUtilityLedger`.
* Pollution / land value: the `switch` in `citySystems.ts` (search `Utilities overhaul (docs/features`) already has cases for gas_plant, incinerator, landfill, sewage_plant, sewage_outfall with the §2 numbers. **Tune the numbers in place; don't add a second stamping path.** A owns the gas line, B the sewage lines, C the landfill/incinerator lines.
* Road access: plants, pumps, treatment, sewage plant, landfill, incinerator are in `URBAN_ROAD_REQUIRED_STRUCTS`.

**Lead (done before the fan-out):** new structure/tool ids, defs, costs, footprints, placement rules (shore checks), toolbar "Utilities" category, tool→structure maps, packed save list, save fields `landfillFill` & `waterContam`, the `UtilityLedger` type, stub modules + hook calls, a scaffold test.

## 5. Acceptance criteria (per workstream)

* `npx tsc --noEmit && npm run build && npm test` is green (see `docs/HANDOFF.md`, Verify).
* New tests cover: each new building's sim effect; capacity math; a save/load round trip for any saved field; the AI building at least one of the new types in a long sim; and (D) every new 3D model passing the same checks as `powerVariety.test.ts` (finite, in-lot, dark when unlit, a night light when powered, a triangle budget).
* No existing test is deleted or skipped. A changed expectation needs a one-line reason in the test and in this doc.
* `perfBudget.test.ts` and `jitBytecodeBudget.test.ts` stay green. Any new per-tile work in `citySystems.ts` must be O(sources), not O(map) per source.
* Each workstream adds a "Results" subsection to §7 with final numbers and anything left open.

## 6. Risks
* **Balance drift in long showcase sims** (`*.showcase.test.ts`): the aqueduct fix and the sewage penalties change health and growth. B must run the showcase tests and tune them.
* **JIT budget:** `seedEmittersPass` sits under a V8 bytecode-size limit (see its comment). Put new logic in separate functions, not inline.
* **Overlap in `civAi.ts`:** A, B and C each add AI build rules. Keep each one in its own new function called from one line.

## 7. Results
_(each workstream appends here)_

### C — Trash results

Code: `src/sim/utilities/waste.ts` (all logic), small hunks in `civAi.ts` (trash tile tick, one `settleWaste` call, `pickAiWasteBuild`, truck spawn), `units.ts` (truck patrol), `citySystems.ts` (recycling coverage block, one reset line), `engine.ts` (`smite_clear`: full landfill -> park), `types.ts` (optional fields). Tests: `src/__tests__/utilWaste.test.ts` (HEAVY, ~35 s).

**How it works.** The per-tile trash tick (civAi) adds what each building makes to `civ.wasteGenAcc` (3 t, 5 t for factory / market, x0.7 inside a recycling centre's radius via the derived tile flag `recycleCoverage`) and, for covered tiles, to `civ.wasteColAcc`. `settleWaste(ctx)` runs once per world tick right after that loop and before the first `evaluateCitySystems`: it publishes `civ.wasteGeneratedPerTick` and `civ.wasteDemandPerTick`, sets `civ.wasteDisposalRatio = min(1, ledger.disposalCapPerTick / collected tons)` (one-tick lag: the tile tick reads last tick's ratio), fills landfills, and charges incinerator upkeep. `tickWaste` is intentionally a no-op: `evaluateCitySystems` (and so the hook) runs 2+ times per world tick, which would double-fill landfills.
* Covered tile: `wasteLoad -= 8 x ratio` and `+= generated x (1 - ratio)`. At ratio 1 it is exactly the old `-8`. Uncovered tiles are unchanged (`+3` / `+5`, now x1 as before).
* Landfills, incinerators and recycling centres make trash themselves (3 t each, as every building does), so a landfill + 30 houses is 93 t of demand.

**Final numbers**
| Item | Value |
|---|---|
| Disposal (t/tick, x Utilities budget) | landfill 60 (0 when full), incinerator 90, recycling 25 (unchanged) |
| Landfill lifetime | `LANDFILL_CAPACITY_TONS = 50,000` t = 100% (about 830 ticks, ~8.7 pace years at its full 60 t/tick). Tons are split between landfills in proportion to their capacity. At 100 the capacity drops to 0. |
| Recycling | -30% generation inside its radius (`RECYCLING_GENERATION_CUT`), Wood/Stone reclaim kept |
| Incinerator upkeep | `INCINERATOR_UPKEEP_GOLD = 3` gold per finished incinerator per tick, deducted in `settleWaste`; also in `civ.wasteUpkeepGoldPerTick` |
| Incinerator MW | 25 (Age I-II) / 45 (Age III), `incineratorMw` unchanged |
| Full landfill bulldozed (`smite_clear`) | a `park` on each of its 3x3 tiles (applied after the whole drag, so the new park is not bulldozed by the same drag); any landfill's `landfillFill` is cleared on bulldoze |
| Trucks | `sanitation_truck` spawn at landfills and incinerators too (cap `min(3, recycling + landfills + incinerators)`); they also patrol to them |
| AI | `pickAiWasteBuild` -> `waste.ts aiWasteBuildWanted`: a landfill when no landfill stands and trash backs up (backlog > 20 or demand > 0), more landfills (cap `1 + pop/160`) when demand > 90% of capacity or every landfill is >= 80% full; an incinerator from Age II (a landfill must exist; cap `1 + pop/420`) in the same conditions. |
| Pollution | unchanged: landfill smog 16 r4 / land value -20 r5, incinerator smog 30 r4 |

**For the lead to reconcile**
* `ledger.ts`: `buildUtilityLedger` still writes `waste.generatedPerTick = 0` (it overwrites the ledger after `tickWaste`). One line fixes it: `L.waste.generatedPerTick = civ.wasteGeneratedPerTick ?? 0;`. The UI can also read `civ.wasteGeneratedPerTick` / `civ.wasteDemandPerTick` / `civ.wasteDisposalRatio` / `civ.wasteUpkeepGoldPerTick` directly.
* Incinerator upkeep is charged by C (`settleWaste`). If A's `powerSourceFuelGold` also returns a fuel cost for `incinerator`, it would be charged twice: it should return 0 for it (the ledger's `fuelGoldPerTick` can add `civ.wasteUpkeepGoldPerTick` for display).
* New derived tile flag `recycleCoverage` (types.ts, `tileShape.ts`, `editHistory.ts` DERIVED_TILE_KEYS), set in the recycling coverage block of `citySystems.ts`.

**Left open**: the coverage radius is still `max(7, 14 x utilMult)` for all three site types; a landfill's smell and the land-value malus are not scaled by its fill; the AI places no incinerator to replace a full landfill in Age I (only another landfill).

### A — Power results

Code: `src/sim/utilities/power.ts` (all logic), one `case 'ruins'` in the `citySystems.ts` emitter switch (fallout), one AI line in `civAi.ts`, tests `utilPower.test.ts` + `utilPowerAiSim.test.ts` (heavy, ~15-25 s).

| Source | Final numbers |
|---|---|
| Coal `power_plant` | Unchanged (57 / 185 / 521 MW; still summed via `acc.powerPlants`). |
| Wind | 14 / 22 / 34 MW. Hill (elev >= 2) x1.35, Winter x1.2, Summer x0.85, plus a deterministic gust of +-6% (hash of tick>>2 and tile; no RNG). |
| Solar | 240 MW x (1 - `nightFactor`), so 0 at night and partial at dusk/dawn; Winter x0.6. |
| Gas | 0 / 150 / 360 MW. Fuel 0.6 gold per plant per tick in Age II, 1.0 in Age III. Output is 0 when `civ.gold` < one plant's fuel; the bill uses the same test. |
| Nuclear | 1600 MW, upkeep 2.5 gold per tick (gold never goes below 0). |
| Meltdown | Only with the `disasters` crisis on. Per plant per tick: 0.4% when HP < 40%, +0.25% when the Utilities budget mult < 0.7. The roll is a pure hash of (tick, tile), so `ctx.rng` is not advanced. The 3x3 becomes `ruins` (excavated) and the primary tile gets `falloutUntil = tick + 1500`. |
| Fallout | Pollution stamped by the ruins tile: radius 10, peak 70, fading linearly over 1500 ticks. Saved as tile field `falloutUntil` (engine extras key `fou`, also added to `tileShape.ts`). |
| AI (`pickAiPowerSource`) | Replaces the final `pick('power_plant', powerShort)`. Order: nuclear (Age III, gold >= 500, budget >= 85%, < 2), solar (Age III, gold >= 140, < 3), then gas (Age II+, gold >= 200, clean air) / wind (Age II+, < 4; first when avg pollution >= 14 or gold < 120), else coal. Never stacks a new plant while one is unfinished; kinds in `skip` fall through. New generators count in `stat.powerPlants`. The earlier Age II rescue line (`pick('power_plant', cpu && ... < 1)`) still builds coal first. |

Notes for the lead / open items:
* `evaluateCitySystems` runs many times per tick (placements, advisors, AI), so `tickPowerSources` guards on `ctx.totalTicks` with a module-level `WeakMap<Civilization, tick>` (not saved: at worst one double bill after a load). It does nothing at tick 0.
* Capacity is summed before the hook runs, so an unpaid gas plant is detected from `civ.gold` directly (same tick, no lag). With several gas plants and gold between one and N fuel bills, the last ones may be billed 0 while still producing for that tick.
* Meltdown logic lives in power.ts, not `disasters.ts` (no edit needed there). The gas pollution case (10 smog r3) is unchanged.
* Meltdown leaves `ruins`, which the AI/advisor excavation code ignores because `excavated = true`.


### D — Visuals & UI results

**3D models** (`src/render3d/buildings/utilityPlants.ts`, tests `src/__tests__/utilVisual.test.ts`). All 12 new types have their own model: gas plant (turbine hall, heat-recovery boiler, twin banded stacks, transformer yard), wind turbine (one tall tower, nacelle, three static blades), solar farm (rows of tilted PV tables, inverter cabin), nuclear plant (containment dome, turbine hall, two hyperboloid cooling towers with steam), water well (stone ring, timber roof), pump (pump house + intake pipe toward the shore side), water tower (tank on braced legs; timber with a cone roof before Age III, steel "mushroom" after), treatment works (clarifier basins with scraper bridges, filter beds), sewage outfall (valve house, pipe, stained headwall), sewage plant (settling tanks, digester domes), landfill (terraced mound, gas flares, gate, truck) and incinerator (tipping hall, boiler hall, flue house, one tall stack with steam). Footprints follow `getFixedMultiTileDims`; on a lot whose long axis is v the builder turns its frame by 90 degrees. Checks (finite, no degenerate or coplanar triangles, inside the lot, dark when unlit / derelict / damaged, a light with e >= 0.9 outside `detail()` in both the near and far LOD view when powered, a triangle budget) run for every type at every rotation, era 1/3/5, street, corner and water-side lots.
* **Landfill fill:** the mound height uses `lot.t.landfillFill` in 5 steps (`landfillFillBucket`, 0-5). `tileSig` in `renderer3d.ts` (one added line) folds in that bucket for landfill tiles, so a chunk rebuilds only when the step changes.
* **Registry:** `power_plant` (Coal) no longer picks wind / solar / gas-peaker looks; `ruralUtilityVariety.test.ts` expectation changed for that reason (era 4 and 5 now expect only the coal station look).

**UI** (reads only `civ.utilityLedger`; every field treated as possibly missing)
* **Utilities report** (`src/ui/utilityReport.ts`, HUD button "Utilities", dialog `#utilities-dialog` in `index.html`): tabs Power / Water / Sewage / Trash, each with a supply-vs-demand `<progress>` plus a status word (Covered / Tight / Short / No demand yet), key figures (fuel gold per tick, towers, contaminated pumps, untreated %, backlog) and a responsive table of the ledger's `sources` (structure label from `STRUCTURE_DEFS`, count, output). Trash also lists landfills with fill %. The panels refresh once a second while the dialog is open (a panel holding focus is not re-rendered).
* **Utility overlay** (`src/render/utilityOverlay.ts`): the existing Utilities overlay gets a picker with Overview (the old view), Power (`t.powered`), Water (`t.watered`), Dirty (`t.waterContam`) and Trash (`t.wasteLoad`, landfill fill). Clicking the Utilities button again cycles the layers, as Services does. Painted by `sprites.ts` and the minimap (cache key includes the layer). No `OverlayMode` change in `types.ts`.
* **Minimap:** colours for the 12 new types (`UTILITY_MINIMAP_COLOR`). **Underground view:** wells, pumps, towers, treatment and sewage buildings join the pipe layer like aqueducts (sewage in brown); every power source joins the power layer.
* **Inspector:** a landfill shows "NN% full", a pump shows its intake contamination (`utilityInspectorInfo`).
* **Advisor** (`civAi.ts` build recommendations): wording for power / water updated, plus new ledger-based advice: power short (solar farms and night brownouts, add gas / nuclear), stretched water (water tower), untreated sewage >= 20%, a landfill >= 80% full, trash piling up.
* **Showcase:** 1 wind turbine, 2 water towers, a sewage plant and a 62%-full landfill on the bluff strip (showcase tile coordinates 44-64, 44-46). A 5-turbine row (or even 2) added enough MW to flip `gridCrisesScale.showcase` (the stripped grid no longer browns out) and `showcasePacing.showcase` (the first raid moves out of the 120-tick window); one turbine keeps both green. Re-add the row once workstream A has tuned power.
* Screenshots: `docs/features/img/utilities-report-power.png`, `-trash.png`, `-mobile.png`.

**modern-web-guidance guides applied:** `tabs`, `responsive-table`, `progress`, `dialog` (the `dataviz` skill for the meter / status colours).

**Open items for the lead**
* `focusgroup` (the guide's preferred tablist keyboard model) is not in Firefox / Safari and its polyfill is an npm package, so the tabs implement roving tabindex and arrow / Home / End keys by hand (selection follows focus).
* The ledger's `waste.generatedPerTick` is 0 until workstream C fills it, so the Trash meter reads "No demand yet" until then.
* The advisor and the report only use ledger fields that exist today (`types.ts` is unchanged). If A/B/C add optional fields (for example a power storage figure, or pump contamination per pump), the report can show them with a few lines in `utilityReport.ts`.
* The showcase has no sewage rules yet; once B lands, check that the one sewage plant (9,000 residents) keeps the showcase's wastewater fully treated (population about 3,000).

### B — Water & Sewage results

Final numbers (all in `WATER_CFG`, `src/sim/utilities/water.ts`):
* **Well** 350 residents, halved (175) when the tile's `pollution` is above 40. **Pump** 2,500 × (1 − max `waterContam` of the open-water tiles orthogonally next to it / 100). **Treatment** 6,000, ignores contamination. **Tower** 0 supply; seeds water r6.
* **Tower buffer**: +10% of total water supply each, cap +40% (4 towers), applied before the Utilities budget in `gridCrises`. `towersCoverCity(n, pop)` (n ≥ 1 and n × 3,000 ≥ pop) switches off both the `summer_drawdown` tier and the "Summer, load > 1.15, no aqueduct" low-pressure escalation. Over 1.15 load still reads `low_pressure`.
* **Aqueduct fix** (`gridCrises.evaluateUtilityPeakCrises`): `aqueductCount > 0 ? 1,500 : 0` (one network-wide spring) plus 4 per pipe tile (aqueduct tiles included, since they are pipes) capped at 1,500. A 20-tile run is ~1,580 residents, not 30,000. Age I has no water check, so it is unaffected. The old `stat.aqueducts * 4` health bonus in `civAi.ts` is per tile and was left alone (open item: it still rewards long aqueducts).
* **Outfall** treats 3,000, plant treats 9,000 (unchanged stubs). Once per world tick (guarded by a per-tick set, since `evaluateCitySystems` runs 2+ times per tick) an outfall (buildProgress ≥ 80) raises `waterContam` on intake-water tiles within r8 by `3 × (1 − d/9)` up to a cap of `85 × (1 − d/9)`. Every contaminated tile decays 0.2 per tick. Cost is O(outfalls × 289 tiles + contaminated tiles): a `WeakMap` registry (keyed on `ctx.tiles`) holds the sparse set, decays it once per world tick, and is rebuilt from the map on first use and every 300 ticks (so loaded saves and test edits are picked up). Cleared tiles lose the field (no save bloat). `waterContam` already round-trips through `wct`.
* **Untreated sewage**: `civ.sewageStress` (new optional `Civilization` field, derived every tick in `tickWaterAndSewage` from last tick's `utilityLedger.sewage.untreatedPct`) is 0..1 and is 0 below Age II, below 60 residents, or with the *Water Pressure* crisis switch off. Effects at stress 1: health −7 (`civAi.ts` `rawHealth`), land value −2 on its homes (house/townhouse/villa/apartment; `citySystems.ts`, one subtraction in the land-value pass; applying −4 to every tile flipped the knife-edge cross-civ labour assertion of `e2e_expansion` T4-10, and −4 on homes the town count in `gridCrisesScale.showcase`: both are chaotic in town count / jobs, so it was tuned down to −2), plague/blight chance × 3 (`civAi.ts`: the waste plague roll and the blight roll; no new RNG draws). It is not a `UtilityShortage` and never blocks growth.
* Pollution/land-value stamps for the sewage buildings were left as the scaffold had them (plant smog 6 r2, outfall −12 LV r3).
* **AI** (`civAi.ts` `pickAiWaterBuild`, one call after the aqueduct pick in `chooseAiBuild`): untreated sewage at pop ≥ 60 builds a sewage plant (Age III) or outfall (Age II); a short water status builds pump (if a shore site exists, ≤ ceil(pop/2500)), else well (≤ 8), and towers (≤ ceil(pop/3000), first choice in `summer_drawdown`). One of each kind pending at a time. `siteSharedScore` now rejects sites for pumps/outfalls/treatment that do not touch water.

Balance: with seed 2026 / 300 ticks all three civs reach Age III, build towers, pumps, wells, outfalls and plants, and finish at health 100 (stress ≤ 0.05). All six `*.showcase.test.ts` files pass unchanged.

Tests: `utilWater.test.ts` (15, ~17 s) and `utilWaterSim.test.ts` (300-tick AI sim, ~65 s), both in HEAVY_TESTS.

Left open / for the lead:
* `ledger.ts` rebuilds `L.water` from empty, so `contaminatedPumps` is always 0 and `supplyResidents` is the sum of source output only (no towns/aqueduct/buffer). Suggested: count with `isPumpContaminated(ctx, t)` (exported from water.ts) in `buildUtilityLedger`, and pass the real total from gridCrises as `waterSupplyResidents`.
* D can read `Tile.waterContam` (0-100) for a contamination layer and `civ.sewageStress` for a warning.
* `scanCivUtilityBuffers` is re-run by `evaluateUtilityPeakCrises` each tick; pump contamination is read there per pump (cheap, 4 neighbours).

### Lead follow-ups (loose ends the workstreams reported)

- **Power, gas fuel:** only the first `floor(gold / fuel)` gas plants burn, in site order, and billing walks the same order (`gasPlantsFueled`, a `gasRank` param on `powerSourceCapacityMw`). Before this, a civ with fuel for 2 of 3 plants got power from all 3.
- **Power, billing guard:** moved from an in-memory `WeakMap` to the saved civ fields `powerBilledTick` / `gasPlantsFueled`, so the first tick after a load is never billed twice.
- **Trash reach:** each waste site has its own collection radius (`WASTE_COLLECTION_RADIUS`): landfill 18, recycling 14, incinerator 11, all × the Utilities budget, with a floor of half.
- **Landfill nuisance:** `landfillNuisanceScale` goes from ×0.5 when empty to ×1.25 when full. Smog runs 8 → 20 and the land-value penalty −10 → −25.
- **Trash AI:** `retireFullLandfills`, every 64 ticks, caps one full landfill per auto-build civ as a park once an open landfill or an incinerator exists. A civ with auto-build off is never touched.
- **Water ledger:** `supplyResidents` / `demandResidents` now come from the pressure check itself (new optional `UtilityPeakReport.waterSupplyResidents` / `waterDemandResidents`), and `contaminatedPumps` counts pumps with any intake contamination.
- **Showcase:** its sewage plant counts as treating sewage: 9,000 capacity against 880 residents, 0% untreated.
