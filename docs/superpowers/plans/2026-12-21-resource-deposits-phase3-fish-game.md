# Resource Deposits, Phase 3: Fish Shoals and the Hunting Lodge Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fish shoals on shallow water that the player's Harbor Dock boats find, fish and deplete for extra food, plus a Hunting Lodge that keeps a small herd of deer and sends a hunter after them. Nothing ever needs fish or game to keep working, and nobody's existing income drops.

**Architecture:** `'fish'` is a new `ResourceNode` on the tile (append-only save slot 7), seeded by a `hash2D` pass after `placeOilFields`; `resourceAmount` is the shoal's stock and the node never clears at zero. Fishing is a change to the existing `boat` unit branch in `units.ts`, gated to the player's civ: from the nearest finished dock it sails to the best shoal in reach, takes a catch, returns to that dock's water and pays the catch on top of today's flat trip pay. A new `src/sim/fishing.ts` holds the pure helpers and the regrowth step; a new `src/sim/hunting.ts` holds the herd and the `hunter` loop. Both feed small transient rolling rates on the civ that the Food chip's tooltip reads. The Hunting Lodge is a normal 1x1 structure, copied from an existing food or timber building.

**Tech Stack:** TypeScript, Vite, three@0.170 (vertex-colour merged batches), vitest.

**Spec:** `docs/superpowers/specs/2026-12-21-resource-deposits-phase3-fish-game-design.md` (approved by the user). Model: `docs/superpowers/plans/2026-12-21-resource-deposits-phase2-oil.md` and the merged oil code (`placeOilFields` in `src/sim/mapGen.ts`, `src/sim/mineSites.ts`, `civPumpsOil` in `src/sim/civAi.ts`, `src/ui/oilDisplay.ts`, `src/render3d/buildings/oilBuildings.ts`). Project rules: `CLAUDE.md`. Line numbers below are approximate (other work lands first): find the place by the named symbol.

## Global Constraints

- Nothing needs fish or game. There is no stockpile, no chip, no selling, no crisis toggle (the six in `crisisSettings.ts` stay six), no fish or game cost on any structure, no collapse event.
- **The fish bonus is on top of today's flat boat pay, never instead of it** (`6 + 2*eraWeight` food, `7 + 3*eraWeight` gold, 1.5 knowledge on `state === 'return'`). A dock with no shoal in reach behaves exactly as before this phase ("in reach" means any shoal tile, at any stock, 3.2 to `FISH_REACH` tiles from the water beside a finished dock of the player's civ); an overfished shoal only shrinks the bonus to 0.
- **Player only.** Fishing and hunting gate on `civ.id === ctx.chosenCivId` (same shape as `civPumpsOil`). Rival boats, captured docks' boats and captured lodges neither fish nor hunt; rivals never build a lodge (no AI pick list, spawner or backstop gets it).
- **Dock origin (a boat has no dock of its own today).** The spawner makes boats beside the first finished dock but gives them the capital as home, and a boat pays only if it finds water within 3 tiles of home. So a fishing trip is planned statelessly: a player boat within `DOCK_ORIGIN_RANGE = 10` tiles of a finished dock uses the nearest one as its origin, looks for shoals from there, and returns to that dock's water (not the capital's). A dock not in reach of any shoal, and a boat with no dock within 10 tiles, run today's code untouched. The player's spawner puts each new boat at the finished dock with the fewest boats within 8 tiles (ties: scan order); rivals spawn as today.
- **Making room (the player's roster cap is only 42 / 58 / 66, and the role chain falls back to `villager`).** `makeRoomForSpecialist` retires one idle villager (no carry, no order; the `roomForResponder` pattern, `incidents.ts` ~381) at most once per 30 ticks, player only, when the roster is full and the spawner wants a hunter or a boat for a dock in reach of a shoal. The civ never exceeds its cap; a dock not in reach of any shoal never triggers it.
- New maps change only by added shoals: placed with `hash2D(x, y, seed + salt)` after `placeOilFields`, never with `rng()`. Terrain, elevation, older deposits, coal seams and oil fields stay byte-for-byte the same. The `mapPresets.test.ts` `fingerprint` reads `fish` as `none`, as it already does for coal and oil, so the pin does not change and nothing is re-pinned.
- Save lists are append-only: `'fish'` goes at `PACKED_RESOURCES` index 7 (after `'oil'`); `'hunting_lodge'` goes last in `PACKED_STRUCTURES`, after `'refinery'`, under a `// [feat-resource-deposits-fish-game] (appended; never reorder)` comment. No `ERA_SCHEMA_REVISION` bump. **No new saved civ field:** the rolling rates are optional civ fields the explicit civ restore list in `engine.ts` never copies (as `gasPlantsFueled` is not), so they reset on load. Units are saved wholesale, so the new `hunter` role needs no save change.
- Numbers (from the spec; implementers tune only inside the required behaviours): `FISH_TILE_FULL = 60`; catch `5 + 2*eraWeight` (7 / 11 / 13) capped by the tile's stock; `FISH_MIN_CATCH = 3`; regrow 1 stock per shoal tile every `FISH_REGROW_TICKS = 6`; `FISH_REACH = 16`; capital guarantee reach 20; lodge 1x1, `minEra: 1`, 14 wood, 4 stone, 0 gold, 120 hp, territory radius 3; `HABITAT_RADIUS = 10`, herd cap `clamp(floor(habitat / 40), 0, 5)`, `HERD_REGROW_TICKS = 8` (amended in Task 6: 30 earned a tenth of a farm; a lodge with room for `cap` deer takes `cap` of every 5 of its own beats), `WILDLIFE_CEILING = 120`, `HUNT_RANGE = 12`, `HUNT_FOOD = 8 + 3*eraWeight` (11 / 17 / 20).
- Required behaviours beat numbers: one boat on a fresh 10-tile patch never exhausts it; four boats on one small patch pull it down and their bonus shrinks; a rested shoal is full again in about 8 minutes at 1x; one lodge in good country earns about half a level-1 farm; a lodge in a built-up block earns almost nothing.
- A hunter is a citizen-like worker: never in `isCombatUnitRole`, `isVehicleUnitRole` or `isMunicipalVehicleRole`. Hunters and lodge deer must not starve civ spawns: the ambient cap is 260 on `ctx.units.length`, `civUnitCap` 240 counts civ-owned non-vehicle units only.
- Rendering: vertex-colour merged batches only, no per-object meshes, no animation or new ambient effect; fine props in `detail()`, far stand-ins in `farOnly()` (`src/render3d/buildings/kit.ts`). Shoals draw on the resource layer only.
- Player text is plain: say what is wrong and what to build. Commit messages say what the player sees change.
- Implementers: no commits (the lead commits), no full suite, no dev servers. Run only the targeted `npx vitest run --maxWorkers=1 <files>` and `npx tsc --noEmit` (`noUnusedLocals` is on). A test file over ~8 s goes in `HEAVY_TESTS` in `vitest.config.ts`. Count-pinning tests are bumped by exactly the new items with a `+1 [feat-resource-deposits-fish-game]` note, never loosened. Do not `git checkout`/`reset`/`stash`.

## Review Focus

1. A dock with no shoal in reach, a legacy save, and a rival's boat all pay exactly today's flat trip (a golden comparison against the unchanged rule), and no boat ever pays less than the flat pay. Tests in Tasks 1 and 3.
2. A `fish` node must never sit on land or under a changed tile: raising, filling or converting a shoal clears it, and a stray node on a non-shallow-water tile is inert and loads as `none`. A shoal at stock 0 keeps its node and refills. Tests in Tasks 1 and 3.
3. The herd never exceeds its cap or the wildlife ceiling, a lodge in a built-up block holds at most 1 deer, and a world already near the 260-unit ambient cap spawns no new deer and still lets civs spawn. A full roster of villagers still gets its hunter and its fishing boat (by retiring one idle villager) and never exceeds its cap. Tests in Tasks 3, 5 and 6.
4. A hunter pays exactly once per deer: a deer killed or removed mid-walk, a deer that cannot be reached, or a lodge bulldozed mid-trip ends the trip cleanly with no payout and no stuck unit. Tests in Task 6.
5. The Food chip never shows more than landed: a fresh load shows 0 until boats and hunters land something, and the chip, tooltip and net rate agree. Tests in Task 7.

**Order:** 1, then 2 and 4 in parallel (disjoint files), then 3, 5, 6, 7 in turn. Task 8 touches only `src/render3d/buildings/huntingBuildings.ts` and its test, so it can run beside 6 and 7 once 4 is in. Task 9 is last and runs in the lead session.

---

### Task 1: Fish deposit kind, shoal helpers, save round-trip, clearing sites

**Files:**
- Modify: `src/types.ts` (`ResourceNode` line 29 gains `'fish'`)
- Modify: `src/sim/engine.ts` (`PACKED_RESOURCES` ~576 append `'fish'`; the tile restore at ~12874 gets the sanitiser below)
- Create: `src/sim/fishing.ts` (constants and predicate only in this task)
- Modify: every site that turns a shallow-water tile into land or raises it WITHOUT clearing the node. About 55 places already set `resourceNode = 'none'`, so the audit is the other way round: search for every assignment that changes `terrain` away from `'water'` or changes `elevation` on a water tile in `src/sim` (`terraformBrushes.ts`, `mapPresetLayouts.ts`, `engine.ts`, fill and bridge-removal paths) and check each clears the node. Known gap: the `settle` brush (`terraformBrushes.ts` ~196-209) turns water into sand at elevation 1 and clears only stone, gold ore and coal
- Test: `src/__tests__/fishSave.test.ts` (model: `oilSave.test.ts`)

**Interfaces:**
- Produces in `fishing.ts`: `FISH_TILE_FULL = 60`, `FISH_MIN_CATCH = 3`, `FISH_REACH = 16`, `FISH_REGROW_TICKS = 6`; `isFishShoal(t: Tile): boolean` (true when `t.resourceNode === 'fish'`, `t.terrain === 'water'` and `t.elevation === 0`: a stray node elsewhere is inert); `fishStock(t: Tile): number` (`resourceAmount` clamped to `0..FISH_TILE_FULL`). `ResourceNode` includes `'fish'`; `PACKED_RESOURCES[7] === 'fish'`.

- [ ] **Step 1: Write the failing tests** with `new WorldState('living_pantheon', 7)`, `serialize()` / `WorldState.deserialize(json)` and the snapshot path, as `oilSave.test.ts` does:
  - `a fish shoal survives a save`: a shallow-water tile with `resourceNode 'fish'`, `resourceAmount 37` reads back the same; a depleted shoal (`0`) stays a `fish` node at 0 (not cleared).
  - `fish is packed as slot 7 of the compact save, after oil`.
  - `a bad shoal stock is cleaned on load`: `NaN`, `-5` and `999` load as `FISH_TILE_FULL`; `12` loads as `12`.
  - `a fish node on land or deep water loads as none` (the stray-node sanitiser).
  - `the snapshot path used by undo keeps shoal tiles and stock`.
  - `an old save with no shoals loads exactly as before` (no tile gains a node).
  - `isFishShoal is true only on shallow water at elevation 0`.
  - `raising a shoal tile with the terraform brush, filling it, or converting it to land clears the node and the amount` (Review Focus 2); `the settle brush (water to sand at elevation 1) clears it`; `levelling or painting the water around it keeps it`.
- [ ] **Step 2: Run** `npx vitest run --maxWorkers=1 src/__tests__/fishSave.test.ts`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `add-save-field` skill checklist: append `'fish'` to the union and `PACKED_RESOURCES`; create `fishing.ts` with the constants and the two helpers; add the restore sanitiser beside the resource restore (a `fish` node on a tile that is not shallow `water` at elevation 0 becomes `'none'` with amount 0; a non-finite, negative or over-full amount on a real shoal becomes `FISH_TILE_FULL`; a stored 0 stays 0); clear the node at each gap the audit finds, `settle` included (a shoal that becomes land must not keep a fish node). Any exhaustive `Record<ResourceNode, ...>` tsc flags gets a `fish` entry.
- [ ] **Step 4: Run** the test, `oilSave.test.ts`, `coalSave.test.ts`, `terraformBrushes.test.ts` and `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Fish shoals can now be saved and loaded, and filling water in clears them".

### Task 2: Fish shoals in map generation

**Files:**
- Modify: `src/sim/mapGen.ts` (new pass after `placeOilFields` ~449; reuse `nearestTile`, `labelRegions`)
- Modify: `src/sim/mapPresetInfo.ts` (`MapStats.fishShoals` beside `oilFields`), `src/ui/mapGeneratorModal.ts` (a Shoals pill after the Oil pill)
- Modify: `src/__tests__/mapPresets.test.ts` (`fingerprint` reads `fish` as `none`, like `coal` and `oil`)
- Test: `src/__tests__/fishGeneration.test.ts` (model: `oilGeneration.test.ts`)

**Interfaces:**
- Consumes: Task 1 `'fish'`, `FISH_TILE_FULL`, `FISH_REACH`.
- Produces: `export function placeFishShoals(tiles: Tile[][], seed: number, resourceShift: number, capitals: ReadonlyArray<{ x: number; y: number }>): void`; `export const FISH_CAPITAL_REACH = 20`; `MapStats.fishShoals: number`.

- [ ] **Step 1: Write the failing tests**, looping `MAP_PRESET_ORDER` at seed 2026 (and the second seed the oil test uses):
  - `${preset}: shoals sit only on shallow water` (terrain `'water'`, elevation 0, no structure, no other node); never on land or `deep_water`.
  - `${preset}: every shoal tile holds FISH_TILE_FULL`.
  - `${preset}: shoals come in patches, not speckle`: the median shoal tile has at least 2 shoal neighbours among its 8.
  - `${preset}: every capital with shallow water within 20 tiles has a shoal within FISH_REACH of the nearest such water tile`; a capital with no shallow water within 20 is allowed none.
  - `${preset}: the pass only turns empty water into shoals`: strip fish, rerun `placeFishShoals` on the stripped copy, compare tile by tile; coal seams and oil fields are exactly where they were.
  - `${preset}: shoal generation is deterministic` and uses no `rng()` (terrain and the older deposits of a map match the same map built without the pass).
  - `about one shallow tile in 25 is a shoal on the default preset` (between 1 in 60 and 1 in 12).
  - `richer maps have more shoals`: `{ resources: 0.45 }` beats `{ resources: -0.4 }`.
  - `MapStats.fishShoals equals a direct count`.
  - `the preset pin's terrain and older-deposit fingerprint are unchanged` (the pin reads `fish` as `none`).
- [ ] **Step 2: Run** the file. Expected: FAIL (`placeFishShoals` undefined).
- [ ] **Step 3: Implement `placeFishShoals`.** Eligible tile: `terrain === 'water'`, `elevation === 0`, `structure === 'none'`, `resourceNode === 'none'`. Patches: cut the map into 5x5 cells; a cell is a patch when `hash2D(cx, cy, seed + FISH_PATCH_SALT) < FISH_PATCH_CHANCE * (1 + 2 * clamp(resourceShift, -0.5, 0.5))`; inside a patch cell an eligible tile becomes a shoal when `hash2D(x, y, seed + FISH_TILE_SALT) < 0.6`. Tune `FISH_PATCH_CHANCE` (start near 0.07) so the default preset lands near 1 in 25 shallow tiles. Pick two new salts and grep the file to confirm no other `hash2D` uses them. Guarantee per capital: find the nearest shallow-water tile within `FISH_CAPITAL_REACH`; if no shoal is within `FISH_REACH` of it, turn the nearest eligible tiles into a 6-tile blob at least 4 tiles out from that shore tile. Call it right after `placeOilFields(...)` and extend that comment. Change no terrain. Presets built from a layout get the same pass after finalisation, as oil did.
- [ ] **Step 4: Check the clearing filters**: `lowerLandTo` and the layout conversions in `mapPresetLayouts.ts` run before the pass (no change); note it in the hand-back.
- [ ] **Step 5: Run** `fishGeneration.test.ts`, `oilGeneration.test.ts`, `coalGeneration.test.ts`, `mapPresets.test.ts`, `mapGeneratorStudio.test.ts`, `npx tsc --noEmit`. Expected: PASS. If the file runs over ~8 s, add it to `HEAVY_TESTS`.
- [ ] **Step 6: Hand back.** Suggested commit: "New maps now have fish shoals in the shallows, with one near every coastal capital".

### Task 3: Boats fish the shoals from their dock, shoals regrow, and a full city still gets its boats

**Files:**
- Modify: `src/sim/fishing.ts` (the logic below)
- Create: `src/sim/foodSources.ts` (rolling rates, the per-tick step, `makeRoomForSpecialist`)
- Modify: `src/sim/units.ts` (the `boat` branch ~4318)
- Modify: `src/sim/civAi.ts` (the boat spawn ~8758: for the chosen civ, `findBuildSiteNearDockWater` ~9211 takes the dock with the fewest boats within 8 tiles; [amended in the final review: only docks with a shoal in reach take part; with none, the boat launches where it always did, beside the first finished harbour building in map-scan order, so old saves and cities with no shoal near a dock are unchanged]; a full roster with a dock in reach of a shoal and no boat calls `makeRoomForSpecialist`)
- Modify: `src/types.ts` (`Civilization` gains optional transient `fishLandedFood?: number`, `fishingRate?: number`, `gameTakenFood?: number`, `huntingRate?: number`, `roomMadeTick?: number`, with a comment that they are never saved)
- Modify: `src/sim/engine.ts` (`worldTickSteps` ~5170: call `stepFishAndGameTick(this)` right after `stepElementsTick(this)`)
- Test: `src/__tests__/fishing.test.ts`

**Interfaces:**
- Consumes: Task 1 `isFishShoal`, `fishStock`, constants.
- Produces in `fishing.ts` (`DOCK_ORIGIN_RANGE = 10`, `DOCK_SPREAD_RANGE = 8`, plus):
  - `civFishesShoals(ctx: WorldContext, civ: Civilization): boolean` (`civ.id === ctx.chosenCivId`).
  - `fishCatchFor(era: number): number` (`5 + 2 * eraWeight(era)`).
  - `nearestFinishedDock(ctx: WorldContext, civ: Civilization, x: number, y: number, maxDist: number): { x: number; y: number } | null` (the water point beside the nearest finished dock of the civ, found the way `findBuildSiteNearDockWater` finds it; reads the civ's structure list, not the whole map).
  - `nearestShoalDistance(ctx: WorldContext, x: number, y: number): number | null` (distance to the nearest `isFishShoal` tile, at any stock, 3.2 to `FISH_REACH` tiles away; null when none).
  - `shoalsInReach(ctx: WorldContext, x: number, y: number): boolean` (`nearestShoalDistance(...) !== null`).
  - `docksNearShoals(ctx: WorldContext, civ: Civilization): number` (finished docks of the civ with `shoalsInReach` from their water).
  - `boatOriginDock(ctx: WorldContext, civ: Civilization, boat: UnitAgent): { x: number; y: number } | null` (null unless `civFishesShoals`, a finished dock lies within `DOCK_ORIGIN_RANGE` of the boat and `shoalsInReach` from that dock's water; null means today's code path runs untouched).
  - `findShoalFor(ctx: WorldContext, fromX: number, fromY: number): Tile | null` (best `fishStock >= FISH_MIN_CATCH` within 3.2 to `FISH_REACH` tiles, no structure on it, higher stock first then nearer).
  - `takeCatch(tile: Tile, era: number): number` (removes and returns `min(stock, fishCatchFor(era))`, never below 0, never clears the node).
  - `stepShoalRegrowth(ctx: WorldContext): void` (cheap: a registry of shoal tiles rebuilt by one scan when absent, or a sliced row scan; adds 1 stock to each shoal below `FISH_TILE_FULL` once per `FISH_REGROW_TICKS` ticks; drops a `fish` node whose tile is no longer shallow water at elevation 0).
- In `foodSources.ts`: `noteFoodLanded(civ: Civilization, kind: 'fish' | 'game', food: number): void` (adds to the accumulator); `foldFoodRates(civ: Civilization): void` (`rate = rate * 0.9 + landed * 0.1`, then zero the accumulator); `stepFishAndGameTick(ctx: WorldContext): void` (calls `stepShoalRegrowth` and `foldFoodRates` for the chosen civ; it does not run the herd: Task 5 calls `stepHerds` from the per-civ pass in `civAi.ts`); `makeRoomForSpecialist(ctx: WorldContext, civ: Civilization): boolean` (player civ only; rate-limited to once per 30 ticks by a transient `civ.roomMadeTick` (not by a tick modulo, which could miss the spawner's own cadence); retires one idle villager of the civ with no carry and no order, as `roomForResponder` does; true when it freed a place).

- [ ] **Step 1: Write the failing tests** (a `living_pantheon` world, a dock built beside the sea, shoals placed by hand on water tiles, `stepUnitsRealtime` as `multiModalTraffic.test.ts` does):
  - `fishCatchFor is 7, 11 and 13 for Ages I, II and III`; `takeCatch stops at the stock, at 0 and leaves the node`.
  - `a player boat beside a dock in reach of a shoal brings home the flat pay plus the catch to that dock's water, and the shoal's stock falls by the catch`, even when the capital has no water near it.
  - `with two docks, a boat at the second dock fishes the second dock's shoal`; `the spawner puts the next player boat at the dock with the fewest boats within 8 tiles, and a rival's boat at the first dock as today`. Amended in the final review: with no dock near a shoal the player's boat also goes where it always did (first finished harbour building in scan order); `findBuildSiteNearDockWater` has no `onlyNearShoals` flag.
  - `a dock whose shoals are all below the minimum catch makes the flat trip, returns to the dock's water and stays anchored there`.
  - `a dock with no shoal in reach pays exactly today's flat pay, sails and returns exactly as before` (golden comparison: food, gold, knowledge and the boat's path equal a baseline world with no shoals at the same tick, Review Focus 1); same for a boat with no finished dock within 10 tiles.
  - `a rival's boat and a captured dock's boat never take from a shoal` (Review Focus 1).
  - `a shoal tile with a structure on it is not fished`.
  - `a shoal at 0 keeps its node and refills one stock per 6 ticks to full and stops there`.
  - `four boats on one 4-tile patch pull it down and the bonus shrinks toward 0 while the flat pay stays` (Review Focus 1).
  - `one boat on a fresh 10-tile patch never exhausts it over 600 ticks`.
  - `a stray fish node on land is dropped by the regrowth step`.
  - `the rolling rate counts what landed`: after a trip `civ.fishingRate > 0`; with no trips it decays toward 0; a loaded save starts at 0/undefined.
  - `the regrowth step touches no more than a small constant of tiles per tick` (count tile reads with a spy or a per-call bound).
  - `a player civ at its roster cap, all idle villagers, with a dock in reach of a shoal and no boat, gets a boat within 60 ticks by retiring one villager and never exceeds its cap; a dock not in reach of any shoal, a rival and a half-built dock trigger nothing` (Review Focus 3).
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement.** In the `boat` branch, call `boatOriginDock` first; when it is null leave the branch exactly as it is. Otherwise, when idle choose `findShoalFor(ctx, dock.x, dock.y)` and sail to it; with none, take today's random-water choice but return to the dock's water. On arriving at a shoal tile (state `'move'`, distance <= 0.35) enter `state 'work'` for about 1.5 s (`u.stateTimer = 1.5`, reuse the bobbing `animPhase`), then `u.carryType = 'food'; u.carryAmount = takeCatch(tile, civ.era)` and head for `findNearestTile(tiles, dock.x, dock.y, 3, isPassableWater)` (the same water lookup the spawner uses) instead of the capital's water. In the existing `state === 'return' && canAwardTripPayout(u)` payout, after the flat pay add `u.carryAmount` food when `u.carryType === 'food'`, call `noteFoodLanded(civ, 'fish', u.carryAmount)`, and zero the carry. Keep the flat pay lines byte-for-byte as they are. In the spawner, apply the dock choice and the make-room call to the chosen civ only.
- [ ] **Step 4: Run** `fishing.test.ts`, `multiModalTraffic.test.ts`, `perfBudget.test.ts`, `npx tsc --noEmit`. Expected: PASS. Add the file to `HEAVY_TESTS` if over ~8 s.
- [ ] **Step 5: Hand back.** Suggested commit: "Harbor Dock boats now fish shoals near their dock and bring home extra food; shoals refill when left alone"

### Task 4: The Hunting Lodge can be placed

**Files:**
- Modify: `src/types.ts` (`StructureType` append `'hunting_lodge'` after `'refinery'`; `ToolId` append `'civ_hunting_lodge'`)
- Modify: `src/sim/constants.ts` (`STRUCTURE_DEFS.hunting_lodge`; `getStructureZoneCategory`; `TOOL_DEFS.civ_hunting_lodge`)
- Modify: `src/sim/engine.ts` (`PACKED_STRUCTURES` append; `depositRefusal` ~5788, which covers only the industry, coal mine, derrick and refinery decrees today, plus `resolveDecreeStructure`; and the lot paths ~6680 and ~10815 and the ~11531 "every other building covers its deposit" rule: `isReservedDeposit` does NOT guard every building, so without this a lodge would erase a seam or field)
- Modify: `src/sim/mineSites.ts` (message if the Refinery's wording does not read right for a lodge)
- Modify: `src/sim/civAi.ts` (`CivStructureCounts.huntingLodges` and `createEmptyCounts`; `accumulateStructureCount` counts only `buildProgress >= 100`; confirm no AI pick list, spawner or backstop can choose it)
- Modify: `src/sim/citySystems.ts` (jobs like a small timber building: grep `case 'lumber_camp'`), `src/sim/blueprints.ts`, `src/render/routeQuery.ts`, `src/render/sprites.ts` (tool to structure), `src/sim/smartTools.ts` (group, map, keywords: hunt, deer, game, meat, lodge, cabin), `index.html` (button beside the other food buildings)
- Create: `src/render3d/buildings/huntingBuildings.ts` (`export type HuntingStructureType = 'hunting_lodge'`; `HUNTING_BUILDERS = { hunting_lodge: <the lumber_camp builder> }` as a stand-in Task 8 replaces); route it in `registry.ts` (union, `BASE_BUILDERS` spread, `STRUCTURE_COVERAGE.hunting_lodge = 'building'`)
- Modify (counts): `render3d_e2e_matrix.test.ts` (`STRUCTURE_EXHAUSTIVE.hunting_lodge`; `ALL_STRUCTURES` and `NON_NONE_STRUCTURES` +1), `graphicsMeshAndCache.test.ts` (+1), `toolDeselect.test.ts` (+1), `smartToolbar.test.ts` (`allDefIds` +1, `htmlTools` +1)
- Test: `src/__tests__/huntingLodge.test.ts`

**Interfaces:**
- Consumes: `isReservedDeposit` (`mineSites.ts`).
- Produces: `StructureType 'hunting_lodge'`, `ToolId 'civ_hunting_lodge'`; `CivStructureCounts.huntingLodges: number`. Definition: label `'Hunting Lodge'`, wood 14, stone 4, gold 0, maxHp 120, housing 0, `minEra: 1`, territoryRadius 3, 1x1; summary "Sends a hunter after deer nearby and keeps a small herd around it. Best beside woods and meadow."

- [ ] **Step 1: Write the failing tests** (`w.applyToolToTiles(tool, coords)`, Age I):
  - `is an Age I building with a tool that costs 14 wood and 4 stone and no gold`.
  - `it can be placed on bare grass and forest, and is refused on a coal seam and an oil field with a plain message, with the deposit untouched`, by the decree tool, a dragged placement and every lot path that can place a structure.
  - `a finished lodge is counted by the census; a half-built one is not`.
  - `no computer civ ever builds one` (no AI list holds `hunting_lodge`; run 200 ticks of a world and count zero rival lodges).
  - `save round trip keeps a lodge`; `the lodge button sits with the other food buildings in index.html and is never hidden`.
- [ ] **Step 2: Run** the file and `npx tsc --noEmit`. Expected: FAIL.
- [ ] **Step 3: Implement** with the `add-building` skill (sibling: `lumber_camp` for the definition, jobs and zone category; the Refinery for the deposit refusal). Grep `'lumber_camp'` and `civ_lumber_camp` and add the lodge beside it only where a player-placed food or timber building is meant.
- [ ] **Step 4: Bump the counting tests** as listed.
- [ ] **Step 5: Run** `huntingLodge.test.ts`, `oilRefinery.test.ts`, `coalMine.test.ts`, `render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`, `smartToolbar.test.ts`, `toolDeselect.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 6: Hand back.** Suggested commit: "You can now build a Hunting Lodge from Age I".

### Task 5: Each lodge keeps a small herd of deer

**Files:**
- Create: `src/sim/hunting.ts`
- Modify: `src/sim/civAi.ts` (the per-civ pass that already holds the civ's finished structure tiles, `civStructTiles`: call `stepHerds(ctx, civ, lodgeTiles)` for the chosen civ only, beside the spawner block ~8735; no new 65k-tile scan)
- Test: `src/__tests__/huntingHerd.test.ts`

**Interfaces:**
- Consumes: Task 4 `hunting_lodge`, `huntingLodges`.
- Produces in `hunting.ts`: `HABITAT_RADIUS = 10`, `HABITAT_PER_DEER = 40`, `HERD_MAX = 5`, `HERD_REGROW_TICKS = 8` (amended in Task 6: 30 earned a tenth of a farm; a lodge with room for `cap` deer takes `cap` of every 5 of its own beats), `HERD_MIN_FROM_LODGE = 5`, `WILDLIFE_CEILING = 120`, `HUNT_RANGE = 12`; `isHabitat(t: Tile): boolean` (terrain grass, forest or fertile, elevation 1, no structure, no road); `habitatCount(ctx: WorldContext, lx: number, ly: number): number`; `herdCap(habitat: number): number` (`clamp(floor(habitat / HABITAT_PER_DEER), 0, HERD_MAX)`); `deerNear(ctx: WorldContext, lx: number, ly: number, range: number): UnitAgent[]` (live `wildlife` units, `hp > 0`); `stepHerds(ctx: WorldContext, civ: Civilization, lodges: ReadonlyArray<Tile>): void` (for each finished lodge, on ticks where `(ctx.totalTicks + lodge.x * 7 + lodge.y * 13) % HERD_REGROW_TICKS === 0`, if the deer in `HUNT_RANGE` are below `herdCap(habitat)`, the total wildlife below `WILDLIFE_CEILING` and `ctx.units.length` is well under the 260 ambient cap, spawn one `wildlife` unit like the ones in `mapGen.ts` ~1127 on a habitat tile in range at least `HERD_MIN_FROM_LODGE` away. Choose the tile and the animation phase with `hash2D` of the lodge's coordinates and `ctx.totalTicks`, never `ctx.rng()`, so a lodge does not shift the world's random sequence).

- [ ] **Step 1: Write the failing tests:**
  - `herdCap is 0 below 40 habitat tiles, 1 at 40, 5 from 200 up`; `isHabitat is false on roads, buildings, water and hills`.
  - `a lodge in woods grows its herd to the cap of 5 and never beyond` (step 600 ticks).
  - `a lodge in a built-up block holds at most 1 deer` (Review Focus 3).
  - `existing deer in range count toward the cap`: a lodge with 5 ambient deer around spawns none.
  - `no deer spawn once total wildlife reaches the ceiling`, and none spawn with `ctx.units.length` near 255 (Review Focus 3); civ spawns still happen in that world.
  - `a lodge never spawns a deer on a non-habitat tile or closer than 5 tiles to itself`.
  - `no lodge, no spawns`; `a half-built lodge spawns none`; `a rival's lodge (placed by hand) spawns none`.
  - `herd growth uses no rng`: the world's `rng()` sequence after 100 ticks equals a twin world with no lodge.
  - `the herd step reads only the lodge list, not the whole map` (a tile-read bound).
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** `hunting.ts` and the per-civ call (chosen civ only, `civ.id === ctx.chosenCivId`). Reuse `ctx.spawnUnit` with the same stats as the ambient deer (`role: 'wildlife'`, `civId: null`, hp 30).
- [ ] **Step 4: Run** `huntingHerd.test.ts`, `huntingLodge.test.ts`, `perfBudget.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "A Hunting Lodge now keeps a small herd of deer alive around it".

### Task 6: The hunter takes deer and brings home food

**Files:**
- Modify: `src/types.ts` (`UnitRole` append `'hunter'`)
- Modify: `src/sim/hunting.ts` (`huntFoodFor`, `stepHunter`)
- Modify: `src/sim/units.ts` (call `stepHunter` where `boat` is handled, ~4318; keep it out of every combat and vehicle list)
- Modify: `src/sim/civAi.ts` (spawner role chain ~8749: `else if (civ.id === ctx.chosenCivId && rc('hunter') < stat.huntingLodges)` right after `boat` and before `warship`; spawn on a finished lodge tile; when the roster is full and a lodge has no hunter, call `makeRoomForSpecialist` from Task 3)
- Modify: `src/render3d/dynamic/pedestrians.ts` (`UNIT_ARCH_MAP.hunter = 'hunter'`; confirm the era kits do not override it), `src/render/minimap.ts` (a unit dot for `hunter`), and any other role lists the `add-unit-role` skill's non-vehicle parts name
- Test: `src/__tests__/hunterUnit.test.ts`

**Interfaces:**
- Consumes: Task 5 helpers; Task 3 `noteFoodLanded`, `makeRoomForSpecialist`.
- Produces: `UnitRole 'hunter'`; `huntFoodFor(era: number): number` (`8 + 3 * eraWeight(era)`); `stepHunter(ctx: WorldContext, u: UnitAgent, civ: Civilization, dt: number): boolean` (true when it handled the unit).

- [ ] **Step 1: Write the failing tests:**
  - `huntFoodFor is 11, 17 and 20 for Ages I, II and III`.
  - `a finished lodge gets exactly one hunter from the spawner, the player's civ only; a rival never gets one` (and no hunter spawns for a half-built lodge).
  - `a full roster of villagers still gets its hunter: with a finished lodge and the civ at its roster cap, within 60 ticks one idle villager is retired and a hunter spawns, the civ's unit count never exceeds its cap, and a half-built lodge or a rival triggers nothing` (Review Focus 3).
  - `a hunter walks to the nearest deer in range, takes it and pays HUNT_FOOD once at the lodge`: the deer is gone, food rose by `huntFoodFor(era)`, `civ.huntingRate > 0`.
  - `a deer killed or removed while the hunter walks ends the trip with no payout and the hunter picks a new deer or goes idle` (Review Focus 4).
  - `a deer that cannot be reached ends the trip by timeout (about 25 s) with no payout` (water between them).
  - `a lodge bulldozed mid-trip drops the carried meat and the hunter ends cleanly` (no stuck unit, no NaN).
  - `a hunter with no deer in range idles at the lodge`.
  - `a hunter is not a combat unit, a vehicle or a municipal vehicle`, counts as an agent for the civ roster, and a raid that kills it is followed by a respawn.
  - `hunting rate: a lodge in good country earns between 25% and 75% of a level-1 farm's food per tick over 400 ticks` (measure the farm with the same world, same era).
  - `save round trip keeps a hunter carrying meat and its deer`.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** with the `add-unit-role` skill's non-vehicle parts (type and classification, spawn, per-frame behaviour, the pedestrian role map, minimap dot, tests). Loop: `idle` at the lodge, every ~4 s `deerNear(...)` and choose the nearest; `move` on land at about 2.7 tiles/s; `work` for 1.5 s at the deer; set the deer's `hp = 0` and remove it as other deaths are cleaned up; `return` carrying food `huntFoodFor(civ.era)` (`carryType = 'food'`); on arrival pay once, `noteFoodLanded(civ, 'game', amount)`, zero the carry (this single-pay-by-zeroing replaces the boat's `canAwardTripPayout`, which would refuse a repeat payout at one spot). A trip abandons after 25 s. Tune `HERD_REGROW_TICKS` and `huntFoodFor` only if the rate test cannot land in its band.
- [ ] **Step 4: Run** `hunterUnit.test.ts`, `huntingHerd.test.ts`, `incidents.test.ts`, `tourismVehiclesAndOverlays.test.ts`, `npx tsc --noEmit`. Expected: PASS. Add the file to `HEAVY_TESTS` if over ~8 s.
- [ ] **Step 5: Hand back.** Suggested commit: "Hunters now walk out from a Hunting Lodge, take deer and bring home food".

### Task 7: Food chip, inspector, layer colours, the "Resources" layer name

**Files:**
- Create: `src/ui/fishGameDisplay.ts` (model: `src/ui/oilDisplay.ts`)
- Modify: `src/sim/civAi.ts` (`EconomyBreakdown` gains `fishingPerTick: number` and `huntingPerTick: number`, read from `civ.fishingRate` and `civ.huntingRate` and rounded to 1 decimal; `netFoodPerTick` itself is unchanged and stays a pure function of buildings)
- Modify: `src/ui/hud.ts` (food chip ~1632: the chip text and `dataset.deficit` use `net + fishing + hunting`; the tooltip ~1634 adds the lines; inspector rows beside the oil rows ~3148)
- Modify: `src/render/sprites.ts` (`drawOverlayTint` resources fill ~389: fish) and `src/render/minimap.ts` (~106)
- Modify: the layer's player-facing name, from "Ore and wood" to "Resources": `src/sim/constants.ts` (the layer's label, ~7952, and the legend text), `src/sim/mineSites.ts`, `src/ui/coalDisplay.ts`, `src/ui/oilDisplay.ts`, `src/ui/overlayGroups.ts` (help text now mentions shoals), and the tests that quote it (`coalHud.test.ts`, `oilHud.test.ts`, `oilDerrick.test.ts`)
- Test: `src/__tests__/fishGameHud.test.ts` (model: `oilHud.test.ts`)

**Interfaces:**
- Consumes: Tasks 3 and 6 `civ.fishingRate`, `civ.huntingRate`; Task 3 `docksNearShoals`, `nearestFinishedDock`, `nearestShoalDistance`; Task 5 `herdCap`, `deerNear`.
- Produces in `fishGameDisplay.ts`: `foodSourceLines(econ: Pick<EconomyBreakdown, 'fishingPerTick' | 'huntingPerTick'>, docksNearShoals: number, lodges: number): string[]` ("Fishing +0.8/t (2 docks near shoals)", "Hunting +0.4/t (2 lodges)"; none when the rate is 0; the dock count comes from Task 3's `docksNearShoals`, computed only when the tooltip or inspector is built, never per frame); `shoalInspectorText(t: Tile): string | null` ("Fish shoal (42 of 60)", "Fish shoal (recovering)"); `dockInspectorText(distance: number | null): string` (the distance is to the nearest shoal tile from the dock's water; "Fish shoal 9 tiles out: your boats fish it." / "No fish shoal in reach: open the Resources map layer to find one."); `lodgeInspectorText(deer: number, cap: number): string` ("Herd: 3 deer in range (up to 4). Good wild country." / "Little wild country around this lodge: build it near woods or meadow.").

- [ ] **Step 1: Write the failing tests:**
  - `the chip rate is net plus fishing plus hunting, and the tooltip names each in plain words`; with both 0 the chip and tooltip read exactly as before (Review Focus 5).
  - `a fresh load shows no fishing or hunting income until something lands`.
  - `the inspector names a shoal with its stock, a depleted one as recovering, a dock's nearest shoal or the plain "none in reach" line, and a lodge's herd`.
  - `the lodge in a built-up block says it has little wild country`.
  - `sprites and minimap give a fish shoal its own colour`: pale teal, different from timber, berries, stone, gold ore, coal and oil, and a dimmer shade when the stock is below `FISH_MIN_CATCH`.
  - `the layer is called Resources everywhere a player reads it` (no remaining "Ore and wood" or "Ore/Wood" in `src` player text), and the help text mentions shoals.
- [ ] **Step 2: Run** the file. Expected: FAIL.
- [ ] **Step 3: Implement** following the oil chip line for line; `hud.ts` stays a thin caller of `fishGameDisplay.ts`. Update the renamed strings and the three tests that quote them in the same change.
- [ ] **Step 4: Run** `fishGameHud.test.ts`, `oilHud.test.ts`, `coalHud.test.ts`, `oilDerrick.test.ts`, `mapGeneratorStudio.test.ts`, `npx tsc --noEmit`. Expected: PASS.
- [ ] **Step 5: Hand back.** Suggested commit: "Fishing and hunting income shows in the Food chip, shoals show on the Resources map, and the layer gets its right name".

### Task 8: 3D look for the Hunting Lodge

**Files:**
- Modify: `src/render3d/buildings/huntingBuildings.ts` (a real `buildHuntingLodge(lot: Lot): void` replaces the stand-in; model: `oilBuildings.ts`)
- Test: `src/__tests__/huntingBuildings.test.ts` (model: `oilBuildings.test.ts`, helpers in `src/__tests__/helpers/render3dProbe.ts`)

**Interfaces:**
- Consumes: Task 4 `HUNTING_BUILDERS` routing (registry lines are already in).
- Produces: `HUNTING_BUILDERS: Record<HuntingStructureType, (lot: Lot) => void>` with the real builder.

- [ ] **Step 1: Write the failing tests**, for every era 1 to 5 x powered/unpowered x 4 road facings: overlap-free (`findCoplanarOverlaps`), no degenerate triangles, finite, inside the lot (+-0.03), no emissive when boarded, a steady low emissive only at the doorway lamp when powered (never the neon band), a silhouette with a roof peak taller than the walls, a triangle count under 2,500, LOD near and far views (the drying rack and woodpile exist only near, the far stand-in is plainer), and a different triangle count from the `lumber_camp` stand-in.
- [ ] **Step 2: Run** the file. Expected: FAIL (stand-in).
- [ ] **Step 3: Build the look** from `kit.ts` helpers, colours from the lot, no `Math.random`, `weatherCol` on materials: a log cabin with a steep roof, antlers over the door, a drying rack with a hide and a woodpile, a small chimney (static, no smoke). The era shifts the colour only (log, timber, stone base). Nothing animates.
- [ ] **Step 4: Run** `huntingBuildings.test.ts`, `render3d_tier5_adversarial.test.ts`, `graphicsMeshAndCache.test.ts`, `render3d_e2e_matrix.test.ts`, `perfBudget.test.ts`, `npx tsc --noEmit`. Expected: PASS. Put the test in `HEAVY_TESTS` if over ~8 s.
- [ ] **Step 5: Hand back.** Suggested commit: "The Hunting Lodge gets its own look: a log cabin with antlers over the door".

### Task 9: Docs, handoff and playtest (lead session)

**Files:**
- Modify: `docs/features/resource-deposits.md` (a Phase 3 section; close the "Open items" entry), `docs/HANDOFF.md` (one Status log line)

**Interfaces:**
- Consumes: everything above.

- [ ] **Step 1: Write the docs** with the `write-handover` skill: shoals and the guarantee, the boat trip and the bonus-on-top rule, regrowth, the lodge, the herd and the hunter, rival and legacy rules, numbers, the layer rename, open items (a Fishing Wharf if ever wanted, rivals fishing, seasons, a colliery look for the Coal Mine).
- [ ] **Step 2: Full check** in the main session only: `npm run check`.
- [ ] **Step 3: Playtest** with the `playtest` skill on port 5190: a new game on a coastal map; the Resources layer (and the minimap) show pale-teal shoals on the water beside the dark coal and oil; build a Harbor Dock near one and watch a boat sail to it, pause, and return, with the Food chip rate and tooltip showing "Fishing"; the shoal's inspector stock falls and recovers; build a Hunting Lodge in woods and watch the herd grow, a hunter walk out and bring a deer home; a lodge in the middle of a town says it has little wild country; load an old save and see docks unchanged. Report what was not played.
- [ ] **Step 4: Hand back** to the lead with `land-change`. Suggested commit: "Fishing and hunting are in the handbook and the handoff".
