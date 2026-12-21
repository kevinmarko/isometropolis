# Resource deposits, Phase 3: fish shoals and the Hunting Lodge (design)

Status: draft for approval. Date: 2026-12-21. Size: a project (one new deposit kind, one new building, one new unit role).
This is the Phase 3 addendum to `2026-12-20-resource-deposits-design.md`. It replaces the six-line Phase 3 outline there.
Phases 1 (coal) and 2 (oil) are built and merged (PRs 172 and 184).

## Intent and why

Today the sea and the forest give nothing you can find, build next to or run out of.

- **Fishing is a stand-in.** The Harbor Dock says it launches ships "for fish", but no fish exist. Each dock's boat sails to a
  random patch of water and back, and pays a flat lump of food, gold and knowledge. Nothing is ever depleted.
- **Hunting is scenery.** About 79 deer (`round(26 * 256 / 84)`) are placed once at map creation (`mapGen.ts` ~1115),
  wander (`units.ts` ~2727), give nothing and never come back.

The player asked for a richer resource economy: resources you find on the map, build next to and watch pay, with no chores.
For coal and oil the player chose "sell automatically, never refuel" and "a shortage must never hurt". This phase applies
the same taste to living resources: fish shoals you find on the water and fish with the docks you already have, and a
Hunting Lodge that works the deer. Earlier phases added a deposit and a building that works it. This phase does the same for
fish and game.

## Decisions the user made

- **Option C (this session):** fish use the **existing Harbor Dock and its boats** with new fish shoals on the water. Game gets
  a **new Hunting Lodge**. No separate Fishing Wharf. (Rejected: A, no new buildings; B, a Fishing Wharf and a Hunting Lodge
  each with their own deposit.)
- From Phases 1 and 2, still binding: no refuelling chores, no shortage may cause a brownout or an upkeep the player must
  babysit, no new floating or ambient effects, rivals' economies must not move, old saves play exactly as before, no music.
- The spec's earlier line stands: fish and game **feed Food**. There is no new stockpile and no new top-bar chip.

## Goals

1. Fish shoals: a new deposit kind on shallow water, found on the map, visible on the resource layer, with a stock that falls
   when boats fish it and refills when it is left alone.
2. A Harbor Dock near a shoal is worth more than one far from any: its boat sails to the shoal, fishes it, and brings home
   food **on top of** today's flat trip pay.
3. A Hunting Lodge: a new Age I building that sends one hunter to take deer near it and keeps a small herd alive around it.
4. Fish and game income is **visible**: the Food chip's tooltip names it, and the tile inspector shows the shoal's stock and
   the lodge's herd.
5. Old saves, and cities with no shoal near any dock, behave exactly as today.

## Non-goals

- No fish or game stockpile, no top-bar chip, no selling. Food only.
- No fishing or hunting by rival civs. They keep the flat boat pay and never build a Lodge.
- No collapse event, no crisis toggle (the six toggles in `crisisSettings.ts` stay six), no seasons effect, no fish trade or
  freight, no supply-chain commodity, no fish or game cost on any structure.
- No new ambient effect: no jumping fish, no bird flocks, no boat wakes added just for this.
- No retroactive shoals in old saves (same rule as coal and oil).
- Whales, sharks, hunting by villagers, and a second hunting building: not now.

## Anti-goals (a failure even if it technically works)

- A city with docks and no shoals in reach earns less food than before this phase.
- Overfishing or overhunting ever lowers something the player already had (no negative penalty; the bonus just shrinks).
- A rival civ's economy changes.
- The screen gets busier, or the unit count rises enough to starve villager or civ spawns.
- The Food chip claims fish or game income that did not happen.

## Constraints (verified in the code)

- **Boats.** `units.ts` ~4318: a `boat` picks a random water tile 3.2 to 14 tiles away (`findNearestTile`), sails there, then
  returns to its home water and, on `canAwardTripPayout`, adds `6 + 2*eraWeight` food, `7 + 3*eraWeight` gold and 1.5 knowledge
  to its civ. `eraWeight` is 1 / 3 / 4 for Age I / II / III (`constants.ts` ~123), so the flat food is 8 / 12 / 14 a trip.
  Boats are spawned by the civ spawner (`civAi.ts` ~8758: one per dock, 70% chance per spawn roll, 14 food each) for every civ.
  Docks also add a flat `2.2` gold each to the modelled income (`civAi.ts` ~4450) and nothing to the modelled food.
- **The Food chip rate is modelled, not measured.** `computeEconomyBreakdown` (`civAi.ts` ~4814) builds `foodPerTick`
  from buildings, and `hud.ts` ~1632 shows it. Boat payouts are lump sums outside it. Fish and game income must be added to the
  breakdown (or to the tooltip) or the chip will not show it.
- **Saves.** `ResourceNode` is a 4-bit slot in the packed tile (`engine.ts` ~576, `PACKED_RESOURCES`): 7 of 16 used, so `'fish'`
  is slot 7, appended, never reordered. A tile's `resourceAmount` is saved as an extra only when non-zero (`engine.ts` ~12654),
  so a shoal is a few hundred tiles at most, not tens of thousands. New structure `hunting_lodge` is appended to
  `PACKED_STRUCTURES`. Units are saved wholesale, so a new `UnitRole` needs no save change. **No `ERA_SCHEMA_REVISION` bump and
  no new civ field are needed** (see "What is deliberately not saved").
- **Pinned map output.** `mapPresets.test.ts` pins terrain, `resourceNode` and `resourceAmount` for the original presets and
  seeds. Shoals are placed by a **hash-only pass** (`hash2D(x, y, seed + K)`, no `rng()` calls), after `placeOilFields`
  (`mapGen.ts` ~449). Terrain and existing deposits stay byte-identical. The `resourceNode` fingerprint changes by the shoals
  only; re-pin it deliberately and say so in the PR. Presets built from a layout (`getPresetLayout` / `finalizePresetMap`) get the
  pass after finalisation, as coal and oil did, so water conversion cannot wipe it.
- **Water-to-land changes.** About 40 places set `resourceNode = 'none'` (terraform, roads, bulldoze, conversion). Any change that
  turns a `'fish'` water tile into land must clear the node, and a tile that is no longer shallow `water` must never keep one.
  Audit them as the coal and oil phases did.
- **Unit counts.** The 240 `civUnitCap` counts only civ-owned, non-vehicle units (`civAi.ts` ~5883). Ambient `wildlife` has no
  civ, but the ambient cap of 260 on `ctx.units.length` counts everything, and `incidents.ts` ~381 retires wildlife to make room
  for responders. Herd regrowth must stay well inside that.
- **Not combat, not a vehicle.** A hunter is a citizen-like worker: not in `isCombatUnitRole`, not in `isVehicleUnitRole`, not
  in `isMunicipalVehicleRole`. Use the non-vehicle parts of the `add-unit-role` skill.
- **Rendering.** Vertex-colour, merged batches; the Lodge uses `detail()` / `farOnly()` LOD like `oilBuildings.ts`. Shoals draw
  only on the resource layer, never as an always-on effect.
- **Tests.** New sim logic gets tests. A file over about 8 s goes in `HEAVY_TESTS`. New structure types bump the counts in
  `render3d_e2e_matrix.test.ts` and `graphicsMeshAndCache.test.ts`; bump, never loosen. `noUnusedLocals` is an error.

## Approaches considered

- **A. Make what exists real, no new buildings.** Boats seek shoals, deer respawn, villagers hunt. Cheapest, but hunting would
  have no visible home, and villagers hunting needs a hack in the berry-gathering path. Rejected.
- **B. Deposit and building pairs for both** (Fishing Wharf plus Hunting Lodge, each with its own deposit). Most "cool", but the
  Wharf duplicates the Harbor Dock. Rejected.
- **C. Dock for fish, new Lodge for hunting (chosen).** The shoal is the new deposit; the building that works it already exists
  and already promises fish. Hunting has no building, so it gets one.

## Design: fish shoals

### The deposit
- `ResourceNode` gains `'fish'` (packed slot 7). A shoal is a tile of **shallow `water`** terrain, elevation 0, with no structure,
  carrying `resourceAmount` = its current stock. Deep water carries none (boats still cross it).
- Placement is a separate hash-only pass `placeFishShoals(tiles, seed, resourceShift, spawns)` after `placeOilFields`. Shoals are
  **patches of about 5 to 15 tiles, not speckle** (a coarse-cell hash picks patch centres, a fine hash shapes the edge).
  About one shallow tile in 25 ends up in a shoal. Density scales with Resource Richness (`resourceShift`) like coal and oil.
- **Capital guarantee.** Each capital that has shallow water within **20 tiles** gets a shoal reachable from that shore (within
  16 tiles of some shore tile a dock could stand on). A capital with no sea gets nothing; that is fine.
- A shoal **never clears itself**. At stock 0 the node stays ("recovering") so it can refill. Coal and oil clear at zero because
  they are finite; fish are renewable.

### The fishing trip (player's boats only)
- Gate, copying `civPumpsOil`: `civFishesShoals = civ.id === ctx.chosenCivId`. Rival boats and captured docks' boats keep
  today's behaviour exactly, so rival economies do not move.
- In the `boat` branch, when choosing where to sail, the player's boat first looks for the best shoal tile **3.2 to 16 tiles**
  from its dock water: stock at least the minimum catch, preferring higher stock then nearer. If none, it picks a random water tile
  as today. **A dock with no shoal in reach behaves identically to today.**
- On arrival at a shoal tile the boat pauses about 1.5 s (using the existing bobbing animation), takes
  `catch = min(stock, FISH_CATCH)` from the tile, and sails home as today.
- On return, the flat payout is paid as today **plus** `catch` food. The bonus is on top, never instead (so overfishing can only
  shrink the bonus, never push a dock below today). A boat lost at sea loses its catch.
- A shoal tile with a structure on it (a bridge, a canal piece) is not fished. Whether it keeps its node under the structure or
  is cleared is the builder's call, but it must survive a save and reload consistently.

### Regrowth
Every shoal tile below `FISH_TILE_FULL` regains stock over time, whether or not it was fished. No per-tick scan of all 65k tiles:
use a registry of shoal tiles (rebuilt from one scan on load and on map creation) stepped on a slice of ticks, or a sliced scan of
rows. Either way the cost is a small constant per tick and nothing about it is saved except the tiles' own `resourceAmount`.

### Proposed numbers (the builder tunes inside the behaviours below)
| Name | Value | Meaning |
|---|---|---|
| `FISH_TILE_FULL` | 60 | full stock of one shoal tile (a 10-tile patch holds 600 food) |
| `FISH_CATCH` | `5 + 2 * eraWeight` | 7 / 11 / 13 a trip at Age I / II / III, capped by the tile's stock |
| `FISH_MIN_CATCH` | 3 | a tile below this is skipped |
| `FISH_REGROW_TICKS` | 6 | one stock back per shoal tile every 6 ticks |
| `FISH_REACH` | 16 | boat reach from its dock water |

Required behaviour, which beats any number: **one boat on a fresh 10-tile patch never exhausts it. Four boats on one small patch
pull it down to a fraction and their bonus shrinks, and a rested shoal is full again in about 8 minutes at 1x.** Never negative,
never below today's flat pay.

## Design: the Hunting Lodge and the herd

### The building
- `StructureType` gains `hunting_lodge`, appended. **1×1, Age I** (`minEra: 1`), **14 wood, 4 stone, 0 gold**, 120 hp, territory
  radius 3. Plain summary text: "Sends a hunter after deer nearby and keeps a small herd around it. Best beside woods and
  meadow." Placeable wherever a farm could stand, **not on a coal seam or oil field** (`isReservedDeposit` guards it like every
  other building) and not restricted to a deposit.
- The AI never builds one (add it to nothing in the AI pick lists, and the AI backstop). A captured lodge works for nobody.

### The herd (what keeps hunting going)
- **Habitat score:** count the tiles within `HABITAT_RADIUS = 10` of the lodge that are grass, forest or fertile land at
  elevation 1 with no structure and no road. **Herd cap = clamp(floor(habitat / 40), 0, 5).** A lodge in woods holds 5; a lodge
  in a built-up block holds 0 or 1. This is what makes placement a decision.
- Every `HERD_REGROW_TICKS` (30) ticks a lodge under its cap adds one `wildlife` deer on a habitat tile in range, at least 5 tiles from
  the lodge, if the world's total wildlife is below `WILDLIFE_CEILING` (120; ambient wildlife is about 79). Deer already in range
  count toward the cap, so a lodge never piles on deer.
- Deer are the existing `wildlife` units, drawn as today. Nothing new is drawn for the herd.

### The hunter
- A new `UnitRole`: `hunter`. **One per finished lodge**, spawned by the civ spawner like a boat, so it costs the same 14 food and
  obeys the per-civ cap and `housingCap`. Player only (the rival spawner never has a lodge to count). Its 3D look is the existing
  `hunter` model already used for the Age I archer (`pedestrians.ts` ~88); the builder checks it reads as a hunter, not a soldier.
- Loop: idle at the lodge; every few seconds look for the nearest deer within `HUNT_RANGE = 12` of the lodge; walk to it on land;
  pause about 1.5 s; the deer is removed (killed, no corpse); carry the meat back; on arrival at the lodge add `HUNT_FOOD =
  8 + 3 * eraWeight` food (11 / 17 / 20); rest and repeat. No deer in range: idle. Use `canAwardTripPayout`'s rule so a hunter cannot
  pay out twice at the same spot.
- A hunter killed by a raid is respawned by the spawner. No penalty beyond that.

### Rate target
One lodge in good country (cap 5) should earn about **half of what a level-1 farm yields** (the builder measures the farm in
`computeRawYields` and tunes `HERD_REGROW_TICKS` and `HUNT_FOOD` to land near it). A lodge in a built-up block earns almost nothing and
says so. This keeps the Lodge a supplement, never a replacement for farms.

## UI (plain language, no internals)
- **Food chip tooltip** gains two lines when they apply: "Fishing +x.x/t (N boats on shoals)" and "Hunting +x.x/t (N lodges)".
  The numbers are what actually landed over a short rolling window (a smoothed rate kept as transient state, rebuilt in a few
  ticks after a load), so the chip never overstates. Whether the net `+x/t` figure folds them in is the builder's call; the tooltip
  must show them either way.
- **Tile inspector:** a bare shoal reads "Fish shoal (42 of 60)", and "Fish shoal (recovering)" at 0; a dock reads "Boat fishing a
  shoal 9 tiles out" or, with none in reach, "No fish shoal in reach: open the Resources map layer to find one"; a lodge reads
  "Herd: 3 deer in range (up to 4). Good wild country." or "Little wild country around this lodge: build it near woods or meadow."
- **Resource layer:** shoals draw on the layer on the water, pale teal, with a dimmer shade for a depleted tile (2D sprites,
  minimap, and the 3D layer that already shows ore and oil). **Rename the layer from "Ore and wood" to "Resources"**: it no longer
  holds only ore and wood. This touches the strings and tests named in `coalHud`, `oilHud`, `oilDerrick`, `mineSites.ts`,
  `coalDisplay.ts`, `oilDisplay.ts`, `overlayGroups.ts` and `constants.ts`; update them together.
- Toolbar: the Hunting Lodge appears with the other food buildings, from Age I, with the usual decree-style hint.

## 3D
- **Hunting Lodge:** a log cabin with a steep roof, antlers over the door, a drying rack with a hide and a woodpile. Static,
  vertex-coloured, era shifts the colour (log, timber, stone base), glow steady, `detail()` for the rack and woodpile and
  `farOnly()` for a plain stand-in. Same discipline as `oilBuildings.ts`.
- **Shoals:** drawn on the resource layer only. No always-on fish, ripples or birds.
- Harbor Dock and boats unchanged visually.

## Saves and legacy (what is deliberately not saved)
- Saved: the shoal tiles' own `resourceNode` and `resourceAmount`, the lodge structure, and hunter and deer units. That is all.
- **Not saved:** the fishing and hunting rolling rates (transient), the shoal registry (rebuilt by one scan), the herd regrowth
  timer (a function of `totalTicks` and the lodge's coordinates, so it needs no state).
- Old saves have no shoals, so their docks are unchanged. A lodge on an old save works (deer exist in every save), so no gate on
  the lodge. No `schemaRevision` bump.
- Any restore sanitiser: a `fish` tile whose `resourceAmount` is not a finite number in `0..FISH_TILE_FULL` loads as full; a `fish`
  node on a tile that is not shallow water loads as `none`.

## Tests
- **Generation:** shoals only on shallow water; none on land; every preset with a coastal capital gives it a reachable shoal; the
  pass uses no `rng()` (terrain and existing deposits unchanged: the preset pin's terrain and old-deposit parts stay identical);
  the Resource Richness setting changes the shoal count the right way.
- **Fishing:** a player boat with a shoal in reach brings home flat pay plus catch and the tile's stock falls by the catch; a dock
  with none in reach pays exactly today's flat pay (a golden comparison); a rival boat never touches a shoal; stock never goes below
  0 or the bonus below 0; four boats pull a small patch down and the bonus shrinks; a shoal refills when left alone; a node is
  never cleared at 0.
- **Hunting:** a lodge in woods reaches its herd cap and never exceeds it; a lodge in a built-up block caps at 0 or 1; a hunter takes
  a deer and pays `HUNT_FOOD` once; the wildlife ceiling stops regrowth; the AI never builds a lodge; a captured lodge pays nobody.
- **Save:** round-trip of a fished shoal at partial stock, a lodge with a hunter mid-trip, and a legacy load with no shoals.
- **UI:** tooltip lines, inspector lines, the layer rename, plain messages.
- **Clearing sites:** water-to-land conversions clear a shoal.
- **3D:** Lodge geometry bounds and LOD near and far, determinism, and the structure-count bumps.
- **Perf:** the regrowth step stays inside the perf budget test.

## Known risks
- Placement of shoals on small or all-land maps: a map with little shallow water has few shoals. The capital guarantee covers
  coastal capitals only.
- The wildlife ceiling and the 260 ambient cap interact with many lodges; the builder checks the worst case (several lodges, many
  boats, a busy city) so civ spawns are not starved.
- Hunter pathing across a river or bay: a hunter that cannot reach a deer must give up cleanly, as villagers do.

## Left to the builder
Exact numbers inside the required behaviours, colours, message wording beyond the examples, whether the net food rate folds in
the new lines, the lodge's exact 3D look, test file names, whether the Map Studio's stats pills count shoals, and how a shoal
tile under a structure is treated.

## Calls I made (the user can correct any of these)
1. **The fish bonus is on top of the flat boat pay, never instead of it,** so no existing city can earn less. The cost: fishing
   is a bonus, not the whole income of a dock.
2. **Rivals keep the flat boat pay and never fish, hunt or build a Lodge.** The cost: only the player's fishing is "real".
3. **The Lodge is 1×1, Age I, 14 wood and 4 stone.** A cheap, early building.
4. **A lodge keeps its own herd alive** (up to 5 deer, by how much wild country is around it) instead of relying on the 79
   ambient deer, which are too sparse to hunt. The cost: a lodge makes deer appear, which is slightly game-y, but it makes where
   you put it a decision.
5. **Shoals are renewable and never clear at zero,** unlike coal and oil.
6. **Fish and game feed Food directly.** No chip, no stockpile, no selling.
7. **Rename the resource layer to "Resources".**
8. **A new `hunter` role** rather than villagers detouring, because it reuses the existing hunter model and keeps the
   villager food path untouched.
