# Running costs, and how buildings and events link to gold

## What the player sees

- Every finished building, road and service costs gold each tick. The gold rate in the top bar is already net of it; hover it for the amount.
- City Hall > City Budget lists income (taxes, everything else) and each cost.
- Costs start at nothing and reach their full amount over the first year. An older save goes through the same phase-in.
- A city can lose money. At 0 gold the reserve fund pays; after that people lose patience ("City bills" in the wants list, up to 15 mood points) until the bills are paid again. Nothing is demolished or closed.
- Infinite Mana: no running costs.

## Rules (`src/sim/runningCosts.ts`)

| What | Gold per tick |
|---|---|
| Most buildings | 0.25 x sqrt(gold price + 25 % of wood and stone) |
| Homes / farms | 35 % / 50 % of that |
| Bigger than the usual footprint, or upgraded | more, by the same weights yields use |
| Road, rail, canal, quay, seawall, boardwalk, bridge | 0.1 a tile |
| Schools, police, fire, health, parks, transit lines | `SERVICE_FUNDING_DEFS.upkeepPerUnit` x slider |
| Town hall, walls, gates | 0 |
| Gas and nuclear plants, incinerators, airports, cruise terminals, tour bus depots | billed by their own systems, 0 here |

Why a square root: a landmark should cost more to run than a shop, but not in step with its price, or nobody could keep one.
Why the footprint is a ratio: a stadium's price already covers its whole lot. Multiplying by area again made an eco arcology cost 90 gold a tick.

**Player only.** Rivals are balanced around their own gold sinks (plan phase 3).

## Measured (solo auto-build, living_pantheon)

Seed 99, before and after, same population at every row:

| Tick | Population | Gold held before | Gold held now | Costs as share of income |
|---|---|---|---|---|
| 48 | 515 | 4,534 | 4,276 | 33 % |
| 96 | 940 | 11,392 | 9,281 | 50 % |
| 192 | 1,873 | 32,025 | 22,311 | 42 % |
| 288 | 3,074 | 63,638 | 42,795 | 40 % |

Seeds 7 and 2026 land at 40 to 49 % from tick 96 on. The lowest gold a new city reached was 61, the same as at the start.

**Gold still piles up in a careful auto-built city**, about a third slower. Its size is limited by food, wood and stone, not gold, so costs alone do not make gold scarce (plan phases 4, 6 and 7).

A city that overspends does feel it: with 4 % tax, services at 150 % and 65 extra service buildings, 200 gold was gone within 12 ticks and strain reached 60 of 100 by tick 60. Taxes at 12 % and services at 50 % cleared the strain within 30 ticks.

## Links between the city and gold

Measured by placing each of the 189 building types alone in a 1,155-person city and in the showcase metropolis.

- **Pay directly:** shops, offices, factories, homes, venues, museums, stations.
- **Pay as part of a complex, not alone:** airport pieces (tourist arrivals), seaport pieces (exports), nature reserve pieces (arrivals and mood), yacht clubs and berths (mood). One piece placed on its own only adds jobs.
- **Pay through people:** parks, hospitals, police, water and sewage work through health, safety, land value and mood, and mood moves how many people want to move in.
- **Fire:** a home, shop or factory on fire earns nothing until it is out, and still costs money.
- **Events:** a crowd pays at the gate and spends in shops, bars and hotels within 10 tiles (`eventShopSpending`): up to 1 gold per 20 visitors, more with more shops and better service. Hosted spectacles never earn back their full fee, so they are not a gold loop.
- **Night venues** earn by kind (`NIGHTLIFE_VENUE_DEFS.nightlifeGold` x 0.9).

## Adding a building

Give it normal build costs and a zone category and it pays its way. Add it to `NO_RUNNING_COST` only if another system already bills it, and to `PER_TILE_COST` if players build it by the stretch.

Tests: `runningCosts.test.ts`, `economyLinks.test.ts`, `cityEvents.test.ts`, `budget.test.ts`.
