# Aviation (modular airports, planes, air demand)

Why: the player can grow an airport piece by piece, from a small airfield to an international airport, watch planes
taxi, take off, circle and land, and get real effects from it (visitors, office and tech growth) at the cost of some
noise near the runway. Brief: `.claude/worktrees/_briefs/D_aviation.md`.

## What the player sees
- A new drawer in the Tourism flyout, "Build an Airport Piece by Piece (5)" (`index.html`, `smartTools.ts`
  `tourism-modular-airport`): Airfield 4×2, Control Tower, Terminal 2×1, Hangar, Jet Bridge. Each button says what it
  costs and what it needs.
- An **airfield** (`airfield`, 4×2, Age II+) has a runway, taxiways, apron with stand lines, windsock and runway /
  threshold / taxiway lights (`render3d/buildings/aviationBuildings.ts`).
- Pieces count when they touch the airfield or are one tile away, and they chain (a jet bridge may touch a terminal that
  touches the airfield) (`sim/aviation.ts` `collectAirportComplexes`, `AIRPORT_LINK_GAP = 2`). This is the same
  "separate buildings form one complex by box distance" rule the theme parks use (`themeParkSynergy.ts`).
- Airport tier (`airportTier(civ)`, 0 none, 1 airfield, 2 regional, 3 international):
  - 1: airfield finished, powered, and a road touches the airfield or one of its pieces.
  - 2: + a control tower and a terminal.
  - 3: + a second terminal, a hangar and a jet bridge (the jet bridge is Age III+). The demo layout (`sim/aviationDemo.ts`) puts the jet bridge on the airfield row so it points at the third stand (stand u = +0.5, `AIRFIELD_LAYOUT.standU`); the third parked plane sits at the bridge end. [review-fix]
  - Pieces count only when finished, powered, not burning and above 45% health (`isAirportPieceOperating`).
  - The classic one-piece airports still work as before and count as tier 2 (`regional_airport`) and tier 3
    (`international_airport`) while finished and powered.
- The inspector on any piece shows the tier, the piece counts, what the airport does, and what to build next
  (`ui/aviationInspector.ts`, `nextTierAdvice`).
- Planes: an operating modular airport flies one plane per tier (1, 2 or 3), each parked nose-in at its own stand. Each
  plane loops: parked, pushback and taxi out, takeoff, a circuit over the side of the field with more water nearby,
  landing, taxi back to its stand (`render3d/dynamic/aviationLogic.ts`). At night red/green wingtip and white tail nav
  lights glow, wing strobes and a red beacon flash, and landing lights show on takeoff and approach; by day none of
  these show. The night dots are round, soft billboard sprites (see Rendering) with a minimum on-screen size so they read
  at zoom 1.0 to 1.5, and the runway edge, threshold and approach lights are emitted as dots too (`emitRunwayLights`,
  `airfieldLightSpots`). Each plane casts a soft blob shadow on the ground that fades and grows with height. [review-fix]
- Minimap: pieces show in the airport colour (`render/minimap.ts`).

## Rates and limits
| Rule | Value |
|---|---|
| Costs (wood / stone / gold) | airfield 16/22/28, tower 8/14/16, terminal 14/18/24, hangar 10/10/12, jet bridge 6/10/18 (`STRUCTURE_DEFS`, `TOOL_DEFS`) |
| Era | all Age II, jet bridge Age III |
| Link distance | box gap <= `AIRPORT_LINK_GAP` (2): touching or one tile between |
| Tourism arrival weight per modular complex | `AIRPORT_TOURISM_WEIGHT` tier 1: 18, 2: 58, 3: 135 (classic regional / international airports already use 58 / 135 in `tourism.ts`). Several modular airports count with diminishing returns (`AIRPORT_STACK_FACTORS`: best 100%, then 60%, 35%, 20%, 10% for the fifth and later); modular tier 3 is rated international (spend quality 1.55) like the classic one |
| High-tech growth | `airportTechDemandMult(tier)` = 1 + 0.25 * (1 - 0.5^tier): x1.125, x1.1875, x1.21875; never above x1.25 (`AIRPORT_TECH_DEMAND.cap`); applied to office tower, business park and data center weights in downtown (tier 3) commercial growth of educated cities and tech office districts (`civAi.ts` `pickArchetypeForZone`) |
| Runway noise | homes within `AIRPORT_NOISE.radius` (3) tiles of any operating airport footprint; "Clean air & quiet" loses the larger of share x `pointsPerShare` (30) and `maxPenalty` x (1 - e^(-noisy homes / 40)), at most `maxPenalty` (6) points (`aviationNoisePenalty`, `happiness.ts`): 20 noisy homes cost about 2.4 points in any size of city |
| Planes per airport | `planesForTier(tier, 3)`: 1 / 2 / 3 |
| Plane loop | `PLANE_PHASE_SEC`: parked 9, taxi_out 7, takeoff 5, circle 16, landing 6, taxi_in 7 = 50 s (`PLANE_CYCLE_SEC`) |
| Plane pool | `AVIATION_PLANE_CAP` = 24 per model (near and far) |

The tier is the best complex the civ runs, so several international airports give the same tech bonus as one; tourism
weight adds up per complex with diminishing returns (see above), like the classic airports. A piece cannot be placed on another
airport piece (a Hangar on an Airfield used to delete the runway): the preview shows "Overlaps another airport piece".

## How it is wired
- `sim/aviation.ts`: pure rules (`collectAirportComplexes`, `modularAirportTier`, `computeAirportTier`,
  `airportTechDemandMult`, `aviationNoisePenalty`, `countNoisyHomes`). `refreshCivAviation` writes
  `civ.aviation` (`CivAviationSummary`) once per civ per city-systems pass; it is called at the top of
  `evaluateCivTourism` (`tourism.ts`) with the civ's owned tiles, so there is no extra map scan.
- `tourism.ts`: adds `aviationArrivalWeight(civ)` to the airport channel, counts modular airports in `activeAirports`,
  stops air trade routes being counted twice by an airdock, and gives powered airfields an inspector share of airport
  visitors.
- `civAi.ts`: the `airTech` multiplier in `pickArchetypeForZone`. Without an airport it is exactly 1, so cities without
  one grow exactly as before.
- `happiness.ts`: the `air` need subtracts `aviationNoisePenalty(civ)` and adds "Homes next to a runway complain about
  aircraft noise." to its detail when the penalty is at least 1 point.
- `sim/aviationDemo.ts` `stampAirportDemo`: stamps a finished, powered airport of tier 1..3 (tests and the debug hook).

## Determinism and saves
- No randomness in the sim rules; the planes are a pure function of the animation clock and the airfield position.
- The five pieces were appended to `PACKED_STRUCTURES` (ids after `grand_hotel`), so they save like any structure; the
  airfield and terminal footprints come from `getFixedMultiTileDims`.
- `civ.aviation` is derived. Civs are written whole, so a save may carry it, but it is recomputed by the first city pass
  after loading; an old save without it loads with tier 0 until then. No `schemaRevision` bump.

## Rendering
- Buildings: one new family file `render3d/buildings/aviationBuildings.ts`, routed in `registry.ts`. Triangles per
  model (powered, measured in `aviationBuildings3d.test.ts`): airfield 854, control tower 161, terminal 144, hangar 82,
  jet bridge 112. Runway lights 2.72, threshold 3.28, taxiway 3.32, tower beacon 3.85, signs 2.6..2.62; glass uses the
  office band (0.17..0.2). Unpowered or damaged lots emit zero.
- Planes: `render3d/dynamic/aviation.ts` `AviationPlanes3D`, mounted in `dynamic3d.ts` next to the tourism vehicles.
  Render-only, not `UnitRole`s: the sim only needs the tier, so planes never use the 260-unit cap. Two InstancedMeshes
  (near model 240 triangles, far model 60) plus one blob-shadow InstancedMesh (`aviation-plane-shadows`, a 14-segment radial fan, no shadow-map pass), no allocation per frame, `count = 0; visible = false` when idle.
  Airports further than `cullR + 14` from the camera target and planes further than `cullR + 6` are skipped; past
  `AVIATION_LOD.nearDist` (22) or at far zoom planes use the far model. Nav lights sit in the dynamic material's
  1.05..2.85 band, which the shader multiplies by the night factor (off by day); strobes, beacon and landing lights
  are LightDotPool dots emitted only when the night factor is above 0.15. `LightDotPool` now draws a camera-facing round sprite (`getLightDotMaterial` in `dynamic/materials.ts`): a capped-brightness core plus a soft radial halo, with `LIGHT_BEACON_*` constants that keep it at least a few pixels wide at far zoom. The old octahedra had HDR colours up to about 5, which UnrealBloom turned into hard square blobs. [review-fix]
- The full-map scan for airport tiles goes through the shared one-rescan-per-frame token (`RescanGate`); tiers are
  re-read from the cached airport tiles every `AVIATION_TIER_REFRESH_SEC` (2 s) on the wall clock, without a map scan.
- Classic airports keep their own planes (`tourismVehicles.ts`), unchanged.
- Draw calls: +1 per model only while planes of that model are on screen; 0 when no modular airport is in view. Not
  measured in the browser.

## Tests
- `airportTier.test.ts` (10): tier rule table, tiers 1..3 on the map, power / road / damage / construction, link gap
  and chaining, owner-only, classic airports, `airportTier(civ)` through the city pass, placement with the tools
  (footprints, rotation, Age III jet bridge), compact save round trip, save without `civ.aviation`, snapshot path.
- `aviationLogic.test.ts` (10): full cycle with no NaN and no jumps, back to the parked stand nose-in, closed loop,
  deterministic, runway centreline on takeoff and landing, circuit side, broken inputs, planes per tier; render pool:
  nav lights only in the night band, triangle counts, fixed pool, culling, far model, lights only at night, unpowered
  airfield flies nothing.
- `airportDemand.test.ts` (6): tech bonus scales, diminishes, capped, same for two airports; office / tech share of
  downtown growth rises with an airport and by at most the cap; tourism airport arrivals rise with tier; noise radius
  and cap; "Clean air & quiet" score and text.
- `aviationBuildings3d.test.ts` (2): routing; every piece in 4 rotations: finite, no degenerate triangles, inside the
  lot, no coplanar overlaps, emissive only when powered.
- None is in `HEAVY_TESTS` (each file ran in under 3 s).
- Counts bumped in existing tests for the 5 new structures / tools: `render3d_e2e_matrix`, `graphicsMeshAndCache`,
  `smartToolbar`, `toolDeselect`; `dynamicRescanThrottle` now expects five systems on five frames.

## Playtest
Not done (subagents do not run the dev server). The lead can stamp an airport with
`__isoDebug.aviationDemo(x, y, tier)` (returns the tier read back; flat, owned land works best), then `focusTile`.

## Known limits
- AI civs do not build modular airports; they keep building the classic ones.
- The noise penalty also applies near classic airports (they are tier 2 / 3 airports too), so an AI city with an
  airport next to homes is slightly less happy than before.
- Planes of one airport can share the runway at the same moment; there is no runway separation.
- The circuit ignores terrain and buildings under it (cruise height 1.0 above the field, circuit radius 1.25, so planes read closer to the ground; the 50 s cycle is unchanged).
- "Off-screen" culling is the camera-target radius used by the other dynamic pools, not a frustum test.
- No jobs, upkeep or power demand were added for the pieces (`jobsProvidedBy`, `getTourismInfrastructureUpkeep`).
- Visuals not checked in the browser, day or night.
- Lot lawn: the airfield, regional airport and international airport no longer paint a turf pad or mown stripe (it read as a lighter rectangle with a hard edge beside the runway and ignored the season). The two classic airports left `URBAN_GROUND` in `terrain3d.ts`, so every airport lot stands on the natural terrain colour.
