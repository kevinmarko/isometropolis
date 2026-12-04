# Sustainable Waste, Footprint & Level-4 Scaling, Curved Transit, Elevated Hubs, Beaches, Library & College Campus Plan

## Goal Description

This plan spans **two phases**:
- **Phase A (Components 1–4 — Implemented on branch `gameplay/waste-scaling-curves-elevated-stations`, verification in progress):** Eliminate late-game landfill spam, reward larger civic & transit complexes (`1×1..4×4`) and Level 4 capacity/corridor upgrades, add curve drawing to rail/elevated-rail/subway lines, and fix station rotation + automatic elevated stations/freight/portals.
- **Phase B (Components 5–7 — Newly Added Scope):** Redesign coastal terrain & amenities so players can build **Beaches & Boardwalks**, add a dedicated **Public Library**, enrich the **College/University** 3D architecture, and enable building a modular, interconnected **College Campus**.

### Phase A — Core Infrastructure & Transit Overhaul (Components 1–4)

1. **Sustainable Waste & Drag-Zoneable Landfills:**
   - **Natural Landfill Biodegradation:** Stored landfill waste naturally decomposes every tick (`landfillFill` steadily drops, shrinking the 3D trash mound).
   - **3-Tier Priority Waterfall & Active Landfill Reclamation:** Collected city trash routes to clean recovery (`compost_yard`, `recycling_center`, `plasma_gasifier`) first, then `incinerator`, sending **only overflow** to landfills. Whenever Incinerators or Plasma Gasifiers have spare capacity, they **actively haul and burn stored waste out of existing landfills**, draining full dumps back down while generating power.
   - **Drag-Zoneable Landfills (`1×1` up to `6×6`):** Convert `civ_landfill` from a rigid `3×3` stamp into a zone-style drag-rectangle tool (`1×1..6×6`) with scaled capacity, intake, collection radius, and rectangular terraced 3D berms.
   - **New Waste Cleanup Options:** Add **Age I `compost_yard`** (`civ_compost`, `1×1..4×4`, organic composting + fertility aura, never fills), **Age III `plasma_gasifier`** (`civ_plasma_waste`, `2×2..4×4`, `2,400 t/tick` near-zero-smog Waste-to-Energy `180 MW` + high-speed landfill reclamation), and the **`zero_waste`** City Ordinance (`-25%` trash generated, `2×` landfill biodegradation).
2. **Footprint Scaling (`1×1..4×4`) + Level 4 Capacity & Transit-Lane Upgrades:**
   - **Automatic Lot-Size Reach & Capacity (`lotW × lotH`):** Scale both **capacity/throughput** (`lotCapacityMult`) and **coverage/walk radius** (`lotRadiusMult`) across **all** civic buildings (`hospital`, `school`, `academy`, `university`, `police_station`, `courthouse`, `citadel`, `fire_station`, `park`, monuments, utilities) and **all** transit buildings (`train_station`, `grand_central`, `metro_station`, `transit_depot`, `ferry_terminal`, `parking_garage`, `airdock`, `spaceport`), measuring coverage from the full `mw × mh` footprint bounding box rather than the top-left tile and seeding transit walk catchment at distance `0` across all station cells.
   - **Level 4 Upgrades (`Lv 1 → Lv 4`) Across Civic, Transit Stations, Roads & Transit Lanes/Lines:**
     - Raise `Tile.level` max from `3` to **`4`** (`SERVICE_MAX_LEVEL = 4`), adding paid `Lv 1 → Lv 4` upgrades in the Living Inspector for civic buildings, transit stations, roads (`street`, `avenue_4lane`, `bus_lane`, `bus_tram`, etc.), and rail/el-rail/subway corridors (`rail_track`, `el_rail`, `subwayTunnel` `subwayLevel: 1..4` signaling/headway upgrades), plus `TransitLine.capacityLevel` (`Lv 1..4` vehicle capacity upgrades) and `MAX_TRANSIT_FLEET = 12` in the Transit Lines modal.
3. **Curved Rail, Elevated Rail & Subway Lines (UI + Routing + 3D/Underground):**
   - Add an explicit **`〰️ Curve`** button (`#btn-flyout-transit-curve`) and **`↻ Rotate (R)`** button inside `#flyout-transit`, auto-close flyout popovers on tool selection so `#active-tool-banner` is never covered, and enable curve mode across **`civ_road`, `civ_rail`, `civ_el_rail`, and `civ_subway`** without switching tools back to `civ_road`.
   - Implement isolated curve geometry & 8-connected diagonal routing for **`civ_el_rail`** (`elevatedDeck.curveGeom` / `elevatedDeck.diagEdges` + curved 3D viaducts, piers, double tracks & elevated trains) and **`civ_subway`** (`subwayCurveGeom` / `subwayDiagEdges` + curved underground bore tubes, surface X-ray arcs, 3D transit overlay & animated metro trains).
4. **90° Station & Building Rotation, 3D Through-Tracks & Automatic Elevated Stations / Freight / Portals:**
   - Fix the focus-trap bug in `main.ts` that blocked pressing `R` after clicking any flyout/toolbar button.
   - Restore smart context-aware **Auto-Orientation** (`activeDecreeRotation: CardinalRot4 | null`, orienting stations in-line with tracks and buildings toward streets/water by default) while letting `R` or `#btn-rotate-building` override cleanly through all 4 cardinal angles (`0°`, `90°`, `180°`, `270°`), with live preview footprint/arrow updates.
   - Add real 3D **through-tracks** at ground (`0.062`) and elevated (`0.58`) heights inside `train_station` and `grand_central` (and flush rail aprons on `transit_portal`), locking `splines.ts` / `elRailRamps.ts` rail connections to the station's rotated track axis so tracks flow straight through stations without sprouting perpendicular T-stubs into brick walls or forecourts.
   - **Automatic Elevated Adaptation (`resolveStationElevationMode`):** Normal `train_station`, `grand_central`, `freight_depot`, `transit_portal`, `metro_station`, and `transit_depot` placements **automatically elevate their platforms, through-tracks, freight decks, canopies, skybridges, and portal mouths to viaduct deck height (`HIGHWAY_DECK_H = 0.58`)** whenever connected to (or placed directly onto) an `el_rail` viaduct, elevated road/overpass, or adjacent elevated station/freight/portal—keeping the `el_rail` viaduct level right into the elevated platform instead of plunging to ground ramps on both sides (and rendering dual-level ground + elevated decks when serving both surface rail and `el_rail`!).

---

## User Review Required

> [!IMPORTANT]
> **Key Design Choices Included in This Plan:**
> 1. **Zone-Style Landfill Sizing (`1×1` to `6×6`):** Clicking 1 tile with `civ_landfill` builds a compact `1×1` landfill; dragging sizes any rectangular landfill lot up to `6×6` (`36` tiles, `9.72M t` capacity), with AI cities continuing to place `3×3` landfills by default.
> 2. **Two New Waste Buildings + One Ordinance:** Adds **Compost Yard** (`Age I`, `1×1..4×4`), **Plasma Waste Gasifier** (`Age III`, `2×2..4×4`, `180 MW` clean power + active landfill mining), and the **Zero-Waste & Composting** city ordinance (`PACKED_STRUCTURES` appended at the end only so all existing saves load identically).
> 3. **Level 4 Upgrades Across Buildings, Transit Corridors & Fleet:** Packs `Tile.level = 1..4` directly into the existing 2-bit `b8 & 0x03` save slot (`0..3` → `Lv 1..4`, 100% save-compatible), enabling `Lv 4` upgrades on civic services, transit stations, widened roads/bus-tram lanes, rail/el-rail/subway corridors, and `TransitLine` vehicle capacity tiers (`Lv 1..4`, fleet up to `12`).
4. **Automatic Elevated Stations, Freight Decks & Portals:** Rather than cluttering the toolbar with duplicate "Elevated" buttons, existing `train_station`, `grand_central`, `freight_depot`, `transit_portal`, and transit hubs can be placed directly onto or beside `el_rail` viaducts / elevated roads / elevated portals and **automatically raise their track beds, platforms, freight cranes/sidings, skybridges, and portal mouths to `0.58`** (with `el_rail` viaducts staying level into the elevated deck instead of ramping down to the ground).

---

## Execution Strategy (Multi-Agent Parallel Waves)

```mermaid
flowchart TD
  W0["Wave 0 (Coordinator): Shared Types, Tile Schema, Save Packing & Scaling Helpers"]
  A["Agent A (Waste & Landfills): Biodegradation, Reclamation, 1x1..6x6 Landfill & New Era I/III Waste Tech"]
  B["Agent B (Scaling & Lv4): Lot-Size Reach/Cap + Lv4 Civic, Station, Road & Transit-Lane/Line Upgrades"]
  C["Agent C (Curved Transit): Transit Curve UI + Curved El-Rail Viaducts & Curved Subway Tunnels"]
  D["Agent D (Rotation & Adaptive Elevated Stations): R-Key Fix, Auto-Orient, Through-Tracks & Auto-Elevated Stations/Freight/Portals"]
  V["Wave 2 (Coordinator): Cross-Wave Integration, Typecheck, Full Vitest (--maxWorkers=2) & Live Port 5190 Check"]

  W0 --> A
  W0 --> B
  W0 --> C
  W0 --> D
  A --> V
  B --> V
  C --> V
  D --> V
```

---

## Proposed Changes

### Wave 0 — Shared Schema, Save Serialization & Lot-Scaling Math

#### [MODIFY] [types.ts](../../src/types.ts)
- Append `'compost_yard' | 'plasma_gasifier'` to `StructureType` and `'civ_compost' | 'civ_plasma_waste'` to `ToolId`.
- Append `'zero_waste'` to `CityOrdinanceId`.
- Expand `Tile.level` from `1 | 2 | 3` to `1 | 2 | 3 | 4`.
- Add isolated curve/level fields on `Tile` & `ElevatedDeck`:
  - `ElevatedDeck`: `curveGeom?: CurveTileGeom; diagEdges?: number; level?: 1 | 2 | 3 | 4;`
  - `Tile`: `subwayCurveGeom?: CurveTileGeom; subwayDiagEdges?: number; subwayLevel?: 1 | 2 | 3 | 4; subwayStationRot?: CardinalRot4;`
- Add `capacityLevel?: 1 | 2 | 3 | 4` to `TransitLine` (`MAX_TRANSIT_FLEET = 12`).

#### [MODIFY] [tileShape.ts](../../src/sim/tileShape.ts) & [editHistory.ts](../../src/sim/editHistory.ts)
- Register `subwayCurveGeom`, `subwayDiagEdges`, `subwayLevel`, and `subwayStationRot` in `withCanonicalTileShape` and `editHistory.ts` deep-clone/equality helpers (alongside `elevatedDeck.curveGeom`, `elevatedDeck.diagEdges`, `elevatedDeck.level`).

#### [MODIFY] [constants.ts](../../src/sim/constants.ts)
- Add shared footprint & level scaling helpers:
  ```ts
  export function lotAreaRatio(st: StructureType, w: number, h: number): number {
    const baseArea = isMultiTile2x2(st) ? 4 : 1;
    return Math.max(1, (Math.max(1, w) * Math.max(1, h)) / baseArea);
  }
  /** Capacity multiplier: rewards building 2x2..4x4 hubs (e.g. 2x2 = 3.55x, 3x3 = 7.80x, 4x4 = 13.75x). */
  export function lotCapacityMult(st: StructureType, w = 1, h = 1): number {
    const r = lotAreaRatio(st, w, h);
    return r <= 1 ? 1 : 1 + (r - 1) * 0.85;
  }
  /** Radius/catchment multiplier: 1x1 = 1.00x, 2x2 = 1.24x, 3x3 = 1.48x, 4x4 = 1.72x. */
  export function lotRadiusMult(st: StructureType, w = 1, h = 1): number {
    const r = lotAreaRatio(st, w, h);
    return 1 + 0.24 * (Math.sqrt(r) - 1);
  }
  ```
- Update `getStructureServiceRadius(st, civ, level = 1, lotW = 1, lotH = 1)` to accept `level` up to `4` (`1 + 0.25 * (lv - 1)` → `1.75×` at Lv 4) and multiply by `lotRadiusMult(st, lotW, lotH)`.
- Add `compost_yard` (`Age I`) and `plasma_gasifier` (`Age III`, `isMultiTile2x2` `2×2..4×4`) to `STRUCTURE_DEFS` and `TOOL_DEFS`; make `ferry_terminal` (`1×1..4×4`), `freight_depot` (`2×1..4×4`), `compost_yard` (`1×1..4×4`), and `grand_central` (`2×2..4×4` default `2×2` on single-click) drag-sizable; add `isSizableLandfillTool` (`1×1..6×6`).

#### [MODIFY] [engine.ts](../../src/sim/engine.ts)
- **Append** `'compost_yard'`, `'plasma_gasifier'` at the very end of `PACKED_STRUCTURES` (indices `93`, `94`).
- Update binary `lvlValid` (`L8675`, `L8910`) to `t.level >= 1 && t.level <= 4` (fits directly into `b8 & 0x03`), and serialize `scg` (`subwayCurveGeom`), `sde` (`subwayDiagEdges`), `slv` (`subwayLevel`), `ssr` (`subwayStationRot`), and `TransitLine.capacityLevel` (`fleetSize` up to `12`).

---

### Component 1 — Sustainable Waste, `1×1..6×6` Landfills & New Waste Tech (`Agent A`)

#### [MODIFY] [waste.ts](../../src/sim/utilities/waste.ts) & [common.ts](../../src/sim/utilities/common.ts)
- Add `'compost_yard'` and `'plasma_gasifier'` to `WASTE_TYPES` (`'plasma_gasifier'` also in `POWER_SOURCE_TYPES` in `power.ts` generating `180 MW × lotCapacityMult`).
- Scale `landfill` capacity (`270,000 t × area`), intake (`100 t/tick × area`), and collection radius (`18 + 2.5 * Math.sqrt(area)`) by `mw × mh` (`1×1..6×6`), and scale `recycling_center`, `compost_yard`, `incinerator`, and `plasma_gasifier` intake & radius by `lotCapacityMult` / `lotRadiusMult` × `level`.
- Rewrite `settleWaste` into a **sustainable 3-stage pipeline**:
  1. **Natural Biodegradation:** Every tick, active landfills decay stored waste (`base 0.08% fill/tick`, `0.16%/tick` under `zero_waste` ordinance), marking the primary tile dirty whenever `landfillFillBucket` drops so the 3D mound shrinks.
  2. **3-Tier Priority Waterfall:** Collected trash goes to **Tier 1** (`compost_yard` + `recycling_center` + `plasma_gasifier`) → **Tier 2** (`incinerator`) → **Tier 3** (`landfill`, receiving **only remaining overflow**).
  3. **Active Landfill Reclamation:** Spare capacity from `incinerator` (`65%` efficiency) and `plasma_gasifier` (`100%` efficiency) actively draws down `landfillFill` from existing landfills (highest-fill first), converting reclaimed waste into power (`incineratorMw` / `plasmaGasifierMw`) and aggregate!

#### [MODIFY] [utilityPlants.ts](../../src/render3d/buildings/utilityPlants.ts) & [registry.ts](../../src/render3d/buildings/registry.ts)
- Upgrade `buildLandfill(lot)` to support any `1×1..6×6` rectangular footprint (`1×N` compact trench layout when `min(w, h) === 1`, and rectangular hipped terraced mounds + perimeter fencing, gatehouse, dozers, and night gas flares for `2×2..6×6`).
- Add `buildCompostYard(lot)` (aerated windrow compost piles, timber bays,筛/turner shed, rich humus beds, zero z-fighting) and `buildPlasmaGasifier(lot)` (Age III sleek cylindrical plasma torch reactor vessel, glass control atrium, scrubber condensers, and cyan-amber night plasma glow respecting `lit === 0`).
- Register both in `UTILITY_PLANT_BUILDERS` and `STRUCTURE_COVERAGE`.

#### [MODIFY] [smartTools.ts](../../src/sim/smartTools.ts), [deals.ts](../../src/sim/deals.ts) & [index.html](../../index.html)
- Add `civ_compost` and `civ_plasma_waste` buttons inside `#flyout-utilities` Trash & Recycling subpalette (`PRIMARY_SMART_TOOLS` count unchanged), update `civ_landfill` label to `Landfill Zone (Drag 1×1–6×6)`, add `zero_waste` switch to `.ordinance-grid`, and wire `waste_to_energy` deal into `waste.ts`.

---

### Component 2 — Lot-Size Reach/Cap + Level 4 Civic, Station & Transit-Lane Upgrades (`Agent B`)

#### [MODIFY] [serviceCapacity.ts](../../src/sim/serviceCapacity.ts)
- Raise `SERVICE_MAX_LEVEL` from `3` to **`4`**.
- Update `serviceCapacityOf(t, budgetMult)` to multiply by `lotCapacityMult(t.structure, sz.w, sz.h)` and `serviceUpgradeCost` to account for footprint size.
- Update `evaluateServiceKind` & `forecastServiceStation` to compute distance from the station's **full `[ox..ox+w-1, oy..oy+h-1]` bounding box** (`withinFootprintRadius`) rather than `(ox, oy)`.
- Normalize `(x, y)` via `tile.multiTileOrigin` inside `getStationLoad(ctx, x, y)` so clicking **any** cell of a multi-tile civic building displays its load bar and upgrades all `mw × mh` cells in sync.

#### [MODIFY] [citySystems.ts](../../src/sim/citySystems.ts), [trafficSolver.ts](../../src/sim/trafficSolver.ts), [roadSpec.ts](../../src/sim/roadSpec.ts) & [transitEconomics.ts](../../src/sim/transitEconomics.ts)
- **Footprint-Scaled Field Stamps & Yields:** Stamp `parkGrid`, `eduGrid`, `lvBonusGrid`, `transitGrid`, and `pollGrid` from the building center/footprint using `lotRadiusMult` and `lotCapacityMult` (including `park`, `shrine`, `amphitheater`, `mage_tower`, `post_office`, `mayors_manor`, `stadium`, `opera_house`, `botanical_dome`, `power_plant`, `substation`, `airdock`, `spaceport`), and scale passive yields in `civAi.ts`.
- **Transit Station Footprint & Level 1–4 Scaling:**
  - Seed `computeWalkField` (`trafficSolver.ts:1180`) across **all `mw × mh` cells** of a multi-tile station at distance `0` and scale walk catchment (`8` / `6` / `5` tiles) by `lotRadiusMult(st, w, h) * (1 + 0.18 * (level - 1))`.
  - Scale `transit_depot` max auto-lines/fleet, `parking_garage` transfer capacity & capture radius, and line station-hub capacity bonus (`stationHubMult` up to `2.5×` for large/Lv4 terminals).
- **Level 4 Roads, Dedicated Transit Lanes & Corridor Upgrades:**
  - Update `roadSpec.ts` to allow `level` `1..4` (`1.75×` capacity & `1.12×` speed at Lv 4) and add `'bus_tram'` alongside `'bus_lane'` in `TRANSIT_PRIORITY_STYLES` so trams & buses bypass general traffic congestion.
  - Allow widening/upgrading roads, `bus_lane`, `bus_tram`, `rail_track` (`t.level`), `el_rail` (`elevatedDeck.level`), and `subwayTunnel` (`t.subwayLevel`) up to **Lv 4** (re-clicking/dragging the corridor tool on existing segments or clicking `⬆ Upgrade Corridor to Lv N` in the Living Inspector), reducing transit headways and in-vehicle `minPerTile` along upgraded corridors.
- **Transit Line Capacity Upgrades (`transitEconomics.ts`, `modals.ts`):**
  - Raise `MAX_TRANSIT_FLEET` from `6` → **`12`** and apply `line.capacityLevel` (`1..4`: `1.0×`, `1.35×`, `1.75×`, `2.25×` vehicle capacity + `-15%` Lv4 express headway), adding an **`⬆ Cap Lv 1→4`** upgrade button to each Transit Line card in [modals.ts](../../src/ui/modals.ts).

#### [MODIFY] [sprites.ts](../../src/render/sprites.ts) & [hud.ts](../../src/ui/hud.ts)
- Expand hover preview coverage rings (`sprites.ts:1265-1325`) dynamically as the player drags `1×1..4×4` for **both** civic buildings and transit stations (showing live scaled radius + capacity/catchment in the preview pill and `previewToolDetails`).
- Add Living Inspector **Lv 1 → Lv 4 Upgrade** actions for civic buildings, transit stations (`train_station`, `grand_central`, `metro_station`, `transit_depot`, `ferry_terminal`, `parking_garage`), and road/rail/el-rail/subway corridors.

---

### Component 3 — Curved Rail, Elevated Rail & Subway Lines (`Agent C`)

#### [MODIFY] [index.html](../../index.html), [hud.ts](../../src/ui/hud.ts) & [main.ts](../../src/main.ts)
- Add `<button id="btn-flyout-transit-curve" class="flyout-action-btn">〰️ Curve</button>` and `<button id="btn-flyout-transit-rotate" class="flyout-action-btn">↻ Rotate (R)</button>` to `#flyout-transit`.
- Auto-close open `.rail-flyout` popovers and blur button focus inside `selectTool()` (`main.ts:695`) so `#active-tool-banner` is immediately visible and keyboard shortcuts work right away.
- Expand `isCurveTool` (`hud.ts:530`, `main.ts:810, 926, 1904`) to `'civ_road' | 'civ_rail' | 'civ_el_rail' | 'civ_subway'` (keeping the active transit tool when toggling curve mode, or switching to `civ_rail` if a station tool was active, and automatically switching to underground view or X-ray preview when drawing `civ_subway` curves).

#### [MODIFY] [roadPlanner.ts](../../src/sim/roadPlanner.ts), [elRailPlacement.ts](../../src/sim/elRailPlacement.ts) & [curvePreview3d.ts](../../src/render3d/curvePreview3d.ts)
- Enable `civ_el_rail` and `civ_subway` in `planCorridor` (`isCurveReq` + `diagonal_45`), stamping `elevatedDeck.curveGeom` / `elevatedDeck.diagEdges` for `civ_el_rail` and `subwayCurveGeom` / `subwayDiagEdges` for `civ_subway` inside `applyCorridorInner` (`engine.ts`) without touching surface `t.curveGeom` or `t.diagEdges`.
- Render `CurvePreview3D` at viaduct deck height (`HIGHWAY_DECK_H = 0.58`) for `civ_el_rail` and translucent cyan X-ray height for `civ_subway` on surface view (paired with the existing 2D Bezier preview in `sprites.ts:1175` underground).

#### [MODIFY] [elRailProfile.ts](../../src/render3d/roads/elRailProfile.ts), [elevated.ts](../../src/render3d/roads/elevated.ts), [railRouting.ts](../../src/sim/railRouting.ts), [undergroundRenderer.ts](../../src/render/undergroundRenderer.ts), [transitOverlay3d.ts](../../src/render3d/transitOverlay3d.ts) & [paths.ts](../../src/render3d/dynamic/paths.ts)
- **Curved Elevated Rail:** Allow 8-connected steps across `elevatedDeck.diagEdges` in `railRouting.ts`; extrude smooth curved viaduct decks, parapets, brick piers, ballast, and double tracks along `elevatedDeck.curveGeom` in `elevated.ts`; and feed `elevatedDeck.curveGeom` into `expandCurveTilePoints` (`paths.ts`) so elevated trains follow curved viaducts smoothly.
- **Curved Subway:** Traverse `subwayDiagEdges` in `findMetroPath` / `findShortestGridPath`; draw smooth Bezier subway bore tubes, colored metro lines, and curve-interpolated 3-car subway trains in `undergroundRenderer.ts`, plus smooth X-ray cutaway curves in `sprites.ts:1825` and `transitOverlay3d.ts`.

---

### Component 4 — Rotation, 3D Through-Tracks & Adaptive Elevated Stations / Freight / Portals (`Agent D`)

#### [MODIFY] [main.ts](../../src/main.ts), [engine.ts](../../src/sim/engine.ts) & [sprites.ts](../../src/render/sprites.ts)
- **Unblock `R` Rotation Everywhere:** Remove the button/toolbar focus block on `R` in `main.ts:2164, 2182, 2205` (only ignore `INPUT`, `TEXTAREA`, `SELECT`, `[contenteditable]`), blur `#btn-rotate-building` on click, and allow `R` to rotate rectangular/multi-tile building placements even while dragging (`dragFlipBend` restricted to L-bend corridors).
- **Direct In-Line Placement on `el_rail` Viaducts (`engine.ts`):** Allow `civ_train_station`, `civ_grand_central`, `civ_freight_depot`, and `civ_transit_portal` to be placed directly onto existing `el_rail` viaduct tiles (clearing the standalone viaduct deck on the station footprint and linking the viaduct seamlessly into both ends of the elevated station/depot/portal).
- **Smart Auto-Orientation + Manual 90° Override (`activeDecreeRotation: CardinalRot4 | null`):**
  - Default `activeDecreeRotation` to `null` (`Auto`) when selecting a tool. Add `resolveBuildingPlacementRot(tiles, st, ox, oy, mw, mh, manualRot)`:
    - When `manualRot !== null`, use `manualRot` (`0 | 1 | 2 | 3`). Pressing `R` from `Auto` steps `+90°` from the currently previewed auto-facing angle (`(autoRot + 1) % 4`) so the very first keypress always rotates 90° predictably!
    - When `manualRot === null`, auto-align `train_station` / `grand_central` / `freight_depot` track axis (`±U`) in-line with approaching `rail_track` / `el_rail` endpoints (or parallel to a passing track), auto-align `transit_portal` mouth (`+V`) toward approaching surface or elevated rail / `-V` toward `subwayTunnel`, and auto-face civic/commercial/residential/waterfront buildings toward adjacent streets, elevated road decks, or water.
  - Display live resolved facing in `#btn-rotate-building` (`↻ Auto · 90° (R)` or `↻ 180° (R)`) and `drawGhostMassing` / `drawBuildingFacingIndicator` (`sprites.ts`), plus support rotating road-top sidewalk `metro_station` entrances (`t.subwayStationRot` in `surfaceRoads.ts:1435`).

#### [MODIFY] [splines.ts](../../src/render3d/roads/splines.ts), [elRailRamps.ts](../../src/sim/elRailRamps.ts), [railRouting.ts](../../src/sim/railRouting.ts), [civic.ts](../../src/render3d/buildings/civic.ts), [industrial.ts](../../src/render3d/buildings/industrial.ts), [logisticsVariants.ts](../../src/render3d/buildings/logisticsVariants.ts), [landmarks.ts](../../src/render3d/buildings/landmarks.ts), [paths.ts](../../src/render3d/dynamic/paths.ts) & [renderer3d.ts](../../src/render3d/renderer3d.ts)
- **Axis-Locked Sockets & Level Viaduct Joins (`splines.ts`, `elRailRamps.ts`, `railRouting.ts`):**
  - Add `stationAcceptsRailFromDir(stationTile, tiles, dir)` so `rail_track` and `el_rail` connect **only** into the rotated track-mouth ends (`±U` for `train_station` and `grand_central`, `±L`/side spurs for `freight_depot`, `+V` for `transit_portal`) and **never** sprout perpendicular 90° T-stubs into station walls, platforms, or taxi plazas.
  - Add `resolveStationElevationMode(tiles, ox, oy, w, h, rot)` returning `'ground' | 'elevated' | 'dual'` by inspecting adjacent `el_rail` viaducts, elevated `highway` / road overpasses, ground `rail_track`, and neighboring elevated stations/freight/portals (and fold neighbor elevated-deck state into `computeChunkSignature` in `renderer3d.ts` so stations immediately morph on the next frame when an elevated rail/road connects!).
  - Update `elRailRamps.ts` (`syncElRailRamps` / `isRailBuildingJoin`) and `elRailTool.test.ts` / `elRailRamps.test.ts` so an `el_rail` viaduct meeting an aligned `train_station`, `grand_central`, `freight_depot`, or `transit_portal` **stays level at full `HIGHWAY_DECK_H = 0.58`** directly into the building's elevated deck instead of dropping to ground ramps on both sides (ramping only when bridging down to an explicit ground `rail_track` on the opposite side).
  - Update `paths.ts` / `transit.ts` so dynamic passenger and freight trains ride through elevated stations, elevated freight depots, and elevated portals at `y = 0.58` without dipping to `0.062`.
- **Automatic 3D Elevated Stations, Elevated Freight Decks, Elevated Platforms/Skybridges & Elevated Portals:**
  - **`train_station` (`civic.ts:1236`)**:
    - *Ground mode*: Through-track bed along `v = 0` (`-hu..+hu` at `0.062`), side platform + canopy on `+v`, brick headhouse set back on `-v` clear of passing trains.
    - *Elevated / Dual mode*: Stone/brick arched viaduct deck across `-hu..+hu` at `HIGHWAY_DECK_H = 0.58` carrying continuous elevated rails + raised island/side platforms with yellow tactile strips, glazed `barrelU` vault canopy, stair/elevator towers down to the street-level ticket hall (plus ground-level tracks underneath in `'dual'` mode, and an elevated pedestrian skybridge apron at `0.58` when abutting an elevated road/overpass!).
  - **`freight_depot` (`industrial.ts:1940`, `logisticsVariants.ts`)**:
    - When connected to `el_rail`, an elevated road/overpass, or an elevated station/portal, automatically builds an **Elevated Freight Viaduct Terminal** at `y = 0.58`: reinforced concrete/brick pier arcade, upper viaduct lead track + parallel siding + buffer stops flush with `el_rail` at `0.58`, overhead straddle/gantry cranes, vertical freight hoists/ramps down to ground-level truck bays, and dual-level capability when ground tracks also connect.
  - **`grand_central` (`landmarks.ts:87`, `civicVariants.ts`)**:
    - Aligns its arched train-shed viaduct deck to exact `HIGHWAY_DECK_H = 0.58` for `el_rail` (and/or ground track portals at `0.062` for surface rail, supporting simultaneous two-level ground + elevated train sheds!), plus an elevated concourse terrace when adjacent to an elevated road deck.
  - **`transit_portal` (`civic.ts:1032`)**:
    - *Ground mode*: Track apron raised to `RAIL_SURFACE_HEAD_Y = 0.062` flush to `+hv`.
    - *Elevated Portal mode*: When `el_rail` (or an elevated station/freight deck) meets its `+v` mouth, automatically morphs into a **Viaduct-to-Subway Elevated Portal**—receiving the `el_rail` deck flush at `y = 0.58` over a stepped concrete viaduct abutment and descending through an inclined arched portal box into the underground `subwayTunnel` bore (`-v`)!
  - **`metro_station` & `transit_depot` (`civic.ts`)**: When adjacent to an elevated road deck or `el_rail` viaduct, add an elevated pedestrian skybridge / transfer walkway link at `0.58` down into the station plaza.

---

---

## Phase B — Beaches Redesign, Public Library & Detailed College Campus (Components 5–7)

### Component 5 — Buildable Beaches & Coastal Boardwalk Redesign

#### Goals
Give players first-class tools to sculpt wide sandy beaches along oceans, bays, lakes, and rivers, and furnish them with lively beachfront boardwalks, piers, umbrellas, volleyball courts, and coastal tourism amenities.

#### Planned Changes
1. **Paint Beach Terraform Tool (`terra_beach`):**
   - **`src/types.ts` & `src/sim/constants.ts`**: Add `'terra_beach'` to `ToolId` and `TOOL_DEFS` (category `'terraform'`, inside `#flyout-terrain`).
   - **`src/sim/elements.ts` & `src/sim/engine.ts`**: Applying `terra_beach` converts dry elevation `1` tiles (and optionally grades elevation `2` shore bluffs down to `1` or fills shallow coastal water `elevation: 0` adjacent to land) to `terrain = 'sand'`, clearing forests/crops cleanly and updating territory & coastal rendering.
   - **`src/render3d/terrain3d.ts`**: Relax the strict `-1.7` shore SDF cutoff for player-sculpted coastal `sand` tiles (extend smooth beach sand taper up to `3.5–4.5` tiles inland when `t.terrain === 'sand'` and `t.elevation === 1`) with warm sunlit golden sand, wet-sand tidal sheen hugging the waterline, and smooth transitions to grass/dunes (`water3d.ts` lapping foam already pairs with `sand`).
2. **Beachfront Boardwalk & Coastal Park (`parkStyle: 'beach_boardwalk'` + `beach_pier` / `beach_park`):**
   - **`src/types.ts`, `src/sim/constants.ts` & `src/render3d/buildings/parkStyles.ts`**:
     - Add `'beach_boardwalk'` to `ParkStyle` (`PARK_STYLE_DEFS`) AND/OR a dedicated coastal structure `'beach_pavilion'` (`civ_beach`, drag-sizable `1×1..4×4` on coastal/sand tiles, appended to `PACKED_STRUCTURES`).
     - **3D Visuals (`parkStyles.ts` / `civic.ts`):** Golden sand bed (`y = 0.004`), raised timber boardwalk promenade with railing posts along the landward edge, colorful striped beach umbrellas + lounge chairs (seeded per tile so no two look identical), elevated timber lifeguard tower with rescue buoy, sand volleyball net & court on `2×1+` lots, coastal palms/sea oats, wooden snack kiosk with warm night string lights (`lit > 0`, zero emissive when unlit), and a wooden pleasure pier stub extending toward adjacent water (`waterWorldSides`).
   - **`src/sim/citySystems.ts`, `src/sim/tourism.ts`, `src/render3d/dynamic/pedestrians.ts`**:
     - Beachfront boardwalks boost coastal **Tourism** visitors, **Land Value** (`+28`), and **Citizen Happiness** (scaling by `lotRadiusMult` and `lotCapacityMult`), and attract extra strolling pedestrians along sandy promenades.

---

### Component 6 — Public Library (`library` / `civ_library`)

#### Goals
Add a dedicated, iconic **Public Library** civic building (separate from the Science/Prep `academy` and `school`) that players can place at `1×1..4×4` and upgrade to `Lv 4`.

#### Planned Changes
1. **Types, Constants & Save Serialization:**
   - **`src/types.ts`**: Append `'library'` to `StructureType` and `'civ_library'` to `ToolId`.
   - **`src/sim/engine.ts`**: Append `'library'` to `PACKED_STRUCTURES` (strictly append-only!) and wire `'civ_library' -> 'library'` in `resolveDecreeStructure` & `src/render/sprites.ts`.
   - **`src/sim/constants.ts`**: Add `STRUCTURE_DEFS.library` (`minEra: 1`, `woodCost: 14, stoneCost: 16, goldCost: 22`, jobs, land value halo), `TOOL_DEFS.civ_library`, add `'civ_library'` to `SIZABLE_DECREE_TOOLS` (`1×1..4×4`) and `ROTATABLE_BUILDING_TOOLS`, and add `'library'` to `getStructureServiceRadius` (base `r = 14`, scales with `lotRadiusMult` and `level 1..4`).
   - **`src/sim/smartTools.ts` & `index.html`**: Place `civ_library` inside `#flyout-civic` (Education subpalette / Civic Services so `PRIMARY_SMART_TOOLS` stays `<= 37`).
2. **Simulation (`serviceCapacity.ts`, `citySystems.ts`, `civAi.ts`):**
   - Register `'library': 1100` in `SERVICE_BASE_CAPACITY` under `education` (shares load with `school`, `academy`, `university`; scales by `lotCapacityMult * level` up to `Lv 4`).
   - Grant passive `+Knowledge/Lore` per tick (scaled by lot size & level), `+Education Access` boost inside its footprint radius, and `+14` Land Value cultural bonus.
3. **3D Architectural Generator (`buildLibrary` in `src/render3d/buildings/civic.ts` + `registry.ts`):**
   - **Age I–II (Beaux-Arts / Carnegie Classical Library):** Raised limestone plinth with wide grand front staircase, symmetrical colonnaded portico (`4–6` fluted columns + carved triangular pediment), tall arched reading-room bays with warm amber night glow (`lit > 0`), stone balustrade parapet, copper-patina reading dome or clerestory lantern on `2×2+` footprints, cheek-wall plinth accents, ornamental trees & lamp posts.
   - **Age III–IV (Civic Modern Architectural Library):** Limestone & curtain-glass cantilevered reading terrace, stepped sunlit atrium roof, vertical sun-shading fins, landscaped reading plaza with benches.
   - Register `library: buildLibrary` in `CIVIC_BUILDERS` and `STRUCTURE_COVERAGE` (`registry.ts`), plus `render3d_e2e_matrix.test.ts` (`STRUCTURE_EXHAUSTIVE`).

---

### Component 7 — Detailed College Building & Buildable College Campus

#### Goals
1. Dramatically elevate the 3D architectural detail of the **College / University** (`university`) across all lot sizes (`1×1..4×4`).
2. Let players design and expand a cohesive **College Campus** made of modular campus buildings, quads, dorms, science halls, libraries, and athletic fields that visually stitch together and grant real **Campus Synergy** bonuses.

#### Planned Changes
1. **Redesigned High-Detail `university` (`src/render3d/buildings/civic.ts`):**
   - Enhance both `buildUniversity` (Classical Red-Brick / Limestone) and `universityGothic` (Collegiate Gothic Sandstone) with rich architectural detail:
     - **Cloistered Courtyard Arcades:** ground-floor recessed arched colonnades facing the inner quad, stepped stone portico with columns & carved entablature, limestone corner quoins, stringcourse cornice bands, dormer windows, brick chimney stacks, and subtle ivy/foliage trellises along lower facades.
     - **Signature Landmarks on Campus:** taller articulated collegiate bell/clock tower with belfry louver arches, four-sided lit clock faces, corner pinnacles, copper cupola/observatory dome, and central landscaped quad with cross-walkways, bronze statue/fountain centerpiece, ornamental trees, benches, and campus lamps.
     - **Multi-Building Composition on `3×3` and `4×4` Lots:** when dragged to `3×3` or `4×4`, compose an authentic multi-hall quadrangle (Main Old Hall, Flanking Lecture Wings, Reading/Chapel Wing, Grand Arch Gatehouse, and Expansive Central Quad) instead of scaling up a single U-block.
2. **Modular Buildable College Campus Structures (append-only in `PACKED_STRUCTURES`, all `1×1..4×4` drag-sizable & `Lv 1..4` upgradeable):**
   - **`campus_dorm` (`civ_campus_dorm`, College Dormitory, Age I+):** Collegiate brick/sandstone residence hall providing student housing (`housing: 24` base, scaled by lot size & level), reducing local car commute demand (students walk/take transit), and boosting `scholarsEngineers` workforce share.
   - **`science_hall` (`civ_science_hall`, Science & Research Hall, Age II+):** Brick & glass laboratory complex with rooftop observatory dome / greenhouse wing; generates high Knowledge/Lore, boosts High-Tech Office (`office_tower`) desirability, and supports `education` capacity (`2,000` base).
   - **`campus_quad` (`civ_campus_quad`, Campus Quad & Grounds — or `parkStyle: 'campus_quad'`, Age I+):** Warm collegiate brick walkways, manicured quad lawns, stone pergola/monument, amphitheater seating steps, and shade trees that visually connect surrounding campus halls.
   - **`campus_field` (`civ_campus_field`, Collegiate Athletic Field, `2×2..4×3`, Age II+):** Turf field with crisp lane/yard markings, clay running track oval, timber/steel bleachers, scoreboard, and night floodlights (`lit > 0`).
3. **College Campus Visual Stitching & District Synergy (`src/sim/citySystems.ts`, `src/sim/districts.ts`, `src/render3d/terrain3d.ts`):**
   - **Visual Campus Grounds:** In `terrain3d.ts` (`GROUND_PAVED` / campus apron check) and `civic.ts`, neighboring campus structures (`university`, `library`, `academy`, `campus_dorm`, `science_hall`, `campus_quad`, `campus_field`) render cohesive warm collegiate brick/limestone plaza skirts and connecting walkways so a multi-block campus reads as one unified university district!
   - **Campus Cluster Synergy (`evaluateCampusSynergy` in `src/sim/citySystems.ts`):**
     - Automatically detects connected / nearby (`r <= 6`) campus structures around each `university` (and adds an optional `'university_campus'` District Specialization in `src/sim/districts.ts`):
       - **Tier 1 (College Green — 2+ distinct campus types):** `+15%` Education capacity & reach, `+20%` Lore/Knowledge.
       - **Tier 2 (Accredited Campus — 3+ distinct types):** `+25%` Education capacity & reach, `+35%` Lore, `+10%` `scholarsEngineers` workforce graduation, `+8` Land Value.
       - **Tier 3 (Ivy Metropolis Campus — University + Library + Dorm + Science Hall + Quad/Field):** `+35%` Education capacity & reach, `+50%` Lore, `+15%` High-Tech Office appeal & strong student transit ridership boost on nearby Bus/Tram/Rail/Subway stations.
   - **Toolbar & Inspector UX (`index.html`, `src/sim/smartTools.ts`, `src/ui/hud.ts`):**
     - Group `civ_library`, `civ_campus_dorm`, `civ_science_hall`, `civ_campus_quad`, and `civ_campus_field` in an **Education & Campus** `<details class="smart-subpalette">` inside `#flyout-civic` (keeping `PRIMARY_SMART_TOOLS <= 37`).
     - Show **Campus Tier & Synergy Bonus** in the Living Inspector when selecting any campus building.

---

## Verification Plan

### Automated Tests
All full test runs strictly cap workers at `--maxWorkers=2` per `isometropolis-land-change` rules:
1. **Phase A Targeted Unit & Integration Suites (`--maxWorkers=1` while iterating):**
   - `npx vitest run --maxWorkers=1 src/__tests__/wasteLifecycleAndZoning.test.ts` — verifies natural landfill biodegradation, 3-tier priority waterfall (zero landfill fill when clean/incinerator capacity suffices), active incinerator/plasma landfill drawdown, `1×1..6×6` drag-zoneable landfills, `compost_yard`, `plasma_gasifier`, and `zero_waste` ordinance.
   - `npx vitest run --maxWorkers=1 src/__tests__/lotScalingAndLevel4.test.ts` — verifies `1×1..4×4` capacity & radius scaling + bounding-box coverage + secondary-cell inspector/upgrade parity across civic & transit buildings, zero-cost internal walk-field seeding on `2×2..4×4` stations, `Lv 4` upgrades on civic/stations/roads/transit lanes, and `TransitLine.capacityLevel` (`Lv 1..4`, fleet up to `12`).
   - `npx vitest run --maxWorkers=1 src/__tests__/curvedTransitAndStationAlign.test.ts` — verifies `#btn-flyout-transit-curve`, curved `civ_el_rail` & `civ_subway` planning/routing/isolation over curved streets, unblocked `R` key rotation, smart auto-orientation + manual 4-way rotation, axis-locked through-track station connections, **automatic elevated adaptation (`y = 0.58`) for `train_station`, `grand_central`, `freight_depot`, `transit_portal`, and skybridges when meeting `el_rail` / elevated roads / portals (including direct placement onto `el_rail` viaducts without dropping to ramps)**, and 3D geometry bounds/z-fighting guards.
2. **Phase B Targeted Suites (when implementing Components 5–7):**
   - `npx vitest run --maxWorkers=1 src/__tests__/beachesLibraryCampus.test.ts` — verifies `terra_beach` coastal sculpting, `beach_boardwalk` / beachfront tourism & 3D bounds/no-z-fight, `library` placement (`1×1..4×4`) + `Lv 4` upgrade + education/lore, redesigned `university` 3D geometry bounds/dark-lot emissive check, modular campus buildings (`campus_dorm`, `science_hall`, `campus_quad`, `campus_field`), and Campus Cluster Synergy tiers + save/load round-trip.
3. **Existing Guard & Regression Suites:**
   - `npx tsc --noEmit && npm run build`
   - `npx vitest run --maxWorkers=2` (including updated structure/tool counts in `render3d_e2e_matrix.test.ts`, `graphicsMeshAndCache.test.ts`, `utilVisual.test.ts`, `smartToolbar.test.ts`, plus `render3d_tier5_adversarial.test.ts`).

### Manual & Live Browser Verification (`http://127.0.0.1:5190/`)
1. **Phase A:** Drag-zone a `2×5` and `5×5` Landfill, place Compost Yard & Plasma Gasifier; drag `1×1` vs `3×3` Hospital & Train Station and upgrade to **Level 4**; toggle **Curve** in Transit, draw curved Rail, El-Rail, and Subway lines; place rotated (`R`) stations, freight depots, Grand Central, and portals onto ground tracks and `el_rail` viaducts to confirm automatic elevated adaptation (`0.58`).
2. **Phase B:** Sculpt a wide golden beach along a bay with `terra_beach`, furnish it with Beach Boardwalks & umbrellas; build a Public Library (`2×2`) and assemble a full College Campus (redesigned `3×3` University + Library + Dorms + Science Hall + Quad + Athletic Field) and verify unified campus paving, Campus Tier Synergy in the inspector, and clean day/night lighting.
