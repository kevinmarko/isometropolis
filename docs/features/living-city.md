# Living city (supply-chain zoning, closures and renewal, steady roads, dismissible event banner)

The player asked for five things in one go:

1. Zoning industrial should build the supply-chain buildings the city needs (granaries, warehouses, goods makers).
2. The event banner should be dismissible and sit in the top-right corner, out of the way.
3. The city should feel alive: businesses close when demand is too low and are replaced by ones that fill the demand,
   poor areas empty out and look decrepit, improving areas get new buildings in place of the old poor ones.
4. Bug: after save and load some roads turned into highways. Roads must not change.
5. Process: several agents build it, with Fable as an advisor reviewing the design.

Design: `docs/superpowers/specs/2026-12-06-living-city-design.md` (includes the advisor's corrections). Plan:
`docs/superpowers/plans/2026-12-06-living-city.md`.

## What the player sees

- **Industrial zoning follows need.** Zoned industrial lots pick a granary when food is running short and a farm has no
  granary within 4.5 tiles, a supply warehouse where a freight corridor is jammed, and a goods maker (workshop, factory)
  when the city makes less than it demands. The tilt is strong on purpose: about 80% of lots beside an unsupplied farm
  take a granary until the per-tick budget runs out. `src/sim/industrialNeeds.ts`.
- **Businesses close.** A shop or factory whose score falls below its tier minimum minus 12 is boarded up: drawn dark and
  weathered, with the inspector line "Closed: ...". A closed shop gives no jobs and no goods; a closed factory no jobs
  and no goods produced. It reopens only if the score recovers to the closing score plus 12 and 48 ticks have passed
  (hysteresis, so no flicker). `src/sim/vacancy.ts`, `src/sim/desirability.ts`.
- **Replacement.** A closed lot is rebuilt as whatever the area now needs (`rebuildClosedLot` in `civAi.ts`), through the
  normal zone pass, so the new business follows demand rather than repeating the failed one.
- **Poor areas empty out.** A home in a bad spot (low land value, smog, no jobs reachable) closes and counts as zero
  housing, so residents leave. The worst-off 3% of homes lose their jobs flag, found with a land-value histogram
  (`worstOffLandValueCutoff`). The ticker says "residents leaving" and names the district.
- **Improving areas renew.** A gentrifying area upgrades its old buildings, within a per-tick budget.
- **Roads no longer change.** The traffic auto-widening used to restyle the player's roads to highways when traffic
  load was high; it is gone for the player's civ (AI civs still widen, but never to a highway). `linkRoadStyle` also
  keeps highways out of the connectors the sim builds. Test: `roadStability.test.ts`.
- **Event banner.** Top right (`top: 58px; right: 264px`), with an x button. Dismissing hides that event's banner until
  the next event. Dismissals are cleared by `resetInvasionDismissal`. `eventBannerHtml(events, civId, dismissedIds?)`.
- **Ticker and inspector.** `buildLivingCityHeadlines` (`newsTicker.ts`) reports closures, reopenings and people leaving.
  District reports carry `closedShops`, `closedFactories`, `homeCount`, `homeSmog`, `homeUnsafePct`.

## Rates and limits

| Rule | Value |
|---|---|
| Vacant share cap per zone | 8% (`VACANT_SHARE_CAP`) |
| Minimum ticks closed before reopening | 48 (`VACANCY_MIN_TICKS`) |
| Close below (score) | tier II 28, tier III 48, tier I a floor of 15 |
| Reopen at | the score it closed at + 12 |
| Closures per civ per tick | ceil(buildings / 150) |
| Granary / warehouse support | +2.5 / +1.2 food per tick; local scan radius 4 / 4.5 tiles |
| Net-food margin that triggers granaries | 3; at most 2 granaries per tick, 1 warehouse |
| Goods gap ignored below | max(6, 10% of demand); otherwise min(3, ceil(gap / 12)) makers |

Farms, granaries, lumber camps, mines and warehouses never close (`isClosableBusiness`).

## Determinism and saves

- No new `ctx.rng()` draws and no change to existing draw order; rolls come from `hashedRoll` (like `tileTierRoll`).
- `Tile.vacantSince?: number` is saved as packed extra `vs`, only when set. Bulldozing a closed building clears it
  (`destroyStructureAt`). `vacantSince` is in `tileShape.ts` and in the chunk signature (`tileSig`).
- The validity pool (`isArchetypeValidForZoneTier`) stays static, otherwise anything invalid is redeveloped.
- Crisis toggles: decline is desirability-driven and runs even with Disasters off (blight is zero then); supply-chain
  needs fall back to the food and goods balance signals when the Supply crises are off.

## Rendering

`isAbandonedLook` (vacantSince set, or missing road/job utility, or plague) is the shared condition: buildings are drawn
boarded up and weathered (`buildings3d.ts`), lights stay off (`isLotLit`), and pedestrians skip the lot. Merged-batch
and chunk-signature rules are unchanged (`markTileDirty` only on transitions).

## Tests

`roadStability`, `eventBannerDismiss`, `vacantSave`, `abandonedLook`, `vacancyCitySystems`, `industrialNeedsZoning` (12),
`vacancyTurnover` (36), `livingCityText` (15). `roadStability`, `industrialNeedsZoning` and `vacancyTurnover` are in
`HEAVY_TESTS`.

Multi-year check (seed 4101, 10 years, crises off): vacancy reaches the 8% cap in about 12 ticks and holds (shops 8/100,
factories 4/50), population 792 to 853, food 49,655 to 49,097. No spiral. The default world (seed 2026) shows no
vacancy in 144 ticks.

## Playtest (headless Chromium on port 5190, showcase city)

- **Banner:** started a concert; the banner sits in the map's top-right corner (below the top bar, left of the right
  dock), and the x hides it. This found two bugs the unit tests could not: the x did nothing when it was the last
  banner (the HUD's change check treated "now empty" as "unchanged"), and at the first position it covered the Pop
  counter and the Sky & Audio buttons. `hud.ts` now measures the map and places the banner inside its corner.
- **Roads:** 38 highways before, 38 after 400 ticks and after `serialize` + `deserialize`; the only new road tiles
  were the street and cobble connectors the industrial zoning built.
- **Industrial zoning:** 34 lots zoned beside the road: 12 workshops, 10 farms, 4 granaries, 4 forges, 3 lumber camps,
  1 mine, 6 still empty after 100 ticks.
- **Closed look:** closed buildings lose their lit crown and dull at midday and go dark at night among lit neighbours;
  the inspector reads "🔒 Closed: too few customers nearby. Add homes, parks or transit stops around it. It will
  reopen or be replaced once the area recovers." A healthy city does not close anything on its own in 400 ticks.

## Known limits

- A permanently bad lot stays boarded up at the cap; nothing demolishes it yet.
- Early-game home scores dip near zero around ticks 20-70, so emigration costs a few percent of early population.
- The granary tilt only fires near farms that lack a granary within 4.5 tiles.
- The "residents leaving" ticker also counts population lost when a housing cap drops.
- The road bug could not be reproduced as a pure save/load defect; the fix removes the only runtime path that restyled
  the player's roads. If highways ever reappear, a save file is needed.
