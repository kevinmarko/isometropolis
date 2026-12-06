# Trip purposes and the Traffic Diagnosis

Before this, every simulated trip was a home-to-job commute. Now people travel for different reasons, each with its own reach and its own time of day, and there is a card that says where traffic hurts, who is stuck in it, and what to build.

Code: `src/sim/tripPurposes.ts` (definitions), `src/sim/trafficSolver.ts` (generation and routing), `src/sim/trafficDiagnosis.ts` (hard spots), `src/sim/trafficLens.ts` (heatmap lens), `src/ui/trafficDiagnosisView.ts` (card HTML), wiring in `src/ui/uxTooling.ts` and `src/main.ts`. Tests: `src/__tests__/tripPurposes.test.ts`.

## What changed for the player

- **Four reasons to travel.**
  - 💼 **Commute**: home to a job. Mid-range reach. Busiest at the morning and evening rush.
  - 🛍️ **Errands**: shops and services. Very short reach, so the nearest shops win and most of these trips walk or bike. Busiest at midday.
  - 🌃 **Going out**: clubs, bars, casinos, cafes and parks. Medium reach. Builds through the evening and peaks at night.
  - 🧭 **Long trips**: a day across the city. Nearly flat in distance, a small share of trips, on the road all day. They load the arterials and highways.
- **The traffic map changes through the day.** Scrub the time-of-day slider: the morning is commuters, midday is shoppers (and long trips), the evening is everything at once, and the night is the going-out crowd.
- **Traffic Diagnosis card** (right panel, under "World Overlays"; open it to refresh it every second; the trip chips at its top, "All / Commute / ...", appear while World Overlays is on Traffic):
  - *Why people travel*: trips per day, average distance and minutes, and the car / walk-bike / transit split for each purpose, plus the short-trip and long-trip share of all trips.
  - *Through the day*: the four phases as stacked bars, the current phase marked.
  - *Hard spots*: each connected stretch of overloaded road with its level (Jammed / Heavy / Busiest), who is in it (purpose mix), the likely cause and up to three fixes. "(x,y)" centres the map on it; "💼 only" shows just that kind of trip on the heatmap (it switches World Overlays to Traffic if it is not showing).
- **Traffic heatmap lens.** With the Traffic heatmap on, chips appear: All, Commute, Errands, Going out, Long trips. A lens paints that purpose's share of each road against its capacity (red means that purpose alone fills the road). "At their peak hour" shows the purpose at its own busiest hour whatever time it is now, to answer "where do commuters pile up?" at noon.

## How it works

### Trip generation (`trafficSolver.ts`)

Per origin zone (16x16 tiles), per purpose: destinations are zones with that purpose's attraction, weighted `attraction x exp(-distance / decay)`, covering 90% of the weight up to `maxDests` zones. Trips = `workers x rate x share`. Rates and decays (`TRIP_PURPOSE_DEFS`):

| Purpose | Goes to | Decay (tiles) | Trips per commuter | Destinations |
|---|---|---|---|---|
| work | jobs (all of them, as before) | 18 | 1.0 | 6 |
| errand | shops (`market`, `tavern`, `emporium`; not offices or banks) | 5 | 0.45 | 3 |
| leisure | nightlife venues (night-swollen), taverns, a quarter of shop weight, parks | 14 | 0.3 | 4 |
| longhaul | jobs, only in the far half of the city from the origin (at least 10, at most 20 tiles) | 70 | 0.1 | 2 |

The commute is unchanged: same pairs, same trip counts. All purposes share the multi-goal A\*, the mode choice (logit, active-trip bias, park and ride) and the line-capacity spill, so a bus full of shoppers is as full as a bus full of commuters. Non-work trips use the destination zone's job catchment for transit access (shops and venues are in the jobs demand), an approximation.

### Time of day

Each purpose has an intensity per rush-hour phase (`phase` in the definitions, 0..1, relative to its own busiest phase). Road volume = trips x car share x intensity, so `roadVolumeVeh` is the volume **for the current phase**. Daily figures (trips, mode split, average minutes) do not depend on the hour. Consequence: the load pass in `citySystems.ts` no longer scales the solver volume by the rush-hour multiplier (that would count the time of day twice); `rushScale` is now 1.

| Phase | work | errand | leisure | longhaul |
|---|---|---|---|---|
| Morning rush | 1.0 | 0.2 | 0 | 0.5 |
| Midday | 0.3 | 1.0 | 0.2 | 1.0 |
| Evening rush | 0.95 | 0.7 | 0.55 | 0.6 |
| Night | 0.06 | 0.05 | 1.0 | 0.25 |

### Outputs

- `CommuteStats` keeps its headline fields (they describe the commute) and gains `byPurpose` (`PurposeStats` per purpose), `phase`, `longTripSharePct` and `shortTripSharePct` (long = 20 tiles or more, or a long trip; short = under 8 tiles).
- `state.roadVolumeByPurpose` (not saved): peak-hour vehicles per tile per purpose, summing to `roadVolumeVeh + roadVolumeVehDeck`.
- `SimulatedOdFlow` gains `purpose`; category is `commute` / `retail` / `leisure` / `longhaul`. Each origin keeps its four busiest flows plus its biggest flow of any purpose not among them (so the route query and vehicles show the whole mix).

### Diagnosis (`trafficDiagnosis.ts`)

A hard spot is a connected stretch (8-neighbour) of the civ's road tiles with volume over capacity of 0.72 or more (where the solver starts delaying). It is **Jammed** when a car loses 12 s or more on its worst tile (the solver's bottleneck line; roundabouts and one-ways are softer), otherwise **Heavy**. When nothing is hot, the busiest stretches are listed as **Busiest** with one fix.

Cause from the purpose mix: 30% or more long trips (20% on a highway) is *through traffic*; otherwise the purpose with at least half the vehicles names it (*commute crunch*, *shopping crowd*, *night-out crowd*); otherwise *mixed*. Fixes follow the cause and the road: transit (a new line where there is none, more capacity where there is), garages and park and ride, widening (the advice depends on street / avenue / highway / roundabout), bike and pedestrian options and spreading shops for shoppers, late transit and spreading venues for the night crowd, a bypass or express rail for through traffic, congestion pricing for commuters.

## Known limits

- The 2D traffic overlay and minimap still show all traffic; the lens is on the 3D heatmap only.
- Capacity ignores the Roads budget and overpass multipliers, as the solver's own bottleneck report does.
- Trips end on one anchor road per destination zone (its shops' or venues' centre), not at an individual door.
- Tuning: the rates and phase curves in `TRIP_PURPOSE_DEFS` are the knobs. Non-commute trips add transit riders, so line crowding is a little higher than before in cities with lines.
- Speed: a purpose that is off the road in the current phase (intensity under 0.05) loads nothing, so its routes are cached across solver runs (`IDLE_ROUTE_CACHE`) and reused while the drivable network fingerprint is unchanged; a road edit drops the cache and the next pass searches again. The solver also publishes each tile's volume over capacity (`roadVcRatio`), which the diagnosis reads instead of recomputing every road's capacity (it falls back to recomputing when the field is absent).
