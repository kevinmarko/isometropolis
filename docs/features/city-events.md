# City events (games, concerts, parades, exhibitions)

The player asked for "events like football games, soccer games, concerts, parades and stuff, and they all create
their own issues and bottlenecks". Events draw a crowd; a crowd needs streets, a station or garages, police and a
hospital. A venue that has them earns gold. One that has not jams the district and tells the player why.

Code: `src/sim/events.ts` (sim), `src/sim/tourism.ts` (road and transit surge), `src/ui/eventsView.ts` (HUD banner, City
Hall section, venue inspector), tests in `src/__tests__/cityEvents.test.ts`.

## What the player sees

- **Chronicle and news ticker:** "Friday night football at Grand Stadium: 18,000 fans expected", a warning the moment a
  problem appears ("Gridlock as 18,000 fans leave Grand Stadium. Build a Metro or Train station within 7 tiles..."), and a
  result line when it ends ("went off smoothly: ... +54 gold" or "+23 gold, but ...").
- **HUD banner** (top right, beside the minimap column, so it stays off the map) while an event is announced, arriving, live
  or leaving: kind icon, title, phase and the worst problem. Click it to centre the map; the x button hides it until the
  next event starts. It turns amber / red with the problem's severity.
- **Venue inspector:** the stadium / arena / opera house / amphitheater card now lists the running event with its
  problems and what to build, or "Next event in about N ticks".
- **City Hall > Events:** every event that is not over, with a phase bar, the crowd, each problem with a "What to do"
  line and a "Show on map" button, then the venues' next events.
- **Streets and transit:** the old "event surge" is now this system. Roads near the venue get `eventSurgeLoad` (the traffic
  solver and the road inspector already read it) and transit lines near it get extra riders, worst while the crowd
  leaves.

## Event kinds and phases

| Kind | Where | Notes |
|---|---|---|
| `football_game`, `soccer_match` | stadium, arena | the stadium mostly plays sports |
| `concert` | opera house, amphitheater, arena (and now and then the stadium) | |
| `parade` | starts on a road beside a town hall / city hall / plaza / museum / cathedral | follows a route of 12-30 connected road tiles (`event.route`), closes them while it marches |
| `parade` with `theme: 'pride'` | hosted from City Hall, or once at the start of each Summer in a city with a gay bar | as a parade, setting off beside a gay bar; rainbow bunting and floats (`pride-and-400-buildings.md`) |
| `exhibition` | museum class venues (museum, art museum, natural history museum) | small crowd, no road surge |
| `regatta` | a marina berth, dock or other harbor structure (the start of its water course) | 8 boats race a 4-6 mark course (`event.course`, winner `event.winner`); 5 ticks live. The player hosts one, or one runs free each Summer. No venue schedule, not saved. See [civic-spectacles.md](civic-spectacles.md) |
| `drone_show` | a wonder, opera house, stadium, Sky Needle or town hall | night only, 240 drones in four formations over the landmark; 5 ticks live. No venue schedule, not saved. See [civic-spectacles.md](civic-spectacles.md) |

Hosting a parade, regatta, harbor fireworks or drone show from City Hall, the Summer regatta, the regatta course and the
drone show are described in [civic-spectacles.md](civic-spectacles.md); regattas and drone shows are transient and not saved,
like parades.

Phases (`CityEventPhase`): `announced` (2 ticks) -> `arriving` (2) -> `live` (3; parade 4+ by route length; exhibition 5) ->
`egress` (2) -> `done`. A finished event stays in `ctx.events` for `EVENT_DONE_LINGER_SEC` (4 s) so the renderer can fade
lights and crowds. The load on streets and transit is 0 / 0.5 / 0.25 / 1 of the peak in those phases, so the egress is
the worst moment.

A venue seen for the first time on an evening (or in a festival) opens with the game already arriving; by day its first
game is announced on the next tick. After a game a venue rests `VENUE_COOLDOWN_TICKS` (18) plus up to 13 ticks. At most
`MAX_BIG_EVENTS` (2) events other than exhibitions run at once.

## Crowd size

`planAttendance`: the venue's capacity (`eventCapacity`: stadium 24,000, arena 14,000, amphitheater 6,500, opera house 2,600,
museums 1,200-1,800) times a fill from city population, transit access and a little hash jitter, capped by
`max(400, population * 120)`. A parade draws up to 8,000 (`population * 40`).

## Problems (`CityEventIssue`)

All computed in `computeEventIssues` (pure, tested) from `assessVenueAccess` (what serves the venue within 10 tiles) and the
venue's police / fire cover:

| Issue | When | Fix it says |
|---|---|---|
| gridlock (`traffic`) | arriving or leaving, `trafficPain >= 0.45` where pain = crowd x (1.25 - 0.5 road - 0.45 transit - 0.2 parking) | Metro or Train station within 7 tiles, wider avenues |
| no parking (`traffic`) | fewer than half the garages the crowd needs within 6 tiles | Parking Garage within 6 tiles |
| `transit` | a line near the venue is packed, or no station / line serves a big crowd | second line / station upgrade, Metro or Train station, bus stops |
| pickpockets (`crime`) | police strength under 40% at the venue | Police Precinct within 12 tiles |
| `medical` | a crowd of 70%+ and no hospital within 10 tiles | Hospital |
| `fire_risk` | a crowd of 60%+ and no fire cover | Fire Station |
| `noise` / `litter` | 6+ houses within 5 tiles, loud events / sports | Parks, keep housing away |

A parade has its own: the street tiles it closes (worse the fewer parallel roads) and pickpockets on the route.

`CityEvent.issues` is sorted worst first (severity 5..100). Other systems (happiness) can read `ctx.events` and these
issues.

Unpoliced events can also start an ordinary `crime` incident (`incidents.startIncident`) at a shop within 8 tiles, at
most one per 6 ticks per event, chosen from a hash of the tick (no `ctx.rng`). Tile `crimeRisk` is not touched: it feeds
the city-wide crime figure and the nightlife damping and would stick.

Payout (`eventPayout`) when an event ends: `(4 + attendance / 400) * (0.4 + 0.8 * serviceScore)` gold (parade 260, exhibition
150 per head), where the service score is road, transit, parking and police.

## One source of truth (no double counting)

The old stadium / opera house "event surge" cycle in `tourism.ts` is gone for the chosen civ:

- Each sports / music venue's saved entry in `civ.tourism.activeEventSurges` (`EventSurgeVenue`) now carries the event:
  `eventKind`, `eventPhase`, `eventPhaseLen`, `eventStartTick`, `eventAttendance`, `eventFill`. The legacy `phase`
  (`idle` / `event` / `post_event_surge`) and `ticksRemaining` are derived from it (while idle, `ticksRemaining` is the
  cooldown).
- `prepareEventSurgesForCitySystems` calls `advanceVenueEvent` (the schedule) and `venueSurgeLoads` (road load and
  transit boost) for each venue, then applies the usual falloff to the roads and the ridership boost to the lines. The
  road load grows with the crowd and with `trafficPain`, and never reads police or fire cover (so a loaded game gives the
  same numbers as the original).
- `stepEventsTick` (after the city systems, once per world tick) rebuilds `ctx.events` from those entries, adds issues,
  the chronicle lines, the crime incidents and the payout.
- Because the schedule is in the saved tourism report, a game saved mid-event carries on after loading (the `ctx.events`
  records are rebuilt on the next tick, with the same ids). Exhibitions and spectacles remain transient.
- **Active parades persist across save/load** (`savedParades` in `WorldSnapshot` and compact saves, sanitized on restore):
  parades keep their `id`, `phase`, `phaseTicksLeft`, `route`, `parade_float` units, and `eventSurgeLoad`, and are
  excluded from `pendingSpectacleRefunds` so saving mid-parade neither drops the route surge nor double-refunds the fee.
  When the restored parade ends, `eventSurgeLoad` clears cleanly back to 0.
- **Visible rival festivals & parades:** alive rival civs with `population >= 45` periodically host deterministic
  festival parades or civic festivals (capped at 2 active, zero unit-cap cost, zero rival crime spawns, zero player
  chronicle spam). They render in 3D via `EventFx` when the camera pans nearby and announce once in `rivalNews`.
- Parades hand their road closures to a single shared pass (`paradeRoadLoads`), so tourism clears and rebuilds them
  every tick across player and rival cities.

## Crisis switch

No existing crisis kind fits, so the master switch of relaxed mode is used (as `tourism.ts` always did for the road
surge): with it off the crowds, announcements and gold stay, the road surge is capped at 12, and no issues or crime
incidents are produced.

## API

`startCityEvent(ctx, kind, tile)` starts an event now (debug handle, tests). For a sports / music kind, `tile` is the venue
(its schedule entry is written); for `parade` a road tile where the route starts; for `exhibition` a museum. Returns the
`CityEvent`, or null. Other exports: `stepEventsTick`, `stepEventsRealtime`, `advanceVenueEvent`, `venueSurgeLoads`,
`paradeRoadLoads`, `buildParadeRoute`, `assessVenueAccess`, `computeEventIssues`, `trafficPain`, `planAttendance`,
`eventPayout`, `eventAtTile`, `isEventVenue`, `EVENT_KIND_INFO`, `EVENT_PHASE_LABEL`.

## Tests

`src/__tests__/cityEvents.test.ts` (in `HEAVY_TESTS`, ~13 s): phase progression, attendance caps, gridlock only when
under-served (pure and in a town), parade routes, the crisis switch, rivals, cooldowns and the cap, determinism, saving
mid-event, exhibitions, news and views. Existing wave 4 tests that assumed an always-on stadium cycle were adjusted:
the invariant helper accepts every sports / music venue, T5-07 waits for the crowd to arrive, and the F10 regression
waits out the cooldown.
