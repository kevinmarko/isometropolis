# Resource deposits: phase 1 coal (seams, the Coal Mine, selling coal), phase 2 oil (fields, the Oil Derrick, the Refinery) and phase 3 fishing and hunting (fish shoals, boats that fish, the Hunting Lodge)

Phase 1 (coal) is the first half of this file. **Phase 2 (oil) is the section "Phase 2: oil" and Phase 3 (fishing and hunting) is the section "Phase 3: fishing and hunting", both near the end.**

Why: the player wanted resources to be something found on the map, dug out, stockpiled and managed, not only numbers that
rise. Phase 1 is coal. The player then ruled that power plants are not fuelled (no refuelling chores), so coal sells for
gold instead. Design: `docs/superpowers/specs/2026-12-20-resource-deposits-design.md`. Plan:
`docs/superpowers/plans/2026-12-20-resource-deposits-phase1-coal.md`.

## What the player sees
- **Coal seams on the map.** New maps have coal seams on hills, mountains and scorched rock. Every capital has one
  nearby, and on a map with no hill or rock near the capital the seam may sit on plain ground (grass, fertile land or
  sand, outside the starting town). Find them with the **Resources map layer** (key 3);
  coal shows dark charcoal, next to stone grey, gold yellow and the green of timber and berries. The same colours are on
  the minimap.
- **The Coal Mine.** A new decree, "Coal Mine" (`civ_coal_mine`), in the Direct Plop group beside Mill / Mine. It needs a
  coal seam under it and refuses anywhere else with "A Coal Mine needs a coal seam: open the Resources map layer to find
  one." It costs 12 wood and 4 stone, from Age I, and no coal. Dragging across a patch builds a mine on every seam in it.
  The mine **keeps its seam under it** (the Coal Mine is the one building that does not clear the deposit), and
  demolishing it leaves the rest of the seam. It renders as a dedicated colliery (`src/render3d/buildings/coalBuildings.ts`).
- **It digs the seam down.** Each finished Coal Mine digs 2.4 tons of coal a tick and takes the same 2.4 tons out of its
  seam (`COAL_MINE_YIELD_PER_TICK`, `COAL_MINE_DRAIN_PER_TICK`), flat with no staffing or power factor. When the seam is
  dry the node is removed and the mine stands idle. A seam erased from under a standing mine (terraform, road, another
  building) also idles it without error. A new seam holds 90 to 239 tons, so one mine empties it in about 38 to 100 ticks.
- **Coal sells for gold.** Every tick, after the mines have added their coal, a quarter of the stockpile sells (all of it
  once under 0.05 tons, so the stock ends at exactly 0) at 0.4 gold a ton. A steady mine sells what it digs, about 0.96
  gold a tick: small next to a starting city's roughly 25 gold a tick, on purpose (coal is a small side income in Phase 1;
  the ordinary mines still dig stone only).
  Leftover stock still sells after the seam runs dry.
- **Top bar.** A Coal chip after Stone shows whole tons in store and the net change a tick (tons dug minus tons sold,
  like the other rates). Its tooltip says what coal does, this tick's tons dug and gold earned, and "Power plants do not
  need coal." The Gold chip's rate now includes the coal sale (the economy's `goldPerTick` leaves it out on purpose), its
  tooltip says how much of the rate is coal, and the Chronicle's "Live Yields (Per Tick)" ledger shows the same Gold rate plus
  a "Coal sale" entry when the sale is above 0.
  Code: `src/ui/coalDisplay.ts` (pure helpers), used by `HudView.updateMetrics` and `updateInspector` in `src/ui/hud.ts`.
- **Tile inspector.** A bare seam reads "Coal seam (N)" (whole tons left, never 0 while any is left). A Coal Mine on a live
  seam shows the same line. A Coal Mine whose tile no longer holds a seam reads "Seam exhausted". Both are in the main list,
  not only inside the Details fold. Stone and gold-ore deposits are still named in Details as before.
- **Stone and gold mines now need a real deposit.** The Mill / Mine decree builds a Stone & Ore Mine only on a stone or
  gold-ore deposit (`hasStoneDeposit`, `src/sim/mineSites.ts`); a bare hill or scorched rock gets a Lumber Mill, so the
  player is never stuck. The decree refuses a coal seam ("That is a coal seam: use the Coal Mine decree to dig it."), because
  building over it would erase it. Mines already standing are never re-checked.
- **Power plants stay free (user decision).** Nothing in the power system changed. A civ with zero coal keeps full plant
  output and never has a brownout from coal. The player does not want refuelling chores.
- **AI civs never use coal in Phase 1.** They never mine, sell or need it, and the AI's mine and lumber-camp site checks
  skip a coal seam (`isCoalSeam`).
- **Legacy saves.** A city saved before coal has `civ.coal === undefined`: no Coal chip, no Coal Mine button
  (`isCoalMineToolVisible`), no coal sales, no coal in the gold rate. Its map keeps its tiles and gets no seams.

## Rates and limits
| Rule | Value |
|---|---|
| Coal a finished mine digs per tick | `COAL_MINE_YIELD_PER_TICK` = 2.4 tons |
| Seam drain per working mine per tick | `COAL_MINE_DRAIN_PER_TICK` = 2.4 tons |
| Share of the stockpile sold per tick | `COAL_SALE_FRACTION` = 0.25 (all of it under 0.05 tons, `coalSale`) |
| Gold per ton | `COAL_PRICE_GOLD` = 0.4 |
| Seam size at generation | 90 to 239 tons (`setCoalSeam`, `src/sim/mapGen.ts`) |
| Seam chance per eligible tile | 0.03 at default Resource Richness; none at the scarcest setting, double at the richest |
| Eligible ground | elevation 1 or 2, hill, mountain or scorched, no deposit and no building (elevation 3+ cannot be built on) |
| Guaranteed seam near each capital | within `COAL_CAPITAL_REACH` = 14 tiles, else up to 24 |
| Coal Mine cost | 12 wood, 4 stone (same as the Stone & Ore Mine), 150 HP, Age I |

## Determinism and saves
- `placeCoalSeams` runs after the tile loop and the ruins, using only `hash2D(x, y, seed + salt)` and no `rng()`, so an
  existing preset at an existing seed keeps its terrain, deposits and random sequence.
- Packed save lists are append-only: `coal` is packed resource index 5 (`PACKED_RESOURCES`, `src/sim/engine.ts`), and
  `coal_mine` is appended last in `PACKED_STRUCTURES`. No `ERA_SCHEMA_REVISION` bump. `Civilization.coal` restores through a
  sanitiser: absent stays absent (a legacy city), a bad stored value becomes 0.
- The economy digs and sells in the income step of `stepCivilizationsTick` (`src/sim/civAi.ts`), once per macro tick. The
  HUD rate preview (`computeEconomyBreakdown`: `coalPerTick`, `coalSalesGoldPerTick`) reads the same numbers and never
  digs or sells.

## Rendering
- The Coal Mine has a dedicated colliery builder (`buildCoalMine` in `src/render3d/buildings/coalBuildings.ts`, routed
  through `COAL_BUILDERS` in `src/render3d/buildings/registry.ts`):
  - **Ages I–II:** timber A-frame pithead, winding shed, stone boiler stack, timber screening tipple with angled chute over narrow-gauge coal tubs, and terraced dark spoil heap.
  - **Ages III–IV:** riveted oxide-red/dark-steel backlegged colliery headframe with twin winding sheaves, brick winding engine house, tall tapered stack, corrugated-steel screening tipple house on steel bents with loading chute, and terraced dark spoil heap.
  - **Age V:** concrete & steel Koepe shaft tower, enclosed conveyor gantry, coal washery/tipple bunker, and terraced dark spoil heap.
  - Coal/shale palette is lifted above the dark-material floor (`#383d46` / `#494d55` / `#555961`) so lit and shaded facets separate cleanly on GPU; steady yard lamp (`e = 2.75`, never neon) and chimney smoke draw only when powered and intact.
- Coal also paints charcoal on the 2D Resources map layer (`drawOverlayTint`, `src/render/sprites.ts`) and the minimap (`getMinimapColor`, `src/render/minimap.ts`).

## Tests
- `coalGeneration.test.ts` (heavy): where seams generate, richness scaling, and the capital guarantee on all ten presets,
  both on the bare map and after the starting town is built (each capital keeps a reachable coal seam, and at seed 2026 a
  reachable stone or gold-ore deposit).
- `coalSave.test.ts` (heavy): the packed index (read through the exported `PACKED_TILE_BYTES`, `PACKED_RESOURCE_BYTE` and
  `PACKED_RESOURCE_SHIFT`), the stock and the sanitiser.
- `mineDeposits.test.ts` (heavy): the stone and gold-ore deposit rule for the player and the AI, the 14-tile deposit reach
  of every preset, and a mine on a bare hill from an older save that keeps working.
- `coalMine.test.ts` (heavy): the decree, the seam under the mine, digging once per tick, dry and erased seams,
  villagers, legacy cities.
- `coalSales.test.ts` (heavy): the sale rule, the preview, power plants staying free.
- `coalPreview.test.ts` (fast): a city holding coal with no Coal Mine previews the sale and zero tons dug.
- `coalHud.test.ts` (fast): the Coal chip and its rate, the gold rate with the sale, the refresh key, the inspector
  lines, the overlay and minimap colours. It drives the real `HudView` over a stub `document`.
- `mapPresets.test.ts` (heavy): all ten presets have their terrain pinned at seeds 2026 and 7 (coal seams read as bare
  ground), which proves the coal pass moved nothing else.

## Playtest
- Played on 2026-12-20 in a production build, headless Chromium (software GL, no GPU), no console errors. A real new
  game from the Map Generator gave a capital at (125,53), 39 seams and a nearest seam 11 tiles away holding 110 tons.
  The Coal chip showed "Coal 0 +0.0/t" with a plain tooltip that says power plants do not need coal.
- Built a Coal Mine on that seam (`civ_coal_mine`). Over 6 macro ticks the seam fell 110 to 95.6 (2.4 a tick), the stock
  went 1.8, 3.15, 4.16, 4.92, 5.49, 5.92 as the quarter sale ate into it, and the gold rate read "+1.7/t" with the sale in it.
- Hover inspector: a bare seam reads "Coal seam (110)" with the Build Coal Mine hint; a mine on a seam reads the mine plus
  "Coal seam (110)"; a dry mine reads "Seam exhausted", stands idle, and leftover coal keeps selling.
- Resources map layer (called Ore/Wood at the time of this playtest; the real `button[data-overlay="resources"]`): the 3D view paints the seam tile charcoal beside the
  green timber, grey stone and yellow gold ore; the minimap shows coal pixels in that mode (a lone seam tile can drop
  out of the downsampled minimap).
- Not played: a real GPU, a long run, a saved-and-reloaded game in the browser, and the showcase city (only 2 seams).

## Known limits
- Balance is thin: a whole seam is worth 36 to 96 gold in total at 0.4 gold a ton, a few ticks of a starting city's
  income. Raise `COAL_PRICE_GOLD` or the seam size if coal should matter; `coalSales.test.ts` pins the price at no more than
  0.5 and a steady mine at under 1 gold a tick, so those tests move with it.
- The overlay legend (`OVERLAY_DEFS`, the "Resources" entry) is a gradient, so it reads "Gold/Stone (coal = dark)" rather than
  showing a separate coal swatch.
- The spec and plan still say "Resources overlay" in places; the real button said "Ore/Wood" at the time, then "Ore and wood" through Phase 2, and since Phase 3 the layer is called "Resources" (the internal id `resources` never changed). The plan still carries the old
  "pays less than a gold-ore mine" price wording (the spec and the `COAL_PRICE_GOLD` comment were corrected).
- The Stone & Ore Mine summary now says it quarries "stone and ore" (it used to claim it smelted gold, which the economy never did).
- Stone and gold ore are guaranteed near every capital like coal: `guaranteeStoneNear` (mapGen.ts) runs last and, only for a
  capital with none within `COAL_CAPITAL_REACH` on its landmass, puts one on the nearest bare hill or rock (else bare grass,
  fertile or sand) outside the starting town. Before it, seed 7 on `archipelago_realms` left a capital with none within 56 tiles.
- An AI civ that captures a Coal Mine in war digs and sells coal like the player (under 1 gold a tick); AI civs never build one.

## Phase 2: oil (fields, the Oil Derrick, the Refinery, oil-burning gas plants)

Why: Phase 1 left oil and a refinery open. The player asked for them but not for refuelling chores, and picked
"Sell + Refinery premium" for what oil is good for. Spec: the Phase 2 addendum in
`docs/superpowers/specs/2026-12-20-resource-deposits-design.md`. Plan: `docs/superpowers/plans/2026-12-21-resource-deposits-phase2-oil.md`.

### What the player sees
- **Oil fields on the map.** New maps have a few oil fields on lowland (grass, fertile land, sand), far fewer and bigger
  than coal seams: 7 to 19 a map against 20 to 258 coal seams (archipelago maps get more, 10 to 15, because they have more
  bare lowland). Each holds 150 to 300 tons. Every capital has one within `OIL_CAPITAL_REACH` = 14 tiles (up to 24).
  They show on the **Resources map layer** (key 3; it was called Ore/Wood, then Ore and wood, before Phase 3) and the minimap as dark blue-black, apart from coal's charcoal; the legend
  now reads "Gold/Stone (coal, oil = dark)".
- **The Oil Derrick.** Decree "Oil Derrick" (`civ_oil_derrick`), Direct Plop group beside the Coal Mine, Age II, 16 wood,
  8 stone and 20 gold. It needs an oil field under it and refuses anywhere else with "An Oil Derrick needs an oil field:
  open the Resources map layer to find one." Like the Coal Mine it keeps the field under it. A Mill / Mine drag onto a field is
  refused ("That is an oil field: use the Oil Derrick decree to pump it."), and AI zoning, AI sites, villagers and terraform
  all leave a field (and a coal seam) alone (`isReservedDeposit`, `src/sim/mineSites.ts`).
- **It pumps and sells.** A finished derrick pumps 3.0 tons a tick out of its field (`OIL_DERRICK_YIELD_PER_TICK` and
  `OIL_DERRICK_DRAIN_PER_TICK`) until the field is dry. Every tick a quarter of the stock sells (all of it under 0.05 tons)
  at 0.3 gold a ton, so a steady derrick earns about 0.9 gold a tick.
- **The Oil Refinery.** Decree "Oil Refinery" (`civ_refinery`), Age III, 20 wood, 40 stone, 80 gold, needs no deposit. While
  **one finished** refinery stands, oil sells for 0.6 gold a ton instead of 0.3. A second does nothing extra, a half-built or
  ruined one does nothing, and losing the last one drops the price back the same tick. The decree is **refused on an oil
  field or a coal seam** ("That is an oil field: build the Refinery beside it and put an Oil Derrick on the field." / "That is a
  coal seam: build the Refinery beside it and put a Coal Mine on the seam."); a drag that crosses one builds nothing.
- **Gas plants burn oil first (no chore).** A gas power plant spends your oil before it spends gold (`payGasFuel`,
  `src/sim/utilities/power.ts`), at the crude price, or the refined price with a refinery. Oil never lowers
  power, and the gold spent per fuelled plant never rises. But oil can run an extra plant that gold alone could not afford,
  and that extra plant then costs some gold. Nothing needs oil to run. A city with no
  oil bills exactly as before. A rich player still burns oil each tick, which shrinks the sale base.
- **Top bar and inspector.** An Oil chip after Coal shows whole tons in store and the net change a tick (pumped minus burned
  minus sold). Its tooltip says what oil does and this tick's tons pumped, burned and sold, and that nothing needs oil. The
  Gold chip's rate and tooltip, and the Chronicle's Gold ledger, include the oil sale ("Gold (incl. oil sale)" or "incl.
  coal and oil sales", with an "of which" row each). The tile inspector names an oil field with its tons ("Oil field (N)"),
  a derrick whose field is gone reads "Field exhausted", and a refinery has its own row.
- **Looks.** The derrick is a tapering lattice tower with a pumpjack and a beacon, the refinery is storage tanks, two
  columns, a pipe rack and a flare stack (`src/render3d/buildings/oilBuildings.ts`). Beacon, flare and shed windows glow
  only when powered and intact, never in the neon band.
- **Never in Phase 2:** AI civs never pump, sell or refine (`civPumpsOil`: the civ must be the chosen civ and have
  `civ.oil !== undefined`), and a captured derrick never pumps for its new owner. A legacy save (`civ.oil === undefined`)
  shows no chip and no button, and sells nothing.

### Rates and limits
| Rule | Value |
|---|---|
| Oil a finished derrick pumps per tick | `OIL_DERRICK_YIELD_PER_TICK` = 3.0 tons (field drain is the same) |
| Share of the stock sold per tick | `OIL_SALE_FRACTION` = 0.25 (all of it under `OIL_SALE_CLEARANCE_TONS` = 0.05) |
| Gold per ton | `OIL_PRICE_GOLD` = 0.3; with a finished refinery `OIL_REFINED_PRICE_GOLD` = 0.6 |
| Field size | 150 to 300 tons |
| Field chance | `OIL_BASE_CHANCE` = 0.0005 per bare lowland tile, scaled by Resource Richness |
| Derrick | 16 wood, 8 stone, 20 gold, 150 HP, Age II |
| Refinery | 20 wood, 40 stone, 80 gold, 220 HP, Age III |

### Determinism and saves
- `placeOilFields` and `guaranteeOilNear` use only `hash2D`, no `rng()`, and run **last** in `createWorldMap`, after
  `placeCoalSeams` and `guaranteeStoneNear`, so a preset at a seed keeps its terrain, ore and random sequence. The
  `mapPresets.test.ts` fingerprint masks oil, so its pins did not move. `guaranteeStoneNear` (a separate fix found while testing
  oil) changed seed 7 on `archipelago_realms` and one deposit each on `archipelago` seeds 99 and 12345 and `volcanic_caldera` seed 1.
- Append-only packed lists: `oil` is packed resource index 6, `oil_derrick` then `refinery` are appended last in
  `PACKED_STRUCTURES` (after `war_memorial` and `coal_mine`), no `ERA_SCHEMA_REVISION` bump. `Civilization.oil` restores
  through a sanitiser (absent stays absent, a bad value becomes 0). `Civilization.gasOilBurnedTons` rides along with the civ.
- The economy pumps and sells in the income step of `stepCivilizationsTick` (`civAi.ts`); the preview in
  `computeEconomyBreakdown` (`oilPerTick`, `oilBurnedPerTick`, `oilSalesGoldPerTick`, `oilRefined`) reads the same numbers.
  The refinery count is one census inside the existing per-tile loops, no new map scan.

### Tests
`oilSave`, `oilGeneration`, `stoneGuarantee`, `oilDerrick`, `oilSales`, `oilRefinery`, `oilHud` (all in `HEAVY_TESTS`), `oilGasPlants`,
`oilToolbar`, `oilBuildings`, plus `coalSeamProtection` (heavy) for the shared deposit protection and the
extended `mapPresets`, `coalGeneration`, `mineDeposits`, `coalPreview` for all ten presets. Count pins in
`smartToolbar`, `toolDeselect`, `graphicsMeshAndCache` and `render3d_e2e_matrix` went up by one per new structure, each
noted `[feat-resource-deposits-oil]`.

### Playtest (Phase 2)
- Played on 2026-12-21 in a production build, headless Chromium (software GL, no GPU), no console errors. A real new game
  from the Map Generator (`atoll_lagoon`) had 12 oil fields, the nearest 7 tiles from the capital holding 279 tons. The Oil chip
  read "Oil 0 +0.0/t" with the plain tooltip. In Age I the derrick is refused ("Reach Age II"), on bare ground it is refused
  ("An Oil Derrick needs an oil field: open the Resources map layer to find one.").
- In Age II a derrick on the field pumped 2.25, 3.94, 5.2, 6.86, 7.4, 7.8 tons into the stock over 6 ticks while the field fell
  279 to 258 (3.0 a tick) and the chip read "+0.5/t" with "3.0 tons pumped, 2.5 sold for +0.7 gold". With a finished
  refinery the tooltip adds "Your Refinery is working" and the same tick sold 2.9 tons for +1.7 gold (0.6 a ton). 40 tons
  held sold exactly a quarter (10 tons).
- Hover inspector: a bare field reads "Oil field (279)", the derrick shows the field line under its own. On the Resources map
  layer the field draws dark. The 3D derrick (lattice tower on the field tile) and refinery (tanks, columns, stack) both draw.
- Not played: a real GPU, a long run, a saved-and-reloaded game in the browser, a gas plant burning oil in the browser (the
  `oilGasPlants` tests cover it), a narrow window for the top bar. The default fresh-page showcase city (Age III) has no
  oil near the player's capital, only near the AI capitals, same as coal.

### Known limits (Phase 2)
- Balance is thin on purpose: a whole field is worth 45 to 90 gold at the crude price, double with a refinery.
- The Coal Mine still uses the generic mine look (the Phase 2 plan did not include a colliery).
- Smoothing an elevation-2 tile with the terraform brush clears an oil field on it.
- Highway ramps (`src/sim/highwayBuild.ts`) still erase a coal seam or oil field in their path.
- The default fresh-page showcase start (Age III) has no oil (and no coal) near the player's capital, only near the AI
  capitals, so the player finds oil on generated maps.
- The `spawn_ore` miracle and the beach brush / `terra_beach` can still erase a coal seam or oil field. The auto-link road,
  spark_settlers' town hall and the AI backstop can stand on a field without erasing it (the inspector then shows the field
  under a road).
- The oil chip's burn figure uses the last bill's burn, so it can be one tick stale.
- Not seen in a real GPU or on a screenshot of the 3D looks until the playtest below.

## Phase 3: fishing and hunting (fish shoals, boats that fish, the Hunting Lodge)

Why: after coal and oil the player asked for fishing and hunting, with the same rule as before: they want it to feel
alive, but no shortage may cause a brownout or a chore. They picked "Option C": fish through the existing Harbor Dock and
its boats (new fish shoals to find), and a new Hunting Lodge for game. There is no separate Fishing Wharf. Spec:
`docs/superpowers/specs/2026-12-21-resource-deposits-phase3-fish-game-design.md`. Plan:
`docs/superpowers/plans/2026-12-21-resource-deposits-phase3-fish-game.md` (the spec and plan still say the herd beat is
30 ticks; it is 8 and depends on the lodge's country, see Rates and limits). The Hunting Lodge look is in
`src/render3d/buildings/huntingBuildings.ts`.

### What the player sees
- **Fish shoals on the map.** New maps have fish shoals on shallow water (elevation 0), in patches. They show **pale teal**
  on the **Resources map layer** (key 3) and the minimap, apart from timber and berries (green), stone (grey), gold ore
  (yellow), coal (charcoal) and oil (blue-black). A shoal with less than one worthwhile catch left draws a dimmer teal
  and the inspector reads "Fish shoal (recovering)"; a full one reads "Fish shoal (60 of 60)". Every capital with shallow
  water near it has a patch of at least six shoals within boat reach (`guaranteeFishNear`, `src/sim/mapGen.ts`).
- **The layer is now called "Resources"** (it was "Ore and wood"; the internal id `resources` did not change). Messages
  that send the player to it say "the Resources map layer".
- **Boats fish.** A Harbor Dock builds exactly as before. When a shoal lies within `FISH_REACH` (16 tiles) of a finished
  dock's water along a clear line of water, that dock's boats sail out to the best shoal, pause 1.5 s to fish, and sail home.
  The catch (Food) is paid when the boat gets home, **on top of** the flat gold trip pay boats always had. A dock with no
  shoal in reach, and any boat whose shoals are all below one worthwhile catch, behaves exactly as before (the old
  random-water trip). The dock's inspector row says "Fish shoal N tiles out: your boats fish it." or "No fish shoal in reach:
  open the Resources map layer to find one."
- **Shoals refill.** A shoal gains 1 stock every 6 ticks up to 60 and never disappears; catches only ever take what is
  there. Nothing runs out for good, so there is no chore and no failure state.
- **Boats spread over docks that have a shoal in reach.** A new player boat launches from the finished Harbor Dock that has
  a shoal in reach and the fewest of the player's boats within 8 tiles, and a boat within 10 tiles of a finished dock plans
  from the nearest one (`boatOriginDock`). With no such dock (an old save, a city whose docks have no shoal near them) every
  new boat launches exactly where it always did, beside the first finished harbour building in map-scan order, for the
  player and for rivals (`findBuildSiteNearDockWater`, `civAi.ts`; the final whole-branch review found the first version
  spread boats over docks even without a shoal and changed old saves, now pinned by `fishRivalSafety.test.ts` and `fishing.test.ts`).
- **A full city still gets its specialists.** When the unit roster is full and a boat or hunter is wanted, the spawner
  retires **one idle villager**, at most once every 30 ticks (`makeRoomForSpecialist`, `src/sim/foodSources.ts`), so a
  busy city is not locked out of fishing or hunting. Player only.
- **The Hunting Lodge.** Decree "Hunting Lodge" (`civ_hunting_lodge`), Direct Plop group, Age I, 14 wood and 4 stone, one
  tile. It is refused on a coal seam or an oil field with the same messages as the Refinery. A finished lodge keeps a small
  herd of deer in the wild country around it and sends **one hunter** out from its door (the tribal-archer model); the
  hunter walks to the nearest deer in range, takes it, and carries the food home. Wild country is grass, forest or fertile
  land at ground level with no building or road on it, within 10 tiles. The more of it, the more game: one deer per 40
  such tiles, at most 5. A lodge squeezed into a built-up block has none and earns nothing; the inspector then reads
  "Little wild country around this lodge: build it near woods or meadow." (any lodge whose country holds fewer than 2
  deer). Good country reads "Herd: 3 deer in range (up to 5). Good wild country."
- **Food chip, strip and ledger.** The top-bar Food chip, the next-growth strip and the Chronicle's "Live Yields" Food row
  all show the building net plus what boats and hunters land (`foodNetWithSources`, `src/ui/fishGameDisplay.ts`). The chip
  tooltip adds "Fishing +x/t (N docks near shoals)" and "Hunting +x/t (N lodges)" when those are landing food, and its
  first line then ends ", plus fishing below" (or "hunting", or "fishing and hunting") so Net = Harvest - Eaten plus the
  lines under it. With no
  dock near a shoal and no lodge the chip, strip and ledger read exactly as before.
- **Never in Phase 3:** AI civs never build a Hunting Lodge (every build pick-list was checked), never fish shoals, and a
  captured lodge never hunts for its new owner. Rivals' economies and a city with no dock near a shoal and no lodge are
  unchanged.

### Rates and limits
| Rule | Value |
|---|---|
| Shoal stock (full) | `FISH_TILE_FULL` = 60, in `Tile.resourceAmount` of a `'fish'` node |
| Smallest catch worth the trip | `FISH_MIN_CATCH` = 3 |
| Boat reach from its dock's water | `FISH_REACH` = 16 tiles, along clear water |
| Catch per trip (Food, on top of the flat gold pay) | `fishCatchFor` = 5 + 2 x `eraWeight`: 7 / 11 / 13 in Ages I / II / III, capped by the stock |
| Regrowth | `FISH_REGROW_TICKS` = 6 ticks per 1 stock per shoal tile |
| Dock a boat plans from / dock spread | `DOCK_ORIGIN_RANGE` = 10 / `DOCK_SPREAD_RANGE` = 8 tiles |
| Shoal chance | patches on a 5-tile grid, 7% per cell scaled by Resource Richness, 60% of the cell filled |
| Capital guarantee | 6 shoals within `FISH_CAPITAL_REACH` = 20 of the capital's nearest shore, at least 4 tiles out |
| Lodge | 14 wood, 4 stone, 120 HP, Age I, territory radius 3 |
| Wild country around a lodge | `HABITAT_RADIUS` = 10, one deer per `HABITAT_PER_DEER` = 40 tiles, `HERD_MAX` = 5 |
| Herd growth | a lodge with room for `cap` deer takes `cap` of every 5 of its own beats; a beat is `HERD_REGROW_TICKS` = 8 ticks; new deer appear at least `HERD_MIN_FROM_LODGE` = 5 tiles from the lodge |
| Deer caps | `WILDLIFE_CEILING` = 120 wildlife, `HERD_UNIT_LIMIT` = 240 units (the ambient cap is 260) |
| Hunter | `HUNTER_SPEED` = 2.7, looks every 4 s, range `HUNT_RANGE` = 12, gives up a trip after 25 s |
| Food per deer | `huntFoodFor` = 8 + 3 x `eraWeight`: 11 / 17 / 20 in Ages I / II / III, paid once per deer |
| Make room | one idle villager, at most every `ROOM_MADE_EVERY_TICKS` = 30 |

Measured (`hunterUnit.test.ts`, a lodge's food over a 400-tick run, as a share of a level-1 farm's 3.4 food a tick): in Age I
a lodge with room for 1 deer earns 8.1%, for 3 deer 24.3%, for 5 deer 38.8%; good country (5 deer) earns 45.3% in Age II and
48.0% in Age III. A lodge with room for none earns nothing. The test holds good country between 25% and 75% and poor
country under 15% in every age. A fishing trip's catch is a few food on top of gold. A fishing rate is not a fixed number
(it depends on the shoal's distance and the boat count), but its ceiling is the regrowth: boats can only keep taking what
the sea puts back, which is 1 food a tick for every 6 shoal tiles (a 15-tile patch about 2.5 a tick). A full, close shoal
gives a short burst far above that (see "Playtest (Phase 3)" below), then the rate settles at the regrowth.

### Determinism and saves
- `placeFishShoals` and `guaranteeFishNear` use only `hash2D` (now exported from `mapGen.ts`), no `rng()`, and run last
  in `createWorldMap`, right after `placeOilFields` (they only fill bare shallow water, which no earlier pass touches), so a preset at a seed keeps its terrain, ore, oil and random
  sequence. The `mapPresets.test.ts` fingerprint masks fish, so its pins did not move. Hunting (`hunting.ts`) also uses
  only `hash2D`, keyed on tile and tick, never `ctx.rng()`.
- Append-only packed lists: `fish` is packed resource index 7 (`PACKED_RESOURCES`), `hunting_lodge` is appended after
  `refinery` in `PACKED_STRUCTURES`; no `ERA_SCHEMA_REVISION` bump. A damaged fish stock (NaN, negative, huge) loads
  full; a live NaN means "nothing to catch".
- **No saved civ field.** The five per-civ numbers behind the Food chip (`fishLandedFood`, `fishingRate`, `gameTakenFood`,
  `huntingRate`, `roomMadeTick`) are transient: `TRANSIENT_FISH_AND_GAME_FIELDS` strips them in `serialize()`,
  `toSnapshot()` and `restoreFromSnapshot()`, so a loaded game starts them at 0 and save JSON never carries them. Units
  gained the optional `huntTargetId` and `huntClock`, saved with the unit.
- Shoal regrowth sorts shoals into 6 buckets by `(y * MAP_SIZE + x) % 6`, so a restored game refills on the same ticks as
  the original.
- The Food-chip numbers are updated by `stepFishAndGameTick` in the world tick (`engine.ts`); the economy preview reads
  `fishingPerTick`, `huntingPerTick` and `huntingLodges` from `EconomyBreakdown` (`civAi.ts`). Only the chosen civ fishes and
  hunts; the structure census counts lodges for every owner, so every gate checks `civ.id === ctx.chosenCivId`. The sim-side
  advisor text ("Tight Food", `civAi.ts`) still reads the pure building net on purpose: boats and hunters are a bonus, not
  something the advisor should count on.

### Rendering
- The Hunting Lodge is a log cabin with a steep roof, antlers over the door, a drying rack with a hide, a woodpile and a
  small static chimney and lamp (`drawLodge`, `src/render3d/buildings/huntingBuildings.ts`), vertex colours in the merged
  batch like every other building, era shifting only the colour, nothing animated, no `Math.random`. `keepColours` stops a
  lot tint from recolouring the cabin. The hunter uses the tribal-archer model (`UNIT_ARCH_MAP.hunter`,
  `pedestrians.ts`); a lime dot on the minimap. Shoals are painted by the existing 2D layer painter and the minimap
  (`FISH_SHOAL_COLORS`).

### Tests
`fishSave` (21), `fishGeneration` (106), `fishing` (22), `huntingLodge` (29), `huntingLodgeLotPaths` (7),
`huntingBuildings` (15), `huntingHerd` (31), `hunterUnit` (21), `fishGameHud` (23), `fishRivalSafety` (5: a rival's
build sites, boats and economy are what they were without shoals; `fishing.test.ts` also pins the player's old dock
choice against a copy of the old loop). In `HEAVY_TESTS`: `fishGeneration`, `fishing`, `huntingLodge`, `huntingHerd`,
`hunterUnit`. Count pins in `render3d_e2e_matrix`, `graphicsMeshAndCache`, `toolDeselect`
and `smartToolbar` went up by one for the new structure, each noted `[feat-resource-deposits-fish-game]`.
`huntingLodge.test.ts` also scans every non-test `src/sim` file for a path that could let the AI build a lodge, and checks
16 `civAi.ts` build-choice functions and 5 tables.

### Playtest (Phase 3)
Looked at in a headless Chromium (software GL, no real GPU) against the dev server, using the Age III showcase
(`living_pantheon`, seed 3000) through `window.__isoDebug`, with the sim driven by `stepRealtime(0.1)` x 13 and
`stepWorldTick()` per tick under `freezeTime`. The browser console showed no errors, only software-GL "GPU stall" warnings.

Seen working:
- **Boats fish.** The showcase has just 10 shoals (all at x = 180, by the rival capitals), 3 player docks and no boats, so
  I stamped 6 shoal tiles (stock 60) four tiles up the canal from a dock. The spawner added boats; one sailed from the
  dock's water to a shoal, worked, came back carrying 13 food (the Age III catch) and went idle at the dock. Rival boats
  stayed at 0 food: rivals do not fish.
- **Burst, then regrowth.** `fishingRate` jumped to about 9 food a tick while boats burned the stamped shoal down from 60
  to 8-34 a tile in about 30 ticks (trips of 4 tiles), then fell to about 0.1 as the stock ran low. The sustained rate is
  the regrowth (1 food a tick per 6 shoal tiles); real shoals sit 4 to 16 tiles out, so trips are slower than this test.
- **Food chip.** Chip "-24.4/t", tooltip first line "Net -24.4/t (Harvest +145.4/t · Eaten -169.9/t, plus fishing
  below)" and a second line "Fishing +0.1/t (2 docks near shoals)".
- **Resources layer and cards.** Shoals draw as pale teal patches on the water; a drained shoal (stock 0) drew fainter. The
  layer legend reads "Timber (fish = teal)" / "Gold/Stone (coal, oil = dark)" (the low label wraps to two lines in the
  legend box: cosmetic). Clicking a shoal tile gave "Resources: Fish shoal (60 of 60)"; the Harbor Dock card gave
  "Fishing: Fish shoal 4 tiles out: your boats fish it."
- **Minimap.** With the Resources layer on, the canvas had pale-teal pixels at the rival-capital shoals' places
  (tile x 180 maps to minimap x 138, y 45-48 and 148-151). The stamped canal shoals sit under the city's own markers, so
  I could not pick them out there.
- **Hunting Lodge.** Stamped one in woods (153, 111: 110 habitat tiles, room for 2 deer) and one in town (130, 115: 23
  tiles, room for none). Cards: "Herd: 0 deer in range (up to 2). Good wild country." and "Little wild country around this
  lodge: build it near woods or meadow." Each lodge got one hunter standing at its door. With the world under 240 units
  the woods lodge grew a deer; its hunter went out, worked it, and walked home carrying 20 food (8 + 3 x 4 in Age III). The
  smoothed `huntingRate` averaged about 0.95 food a tick over 200 ticks, which is what the numbers predict (2 deer per 40
  ticks x 20 food).
- **Look.** At zoom 5, 2.2 and 0.9 the lodge reads as a log cabin with a steep grey roof, a chimney, antlers over the
  door, a woodpile, a stump and a drying frame, with the hunter at the door; at far zoom it is a small dark-roofed
  cabin among the trees. At night it is a dark, still readable silhouette (no lit window).

Not seen, so not claimed: a real GPU; a new game on a coastal map (the capital's guaranteed shoals are covered by
`fishGeneration` only); loading an older save in the browser (covered by `fishSave` and `fishRivalSafety` only); Age I and
II catches; the war-capture flow; the hunter at far zoom; whether the minimap and layer repaint the moment a stock
crosses `FISH_MIN_CATCH` (the drained shoal did draw fainter, but I did not watch the crossing).

Found while playing:
- In the showcase (337 units, over `HERD_UNIT_LIMIT` = 240) a lodge grows no deer at all, and the unit list refills within
  about 20 ticks if it is thinned. I held it under 240 by removing units every tick in the test harness to see a herd.
  This is the documented 240-unit rule, but it means a very busy late-game world may show lodges with no game; the number
  to move if that is ever a complaint is `HERD_UNIT_LIMIT` (and the shared ambient cap of 260).
- In the first run the town lodge's hunter vanished between ticks 20 and 40 (the world had 8 food and live war units). I
  did not isolate the cause: two re-runs (food held at 8, and at 300) kept both hunters for 60 to 120 ticks, and a
  replacement hunter spawned as soon as the food stock was above 22.

### Known limits (Phase 3)
- Only the player's boats fish and only the player hunts. Rivals fishing or hunting is not built.
- The catch is a bonus on top of the flat trip pay and the hunt is small by design (a lodge in the best country earns
  about 40 to 50% of a level-1 farm). No shortage of fish or game can hurt the city.
- A hunter that cannot reach its nearest deer (a river between them) does not remember the failed deer and tries it again
  after the next trip; it gives up each trip after 25 s.
- The inspector's herd line shows for an unfinished lodge too.
- The war-capture flow (a rival capturing a lodge flips `ownerCivId`) was read through in the code, not played: the captured
  lodge's hunter turns into a villager, the lodge keeps no herd, and rivals never spawn hunters or make room for one.
- `roomMadeTick` (the 30-tick rate limit of make-room) is not saved, so within 30 ticks of a make-room a reloaded game may
  retire a second idle villager sooner than the running game would, and the forced spawn skips one `ctx.rng()` draw, so the
  two games' random sequences part from then on. Bounded, player only, and accepted on purpose; save it as an optional civ
  field if exact reloads are ever needed.
- A full roster compares the player's total boats with the number of docks near shoals (not boats per shoal dock), so a
  boat parked at a no-shoal dock can keep a shoal dock from getting a fishing boat until a slot frees.
- Herd deer count against the 260-unit ambient cap that ferries, taxis, cargo ships and freight trucks also respect (lodges
  stop adding deer at 240 units, but a full herd stays, up to 5 slots a lodge in a world near the cap).
- A rival's Arcade Pier or Marina Berth can now be built over a shoal (the AI no longer avoids fish; the engine's own rule never did)
  and then erases the shoal tiles under it (`placeAiStructure` clears any node except coal and oil). The AI picks the same sites it
  picked before this feature, so on a map with few shoals the player can lose a few.
- The shoal registry rescans the map every 240 ticks (about 0.3 ms, a burst, not per frame); an undone fill waits up to 240
  ticks before it regrows. A guaranteed capital patch checks the same body of water and distance, not the boats' straight
  water line, so a patch behind a headland can be in range yet unreachable (the dock inspector then says so).
- Whether the minimap and layer repaint the instant a shoal's stock crosses `FISH_MIN_CATCH` (the dim shade) is not
  verified; it only affects when the dimmer teal appears.

## Phase 4: Fishing Wharf -> Cannery chain, seasonal migrations, hunter memory & rival AI parity

Why: Phase 3 left four deliberate follow-ups open — a dedicated coastal fishing/processing production chain, seasonal fish
migrations, hunter memory for blocked rivers, and rival AI fishing & hunting parity (plus fixing the 240-unit herd freeze
found in late-game cities).

### What shipped
- **Dedicated Fishing Wharf (`fishing_wharf`) → Cannery (`cannery`) production chain (`src/sim/fishing.ts`, `src/sim/businessEcosystem.ts`, `src/sim/civAi.ts`).**
  - `fishing_wharf` acts as a specialized coastal fishing hub: supports `FISHING_WHARF_BOAT_CAP` = 2 boats (vs 1 for a generic
    Harbor Dock), reaches shoals up to `FISHING_WHARF_REACH` = 20 tiles (vs 16), multiplies boat catch by
    `FISHING_WHARF_CATCH_MULT` = 1.5, and pulls a direct raw catch haul (`FISHING_WHARF_BASE_RAW_CATCH` = 2.4 base, scaled by
    era and seasonal yield multiplier) from reachable shoals each macro tick while preserving the `'fish'` node for regrowth.
  - `cannery` is an industrial food-processing plant; when within `CANNERY_SUPPLY_RANGE` = 24 Manhattan tiles of an active
    `fishing_wharf` (or active fishing `dock` / `poseidon_harbor` / `cargo_seaport` / `cargo_quay`), it processes landed catch
    into preserved seafood (`CANNERY_FOOD_MULTIPLIER` = 1.6x food yield, 100% with road/adjacent access or 70% unroaded) and
    earns export gold (`CANNERY_EXPORT_GOLD_PER_FOOD` = 0.55 gold per raw catch processed).
  - In `src/sim/businessEcosystem.ts`, `fishing_wharf` emits `fresh_seafood_game` (capacity `10 × level`), `cannery` links
    B2B to upstream `fresh_seafood_game` (+22% B2B output boost) and emits `processed_food` + `fresh_seafood_game` to stock
    downstream grocers, bistros, markets, taverns and taprooms. Generic `dock` behavior stays 100% backward-compatible.
- **Deterministic Seasonal Fish Migrations (`src/sim/fishing.ts`, `src/sim/civAi.ts`).**
  - `seasonalFishYieldMultiplier(season, x, y, worldSeed)` uses a pure sin-free integer hash (zero `Math.random()`, zero
    `ctx.rng()`) over 4×4 coastal cells and map latitude: Spring surges northern/temperate coastal spawning runs, Summer peaks
    broad warm-water yields, Autumn shifts runs southward, and Winter retreats into deeper/warmer southern waters.
  - `stepSeasonalFishMigration(ctx)` runs every `FISH_MIGRATION_INTERVAL_TICKS` = 12 ticks in `stepCivilizationsTick`, gently
    redistributing 1–2 stock between adjacent shoals toward seasonally favored waters and drifting up to 6 edge shoal tiles
    per step into adjacent empty shallow-water tiles along the seasonal gradient while strictly conserving total map fish stock
    and shoal count (`conservedStockDelta === 0`).
- **Hunter Memory for Unreachable Rivers / Water (`src/sim/hunting.ts`, `src/sim/units/wildlifeHunters.ts`).**
  - Deterministic per-world, per-hunter bounded memory (`WeakMap<WorldContext, ...>`, capped at `HUNTER_MEMORY_MAX_ENTRIES` = 16
    per hunter, expiry `HUNTER_UNREACHABLE_MEMORY_S` = 45 s of sim time) with test helpers `markHunterTargetUnreachable`,
    `isHunterTargetRememberedUnreachable`, and `clearHunterMemory`.
  - Whenever `landLineClear` fails across water or `moveUnit` stalls at a riverbank mid-trip, the hunter remembers that deer ID
    and tile as unreachable for 45 s and immediately switches to an alternate reachable deer on its own landmass instead of
    oscillating at the water's edge.
- **Rival AI Fishing & Hunting Parity + Late-Game `HERD_UNIT_LIMIT` (`src/sim/civAi.ts`, `src/sim/hunting.ts`).**
  - Rival AI civs now build and operate `hunting_lodge` (near forests/wild habitat), `fishing_wharf` (beside shoal-bearing
    coastline, prioritized when hungry), and `cannery` (Era II+ near their fishing wharves/docks), spawn rival hunters and
    fishing boats, and maintain deer herds around finished rival lodges.
  - `HERD_UNIT_LIMIT` is decoupled from the 260-unit ambient vehicle cap (`AMBIENT_NON_WILDLIFE_CAP` = 260, `countNonWildlifeUnits`)
    with `HERD_UNIT_LIMIT` = 600 and `WILDLIFE_CEILING` = 160, keeping deer herds healthy even in busy late-game cities with
    350–450+ non-wildlife units.

### Tests (Phase 4)
- `fishingHuntingPhase4.test.ts` (fast, deterministic): covers `fishing_wharf` → `cannery` supply chain & `businessEcosystem`
  `fresh_seafood_game` / `processed_food` linkage, `seasonalFishYieldMultiplier` & `stepSeasonalFishMigration` conservation and
  determinism across all 4 seasons, hunter unreachable-river memory & mid-trip riverbank pivot, rival AI `hunting_lodge` /
  `fishing_wharf` / `cannery` parity, and `HERD_UNIT_LIMIT` (600) thriving under 400 non-wildlife units.
- `huntingLodge.test.ts`, `huntingHerd.test.ts`, `hunterUnit.test.ts`, `fishing.test.ts` all updated/verified green.

## Phase 5: Coal & Oil in Real Freight / B2B & Automatic Dry-Seam Imports
- `coal_mine` and `oil_derrick` seed Stage 1 freight reachability only while their deposit still holds tons (`resourceAmount > 0`).
- `power_plant` (`coal_fuel`) and `gas_plant` (`refined_fuel`, `crude_oil`) route over real `FreightComponents` in `businessEcosystem.ts` without changing legacy `b2bProcessorCount` or breaking free power plants (`civ.coal === 0` never browns out); freight-linked plants receive additive `+6%` (coal) / `+8%` (gas) MW efficiency bonuses.
- Freight truck dispatch (`civAi.ts`) dispatches `steel_auto` trucks directly to `power_plant` and `gas_plant`.
- When local coal seams or oil fields run dry and a freight gateway (port or border rail/highway) exists with treasury above the 150-gold cushion, dry-seam automatic fuel imports keep linked plants and heavy industry fueled (`autoImportFuel`, idempotently billed once per tick via `fuelAutoImportBilledTick`, toggleable in City Hall → Supply Chain).
- The Deposits Ledger (`resourceLedger.ts`, `resourceLedgerView.ts`) reports freight-connected vs. disconnected mines/derricks, B2B linked consumers, active export contracts, and dry-seam auto-import tons/costs.

## Open items
- Legacy `coalSale` / `oilSale` flat stockpile exports and zero-coal power plant immunity remain intact by design for backward compatibility.
