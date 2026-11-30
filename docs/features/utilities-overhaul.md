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
