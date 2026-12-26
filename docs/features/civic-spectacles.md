# Civic spectacles (parade, regatta, harbor fireworks, night drone show)

The player can host a spectacle from **City Hall > Events > Host a spectacle**: a parade through town, a regatta on the
bay, a harbor fireworks display or a night drone show. Summer also brings a free harbor regatta once a year to a city with
a proper marina. Spectacles are city events (`docs/features/city-events.md`): same `ctx.events` records, same phases, same
banner and chronicle lines. This page covers what is specific to them.

Code: `src/sim/spectacles.ts` (hosting rules, regatta course, drone landmark, summer regatta, parade floats),
`src/sim/events.ts` (the `regatta` and `drone_show` event kinds, payouts, plaza-aware parade routes),
`src/ui/eventsView.ts` (the "Host a spectacle" row), `src/render3d/dynamic/eventFx.ts` + `eventFxLogic.ts` +
`boats.ts` (drawing). Tests: `src/__tests__/spectacles.test.ts` (sim, in `HEAVY_TESTS`, about 90 s) and
`src/__tests__/spectacleFx.test.ts` (renderer). Plan: `docs/plans/2026-12-19-living-waterfronts-nature-civic-life.md`.

## Hosting one

The row shows one button per kind, each enabled or greyed with the plain reason (`spectacleAvailability`, the same checks
the trigger makes, nothing spent). Clicking starts it at the capital; the result line is "<icon> <title> is on (N gold)." or
the refusal.

| Spectacle | Base fee | Needs |
|---|---|---|
| Parade | 150 | a street of at least 12 connected tiles beside the Town Hall or a plaza (routes are 12 to 30 tiles) |
| Regatta | 200 | open navigable water near a marina berth, dock or other harbor structure |
| Harbor fireworks | 250 | a Town Hall or a Dock |
| Drone show | 400 | a finished wonder, Opera House, Stadium, Sky Needle or Town Hall to fly over, **and it must be night** |

(`SPECTACLE_COST`, plus Pride at 180.) A spectacle can be hosted again after `SPECTACLE_COOLDOWN_TICKS = 12` ticks,
counted per kind and saved (`Civilization.spectacleHostedTick`).

### The fee grows with the city

Hosting never makes gold. `spectacleCost` charges the base fee, or `SPECTACLE_FEE_PER_TOURISM_GOLD = 1.1` times the extra
tourism gold the show is expected to bring (during the show and in its afterglow), whichever is more. It is priced on a
figure that does not change with the time of day (`TourismReport.showPricingGold`: nightlife at its full-night level), and
the button charges the price it shows or refuses if it has gone up. The end-of-show takings are capped by
`spectaclePayoutCap` so that they and the extra visitor gold stay within the fee. The paid fee is remembered on the event
(`paidGold`) for the cap and for the refund after a reload, which is the fee less the visitor gold the show has added so
far (`tourismAddedGold`), whatever phase it was in.
The reason to host is the visitors, the mood and the approval. Afterglow approval is the best show's, not the sum.

### Refusals (no gold is ever spent on a refusal)

Checks run in this order, so the player is told what to build before being told to wait or save up:

1. Feasibility, in plain words:
   - Regatta: "Build a Marina Berth or Dock on open water first"
   - Drone show: "Build a Town Hall, Opera House, Stadium, Sky Needle or wonder for the drones to fly over first", then
     "Drone shows start after dark"
   - Harbor fireworks: "Build a Town Hall or a Dock first"
   - Parade: "Build a street of at least 12 connected tiles beside your Town Hall or a plaza first"
2. Cooldown: "Wait about N more ticks before hosting another <kind>"
3. Already running: "A <kind> is already under way"
4. Crowding: "Too many big events are on right now. Try again when one has finished" (a player-hosted spectacle may exceed the
   usual `MAX_BIG_EVENTS = 2` cap by 2, like a forced celebration)
5. Money: "Not enough gold: a <kind> costs N"

### What it pays back

Parades and harbor fireworks keep the ordinary event payout (see city-events.md). A player-hosted regatta or drone show pays a
small bonus when it ends (never more than `spectaclePayoutCap` allows; `spectacleBonus`): regatta `30 + attendance / 60`, drone show
`60 + attendance / 50`, where attendance is `population * 30` (200 to 6,000) for a regatta and `population * 45` (300 to
9,000) for a drone show. Seasonal and automatic spectacles are `spectacleOnly`: they only write a chronicle line and pay
nothing. They share the event list with the automatic events but have their own, larger cap: a spectacle is refused once
`MAX_BIG_EVENTS + 2` big events are running, while the automatic events stop at `MAX_BIG_EVENTS`.

## Regatta

- **Start:** the nearest operating marina berth (see `docs/features/beach-pier-marina.md`; up to the 3 nearest), else a finished
  dock, ferry terminal, quay, pier, cargo seaport or cruise terminal of the civ (up to 3), else (the seasonal regatta only) the
  hinted tile itself. A regatta the player hosts with no berth or dock is refused ("Build a Marina Berth or Dock on open water
  first"); a start with no harbor structure is titled "Harbor regatta on the bay", never "off the Harbor Dock". The first
  start that yields a course is used.
- **Course** (`buildRegattaCourse`): the navigable water tile nearest the start (within 8 tiles) is the first mark. Open lines of
  water are probed in 16 directions up to 10 tiles (each at least 3 long); 3 to 5 of their far ends become the other marks,
  chosen so each is a clear sail from the one before. 4 to 6 marks in all, deterministic from the start tile. The first mark
  is **not** repeated at the end; the renderer closes the loop back to `course[0]`. A tight bay falls back to any three ends
  that are each a sail apart; with none, the regatta is refused.
- **Fleet and winner:** 8 boats (`REGATTA_BOAT_COUNT`). The winner is a hash of the event id modulo 8
  (`regattaWinnerIndex`), set **when the event is created**, never from `ctx.rng`, so a replay or a loaded game picks the same
  boat and the renderer never reshuffles the finish order. The event id carries a per-kind salt so a regatta and fireworks
  started the same tick on one dock do not share an id.
- **Phases:** like harbor fireworks: announced, arriving, 5 ticks live, 2 egress.

### The seasonal regatta

`stepSpectacleSeasons` (called from `stepEventsTick`) starts **one regatta per `paceYear`** (never `ctx.year`) in Summer when the
civ has at least 2 operating marina berths (`listBerthTiles`: each berth needs an operating yacht club within 2 tiles), a
population of at least 15, fewer than `MAX_BIG_EVENTS` big events running and no regatta already on. It is called "Summer
Harbor Regatta", costs nothing and pays nothing. While it is due it looks for berths every 4 ticks; otherwise the check is a
season and a year compare.

## Drone show

- **Landmark** (`findDroneShowAnchor`): a finished wonder, opera house, stadium, observation tower or town hall of the civ, best
  kind first, or the nearest one to the hinted tile. Night is the sim's own day/night clock (`getNightModifiers`).
- **On screen** (night only; by day, `nightFactor` at or below `DRONE_NIGHT_MIN = 0.3`, nothing at all is drawn):
  - `DRONE_COUNT = 240` drones, two additive sprites each (a bright core and a halo): 480 sprites per show.
  - Four formations in a loop, `DRONE_FORMATION_SEC = 6` s each: two evenly spaced counter-rotating rings, a ship, a heart,
    then a four-band rainbow arch (red, amber, cyan, violet; still the fourth slot, formerly called the city-name arc). Each
    drone is a round bright point (`DRONE_CORE_SIZE`, with a larger faint halo `DRONE_HALO_SIZE`). One formation melts into the
    next over the first second of its slot. The whole cycle is exactly 24 s and repeats identically.
  - **The ship, heart and arch are drawn in a vertical plane that faces the camera.** The renderer hands the camera's right
    vector to `setDroneViewRight` every frame, so the show reads at all four camera rotations and mid-turn. The rings are flat
    above the landmark and need no facing. A pale light column and a soft pool on the roof tie the show to the landmark.
  - The drones lift off the landmark's roof while the show arrives and settle at the end; a launch-pad ring glows on the ground
    while it is announced, and a firework finale bursts over the nearest bay (or the roof) in the last 18% of the live phase
    and at egress.
  - They stay within `DRONE_MAX_RANGE = 6` tiles of the landmark and fly at least `DRONE_MIN_CLEARANCE = 0.9` above its
    measured roof. The landmark's own roof is measured, and the footprint padded by 4 tiles is measured too: the show is lifted
    by half of how far a taller neighbour stands above it (`droneRoofHeight`, `DRONE_NEIGHBOUR_ROOF_WEIGHT = 0.5`). Roofs are
    measured up to height 24 by triangle, once per show (at most 6 tries), into a one-tile roof grid (`scanRoofGrid`). Each
    frame `steerDroneShow` lifts the whole show just enough to clear the roofs under its drones (capped by
    `DRONE_MAX_LIFT = 3.5`, eased quickly up and slowly down); when the cap is hit it slides the formation up to 1.5 tiles
    onto open ground (with hysteresis, staying within `DRONE_MAX_RANGE`), and a drone still under a roof steps sideways to the
    nearest open air or rises onto the roof, so no drone is ever inside a tower.
  - **Only the show nearest to the camera is drawn.** With several at once the others lose their drones, launch ring and
    finale too. The flown show keeps the sky until another is at least 15% and 1 tile closer (`pickFlownDroneShow`), so two
    near-equidistant shows do not swap as the camera moves; a finished show never holds the sky against a running one.
  - Sprite budget: a drone show is 480 additive sprites plus 2 alpha sprites (the light column and roof pool). A regatta now
    adds about 110 to 210 additive sprites (racing-line dots, the gate, 5 per buoy) and up to 33 alpha pennants. The old
    "worst frame: 696 additive" figure no longer holds; the heaviest-frame test (drone finale, harbor fireworks and a regatta
    egress in view) still keeps under the 1,500 additive and 700 alpha caps.

## Regatta on screen

- Boats are **instances on the existing sailboat mesh** in `boats.ts` (`dynamic-sailboats`, same geometry, material and
  wakes as the ambient fleet), in 8 `REGATTA_TINTS` colours. No new `THREE.Mesh` is added.
- Hand-off: each `EventFx` owns a regatta feed (`createRegattaFeed`) that it refills every update; the fleet draws every live
  feed, keyed on a global sequence stamp, not on the clock or the call order. A feed that stops updating, or whose `EventFx`
  is disposed, goes quiet after 3 fleet updates, so a finished race never leaves boats behind. One feed carries up to
  `MAX_REGATTA_RACES = 2` races (two visible regattas get 16 boats; a third gets none).
- Race boats are 1.5x larger than the ambient fleet, with a little size variation, and leave longer, stronger wakes. They leave
  `course[0]` on lanes 0.16 tile apart (at most `REGATTA_MAX_OFFSET` off the line, so the fleet is a visible line about 1.1
  tiles wide and no hulls overlap), follow the loop, heel with a clamp of
  `REGATTA_MAX_HEEL = 0.35`, and turn through the marks with an eased heading (no snap at a buoy). The winner crosses the line
  at 0.86 of the race, the rivals between 0.90 and 1.00.
- Course: at each mark (at most 24) a buoy (lit float, mast, lamp and pennant) with a turning ring around it; a lit start/finish
  gate at `course[0]` (two posts, a light line on the water and 9 pennants of bunting); a faint dotted racing line with a
  light running in the race direction; a starting-gun salute, then fireworks at the finish and at egress.

## Parades and plazas

A parade route may now cross pedestrian streets and town or market squares (`isParadePlazaTile`); with a plaza within 6
tiles of the start the route is steered through it. Plaza tiles get no street surge, because tourism only loads drivable
roads. The three `parade_float` units follow the route polyline (`stepParadeFloat`, tagged `lineId = 'parade:<id>'`),
spaced 2.5 tiles apart, and are removed when the parade ends; festival floats keep their own wandering. The renderer eases the
floats' heading round the dog-legs where a route enters a plaza.

## How to see it

```js
const d = window.__isoDebug;
d.loadShowcase();
d.triggerSpectacle('regatta', x, y);      // { ok: true, event } or { ok: false, reason }; spends gold like the button
d.triggerSpectacle('drone_show', x, y);   // refuses by day: set a night time first with d.setDayTime(t)
d.focusTile(x, y, 1.2);
d.freezeTime(10);                          // a repeatable frame (d.freezeTime(null) releases it)
```

Build two Marina Berths with a Yacht Club (see beach-pier-marina.md), set the season to Summer and wait for the
free regatta. `d.startCityEvent(kind, x, y)` still starts the older kinds.

## Tests

- `spectacles.test.ts`: course shape (4 to 6 marks, all navigable water; none with no water; deterministic), the drone landmark
  and `isNight`, the deterministic winner from the event id, `spectacleOnly` events paying nothing versus the small bonus of a
  player-hosted regatta or drone show, cost deduction and `trigger: 'player'`, the refusals (no water, drone show by day, no
  landmark, cooldown within 12 ticks, not enough gold) each leaving gold unchanged, `spectacleAvailability` matching the
  trigger, the once-per-`paceYear` Summer regatta with 2 berths and not with 1, plaza parade routes (12 to 30 tiles, no street
  surge on plaza tiles), parade floats following their route and vanishing at the end, a save/load mid-parade leaving no stale
  street surge, and the City Hall row with its four buttons and plain disabled reasons.
- `spectacleFx.test.ts`: race poses (start line, forward-only laps, on the polyline, heel clamp, eased turn at a mark, winner
  first), boats waiting on the line before the race and home after it, no new meshes, boats riding the shared sail mesh and
  appearing and leaving in the real `DynamicLayer3D` update order and in either order, two event layers not clobbering each
  other, two regattas versus three, drones within 6 tiles and above the roof (and above a taller neighbour within 4 tiles),
  the 6 s formation cycle, the show only at night, exactly 2 sprites per drone, the nearest-show-only clamp and its hysteresis, roof-grid steering and the lift cap, the sprite
  budget in the heaviest frame, determinism, a player-started harbor fireworks drawing exactly like the New Year one, and
  parade floats easing round plaza dog-legs.
- `eventFx.test.ts`, `seasonalSpectacles.test.ts`, `seasonProps.test.ts`, `cityEvents.test.ts` still pass.

## Known limits

- **Spectacles are not saved** (like parades). A season regatta's once-a-year flag is not saved either, so **reloading in the
  middle of Summer can start a second free regatta that year**. Cosmetic: it pays nothing.
- A hosted regatta needs a berth or dock; only the free Summer regatta may fall back to the hinted shore. A regatta's `venue`
  is the dock or other harbor structure it starts at, `marina_berth` for a berth, or `none` for open water (the City Hall card
  says "Open water"). The berth scan is skipped while the waterfront census shows fewer than 2 berths.
- A hosted parade's floats are the simulated `parade_float` units (`lineId` `parade:<event id>`). While any exist, `eventFx`
  draws only the confetti and lamps of its procedural train, never a second float; the street festival's own float count and
  its end-of-festival clean-up ignore them (tests: `spectacleFx`, `spectacles`).
- Boat lane offsets turn with the same eased, mitred heading as the bow (`regattaBoatPoseOn`), so position is continuous
  through a mark (`regattaMarks.test.ts`). A residual of about 0.05 tile per sampled step passes a buoy along the bow, under
  half a frame of travel; replacing the sampling in `smoothHeading` with a chord would remove it.
- Checked by eye in a night capture (zoom 1.2 to 1.8): the show reads as round lights in clear shapes, and faces the camera at
  rotations 0, 1 and 3.
- **Visual QA (2026-12-26, Chrome Metal on `:5190`, `feat/player-tools-camera-ux`):** Triggered a live nighttime `drone_show` (`phase: 'live'`) beside the tallest Age III downtown skyline cluster and inspected all **4 camera rotations (`0, 1, 2, 3`)** at `zoom = 1.35`, `dayTime = 0.95`. Confirmed the twin-ring formation stays oriented to the camera and clears every tall tower roof cleanly with zero drones clipped inside buildings at any rotation.
