# Civic buildings, landmarks and highway gameplay

Seven new buildable structures, plus one fix that makes elevated highways count as regional motorway links.
Requested as "add more civic buildings, landmarks, and highways to the gameplay".

## What already existed (highways)

Highways were already in the game before this round:

- **Tools.** The Roads & Highways flyout has El-Hwy 2×, Hwy Ramp, T-Interchange 3×3 and Cloverleaf 4×4 (Age III–IV), plus the "Highway" and "El-Hwy" road styles.
- **Traffic.** `trafficSolver.ts` routes cars onto highway decks, gives them a capacity of 75 against 32 for a street, and records a `highway` commute mode.
- **AI.** AI civs upgrade their busiest Age III+ arterials to surface expressways.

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

## Follow-ups (not done)

- AI civs never build **elevated** highways, only surface expressways. Teaching `civAi` to lay an El-Hwy plus ramps over its most congested straight arterial would make highways appear in AI cities too.
- The lighthouse beam is static; a slow rotating beam would need a dynamic-layer object, not batch geometry.
- AI does not build the 2×2 landmarks, the lighthouse or the service plaza. Each needs a site search (`findBuildSiteForCiv`) that understands its footprint or adjacency rule.
