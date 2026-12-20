# Resource Deposits, Phase 1: Coal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Coal seams on the map, a Coal Mine that can only stand on a seam and drains it, a coal stockpile in the top bar, a Coal Power Plant that burns coal, and stone mines that need a real deposit.

**Architecture:** Coal is a new `ResourceNode` value stored on the tile like stone and gold ore (append-only save index). Seams are placed by a separate generation pass keyed on `hash2D`, so existing map output is untouched. The Coal Mine is a normal structure that keeps its seam under it; its yield and drain are read per tile in the economy step. The coal plant's output is scaled by a saved fueled fraction, copying the gas plant's per-tick billing guard.

**Tech Stack:** TypeScript, Vite, three@0.170, vitest. Run `npx tsc --noEmit` and the targeted test after each task.

**Spec:** `docs/superpowers/specs/2026-12-20-resource-deposits-design.md` (read it first; this plan only records what the spec leaves to choices). Project rules: `CLAUDE.md`.

## Global Constraints

- Packed save lists are append-only: `PACKED_RESOURCES` (engine.ts ~560, 16 slots, 5 used) and `PACKED_STRUCTURES` (engine.ts ~596). Never reorder. No `ERA_SCHEMA_REVISION` bump.
- New map deposits use `hash2D(x, y, seed + K)` in a pass after the tile loop; never add `rng()` calls inside the tile loop. Existing presets must keep identical terrain, existing deposits and random sequence.
- `Civilization.coal` undefined means a legacy city: coal power is free and no coal UI shows.
- Coal shortage effects go through `isCrisisEnabled(ctx, 'powerGrid')`; toggle off means free coal and no brownout.
- AI civs are exempt from coal fuel in Phase 1.
- No per-object meshes. The Coal Mine reuses the existing mine look. No new floating or ambient effects.
- Do not add a `coalCost` to structure definitions. No coal cost anywhere in Phase 1.
- `noUnusedLocals` is on. A test file over about 8 s goes in `HEAVY_TESTS` (`vitest.config.ts`). Count-pinning tests are bumped, never loosened.
- Player-visible text is plain: say what is wrong and what to build. Commit messages say what the player sees change.
- Subagents never run the full suite or dev servers.

## Review Focus

1. A seam erased from under a standing Coal Mine (terraform, road, another building): the mine idles without error and yields nothing. Test in Task 4.
2. Economy or city passes running twice in one tick: a seam drains once per tick, and the rate preview never drains. Test in Task 4.
3. A legacy save (coal undefined): full coal-plant output, no coal chip, no Coal Mine button. Tests in Tasks 1, 5 and 6.
4. Seams wiped or misplaced by terrain work: preset water conversion, elevation 3+ tiles, forest tiles, the brushes that clear stone or gold only. Test in Task 2.
5. An AI civ or a toggled-off grid with a coal plant and zero coal: full output, no deadlock. Test in Task 5.

---

### Task 1: Coal deposit kind, coal stockpile field, save round-trip

**Files:**
- Modify: `src/types.ts` (`ResourceNode` line 29; `Civilization` ~2147)
- Modify: `src/sim/engine.ts` (`PACKED_RESOURCES` ~560; civ restore near `gridStorageMwh` ~12004)
- Modify: `src/sim/mapGen.ts` (starting civ literal ~587)
- Test: `src/__tests__/coalSave.test.ts`

**Interfaces:**
- Produces: `ResourceNode` includes `'coal'`; `Civilization.coal?: number`; `PACKED_RESOURCES[5] === 'coal'`. New games start the chosen civ and AI civs with `coal: 30`.

- [ ] **Step 1: Write the failing tests** in `coalSave.test.ts`, using `new WorldState('living_pantheon', 7)`, `serialize()` and `WorldState.deserialize(json)`:
  - `a coal tile survives a save`: set one land tile `resourceNode = 'coal'`, `resourceAmount = 120`; after the round trip the tile reads the same.
  - `a new game starts with a small coal stock`: `getChosenCiv().coal === 30`.
  - `an old save with no coal field loads with coal undefined`: delete `coal` from the chosen civ, round trip, `coal` is `undefined`.
  - `a bad coal value is cleaned on load`: `coal = -5` loads as `0`; `NaN` loads as `0`.
- [ ] **Step 2: Run** `npx vitest run src/__tests__/coalSave.test.ts`. Expected: FAIL (type errors or undefined).
- [ ] **Step 3: Implement.** Add `'coal'` to the union and `coal?: number` to `Civilization`; append `'coal'` to `PACKED_RESOURCES`; set `coal: 30` in the civ factory; in the restore block add `coal` with the same finite/non-negative sanitising as `gridStorageMwh`, but keep `undefined` as `undefined`. Use the `add-save-field` skill's checklist.
- [ ] **Step 4: Run** the test and `npx tsc --noEmit`. Expected: PASS, no type errors (any exhaustive `Record<ResourceNode, ...>` that tsc flags gets a `coal` entry).
- [ ] **Step 5: Commit** `git add src/types.ts src/sim/engine.ts src/sim/mapGen.ts src/__tests__/coalSave.test.ts && git commit -m "Coal seams and a coal stock can now be saved and loaded"`

### Task 2: Coal seams in map generation

**Files:**
- Modify: `src/sim/mapGen.ts` (new pass; call at the end of `createWorldMap`)
- Modify: `src/sim/mapPresetLayouts.ts` (`finalizePresetMap` ~1205: make sure the pass runs after water conversion)
- Modify: `src/sim/mapPresetInfo.ts` (`MapStats.coalSeams`), `src/ui/mapGeneratorModal.ts` (pill next to Nodes ~488)
- Modify: `src/__tests__/mapPresets.test.ts` (the `fingerprint` helper counts `coal` as `none`)
- Test: `src/__tests__/coalGeneration.test.ts`

**Interfaces:**
- Consumes: Task 1 `ResourceNode 'coal'`.
- Produces: `export function placeCoalSeams(tiles: Tile[][], seed: number, resourceShift: number, capitals: ReadonlyArray<{ x: number; y: number }>): void` in `mapGen.ts`; `MapStats.coalSeams: number`.

- [ ] **Step 1: Write the failing tests** in `coalGeneration.test.ts`, looping `MAP_PRESET_ORDER` at seed 2026:
  - `every capital has a coal seam within 14 tiles`.
  - `coal only sits on dry land at elevation 1 or 2, never on forest, and never beside another deposit on the same tile`.
  - `coal generation is deterministic`: two `createWorldMap` calls give identical coal tiles.
  - `terrain and non-coal deposits match the pinned originals`: fingerprint with coal read as `none` equals the same fingerprint of a map built with `placeCoalSeams` skipped (export a test-only flag, or compare against the `ORIGINAL` pins in `mapPresets.test.ts`).
  - `richer maps have more coal`: `createWorldMap('living_pantheon', 2026, { resources: 0.45 })` has more coal than `{ resources: -0.4 }` (mirror `mapGeneratorStudio.test.ts:40-48`).
  - `MapStats.coalSeams` equals a direct count.
- [ ] **Step 2: Run** the file. Expected: FAIL (`placeCoalSeams` undefined).
- [ ] **Step 3: Implement `placeCoalSeams`.** Eligible tile: `elevation` 1 or 2, `terrain` in `hill | mountain | scorched`, `resourceNode === 'none'`, not water. Chance `hash2D(x, y, seed + COAL_SALT) < base * (1 + 2 * resourceShift)` clamped at 0, `base` about 0.03 (builder tunes); amount `90 + floor(hash * 150)`. Do not change any terrain. Guarantee: for each capital, if no coal within 14 tiles, place one on the nearest eligible tile within 24 (spec's "at least one near each capital"); if the test shows a preset still without one, widen the search. Call it as the very last step of `createWorldMap`, and of the `finalizePresetMap` path so water conversion cannot clear it.
- [ ] **Step 4: Check the clearing filters.** Read `terraformBrushes.ts` ~211/226 and `mapPresetLayouts.ts` ~926 and confirm coal is cleared or kept the same way stone is when the land is reshaped (leveled land loses its node); add the stone/gold-only checks `coal` where leaving it would be a bug. Note the finding in the commit message.
- [ ] **Step 5: Run** the tests, `mapPresets.test.ts`, `mapGeneratorStudio.test.ts` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "New maps now have coal seams on hills and rock, with one near every capital"` (add only the files above).

### Task 3: Stone mines need a real deposit

**Files:**
- Create: `src/sim/mineSites.ts`
- Modify: `src/sim/engine.ts` (`resolveDecreeStructure`, the `civ_industry` case ~5753)
- Modify: `src/sim/civAi.ts` (tier-1 picker `t.terrain === 'hill' ||` ~1040; site scoring `kind === 'mine'` ~3166-3178; the `siteFor('mine')` pick ~6045-6069)
- Test: `src/__tests__/mineDeposits.test.ts`

**Interfaces:**
- Produces in `mineSites.ts`: `export function hasStoneDeposit(t: Tile): boolean` (node is `stone` or `gold_ore`); `export function isCoalSeam(t: Tile): boolean`; `export const MINE_NEEDS_DEPOSIT_MESSAGE: string`; `export const COAL_SEAM_PROTECTED_MESSAGE: string`.

- [ ] **Step 1: Write the failing tests** using `w.applyToolToTiles('civ_industry', [{x, y}])` on prepared tiles of a `living_pantheon` world:
  - `a bare hill gets a lumber mill, not a mine`.
  - `a stone node or a gold ore node gets a mine`.
  - `a coal seam gets nothing and the seam is untouched`, with the plain message returned through the same veto/message path other refused placements use (find it in `ToolApplyOutcome`).
  - `mines already standing on bare hills are untouched after 20 ticks`.
  - `the AI never picks a bare hill or a coal seam for a mine or lumber camp` (call the scoring function directly through the same entry the existing civAi tests use).
- [ ] **Step 2: Run** the file. Expected: FAIL (bare hill still gets a mine).
- [ ] **Step 3: Implement.** In `mineSites.ts` the two predicates and message constants (wording per the spec's plain-language rule). Decree: `hasStoneDeposit(t) ? 'mine' : 'lumber_camp'`; on `isCoalSeam(t)` return `'none'` with the protected message. AI: replace the three terrain-based checks with `hasStoneDeposit`, and make the lumber camp and mine picks reject coal seams. Leave built mines alone (nothing revalidates).
- [ ] **Step 4: Add the preset reach test** to the same file: every `MAP_PRESET_ORDER` capital has a stone or gold node within 24 tiles at seed 2026, so the AI is not stranded. Fix with the existing capital guarantee, not by loosening the rule.
- [ ] **Step 5: Run** `mineDeposits.test.ts`, `simulation.test.ts`, `aiGrowth.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "Stone mines now need a real stone or ore deposit; a bare hill gets a lumber mill"`.

### Task 4: The Coal Mine

**Files:**
- Modify: `src/types.ts` (`StructureType` append `'coal_mine'` near line 171-357; `ToolId` append `'civ_coal_mine'` ~369)
- Modify: `src/sim/constants.ts` (`STRUCTURE_DEFS` entry modelled on `mine` ~291-310; `TOOL_DEFS` entry ~4049; industrial zone category list ~3702)
- Modify: `src/sim/engine.ts` (`PACKED_STRUCTURES` append; `resolveDecreeStructure` case; `canPlaceDecreeAt` seam check; the placement clear at ~11377 skips coal seams for `coal_mine`)
- Modify: `src/sim/civAi.ts` (stat census ~3735: `coalMines`, `coalSeams: Tile[]`; `computeRawYields` ~4126 returns `coal`; `EconomyBreakdown` ~4668 gains `coalPerTick`; income step ~7936 adds and drains)
- Modify: `src/sim/units.ts` (villager target rule ~2850 excludes coal nodes)
- Modify: `src/sim/smartTools.ts`, `index.html` (toolbar button, hidden when `civ.coal === undefined`), `src/ui/hud.ts` (hide rule)
- Modify: `src/render3d/buildings/registry.ts` and `industrial.ts` (map `coal_mine` to the existing mine builder; `STRUCTURE_COVERAGE`), `src/render3d/buildings/` mine variants slot keys unchanged
- Modify: tests that count structure types: `render3d_e2e_matrix.test.ts` (new `STRUCTURE_EXHAUSTIVE` key; counts ~789-790), `graphicsMeshAndCache.test.ts` (~452-462, ~580), `buildingRotation.test.ts` if it rotates
- Test: `src/__tests__/coalMine.test.ts`

**Interfaces:**
- Consumes: Task 1 `coal`, Task 3 `isCoalSeam`.
- Produces: `StructureType 'coal_mine'`, `ToolId 'civ_coal_mine'`; `computeRawYields(...)` result has `coal: number`; exported `COAL_MINE_YIELD_PER_TICK = 2.4` and `COAL_MINE_DRAIN_PER_TICK = 2.4` from `constants.ts`.

- [ ] **Step 1: Write the failing tests** in `coalMine.test.ts`:
  - `a coal mine can only be placed on a coal seam`: via `w.applyToolToTiles('civ_coal_mine', ...)`; refused on bare hill and on stone; accepted on a seam; refusal message says what to build on.
  - `the seam stays under the mine`: after placing, the tile still has `resourceNode 'coal'` and its amount.
  - `a working mine adds coal and drains its own seam once per tick`: stepping one macro tick changes the civ's coal by `COAL_MINE_YIELD_PER_TICK` and the seam by `COAL_MINE_DRAIN_PER_TICK`; calling `computeEconomyBreakdown` for the HUD does not drain (Review Focus 2); running `evaluateCitySystems` twice in a tick drains once.
  - `an exhausted seam idles the mine`: amount at 0 yields no coal, node becomes `none`, no throw.
  - `a seam erased under a standing mine does not throw and yields nothing` (Review Focus 1).
  - `demolishing the mine leaves the remaining seam`.
  - `villagers never walk to coal`: the target predicate rejects a `coal` node.
  - `a legacy civ (coal undefined) gets no coal income and the tool is hidden`.
  - `save round trip keeps a coal mine and its seam`.
- [ ] **Step 2: Run** the file and `npx tsc --noEmit`. Expected: FAIL / type errors for the missing type and tool.
- [ ] **Step 3: Implement.** Follow `docs/guides/adding-a-building.md` and the `add-building` skill for the checklist. Seam rule in `canPlaceDecreeAt`: a `coal_mine` needs `isCoalSeam(t)`. Yield: census collects each finished (`buildProgress >= 80`), non-blockaded Coal Mine tile with `resourceAmount > 0` into `stat.coalSeams`; `computeRawYields` returns `coal = coalSeams.length * COAL_MINE_YIELD_PER_TICK` capped per tile by remaining amount (a pure function: no mutation). Only the real income step (~7936) adds `yields.coal` to `civ.coal` (when defined) and subtracts the drain from each seam tile, deleting the node at 0 and calling the existing dirty-tile notifier. Bulldoze and structure replacement paths already clear nodes except for the coal-mine tile itself.
- [ ] **Step 4: Update the counting tests** as listed, bumping by exactly the new type.
- [ ] **Step 5: Run** `coalMine.test.ts`, `render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`, `buildingRotation.test.ts`, `smartToolbar.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "You can now build a Coal Mine on a coal seam, and it digs the seam down"`.

### Task 5: The Coal Power Plant burns coal

**Files:**
- Modify: `src/types.ts` (`Civilization.coalFueledFrac?: number`, saved)
- Modify: `src/sim/utilities/power.ts` (`tickPowerSources` ~318 burns coal and stores the fraction; new `coalPlantsFueledFrac`; `powerSourceCapacityMw` `power_plant` case ~223)
- Modify: `src/sim/citySystems.ts` (`acc.powerPlants` ~6453-6457 and capacity ~6846-6848: scale only the coal term)
- Modify: `src/sim/utilities/ledger.ts` (coal burn line), `src/ui/utilityReport.ts` (show it)
- Modify: `src/sim/engine.ts` (restore default for `coalFueledFrac`)
- Modify: `src/sim/newsTicker.ts` or the grid card text (one plain line when coal runs short)
- Test: `src/__tests__/coalPower.test.ts`; update `r3PowerWasteBalance.test.ts` ~329-342 if the coal ledger line moves

**Interfaces:**
- Consumes: Task 1 `coal`; existing `gasPlantsFueled`, `powerBilledTick` guard.
- Produces: `export const COAL_BURN_PER_PLANT_UNIT: Record<1 | 2 | 3, number>` (builder tunes; era 1 small); `export function coalPlantsFueledFrac(ctx: WorldContext, civ: Civilization): number` returning 0..1, `1` when `civ.coal === undefined`, when the `powerGrid` crisis is off, or when `civ.id !== ctx.chosenCivId` (AI exempt).

- [ ] **Step 1: Write the failing tests** in `coalPower.test.ts` (model on the gas tests in `utilPower.test.ts:151-232`):
  - `with coal in stock the plant runs at full output and the stock goes down by the burn`.
  - `with no coal the plant makes no power and the grid card says why in plain words`.
  - `partly fueled output scales by the fraction`; the Solar Colossus and Titan Foundry half-plant bonuses stay at full.
  - `two city passes in one tick burn once` (the saved billed-tick guard).
  - `a legacy civ (coal undefined) always gets full output`; `an AI civ gets full output with zero coal`; `with the power-grid crisis off, zero coal still gives full output` (Review Focus 5).
  - `the saved fraction survives a round trip`.
  - `the ledger line and the grid capacity agree`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** the signatures above. Burn is scaled by `powerPlantLotUnits(t)` per finished plant (`buildProgress >= 80`); compute the fraction as `min(1, civ.coal / totalBurn)`, subtract `min(civ.coal, totalBurn)` once per tick inside the existing `powerBilledTick` guard, store `civ.coalFueledFrac`. Leave `acc.powerPlants` as a structure count; multiply only the `power_plant` MW term. Restore default for the new field via the `add-save-field` skill.
- [ ] **Step 4: Run** `coalPower.test.ts`, `utilPower.test.ts`, `r3PowerWasteBalance.test.ts`, `gridCrises.test.ts`, `crisisToggles.test.ts` (heavy, run it alone), `cleanTechScenarios.test.ts`, `npx tsc --noEmit`. Expected: PASS. Fix tests that hand-set `powerPlants = 1` only if they assert exact MW with coal defined.
- [ ] **Step 5: Commit** `git commit -m "The Coal Power Plant now burns coal and browns out when the coal runs out"`.

### Task 6: Top bar, inspector and overlay, docs

**Files:**
- Modify: `index.html` (coal chip `hud-coal` and `hud-coal-rate` after stone, ~78-97)
- Modify: `src/ui/hud.ts` (cache the labels ~333-340; write them ~1571-1580 via `fmtRate`; add coal to the metrics-change key ~1536; hide the chip when `coal === undefined`; tooltip ~2077; tile inspector line ~3145 names the deposit "Coal seam (N)")
- Modify: `src/render/sprites.ts` (~387, ~992) and `src/render/minimap.ts` (~106): a coal colour instead of the green fallthrough
- Modify: `docs/HANDOFF.md` (Status log line), create `docs/features/resource-deposits.md`
- Test: `src/__tests__/coalHud.test.ts`

**Interfaces:**
- Consumes: Task 4 `EconomyBreakdown.coalPerTick`, Task 1 `civ.coal`.

- [ ] **Step 1: Write the failing tests:** `the coal chip shows only when the civ has a coal stock`; `the HUD refresh key changes when coal changes` (so the display cannot freeze); `the tile inspector names a coal seam with its amount`; `sprites and minimap give coal a colour different from the default`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** the edits above. Follow the existing wood chip exactly.
- [ ] **Step 4: Run** `coalHud.test.ts` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Write the docs** per the `write-handover` skill: one Status log line, a short feature doc (seams, Coal Mine, fuel, legacy rules, open items: oil and fishing in later phases).
- [ ] **Step 6: Full check and playtest.** Run `npm run check` in the main session (not a subagent). Use the `playtest` skill on port 5190 to look at a new game: find a seam with the Resources overlay, build a Coal Mine, watch the chip and a coal plant. Report what was not played.
- [ ] **Step 7: Commit** `git commit -m "Coal shows in the top bar and on the resource map"`.
