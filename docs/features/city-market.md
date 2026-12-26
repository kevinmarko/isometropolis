# The city market: where gold comes from, and what it can buy

## What the player sees

- **Jobs matter.** People without work pay less tax and spend less. City Hall > City Budget > "Work, shops and trade" shows how many have a job.
- **Shops need customers.** All shops together share what people and visitors have to spend (each keeps at least a fifth of its normal takings). Ten empty markets earn little; a busy few earn up to a quarter more than usual.
- **Offices, banks and factories need clients and buyers.** Factories sell inside the city, and half as much again outside it when a road, rail or sea link exists.
- **Businesses need workers.** One that cannot fill its jobs earns less.
- **Gold buys what the city is short of.** The market tops up wood, stone and food from gold above a safety cushion. The checkbox in the same section switches buying off.
- **Food does not pile up without end.** What the stores cannot hold is sold cheaply, and part of the rest spoils. Granaries and warehouses keep more.
- **Villagers** carry a village through its first year. In a city their loads hardly count next to farms.
- The gold rate in the top bar includes all of this; hover it for the parts.
- Infinite Mana: none of these rules apply.

## Why

A test city of 3,800 people held 56,000 gold and 283,000 food and had no use for either:

- 86 % of its workers had no job, and it made no difference to anything.
- Apartments paid 2.2 gold a tick each for standing there, on top of the taxes of the people inside.
- 39 villagers brought in 700 food a tick; all farms together made 108.
- Only wood and stone limited building, and gold could not buy them.

A real economy is a loop: work pays wages, wages pay taxes and shops, and the city spends that on what it lacks. Each rule below closes one gap in the loop.

## Rules (`src/sim/cityMarket.ts`)

| Rule | Number |
|---|---|
| Tax and spending with nobody employed | 40 % of full; rises in a straight line to 100 % |
| Spending in shops | 0.07 gold per resident with full employment, 0.03 per visitor |
| Shop takings | spending / shop capacity, held between 20 % and 125 % |
| Office and bank trade | 0.035 gold per resident with full employment |
| Factory sales | city demand x 1.5 with an outside link, x 1.1 without; never below 20 % |
| Homes' old flat gold | 20 % is left, as ground rent |
| Villager load | 60 / (60 + population) |
| Buying prices | wood 2, stone 2.5, food 0.4; half as much again without a link |
| Safety cushion | 12 ticks of running costs, at least 150 gold |
| Food stores | 400 + 1.5 per resident + 600 per granary + 300 per warehouse |
| Surplus food | sold at 0.05; 5 % of the rest spoils each tick |

Food sells for an eighth of its buying price, so nothing can be bought and resold at a profit.
The income, villager and food store rules phase in over 96 ticks (one year); buying with gold works from the first tick. The phase-in counts from `civ.cityMarket.startTick`. That clock is its own, so a save that already pays full running costs is eased in too.

Commuters: people from a neighbouring city who fill jobs here count as staff. Residents who work abroad count as employed for tax and spending.
The food, wood and stone rates in the top bar include what the market bought, sold and let spoil last tick.

**Player only.** Rivals keep the old income rules (see the plan).

## Mayor perks

| Perk | Before | Now |
|---|---|---|
| Tax Dividend | +6 % tax | +10 % tax |
| Civic Efficiency | 14 % cheaper running costs, +2 % tax | 3 % cheaper running costs |

Running costs are about four times the tax take, so a percentage off costs is worth far more than the same percentage on tax. The two perks are now worth about the same at every city size measured. Rivals with a mandate also get the larger Tax Dividend.

## Measured (solo auto-build, tick 384)

| Map seed | Population before / now | Gold held before / now | Gold per tick before / now | Food held before / now |
|---|---|---|---|---|
| 99 | 3,803 / 4,208 | 55,844 / 21,105 | 245 / 57 | 283,135 / 5,789 |
| 7 | 3,576 / 4,090 | 62,861 / 29,222 | 248 / 70 | 262,985 / 6,152 |
| 2026 | not measured / 4,377 | not measured / 26,667 | not measured / 104 | not measured / 5,646 |

The lowest gold a new city reached was 61, the same as at the start, and none fell behind on its bills.

**Gold still piles up in a careful city**, at less than half the old rate. Late-game prices are phase 4 of the plan.
**Food runs at a small loss near 4,000 people**, so farms have to keep up with growth, or the market buys the gap.

**An older save** (17,000 gold, 140,000 food, full running costs): over 144 ticks income eases from 135 to 35 a tick, food falls to 7,084, gold still grows, and no bill goes unpaid.

**What pays now.** The seed 99 city at tick 192 (1,150 workers, 196 jobs), 20 ticks after adding buildings by hand:

| Added | Gold per tick | Jobs / workers |
|---|---|---|
| nothing | +5 | 196 / 1,150 |
| 25 markets | +64 | 348 / 1,408 |
| 25 markets, 20 factories | +229 | 650 / 1,568 |
| 25 markets, 60 factories | +249 | 1,253 / 1,577 |

The first factories pay well because they employ people who then shop. The last 40 add little, because nobody is left to buy the goods.

## Adding a building

Nothing to register. Its jobs, zone and gold decide which rule applies in `computeRawYields` (`civAi.ts`).

Tests: `cityMarket.test.ts`.
