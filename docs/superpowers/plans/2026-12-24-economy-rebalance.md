# Economy rebalance: phased plan

**Goal:** Kevin asked for an economy that "functions better and works out better and is more like a real economy". Income should follow work and customers, and gold should always have a use.

**Why:** Running costs (2026-12-23 plan) made gold flow out, but it still flowed in from buildings that nobody worked or shopped in, and it could not buy what cities lacked. Measurements are in `docs/features/city-market.md`.

**Architecture:** One module, `src/sim/cityMarket.ts`, holds every rule and number. `computeRawYields` (`civAi.ts`) applies the income rules, `stepCityMarket` does the buying and selling after the bills are settled, and the budget panel reads the record both leave on `civ.cityMarket`.

## Phase 1: the loop (this change)

- [x] Tax and spending follow employment.
- [x] Shops, offices and factories earn on customers, clients and buyers; every business needs workers.
- [x] Homes stop paying twice; villagers fade as a city grows; surplus food is sold or spoils.
- [x] Gold buys wood, stone and food, with a cushion and an off switch.
- [x] The demand bar and auto-build react to customers.
- [x] Tax Dividend and Civic Efficiency worth about the same.
- [x] Saved field `Civilization.cityMarket` (optional, no schema bump).

## Phase 2: rivals

- [x] Rivals pay running costs and follow the market. Measure `aiGrowth` and `simBalanceOverhaul` before and after.

## Phase 3: one honest ledger

- [x] Show in the budget panel what boats, buses and trucks bring in (about 37 gold a tick in a city of 3,900), and power plant fuel.

## Phase 4: late game

- [x] Late-age build prices. Gold still piles up in a careful city, more slowly than before. Check goals that count gold too, such as "Deep Coffers" (hold 100,000).

## Review focus

- `SPENDING_PER_RESIDENT` (0.07) is the main number to turn. At 0.1 shops alone made cities rich again.
- A new city must never go broke in its first year.
- Buying is on by default and spends the player's gold without asking, above the cushion.
