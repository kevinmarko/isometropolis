# transit (AD9)

How transit lines look and move: the service model, rolling stock, track, catenary, tramways, el-rail ramps, the 3D line overlay and the underground view. Art direction and the audit: `docs/art-direction/ad9_transit.md`.

## Service model (`render3d/dynamic/transitService.ts`, pure)

- `planLineRoute(line, tiles)`: the drawn route of a non-ferry line. Keeps the longest run of the path whose steps are neighbours or whose straight chord stays on running tiles (a failed routing segment no longer becomes a straight line through buildings; sparse waypoint paths from old saves still work). Trims endpoint tiles the mode cannot run on (station, depot, town hall), so vehicles terminate on the track or kerb beside them. Returns stop indices: rail / el-rail stop on tiles that are or touch a `train_station` / `grand_central`; buses at `line.stops`, `hasBusStop` and manual bus stops; trams at `line.stops` and manual tram stops; freight and ferries only at the termini. No path, no route: the line puts no vehicles on the map.
- `buildServiceProfile(stops, TRANSIT_MODE_SPECS[mode])` / `sampleServiceProfile(profile, t, out)`: out-and-back timetable with trapezoidal accel / brake legs, a dwell at each stop and a terminus dwell, sampled allocation-free (binary search over phases). `out.dir` turns half way through a terminus dwell.
- Fleets: vehicle `v` of a line samples at `t + phase + (base + v) / slots * cycle`. Lines with the same mode, endpoints and route length share one timetable (`routeKey`), so e.g. an auto el-rail line and a custom line on the same viaduct are spaced across their combined fleet.
- `transitLineColor(line)`: `line.color` when it is `#rrggbb`, else `TRANSIT_MODE_PALETTE[mode][hash(id) % n]`. Used by vehicle livery, line cards, the 3D overlay and the underground view.
- `consistFor(mode, articulatedBus, maxLen)`: cars front-first with offsets from the consist centre. Rail: `train_loco`, 3 × `train_coach`, `train_cab` (flipped). El-rail: `emu_cab`, 2 × `emu_car`, `emu_cab` (flipped). Freight: `freight_loco` + 5 wagons (container / tank / hopper, fixed tints). Tram: two `tram` sections back to back. Bus: `bus` (+ `bus_trailer` when fleet >= 3 or overcrowded). Middle cars are dropped to fit short routes.

## Moving fleet (`dynamic/transit.ts`)

- Splines are rebuilt when the state, tiles, `renderDirtyVersion` or line count change; profiles, consists and route keys are built then, nothing per frame.
- Trains and trams keep their orientation (push-pull / double-ended) and run right-hand: lateral `dir * RAIL_TRACK_OFFSET * railTrackFactorAt(...)` (`TRAM_TRACK_OFFSET` for trams), faded to the centreline over the last 0.9 tile at each terminus (`TERMINUS_CROSSOVER`). Buses keep the right-hand lane offset, faded the same way before they turn. Ferries turn and skip wakes while docked.
- Rail cars ride `railHeadLiftAt` above the deck / surface and, on el-rail ramps, pitch from two height samples 0.12 either side of the car centre.
- Live train / tram / bus `UnitAgent`s with a `lineId` take that line's colour; trains are a loco + coach + cab (freight: loco + tank + container).
- Night trails start at the leading end of the consist.

## Track and wires (`roads/railGeom.ts`, `roads/railTrack.ts`)

- Constants shared with the vehicles: `RAIL_TRACK_OFFSET` 0.125, `RAIL_GAUGE_HALF` 0.058, `RAIL_HEAD_Y` 0.05 (0.028 on level crossings), `RAIL_WIRE_H` 0.19; trams `TRAM_TRACK_OFFSET` 0.105, `TRAM_GAUGE_HALF` 0.04, `TRAM_WIRE_H` 0.20.
- Double track (`isDoubleTrackTile`): rail_track, rail_bridge, road level crossings, el-rail decks (incl. ramps). Single track: portals, stations, depots, transit portals. `emitDoubleTrackAlong(ctx, pts, factor, wires, ballast)` lays ballast, sleepers (near-only), 4 rails and contact wires (near-only); `factor(u)` tapers the tracks into one on arms that lead to a single-track neighbour (`railEdgeFactor`). `railTrackFactorAt(tiles, x, z, dx, dz)` is the same taper for a vehicle, only along its direction of travel (a station beside a through line does not pinch it).
- `emitCatenaryPortal`: two masts and a headspan beam with droppers, near-only. Main line: every other two-ended track tile. Viaduct: every other tile on the parapets. Ramps: mid-ramp on alternate tiles.
- `nearOnly(batch, fn)` redirects a batch to its near LOD child (see `docs/features/perf-internals.md`).

## Street tramway (`roads/tramway.ts`)

`evaluateCitySystems` stamps `Tile.tramRouteMask` (N=1, E=2, S=4, W=8; derived, not saved) on road tiles along tram line paths; it is part of the chunk signature, so tram line edits rebuild only the affected chunks. `emitTramwayTile` lays a grooved double track along the masked arms (straight, curved through the centre, or arms for tees) with contact wires and span-wire poles every other straight tile. `bus_tram` streets skip their old single track and catenary where a tram line runs.

## Where trains can go (`sim/railRouting.ts`)

Ground track and a viaduct are two levels, even on the same tile. A train changes level only on a ramp (along the ramp's axis), at a rail station, freight depot or transit portal, or where a viaduct end runs onto track with no room for a ramp (straight on, or turning off to one side). A viaduct crossing over track, or running beside it, is not a junction. Line building, free-roaming trains, the route inspector, the new-line preview and freight supply all search (tile, level) nodes. Stored line paths keep coordinates only; `railPathLevels` recovers the levels so a train under a viaduct is drawn on the ground.

## El-rail ramps (`sim/elRailRamps.ts`)

`ensureElRailRamps(tiles)` runs first in every `evaluateCitySystems` (so the el-rail tool, the showcase and loading a save all go through it) and returns changed tiles (marked dirty). A level el-rail deck tile whose neighbour along its axis is ground `rail_track` (or a level crossing) gets a ramp: 2 tiles on the ground side, else 2 tiles on the viaduct side when both stand on open ground and the viaduct continues behind them, else a 1-tile ramp (on the viaduct end for a crossing). A ramp is an `el_rail` `elevatedDeck` with `isRamp`, `rampConnectDir` (downhill), `rampLen` (1 | 2) and `rampStep` (0 = low end). Ramps whose viaduct has gone revert to plain track. Saved with the deck object, so old saves load unchanged and get ramps on their first evaluation.

Open ends: after every join has its ramp, a viaduct end with one viaduct neighbour and no track, crossing or rail building beside it ramps down on its own last tiles (two when they are open ground, straight, and leave a level tile before the next corner, junction or opposite open end; one steep tile on a straight line of 3 or 4). Lines of 1 or 2 tiles, and ends over a road, water or a building, stay raised, and the tool says so.

`elRailRampFraction` (smoothstep over the ramp length) drives `elRailRampHeightAt` in `roads/splines.ts`, which `getRoadDeckHeightAt` returns on ramp tiles for every layer. `emitElRailRampTile` (`roads/elevated.ts`) draws the sloped deck slab, brick retaining walls from the ground to the soffit, parapets fading to nothing near grade, and the track and wires on the slope. Road traffic ignores el-rail ramps.

### Building: Rail Track and Elevated Rail

Both sit side by side in the Transit flyout (Age II+).

| | Rail Track (`civ_rail`) | Elevated Rail (`civ_el_rail`) |
|---|---|---|
| Streets | level crossing (an expressway lifts over it) | passes over, no crossing |
| Ground rail | joins it | passes over it, or ramps down onto it at a line end |
| Water | rail bridge (Steel Truss on deep water) | shallow water only |
| Canals | blocked | passes over |
| Hills at elevation 3+ | tunnel / mountain track | climbs over on a smooth grade |
| Buildings | clears ordinary ones | refused |
| Elevated highway deck | passes under | refused (one deck per tile) |

Rail Track never rises over anything; the only sloped track is the ramp laid where it joins a viaduct. An Elevated Rail drag is all or nothing (`sim/elRailPlacement.ts`): one blocked tile, or too few resources, and nothing is built or charged; the message names the reason and the tile. Rail stations on the drag are left standing and the line connects to them. The lot under a new viaduct tile loses its zoning and trees, and cannot be zoned again while the viaduct stands.

The rule works both ways. Under a standing viaduct only the low works in `PASSES_OVER` can be placed, plus a subway station on a street or plaza sidewalk. `viaductBlocks` refuses every building (any footprint, wonders, rail stations, portals, depots, toll booths) in the cost preview and on apply, and zone growth, parcel merging and Spark Citizens leave those tiles alone. A ramp the fix-up laid over ground track is not a viaduct. Demolish on a viaduct tile that stands over a ground structure removes only the viaduct (the structure and its pipe stay); the next click removes what is underneath. If the shortened line then ramps down onto that tile's track, the ramp counts as the track.

### How track and viaducts are drawn

- Ground rail follows a graded height (`render/railGrade.ts`): at most 0.3 elevation levels per tile, level across the track, written into the terrain corners so the hills form embankments and cuttings beside it.
- A viaduct follows one smoothed profile (`render3d/roads/elRailProfile.ts`): at most half a level per tile, level over water, curved at corners. A ramp is a single eased incline from the ground track at its foot to the deck at its head.
- Where a street, track or channel runs the same way as the viaduct, the deck stands on columns at the tile corners; where it crosses, the tile has one wide arch.

## Stations

`buildTrainStation` (`buildings/civic.ts`) raises the platform and glass vault to the viaduct only when the adjacent rail is an el-rail deck; beside surface track it builds a ground platform at railhead height with a yellow edge line and the low canopy.

## 3D line overlay (`render3d/transitOverlay3d.ts`)

"Transit lines" button at the bottom of the World Overlays card (`ui/uxTooling.ts`, flag `ux.flags.transit`; the Line Builder also switches it on). `TransitLineOverlay3D` is created lazily in `main.ts`, one transparent depth-tested mesh (1 draw call), rebuilt while shown when the line signature or tiles change, or at most once a second on a render version change. `buildTransitOverlayGeometry(lines, tiles, mesh)` is pure apart from height sampling.

## Underground view (`render/undergroundRenderer.ts`)

Tunnel bores are neutral; each metro line is stroked in its colour (parallel lines side by side), with station roundels and 3-car trains on the metro service profile (cached per path array in a WeakMap).

## Tests

- `src/__tests__/transitAd9.test.ts` (fast): profile (dwell, speed limits, continuity, wrap, direction), headway separation, stop lists, projection, colours, consists, new models, double-track offsets and taper, near-only wires, tram centre paths, tram route stamping and track, station platform height, route trimming and gaps, fleet consists on the tracks and dwelling at a mid station, pathless lines, overlay geometry.
- `src/__tests__/elRailRamps.test.ts` (fast): tool placement inserts a ramp, load fixes direct joins, viaduct-side and crossing fallbacks, removal, height continuity, rendered slope and walls, train height and pitch on the ramp.

## Tuning

`TRANSIT_MODE_SPECS` (speeds, dwell), `TRANSIT_MODE_PALETTE`, `CAR_LENGTH`, `TERMINUS_CROSSOVER`, the railGeom constants, `TRANSIT_OVERLAY_*`.
