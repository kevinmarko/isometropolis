# Transit & roads overhaul plan (Cities: Skylines direction)

Built 2026-11-29 from six read-only investigations (1 Opus, 5 Sonnet). Line numbers are as of main `1e187ac`.

## Why commutes say 90 minutes for a job across the street

Four defects in `src/sim/trafficSolver.ts` compound. Each one was reproduced with a scratch script.

1. **Trips are zone-to-zone, never door-to-door.**
   - The map is cut into 16×16-tile zones. Each zone's "address" is its first road tile in scan order (`:579`).
   - Only the 8 biggest home zones and 8 biggest job zones are used (`:645-653`).
   - Every home zone is sent to the 3 biggest *other* job zones (`:776-781`), and its own zone is excluded.
   - Result: the shop across the street is ignored and the resident is sent to a job center 50 tiles away.
2. **The route search gives up after 560 steps** (`:308`, and duplicate heap pops count toward that limit).
   - When it gives up, the trip is billed as unreachable: `max(18, 2.2 × distance)` minutes (`:974`).
   - On a gridded city, a ~40-tile commute comes out at about 88 minutes. That matches the report.
3. **Congestion uses unscaled trip counts** (`:786`). Hundreds of trips per zone pair are loaded onto roads with a capacity of 28–75, through `(v/c)^3.2` with no clamp (`:411`). That gives a 12× to 290× slowdown.
4. **Mode choice is broken.**
   - Walking is only allowed up to 8 tiles, and it is as fast as a car.
   - Modes that don't exist (transit with no lines) still take 3–5% of trips.
   - The minutes shown are a blend of all modes, labeled with a single mode's icon (`:950`).

There is no pedestrian network in the sim. Rendered pedestrians are decoration. Zebra crossings are drawn only on `street` junctions with 3 or more arms, on avenue junctions, and on roundabouts.

## Phase 1: fix the bugs (parallel, about 1 PR each)

Each workstream owns its files, so agents never touch the same file.

| # | Agent | Owns | Fixes |
|---|---|---|---|
| A | **Opus** | `src/sim/trafficSolver.ts` | Search: A* with a stale-pop check and a distance-scaled budget; "unreachable" is excluded from the average and counted separately. Demand: convert trips to peak vehicles before congestion (`trips × carShare × 0.12`) and clamp the congestion factor at 4 or below. Pairing: nearest-first, including the home's own zone; pairs under 2 tiles walk in 2 minutes. Mode choice: modes that don't exist get −∞; show the chosen mode's own minutes. Roads: ground highways get highway speed and capacity; interchange cells are two-way; deck access only via ramps along `rampConnectDir`; no lane-to-lane hops or one-way entry against traffic. |
| B | Sonnet | `src/sim/constants.ts` (new `roadSpec`), `citySystems.ts` traffic-load pass (`~3845-3990`) | One `roadSpec(tile)` gives speed, capacity and lanes for the solver, `trafficLoad` and bottlenecks (A imports it). Levels widen every style. `adjRoads` picks the nearest road. Disconnected roads get load 0, and the floor of 4 is removed. |
| C | Sonnet | `citySystems.ts` transit rebuild (`~3190-3720`), `transitEconomics.ts`, `engine.ts` `updateTransitLine` | One line per connected network instead of one per station pair (that pairing makes ridership and upkeep grow with the square of the station count). Line ids use endpoint coordinates. Editing an auto line creates a custom copy that survives rebuilds. No pathless "ghost" lines. Freight is excluded from passenger hubs. Coverage only around stations on an operating line, and only at stops. Fleet size follows demand. |
| D | Sonnet | new `src/sim/pedestrianNet.ts`, `src/render3d/roads/surfaceRoads.ts` | A shared walkable-tile predicate. `crosswalkSites()`: a crossing on every junction arm, plus mid-block crossings every 5 tiles on runs of 4 or more. None on highways; overpasses and underpasses are marked as grade-separated crossings. Zebras for every road style. Curb ramps. |
| E | Sonnet | `src/render3d/dynamic/traffic.ts` | Cars keep a gap and follow the car ahead (no driving through each other). Seed the 600 cars round-robin across streams. Rebuild only on topology changes, not utility-flag changes. OD cars drive one way only. Roundabouts run counter-clockwise. Vertical `bus_tram` streets get buses. No stopping inside back-to-back intersections. |
| F | Sonnet | `src/render/sprites.ts` overlay, `overlays3d.ts`, `routeQuery.ts`, `modals.ts`, `advisors.ts` | One shared congestion threshold. Transit coverage no longer hides jams. The 2D view colors ramps, interchanges and roundabouts; the 3D view shows tunnels. "Avg commute: n/a" when there are no trips. All lines listed instead of the first 8. Bottleneck list with click-to-focus, and the advisor points at the worst jam. Route Query shows the top flows by trips. |

Order: B's `roadSpec` lands first, or A stubs it. A merges before F's Route Query wording.

## Phase 2: Cities: Skylines systems (after Phase 1)

1. **Walking and biking as real modes** (A + D):
   - Pedestrian graph: sidewalks along every non-highway road, crossings from `crosswalkSites`, plazas and parks walkable everywhere.
   - Walking is 1 tile per game-minute, and a walk is always an option up to 30 minutes.
   - Bike: `0.4 × dist + 1`, up to about 12 tiles, ×0.8 on `bike_green`.
   - Highways and rails become barriers, except at grade-separated crossings.
2. **Generalized-cost mode choice**:
   - Walk: walk minutes.
   - Car: drive + 2 for parking + 1.5 for searching.
   - Transit: walk to the stop ×2, plus half the headway ×1.5, plus in-vehicle time, plus 5 per transfer.
   - Choice is a logit with θ ≈ 0.25/min.
3. **Ridership from real trips** (A + C): assign OD transit trips to the lines whose stop catchments (bus/tram about 5 tiles, metro about 8) cover both ends. Overcrowding sends trips back to the car. Show per-line and per-stop boardings.
4. **One traffic truth** (B): `trafficLoad` becomes solver volume ÷ capacity. The separate breadth-first-search corridor stamping and the 2-tile spread are removed.
5. **Cars from real flows** (E): car density on each road follows `trafficLoad`, there are queues at jams, and OD cars spawn on their real path.
6. **Player tools** (F): a route view for the selected building or road segment, a stop editor for lines, bus lanes as a road style, and overlays for dead ends and disconnected buildings.

## Phase 3: visual polish (done: PRs 74, 75, 76)

- Pedestrians follow real walk trips and cross at zebras on the red phase. Walkers go round a junction corner to corner,
  stepping down to the road on each zebra; each street crossed waits for its own light (a left turn crosses two).
- Passengers wait at stops and board during the dwell.
- Brake lights, turn signals, headlights at night.
- Buses stop for signals and for the car ahead; cars queue behind buses.
- The 3D view zooms to street level (12×) so all of this can be seen.

## Risks and tests

- **Balance tests that will shift:**
  - `transitEconomics.test.ts` (car/bus share, surge commute)
  - `multiModalTraffic.test.ts`
  - factions (commuter bonus at an average of 12 minutes or less)
  - `factionsCouncil` and `expansionFeatures` fixtures
  - the news ticker
  - the AI highway builder (threshold 55)
- **Performance:** a larger search budget and door-to-door pairing make the solver cost more. Cache shortest paths from each anchor, cap pairs per pass, and check the perf-budget tests.
- **Saves:** adding a `bike` mode to `commuteStatsByCiv` needs a default on load. Line ids change once when the per-network lines arrive, and saved fleet/fare settings carry over by endpoint matching.
- **Agent rules:** agents run single test files only (`--maxWorkers=1`), with no dev servers. I run the fast suite with `--maxWorkers=2`.
