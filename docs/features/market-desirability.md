# Market desirability: buildings follow the economy, not the road

What gets built on a zoned lot used to follow the infrastructure: if the road, water, power and era allowed a
tier, the lot built to its painted density, and the type within that tier was mostly a dice roll (with the road's
surface deciding the "old town" look). Now the painted density is only a **ceiling**. A per-lot **desirability**
score decides how tall the market actually builds, which kind of building it picks, and whether a building that
lost its market shrinks.

Code: `src/sim/desirability.ts` (scoring), `src/sim/densityDemand.ts` (which tier, see "Density demand" below),
`src/sim/civAi.ts` (`processZonesForCiv`, `pickArchetypeForZone`, `declineBuilding`), the inspector card in
`src/ui/hud.ts`. Tests: `src/__tests__/lotDesirability.test.ts`, `src/__tests__/densityDemand.test.ts`.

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

1. **Ceiling, not target.** A lot may hold any tier up to `min(infrastructure tier, painted density, market tier)`
   (the *allowed* tier). A tier-III industrial zone with no freight or workforce is only allowed workshops; the same
   zone next to a depot and housing may hold factories. *Which* tier within that range it builds is decided by the
   density demand below, not by the ceiling.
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

## Density demand: push and pull between tiers

Painted density I / II / III is a ceiling: a III lot may hold a house, a townhouse or an apartment block. Before this
change a lot simply built the ceiling whenever the market allowed it, so a rich III zone came out as a wall of
apartments and a poor one as a wall of townhouses. Now each allowed tier gets a **net demand** (pull minus push) and the
tier follows the demand. `src/sim/densityDemand.ts` holds the formulas.

| Tier | Pulls | Pushes |
| --- | --- | --- |
| III (towers) | valuable land (up to +28), jobs / customers / freight and transit close by (+18), a city short of this kind of space (up to +22), a strong market score (up to +24 above score 50) | crowding: smog, noise, crime, blight, traffic (up to -26), too little transit and services for the height (-10), glut of empty space (-14), unhappy city (-10), too many towers here and city-wide (up to -14), a flat -8 so towers need a reason |
| II (mid-rise) | the easy default (+10), land value that suits mid-rise (+10), a healthy market score (up to +10), an under-represented tier (+12) | crowding (-10), over-represented (-12) |
| I (low-rise) | quiet clean streets (+12), glut of empty space (+14), the edge of the busy part of town (+14), cheap land (+10), an under-represented tier (+12) | land too valuable for low-rise (-24 x land^1.4), a market that supports more (up to -15), strong demand with room to grow (-10), over-represented (-12) |

"Mix" terms compare the share of tier I / II / III buildings the lot sees (a blend of the 6-tile neighbourhood of homes, for residential lots only, and the
whole city, weighted by how many buildings are nearby) with a balanced target: 30 / 35 / 35 for a III ceiling,
40 / 60 for a II ceiling. The neighbourhood mix comes from summed-area grids rebuilt with the access grids once per tick;
the city mix is tallied once per civ per tick from the zoned-tile list the zoning pass already walks.

Decisions:

- **New or rezoned lot:** a softmax over the allowed tiers' nets, rolled from a hash of the lot's position and the tick (not `ctx.rng`, so it never shifts the random stream raids and incidents draw from) (temperature `TIER_CHOICE_TEMPERATURE` = 9: a
  9-point lead is about 2.7x the odds). A block comes out mixed, but a booming central block builds almost only
  high-rise and a crowded, polluted one almost only low-rise.
- **Existing building, up:** one tier at a time, only when the next tier beats its own by `TIER_UPGRADE_MARGIN` (8).
- **Existing building, down:** joins the market-decline queue when the tier below beats its own by
  `TIER_DECLINE_MARGIN` (14, a wider band than the upgrade margin so a building never flips straight back), the building
  is out of its grace period and not historic, and city-wide demand for that zone is below
  `DENSITY_DECLINE_DEMAND_CEILING` (65, so a city short of homes never shrinks them). The existing per-civ 8% roll per
  tick still limits it to one building at a time.
- A High-Rise Ban or a lower painted density lowers the allowed tier exactly as before (the ban caps at II).
- The city's mood (see `happiness-wants.md`) also enters: an unhappy city pushes against towers, and changes the
  residential lot score by at most +/-5.

## Inspector

Clicking a zoned lot shows a **Market** row (`score/100 · supports II (zoned III)`) and a card listing the biggest
pulls (green) and drags (red), plus a note: the zone is supported, held back by the market, kept up only by
demand, or declining. Below that, a **density demand** block says in plain words what the block wants ("This block wants
mid-rise: crowded, noisy or polluted. Add transit or parks and cut the smog to let it grow taller.") and lists the top
pulls and pushes for each allowed tier. The R / C / I demand pills in the top bar show the city's low / mid / high-rise
mix in their tooltips.

## Tuning

Weights live in `scoreDesirability`; access radii and half-saturation counts in `ACCESS_TUNING`; thresholds in
`DESIRABILITY_TIER_2/3`, `DESIRABILITY_DECLINE_MARGIN`, `DESIRABILITY_DECLINE_DEMAND_CEILING`,
`DESIRABILITY_DECLINE_GRACE_YEARS`; the decline odds in
`MARKET_DECLINE_CHANCE` (civAi.ts); the density-demand terms and constants (`TIER_CHOICE_TEMPERATURE`,
`TIER_UPGRADE_MARGIN`, `TIER_DECLINE_MARGIN`, `DENSITY_DECLINE_DEMAND_CEILING`, `TIER_MIX_RADIUS`, `TARGET_TIER_MIX`) in
`densityDemand.ts`. No tile fields or save data were added; everything is derived each tick.
