# Market desirability: buildings follow the economy, not the road

What gets built on a zoned lot used to follow the infrastructure: if the road, water, power and era allowed a
tier, the lot built to its painted density, and the type within that tier was mostly a dice roll (with the road's
surface deciding the "old town" look). Now the painted density is only a **ceiling**. A per-lot **desirability**
score decides how tall the market actually builds, which kind of building it picks, and whether a building that
lost its market shrinks.

Code: `src/sim/desirability.ts` (scoring), `src/sim/civAi.ts` (`processZonesForCiv`, `pickArchetypeForZone`,
`declineBuilding`), the inspector card in `src/ui/hud.ts`. Tests: `src/__tests__/lotDesirability.test.ts`.

## The score

`computeDesirability(ctx, tile, zone)` returns a 0..100 score, the tier it supports (≥ 40 → II, ≥ 60 → III) and the
list of factors with their points, so the inspector can say *why*. Each zone weighs the city differently:

| Zone | Pulls | Drags |
| --- | --- | --- |
| Residential | land value, jobs within commute (10 tiles), hospital, police, fire, schools, transit | pollution, noise, crime, blight |
| Commercial | land value, customers (homes within 8 tiles), transit foot traffic, educated workers, police | crime, pollution, blight |
| Industrial | freight access (depots, stations, seaports, highway ramps within 4), workers (homes within 12), fire cover | expensive land, crime, blight |

All three add the civ's city-wide RCI demand for that zone. Pollution barely matters to industry; expensive land
pushes it out instead.

The "within N tiles" figures are counts of jobs (`jobsProvidedBy`), housing (`tileHousingCapacity`) and freight
weights summed over a square with **summed-area tables**: one pass over the map builds a running-sum grid, after
which any box sum is four lookups. The grids are cached per tick, so scoring every zoned lot stays cheap. A count
is turned into 0..100 with `100 * (1 - e^(-count / half))`, which rises fast at first and then saturates, so the
tenth factory next door matters less than the first.

## How the sim uses it

1. **Ceiling, not target.** A lot builds to `min(infrastructure tier, painted density, market tier)`. A tier-III
   industrial zone with no freight or workforce builds workshops; the same zone next to a depot and housing builds
   factories.
2. **Type odds.** Inside a tier the building is a weighted pick: villas on clean, scenic, valuable land; offices
   where there is transit and education; emporiums where customers are; warehouses at freight hubs; factories
   where workers are. Specialised districts and terrain (forests, hills, ore) still override.
3. **Decline.** A building far below its tier's minimum (12 points of hysteresis, so nothing flickers at the
   line) **and** in a zone whose city-wide demand is soft (below 50) may drop one tier. Each civ rolls once per
   tick (8%) and, on a hit, the worst-off eligible building steps down, so a big city does not decay faster per
   building than a small one. Historic buildings never decline, and neither does anything built within the last
   pace year (owners hold on to a new investment). While demand is strong, even a poorly placed building stays
   occupied: people still need it.
4. **Roads** matter only through what they do: access, noise and pollution, freight (highways and ramps), and the
   land value their style adds. Swapping a street for a tree avenue changes nothing until that land value moves.
5. **Old-town look** (`lotDistrict` in `districtStyle.ts`) now comes from historic buildings within 2 tiles, not
   from cobbled streets.

## Inspector

Clicking a zoned lot shows a **Market** row (`score/100 · supports II (zoned III)`) and a card listing the biggest
pulls (green) and drags (red), plus a note: the zone is supported, held back by the market, kept up only by
demand, or declining.

## Tuning

Weights live in `scoreDesirability`; access radii and half-saturation counts in `ACCESS_TUNING`; thresholds in
`DESIRABILITY_TIER_2/3`, `DESIRABILITY_DECLINE_MARGIN`, `DESIRABILITY_DECLINE_DEMAND_CEILING`,
`DESIRABILITY_DECLINE_GRACE_YEARS`; the decline odds in
`MARKET_DECLINE_CHANCE` (civAi.ts). No tile fields or save data were added; everything is derived each tick.
