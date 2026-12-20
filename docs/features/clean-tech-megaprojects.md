# Clean-tech megaprojects and late-game verticality

Plan: `docs/plans/2026-12-19-clean-tech-megaprojects.md`. Seven new building types, a two-click skybridge tool, a grid
battery, an adaptive-reuse system for old warehouses, and two themed challenge scenarios.

## What the player gets

- **Offshore Wind Farm** (2x2, built on open water). Spinning rotors; steadier than land turbines and stronger in
  Winter storms. It needs a substation within 8 tiles of the shore.
- **Heliostat Solar Tower** (4x4, dry flat land). A glowing mirror field around a tower. Huge output in sunny climates,
  weaker in cloudy ones, and molten salt keeps most of it running overnight.
- **Grid Battery Park** (3x2, land). Banks spare power and covers shortfalls at night and in winter. All the city's
  yards share one pool.
- **Skybridge** (tool, two clicks). A glass walkway between two high-rise towers 2 to 6 tiles apart across a street.
  Costs gold per tile of span, raises land value on both towers and makes the pair count as one walk for the
  pedestrian network.
- **Eco-Arcology** (4x4, Age III, city of 2,500+). One huge tower of homes, jobs, hydroponic food, solar glass and a
  transit podium. Cleans the air around it. At most one per 24 tiles.
- **Adaptive reuse**. Old warehouses in a modernising neighbourhood turn into **Loft Apartments**, a **Warehouse
  Gallery** (beside Historic tiles) or a **Craft Market** (beside water or a canal). It happens on its own, or the
  player converts a warehouse with the Adapt tool for a small fee. The lot keeps its Historic flag.
- **Two challenge scenarios** (the Scenarios list in the World dialog):
  - **Zero-Car Canal Venice** (`canal_venice_zero_car`): keep an old canal town's Historic quarter, dig the canals out
    to 60+ tiles, move 90%+ of trips to transit, foot and bike, reach Pop 600 with Smog 15 or less. Bonus: convert 4
    warehouses.
  - **100% Renewable Delta Megaport** (`delta_renewable_megaport`): replace the coal plant with clean power, keep 95%+
    of buildings powered, build 2+ battery yards, grow the seaport to 80 goods a tick and reach Pop 1,500, and hold all
    of it for 2 years. Bonus: 2 offshore wind farms and a heliostat tower.
- **Inspector and power panel text** (plain language, `src/ui/hud.ts` and `src/ui/modals.ts`):
  - Battery park: "Stored 420 / 1,200 MWh" with "charging" or "discharging", plus what one yard holds.
  - Offshore wind and heliostat tower: "96 MW now of 100 MW rated", with the season, climate and time of day that
    raised or cut it.
  - Eco-arcology: "Homes 1,200 people · 300 jobs · 40 food · 40 MW of power", or why it is idle.
  - Skybridge: "Glass walkway to High-Tech Office at (24, 20), 3 tiles across" on both ends.
  - Converted lots: "Converted from Warehouse".
  - City power panel (Peak-Load Grid section): a battery bar, shown only when a finished battery park exists.

## Rates and limits (balance table)

Costs and sizes are in `STRUCTURE_DEFS` / `getFixedMultiTileDims` (`src/sim/constants.ts`).

| Type | Size | Age | Wood / Stone / Gold | Max HP | Output or effect |
|---|---|---|---|---|---|
| `offshore_wind` | 2x2 water | III | 10 / 30 / 120 | 160 | 100 MW rated; Winter x1.15, Summer x0.9; gust swing halved |
| `heliostat_tower` | 4x4 | III | 20 / 80 / 260 | 220 | 1,400 MW in full sun x climate (arid 1.25, temperate 0.8, nordic 0.55); Winter x0.7; 55% overnight |
| `battery_park` | 3x2 | III | 8 / 40 / 150 | 140 | 600 MWh and 300 MW each; 85% round trip |
| `eco_arcology` | 4x4 | III | 60 / 120 / 900 | 400 | 1,200 homes, 300 jobs, 40 food, 40 MW; needs Pop 2,500; one per 24 tiles |
| `loft_apartments` | keeps lot | II | fee 40 gold | 120 | housing |
| `gallery_loft` | keeps lot | II | fee 60 gold | 120 | culture and tourism |
| `craft_market` | keeps lot | II | fee 50 gold | 120 | shop jobs and tourism |
| Skybridge | span 2 to 6 | III towers | 60 gold per tile | n/a | +4 land value on both towers; 3 bridges per tower; dropped after 48 ticks closed |

The numbers live in code, not here: `OFFSHORE_*`, `HELIO_*` and `powerSourceCapacityMw` in
`src/sim/utilities/power.ts`; `BATTERY_*` in `src/sim/cleanTech/storage.ts`; `ECO_ARCOLOGY_*` in
`ecoArcology.ts`; `SKYBRIDGE_*` in `skybridge.ts`; `REUSE_*` in `adaptiveReuse.ts`. If a number here and in code
disagree, the code is right.

### Scenario numbers

Both scenarios are in `SCENARIO_DEFS` (`src/sim/scenarios.ts`); the starting towns are built by `scenarioSeeds.ts`.
Time limits are pace-clock years (12 ticks each, about 16 s of play at 1x), like every scenario.

| | Zero-Car Canal Venice | 100% Renewable Delta Megaport |
|---|---|---|
| Map | `atoll_lagoon`, seed 4417 | `river_delta`, seed 5521 |
| Time limit / gold | 15 pace years / +380 | 18 pace years / +450 |
| Start | Age II, ~12 warehouses, ~24 Historic lots, 30 canal tiles, 240 residents, +400 stone, +160 wood | Age III, a coal plant, a seaport quay with a spur road, a 678-person river town, +400 stone, +160 wood |
| Required | transit + walk/bike share >= 90% (only counted once 30+ commuters), canal tiles >= 60, Historic tiles kept >= 20, Pop >= 600, average smog <= 15 | no fossil or nuclear plants (0), buildings powered >= 95%, port throughput >= 80 goods/tick, Pop >= 1,500, 2+ battery yards; all held 2 pace years |
| Bonus (lifts the medal) | 4 converted warehouses | 2 offshore wind farms, 1 heliostat tower |

How the numbers were chosen:

- **Venice start is already green.** A walkable old town starts at ~97% transit/walk/bike, so the share goal only
  bites as the town grows and cars appear (an idle, Auto-Build run falls to ~68% by the third year). Canals start at
  30 of 60 and Historic at 24 of 20, so the player must dig and must not bulldoze the old quarter. Smog 15 is a real
  goal: an idle city drifts to ~40 because Auto-Build raises coal plants.
- **Pop goals are easy on purpose.** Pop >= 600 (Venice) and >= 1,500 (Delta) are reached by Auto-Build alone in about
  3 to 8 pace years. The goals that need the player are the grid, the port and the canals.
- **Port throughput 80** is "goods per tick the operating seaports can move" (`ScenarioMetrics.portTeu`; the game has
  no TEU concept, so the field is named for the goal but measures rated capacity from `collectSeaportComplexes`,
  stacked like the real port stats: 1, 0.7, 0.45, 0.3, then 0.2 for each extra complex). The starter quay gives 26. A
  Container Terminal with 2 quays, 2 gantry cranes and a container yard gives 82; a full Megaport gives 104.
  Pieces must be powered and linked within 2 tiles, so a dark port counts for nothing.
- **Fossil means coal, gas, nuclear and plasma.** The goal is a renewable grid. `renewablePct` (wind, solar, offshore
  wind, heliostat, flood dam, eco-arcology versus the rest, incinerators ignored) is a metric for the HUD and tests; the
  hard rules are "zero fossil plants" and "95% powered", so the player cannot win by tearing the plant down and leaving
  the town dark.
- **Winnable in principle.** The test file builds both wins by hand (see Tests). The Delta win needs the coal plant gone
  while demand (about 230 MW at the start) stays covered: wind turbines, solar farms, offshore wind or a heliostat tower,
  with batteries for the night.

## Determinism and saves

- New tile fields, both optional and saved only when set: `Tile.skybridgeTo` (key `sb`, `[x, y]` of the far tower) and
  `Tile.adaptedFrom` (key `ar`, the structure the lot was before it was converted). Old saves have neither and load
  fine; a skybridge pointing at a missing tower is dropped on load.
- New civ fields: `Civilization.gridStorageMwh` (stored energy, sanitised on load so it is never negative or not a
  number), plus `gridStorageTick` and `gridStorageBaseMwh`, which make the battery step idempotent within a macro tick
  (a loaded save does not charge twice). They ride along with the civ record. Old saves load as 0 stored.
- Scenario state saves as before. The two new scenarios keep their setup in `ActiveScenarioState.baseline`
  (`oldTownX/Y/Half`, `historic`, `warehouses`, `canals` for Venice; `fossilPlantsAtStart`, `portAtStart`, `townX/Y`
  for Delta). No schema bump.
- No `Math.random` and no year or month reads: battery and storage use `ctx.totalTicks`; scenario time limits use the
  pace clock; seeding uses a tile hash (`calendarClockGuard.test.ts` and the determinism tests cover it).
- The scenario setups are deterministic for their seed: the same map, the same town, the same objectives at tick 0.

## Which files own what

| Area | Files |
|---|---|
| Power, offshore wind, heliostat output, placement rules, battery storage | `src/sim/utilities/power.ts`, `src/sim/cleanTech/rules.ts`, `src/sim/cleanTech/storage.ts` |
| Plant visuals | `src/render3d/buildings/cleanTech/plants.ts`, `src/render3d/dynamic/kineticInfra.ts` |
| Skybridges | `src/sim/cleanTech/skybridge.ts`, `src/render3d/buildings/cleanTech/skybridge3d.ts`, `src/sim/pedestrianNet.ts`, the `civ_skybridge` tool in `src/main.ts` |
| Eco-arcology | `src/sim/cleanTech/ecoArcology.ts`, `src/render3d/buildings/cleanTech/ecoArcology.ts` |
| Adaptive reuse | `src/sim/cleanTech/adaptiveReuse.ts`, `src/render3d/buildings/cleanTech/reuse.ts` |
| Challenge scenarios, inspector and power panel text, this doc | `src/sim/scenarios.ts`, `src/sim/scenarioSeeds.ts`, `src/ui/hud.ts` (`cleanTechInspectorRows`), `src/ui/modals.ts` (`gridStorageBarHtml`), `src/__tests__/cleanTechScenarios.test.ts` |
| Shared ids, defs and tool hooks (Wave 0) | `src/types.ts`, `src/sim/constants.ts`, `src/sim/engine.ts`, `src/sim/citySystems.ts` |

Scenario helpers worth knowing: `placeSeedStructure` (scenarioSeeds.ts) stands a finished structure with its full
footprint and is exported so tests can build a city directly; `seedCanalTown` and `seedFossilPortSite` build the two
starting towns; `clearWildRuins` removes unowned world-gen ruins from a box so they cannot cut a seeded street.

## Tests

```bash
npx vitest run --maxWorkers=1 src/__tests__/cleanTechScenarios.test.ts src/__tests__/scenariosNew.test.ts \
  src/__tests__/expansionFeatures.test.ts src/__tests__/cleanTechContract.test.ts src/__tests__/calendarClockGuard.test.ts
npx tsc --noEmit
```

`cleanTechScenarios.test.ts` covers: both scenarios are listed with their preset, seed, time limit and gold; Venice
starts with 10 to 14 warehouses, 20+ Historic tiles and fewer than 60 canal tiles; the share goal ignores the town until
30 commuters; digging canals, converting warehouses and razing Historic tiles move the right objectives; Venice is won
by canals, people, clean air and a car-free commute; Delta starts on a coal plant and a quay with every goal unmet;
the no-fossil goal fails while coal stands and passes once it is gone; tearing down coal and leaving the town dark does
not win; gas, nuclear and plasma count as fossil; only finished battery yards, offshore farms and heliostats count; port
throughput grows with real seaport pieces and drops when they lose power; the full Delta win needs the 2-year hold and
restarts if a fossil plant is built in the meantime; scenario state and the clean-tech counts survive save and load; the
inspector lines and the battery bar read as stated above.

## Known limits

- The tests drive tiles and civ fields directly (set structures, set `powered`, set population). They do not play the
  scenarios out through the economy, so how long a real player takes to win is untuned beyond the idle-run checks above.
- The scenario text, inspector rows and battery bar were not seen in a browser by the agent that wrote them. Look at
  them in the playtest: a long inspector row ("This Yard", heliostat output) may wrap.
- `portTeu` is rated capacity, not shipped goods; a port with no freight to move still counts.
- The Venice canal outlet is dug only when open water is within 8 tiles of the town; `atoll_lagoon` seed 4417 reaches it.
  A different seed would need a different town site.
- Auto-Build is left on in both scenarios, as in every other scenario. When the grid is short it builds a coal plant
  (the player's wishlist puts coal first), so the Delta player has to build clean power first and switch Auto-Build off
  before removing the coal plant. Venice starts with no power at all, and Auto-Build answers that with coal and smog. Both
  scenario summaries say so. If playtesting finds this too fiddly, the fix is a setup line (`chosen.autoBuild = false`),
  but an idle run with Auto-Build off lost most of its people (health fell and nothing new was built), so it would need a starter farm and some power seeded first.
