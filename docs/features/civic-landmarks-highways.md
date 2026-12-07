# Civic buildings, landmarks and highway gameplay

Seven new buildable structures, plus one fix that makes elevated highways count as regional motorway links.
Requested as "add more civic buildings, landmarks, and highways to the gameplay".

## What already existed (highways)

Highways were already in the game before this round:

- **Tools.** The Roads & Highways flyout has El-Hwy 2×, Hwy Ramp, T-Interchange 3×3 and Cloverleaf 4×4 (all Age II+), plus the "Highway" and "El-Hwy" road styles (Age II+).
- **Traffic.** `trafficSolver.ts` routes cars onto highway decks, gives them a capacity of 75 against 32 for a street, and records a `highway` commute mode.
- **AI.** AI civs from Age II upgrade their busiest arterials to surface expressways.

This round fixes the one gap in that system and adds a building that earns from highway traffic.

## New structures

| Structure | Tool / button | Size | Age | Gameplay |
|---|---|---|---|---|
| Hall of Justice (`courthouse`) | ⚖️ Courthouse (Civic flyout) | 1×1 | II | Joins the precinct safety network: `safetyCoverage` over r=12 (budget-scaled like police). +2 Gold (fines), +20 LV r=4, civic aura. AI builds one after its first precinct at pop ≥ 40. |
| Royal Post Office (`post_office`) | 📮 Post Office | 1×1 | II | +2.6 commercial Gold, +0.8 Lore, +12 LV r=3. AI builds one at pop ≥ 32. |
| City Museum (`museum`) | 🏺 Museum 2×2 | 2×2 fixed | III | +4.5 tourism Gold, +5 Lore, education aura r=8 (+30), +26 LV r=5; extra tourism Gold in a Tourism & Leisure district. |
| Harbour Lighthouse (`lighthouse`) | 🗼 Lighthouse (landmarks) | 1×1 | I | **Shore tiles only** (4-adjacent to navigable water). +1.5 Gold, plus +0.5 per dock / ferry / seaport (max +4 per civ). +12 LV. No road needed. |
| Grand Cathedral (`cathedral`) | ⛪ Cathedral 2×2 | 2×2 fixed | II | +2.6 Faith, +3 Lore, +30 LV r=6, civic aura. |
| Sky Needle (`observation_tower`) | 📡 Sky Needle | 1×1 | IV | +5 tourism Gold, +2 Lore, +24 LV over a wide r=7. |
| Motorway Service Plaza (`service_plaza`) | ⛽ Services (Roads flyout) | 1×1 | III | **Must touch a highway**: a surface expressway, elevated deck, ramp or interchange (8-neighbourhood). Earns `1 + Σ trafficLoad / 60` Gold from the adjacent highway tiles, capped at **6** per plaza. Small smog (+8, r=2). |

All costs and summaries are in `STRUCTURE_DEFS` / `TOOL_DEFS` (`src/sim/constants.ts`). The buttons grey out until the required Age (`hud.ts`, `civicExpansionBtns`).

## The highway fix: elevated motorway links

`scanBorderConnections` (`src/sim/regional.ts`) only counted surface `roadStyle === 'highway'` tiles at the map edge. An El-Hwy deck usually sits over empty land with `structure: 'none'` and `buildProgress: 0`, so a 2-tile elevated highway driven off the map never opened a regional link.

Now any non-ramp `elevatedDeck.kind === 'highway'` tile on the border registers a `highway` connection. Border links feed:

- neighbour contracts, including the power export, which needs a highway or rail link;
- border tourism Gold (+1.4 per link once the population is ≥ 8);
- cross-civ commuters.

A new shared helper, `isHighwayTile()` in `constants.ts`, defines "part of the motorway network". It is used by the service plaza placement rule and its income.

## Code map

- **Sim**
  - `src/types.ts`: 7 `StructureType`s and 7 `ToolId`s.
  - `src/sim/constants.ts`: defs, the 2×2 fixed dims for museum and cathedral (`getFixedMultiTileDims`), and `isHighwayTile`. The courthouse and post office are sizable.
  - `src/sim/engine.ts`:
    - The packed save list is **appended**, never reordered.
    - Adds the tool → structure map.
    - Adds the lighthouse and service plaza placement rules in `canPlaceDecreeAt`.
  - `src/sim/citySystems.ts`: road requirement, jobs, traffic weight, LV/edu/smog stamps, and the courthouse joining the police coverage set.
  - `src/sim/civAi.ts`: census counts, Gold/Lore/Faith yields, `lighthouseGold`, the exported `servicePlazaGoldAt`, civic aura, and the AI picks (post office, courthouse).
  - `src/sim/regional.ts`: elevated motorway links.
- **UI**
  - `index.html`: 7 buttons.
  - `src/ui/hud.ts`: Age locks.
  - `src/render/sprites.ts`: 2D-canvas fallback sprites and the preview tool map.
- **3D**
  - `src/render3d/buildings/civicExpansion.ts`: all seven models.
  - Registered via `CIVIC_BUILDERS` (courthouse, post office, museum, service plaza) and `LANDMARK_BUILDERS` (lighthouse, cathedral, Sky Needle).
  - `registry.ts` gains one coverage line per type. It is an exhaustive `Record<StructureType, …>`, so the build fails without them.

## The models

| Model | Design notes | Night |
|---|---|---|
| Courthouse | Sandstone (Age II) or limestone hall; 3 floors from Age IV. Six-column portico, copper dome on a drum, flags in the civ colour, lamp posts. | Floodlights (2) and lit drum windows |
| Post office | Brick or cream brick (per-lot variant) with a street-facing gable carrying a clock. Age IV+ goes concrete with a red fascia band. Red pillar boxes, a red mail van. | Clock face, red fascia sign (e 0.95) |
| Museum | Long limestone gallery wings and a raised central pavilion. Copper dome (Age III–IV) or glass dome (Age V). Eight-column portico, civ-colour exhibition banners, forecourt fountain, trees. | Floodlights (4), dome drum windows |
| Cathedral | Nave + transept with steep slate roofs. Twin west towers with spires (taller from Age III), apse with conical roof, flèche over the crossing, buttress piers, west door. | Stained-glass rose window (e 0.95), floodlights |
| Lighthouse | Tapered tower placed on the lot's water side; red day-mark bands from Age II. Gallery with railings, lantern room, red cap, keeper's cottage inland. Age I gets an open fire basket instead of a lantern. | Lantern (e 1) and a warm gallery glow |
| Sky Needle | Glass ticket-hall podium, tapering concrete shaft with three fins, saucer deck, antenna. | Restaurant band (e 1), aviation beacon |
| Service plaza | Asphalt forecourt, pump canopy with civ-colour fascia and pump islands, shop with awning, price pylon. Cars at the pumps and a lorry. | Canopy downlight and lit price pylon |

Small props use `detail()` (near LOD only): railings, pillar boxes, banners, buttresses, pumps and the lorry. Everything emissive is gated on `lit > 0 && !boarded`.

### Gotcha worth remembering: `winH` is absolute

`BlockStyle.winH` is a window height in world units (the default is `floorH * 0.62`), **not** a fraction of the floor. Passing `0.5` makes windows half a tile tall: they span several storeys and overlap the floor bands. That overlap is exactly what the coplanar probe caught on the museum and the cathedral towers. The cathedral uses `winH: floorH * 0.75` for tall lancets.

Two related traps:

- `windowedBlock`'s cornice ledge sits at `topY - 0.004`, so "drop it 4 mm" lands on the ledge. The apse drum stops 12 mm below the nave top instead.
- The cathedral's nave, transept and towers use staggered storey heights (0.155 / 0.145 / 0.15), so their floor ledges never share a plane.

## Tests

`src/__tests__/civicLandmarksHighways.test.ts` (10 tests):

- **Placement.** Each new tool places its building; museum and cathedral get the 2×2 footprint. The lighthouse is refused inland and allowed beside water. The service plaza is refused beside nothing and beside an ordinary street, and allowed beside an El-Hwy built with the real corridor tool.
- **Age gates** with finite mana.
- **Effects.**
  - The courthouse gives `safetyCoverage` 6–8 tiles away.
  - Each building raises its Gold, Lore or Faith line in `computeEconomyBreakdown`.
  - Service plaza income is 0 with no highway, 1 beside an empty one, 2.5 at load 90, and capped at 6.
- **Save / load** round-trip of all 7 types.
- **Regional link.** An El-Hwy deck at x = 0 (on empty, unbuilt land) creates a `W` highway border link.
- **Render sweep.** Every model × every Age from its unlock to V × lit/unlit:
  - zero T5-01 coplanar overlaps;
  - zero degenerate triangles;
  - stays inside its lot;
  - zero emissive when unlit;
  - at least 60 triangles.
- **Night lights.** The lighthouse, Sky Needle and cathedral reach e ≥ 0.9 when lit.

Shared probe code moved from `civicWaterfront.test.ts` into `src/__tests__/helpers/render3dProbe.ts` (no behaviour change). `graphicsMeshAndCache.test.ts` now expects 81 structure types and 68 building builders (was 74 / 61). It still checks that every building type has a builder. `render3d_e2e_matrix.test.ts`'s exhaustive inventory gained the 7 keys.

## Round 2: AI highways, AI landmarks, the lighthouse beam

The three follow-ups from the first round are now done.

### AI elevated expressway bypasses (`src/sim/highwayBuild.ts`)

**Where they go.** About 95% of the map border is ocean, so a highway "to the map edge" would mostly cross deep water. AI cities are also compact cores whose streets end against buildings, so a deck can rarely run through the middle of town. The AI therefore builds a **bypass**:

- a straight 2-wide El-Hwy, 6 to 14 spans long, beside or through the town;
- it crosses only open land, streets, rail, canals and shallow water, never a building;
- two ramps at each end, one per carriageway, each ramp's `rampConnectDir` pointing at its deck;
- a short link road (up to 6 tiles) from each end to the nearest street.

**Why two ramps per end.** Deck lanes are one-way (`roadDir`) and ramps have no direction. With a single ramp, traffic on the inbound lane could not reach the ground, because stepping back onto the outbound lane is the "strictly opposing" move that `isStepAllowedByOneWay` blocks.

**How a site is chosen.**

1. `planElevatedBypass` scans 16 tiles around each city in both axes. It scores each strip for: streets underneath and beside it (busy ones count most), town alongside, length, and short link roads. It penalises water spans and distance from the city centre.
2. A Manhattan-distance estimate ranks the candidates cheaply.
3. The best 40 are then checked with an exact breadth-first search (`findLinkPath`) that routes the link road around buildings and never across the bypass itself. The first candidate whose two ends both connect wins, and its link roads are part of the plan.

The first version reused `connectSiteToRoadNetwork`, which only tries two L-shaped paths and returns early whenever a tile touches a ramp. It left half the ends unconnected, which is why the BFS exists.

**When the AI builds one.**

| Rule | Value |
|---|---|
| Who | Computer-run civs only; the player's roads are never touched |
| Age / population | Age II+ and pop ≥ 40 |
| Trigger | At any Age from II, ≥ 3 owned street tiles with `trafficLoad ≥ 55` (no traffic, no highway) |
| How many | 1 bypass at Age II, 2 from Age III (counted as ramps / 4) |
| Street widening | Computer-run civs add lanes (road level) to busy through-roads, up to 15% of their road tiles (at least 8). The road keeps its type, and the player's roads are never touched (`sim/roadWidening.ts`) |
| How often | Every 12 ticks (`AI_HIGHWAY_CFG.everyTicks`) |
| Cost | The player's El-Hwy price per span, plus 4 ramps, plus each link-road tile at street price |
| Imports | AI civs are stone-poor and gold-rich, so missing wood or stone is bought at 5 Gold per unit, keeping 200 Gold in reserve. This applies to bypasses only. |

The Gazette reports "*Civ* opened an *n*-span elevated expressway bypass." In a 300-tick simulation, both AI civs built bypasses, and the highway tiles carried traffic.

**Shared helpers.** `stampElevatedHighwayPair` and `stampHighwayRamp` are now used by both the player's El-Hwy decree (`engine.ts` `applyCorridorInner`) and the AI, so both build identical decks. A small fix came with this: the partner lane's offset was stored as `-0` (from `-pOff.x`), and is now a clean `0`. Gameplay never noticed, but strict equality and saves now see the same value.

`findBuildSiteForCiv` now skips tiles under an elevated deck, so the AI never builds beneath a highway.

### AI landmarks (`src/sim/civAi.ts`)

The AI's build list gains:

| Building | When |
|---|---|
| Lighthouse | After the first dock, pop ≥ 12, and a shore site exists |
| Cathedral | Age II+, pop ≥ 36 |
| Museum | Age II+, pop ≥ 44 |
| Service plaza | Age II+, once a site beside a highway exists (usually its own bypass) |
| Sky Needle | Age III+, pop ≥ 56 |

`findBuildSiteForCiv` follows the same rules as the player's decrees:

- The lighthouse must be 4-adjacent to navigable water, and scores higher near docks, ferries and seaports.
- The service plaza must touch a highway tile, and is scored by `servicePlazaGoldAt`, so it lands on the busiest stretch.
- The museum and cathedral need a free, level, owned 2×2 footprint (`footprintFree`).

The new exported `placeAiStructure` stamps every cell of a 2×2 footprint with `multiTileOrigin` / `multiTileSize` and the footprint HP bonus, exactly as the decree does.

### Rotating lighthouse beam (`src/render3d/dynamic/lighthouseBeams.ts`)

Chunk geometry is baked once, so the beam lives in the per-frame dynamic layer, alongside gulls and boats.

- **Geometry.** One `InstancedMesh` (a single draw call) holds a pair of opposed cones per lighthouse. Each cone fades from a warm apex to black at the rim. With additive blending black adds nothing, so the beam fades out along its length without a custom shader.
- **Motion and visibility.** The beam turns at 0.8 rad/s with a per-lighthouse phase. It fades in between night factor 0.2 and 0.6, and is culled outside the camera radius.
- **Which lighthouses.** The map is re-scanned at most once per second, and only after tiles change.
- **Lantern position.** It comes from `lighthouseBeacon()` in `civicExpansion.ts`, built from the same constants as the model.

The lighthouse model now turns its frame towards the sea (`orientedFrame(lot, seaDir)`), so the tower is always at local +v. That makes its world position computable without rebuilding the mesh. The beam shines only for finished, Age II+ lighthouses (Age I has an open fire basket), and only when lit by the model's own rule: powered, staffed, and HP ≥ 45%.

### Tests

`src/__tests__/aiHighwaysLandmarks.test.ts` has 10 tests:

- **Stamping helper.** It matches the player's El-Hwy decree.
- **Bypass plan.** It is valid; the built bypass has:
  - no deck over a building;
  - opposed, cross-referenced lanes;
  - every ramp facing a deck;
  - every ramp reachable from the main street by driving;
  - its cost charged.
- **Bypass gates.** Age, population, congestion, the per-Age limit, the player's civ, and gold imports with the reserve.
- **AI landmark sites.** A 2×2 museum and cathedral get all four cells. The lighthouse goes only on a shore, the service plaza only beside a highway, and nothing goes under a deck.
- **Beam position.** For the sea on each of the four sides, the lantern's fully lit vertices are centred on the beacon.
- **No beam** for Age I, unpowered, damaged or unfinished lighthouses.
- **Beam motion.** One draw call; it turns exactly `spin` radians per second, hides by day, and is culled out of range.

## Round 3: bends, interchanges, beam occlusion

### Bypasses can bend

`planElevatedBypass` now plans either a straight bypass or an **L**: two arms (at least 3 spans each) joined by a 2×2 elbow.

**Why no new rendering was needed.** The renderer already sweeps a curved elbow wherever a 2×2 block of decks has exactly one exit on the north/south axis and one on the east/west axis (`find2x2CornerBlock` in `render3d/roads/elevated.ts`). That is the layout the player's L-shaped El-Hwy drag produces. So an L is simply `[horizontal arm][2×2 corner][vertical arm]`, with each arm on the corner's own rows and columns.

**Rules for an L.**
- A bend costs 1.5 score points, so a straight route wins a tie.
- Every plan must keep clear of other decks: no existing deck may touch it. A second bypass laid alongside the first could otherwise form a 2×2 block that the renderer would misread as an elbow.

**Plan format.** Plans are now a list of cross-sections (`sections`) plus four ramps, instead of a start point, a direction and a length.

### AI cloverleaf interchanges

From Age III, the AI drops one **4×4 cloverleaf per bypass** where the bypass crosses a busy perpendicular street (`findInterchangeSite`, `aiBuildInterchange`).

**Alignment.** A 4×4 cloverleaf lines up with a 2-wide deck when it covers the deck's two columns plus one either side. Its flyover centre (origin + 2) then sits exactly on the deck's median seam, which is how the showcase city attaches its cloverleaf.

**Where it may go.**
- The street must reach the footprint on both flanks.
- The flank tiles must be empty or street.
- The motorway must continue straight on both sides, so the junction is mid-span, not a stub.
- Among valid sites, the busiest crossing wins.

**Cost.** The player's interchange price, base × (1 + 15 × 0.6) = ×10, paid with gold imports like the bypass.

### The beam stops at terrain

Each lighthouse now draws its two cones as separate instances (still one draw call). Every frame, each cone is marched along its current heading in 0.12-tile steps. It is cut short where the base of the tile underneath rises above the lantern (`clearLength`). A shortened cone is scaled uniformly, so it keeps its shape and still fades to nothing exactly where it meets the hill.

Correction to Round 2: the beam was always hidden by a hill *between the camera and the lighthouse*, because it is drawn with a depth test. What it lacked was being blocked by a hill *in its own path*.

### Tests (added to `aiHighwaysLandmarks.test.ts`, now 14)

- **Bend.** Houses fill an arena except for an L-shaped 2-wide corridor. The planner finds the bend; exactly one elbow block forms; nothing outside the corridor is decked; both ends reach their streets.
- **Interchange.** It is placed centred on the deck where the bypass crosses a street, and the motorway continues on both sides. The limit is one per bypass. The Age III, bypass and player gates hold.
- **Beam occlusion.** A ridge two tiles west cuts the westward cone to between 1 and 2 tiles, while the seaward cone stays full length. The drawn instance scales match.

## Demolish and Elevated Rail

- **Demolish** on a plain deck over a street, building or other ground work removes only the deck, both lanes of it. A second click removes what is underneath. One drag never does both, even when it covers both lanes. Ramps and interchanges are structures of their own and still come down whole (`isHighwayOverpass`).
- **Elevated Rail.** An El-Hwy drag that would put either lane on a viaduct or rail ramp is refused whole, with the tile (`elRailInHighwayPath`). Ground rail track still passes under a highway deck.

Tests: `src/__tests__/highwayDeck.test.ts`, which also checks that the age in each build button's tooltip matches the game's tables.

## Follow-ups (not done)

- Bypasses bend at most once. More bends would need a planner that searches paths rather than enumerating shapes.
- The beam ignores tall buildings in its path; only terrain blocks it.
- AI interchanges are always the 4×4 cloverleaf; the 3×3 T is not used, because its 3-wide flyover does not centre on a 2-wide deck.

## In-place road type painting (and AI road stability)

The player can repaint any existing road, bridge, or road tunnel bore to a different road type directly — just select the new road type and paint over it without demolishing first. Meanwhile, the simulation and computer-run civs still keep road types stable on their own.

- Painting a **different** road type over an existing road, bridge, or road tunnel bore converts its `roadStyle` in place (preserving water pipes, sidewalk subway stations, rail crossings, curves, elevated decks, and bridge spans) with full undo/redo.
- Painting the **same** road type over a road still widens it (raising road `level` up to Lv 4).
- A **ground highway** painted straight along a street converts that street into a ground highway at grade, while a ground highway dragged **perpendicularly across** a street builds a grade-separated overpass (`hasOverpass`) so the cross-street stays unbroken underneath. El-Hwy still passes above streets without altering them.
- A street drawn straight **perpendicularly across** a ground highway passes under it (`hasOverpass`), keeping the highway unbroken (and repainting that cross-street later keeps the overpass intact), while painting another road type **along** a ground highway converts it in place.
- Computer-run civs still only widen their busy roads by raising `level` (never changing road styles or turning streets into highway ramps), and the player's roads never change on their own.

Tests: `src/__tests__/roadTypeStays.test.ts` and `src/__tests__/roadStability.test.ts`.


## The ground T-interchange is a trumpet

Reported as "the 2 sides of the way ramps seems to have been cut off". Where one ground highway joins another, the
joining road used to run on under the bridge to a dead end, with both ramps leaving it sideways from the same spot, so
it read as a floating ring. Now both ramps start where the road comes in: one climbs straight onto the bridge, the other
runs under it and loops back up from the far side. Cars follow the same two paths. Existing saved cities get the new
shape, since it is drawing only. Crossings (cloverleafs) and the hand-placed T over elevated highways are unchanged.
