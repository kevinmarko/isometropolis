# Nature Reserves (lodge, trails, enclosures, aquarium, domes and towers)

A Nature Reserve is a small cluster of buildings that grows around something natural: a waterfall, a coral reef, a
canyon or a field of geothermal vents. A Reserve Lodge starts it, Nature Boardwalk trails and the other pieces snap onto
it, and the reserve climbs three tiers. Each tier draws more nature tourists and lifts the Green space need of the
citizens. It follows the modular seaport pattern (`src/sim/seaport.ts`): pieces link by distance, the summary is derived
every city pass and never saved.

Code: `src/sim/natureReserve.ts` (rules, tiers, summary), `src/ui/reserveInspector.ts` (inspector card),
`src/render3d/buildings/natureReserveBuildings.ts` (3D), tests in `src/__tests__/natureReserve.test.ts` and
`src/__tests__/natureReserveBuildings3d.test.ts`. Plan: `docs/plans/2026-12-19-living-waterfronts-nature-civic-life.md`.

## Pieces

Four new structure types, plus two existing ones that now count as reserve pieces (`RESERVE_PIECES`). The new types are
appended to `PACKED_STRUCTURES` (`src/types.ts`) so old saves keep their numbering.

| Piece | Size | Cost (wood / stone / gold) | Era | Notes |
|---|---|---|---|---|
| `reserve_lodge` (Reserve Lodge) | 2x1 | 6 / 8 / 14 | II+ | The hub. A reserve exists only where a finished lodge stands. |
| `nature_boardwalk` (Nature Boardwalk) | 1x1 | 2 / 1 / 2 | II+ | Raised timber trail. Drag it: a drag places the whole line, one tile per cell. |
| `wildlife_enclosure` (Wildlife Enclosure) | 2x2 | 8 / 10 / 18 | II+ | Savanna or wetland habitat. |
| `coastal_aquarium` (Coastal Aquarium) | 3x2 | 10 / 18 / 30 | III+ | Must touch a shore (see veto messages). |
| `botanical_dome` (Botanical Biodome) | 2x2 | existing | existing | Existing piece. May sit on gentle slopes near a setpiece. |
| `observation_tower` (Sky Needle) | 1x1 | existing | existing | Existing piece. Same slope relaxation as the dome. |

The toolbar decrees are `civ_reserve_lodge`, `civ_nature_boardwalk` (`dragLine`), `civ_wildlife_enclosure` and
`civ_coastal_aquarium`.

## How pieces link

- Pieces of one civ whose boxes are within `RESERVE_LINK_GAP = 2` tiles (touching, or one tile between) belong to the same
  complex. The complex is found by flood fill from each lodge, so two linked lodges share one complex.
- A dome or tower with no lodge within reach is not part of a complex and shows no reserve card.
- A piece **counts** when it is finished (`buildProgress >= 80`), not blockaded, at 45% health or more, not on fire and not
  plagued. No power is needed. Pieces that are present but do not count still link (so a half-built lodge keeps the
  complex together and the card says "Finish building your Reserve Lodge").

## Tiers

`reserveTier` (tested table-driven in `natureReserve.test.ts`):

| Tier | Name | Needs |
|---|---|---|
| 0 | No reserve yet | fewer than 1 counting lodge or fewer than 2 trail segments |
| 1 | Trailhead | a counting lodge and at least 2 counting trail segments |
| 2 | Nature Reserve | tier 1, plus a Wildlife Enclosure **or** a Biodome, plus at least one natural setpiece within 6 tiles of the complex |
| 3 | World Heritage Reserve | tier 2, plus a Biodome **and** an Enclosure **and** a Sky Needle, plus a Coastal Aquarium **or** at least 6 trail segments |

A setpiece counts when it is within `RESERVE_SETPIECE_RANGE = 6` tiles (box distance) of any piece of the complex.

### Visitors and wellbeing

| Tier | Nature visitors (`arrivalWeight`) | Green space wellbeing |
|---|---|---|
| 1 | 20 | 2 |
| 2 | 55 | 4 |
| 3 | 110 | 6 |

- Several complexes stack with diminishing returns, best first: 1, 0.7, 0.45, 0.3, then 0.2 for each further one (the
  seaport's `SEAPORT_STACK_FACTORS` and `SEAPORT_STACK_TAIL`). The summed wellbeing is rounded to 0.1 and capped at
  `RESERVE_WELLBEING_CAP = 6`.
- Visitors flow into tourism (`tourism.ts`): `round(arrivalWeight * appealMult * transitReachMult)` is added to the
  arrivals total, so a reserve that visitors can reach by transit draws more.
- Wellbeing (`civ.natureReserve.wellbeing`) is added to the Green space (`green`) need in `happiness.ts`, at most +8.
- The summary lives on `civ.natureReserve` (`complexes`, `bestTier`, `arrivalWeight`, `wellbeing`). It is derived, not saved.

## Natural setpieces

`findNaturalSetpieces` scans a bounds box (never the whole map) and reports one setpiece per kind within a few tiles.

| Setpiece | What counts |
|---|---|
| Waterfall | a tile with `hasWaterfall` |
| Canyon | a shallow river tile (water at sea level) walled by cliffs 2+ steps higher on both opposite sides |
| Coral reef | a shallow water tile with at least 12 shallow water tiles within 3 tiles (7x7 box), **on a tropical climate only**. The Emerald Atoll map preset (`atoll_lagoon`) counts as tropical (`reefClimateOf`), matching the renderer's reef drawing |
| Geothermal vents | dry land above sea level with at least 3 lava tiles within 2 tiles (never the lava itself) |

The engine's placement check does not receive the climate, so the city pass records the effective climate for the map
(`reefClimateOf(climate, mapPreset)`); the veto and the terrain relaxation read it from there.

## Placement rules and the plain-language refusals

`reservePlacementVeto(st, x, y, tiles, w, h)` runs for every placement and returns at once for other structure types.
The engine appends " (x, y)." to the reason, so the texts have no full stop.

| Piece | Refusal |
|---|---|
| Lodge, trail, enclosure, aquarium on water | "Reserve Lodge needs dry land, not water" (name changes per piece) |
| Aquarium with no shore beside it | "Coastal Aquarium needs a shore tile: build it right beside the sea, a lake or a river" (sea, lake or river water at sea level against one of the four footprint edges) |
| Dome or tower on uneven ground away from a setpiece | "Botanical Biodome needs flat dry land (or gently sloping ground beside a waterfall, reef, canyon or geothermal vents)" (the tower is called "Sky Needle") |

The veto never refuses a site the old rule allowed: a dome or tower on uniformly flat dry land is always fine.

### Terrain relaxation for domes and towers

`reserveRelaxesTerrain` is true only when all of these hold: the piece is a dome or tower, a setpiece is within 6 tiles,
and no footprint or surrounding-ring cell is water or at elevation 3 or higher. The engine (`canPlaceMultiTileAt`) then
lets the footprint differ by **one** elevation step (dry land above sea level only, nothing already built, never water)
and, **only where the normal flat-site rule fails**, **keeps the trees and resource nodes** on it instead of clearing them
(a flat site is tried first and is cleared as usual, so a dome can also replace your own building beside a setpiece). The function never writes terrain, tolerates
off-map coordinates (false) and a reserve never edits elevation.

## Inspector card

Clicking any piece linked to a lodge shows the reserve card (`reserveInspectorForTile`, wired in `hud.ts` beside the
seaport card): the tier name with a "Tier N" badge (or "Not open yet"), a row per piece (lodge, trails with "Trailhead
needs 2", enclosure, Biodome, Sky Needle, aquarium), the natural setpieces found (or "No waterfall, reef, canyon or geothermal vents within
6 tiles"), "Draws about N nature visitors", then plain next steps, for example:

- "Add a Reserve Lodge to reach Trailhead" / "Finish building your Reserve Lodge to reach Trailhead"
- "Add 2 Nature Boardwalk segments to reach Trailhead"
- "Add a Wildlife Enclosure to reach Nature Reserve", "Build beside a waterfall, reef, canyon or geothermal vents (within 6 tiles) to reach Nature Reserve"
- "Add a Botanical Biodome / a Wildlife Enclosure / a Sky Needle to reach World Heritage Reserve", "Add a Coastal Aquarium on the
  shore, or N more Nature Boardwalk segments, to reach World Heritage Reserve"

At the top tier it reads "World Heritage Reserve open: the best a reserve can be."

## What it looks like (3D)

All pieces are vertex-colour merged batches (no per-object meshes); fine props are `detail()` (near only); glow only when the
lot is lit and intact (unpowered, damaged, abandoned and scorched lots draw none).

| Piece | Look |
|---|---|
| Lodge | Log hall with a mossy gabled roof (3 moss tints), wraparound veranda with sloped roof ring, stone chimney, clerestory windows, two hanging lanterns. The long axis always lies along the lot's long side. |
| Nature Boardwalk | Raised plank hub with one arm per **linked** neighbour (trail, lodge, enclosure, aquarium, dome, tower; roads, houses, docks and the like do not link). A lone piece is a straight stretch. Open hub sides get a rail; one corner post carries a lantern. An arm toward a lodge or enclosure ends its rails and posts one plank (0.06) early so the deck lands on the court or apron, and the lodge moves its end pines and signpost out of the lane an arm arrives in. |
| Wildlife Enclosure | Savanna (giraffe, zebra, antelope) or wetland (hippo, flamingos) habitat, chosen per lot, behind rock walls and a glass viewing wall with a timber gate. The animals are near-only silhouettes; far away they are three plain blobs. |
| Coastal Aquarium | Three barrel-vault wave-roof spans, a glazed entrance, an ocean-tank drum and a tide-pool deck. The deck turns to the water when the lot has a shore. Blue glow only when lit. |
| Dome beside a reserve piece | `reserveDomeVariant`: the stock dome plus a short timber boardwalk **stub** (deck, 2 rails, 2 posts) for every dome-edge tile a reserve piece touches, centred on that tile so it meets the neighbouring trail arm head-on. Same footprint, no new emissive. With no touching reserve piece it returns null and the registry keeps its normal dome (the registry hook in `registry.ts` tries the snap variant before the biome-dome roll). |

Budgets (`natureReserveBuildings3d.test.ts`): triangle counts stay within +-25% of the median of sibling modular-complex
pieces of the same footprint; the far LOD is at most 60% of the near LOD; no down-facing, coplanar-overlapping or
out-of-footprint triangles in any of 4 rotations x 8 seeds.

## How to see it

```js
const d = window.__isoDebug;
d.loadShowcase();
d.setStructure('reserve_lodge', x, y);        // stamps a finished, powered piece (cost and rules skipped)
d.setStructure('nature_boardwalk', x + 2, y); // two of these make a Trailhead
d.focusTile(x, y, 2);
d.getState().getChosenCiv().natureReserve;     // { complexes, bestTier, arrivalWeight, wellbeing } after the next tick
```

Click a piece with the inspect tool for the card. For the real placement rules, pick the decrees from the toolbar and
try a lodge on water, an aquarium inland, or a dome on a slope next to and away from a waterfall.

## Per-tick cost

The lodge cache is keyed on `structureDirtyVersion` (the key `structureCensus.ts` uses) plus a `RESCAN_TICKS = 30` safety
net. In a live city that version rises almost every tick (a fresh 3-civ world moved it 1,438 times in 40 ticks), so in
practice the map is walked for lodges on most refreshes and the setpiece memo is rebuilt each time; the cache only saves
work in a quiet city. The cost is still small: measured about 0.1 to 0.6 ms per refresh in a full 256x256 city (1 to 2
percent of an `evaluateCitySystems` pass). Folding the reserve pieces into the structure census would remove the walk;
that is a later clean-up. Tests that write tiles directly call `invalidateReserveCache(ctx)`.

## Tests

- `src/__tests__/natureReserve.test.ts`: tier thresholds, link gap, unfinished and burning pieces, stacking with
  diminishing returns, 20/55/110 visitors and 2/4/6 wellbeing pinned as literals, the wellbeing cap, demolition, other civs,
  veto messages (including docks, piers and berths staying legal on water), setpiece rules for waterfall, canyon, reef
  (temperate, tropical and atoll), geothermal, the 6-tile relaxation boundary, "never edits terrain", and the lodge-walk
  counter that proves idle passes do not rescan.
- `src/__tests__/natureReserveBuildings3d.test.ts`: determinism, geometry hygiene, glow only when lit, far LOD, triangle
  budgets, trail arms toward linked neighbours only, aquarium turning to the shore, and the dome snap stub on every side and
  rotation (one stub per touching edge tile).
- `src/__tests__/overWaterPlacement.test.ts` covers the placement hooks shared with the waterfront pieces.

## AI civs

Computer civs build small reserves too (`stepAiLeisureBuild` in `src/sim/civAi.ts`): a Reserve Lodge within 4 tiles of a
waterfall, canyon, reef or vent on their own flat land, then boardwalks, an enclosure, a Biodome, an Aquarium and a Sky Needle.
One piece per civ every 10 ticks (staggered by civ id), at most 2 unfinished at once, per-kind caps, population and era gates,
a gold reserve of 300 + 1 per citizen, never at war, never importing to pay. The AI applies the exported `reservePlacementVeto`
and mirrors the engine's footprint rules (flat sites only, so it never uses the relaxed-slope rule) and shields setpiece
tiles while linking a piece to the street network. Setpiece scans are cached and nothing draws from the world rng.
Tests: `civAiNatureWaterfront.test.ts`.

## Known limits

- A dome or tower with no lodge nearby is not a complex and shows no card.
- Reefs on a world that has just loaded are not recognised by the placement veto until the first city pass has recorded the
  climate.
- **Visual QA (2026-12-26, Chrome Metal on `:5190`, `feat/player-tools-camera-ux`):** Inspected `reserve_lodge`, chained `nature_boardwalk` segments, `wildlife_enclosure`, and `coastal_aquarium` (day and night). Confirmed the lodge veranda roof/chimney, boardwalk T-junction lantern snaps into the lodge and enclosure, enclosure glass viewing wall/habitat pond, and the aquarium's three barrel-vault wave roofs, ocean-tank drum, and tide-pool deck facing the water all ground cleanly with zero gaps. Minor polish note: at night the aquarium wave roofs read slightly pale grey-white under moonlight with subtle blue accent glow; lodge lighting is modest (two warm veranda lanterns).
