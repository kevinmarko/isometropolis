# Beaches, boardwalks, arcade piers and marinas

The player can now paint a sandy beach along any shore, line it with a boardwalk, build an arcade pier out over the water
and moor leisure sailboats at a marina berth beside a yacht club. A waterfront with enough beach earns gold every tick,
lifts the Entertainment need of the citizens, and in summer fills with umbrellas, towels and a lifeguard stand.

Code: `src/sim/waterfront.ts` (rules, scoring, summary), `src/ui/waterfrontInspector.ts` (inspector card),
`src/render3d/buildings/waterfrontBuildings.ts` and `src/render3d/buildings/beachLife.ts` (3D), the over-water placement
branch in `canPlaceMultiTileAt` (`src/sim/engine.ts`), and the Paint Beach tool in the same file. Tests:
`src/__tests__/waterfront.test.ts`, `src/__tests__/waterfrontBuildings3d.test.ts`, `src/__tests__/overWaterPlacement.test.ts`.
Plan: `docs/plans/2026-12-19-living-waterfronts-nature-civic-life.md`. The four piece types are appended to
`PACKED_STRUCTURES` (`src/types.ts`) so old saves keep their numbering.

## Tool and pieces

| Item | Size | Cost (wood / stone / gold) | Era | Rule |
|---|---|---|---|---|
| Paint Beach (`paint_beach`) | brush | 1 gold per painted tile | all | See below |
| `shore_boardwalk` (Shore Boardwalk) | 1x1 | 2 / 1 / 3 | II+ | Dry land within 2 tiles of water. Drag it: a drag places a line, and invalid tiles in the drag are skipped. |
| `arcade_pier` (Arcade Pier) | 2x1 | 8 / 6 / 20 | II+ | Half on shore, half over shallow water. Needs power. |
| `marina_berth` (Marina Berth) | 2x1 | 6 / 6 / 16 | II+ | Half on shore, half over shallow water. |
| `yacht_club` (Yacht Club) | 2x1 | 8 / 10 / 26 | III+ | Land only. Needs power. |

Toolbar decrees: `civ_shore_boardwalk` (`dragLine`), `civ_arcade_pier`, `civ_marina_berth`, `civ_yacht_club`.

### Paint Beach

`paintBeach` wraps the sculpt brush's `beach` mode (`applySculptBrush`): land within three tiles of water turns to sand and
the shallows beside the shore fill in. It never touches roads, buildings, bridges, lava, wonders or deep water. The engine
charges 1 gold per tile that actually changed (it stops when the gold runs out; free with unlimited mana), marks only those
tiles dirty and recalculates territory afterwards. Refusals in plain words: "Need 1 gold per tile to paint a beach.", "There
is no shore to paint here: aim the brush where land meets shallow water.", "Buildings, roads and deep water are in the way
here, and the beach brush leaves them alone."
It also leaves two things alone (the engine passes the painting civ's id), and counts a refusal only for tiles the stroke would actually have turned to sand (so an inland stroke beside a rival just says there is no shore to paint): tiles another civ owns ("This shore belongs to
another civilization, so the beach brush leaves it alone.") and shallow tiles whose filling would cut a dock, port or berth
off from open water, using the same flood-fill rule piers and berths follow ("Filling this water would cut a dock or port
off from the sea, so the beach brush leaves it open."). Tiles you own or nobody owns are painted as before, including the
sculpt-brush convention of clearing a resource node under new sand. The preview shows "Paint Beach (N gold at most)".

## Over-water placement

Only `arcade_pier` and `marina_berth` may stand partly over water. In `canPlaceMultiTileAt` every footprint cell must be
either **shallow open water** (sea level, water terrain, nothing built on it) or **flat shore land at elevation 1**; deep
water, bridges and docks are refused, and the origin tile may itself be water. All other pieces keep the normal land rule.

On top of that `waterfrontPlacementVeto` gives plain refusals (no trailing full stop; the engine appends " (x, y)."):

| Piece | Refusal |
|---|---|
| Boardwalk away from water | "Build boardwalks within 2 tiles of the water" |
| Boardwalk on water | "Boardwalks go on dry land beside the water" |
| Pier with no end over water | "Build piers so at least one end reaches out over the water" |
| Pier with nothing at its foot | "Link the pier to a boardwalk or road on the shore" (a Shore Boardwalk or any road-like tile touching the footprint, including bridges, roundabouts, pedestrian streets and highway ramps) |
| Berth with no end over water | "Moor berths so at least one end is over the water" |
| Berth with nothing to rest on | "Berths need to touch the shore, a boardwalk or a yacht club" |
| Pier or berth that cuts a port or marina berth off | "This would block the shipping channel to a port or marina berth" |

### Channel-cut rule

A pier or berth may never close a port's way out to sea. `cutsPortChannel` is a bounded local flood fill, not a map scan:
a window of 18 tiles around the site is searched for ports (dock, cargo seaport, cargo quay, cruise terminal, cruise pier;
the nearest 6 are checked; ferry terminals and water taxi landings are checked too, the nearest 3 of them as a separate allowance, and a
landing only counts as open if water that shares an edge with it stays connected to the sea). For each, the navigable water reachable from its waterline (4-connected, like the ship
pathfinder) is flooded once as it is and once with the new footprint closed. "Open" means the flood reaches the window
edge or fills 900 tiles. A port that was open and is closed afterwards counts as cut; a landlocked pond is ignored; a route
that stays open another way is allowed. Limit: judged by the window only, so it can miss a cut more than about 18 tiles
away (it never invents one).

## Leisure score, income and wellbeing

A **waterfront** is every piece of one civ that links to the next within `WATERFRONT_LINK_GAP = 2` tiles (touching, or one
tile between), the same box-gap rule as the seaport. Per waterfront:

- Beach: the civ's own sand (terrain `sand`, above sea level) within `BEACH_REACH = 3` tiles of any piece, counting only
  tiles with nothing built or a Shore Boardwalk on them. Sand under a `beach_boardwalk` park is left out (that park already
  earns `beachWellbeing`, so counting it would pay twice), and sand in reach of two waterfronts goes to the nearer one.
  Capped at `BEACH_FULL = 12`. Sand the civ does not own counts for nothing.
- **Leisure score** (`waterfrontLeisureScore`) = `min(12, sand) + 2 * min(10, boardwalks) + 10 * piers + 6 * berths + 8 * clubs`.
- **Arcade income** per tick = `1.5 * piers * min(1, sandTiles / 12)` gold. It is credited to the treasury in `civAi.ts`
  (`baseNetGold`), once per tick, not inside the city pass.
- **Wellbeing** = `min(6, leisureScore / 10)` summed over the civ, added to the Entertainment (`fun`) need in `happiness.ts` (at
  most +8). It never reads or writes `civ.beachWellbeing`.

What counts:

| Piece | Counts when |
|---|---|
| Boardwalk | finished, not blockaded, at 45% health or more, not on fire, not plagued |
| Arcade pier | the same, **and powered, and a Shore Boardwalk or road-like tile touches its foot**. Dark piers, piers with no foot and piers under construction are listed separately and earn nothing. |
| Yacht club | the same, and powered |
| Marina berth | finished and healthy, **and an operating yacht club within the link gap**. Otherwise it is an idle berth and gets no boats. |

The summary on `civ.waterfront` (`leisureScore`, `arcadeIncome`, `berths`, `wellbeing`) is derived every city pass and never
saved. `listBerthTiles(tiles, civId)` returns one water-side tile per operating berth; the summer regatta starts from it
(see `docs/features/civic-spectacles.md`).

## Inspector card

Clicking any waterfront piece shows "Beach Waterfront" with the leisure score and rows for the beach ("n of 12 sand tiles
for full income"), boardwalks, piers earning, yacht club, berths in use, "Arcade income +x.xx gold per tick" and citizen
wellbeing. The hint says what to do next, first match wins:

1. dark pier: "Connect power to the Arcade Pier so its games and rides light up."
2. dark club: "Connect power to the Yacht Club so it can open the marina berths."
3. pier with no foot: "Put a Shore Boardwalk or a road at the shore end of the Arcade Pier so visitors can walk onto it."
4. pier being built: "Finish building your Arcade Pier; it earns once it is open and powered."
5. no pier: "Build an Arcade Pier out over the water, beside a Shore Boardwalk, to earn leisure income."
6. no boardwalk: "Drag a Shore Boardwalk along the beach to bring visitors to the pier."
7. under 12 sand: "Paint N more beach tiles beside the waterfront for the pier to earn in full."
8. no club: "Build a Yacht Club on the shore to open Marina Berths."
9. idle berths only: "Move the Marina Berths to within 2 tiles of the Yacht Club (or finish building them) so boats can moor."
10. no berth: "Add a Marina Berth over the water beside the Yacht Club for leisure sailboats and regattas."
11. otherwise: "The waterfront is thriving. More piers, berths and boardwalks raise the leisure score further."

## What it looks like (3D)

Vertex-colour merged batches only; fine props are `detail()`; glow only when the lot is lit and not boarded up.

- **Over-water pieces** (`arcade_pier`, `marina_berth`) classify each footprint cell from its tile. A land cell gets a flush
  plank apron at the shore's height; a water cell gets a deck on pilings that stand on the seabed, or a pontoon on the
  water surface. Nothing is ever drawn below the surface over a land cell. **The sea end faces the water, not the player's
  rotation** (the 2x1 / 1x2 footprint swap is honoured; with water at both ends the lot's own facing breaks the tie).
- **Arcade pier:** plank deck with seams and rails, neon arcade hall with a lit "ARCADE" marquee, "PIER" gate arch, a Ferris
  wheel and a small coaster loop (both near-only; the wheel keeps a one-box far stand-in), a seaward beacon, lamps, benches.
- **Marina berth:** landing stage, berth office, gangway to a floating spine pontoon with three finger slips, 1 to 3 moored
  craft (one more when open water lies right beyond the sea end), fenders and a red channel marker. With no water under its
  seaward cell it draws a boat yard with craft on cradles instead.
- **Yacht club:** two-storey clapboard hall facing the water (else the street), plank terrace with parasols, signal mast and
  burgee, boat shed, dinghies, kayak rack and a sand strip.
- **Shore boardwalk:** faces the nearest water (searched 3 tiles), cedar planks with a rope-and-post rail (gap where a spur
  leaves), bollard lamps, bench, bin, planters and a snack kiosk. Spur planks run to the tile edge toward a linked pier,
  berth, club, boardwalk or beach-boardwalk park.
- **Triangle budget:** every piece in every case stays within the civic marina's median plus 25%; the far LOD is at most 55% of
  near (35% for the boardwalk).
- **No decay clutter:** `arcade_pier` and `marina_berth` are in `WATERFRONT_NO_DECAY_ACCENTS` (`buildings3d.ts`), so a damaged
  or abandoned one never gets rubble and weeds floating on its water cell.
- **Scorched lots:** a burning piece counts as boarded up: neon, lamps and beach props switch off, and the generic ember
  glow is skipped for the pier and berth (it would float over water). The boardwalk and club keep their embers.
- **Beams:** rails, wheel bars and the gangway drop sides that face down past `BEAM_DOWN_CUTOFF = -0.9` (the camera sits at a
  fixed 30 degrees, so only faces below about -0.87 are never seen); anything flatter is kept so no see-through slivers show.

### Summer beach life (`beachLife.ts`)

Boardwalk and club lots gain props **only when `lot.season === 'Summer'`**. The count is `min(24, round(1.5 * sandTiles))`
(`BEACH_PROP_CAP = 24`), also capped by the slots in the sand strip; `sandTiles` is the sand around the footprint
(`countSandTiles`, one tile ring). The first prop is a lifeguard stand once there are at least 6, then umbrellas, striped
towels and loungers in a repeating run. All are `detail()`, never emissive, deterministic from the tile, and none are drawn on
an abandoned, damaged or burning lot.

## How to see it

```js
const d = window.__isoDebug;
d.loadShowcase();
d.setStructure('shore_boardwalk', x, y);   // finished, powered stamp; rules and cost skipped
d.setStructure('arcade_pier', x2, y2);     // put one end on a water tile to see the pilings
d.setStructure('yacht_club', x3, y3);
d.setStructure('marina_berth', x4, y4);
d.focusTile(x, y, 2);
d.getState().getChosenCiv().waterfront;     // { leisureScore, arcadeIncome, berths, wellbeing }
```

Summer props need the season to be Summer; for the night glow use `d.setDayTime(t)` with a night-time `t`. Click a piece for the card.

## Tests

- `waterfront.test.ts`: every veto text (boardwalk inland and on water, pier without a foot or water, berth without shore),
  the channel rule (blocked, another route allowed, a channel with no port on it), `paintBeach` protection and budget,
  the score formula and wellbeing cap, link gap edges, power and foot rules, idle berths and club distance, beach not
  double-counted with beach parks or other civs' sand, two waterfronts splitting shared sand, the exact inspector hint per
  state, `listBerthTiles`, and the census walk counter.
- `waterfrontBuildings3d.test.ts`: all four pieces x 4 rotations x water at first / second / both / no cell: nothing under
  land, pilings reach the seabed, deck level with the shore, night glow only when lit (and off for unpowered, damaged,
  abandoned and burning), far LOD, no down-facing triangles, triangle budget, the Ferris wheel being near-only, summer
  props appearing and winter / spring / autumn giving none, prop cap and scaling, and no embers on a burning pier or berth.
- `overWaterPlacement.test.ts`: the engine's over-water cell rule for the pier and berth.
- `render3d_e2e_matrix.test.ts` includes all four piece types.

## AI civs

Computer civs build seaside fronts (`stepAiLeisureBuild` in `src/sim/civAi.ts`): Shore Boardwalks first, then an Arcade Pier
(needs power), then a Yacht Club and a Marina Berth from Age III. Piers and berths must pass `waterfrontPlacementVeto` and keep
clear of docks and ferry or water taxi landings. They share the reserve rate limits and gold reserve (see nature-reserves.md).
The AI does not paint beaches yet.

## Known limits

- **Beach counting cost:** each pass reads about 50 to 60 tiles per piece with no early exit, so hundreds of boardwalk pieces
  cost thousands of tile reads per city pass. The piece list itself is cached (rewalked only when `structureDirtyVersion`
  moves, the grid changes, or every 8 ticks). Capping or caching the sand count by `structureDirtyVersion` is the obvious fix.
- **Tie-break:** the inspector re-collects neighbouring pieces in a window, so on an exact tie in shared sand it can show a
  split that differs by one tile from the per-tick summary.
- The channel check is local (about 18 tiles), see above.
- Pieces written straight into the tile grid with no `markTileDirty` are seen on the next 8-tick rewalk.
- The sea end follows the water, not the player's rotation.
- A pier at the edge of the power grid may show "connect power" by design.
- `buildProgress < 80` is a magic number duplicated in the waterfront code.
- **Visual QA (2026-12-26, Chrome Metal on `:5190`, `feat/player-tools-camera-ux`):** Inspected in Summer day & night with a perpendicular `marina_berth` (`1x2` spanning sand elev 1 + water elev 0), `arcade_pier`, `yacht_club`, and `shore_boardwalk` placed on both sand and grass. Confirmed the ~40° stepped timber gangway and side rails align cleanly from the `MARINA` arch deck down to the floating pontoon, pier/berth pilings reach the seabed, and the boardwalk's own sand pad sits cleanly on grass with Summer props and zero z-fighting.
