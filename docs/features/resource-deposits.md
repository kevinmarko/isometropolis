# Resource deposits, phase 1: coal (seams, the Coal Mine, selling coal)

Why: the player wanted resources to be something found on the map, dug out, stockpiled and managed, not only numbers that
rise. Phase 1 is coal. The player then ruled that power plants are not fuelled (no refuelling chores), so coal sells for
gold instead. Design: `docs/superpowers/specs/2026-12-20-resource-deposits-design.md`. Plan:
`docs/superpowers/plans/2026-12-20-resource-deposits-phase1-coal.md`.

## What the player sees
- **Coal seams on the map.** New maps have coal seams on hills, mountains and scorched rock. Every capital has one
  nearby, and on a map with no hill or rock near the capital the seam may sit on plain ground (grass, fertile land or
  sand, outside the starting town). Find them with the **Ore/Wood overlay** (the button is labelled "Ore/Wood", key 3);
  coal shows dark charcoal, next to stone grey, gold yellow and the green of timber and berries. The same colours are on
  the minimap.
- **The Coal Mine.** A new decree, "Coal Mine" (`civ_coal_mine`), in the Direct Plop group beside Mill / Mine. It needs a
  coal seam under it and refuses anywhere else with "A Coal Mine needs a coal seam: open the Ore/Wood overlay to find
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
  colour on the 2D Ore/Wood overlay (`drawOverlayTint`, `src/render/sprites.ts`) and the minimap (`getMinimapColor`,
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
- Ore/Wood overlay (the real `button[data-overlay="resources"]`): the 3D view paints the seam tile charcoal beside the
  green timber, grey stone and yellow gold ore; the minimap shows coal pixels in Ore/Wood mode (a lone seam tile can drop
  out of the downsampled minimap).
- Not played: a real GPU, a long run, a saved-and-reloaded game in the browser, and the showcase city (only 2 seams).

## Known limits
- Balance is thin: a whole seam is worth 36 to 96 gold in total at 0.4 gold a ton, a few ticks of a starting city's
  income. Raise `COAL_PRICE_GOLD` or the seam size if coal should matter; `coalSales.test.ts` pins the price at no more than
  0.5 and a steady mine at under 1 gold a tick, so those tests move with it.
- The overlay legend (`OVERLAY_DEFS`, the "Resources" entry) is a gradient, so it reads "Gold/Stone (coal = dark)" rather than
  showing a separate coal swatch.
- The spec and plan still say "Resources overlay" in places; the real button says "Ore/Wood". The plan still carries the old
  "pays less than a gold-ore mine" price wording (the spec and the `COAL_PRICE_GOLD` comment were corrected).
- The Stone & Ore Mine summary now says it quarries "stone and ore" (it used to claim it smelted gold, which the economy never did).
- Stone and gold ore are guaranteed near every capital like coal: `guaranteeStoneNear` (mapGen.ts) runs last and, only for a
  capital with none within `COAL_CAPITAL_REACH` on its landmass, puts one on the nearest bare hill or rock (else bare grass,
  fertile or sand) outside the starting town. Before it, seed 7 on `archipelago_realms` left a capital with none within 56 tiles.
- An AI civ that captures a Coal Mine in war digs and sells coal like the player (under 1 gold a tick); AI civs never build one.

## Open items (later phases, none started)
- Phase 2, oil with a refinery and derrick, and Phase 3, fishing and hunting, each need their own short design before any
  code. Oil must not bring back fuel chores: no shortage may cause a brownout or an upkeep the player has to babysit.
- A coal-specific 3D model for the Coal Mine (colliery) is deferred to Phase 2.
- Coal is not in the supply-chain or business-ecosystem commodity layers, and no structure has a coal cost.
