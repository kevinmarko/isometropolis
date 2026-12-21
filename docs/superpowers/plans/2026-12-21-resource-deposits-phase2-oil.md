# Resource Deposits, Phase 2: Oil Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Oil fields on lowland, an Oil Derrick that only stands on a field and pumps it dry, an oil stockpile that sells for gold every tick, a Refinery that doubles the oil price while one stands, and Gas-Fired Power Plants that pay their fuel bill from oil before gold. Nothing ever needs oil to keep working.

**Architecture:** Oil copies the coal design end to end. `'oil'` is a new `ResourceNode` on the tile (append-only save slot), seeded by a `hash2D` pass that runs after `placeCoalSeams`. The derrick is a structure that keeps its field and is drained per tile in the civ income step (`civAi.ts`), gated to the player's own city. A pure `oilSale(stock, refined)` sells a quarter of the stock; the refined flag comes from a census count of finished refineries. The gas fuel bill in `utilities/power.ts` gets a pure `payGasFuel` that spends oil at the current sale price first and gold for the rest, so a civ with no oil bills exactly as today.

**Tech Stack:** TypeScript, Vite, three@0.170 (vertex-colour merged batches), vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-resource-deposits-design.md`, section "Phase 2: oil (addendum ...)", plus the Phase 1 sections it mirrors. Model: `docs/superpowers/plans/2026-12-20-resource-deposits-phase1-coal.md` and the merged coal code (`placeCoalSeams` in `src/sim/mapGen.ts`, `coalSale`/`COAL_*` in `src/sim/constants.ts`, `src/sim/mineSites.ts`, `src/ui/coalDisplay.ts`, the coal income step in `src/sim/civAi.ts`). Project rules: `CLAUDE.md`. Line numbers below are approximate (other work lands first): find the place by the named symbol.

## Global Constraints

- Power plants and vehicles NEVER need oil or refuelling. Oil can only lower a gas plant's gold cost; it never removes MW, never adds a brownout and needs no crisis toggle. A civ with zero oil bills exactly as today.
- `civ.oil === undefined` is a legacy save: no Oil chip, no Oil Derrick or Refinery button, no oil sales, no oil burned.
- AI civs never build derricks or refineries and never pump, sell or burn oil. A captured derrick pays no AI: gate on `civ.oil !== undefined && civ.id === ctx.chosenCivId` (the same gate as `civMinesCoal` in `civAi.ts`, added by the Phase 1 follow-ups).
- New maps change only by added deposits: oil is placed with `hash2D(x, y, seed + salt)` after `placeCoalSeams`, never with `rng()`. Terrain, elevation, the older deposits and the coal seams stay byte-for-byte the same.
- Save lists are append-only: `'oil'` goes at the next free `PACKED_RESOURCES` index (6, after `'coal'`); `'oil_derrick'` then `'refinery'` go last in `PACKED_STRUCTURES`, after whatever is last there now, under a `// [feat-resource-deposits-oil] (appended; never reorder)` comment. No `ERA_SCHEMA_REVISION` bump.
- Numbers (from the spec): field 150 to 300 tons; derrick pumps 3.0 tons a tick; `OIL_SALE_FRACTION = 0.25`; `OIL_PRICE_GOLD = 0.3`; `OIL_REFINED_PRICE_GOLD = 0.6`; a second refinery adds nothing; Refinery is Age III (`minEra: 3`).
- Out of scope: oil in the supply chain or freight, spills or fire hazards, AI use of oil, fuel chores, music. No `oilCost` on any structure.
- Rendering: vertex-colour merged batches only, no per-object meshes, no animation or new ambient effects; fine props in `detail()`, far stand-ins in `farOnly()` (`src/render3d/buildings/kit.ts`).
- Player text is plain: say what is wrong and what to build. Commit messages say what the player sees change.
- Implementers: no commits (the lead commits), no full suite, no dev servers. Run only the targeted `npx vitest run <files>` and `npx tsc --noEmit` (`noUnusedLocals` is on). A test file that takes over ~8 s goes in `HEAVY_TESTS` in `vitest.config.ts`. Count-pinning tests are bumped by exactly the new items with a `+1 [feat-resource-deposits-oil]` note, never loosened. Do not `git checkout`/`reset`/`stash`.

## Review Focus

1. Oil sits on lowland, exactly where cities grow: player zoning growth, merged lots and every AI site picker must skip an oil field (as they skip coal seams); only a road, terraform or an explicit building erases it. Test in Task 3.
2. Gas billing runs in every `evaluateCitySystems` pass and again after a load: oil is burned once per tick (the `powerBilledTick` guard), and with oil the civ never fuels fewer plants or spends more gold than with none. Tests in Task 6.
3. A legacy save (`oil` undefined): no chip, no buttons, no sale, no burn, gas billing identical to today. Tests in Tasks 1, 4, 6 and 7.
4. A computer civ holding an oil field, a captured derrick or a refinery: it never pumps, sells or burns oil, and its gas bill is unchanged. Tests in Tasks 3 and 4.
5. Refinery state changes: a half-built, demolished or second refinery. The premium needs one finished refinery, does not stack, and drops back the tick it is gone. Test in Task 5.

**Order:** 1, then 2 and 3 in parallel (disjoint files), then 4, 5, 6, 7 in turn. Task 8 touches only `src/render3d/buildings/oilBuildings.ts` and its test, so it can run beside 6 and 7 once 5 is in. Task 9 is last and runs in the lead session.

---

### Task 1: Oil deposit kind, oil stockpile field, save round-trip

**Files:**
- Modify: `src/types.ts` (`ResourceNode` line 29; `Civilization` beside `coal?` ~2257)
- Modify: `src/sim/engine.ts` (`PACKED_RESOURCES` ~570; civ restore beside the `coal:` sanitiser ~12093)
- Modify: `src/sim/mapGen.ts` (`createInitialCivs`, beside `coal: 0` ~697)
- Test: `src/__tests__/oilSave.test.ts` (model: `coalSave.test.ts`)

**Interfaces:**
- Produces: `ResourceNode` includes `'oil'`; `PACKED_RESOURCES[6] === 'oil'`; `Civilization.oil?: number` (tons; doc comment: undefined = legacy city, no oil UI or sales; power never depends on it); every new civ starts with `oil: 0`.

- [ ] **Step 1: Write the failing tests** with `new WorldState('living_pantheon', 7)`, `serialize()` / `WorldState.deserialize(json)` and the snapshot path, as `coalSave.test.ts` does:
  - `an oil tile survives a save`: a land tile with `resourceNode 'oil'`, `resourceAmount 220` reads back the same.
  - `oil is packed as slot 6 of the compact save, after coal` (read the packed byte the way the coal test does).
  - `a new game starts every civ with an empty oil stockpile`: each civ's `oil === 0`.
  - `an old save with no oil field loads with oil undefined`.
  - `a bad oil value is cleaned on load`: `-5` and `NaN` load as `0`; `12.5` loads as `12.5`.
  - `the snapshot path used by undo keeps oil tiles and stock`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/oilSave.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `add-save-field` skill checklist: append `'oil'` to the union and `PACKED_RESOURCES`, add the field, `oil: 0` in `createInitialCivs`, and a restore entry identical to `coal` (undefined stays undefined; else finite and `>= 0`, bad values 0). Any exhaustive `Record<ResourceNode, ...>` tsc flags gets an `oil` entry.
- [ ] **Step 4: Run** the test, `coalSave.test.ts` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Oil fields and an oil stock can now be saved and loaded".

### Task 2: Oil fields in map generation

**Files:**
- Modify: `src/sim/mapGen.ts` (new pass after `placeCoalSeams` ~440; reuse `nearestTile`)
- Modify: `src/sim/mapPresetInfo.ts` (`MapStats.oilFields` beside `coalSeams` ~125), `src/ui/mapGeneratorModal.ts` (pill after the Coal pill ~489)
- Modify: `src/__tests__/mapPresets.test.ts` (`fingerprint` reads `oil` as `none`, like `coal`)
- Test: `src/__tests__/oilGeneration.test.ts` (model: `coalGeneration.test.ts`)

**Interfaces:**
- Consumes: Task 1 `'oil'`.
- Produces: `export function placeOilFields(tiles: Tile[][], seed: number, resourceShift: number, capitals: ReadonlyArray<{ x: number; y: number }>): void`; `export const OIL_CAPITAL_REACH = 14`; `MapStats.oilFields: number`.

- [ ] **Step 1: Write the failing tests**, looping `MAP_PRESET_ORDER` at seed 2026 (and the second seed the coal test uses):
  - `${preset}: every capital has an oil field within 14 tiles`.
  - `${preset}: oil sits only on bare lowland (elevation 1; grass, fertile, sand or scorched), never on water, forest, another deposit or a ruin`.
  - `${preset}: every field holds 150 to 300 tons`.
  - `${preset}: the pass only turns empty land into oil`: strip oil from a generated map, rerun `placeOilFields` on the stripped copy, compare tile by tile as the coal test does.
  - `${preset}: coal seams are exactly where they were`: coal tiles of the map equal those of the same map with oil stripped.
  - `${preset}: oil generation is deterministic`.
  - `${preset}: after the starting town is built every capital still has a reachable oil field` (mirror the coal "after the starting town is built" test, same reach).
  - `oil fields are fewer than coal seams on every preset at default richness` (fewer, bigger fields).
  - `richer maps have more oil`: `{ resources: 0.45 }` beats `{ resources: -0.4 }`.
  - `MapStats.oilFields equals a direct count`.
- [ ] **Step 2: Run** the file. Expected: FAIL (`placeOilFields` undefined).
- [ ] **Step 3: Implement `placeOilFields`.** Eligible: `elevation === 1`, terrain `grass | fertile | sand | scorched`, `resourceNode === 'none'`, `structure === 'none'`. Chance `hash2D(x, y, seed + OIL_SALT) < OIL_BASE_CHANCE * (1 + 2 * clamp(resourceShift, -0.5, 0.5))` with `OIL_BASE_CHANCE = 0.012`; amount `150 + Math.floor(hash2D(x, y, seed + OIL_AMOUNT_SALT) * 151)`. Pick two new salts and grep the file to confirm no other `hash2D` uses them. Guarantee per capital: if no oil within 14, put one on the nearest eligible tile at distance >= 7 (`OIL_GUARANTEE_MIN_DIST`, keeps it clear of the starting town) within 14, then within 24; fall back to bare elevation-2 grass if lowland is absent. Call it right after `placeCoalSeams(...)` and extend that comment. Change no terrain.
- [ ] **Step 4: Check the clearing filters**: `lowerLandTo` in `mapPresetLayouts.ts` ~921 runs before the pass (no change); note it in the hand-back.
- [ ] **Step 5: Run** `oilGeneration.test.ts`, `coalGeneration.test.ts`, `mapPresets.test.ts`, `mapGeneratorStudio.test.ts`, `npx tsc --noEmit`. Expected: PASS. If the file runs over ~8 s, add it to `HEAVY_TESTS`.
- [ ] **Step 6: Hand back.** Suggested commit: "New maps now have oil fields on the lowlands, with one near every capital".

### Task 3: Oil fields are kept for the derrick; the Oil Derrick can be placed

**Files:**
- Modify: `src/sim/mineSites.ts` (oil predicates and messages)
- Modify: `src/types.ts` (`StructureType` append `'oil_derrick'` after `'coal_mine'` ~369; `ToolId` append `'civ_oil_derrick'` ~619)
- Modify: `src/sim/constants.ts` (`STRUCTURE_DEFS.oil_derrick` after `coal_mine` ~349; `getStructureZoneCategory` industrial list ~3760; `TOOL_DEFS.civ_oil_derrick` after `civ_coal_mine` ~4121)
- Modify: `src/sim/engine.ts` (`PACKED_STRUCTURES` append; `coalSeamRefusal` ~5738 becomes the deposit refusal for all three tools; `resolveDecreeStructure` ~5817; `canPlaceDecreeAt` ~7318; the placement clear `if (st !== 'coal_mine')` ~11453 also keeps the field for `oil_derrick`)
- Modify: `src/sim/civAi.ts` (every `isCoalSeam` protection: zone growth ~1016/1229/2012/2073, `footprintFree` ~3016, `placeAiStructure` ~3062, `siteSharedScore` ~3188) to use `isReservedDeposit`
- Modify: `src/sim/units.ts` (villager target rule ~836 and the gather guard ~3135 exclude oil like coal)
- Modify: `src/sim/terraformBrushes.ts` (elevation 2 branch ~220: raising lowland to a hill clears an oil field; the elevation 1 branch keeps it)
- Modify: `src/sim/citySystems.ts` (jobs `case 'coal_mine'` ~2249 and ~2642; pollution stamp ~3225: derrick 18), `src/sim/blueprints.ts` ~245, `src/render/routeQuery.ts` ~82, `src/render/sprites.ts` (tool to structure ~1000)
- Modify: `src/sim/smartTools.ts` (~102 group, ~473 map, ~855 tile suggestion "🛢️ Build Oil Derrick" / "Oil field — place an Oil Derrick to pump oil you can sell for gold.", ~928 keywords), `index.html` (button after `civ_coal_mine` ~402), `src/ui/hud.ts` (hide rule beside the Coal Mine one ~1697)
- Create: `src/render3d/buildings/oilBuildings.ts` (`export type OilStructureType = 'oil_derrick' | 'refinery'` later; for now `'oil_derrick'` and `OIL_BUILDERS = { oil_derrick: INDUSTRIAL_BUILDERS.mine }`, a stand-in Task 8 replaces); route it in `registry.ts` (union, `BASE_BUILDERS` spread, `STRUCTURE_COVERAGE.oil_derrick = 'building'`)
- Modify (counts): `render3d_e2e_matrix.test.ts` (`STRUCTURE_EXHAUSTIVE.oil_derrick`; `ALL_STRUCTURES` and `NON_NONE_STRUCTURES` +1), `toolDeselect.test.ts` (+1), `smartToolbar.test.ts` (`allDefIds` +1, `htmlTools` +1)
- Test: `src/__tests__/oilDerrick.test.ts`

**Interfaces:**
- Consumes: Task 1 `'oil'`.
- Produces in `mineSites.ts`: `isOilField(t: Tile): boolean`; `isReservedDeposit(t: Pick<Tile, 'resourceNode'>): boolean` (coal or oil); `isOilToolVisible(civ: Pick<Civilization, 'oil'>): boolean` (`oil !== undefined`); `OIL_DERRICK_NEEDS_FIELD_MESSAGE = 'An Oil Derrick needs an oil field: open the Ore/Wood overlay to find one.'`; `OIL_FIELD_PROTECTED_MESSAGE = 'That is an oil field: use the Oil Derrick decree to pump it.'`. `StructureType 'oil_derrick'`, `ToolId 'civ_oil_derrick'`. Definition: label `'Oil Derrick'`, wood 16, stone 8, gold 20, maxHp 150, housing 0, `minEra: 2`, territoryRadius 2, 1x1, industrial; summary "Pumps oil from an oil field, 3 tons a tick, until the field runs dry. Oil sells for gold."

- [ ] **Step 1: Write the failing tests** (`w.applyToolToTiles(tool, coords)` on prepared tiles of a `living_pantheon` world; Age II, finite mana where the cost matters):
  - `is an Age II industrial building with a tool, and costs no oil`.
  - `only an oil field takes it`: bare grass, a coal seam and a stone node are refused with `OIL_DERRICK_NEEDS_FIELD_MESSAGE`; an oil field gets an `oil_derrick`; the field and its amount stay under it.
  - `the Mill / Mine decree and the Coal Mine decree refuse an oil field` with `OIL_FIELD_PROTECTED_MESSAGE`, and the field is untouched.
  - `any other building still erases the field; demolishing a derrick leaves what is left`.
  - `zoned growth, merged lots and AI site picks never land on an oil field` (Review Focus 1, 4): a zoned oil tile stays empty after 20 ticks; `siteSharedScore` (through the entry the coal tests use) gives `-Infinity` on oil.
  - `villagers never walk to or gather from oil`.
  - `raising a field to a hill clears it; levelling lowland keeps it`.
  - `a legacy civ (oil undefined) has no Oil Derrick button`; `the button sits beside the Coal Mine button in index.html`.
  - `save round trip keeps a derrick and its field`.
- [ ] **Step 2: Run** the file and `npx tsc --noEmit`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `add-building` skill (sibling: `coal_mine`; grep `'coal_mine'` and `civ_coal_mine` everywhere and add the derrick beside it). Replace `isCoalSeam` with `isReservedDeposit` only where it protects a deposit; keep `isCoalSeam` where coal itself is meant (the Coal Mine rule). Rename the engine refusal to `depositRefusal(tool, coords)`: Mill / Mine on any reserved deposit refuses with that deposit's message; Coal Mine on a drag with no seam but an oil field gives `OIL_FIELD_PROTECTED_MESSAGE`, else the seam message; Oil Derrick on a drag with no field gives `OIL_DERRICK_NEEDS_FIELD_MESSAGE`. No AI list gets the derrick.
- [ ] **Step 4: Bump the counting tests** as listed.
- [ ] **Step 5: Run** `oilDerrick.test.ts`, `coalMine.test.ts`, `mineDeposits.test.ts`, `terraformBrushes.test.ts`, `render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`, `smartToolbar.test.ts`, `toolDeselect.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Hand back.** Suggested commit: "You can now build an Oil Derrick on an oil field; towns and other mines leave oil fields alone".

### Task 4: The derrick pumps, and oil sells for gold

**Files:**
- Modify: `src/sim/constants.ts` (oil constants and `oilSale` after `coalSale` ~207)
- Modify: `src/sim/civAi.ts` (`CivStructureCounts` ~3349 and `createEmptyCounts`; `accumulateStructureCount` beside `coal_mine` ~3759; `computeRawYields` result ~4165 and body ~4545; `EconomyBreakdown` ~4715 and `computeEconomyBreakdown` ~4793; the income step after the coal sale ~8034)
- Test: `src/__tests__/oilSales.test.ts` (models: `coalMine.test.ts`, `coalSales.test.ts`)

**Interfaces:**
- Consumes: Task 1 `civ.oil`, Task 3 `oil_derrick`.
- Produces in `constants.ts`: `OIL_DERRICK_YIELD_PER_TICK = 3.0`, `OIL_DERRICK_DRAIN_PER_TICK = 3.0`, `OIL_SALE_FRACTION = 0.25`, `OIL_PRICE_GOLD = 0.3`, `OIL_REFINED_PRICE_GOLD = 0.6`, `OIL_SALE_CLEARANCE_TONS = 0.05`; `oilPriceGold(refined: boolean): number`; `oilSale(stock: number, refined: boolean): { tons: number; gold: number }` (same rule as `coalSale`). In `civAi.ts`: `CivStructureCounts.oilDerricks: number`, `.oilFields: Tile[]`; `computeRawYields(...).oil: number`; `EconomyBreakdown.oilPerTick`, `.oilSalesGoldPerTick`; a private `civPumpsOil(ctx, civ): boolean`.

- [ ] **Step 1: Write the failing tests:**
  - `oilSale sells a quarter of the stock, all of a stock under 0.05 tons, never more than is held, nothing for 0 or NaN`; `oilSale(10, false).gold === 2.5 * 0.3`.
  - `one macro tick adds 3 tons and takes 3 tons out of the field`, then sells a quarter of the new stock: gold rises by `tons * 0.3` on top of the usual income.
  - `the rate preview and the city evaluation never pump: only the income step does` (preview twice, `evaluateCitySystems` twice, field unchanged).
  - `a field pumped dry pays exactly what was left, empties the node, and the derrick idles without error`; `a field erased under a standing derrick pays nothing`.
  - `the HUD preview matches the real sale and changes nothing` (no gas plants in this world).
  - `a legacy civ (oil undefined) pumps and sells nothing` (Review Focus 3).
  - `a computer civ holding a derrick on a field pumps and sells nothing, and the field is untouched` (Review Focus 4).
  - `a steady derrick settles near four ticks of output (about 12 tons) and pays about 0.9 gold a tick`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** by mirroring every coal line: the census pushes finished (`buildProgress >= 100`) derricks with oil left into `oilFields`; `computeRawYields` reads the fields without mutating; the income step (after the coal sale) drains each field (re-checking it is still an `oil_derrick` on `'oil'`, marking the tile dirty only when it runs dry), adds to `civ.oil`, then sells with `oilSale(civ.oil, false)` and credits the gold with the coal sale. The preview sells on `civ.oil + raw.oil`. Task 5 replaces the `false`.
- [ ] **Step 4: Run** `oilSales.test.ts`, `coalSales.test.ts`, `coalMine.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Oil Derricks now pump their field down, and oil sells for gold every tick".

### Task 5: The Refinery doubles the oil price

**Files:**
- Modify: `src/types.ts` (`StructureType` append `'refinery'`; `ToolId` append `'civ_refinery'`)
- Modify: `src/sim/constants.ts` (`STRUCTURE_DEFS.refinery`; industrial category; `TOOL_DEFS.civ_refinery`)
- Modify: `src/sim/mineSites.ts` (`isWorkingRefinery`)
- Modify: `src/sim/engine.ts` (`PACKED_STRUCTURES` append after `'oil_derrick'`; `resolveDecreeStructure`)
- Modify: `src/sim/civAi.ts` (`CivStructureCounts.refineries` counted with `isWorkingRefinery` in `accumulateStructureCount`; income step and preview pass `stat.refineries > 0` to `oilSale`; `EconomyBreakdown.oilRefined: boolean`)
- Modify: `src/sim/citySystems.ts` (jobs like `factory`; pollution stamp 30), `src/sim/blueprints.ts`, `src/render/routeQuery.ts`, `src/render/sprites.ts`, `src/sim/smartTools.ts` (group, map, keywords), `index.html` (button after the derrick), `src/ui/hud.ts` (hidden when `!isOilToolVisible`)
- Modify: `src/render3d/buildings/oilBuildings.ts` (`refinery: INDUSTRIAL_BUILDERS.factory` stand-in), `registry.ts` (`STRUCTURE_COVERAGE.refinery`)
- Modify (counts): the same four files as Task 3, +1 each
- Test: `src/__tests__/oilRefinery.test.ts`

**Interfaces:**
- Consumes: Task 4 `oilSale`, `oilPriceGold`, the oil income step.
- Produces: `StructureType 'refinery'`, `ToolId 'civ_refinery'`; `isWorkingRefinery(t: Tile): boolean` (`structure === 'refinery' && buildProgress >= 100`); `CivStructureCounts.refineries: number`; `EconomyBreakdown.oilRefined: boolean`. Definition: label `'Oil Refinery'`, wood 20, stone 40, gold 80, maxHp 220, housing 0, `minEra: 3`, territoryRadius 2, 1x1, industrial, no deposit; summary "Refines your oil: while one stands, oil sells for 0.6 gold a ton instead of 0.3. One is enough."

- [ ] **Step 1: Write the failing tests:**
  - `is an Age III industrial building that needs no deposit`: placed on bare grass in Age III, refused in Age II.
  - `with a finished refinery a quarter of the stock sells at 0.6 gold a ton`: 10 tons in stock, gold rises by `2.5 * 0.6`.
  - `a second refinery adds nothing` (Review Focus 5).
  - `a half-built refinery gives no premium; demolishing the only one drops the price back to 0.3 the next tick`.
  - `the preview shows the refined sale and oilRefined true`.
  - `a refinery with no oil changes nothing` (gold equal to a twin world without it, minus its construction).
  - `a legacy civ has no Refinery button; AI civs never build one` (no AI list holds `refinery`).
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** per the `add-building` skill (sibling: `factory` for jobs and pollution, `oil_derrick` for the tool wiring).
- [ ] **Step 4: Run** `oilRefinery.test.ts`, `oilSales.test.ts`, the four count tests, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Build an Oil Refinery and your oil sells for twice the price".

### Task 6: Gas plants burn oil before gold

**Files:**
- Modify: `src/sim/utilities/power.ts` (`gasPlantsFueled` ~205; `tickPowerSources` ~318)
- Modify: `src/sim/utilities/hooks.ts` (`runUtilityHooks` takes and passes the oil price)
- Modify: `src/sim/citySystems.ts` (`CivAccum` / `CivAccumState` ~2654/2729 gain `refineries`, reset with the rest; count `isWorkingRefinery` in the per-tile loop ~6450; pass `oilPriceGold(acc.refineries > 0)` at the `runUtilityHooks` call ~6871)
- Modify: `src/types.ts` (`Civilization.gasOilBurnedTons?: number`, transient like `gasPlantsFueled`)
- Test: `src/__tests__/oilGasPlants.test.ts`

**Interfaces:**
- Consumes: Task 4 `OIL_PRICE_GOLD`, `oilPriceGold`; Task 5 `isWorkingRefinery`.
- Produces: `export function payGasFuel(fuelGold: number, gold: number, oilTons: number, oilGoldPerTon: number): { gold: number; oilTons: number } | null` (what one plant spends: oil first, at `oilGoldPerTon`, then gold; `null` when `gold + oilTons * oilGoldPerTon < fuelGold - 1e-9`, nothing spent); `tickPowerSources(ctx, civ, sources, oilGoldPerTon = OIL_PRICE_GOLD)`; `runUtilityHooks(..., powerDemandMw, oilGoldPerTon = OIL_PRICE_GOLD)`; `civ.gasOilBurnedTons` = tons burned at the last bill (undefined when `civ.oil` is undefined).

- [ ] **Step 1: Write the failing tests:**
  - `payGasFuel pays from oil first`: `(0.6, 10, 0, 0.3)` → `{gold: 0.6, oilTons: 0}`; `(0.6, 10, 5, 0.3)` → `{gold: 0, oilTons: 2}`; `(0.6, 10, 1, 0.3)` → `{gold: ~0.3, oilTons: 1}`; `(0.6, 0.2, 1, 0.3)` → `null`; `(1.2, 0, 2, 0.6)` → `{gold: 0, oilTons: 2}`.
  - `oil is never worse than none`: over gold `{0, 0.5, 1, 5}`, oil `{0, 1, 10}`, gas plants `1..4`, the civ with oil fuels at least as many plants and spends no more gold than the same civ with oil 0 (Review Focus 2).
  - `two Age II gas plants with 10 tons of oil burn 4 tons and no gold for fuel`; a twin with oil 0 pays 1.2 gold; MW equal.
  - `with no gold and 10 tons of oil both plants still run` (today they sit cold).
  - `with a finished refinery a ton covers 0.6 gold of fuel`.
  - `billing twice in one tick, or after a save and load in the same tick, burns oil once`.
  - `a civ with oil 0 and a legacy civ (oil undefined) bill exactly as before`: gold, `gasPlantsFueled` and supply MW equal a baseline run of the unchanged rule (Review Focus 3).
  - `a computer civ's gas bill is unchanged` (its oil is 0).
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** Pre-bill `gasPlantsFueled` affords `floor((gold + max(0, oil ?? 0) * OIL_PRICE_GOLD) / fuel)`: the base price, because MW is counted during the tile loop before the refinery count exists; the refined price at billing can only fund at least as many. `tickPowerSources` replaces the gold check with `payGasFuel(gasFuel, civ.gold, civ.oil ?? 0, oilGoldPerTon)` and spends what it returns; nuclear upkeep is untouched. Leave the ledger's nominal `fuelGoldPerTick` as is.
- [ ] **Step 4: Run** `oilGasPlants.test.ts`, `utilPower.test.ts`, `r3PowerWasteBalance.test.ts`, `simBalanceOverhaul.test.ts`, `gridCrises.test.ts`, `citySystemsPerfEquivalence.test.ts`, `npx tsc --noEmit`. Expected: PASS (the power suites prove nothing else moved).
- [ ] **Step 5: Hand back.** Suggested commit: "Gas-fired power plants now pay their fuel from your oil before your gold".

### Task 7: Oil chip, inspector, gold ledger, overlay colours, refusals

**Files:**
- Create: `src/ui/oilDisplay.ts` (model: `src/ui/coalDisplay.ts`)
- Modify: `src/ui/coalDisplay.ts` (`displayedGoldRate` and `goldLedgerHtml` take the oil sale too)
- Modify: `src/sim/civAi.ts` (`EconomyBreakdown.oilBurnedPerTick` from `civ.gasOilBurnedTons ?? 0`; the preview sells on `max(0, oil - burned) + pumped`)
- Modify: `index.html` (chip `hud-oil-chip` / `hud-oil` / `hud-oil-rate` right after the coal chip ~86, `hidden`)
- Modify: `src/ui/hud.ts` (label cache ~351; chip write after the coal chip ~1638; refresh key ~1595 adds `oilStockKey`; gold-rate tooltip ~1649; inspector rows ~3148 and the generic `Resources` row ~3196 skips oil)
- Modify: `src/render/sprites.ts` (`drawOverlayTint` resources fill ~389) and `src/render/minimap.ts` (~107)
- Test: `src/__tests__/oilHud.test.ts` (model: `coalHud.test.ts`)

**Interfaces:**
- Consumes: Tasks 4-6 `EconomyBreakdown.oilPerTick`, `.oilSalesGoldPerTick`, `.oilRefined`; `civ.gasOilBurnedTons`; `isOilToolVisible`.
- Produces in `oilDisplay.ts`: `OilChipView { hidden; value; netPerTick; deficit; title }`; `oilNetPerTick(civ, econ): number` (pumped minus burned minus sold); `oilChipView(civ, econ): OilChipView`; `oilStockKey(civ): string`; `oilInspectorText(tile): string | null` ("Oil field (N)", or "Field exhausted" for a derrick with no oil left); `refineryInspectorText(refined: boolean): string`. `EconomyBreakdown.oilBurnedPerTick: number`.

- [ ] **Step 1: Write the failing tests:**
  - `the oil chip shows only when the civ has an oil stock` (and sits after the coal chip in `index.html`).
  - `the chip rate is pumped minus burned minus sold, and red when it reads as a loss`.
  - `the tooltip says what oil does in plain words`: names the 25% sale, 0.3 gold a ton, 0.6 with a Refinery, that gas plants burn oil before gold, that power plants and vehicles never need oil, and with nothing pumped says to open the Ore/Wood overlay and build an Oil Derrick on a field.
  - `the gold rate includes the oil sale`; `the ledger names the oil sale as part of the gold rate`; with no oil sale the coal-only ledger text is unchanged.
  - `the HUD refresh key changes when oil changes`.
  - `the inspector names an oil field with its amount, says "Field exhausted" for a dry derrick, and says what a Refinery does`.
  - `the refusal messages say what to build on` (the Task 3 constants mention the Ore/Wood overlay and the Oil Derrick decree).
  - `sprites and minimap give oil its own colour`: different from coal, stone, gold ore and the timber/berries default; dark (each channel under 70) and blue-black (blue at least 15 above red). Use `rgba(20, 28, 48, 0.82)` and `#141c30`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** by following the coal chip line for line; `hud.ts` stays a thin caller of `oilDisplay.ts`.
- [ ] **Step 4: Run** `oilHud.test.ts`, `coalHud.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Oil shows in the top bar, the inspector and on the Ore/Wood map".

### Task 8: 3D looks for the Oil Derrick and the Refinery

**Files:**
- Modify: `src/render3d/buildings/oilBuildings.ts` (real `buildOilDerrick(lot: Lot): void` and `buildRefinery(lot: Lot): void` replace the stand-ins; model: `warMemorialBuilding.ts`)
- Test: `src/__tests__/oilBuildings.test.ts` (model: the render test in `warMemorial.test.ts`, helpers in `src/__tests__/helpers/render3dProbe.ts`)

**Interfaces:**
- Consumes: Tasks 3 and 5 `OIL_BUILDERS` routing (registry lines are already in).
- Produces: `OIL_BUILDERS: Record<OilStructureType, (lot: Lot) => void>` with the two real builders.

- [ ] **Step 1: Write the failing tests**, for every era from `minEra` to 5 × powered/unpowered × 4 road facings: overlap-free (`findCoplanarOverlaps`), no degenerate triangles, finite, inside the lot (±0.03), no emissive when unpowered or boarded, some emissive when powered (the derrick's top beacon, the refinery's flare tip and walkway lamps). Silhouettes: derrick top `y > 0.5`; refinery has a flare top `y > 0.6`. Budgets: derrick under 2,500 triangles, refinery under 5,000. Each builder differs from `buildMine` / `buildFactory` in triangle count (the stand-ins are gone).
- [ ] **Step 2: Run** the file. Expected: FAIL (stand-ins).
- [ ] **Step 3: Build the looks** from `kit.ts` helpers, colours from the lot, no `Math.random`, `weatherCol` on materials. Derrick: concrete pad, tapering four-leg lattice tower (cross braces in `detail()`), a static pumpjack (Sampson post, walking beam, horsehead, counterweight), a small stock tank; `farOnly()` stand-in is one tapered box for the tower. Refinery: two or three storage tanks with cap rings, a distillation column with platform rings (`detail()`), a pipe rack, a flare stack whose tip glows in the steady-accent band (`>= 2.5`, never the neon band); `farOnly()` gives plain tank cylinders and the column. Nothing animates.
- [ ] **Step 4: Run** `oilBuildings.test.ts`, `render3d_tier5_adversarial.test.ts`, `graphicsMeshAndCache.test.ts`, `render3d_e2e_matrix.test.ts`, `perfBudget.test.ts`, `npx tsc --noEmit`. Expected: PASS. Put `oilBuildings.test.ts` in `HEAVY_TESTS` if it runs over ~8 s.
- [ ] **Step 5: Hand back.** Suggested commit: "Oil Derricks and Refineries get their own look: a derrick with a pumpjack, tanks with a flare stack". The Coal Mine's own look (spec: builder's call) is not in this plan; list it as an open item.

### Task 9: Docs, handoff and playtest (lead session)

**Files:**
- Modify: `docs/features/resource-deposits.md` (an Oil section), `docs/HANDOFF.md` (one Status log line)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the docs** with the `write-handover` skill: oil fields and the guarantee, the derrick, the sale and the refinery premium, gas plants burning oil before gold (never worse, never required), legacy and AI rules, numbers, open items (Coal Mine colliery look, Phase 3 fishing and hunting).
- [ ] **Step 2: Full check** in the main session only: `npm run check`.
- [ ] **Step 3: Playtest** with the `playtest` skill on port 5190: a new game, the Ore/Wood overlay in 3D shows blue-black oil fields distinct from coal; build a derrick (Age II), watch the Oil chip and the gold rate; build a refinery (Age III) and see the price in the chip tooltip double; build two gas plants and see oil fall while gold does not pay their fuel; load an old save and see no Oil chip or buttons. Report what was not played.
- [ ] **Step 4: Hand back** to the lead with `land-change`. Suggested commit: "Oil is in the handbook and the handoff".
