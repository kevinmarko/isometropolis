# Resource deposits: phase 1 coal (seams, the Coal Mine, selling coal) and phase 2 oil (fields, the Oil Derrick, the Refinery)

Phase 1 (coal) is the first half of this file. **Phase 2 (oil) is the section "Phase 2: oil" near the end.**

Why: the player wanted resources to be something found on the map, dug out, stockpiled and managed, not only numbers that
rise. Phase 1 is coal. The player then ruled that power plants are not fuelled (no refuelling chores), so coal sells for
gold instead. Design: `docs/superpowers/specs/2026-12-20-resource-deposits-design.md`. Plan:
`docs/superpowers/plans/2026-12-20-resource-deposits-phase1-coal.md`.

## What the player sees
- **Coal seams on the map.** New maps have coal seams on hills, mountains and scorched rock. Every capital has one
  nearby, and on a map with no hill or rock near the capital the seam may sit on plain ground (grass, fertile land or
  sand, outside the starting town). Find them with the **Ore and wood map layer** (key 3);
  coal shows dark charcoal, next to stone grey, gold yellow and the green of timber and berries. The same colours are on
  the minimap.
- **The Coal Mine.** A new decree, "Coal Mine" (`civ_coal_mine`), in the Direct Plop group beside Mill / Mine. It needs a
  coal seam under it and refuses anywhere else with "A Coal Mine needs a coal seam: open the Ore and wood map layer to find
  one." It costs 12 wood and 4 stone, from Age I, and no coal. Dragging across a patch builds a mine on every seam in it.
  The mine **keeps its seam under it** (the Coal Mine is the one building that does not clear the deposit), and
  demolishing it leaves the rest of the seam. It reuses the ordinary mine look; there is no separate model yet.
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
- No new meshes or effects. The Coal Mine uses the mine's 3D builder (`buildMine`). The only drawing change is the coal
  colour on the 2D Ore and wood map layer (`drawOverlayTint`, `src/render/sprites.ts`) and the minimap (`getMinimapColor`,
  `src/render/minimap.ts`). The 3D renderer (`src/render3d/`) holds no deposit code.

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
- Ore and wood map layer (the layer was called Ore/Wood then; the real `button[data-overlay="resources"]`): the 3D view paints the seam tile charcoal beside the
  green timber, grey stone and yellow gold ore; the minimap shows coal pixels in that mode (a lone seam tile can drop
  out of the downsampled minimap).
- Not played: a real GPU, a long run, a saved-and-reloaded game in the browser, and the showcase city (only 2 seams).

## Known limits
- Balance is thin: a whole seam is worth 36 to 96 gold in total at 0.4 gold a ton, a few ticks of a starting city's
  income. Raise `COAL_PRICE_GOLD` or the seam size if coal should matter; `coalSales.test.ts` pins the price at no more than
  0.5 and a steady mine at under 1 gold a tick, so those tests move with it.
- The overlay legend (`OVERLAY_DEFS`, the "Resources" entry) is a gradient, so it reads "Gold/Stone (coal = dark)" rather than
  showing a separate coal swatch.
- The spec and plan still say "Resources overlay" in places; the real button said "Ore/Wood" at the time and the layer is now called "Ore and wood map layer". The plan still carries the old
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
  They show on the **Ore and wood map layer** (key 3; it was called Ore/Wood before) and the minimap as dark blue-black, apart from coal's charcoal; the legend
  now reads "Gold/Stone (coal, oil = dark)".
- **The Oil Derrick.** Decree "Oil Derrick" (`civ_oil_derrick`), Direct Plop group beside the Coal Mine, Age II, 16 wood,
  8 stone and 20 gold. It needs an oil field under it and refuses anywhere else with "An Oil Derrick needs an oil field:
  open the Ore and wood map layer to find one." Like the Coal Mine it keeps the field under it. A Mill / Mine drag onto a field is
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
  ("An Oil Derrick needs an oil field: open the Ore and wood map layer to find one.").
- In Age II a derrick on the field pumped 2.25, 3.94, 5.2, 6.86, 7.4, 7.8 tons into the stock over 6 ticks while the field fell
  279 to 258 (3.0 a tick) and the chip read "+0.5/t" with "3.0 tons pumped, 2.5 sold for +0.7 gold". With a finished
  refinery the tooltip adds "Your Refinery is working" and the same tick sold 2.9 tons for +1.7 gold (0.6 a ton). 40 tons
  held sold exactly a quarter (10 tons).
- Hover inspector: a bare field reads "Oil field (279)", the derrick shows the field line under its own. On the Ore and wood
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

## Open items (later phases, none started)
- Phase 3, fishing and hunting, needs its own short design before any code. No shortage may cause a brownout or an
  upkeep the player has to babysit.
- A coal-specific 3D model for the Coal Mine (colliery).
- Coal and oil are not in the supply-chain or business-ecosystem commodity layers, and no structure has a coal or oil cost.
