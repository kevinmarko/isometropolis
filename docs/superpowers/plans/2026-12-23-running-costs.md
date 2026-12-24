# Running costs and economy links: phased plan

**Goal:** Gold stays worth managing for the whole game, and every building and event has a real, visible effect on it.

**Why:** The 2026-12-23 economy review found that income grew with the city but costs did not. Test cities reached the same size with 97 % of their gold income removed, so taxes, loans and funding sliders decided nothing. Service sliders at 0 % even paid the city.

**Architecture:** One pure module, `src/sim/runningCosts.ts`, prices every finished building from its build price. The census in `civAi.ts` (`accumulateStructureCount`) adds it up, `computeRawYields` subtracts it, and the HUD preview reads the same number, so what is shown is what is paid. The feature doc is `docs/features/running-costs.md`.

## Global constraints

- A new building type needs no entry: its cost comes from `goldCost + 25 % of wood and stone` in `STRUCTURE_DEFS`.
- Fuel must not become a chore. Power plants, coal and oil keep their own rules.
- No cost lands all at once: new cities and old saves both phase in over 96 ticks.
- Player text says what is wrong and what to do.

## Phase 1: running costs for the player (this change)

- [x] Cost per building, a per-tile rate for roads and other long lines, full service costs from the sliders.
- [x] Real deficits: gold stops at 0, the reserve pays first, unpaid bills cost up to 15 mood and recover once paid.
- [x] Sliders below 100 % no longer hand out gold, for anyone.
- [x] Budget panel shows income and every cost; the gold tooltip names the running costs.
- [x] Saved field `Civilization.cityBills` (optional, no schema bump).

## Phase 2: link what was not linked (this change)

- [x] Measure every building type in two cities (scripts and results: project files, `economy-review/audit/`).
- [x] Buildings on fire stop earning until the fire is out.
- [x] Event crowds spend in shops, bars and hotels within 10 tiles.
- [x] Night venues earn by kind instead of all the same.

## Phase 3: rivals pay too

- [ ] Rivals are tuned around their own gold sinks, so measure `aiGrowth` and `simBalanceOverhaul` before and after.

## Phase 4: food and villagers

- [x] Villagers' loads fade as the city grows, and surplus food is sold or spoils (`2026-12-24-economy-rebalance.md`).
- [ ] Villagers all pick the site nearest the capital; send them to what the city is short of.

## Phase 5: one honest ledger

- [ ] Show what boats, buses and trucks bring in, and plant fuel, in the budget panel.

## Phase 6: income from people

- [x] (2026-12-24, `docs/features/city-market.md`) Tie shop and factory income to the residents who shop and work there, so an empty shop street does not pay.

## Phase 7: late game

- [ ] Late-age build prices, selling surplus wood and stone, and coal and oil prices.

## Review focus

- Balance: `BUILDING_COST_FACTOR` (0.25) is the one number to turn. Targets: about half of income in a growing city, never broke in the first year.
- Double billing: `NO_RUNNING_COST` lists what already pays elsewhere.
- The burning-building rule and the end of slider payouts apply to rivals as well.
