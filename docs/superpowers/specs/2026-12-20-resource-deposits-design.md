# Resource deposits: coal first, then oil, fishing and hunting (design)

Status: approved, then revised 2026-12-20 (power plants are not fuelled; coal sells for gold). Date: 2026-12-20. Size: a project, built in three phases. Phase 1 is specified in full here.
Phases 2 and 3 are outlined and each gets its own short addendum before any code is written.

## Intent and why

Today a city's resources are four numbers (food, wood, stone, gold) and four map deposits (berries, timber, stone, gold ore).
The Coal Power Plant burns nothing, harbors "launch ships for fish" but no fish exist, and the ambient deer give nothing.
The player wants a richer resource economy: fuels (coal, oil), mining that depends on real deposits, and living
resources (fish, animals). Resources should be something the player finds on the map, extracts, stockpiles and has to
manage, not just numbers that rise.

## Decisions the user made

- **Storage approach A:** deposits live on the tile, as `ResourceNode` values with `resourceAmount`, extending what
  exists. (Rejected: a separate deposit list, B; and a mix, C. See Approaches.)
- **Every mine needs a deposit:** the player's mines are restricted to deposits, the same way the AI's already are. This
  covers the existing Stone & Ore Mine and the new Coal Mine.
- **No refuelling (revision):** the player does not want to manage fuel for power plants. Power plants stay free, exactly as
  today. Coal is instead a stockpile that sells automatically for gold (user chose "Sell for gold").

## Goals

1. New deposit kinds on the map: coal and oil (finite, land), fish (renewable, water). Coal in Phase 1.
2. A coal stockpile shown in the top bar with a per-tick rate, like wood.
3. A Coal Mine that can only be built on a coal seam, and that draws the seam down until it is exhausted.
4. Mined coal sells automatically for gold, so a Coal Mine has a clear payoff. Power plants are NOT fuelled: no coal means
   nothing bad happens.
5. Mines (existing and new) can only be placed on a real deposit, with a plain message saying what to build on.
6. Old saves load and play exactly as before.

## Non-goals

- No per-material freight routing. The supply-chain routing stays blind to which raw material a mine makes. (The
  business-ecosystem matching layer picks up new commodities cheaply, but coal is not added to it in Phase 1.)
- No new stockpile for fish or game. They feed food.
- No retroactive coal in existing saves. Old cities keep their tiles; they get no coal seams.
- No changes to mines that are already built.
- No AI dependence on coal in Phase 1.

## Anti-goals (a failure even if it technically works)

- An existing city blacks out or loses its mines on load.
- The screen gets busier. No new floating or ambient effects. Rendering stays vertex-coloured and merged: no per-object
  meshes for deposits, mines or animals.
- Existing preset maps at their existing seeds change terrain, existing deposits or random sequence.

## Constraints (verified in the code)

- **Saves.** Deposit kinds are a 4-bit index in the packed tile record (`PACKED_RESOURCES`, engine.ts ~560): 16 slots,
  5 used. Append only; never reorder. Structure types likewise append to `PACKED_STRUCTURES` (engine.ts ~596). No
  `ERA_SCHEMA_REVISION` bump is needed for appended enum values. A new civ field restores through an explicit
  sanitised default (the `gridStorageMwh` pattern in the restore block). Use the `add-save-field` skill.
- **Pinned map output.** `mapPresets.test.ts` fingerprints terrain, `resourceNode` and `resourceAmount` for the original
  presets and seeds. New deposits must be placed in a separate pass keyed on `hash2D(x, y, seed + K)` (mapGen.ts
  ~514-553 style), never by adding `rng()` calls inside the tile loop (that shifts everything after it). Added coal
  nodes will change the fingerprint of those presets; the terrain and existing-deposit parts of the pin must stay
  identical and any re-pin must be deliberate and noted in the PR.
- **Many deposit clearing sites.** About 40 places set `resourceNode = 'none'` (terraform, roads, bulldoze, water
  conversion). Several are "stone or gold only" filters: terraformBrushes.ts ~211/226, mapPresetLayouts.ts ~926,
  `getTileCommodityKinds` (supplyChain.ts ~247, businessEcosystem.ts ~233, and a copy in the test oracle). Each must be
  checked so coal is neither wrongly kept nor wrongly cleared.
- **Costs.** Wood, stone and gold costs are read in about 20 files. Do not add a `coalCost` to every structure
  definition. Phase 1 needs no coal cost at all.
- **No power changes.** Nothing in the power system (`power.ts`, `gridCrises.ts`, the power parts of `citySystems.ts`) is
  touched. Coal never causes a brownout, so no crisis toggle is needed in Phase 1.
- **Tests.** New structure types require updates to tests that count every structure type
  (`render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`, others). Bump counts, never loosen. New sim logic
  gets a test; any file over about 8 s goes in `HEAVY_TESTS`.
- **Unused code is an error** (`noUnusedLocals`), and `Record<CommodityKind, ...>` style maps make `tsc` the guard.

## Approaches considered

- **A. Deposits on the tile (chosen).** Add kinds to `ResourceNode`. Reuses harvesting, depletion, saving and the 2D
  resources overlay. Cost: audit the clearing sites; place new deposits in a separate generation pass.
- **B. A separate deposit list on the world.** Cannot disturb tile code or pinned maps and can carry richer data, but it
  duplicates the tile concept, needs its own save field, and bulldoze/terraform and both map overlays would need to
  know about it.
- **C. A mix: tile deposits for coal and oil, a separate regrowth system for fish and game.** Two systems to maintain.
  Not needed: fish stock fits a tile's `resourceAmount` (tracked only for fished tiles), and herds can reuse the
  existing deer units.

## Phase 1: coal (my calls unless marked)

### Data
- `ResourceNode` gains `'coal'`, appended at packed index 5. `UnitAgent.carryType` is not changed (no villager carries
  coal; see Extraction).
- `Civilization` gains `coal?: number`. **Undefined means a legacy city: coal power stays free.** New games start with a
  stock of 0. Restore sanitises it (`finite`, `>= 0`) and leaves undefined as undefined.
- `StructureType` gains `'coal_mine'`, appended to `PACKED_STRUCTURES`.

### Map generation
- A separate coal pass after the normal tile loop: coal goes on hills, mountain flanks and scorched rock that have no
  other deposit and are not water. Density scales with the Resource Richness setting (`resourceShift`) so the studio's
  rich-beats-scarce test keeps holding.
- Each capital gets at least one coal seam within the same reach as the guaranteed gold, stone and timber (mapGen.ts
  ~382-398).
- Presets that build from layout (`getPresetLayout`, `finalizePresetMap`) get the same pass after finalisation, so
  water conversion cannot wipe it.
- Map-stat pills and the studio count coal (extend `MapStats` per kind).

### Placement rule (all mines)
**Fact found while checking this design:** the player already cannot place a Stone & Ore Mine just anywhere. The only
route is the Mill / Mine decree (`civ_industry`, engine.ts ~5753), which builds a mine on a hill, scorched rock, or a
stone or gold-ore node, and builds a Lumber Mill everywhere else. Zone growth for AI civs uses the same rule
(civAi.ts ~1039, ~3166). So "restrict all mines to deposits" is only a real change if the rule gets stricter.
**Decided by the user: option (b), real deposits only.** A Stone & Ore Mine needs an actual stone or gold-ore node under
it. A bare hill or scorched rock no longer counts. This changes the Mill / Mine decree (`civ_industry`, engine.ts ~5753),
the AI's zone growth (civAi.ts ~1039) and the AI's site checks (civAi.ts ~3166-3178, ~6045-6069). Where there is no
node the decree still builds a Lumber Mill, so the player is never stuck. Existing mines are grandfathered.
- **Coal Mine:** needs a coal seam under its footprint. This is new, and certain.
- **Coal seams are protected from the Mill / Mine decree.** On a coal seam the decree refuses with a message pointing to
  the Coal Mine decree. Otherwise a hill seam would be built over by a Stone & Ore Mine, which erases it.
- One shared check is used by the player's decrees and by every AI pick site (civAi.ts ~1039, ~3166-3178, ~6045-6069),
  so the AI never picks a site the player could not, and no AI site lands on a coal seam.
- Mines already standing are grandfathered: nothing re-validates built tiles.
- Refusals are plain: say what to build on ("A coal mine needs a coal seam: open the Resources overlay to find one";
  "That is a coal seam: use the Coal Mine decree").
- Coal on elevation 3 or higher cannot be built on (`canPlaceDecreeAt`), so the coal pass avoids those tiles.

### Placing the Coal Mine
- A new decree tool `civ_coal_mine` (tool id, tool definition and toolbar button, smart-toolbar entry, hotkey if free),
  1x1, era gating through the structure's minimum era. It is the only place the "needs a coal seam" refusal appears.
- The toolbar button is hidden in legacy cities (coal undefined), which have no seams.

### Extraction
- The Coal Mine is a normal structure with a definition modelled on `mine` (cost, era, health, territory, summary), era
  and numbers left to the builder.
- **The seam stays under the mine.** Placing a Coal Mine does not clear the tile's coal node or amount (the ordinary
  placement path at engine.ts ~11377 clears it; the Coal Mine is exempt). Demolishing the mine leaves the remaining
  seam. Flattening or building over the tile with another structure still erases it, as for stone and gold nodes today.
  Stone and gold mines are unchanged: they do not draw down a seam.
- **Yield is per mine and read from its own tile.** Today mine yield is a per-civ count (`stat.mines * 2.4`, civAi
  ~4280), so a seam drain cannot ride on that. Each economy pass, every finished Coal Mine yields coal and subtracts the
  same amount from its tile's `resourceAmount`. `computeRawYields` has two callers (civAi ~4738 and ~7935); the drain
  must happen once per tick, on the real income step only, never on the preview that feeds the rate display. Find the
  mines through the existing structure census, never a full-map scan. At zero the node is removed, the mine idles, and the
  inspector says the seam is exhausted.
- Villagers do not walk to or carry coal. The villager target rule (units.ts ~2850) takes any non-`none` node on raised
  ground, so coal must be excluded there explicitly.
- The mine reuses the existing mine look at first; its own 3D builder and variants are Phase 2.

### Top bar and inspector
- A coal chip with rate in the top bar, shown only when the civ has a coal stockpile (new games). It must be added to the
  top bar's refresh check or the display freezes. The tile inspector names the deposit ("Coal seam (N)").
- The existing 2D Resources overlay and minimap get a coal colour (unknown kinds currently fall through to green).

### Selling coal and power
- **Power plants are not fuelled.** The Coal Power Plant behaves exactly as it does today. No power code changes.
- **Coal sells for gold.** Mined coal goes into the civ's stockpile (`civ.coal`). In the same income step that credits the
  mine's coal, a fixed share of the stockpile (a quarter per tick, all of it once under 0.05 tons so the stock settles at
  0) is sold at a fixed gold price per ton, added to gold like other income. A steady Coal Mine sells what it digs, so it pays
  under 1 gold a tick (2.4 tons at 0.4 gold a ton), small next to a city's income. That is deliberate: coal is a small
  side income in Phase 1, and the ordinary mines still dig stone only. The HUD rate
  preview computes the same sale and never changes the stock. Legacy cities (coal undefined) sell nothing. AI civs never
  mine coal.

### Tests (new)
- Placement: mine and coal mine accepted on a deposit, refused off one with the message; existing mines unaffected;
  AI picks obey the same rule.
- Map generation: pinned terrain and existing deposits unchanged; coal present near each capital; richness scales it.
- Extraction: coal accrues, seam drains, mine idles at zero.
- Selling: a share of the stock sells each tick and gold rises by tons times price; the stock never goes negative;
  legacy city sells nothing; the preview matches the real sale without changing the stock.
- Power: a civ with a Coal Power Plant and no coal still gets full output and no brownout.
- Save: round-trip of the new node kind, structure and civ field; an old save loads with coal undefined.
- Count updates for tests that enumerate structure types.

## Phase 2: oil (addendum, approved choice: "Sell + Refinery premium")
**Why:** the player wants oil as a second deposit to find and develop, like coal, with no refuelling chores. Power plants
and vehicles must never run dry or need oil to keep working.

**Approaches considered.** (1) Sell oil for gold only: smallest, but a refinery would have no reason to exist.
(2) **Sell + Refinery premium (chosen by the user):** derrick pumps oil, a quarter of the stock sells each tick, a
Refinery turns stock into fuel that sells for about double, and Gas Turbine plants burn oil before Gold so oil only ever
lowers their cost. (3) Oil feeds industry with an output boost: more systems touched, and a buff the player cannot see.

**Rules (user choice in bold, everything else is the builder's call, marked as such):**
- **Oil seams** are a new `ResourceNode` `'oil'` on lowland land tiles, placed by a `hash2D` pass after the tile loop,
  after `placeCoalSeams`, never from `rng()` (same rule as coal; map generation for existing seeds stays byte-for-byte
  the same apart from added deposits). Every capital gets one oil field within reach, like the coal guarantee.
  (Builder's call: a field is 150 to 300 tons; fewer, bigger fields than coal.)
- **Oil Derrick** (new structure `oil_derrick`, appended last in `PACKED_STRUCTURES`, never reordered; `'oil'` appended
  at the next free `PACKED_RESOURCES` index): stands only on an oil field, keeps the field, pumps it down (builder's
  call: 3.0 tons a tick) until dry, then idles ("Field exhausted"). Stock goes to `civ.oil` (`undefined` = legacy save:
  no chip, no button, no sales). Villagers never harvest oil; AI civs never build derricks; a captured derrick must not
  pay an AI (the Phase 1 follow-up gate applies).
- **Selling:** a quarter of the oil stock sells each tick at a low price (builder's call: 0.3 gold a ton), mirroring
  `coalSale` with its own pure function, named constants and preview field.
- **Refinery** (new structure `refinery`, appended last in `PACKED_STRUCTURES`): an industrial building, Age III or
  later (builder's call), needs no deposit. While a finished Refinery exists, the oil sale price becomes the refined price
  (about double: builder's call, 0.6). A second refinery adds nothing (no stacking, no chores). Never required for
  anything else to work.
- **Gas Turbine plants burn oil before Gold:** the fuel bill that `power.ts` charges in gold (`gasFuelGold`) is first
  paid from `civ.oil` at the same gold value per ton as the sale price, then the rest in gold as today. Gold per fuelled
  plant never rises and power never drops, but oil can run an extra plant that gold alone could not afford. It never adds a
  way to lose power, and a civ with zero oil behaves exactly as before.
- **UI:** an Oil chip next to Coal (hidden in legacy saves), tile inspector lines ("Oil field (N)", "Field exhausted"),
  the gold rate includes the oil sale, plain refusals ("An oil derrick needs an oil field: open the Ore/Wood overlay to
  find one"), and the Stone & Ore Mine / Coal Mine refusals protect oil fields the same way they protect coal seams.
- **3D:** oil fields are drawn on the Ore/Wood overlay in 3D (dark, slightly blue-black, distinct from coal's charcoal)
  and on the minimap. Own 3D looks for the Oil Derrick (derrick tower and pump) and the Refinery (tanks and flare stack).
  Builder's call on the Coal Mine's own 3D look: separate task, only if it fits the perf budget; keep the vertex-colour
  merged-batch approach and respect the LOD ranges.
- **Out of scope:** oil in the supply chain or freight, oil spills or fire hazards, AI use of oil, power fuel chores,
  and music.
- **Tests:** generation (guarantee on all presets), save round-trip and legacy load, derrick drain and exhaustion,
  sale and refinery premium, the gas turbine paying from oil first and never worse than before, UI helpers, count
  updates in the tests that enumerate structure types.

## Phase 3: fishing and hunting (outline; superseded)
**The full Phase 3 design is `2026-12-21-resource-deposits-phase3-fish-game-design.md`** (fish shoals worked by the existing Harbor
Dock, plus a new Hunting Lodge; the user chose option C). The outline below is kept as history and differs from it: shoals hold a
stock directly like coal and oil, boats add the catch on top of the flat trip pay, and there is no collapse event.
- **Fish:** a `'fish'` node on shallow water tiles; `resourceAmount` is the stock, tracked only for fished tiles
  (untouched water counts as full by hash), regrowing through a small registry rescanned on a slice of ticks. Fishing
  boats take a catch at sea and bring it home, crediting food at the existing boat-return payout. Overfishing collapses
  a shoal; gate any collapse event with `isCrisisEnabled`.
- **Game:** hunters take the existing deer; a spawner regrows herds with a stable cap per area. The deer today are placed
  once at map creation and never respawn.

## Decision on mine placement (settled)
"Restrict all mines to deposits" was first decided on the belief that the player could place a mine anywhere. The Mill /
Mine decree already limited mines to hills, scorched rock and stone or gold-ore nodes, so the user was asked again and
chose **(b), real deposits only** (a bare hill no longer counts). Cost the builder must handle: an AI whose territory has
no nodes builds fewer mines, and older maps have fewer nodes on bare hills than on deposit tiles; add a test that every
preset still gives each capital a reachable stone or gold node, and keep the guaranteed capital-adjacent deposits.

## Out of scope here
Removing the floating leaves and petals is a separate change (PR 171).

## Left to the builder
Amounts, yields, the coal price, costs, eras, colours, exact message wording, test file names, and whether coal gets a
guaranteed amount per capital beyond one seam.
